// Admin area: monitor the student (dashboard), upload DPPs/exams, and control everything in config/app.json.
import { h, icon, rich, toast, emptyState, statTile, fmtDur, pct, localDate, niceDate, tabs, stagger, openOverlay, confirmDialog, relTime, toggle, subjChip, diffChip, LETTERS } from '../ui.js';
import * as store from '../store.js';
import { getConfig, loadConfig, useConfig, GREETING_PRESETS, personalize } from '../config.js';
import { adminKey, setAdminKey, makeUser, sha256, session } from '../auth.js';
import { syncEnabled, readAll, testSync, isSyncUrl } from '../sync.js';
import { ghToken, putFile, getFile, editUrl, repoUrl } from '../github.js';
import create, { UPLOAD_DRAFT } from './create.js';
import { getIndex, getSyllabus } from '../api.js';
import { validatePaper } from '../validate.js';
import { resolveTask } from '../tasks.js';
import { renderResult } from './result.js';

// ---------------------------------------------------------------- data sources
let source = null;   // { kind, label, users: { uid: data }, at }
let picked = null;

const blank = () => ({ attempts: [], mistakes: {}, usage: {}, ticks: {}, logins: [], oos: {} });
const studentIds = () => (getConfig().users || []).filter(u => u.role !== 'admin').map(u => u.id);
const nameOf = uid => (getConfig().users || []).find(u => u.id === uid)?.name || uid;
const resetOf = uid => +((getConfig().users || []).find(u => u.id === uid)?.resetAt) || 0;

function fromDevice() {
  const users = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    const m = k && k.match(/^neet27:data:v1:(.+)$/);
    if (m && !(getConfig().users || []).some(u => u.id === m[1] && u.role === 'admin')) {
      const d = store.load(k);
      users[m[1]] = (d.resetAt || 0) < resetOf(m[1]) ? blank() : d; // wiped by "Fresh start"
    }
  }
  return users;
}

function fromRows(rows) {
  const users = {};
  for (const r of rows) {
    if (Date.parse(r.ts) < resetOf(r.user)) continue; // before the last "Fresh start"
    const d = (users[r.user] ||= blank());
    const x = r.data || {};
    if (r.type === 'attempt' && x.id && x.result && !d.attempts.some(a => a.id === x.id)) d.attempts.push(x);
    else if (r.type === 'usage' && x.date) d.usage[x.date] = Math.max(d.usage[x.date] || 0, +x.seconds || 0);
    else if (r.type === 'login') d.logins.push(+x.at || Date.parse(r.ts));
    else if (r.type === 'tasks' && x.date) d.ticks[x.date] = Object.fromEntries((x.done || []).map(i => [i, true]));
    else if (r.type === 'oos') d.oos = Object.fromEntries((x.chapters || []).map(c => [c, true]));
  }
  for (const d of Object.values(users)) { d.attempts.sort((a, b) => a.submittedAt - b.submittedAt); d.logins.sort(); }
  return users;
}

function setSource(kind, label, users) {
  source = { kind, label, users, at: Date.now() };
  const ids = [...new Set([...studentIds(), ...Object.keys(users)])];
  if (!picked || !ids.includes(picked)) picked = ids[0] || null;
}

async function loadCloud(silent = false) {
  let key = adminKey();
  if (!key) {
    if (silent) return false;
    key = await askText('Admin password', 'Enter your admin password to read her live data from the cloud.', 'password');
    if (!key) return false;
    setAdminKey(key);
  }
  const rows = await readAll(key);
  const sig = rows.length + '|' + (rows.at(-1)?.ts || '');
  if (silent && source?.kind === 'cloud' && source.sig === sig) { source.at = Date.now(); return 'same'; }
  setSource('cloud', 'Cloud (live)', fromRows(rows));
  source.sig = sig;
  return true;
}

function askText(title, text, type = 'text', value = '') {
  return new Promise(resolve => {
    const input = h('input', { class: 'input mt-3', type, value, autocomplete: 'off' });
    let out = null;
    const ov = openOverlay({ content: h('form', { onsubmit: e => { e.preventDefault(); out = input.value; ov.close(); } },
      h('h3', { class: 'text-lg font-extrabold' }, title), h('p', { class: 'muted text-sm mt-1' }, text), input,
      h('div', { class: 'grid grid-cols-2 gap-2 mt-4' }, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => ov.close() }, 'Cancel'), h('button', { class: 'btn btn-primary' }, 'OK'))),
    onClose: () => resolve(out) });
    setTimeout(() => input.focus(), 50);
  });
}

// ---------------------------------------------------------------- helpers
const tokenNotice = () => h('div', { class: 'card px-4 py-3 mb-4 text-sm flex items-start gap-3 fade-up', style: { background: 'rgb(245 158 11 / .08)' } },
  h('span', { class: 'text-lg' }, '🔑'),
  h('div', { class: 'min-w-0 flex-1' },
    h('div', { class: 'font-bold' }, 'One-time step before you can publish'),
    h('p', { class: 'text-xs muted mt-0.5 leading-relaxed' }, 'Publishing writes files to your GitHub repo, so this device needs a GitHub token. It is saved only in this browser and is never shared. Without it you can still edit and use ⬇ Download.'),
    h('a', { href: '#/settings', class: 'btn btn-primary text-xs py-1.5 px-3 mt-2' }, 'Add token in Settings')));
const card = (title, ...kids) => h('div', { class: 'card card-pad fade-up' }, title ? h('h3', { class: 'font-extrabold mb-3' }, title) : null, ...kids);
const pctOf = a => (a.result.max ? Math.round((Math.max(0, a.result.score) / a.result.max) * 100) : 0);

function summarize(d) {
  const at = d.attempts;
  const studySec = Object.values(d.usage).reduce((s, v) => s + v, 0);
  const testSec = at.reduce((s, a) => s + (a.elapsedSec || 0), 0);
  let c = 0, w = 0;
  at.forEach(a => { c += a.result.correct; w += a.result.wrong; });
  const foc = at.filter(a => a.attention?.enabled && a.attention.score != null).map(a => a.attention.score);
  const last = Math.max(0, ...d.logins, ...at.map(a => a.submittedAt));
  return {
    studySec, testSec, tests: at.length, avg: at.length ? Math.round(at.reduce((s, a) => s + pctOf(a), 0) / at.length) : 0,
    accuracy: pct(c, c + w), streak: store.streakOf(at), last,
    focus: foc.length ? Math.round(foc.reduce((s, v) => s + v, 0) / foc.length) : null,
    exits: at.reduce((s, a) => s + (a.integrity?.strikes || 0), 0),
    today: d.usage[localDate()] || 0,
  };
}

