// Admin area: monitor the student (dashboard), upload DPPs/exams, and control everything in config/app.json.
import { h, icon, rich, toast, emptyState, statTile, fmtDur, pct, localDate, niceDate, tabs, stagger, openOverlay, confirmDialog, relTime, pager, pageSlice, toggle, subjChip, diffChip, LETTERS } from '../ui.js';
import * as store from '../store.js';
import { getConfig, loadConfig, useConfig, GREETING_PRESETS, personalize, isPaperOos } from '../config.js';
import { isOut, applyPaperOos } from '../engine.js';
import { adminKey, setAdminKey, makeUser, sha256, session } from '../auth.js';
import { syncEnabled, readAll, testSync, isSyncUrl } from '../sync.js';
import { ghToken, putFile, getFile, editUrl, repoUrl } from '../github.js';
import create, { UPLOAD_DRAFT } from './create.js';
import controls from './controls.js';
import papers from './papers.js';
import { patchDraft } from './admin-draft.js';
import { getIndex, getSyllabus } from '../api.js';
import { validatePaper } from '../validate.js';
import { resolveTask } from '../tasks.js';
import { renderResult } from './result.js';

// ---------------------------------------------------------------- data sources
let source = null;   // { kind, label, users: { uid: data }, at }
let picked = null;
/** Open the dashboard on one student (from Controls → Students). */
export function pickStudent(uid) { picked = uid; location.hash = '#/admin'; }

const blank = () => ({ attempts: [], mistakes: {}, usage: {}, ticks: {}, logins: [], oos: {}, activity: [], now: null, lastSeen: 0 });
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
    const ts = Date.parse(r.ts) || 0;
    if (r.type !== 'login' || !x.at || x.at > Date.now() - 86400000) d.lastSeen = Math.max(d.lastSeen, ts);
    if (r.type === 'activity') { d.activity.push({ ...x, at: +x.at || ts }); continue; }
    if (r.type === 'now') { if (!d.now || (+x.at || ts) >= d.now.at) d.now = { ...x, at: +x.at || ts }; continue; }
    if (r.type === 'tasks' && x.date) d.activity.push({ kind: 'tick', date: x.date, done: (x.done || []).length, total: x.total, at: ts });
    if (r.type === 'attempt' && x.id && x.result) {
      // the same test comes again when it is re-marked (out-of-syllabus changes): the newest copy wins
      const k = d.attempts.findIndex(a => a.id === x.id);
      if (k < 0) d.attempts.push(x); else d.attempts[k] = x;
    } else if (r.type === 'usage' && x.date) d.usage[x.date] = Math.max(d.usage[x.date] || 0, +x.seconds || 0);
    else if (r.type === 'login') d.logins.push(+x.at || Date.parse(r.ts));
    else if (r.type === 'tasks' && x.date) d.ticks[x.date] = Object.fromEntries((x.done || []).map(i => [i, true]));
    else if (r.type === 'oos') d.oos = Object.fromEntries((x.chapters || []).map(c => [c, true]));
  }
  for (const d of Object.values(users)) { d.attempts.sort((a, b) => a.submittedAt - b.submittedAt); d.logins.sort(); d.activity.sort((a, b) => a.at - b.at); }
  return users;
}