function bars(values, labels, color, fmt) {
  const max = Math.max(1, ...values);
  return h('div', { class: 'flex items-end gap-1 h-28' }, values.map((v, i) =>
    h('div', { class: 'flex-1 flex flex-col items-center justify-end gap-1 h-full', title: `${labels[i]}: ${fmt(v)}` },
      h('div', { class: 'w-full rounded-t-md grow-up', style: { height: `${Math.max(v ? 6 : 2, (v / max) * 100)}%`, background: v ? color : 'rgb(var(--line) / .1)', '--i': i } }),
      h('span', { class: 'text-[0.6rem] muted font-bold' }, labels[i]))));
}

// ---------------------------------------------------------------- dashboard
async function dashboard(view) {
  view.append(h('div', { class: 'flex items-start justify-between gap-3 mb-4 fade-up flex-wrap' },
    h('div', null, h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Dashboard'), h('p', { class: 'muted text-sm' }, 'Monitor study time, tests, focus and integrity.')),
    h('div', { class: 'flex gap-2 flex-wrap' },
      h('a', { href: '#/admin/upload', class: 'btn btn-ghost text-sm py-2' }, icon('upload', 'w-4 h-4'), 'Upload'),
      h('a', { href: '#/admin/controls', class: 'btn btn-ghost text-sm py-2' }, icon('settings', 'w-4 h-4'), 'Controls'))));

  const srcBox = h('div', { class: 'mb-4' });
  const body = h('div');
  view.append(srcBox, body);
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'hidden' });
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0]; if (!f) return;
    try { const { user, data } = store.parseBackup(await f.text()); setSource('file', `File · ${f.name}`, { [user]: data }); picked = user; toast('Progress file loaded', 'ok'); draw(); }
    catch (e) { toast(e.message, 'bad', 4000); }
  });

  const pickSource = async kind => {
    try {
      if (kind === 'cloud') { body.replaceChildren(h('p', { class: 'muted text-sm py-8 text-center' }, 'Loading from cloud…')); if (!(await loadCloud())) return; }
      else if (kind === 'device') setSource('device', 'This device', fromDevice());
      else { fileIn.click(); return; }
      draw();
    } catch (e) { toast(e.message, 'bad', 5000); draw(); }
  };

  function draw() {
    srcBox.replaceChildren(h('div', { class: 'card px-4 py-3 flex items-center gap-3 flex-wrap' },
      h('span', { class: 'text-xs font-bold muted uppercase tracking-wider' }, 'Data'),
      h('div', { class: 'seg min-w-0 basis-full sm:basis-auto sm:flex-1' },
        h('button', { 'aria-pressed': String(source?.kind === 'cloud'), onclick: () => pickSource('cloud'), disabled: !syncEnabled() }, '☁️ Cloud'),
        h('button', { 'aria-pressed': String(source?.kind === 'device'), onclick: () => pickSource('device') }, '📱 This device'),
        h('button', { 'aria-pressed': String(source?.kind === 'file'), onclick: () => pickSource('file') }, '📄 Progress file')),
      source ? h('span', { class: 'live-stamp text-[0.7rem] muted flex items-center gap-1.5' }, source.kind === 'cloud' ? h('span', { class: 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse' }) : null, source.kind === 'cloud' ? `live · checked ${relTime(source.at)}` : `loaded ${relTime(source.at)}`) : null, fileIn),
    (() => {
      const ids = [...new Set([...studentIds(), ...Object.keys(source?.users || {})])];
      return ids.length > 1 ? h('div', { class: 'seg mt-2' }, ids.map(id => h('button', { 'aria-pressed': String(id === picked), onclick: () => { picked = id; draw(); } }, nameOf(id), source?.users[id]?.attempts?.length ? ` · ${source.users[id].attempts.length}` : ''))) : null;
    })(),
    !syncEnabled() ? h('p', { class: 'text-xs muted mt-2 px-1' }, '☁️ Cloud sync is off, so her progress stays on her phone. Set it up once in Controls → Cloud sync (about 5 minutes, free). Until then, she can send you her progress file (Settings → Download my progress file) and you load it with 📄.') : null);
    if (!source) { body.replaceChildren(emptyState('grid', 'Pick a data source', syncEnabled() ? 'Load from the cloud to see her latest progress.' : 'Load a progress file she sent you, or this device\'s data.')); return; }
    const d = picked && source.users[picked];
    if (!d) {
      const why = source.kind === 'cloud'
        ? `${nameOf(picked)} is set up, but nothing from her has reached the cloud yet. It appears here within a few seconds of her next sign-in, test, or task tick. If she has used the app before, her old progress is uploaded automatically on her next visit.`
        : source.kind === 'device'
          ? `${nameOf(picked)} is set up, but her progress is saved on HER phone, not on this device. ${syncEnabled() ? 'Switch to ☁️ Cloud above to see it live.' : 'Turn on Cloud sync (Controls → Cloud sync, about 5 minutes, free) to see it here live. Until then, ask her for her progress file and load it with 📄.'}`
          : `This progress file has no data for ${nameOf(picked)}.`;
      body.replaceChildren(emptyState('user', `No data from ${nameOf(picked)} yet`, why, !syncEnabled() ? h('a', { href: '#/admin/controls', class: 'btn btn-primary' }, '☁️ Set up cloud sync') : null));
      return;
    }
    renderStudent(body, picked, d);
  }

  if (syncEnabled()) { if (source?.kind !== 'cloud') { body.replaceChildren(h('p', { class: 'muted text-sm py-8 text-center' }, 'Loading live data…')); if (!(await loadCloud().catch(e => { toast(e.message, 'bad', 5000); return false; }))) setSource('device', 'This device', fromDevice()); } }
  else if (!source || source.kind === 'device') setSource('device', 'This device', fromDevice());
  draw();
  // live: re-read the cloud every 15 s while the dashboard is open (redraw only when something changed)
  const live = setInterval(async () => {
    if (source?.kind !== 'cloud' || document.visibilityState !== 'visible') return;
    const r = await loadCloud(true).catch(() => false);
    if (r === true) draw(); else if (r === 'same') srcBox.querySelector('.live-stamp')?.replaceChildren(h('span', { class: 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse' }), 'live · checked just now');
  }, 15000);
  return () => clearInterval(live);
}

async function renderStudent(body, uid, d) {
  const s = summarize(d);
  const index = await getIndex().catch(() => ({ dpps: [], exams: [] }));
  const task = resolveTask(localDate(), index, d);

  const days = [...Array(14)].map((_, i) => { const x = new Date(); x.setDate(x.getDate() - 13 + i); return localDate(x); });
  const mins = days.map(k => Math.round((d.usage[k] || 0) / 60));
  const testsPerDay = days.map(k => d.attempts.filter(a => localDate(new Date(a.submittedAt)) === k).length);
  const labels = days.map(k => String(+k.slice(8)));

  const bySubj = {};
  const byCh = {};
  d.attempts.forEach(a => a.questions.forEach((q, i) => {
    if (a.oos?.[i]) return;
    const ok = a.answers[i] === q.correctIndex;
    const S = (bySubj[q.subject] ||= { c: 0, t: 0 }); S.t++; if (ok) S.c++;
    const C = (byCh[`${q.subject}::${q.chapter}`] ||= { c: 0, t: 0, subject: q.subject, chapter: q.chapter }); C.t++; if (ok) C.c++;
  }));
  const weak = Object.values(byCh).filter(x => x.t >= 2).sort((a, b) => a.c / a.t - b.c / b.t).slice(0, 6);
  const recent = d.attempts.slice(-12);

  const kpis = [
    statTile('Study time', fmtDur(s.studySec), `today ${fmtDur(s.today)}`),
    statTile('Test time', fmtDur(s.testSec), `${s.tests} test(s)`),
    statTile('Avg score', `${s.avg}%`, `accuracy ${s.accuracy}%`, s.avg >= 65 ? 'text-emerald-300' : s.avg >= 40 ? 'text-amber-300' : s.tests ? 'text-rose-300' : ''),
    statTile('Streak', `🔥 ${s.streak.current}`, `best ${s.streak.best}`),
    statTile('Focus', s.focus != null ? `${s.focus}%` : '–', 'camera tracker avg'),
    statTile('Screen exits', String(s.exits), 'all tests', s.exits ? 'text-rose-300' : 'text-emerald-300'),
    statTile('Last active', s.last ? relTime(s.last) : 'never', s.last ? new Date(s.last).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''),
    statTile('Logins', String(d.logins.length), d.logins.length ? `last ${relTime(d.logins.at(-1))}` : ''),
  ];
  kpis.forEach(t => t.classList.add('pop-in'));

  body.replaceChildren(
    h('div', { class: 'hero p-5 mb-4 fade-up flex items-center gap-4' },
      h('div', { class: 'w-14 h-14 rounded-2xl bg-white/20 grid place-items-center text-2xl font-extrabold' }, nameOf(uid).replace(/^Dr\.?\s*/i, '').slice(0, 1)),
      h('div', { class: 'min-w-0' }, h('div', { class: 'text-xl font-extrabold truncate' }, nameOf(uid)), h('div', { class: 'text-sm text-white/80' }, `ID ${uid} · ${source.label}`)),
      task ? h('div', { class: 'ml-auto text-right' }, h('div', { class: 'text-3xl font-extrabold' }, `${task.doneCount}/${task.items.length}`), h('div', { class: 'text-xs text-white/80' }, "today's task")) : null),
    h('div', { class: 'grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4' }, stagger(kpis)),
    h('div', { class: 'grid lg:grid-cols-2 gap-4 items-start' },
      card('⏱️ Minutes in app · last 14 days', bars(mins, labels, 'rgb(var(--b500))', v => `${v} min`)),
      card('📝 Tests per day · last 14 days', bars(testsPerDay, labels, '#10b981', v => `${v} test(s)`)),
      card('📈 Score trend (last 12)', recent.length ? bars(recent.map(pctOf), recent.map((_, i) => String(i + 1)), '#f59e0b', v => `${v}%`) : h('p', { class: 'muted text-sm' }, 'No tests yet.')),
      card('🧪 Subject accuracy', Object.keys(bySubj).length ? h('div', { class: 'space-y-3' }, Object.entries(bySubj).map(([k, v]) =>
        h('div', null, h('div', { class: 'flex justify-between text-sm mb-1' }, h('span', { class: 'font-bold' }, k), h('span', { class: 'muted tabular text-xs' }, `${v.c}/${v.t} · ${pct(v.c, v.t)}%`)),
          h('div', { class: 'bar' }, h('i', { style: { width: `${pct(v.c, v.t)}%`, background: k === 'Physics' ? '#38bdf8' : k === 'Chemistry' ? '#fbbf24' : '#34d399' } }))))) : h('p', { class: 'muted text-sm' }, 'No answers yet.')),
      card('🎯 Weakest chapters', weak.length ? h('div', { class: 'space-y-2' }, weak.map(x => h('div', { class: 'flex items-center gap-2 text-sm' }, subjChip(x.subject), h('span', { class: 'flex-1 truncate font-semibold' }, x.chapter), h('span', { class: 'tabular text-xs font-bold text-rose-300' }, `${pct(x.c, x.t)}%`)))) : h('p', { class: 'muted text-sm' }, 'Needs at least 2 answers per chapter.')),
      card("✅ Today's task", task ? h('div', { class: 'space-y-1.5' }, h('div', { class: 'font-bold text-sm mb-1' }, task.title), task.items.map(it => h('div', { class: 'flex items-center gap-2 text-sm' }, h('span', null, it.done ? '✅' : '⬜'), h('span', { class: it.done ? 'muted line-through' : '' }, it.label)))) : h('p', { class: 'muted text-sm' }, 'No task set for today.')),
      card('📋 All attempts', d.attempts.length ? h('div', { class: 'space-y-1.5 max-h-96 overflow-auto' }, [...d.attempts].reverse().map(a =>
        h('a', { href: `#/admin/attempt/${uid}/${a.id}`, class: 'flex items-center gap-3 rounded-xl px-3 py-2 tap', style: { background: 'rgb(var(--line) / .04)' } },
          h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'font-bold text-sm truncate' }, a.title), h('div', { class: 'text-[0.7rem] muted' }, `${new Date(a.submittedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${fmtDur(a.elapsedSec)}${a.integrity?.strikes ? ` · ${a.integrity.strikes} exit(s)` : ''}${a.result.excluded ? ` · ${a.result.excluded} OOS` : ''}`)),
          h('span', { class: `font-extrabold tabular ${pctOf(a) >= 65 ? 'text-emerald-300' : pctOf(a) >= 40 ? 'text-amber-300' : 'text-rose-300'}` }, `${a.result.score}/${a.result.max}`), icon('right', 'w-4 h-4 muted')))) : h('p', { class: 'muted text-sm' }, 'No tests yet.')),
      card('🛡️ Integrity & activity', h('div', { class: 'space-y-1.5 text-sm max-h-96 overflow-auto' },
        [...d.attempts.filter(a => a.integrity?.strikes || a.reason === 'strikes').map(a => ({ t: a.submittedAt, txt: `${a.integrity.strikes} screen exit(s) in "${a.title}"${a.reason === 'strikes' ? ' → auto-submitted' : ''}`, e: '⚠️' })),
          ...d.logins.map(t => ({ t, txt: 'Signed in', e: '🔑' })),
          ...d.attempts.map(a => ({ t: a.submittedAt, txt: `Finished "${a.title}" · ${a.result.score}/${a.result.max}`, e: '📝' }))]
          .sort((a, b) => b.t - a.t).slice(0, 40).map(x => h('div', { class: 'flex gap-2' }, h('span', null, x.e), h('span', { class: 'flex-1' }, x.txt), h('span', { class: 'text-[0.7rem] muted whitespace-nowrap' }, relTime(x.t)))))),
      card('🚩 Marked out of syllabus', Object.keys(d.oos).length ? h('div', { class: 'flex flex-wrap gap-1.5' }, Object.keys(d.oos).map(k => h('span', { class: 'chip chip-soft' }, k.replace('::', ' · ')))) : h('p', { class: 'muted text-sm' }, 'No chapters flagged.'))));
}

function attemptView(view, uid, id) {
  const a = source?.users?.[uid]?.attempts.find(x => x.id === id);
  if (!a) { view.append(emptyState('alert', 'Load the data first', 'Open the dashboard and pick a data source, then tap the attempt.', h('a', { href: '#/admin', class: 'btn btn-ghost' }, 'Dashboard'))); return; }
  view.append(h('div', { class: 'chip chip-soft mb-3' }, `👀 Viewing ${nameOf(uid)}'s attempt (read-only)`));
  renderResult(view, a, { back: '#/admin', backLabel: 'Dashboard', name: null, readOnly: true });
}

// ---------------------------------------------------------------- upload
async function upload(view) {
  const syllabus = await getSyllabus().catch(() => null);
  view.append(h('div', { class: 'mb-4 fade-up' }, h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Upload a DPP or exam'),
    h('p', { class: 'muted text-sm' }, 'Copy the AI prompt, give it a topic, then paste the JSON it returns here.')));
  if (!ghToken()) view.append(tokenNotice());

  const copyBtn = h('button', { class: 'btn btn-primary' }, '📋 Copy AI prompt');
  copyBtn.addEventListener('click', async () => {
    try { const t = await (await fetch('docs/AI_PROMPT.md', { cache: 'no-cache' })).text(); await navigator.clipboard.writeText(t); toast('AI prompt copied. Paste it into ChatGPT, Claude or Gemini and add your topic.', 'ok', 4000); }
    catch { window.open(`${repoUrl()}/blob/main/docs/AI_PROMPT.md`, '_blank', 'noopener'); }
  });
  view.append(h('div', { class: 'card card-pad mb-4 fade-up' },
    h('ol', { class: 'text-sm space-y-1.5 list-decimal pl-5 leading-relaxed' },
      h('li', null, 'Tap ', h('b', null, 'Copy AI prompt'), ' and paste it into any AI chat.'),
      h('li', null, 'Under it, write e.g. ', h('code', { class: 'text-brand-300' }, 'DPP · Physics · Laws of Motion · 15 questions · date 2026-12-16'), ' or ', h('code', { class: 'text-brand-300' }, 'EXAM · Mock 3 · full syllabus · 45 questions · opens 2026-12-27 09:00')),
      h('li', null, 'Paste the JSON it returns below (or upload the .json file), check the preview, then Publish.')),
    h('div', { class: 'flex gap-2 mt-3 flex-wrap' }, copyBtn, h('a', { class: 'btn btn-ghost', href: `${repoUrl()}/blob/main/docs/AI_PROMPT.md`, target: '_blank', rel: 'noopener' }, 'View prompt ↗'))));

  const ta = h('textarea', { class: 'input', rows: 10, placeholder: '{ "id": "2026-12-16-phy-laws-of-motion", "kind": "dpp", … }', spellcheck: 'false' });
  const fileIn = h('input', { type: 'file', accept: '.json,application/json,text/plain', class: 'hidden' });
  fileIn.addEventListener('change', async () => { if (fileIn.files[0]) { ta.value = await fileIn.files[0].text(); check(); } });
  const out = h('div', { class: 'mt-4' });
  view.append(h('div', { class: 'card card-pad fade-up' }, ta,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-2' }, h('button', { class: 'btn btn-ghost', onclick: () => fileIn.click() }, icon('upload', 'w-4 h-4'), 'Choose file'), h('button', { class: 'btn btn-primary', onclick: () => check() }, icon('check', 'w-4 h-4'), 'Check')), fileIn), out);

  const pre = sessionStorage.getItem(UPLOAD_DRAFT);
  if (pre) { sessionStorage.removeItem(UPLOAD_DRAFT); ta.value = pre; setTimeout(check, 0); }

  function check() {
    let text = ta.value.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const s = text.indexOf('{'), e = text.lastIndexOf('}');
    if (s > 0 || (e >= 0 && e < text.length - 1)) text = text.slice(s, e + 1);
    let doc;
    try { doc = JSON.parse(text); } catch (err) { out.replaceChildren(card(null, h('p', { class: 'text-rose-300 font-bold text-sm' }, `✗ Not valid JSON: ${err.message}`), h('p', { class: 'muted text-xs mt-1' }, 'Ask the AI: "Return only the corrected JSON, nothing else."'))); return; }
    const { errors, warnings, kind } = validatePaper(doc, syllabus);
    const path = `data/${kind === 'exam' ? 'exams' : 'dpps'}/${doc.id}.json`;
    const pretty = JSON.stringify(doc, null, 2) + '\n';
    const pub = h('button', { class: 'btn btn-primary', disabled: errors.length > 0 }, icon('upload', 'w-4 h-4'), 'Publish to site');
    const assignOn = h('input', { type: 'checkbox', class: 'w-4 h-4 accent-violet-500' }); assignOn.checked = true;
    const assignDate = h('input', { class: 'input py-1.5 w-auto', type: 'date', value: doc.date || localDate() });
    pub.addEventListener('click', async () => {
      if (!ghToken()) { toast('Add your GitHub token in Settings first.', 'bad', 4000); location.hash = '#/settings'; return; }
      const idx = await getIndex().catch(() => ({ dpps: [], exams: [] }));
      const exists = [...idx.dpps, ...idx.exams].some(p => p.id === doc.id);
      if (exists && !(await confirmDialog({ title: 'Replace existing?', body: `"${doc.id}" is already published. Replace it?`, ok: 'Replace', danger: true }))) return;
      pub.disabled = true; pub.textContent = 'Publishing…';
      try {
        await putFile(path, pretty, `${exists ? 'Update' : 'Add'} ${kind} ${doc.id}`);
        if (assignOn.checked && assignDate.value) {
          pub.textContent = 'Adding to task…';
          const cfg = JSON.parse((await getFile('config/app.json')) || '{}');
          const t = ((cfg.tasks ||= {})[assignDate.value] ||= { title: `Plan for ${niceDate(assignDate.value)}`, message: 'You can do it, {nick}! 💜', items: [] });
          t.items ||= [];
          if (!t.items.some(x => x.id === doc.id)) t.items.push({ type: kind, id: doc.id });
          await putFile('config/app.json', JSON.stringify(cfg, null, 2) + '\n', `Assign ${doc.id} to ${assignDate.value}`);
          draft = null;
        }
        toast(`Published${assignOn.checked ? ` and added to ${niceDate(assignDate.value)}'s task` : ''}! Live in about 1–2 minutes.`, 'ok', 6000); pub.textContent = '✓ Published';
      }
      catch (err) { toast(err.message, 'bad', 6000); pub.disabled = false; pub.textContent = 'Publish to site'; }
    });
    const dl = h('button', { class: 'btn btn-ghost', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([pretty], { type: 'application/json' })), download: `${doc.id || 'paper'}.json` }); document.body.append(a); a.click(); a.remove(); } }, icon('download', 'w-4 h-4'), 'Download');
    const qs = Array.isArray(doc.questions) ? doc.questions : [];
    out.replaceChildren(h('div', { class: 'space-y-4' },
      card(errors.length ? `✗ ${errors.length} problem(s) to fix` : '✓ Looks good',
        errors.length ? h('ul', { class: 'text-sm text-rose-300 space-y-1 list-disc pl-5' }, errors.slice(0, 30).map(x => h('li', null, x))) : null,
        warnings.length ? h('ul', { class: 'text-xs text-amber-300 space-y-1 list-disc pl-5 mt-2' }, warnings.slice(0, 20).map(x => h('li', null, x))) : null,
        h('div', { class: 'flex flex-wrap gap-1.5 mt-3' },
          h('span', { class: 'chip chip-soft' }, kind === 'exam' ? '🏆 Exam' : '📝 DPP'), h('span', { class: 'chip chip-soft' }, `${qs.length} questions`),
          doc.date ? h('span', { class: 'chip chip-soft' }, niceDate(doc.date)) : null, doc.availableFrom ? h('span', { class: 'chip chip-soft' }, `opens ${new Date(doc.availableFrom).toLocaleString()}`) : null,
          h('span', { class: 'chip chip-soft' }, path)),
        h('label', { class: 'flex items-center gap-2 text-sm mt-3 flex-wrap' }, assignOn, 'Also add to the daily task on', assignDate),
        errors.length ? h('p', { class: 'text-xs muted mt-2' }, 'Tip: paste these problems back to the AI and ask it to fix them and return only JSON.') : null,
        h('div', { class: 'grid grid-cols-2 gap-2 mt-3' }, pub, dl)),
      qs.length ? card(`Preview · ${doc.title || ''}`, h('div', { class: 'space-y-3' }, qs.slice(0, 50).map((q, i) => h('details', { class: 'rounded-xl px-3 py-2', style: { background: 'rgb(var(--line) / .04)' } },
        h('summary', { class: 'cursor-pointer text-sm font-semibold flex gap-2 items-center flex-wrap' }, `Q${i + 1}`, q.subject ? subjChip(q.subject) : null, q.difficulty ? diffChip(q.difficulty) : null, h('span', { class: 'muted text-xs' }, q.chapter || '')),
        rich('div', 'qtext text-sm mt-2', q.question || ''),
        h('div', { class: 'grid gap-1 mt-2' }, (q.options || []).map((o, j) => h('div', { class: `text-sm flex gap-2 ${j === q.correctIndex ? 'text-emerald-300 font-bold' : ''}` }, h('span', null, `${LETTERS[j]}.`), rich('span', '', o)))),
        rich('div', 'explain text-sm mt-2', q.explanation || ''))))) : null));
  }
}

// ---------------------------------------------------------------- controls
let draft = null;
async function controls(view) {
  await loadConfig(true);
  if (!draft) draft = JSON.parse(JSON.stringify(getConfig()));
  const index = await getIndex().catch(() => ({ dpps: [], exams: [] }));
  view.append(h('div', { class: 'flex items-start justify-between gap-3 mb-4 fade-up flex-wrap' },
    h('div', null, h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Controls'), h('p', { class: 'muted text-sm' }, 'Tasks, rules, users and sync. Changes go live after you save.')),
    h('button', { class: 'btn btn-ghost text-sm py-2', onclick: () => { draft = null; location.hash = '#/admin/controls'; dispatchEvent(new HashChangeEvent('hashchange')); } }, icon('refresh', 'w-4 h-4'), 'Discard edits')));

  const grid = h('div', { class: 'grid lg:grid-cols-2 gap-4 items-start' });
  if (!ghToken()) view.append(tokenNotice());
  view.append(grid);

  const lbl = t => h('label', { class: 'text-xs font-bold muted mt-3 mb-1 block' }, t);
  // personal touch (per student): name, nickname, default theme, greetings
  const THEMES = ['mint', 'midnight', 'ocean', 'blossom', 'daylight'];
  let ptUid = (draft.users || []).find(u => u.role !== 'admin')?.id;
  const ptBox = h('div');
  const drawPT = () => {
    const students = (draft.users || []).filter(u => u.role !== 'admin');
    const u = students.find(x => x.id === ptUid) || students[0];
    if (!u) { ptBox.replaceChildren(h('p', { class: 'text-sm muted' }, 'Add a student in Users first.')); return; }
    ptUid = u.id;
    const who = { uid: u.id, name: u.name, nickname: u.nickname };
    const custom = (u.greetings || []).filter(g => !GREETING_PRESETS.includes(g));
    const ticked = new Set(u.greetings || []);
    const setList = list => { if (list.length) u.greetings = list; else delete u.greetings; drawPT(); };
    const toggleG = g => setList(ticked.has(g) ? (u.greetings || []).filter(x => x !== g) : [...(u.greetings || []), g]);
    const preview = (() => { const pool = (u.greetings || []).length ? u.greetings : [GREETING_PRESETS[0]]; const day = Math.floor(Date.parse(localDate() + 'T12:00:00') / 86400000); return personalize(pool[day % pool.length], who); })();
    const row = (g, isCustom) => h('div', { class: 'flex items-center gap-2' },
      h('button', { class: 'flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg px-2 py-2 tap', 'aria-pressed': String(ticked.has(g)), onclick: () => toggleG(g) },
        h('span', { class: `check flex-none ${ticked.has(g) ? 'on' : ''}`, style: { width: '1.3rem', height: '1.3rem' } }, ticked.has(g) ? icon('check', 'w-3 h-3') : null),
        h('span', { class: 'text-sm leading-snug min-w-0' }, personalize(g, who))),
      isCustom ? h('button', { class: 'icon-btn flex-none', 'aria-label': 'Delete greeting', onclick: () => setList((u.greetings || []).filter(x => x !== g)) }, icon('trash', 'w-4 h-4')) : null);
    const customIn = h('input', { class: 'input py-2', placeholder: 'Write your own, e.g. Rise and shine, {nick} ☀️', maxlength: 90 });
    const addCustom = () => { const v = customIn.value.trim(); if (!v) return; if (!(u.greetings || []).includes(v)) setList([...(u.greetings || []), v]); else toast('Already added'); };
    customIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });
    const field = (label, value, set, ph) => h('div', null, lbl(label), h('input', { class: 'input py-2', value: value || '', placeholder: ph, onchange: e => { set(e.target.value.trim()); drawPT(); } }));
    ptBox.replaceChildren(
      students.length > 1 ? h('div', { class: 'seg mb-1' }, students.map(s => h('button', { 'aria-pressed': String(s.id === u.id), onclick: () => { ptUid = s.id; drawPT(); } }, s.nickname || s.name))) : null,
      h('div', { class: 'grid grid-cols-2 gap-2' },
        field('Display name', u.name, v => { if (v) u.name = v; }, 'Dr. Sonali Gupta'),
        field('Nickname ({nick})', u.nickname, v => { if (v) u.nickname = v; else delete u.nickname; }, 'Radha')),
      lbl('Default theme (she can still change it in Settings)'),
      h('div', { class: 'seg' }, THEMES.map(t => h('button', { 'aria-pressed': String((u.theme || 'midnight') === t), onclick: () => { if (t === 'midnight') delete u.theme; else u.theme = t; drawPT(); } }, t[0].toUpperCase() + t.slice(1)))),
      lbl('Greeting on her home screen: tick one or more (several rotate daily)'),
      h('div', { class: 'space-y-0.5' }, GREETING_PRESETS.map(g => row(g, false)), custom.map(g => row(g, true))),
      h('div', { class: 'flex gap-2 mt-2' }, customIn, h('button', { class: 'btn btn-ghost py-2 flex-none', onclick: addCustom }, '+ Add')),
      h('p', { class: 'text-[0.7rem] muted mt-1' }, '{nick} = nickname, {name} = full name, {time} = Good morning / afternoon / evening.'),
      h('div', { class: 'rounded-xl px-3 py-2.5 mt-3 text-sm', style: { background: 'rgb(var(--b500) / .1)' } },
        h('div', { class: 'text-[0.65rem] uppercase tracking-wider font-bold muted' }, 'Today she sees'),
        h('div', { class: 'font-semibold mt-0.5' }, preview),
        h('div', { class: 'text-lg font-extrabold' }, u.name)),
      h('p', { class: 'text-[0.7rem] muted mt-2' }, 'Press Save & publish below to apply.'));
  };
  drawPT();
  grid.append(card('💜 Personal touch', ptBox));

  // general
  const dateIn = h('input', { class: 'input', type: 'date', value: draft.examDate || '2027-05-02', onchange: e => { draft.examDate = e.target.value; } });
  const annIn = h('textarea', { class: 'input', rows: 2, style: { fontFamily: 'inherit', fontSize: '.9rem' }, oninput: e => { draft.announcement = e.target.value; } }, draft.announcement || '');
  const num = (obj, key, ph) => h('input', { class: 'input py-2', type: 'number', min: 0, max: 1000, placeholder: ph, value: obj[key] ?? '', oninput: e => { const v = parseInt(e.target.value, 10); if (Number.isFinite(v) && v > 0) obj[key] = v; else delete obj[key]; } });
  draft.goals ||= {}; draft.texts ||= {};
  const quotesIn = h('textarea', { class: 'input', rows: 4, style: { fontFamily: 'inherit', fontSize: '.85rem' }, oninput: e => { draft.quotes = e.target.value.split('\n').map(x => x.trim()).filter(Boolean); } }, (draft.quotes || []).join('\n'));
  const txt = (key, ph) => h('input', { class: 'input py-2', placeholder: ph, value: draft.texts[key] || '', oninput: e => { if (e.target.value.trim()) draft.texts[key] = e.target.value; else delete draft.texts[key]; } });
  grid.append(card('📣 Home screen', lbl('NEET exam date (countdown)'), dateIn, lbl('Announcement'), annIn,
    h('div', { class: 'grid grid-cols-2 gap-2' }, h('div', null, lbl('Daily study goal (min)'), num(draft.goals, 'studyMinutes', 'e.g. 120')), h('div', null, lbl('Daily questions goal'), num(draft.goals, 'questions', 'e.g. 30'))),
    lbl('Quotes (one per line, rotates daily)'), quotesIn,
    lbl('Cheering messages (one per line, rotates; use {nick} for her nickname)'), (() => h('textarea', { class: 'input', rows: 4, style: { fontFamily: 'inherit', fontSize: '.85rem' }, oninput: e => { draft.cheers = e.target.value.split('\n').map(x => x.trim()).filter(Boolean); } }, (draft.cheers || []).join('\n')))(),
    h('p', { class: 'text-[0.7rem] muted mt-1' }, 'Tip: {nick} and {name} work in the announcement, task titles, messages and all texts below.'),
    lbl('Task badge text'), txt('taskChip', "Today's task"),
    lbl('Message when all tasks are done'), txt('allDone', '🎉 All done for today…'),
    lbl('Message on days with no task'), txt('noTask', 'No task today…'),
    lbl('Goals card title'), txt('goalTitle', "Today's goals")));

  // rules
  const rulesBox = h('div', { class: 'space-y-4' });
  const drawRules = () => rulesBox.replaceChildren(...['dpp', 'exam'].map(kind => {
    const r = (draft.rules ||= {})[kind] ||= { strict: true, maxExits: 3, fullscreen: true, camera: 'optional' };
    return h('div', null, h('div', { class: 'font-bold text-sm mb-1' }, kind === 'exam' ? '🏆 Exams' : '📝 DPPs & practice'),
      h('div', { class: 'flex items-center justify-between py-1.5 text-sm' }, 'Screen-leave warnings', toggle(r.strict !== false, v => { r.strict = v; }, 'strict')),
      h('div', { class: 'flex items-center justify-between py-1.5 text-sm' }, 'Force fullscreen', toggle(r.fullscreen !== false, v => { r.fullscreen = v; }, 'fullscreen')),
      h('div', { class: 'flex items-center justify-between py-1.5 text-sm gap-2' }, 'Exits before auto-submit', h('div', { class: 'seg' }, [1, 2, 3, 4, 5].map(n => h('button', { 'aria-pressed': String(r.maxExits === n), onclick: () => { r.maxExits = n; drawRules(); } }, String(n))))),
      h('div', { class: 'flex items-center justify-between py-1.5 text-sm gap-2' }, 'Focus camera', h('div', { class: 'seg' }, ['off', 'optional', 'required'].map(c => h('button', { 'aria-pressed': String(r.camera === c), onclick: () => { r.camera = c; drawRules(); } }, c)))));
  }));
  drawRules();
  grid.append(card('🛡️ Test rules', rulesBox));

  // tasks
  const taskBox = h('div');
  const paperOpts = type => [...(type === 'exam' ? index.exams : index.dpps).map(p => [p.id, `${p.title} (${p.id})`]), ...(type === 'dpp' ? [['latest', 'Latest DPP (auto)']] : [])];
  let open = localDate();
  const drawTasks = () => {
    const t = (draft.tasks ||= {});
    const keys = Object.keys(t).sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : b.localeCompare(a)));
    const addIn = h('input', { class: 'input py-2', type: 'date', value: (() => { const x = new Date(); x.setDate(x.getDate() + 1); return localDate(x); })() });
    taskBox.replaceChildren(
      h('p', { class: 'text-xs muted mb-2' }, '"default" is shown on any day without its own plan.'),
      h('div', { class: 'flex gap-2 mb-3' }, addIn, h('button', { class: 'btn btn-primary py-2 flex-none', onclick: () => { const k = addIn.value; if (!k) return; t[k] ||= { title: `Plan for ${niceDate(k)}`, message: '', items: [{ type: 'dpp', id: 'latest' }] }; open = k; drawTasks(); } }, '+ Add day')),
      h('div', { class: 'space-y-2' }, keys.map(k => {
        const task = t[k];
        const isOpen = open === k;
        const head = h('button', { class: 'w-full flex items-center gap-2 text-left', onclick: () => { open = isOpen ? null : k; drawTasks(); } },
          h('span', { class: 'chip chip-soft' }, k === 'default' ? 'default' : niceDate(k)), h('span', { class: 'font-bold text-sm flex-1 truncate' }, task.title || ''), h('span', { class: 'text-xs muted' }, `${(task.items || []).length} item(s)`), icon(isOpen ? 'x' : 'right', 'w-4 h-4 muted'));
        if (!isOpen) return h('div', { class: 'rounded-xl px-3 py-2', style: { background: 'rgb(var(--line) / .04)' } }, head);
        task.items ||= [];
        return h('div', { class: 'rounded-xl px-3 py-3 space-y-2', style: { background: 'rgb(var(--line) / .06)' } }, head,
          h('input', { class: 'input py-2', placeholder: 'Title', value: task.title || '', oninput: e => { task.title = e.target.value; } }),
          h('input', { class: 'input py-2', placeholder: 'Message for her (optional)', value: task.message || '', oninput: e => { task.message = e.target.value; } }),
          h('div', { class: 'grid grid-cols-2 gap-2' }, num((task.goals ||= {}), 'studyMinutes', 'Study min (optional)'), num(task.goals, 'questions', 'Questions (optional)')),
          task.items.map((it, i) => {
            const type = h('select', { class: 'input py-2 w-24 flex-none', onchange: e => { task.items[i] = e.target.value === 'todo' ? { type: 'todo', text: '' } : { type: e.target.value, id: e.target.value === 'dpp' ? 'latest' : (index.exams[0]?.id || '') }; drawTasks(); } }, ['dpp', 'exam', 'todo'].map(x => h('option', { value: x }, x.toUpperCase())));
            type.value = it.type;
            let val;
            if (it.type === 'todo') val = h('input', { class: 'input py-2', placeholder: 'e.g. Read NCERT Ch 5 pages 70–80', value: it.text || '', oninput: e => { it.text = e.target.value; } });
            else { val = h('select', { class: 'input py-2', onchange: e => { it.id = e.target.value; } }, paperOpts(it.type).map(([v, l]) => h('option', { value: v }, l))); val.value = it.id; }
            return h('div', { class: 'flex gap-2 items-center' }, type, val, h('button', { class: 'icon-btn flex-none', 'aria-label': 'Remove', onclick: () => { task.items.splice(i, 1); drawTasks(); } }, icon('trash', 'w-4 h-4')));
          }),
          h('div', { class: 'flex gap-2' },
            h('button', { class: 'btn btn-ghost py-2 text-sm flex-1', onclick: () => { task.items.push({ type: 'todo', text: '' }); drawTasks(); } }, '+ Item'),
            k !== 'default' ? h('button', { class: 'btn btn-ghost py-2 text-sm text-rose-300', onclick: () => { delete t[k]; drawTasks(); } }, icon('trash', 'w-4 h-4'), 'Delete day') : null));
      })));
  };
  drawTasks();
  grid.append(card('✅ Daily tasks', taskBox));

  // users
  const userBox = h('div', { class: 'space-y-2' });
  const me = session();
  const drawUsers = () => userBox.replaceChildren(...(draft.users ||= []).map((u, i) => h('div', { class: 'flex flex-wrap items-center gap-2 rounded-xl px-3 py-2', style: { background: 'rgb(var(--line) / .04)' } },
    h('div', { class: 'min-w-0 flex-1 basis-full sm:basis-auto' }, h('div', { class: 'font-bold text-sm truncate' }, u.name), h('div', { class: 'text-[0.7rem] muted' }, `ID ${u.id} · ${u.role}${u.nickname ? ` · “${u.nickname}”` : ''}${u.theme ? ` · ${u.theme} theme` : ''}${u.resetAt ? ` · fresh start ${new Date(u.resetAt).toLocaleDateString()}` : ''}`)),
    u.role !== 'admin' ? h('button', { class: 'btn btn-ghost py-1.5 text-xs', onclick: () => { ptUid = u.id; drawPT(); ptBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 'Personalise') : null,
    h('button', { class: 'btn btn-ghost py-1.5 text-xs', onclick: async () => {
      const pw = await askText(`New password for ${u.name}`, 'At least 8 characters. Their current sign-in will end.', 'text');
      if (!pw) return; if (pw.length < 8) { toast('Use at least 8 characters', 'bad'); return; }
      draft.users[i] = { ...u, ...(await makeUser(u.id, u.name, u.role, pw)) }; toast('Password changed. Save to apply.', 'ok'); drawUsers();
    } }, 'Reset password'),
    u.role !== 'admin' ? h('button', { class: 'btn btn-ghost py-1.5 text-xs', title: 'Erase all attempts, mistakes, streak and study time', onclick: async () => {
      if (!await confirmDialog({ title: `Fresh start for ${u.name}?`, body: 'All their attempts, Mistake Bank, streak, ticks and study time will be erased on every device the next time the app opens (within about a minute if it is already open). This cannot be undone.', ok: 'Erase progress', danger: true })) return;
      u.resetAt = Date.now(); toast('Fresh start set. Save & publish to apply.', 'ok'); drawUsers();
    } }, 'Fresh start') : null,
    u.id !== me?.uid ? h('button', { class: 'icon-btn', 'aria-label': 'Remove', onclick: async () => { if (await confirmDialog({ title: `Remove ${u.name}?`, body: 'They will not be able to sign in.', ok: 'Remove', danger: true })) { draft.users.splice(i, 1); drawUsers(); drawPT(); } } }, icon('trash', 'w-4 h-4')) : null)),
    h('button', { class: 'btn btn-ghost w-full py-2 text-sm', onclick: async () => {
      const id = await askText('New user ID', 'Lowercase letters/digits, e.g. "sonali".'); if (!id || !/^[a-z0-9._-]{3,30}$/i.test(id.trim())) { if (id) toast('Invalid ID', 'bad'); return; }
      if (draft.users.some(u => u.id === id.trim().toLowerCase())) { toast('That ID exists', 'bad'); return; }
      const name = await askText('Display name', 'e.g. "Dr. Sonali Gupta"'); if (!name) return;
      const pw = await askText('Password', 'At least 8 characters.'); if (!pw || pw.length < 8) { toast('Use at least 8 characters', 'bad'); return; }
      const nick = await askText('Nickname (optional)', 'Used in cheering messages, e.g. "Radha".');
      draft.users.push({ ...(await makeUser(id, name, 'student', pw)), ...(nick?.trim() ? { nickname: nick.trim() } : {}) }); toast('User added. Save to apply.', 'ok'); drawUsers(); drawPT();
    } }, '+ Add student'));
  drawUsers();
  grid.append(card('👥 Users & passwords', h('p', { class: 'text-xs muted mb-2' }, 'Only you can change passwords. They are stored as secure hashes.'), userBox));

  // sync: guided setup
  const syncIn = h('input', { class: 'input', placeholder: 'https://script.google.com/macros/s/…/exec', value: draft.sync?.url || '', oninput: e => { (draft.sync ||= {}).url = e.target.value.trim(); syncMsg.textContent = ''; } });
  const syncMsg = h('p', { class: 'text-xs mt-2 font-semibold' });
  const needKey = async () => { const k = adminKey() || await askText('Admin password', 'Your admin password. It is turned into a one-way key inside the script; the password itself is not copied.', 'password'); if (k) setAdminKey(k); return k; };
  const copyScript = h('button', { class: 'btn btn-primary w-full text-sm py-2.5', onclick: async () => {
    const k = await needKey(); if (!k) return;
    try {
      const r = await fetch('backend/apps-script.gs', { cache: 'no-cache' }); if (!r.ok) throw new Error('Could not load the script (' + r.status + ')');
      const code = (await r.text()).replace("'PASTE_YOUR_ADMIN_KEY_SHA256_HERE'", `'${await sha256(k)}'`);
      await navigator.clipboard.writeText(code); toast('Script copied, with your key filled in ✓', 'ok'); copyScript.lastChild.textContent = '✓ Copied. Now do step 2';
    } catch (e) { toast(e.message, 'bad', 5000); }
  } }, icon('download', 'w-4 h-4'), h('span', null, '1 · Copy the script (your key is filled in)'));
  const testBtn = h('button', { class: 'btn btn-ghost w-full text-sm py-2.5 mt-2', onclick: async () => {
    const k = await needKey(); if (!k) return;
    testBtn.disabled = true; syncMsg.className = 'text-xs mt-2 font-semibold muted'; syncMsg.textContent = 'Testing…';
    const r = await testSync(syncIn.value, k);
    syncMsg.className = `text-xs mt-2 font-semibold ${r.ok ? 'text-emerald-400' : 'text-rose-400'}`;
    syncMsg.textContent = r.ok ? `${r.msg} Now press Save & publish.` : r.msg;
    testBtn.disabled = false;
  } }, '4 · Test connection');
  const step = (n, ...kids) => h('li', { class: 'flex gap-2.5 text-xs leading-relaxed' }, h('span', { class: 'w-5 h-5 flex-none rounded-full grid place-items-center text-[0.65rem] font-extrabold', style: { background: 'rgb(var(--b500) / .2)' } }, String(n)), h('div', { class: 'min-w-0' }, ...kids));
  const syncOn = isSyncUrl(draft.sync?.url);
  grid.append(card('☁️ Cloud sync: see her progress live',
    h('div', { class: `rounded-xl px-3 py-2 mb-3 text-xs font-semibold ${syncOn ? 'text-emerald-400' : 'text-amber-400'}`, style: { background: syncOn ? 'rgb(16 185 129 / .1)' : 'rgb(245 158 11 / .1)' } },
      syncOn ? '● On. Her tests, ticks and study time reach your Dashboard within seconds.' : '○ Off. Her progress stays only on her phone, so your Dashboard cannot see it. Setup is free and takes about 5 minutes, once.'),
    h('ol', { class: 'space-y-2.5' },
      step(1, copyScript),
      step(2, 'Open ', h('a', { href: 'https://sheets.new', target: '_blank', rel: 'noopener', class: 'font-bold text-brand-300 underline' }, 'a new Google Sheet ↗'), ' (your own Google account). Menu ', h('b', null, 'Extensions → Apps Script'), '. Delete what is there, paste, and press 💾 Save.'),
      step(3, h('b', null, 'Deploy → New deployment'), ' → ⚙️ type ', h('b', null, 'Web app'), ' → Execute as ', h('b', null, 'Me'), ', Who has access ', h('b', null, 'Anyone'), ' → Deploy. Allow access (Advanced → Go to project → Allow). Copy the ', h('b', null, 'Web app URL'), ' and paste it here:', syncIn),
      step(4, testBtn, syncMsg),
      step(5, h('b', null, 'Save & publish'), ' below. Her app switches sync on the next time it opens, and uploads everything she has already done.')),
    h('p', { class: 'text-[0.7rem] muted mt-3' }, 'Her data goes only to your Google Sheet: nothing public, no third party. If you change the admin password later, repeat steps 1–3 using "Manage deployments → Edit → New version".')));

  // save bar
  const save = h('button', { class: 'btn btn-primary flex-1' }, icon('upload', 'w-4 h-4'), 'Save & publish');
  save.addEventListener('click', async () => {
    if (!ghToken()) { toast('Add your GitHub token in Settings first, or use Download.', 'bad', 4500); return; }
    if (!(draft.users || []).some(u => u.role === 'admin')) { toast('Keep at least one admin.', 'bad'); return; }
    save.disabled = true;
    try { await putFile('config/app.json', JSON.stringify(draft, null, 2) + '\n', 'Update app config via admin'); useConfig(draft); toast('Saved! On this device now; on her phone in about 1–2 minutes.', 'ok', 5000); }
    catch (e) { toast(e.message, 'bad', 6000); } finally { save.disabled = false; }
  });
  view.append(h('div', { class: 'sticky bottom-20 lg:bottom-4 mt-4 z-20' }, h('div', { class: 'card px-3 py-3 flex gap-2 glass' }, save,
    h('button', { class: 'btn btn-ghost', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2) + '\n'], { type: 'application/json' })), download: 'app.json' }); document.body.append(a); a.click(); a.remove(); } }, icon('download', 'w-4 h-4')),
    h('a', { class: 'btn btn-ghost', href: editUrl('config/app.json'), target: '_blank', rel: 'noopener', title: 'Edit on GitHub' }, '↗'))));
}

// ---------------------------------------------------------------- router
export default async function admin(view, tab, a, b) {
  if (tab === 'upload') return upload(view);
  if (tab === 'create') return create(view);
  if (tab === 'controls') return controls(view);
  if (tab === 'attempt') return attemptView(view, a, b);
  return dashboard(view);
}