function setSource(kind, label, users) {
  // your out-of-syllabus marks count at once, even before her app has re-marked and re-sent her tests
  for (const d of Object.values(users)) for (const a of d.attempts || []) applyPaperOos(a, q => isPaperOos(q));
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

export function askText(title, text, type = 'text', value = '') {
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
export const tokenNotice = () => h('div', { class: 'card px-4 py-3 mb-4 text-sm flex items-start gap-3 fade-up', style: { background: 'rgb(245 158 11 / .08)' } },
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
  if (!values.some(Boolean)) return h('div', { class: 'h-28 grid place-items-center rounded-xl text-sm muted', style: { background: 'rgb(var(--line) / .03)' } }, 'Nothing in the last 14 days yet.');
  return h('div', { class: 'flex items-end gap-1 h-28' }, values.map((v, i) =>
    h('div', { class: 'flex-1 flex flex-col items-center justify-end gap-1 h-full', title: `${labels[i]}: ${fmt(v)}` },
      h('div', { class: 'w-full rounded-t-md grow-up', style: { height: `${Math.max(v ? 6 : 2, (v / max) * 100)}%`, background: v ? color : 'rgb(var(--line) / .1)', '--i': i } }),
      h('span', { class: 'text-[0.6rem] muted font-bold' }, labels[i]))));
}

/** A list that pages itself (with optional sort choices). sorts: [[label, compareFn], …] */
function pagedList(items, renderItem, { per = 8, sorts = null, empty = 'Nothing yet.' } = {}) {
  const box = h('div');
  let page = 0, sortIdx = 0;
  const draw = () => {
    if (!items.length) { box.replaceChildren(h('p', { class: 'muted text-sm' }, empty)); return; }
    const sorted = sorts ? [...items].sort(sorts[sortIdx][1]) : items;
    page = Math.min(page, Math.ceil(sorted.length / per) - 1);
    box.replaceChildren(
      sorts ? h('div', { class: 'flex justify-end mb-2' }, h('select', { class: 'input py-1 text-xs w-auto', 'aria-label': 'Sort', onchange: e => { sortIdx = +e.target.value; page = 0; draw(); } }, sorts.map(([l], i) => h('option', { value: i, selected: i === sortIdx }, l)))) : null,
      h('div', { class: 'space-y-1.5' }, pageSlice(sorted, page, per).map(renderItem)),
      pager(sorted.length, page, per, p => { page = p; draw(); }));
  };
  draw();
  return box;
}

// ---------------------------------------------------------------- live activity
const isOnline = d => !!d && d.lastSeen > Date.now() - 150000 && d.now?.doing !== 'closed';
const clock = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const dayLabel = t => { const k = localDate(new Date(t)); return k === localDate() ? 'Today' : niceDate(k); };
function nowLine(d) {
  const n = d.now;
  if (!n) return d.lastSeen ? `Last seen ${relTime(d.lastSeen)}` : 'No live activity yet';
  if (!isOnline(d)) return `💤 Offline · last seen ${relTime(Math.max(d.lastSeen, n.at))}${n.page ? ` (${n.doing === 'closed' ? 'closed the app on ' : 'on '}${n.page})` : ''}`;
  if (n.doing === 'test') {
    const left = n.endsAt ? Math.max(0, Math.round((n.endsAt - Date.now()) / 60000)) : null;
    return `📝 Taking ${n.title} · question ${n.q} of ${n.of} · ${n.answered} answered${n.strikes ? ` · ⚠️ ${n.strikes} exit(s)` : ''}${left != null ? ` · ${left} min left` : ''}`;
  }
  return `👀 Looking at ${n.page || 'the app'}`;
}
function feedText(e) {
  switch (e.kind) {
    case 'open': return ['📱', e.how === 'signed in' ? 'Signed in' : e.how === 'came back' ? 'Came back to the app' : 'Opened the app'];
    case 'start': return ['▶️', `Started ${e.title}`, `${e.n} questions · ${e.minutes} min`];
    case 'leave': return ['⚠️', `Left the test screen (exit ${e.strikes}/${e.max})`, `${e.reason || ''} · ${e.title}`];
    case 'submit': {
      const p = e.max ? Math.round((Math.max(0, e.score) / e.max) * 100) : 0;
      return [p >= 65 ? '✅' : p >= 40 ? '🟡' : '🔴', `Submitted ${e.title}: ${e.score}/${e.max} (${p}%)`, `${e.correct} right · ${e.wrong} wrong · ${e.minutes} min${e.reason === 'time' ? " · time's up" : e.reason === 'strikes' ? ' · auto-submitted for leaving' : ''}`];
    }
    case 'tick': return ['☑️', `Updated her task list${e.date !== localDate() ? ` for ${niceDate(e.date)}` : ''}`, e.total ? `${e.done} of ${e.total} done` : `${e.done} done`];
    default: return ['•', e.kind];
  }
}
function livePanel(d) {
  const online = isOnline(d);
  const feed = [...d.activity].reverse();
  return h('div', { class: 'card card-pad mb-4 fade-up' },
    h('div', { class: 'flex items-center gap-2 mb-1' },
      h('span', { class: `w-2.5 h-2.5 rounded-full ${online ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}` }),
      h('h3', { class: 'font-extrabold' }, online ? 'Online now' : 'Right now'),
      h('span', { class: 'ml-auto text-[0.7rem] muted' }, 'updates every 10 s')),
    h('p', { class: `text-sm font-semibold ${online ? '' : 'muted'}` }, nowLine(d)),
    h('div', { class: 'text-xs font-bold muted uppercase tracking-wider mt-4 mb-1' }, 'Activity'),
    pagedList(feed, e => {
      const [ic, title, sub] = feedText(e);
      return h('div', { class: 'flex gap-2.5 py-1 text-sm' },
        h('span', { class: 'w-16 flex-none text-[0.7rem] muted tabular pt-0.5 leading-tight' }, clock(e.at), h('br'), dayLabel(e.at)),
        h('span', { class: 'flex-none' }, ic),
        h('div', { class: 'min-w-0' }, h('div', { class: 'font-semibold leading-snug' }, title), sub ? h('div', { class: 'text-[0.7rem] muted' }, sub) : null));
    }, { per: 8, empty: 'Her sign-ins, tests started, screen exits and submissions will appear here as they happen.' }));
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

  let lastDraw = 0;
  function draw() {
    lastDraw = Date.now();
    srcBox.replaceChildren(h('div', { class: 'card px-4 py-3 flex items-center gap-3 flex-wrap' },
      h('span', { class: 'text-xs font-bold muted uppercase tracking-wider' }, 'Data'),
      h('div', { class: 'seg min-w-0 basis-full sm:basis-auto sm:flex-1' },
        h('button', { 'aria-pressed': String(source?.kind === 'cloud'), onclick: () => pickSource('cloud'), disabled: !syncEnabled() }, '☁️ Cloud'),
        h('button', { 'aria-pressed': String(source?.kind === 'device'), onclick: () => pickSource('device') }, '📱 This device'),
        h('button', { 'aria-pressed': String(source?.kind === 'file'), onclick: () => pickSource('file') }, '📄 Progress file')),
      source ? h('span', { class: 'live-stamp text-[0.7rem] muted flex items-center gap-1.5' }, source.kind === 'cloud' ? h('span', { class: 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse' }) : null, source.kind === 'cloud' ? `live · checked ${relTime(source.at)}` : `loaded ${relTime(source.at)}`) : null, fileIn),
    (() => {
      const ids = [...new Set([...studentIds(), ...Object.keys(source?.users || {})])];
      if (ids.length < 2) return null;
      const sel = h('select', { class: 'input py-2 text-sm font-bold', 'aria-label': 'Student', onchange: e => { picked = e.target.value; draw(); } },
        ids.map(id => { const u = source?.users[id]; return h('option', { value: id, selected: id === picked }, `${isOnline(u) ? '🟢 ' : ''}${nameOf(id)}${u?.attempts?.length ? ` · ${u.attempts.length} test(s)` : ' · no data yet'}`); }));
      return h('label', { class: 'card px-4 py-3 mt-3 flex items-center gap-3' }, h('span', { class: 'text-xs font-bold muted uppercase tracking-wider flex-none' }, 'Student'), h('div', { class: 'flex-1 min-w-0' }, sel));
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
  // live: re-read the cloud every 10 s while the dashboard is open (redraw only when something changed)
  const live = setInterval(async () => {
    if (source?.kind !== 'cloud' || document.visibilityState !== 'visible') return;
    const r = await loadCloud(true).catch(() => false);
    if (r === true || (r === 'same' && Date.now() - lastDraw > 60000)) draw(); else if (r === 'same') srcBox.querySelector('.live-stamp')?.replaceChildren(h('span', { class: 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse' }), 'live · checked just now');
  }, 10000);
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
    if (isOut(a, i)) return;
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
    source.kind === 'cloud' ? livePanel(d) : null,
    h('div', { class: 'hero p-5 mb-4 fade-up flex items-center gap-4' },
      h('div', { class: 'w-14 h-14 rounded-2xl bg-white/20 grid place-items-center text-2xl font-extrabold' }, nameOf(uid).replace(/^Dr\.?\s*/i, '').slice(0, 1)),
      h('div', { class: 'min-w-0' }, h('div', { class: 'text-xl font-extrabold truncate' }, nameOf(uid)), h('div', { class: 'text-sm text-white/80' }, `ID ${uid} · ${source.label}`)),
      task ? h('div', { class: 'ml-auto text-right' }, h('div', { class: 'text-3xl font-extrabold' }, `${task.doneCount}/${task.items.length}`), h('div', { class: 'text-xs text-white/80' }, "today's task")) : null),
    h('div', { class: 'grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4' }, stagger(kpis)),
    h('div', { class: 'masonry' },
      card('⏱️ Minutes in app · last 14 days', bars(mins, labels, 'rgb(var(--b500))', v => `${v} min`)),
      card('📝 Tests per day · last 14 days', bars(testsPerDay, labels, '#10b981', v => `${v} test(s)`)),
      card('📈 Score trend (last 12)', recent.length ? bars(recent.map(pctOf), recent.map((_, i) => String(i + 1)), '#f59e0b', v => `${v}%`) : h('p', { class: 'muted text-sm' }, 'No tests yet.')),
      card('🧪 Subject accuracy', Object.keys(bySubj).length ? h('div', { class: 'space-y-3' }, Object.entries(bySubj).map(([k, v]) =>
        h('div', null, h('div', { class: 'flex justify-between text-sm mb-1' }, h('span', { class: 'font-bold' }, k), h('span', { class: 'muted tabular text-xs' }, `${v.c}/${v.t} · ${pct(v.c, v.t)}%`)),
          h('div', { class: 'bar' }, h('i', { style: { width: `${pct(v.c, v.t)}%`, background: k === 'Physics' ? '#38bdf8' : k === 'Chemistry' ? '#fbbf24' : '#34d399' } }))))) : h('p', { class: 'muted text-sm' }, 'No answers yet.')),
      card('🎯 Weakest chapters', weak.length ? h('div', { class: 'space-y-2' }, weak.map(x => h('div', { class: 'flex items-center gap-2 text-sm' }, subjChip(x.subject), h('span', { class: 'flex-1 truncate font-semibold' }, x.chapter), h('span', { class: 'tabular text-xs font-bold text-rose-300' }, `${pct(x.c, x.t)}%`)))) : h('p', { class: 'muted text-sm' }, 'Needs at least 2 answers per chapter.')),
      card("✅ Today's task", task ? h('div', { class: 'space-y-1.5' }, h('div', { class: 'font-bold text-sm mb-1' }, task.title), task.items.map(it => h('div', { class: 'flex items-center gap-2 text-sm' }, h('span', null, it.done ? '✅' : '⬜'), h('span', { class: it.done ? 'muted line-through' : '' }, it.label)))) : h('p', { class: 'muted text-sm' }, 'No task set for today.')),
      card('📋 All attempts', pagedList(d.attempts, a =>
        h('a', { href: `#/admin/attempt/${uid}/${a.id}`, class: 'flex items-center gap-3 rounded-xl px-3 py-2 tap', style: { background: 'rgb(var(--line) / .04)' } },
          h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'font-bold text-sm truncate' }, a.title), h('div', { class: 'text-[0.7rem] muted' }, `${new Date(a.submittedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${fmtDur(a.elapsedSec || 0)}${a.integrity?.strikes ? ` · ⚠️ ${a.integrity.strikes} exit(s)` : ''}`)),
          h('span', { class: `font-extrabold tabular ${pctOf(a) >= 65 ? 'text-emerald-300' : pctOf(a) >= 40 ? 'text-amber-300' : 'text-rose-300'}` }, `${a.result.score}/${a.result.max}`), icon('right', 'w-4 h-4 muted')),
        { per: 6, empty: 'No tests yet.', sorts: [['Newest first', (a, b) => b.submittedAt - a.submittedAt], ['Oldest first', (a, b) => a.submittedAt - b.submittedAt], ['Best score', (a, b) => pctOf(b) - pctOf(a)], ['Lowest score', (a, b) => pctOf(a) - pctOf(b)]] })),
      card('🛡️ Integrity & sign-ins', pagedList(
        [...d.attempts.filter(a => a.integrity?.strikes || a.reason === 'strikes').map(a => ({ t: a.submittedAt, txt: `${a.integrity.strikes} screen exit(s) in "${a.title}"${a.reason === 'strikes' ? ' → auto-submitted' : ''}`, e: '⚠️' })),
          ...d.logins.map(t => ({ t, txt: 'Signed in', e: '🔑' })),
          ...d.attempts.map(a => ({ t: a.submittedAt, txt: `Finished "${a.title}" · ${a.result.score}/${a.result.max}`, e: '📝' }))].sort((a, b) => b.t - a.t),
        x => h('div', { class: 'flex gap-2 text-sm' }, h('span', null, x.e), h('span', { class: 'flex-1 min-w-0' }, x.txt), h('span', { class: 'text-[0.7rem] muted whitespace-nowrap' }, relTime(x.t))),
        { per: 8, empty: 'No sign-ins or screen exits recorded yet.' })),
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
          useConfig(cfg);
          patchDraft(d => { const dt = ((d.tasks ||= {})[assignDate.value] ||= { title: t.title, message: t.message, items: [] }); dt.items ||= []; if (!dt.items.some(x => x.id === doc.id)) dt.items.push({ type: kind, id: doc.id }); });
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
// ---------------------------------------------------------------- router
export default async function admin(view, tab, a, b) {
  if (tab === 'upload') return upload(view);
  if (tab === 'create') return create(view);
  if (tab === 'controls') return controls(view, a);
  if (tab === 'papers') return papers(view);
  if (tab === 'attempt') return attemptView(view, a, b);
  return dashboard(view);
}
