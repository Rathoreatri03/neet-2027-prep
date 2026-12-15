// Admin area: monitor the student (dashboard), upload DPPs/exams, and control everything in config/app.json.
import { h, icon, rich, toast, emptyState, statTile, fmtDur, pct, localDate, niceDate, tabs, stagger, openOverlay, relTime, pager, pageSlice, toggle, subjChip, diffChip, LETTERS, dropdown, searchBox, fill } from '../ui.js';
import * as store from '../store.js';
import { getConfig, loadConfig, GREETING_PRESETS, personalize, isPaperOos } from '../config.js';
import { isOut, applyPaperOos } from '../engine.js';
import { adminKey, setAdminKey, makeUser, sha256, session, signOut } from '../auth.js';
import { syncEnabled, readAll, testSync, isSyncUrl } from '../sync.js';
import { ghToken, editUrl, repoUrl } from '../github.js';
import create, { UPLOAD_DRAFT, prefillCreate } from './create.js';
import controls from './controls.js';
import papers from './papers.js';
import { parsePasted, fillPaper, reviewPanel } from './publish.js';
import { getIndex, getSyllabus } from '../api.js';
import { resolveTask } from '../tasks.js';
import { renderResult } from './result.js';
import { mountFeedback } from './mentor-notes.js';
import { applyReviews, flagReviewCard, flagSaveBar, hasFlags } from './flag-review.js';

// ---------------------------------------------------------------- data sources
let source = null;   // { kind, label, users: { uid: data }, at }
let picked = null;
/** Open the dashboard on one student (from Controls → Students). */
export function pickStudent(uid) { picked = uid; location.hash = '#/admin'; }

const blank = () => ({ attempts: [], mistakes: {}, usage: {}, ticks: {}, logins: [], oos: {}, study: {}, activity: [], now: null, lastSeen: 0 });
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
    else if (r.type === 'study' && x.date) { d.study[x.date] = { items: Array.isArray(x.items) ? x.items : [], sent: +x.sent || 0 }; d.activity.push({ kind: 'study', date: x.date, n: (x.items || []).length, sent: +x.sent || 0, at: ts }); }
  }
  for (const d of Object.values(users)) { d.attempts.sort((a, b) => a.submittedAt - b.submittedAt); d.logins.sort(); d.activity.sort((a, b) => a.at - b.at); }
  return users;
}

function setSource(kind, label, users) {
  // your out-of-syllabus marks count at once, even before her app has re-marked and re-sent her tests
  for (const d of Object.values(users)) for (const a of d.attempts || []) applyPaperOos(a, q => isPaperOos(q));
  applyReviews(users); // …and your decisions on her flags (config.flagReviews, or the unsaved draft)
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
export const tokenNotice = () => {
  const me = session();
  // the token is already saved (encrypted) for this admin: this browser only needs one fresh sign-in to unlock it
  const saved = !!(getConfig().users || []).find(u => u.id === me?.uid)?.vault;
  return h('div', { class: 'card px-4 py-3 mb-4 text-sm flex items-start gap-3 fade-up', style: { background: 'rgb(245 158 11 / .08)' } },
    h('span', { class: 'text-lg' }, '🔑'),
    h('div', { class: 'min-w-0 flex-1' },
      h('div', { class: 'font-bold' }, saved ? 'Your GitHub token is saved. Sign in once here to unlock it' : 'One-time step before you can publish'),
      h('p', { class: 'text-xs muted mt-0.5 leading-relaxed' }, saved ? 'You were signed in on this browser before the token was saved. Sign in again and publishing works; no need to paste the token.'
        : 'Publishing writes files to your GitHub repo, so this device needs a GitHub token. Add it once and it is remembered (encrypted) for your admin login. Without it you can still edit and use ⬇ Download.'),
      saved ? h('button', { class: 'btn btn-primary text-xs py-1.5 px-3 mt-2', onclick: () => { signOut(); location.hash = '#/login'; location.reload(); } }, 'Sign in again')
        : h('a', { href: '#/settings', class: 'btn btn-primary text-xs py-1.5 px-3 mt-2' }, 'Add token in Settings')));
};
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
function pagedList(items, renderItem, { per = 8, sorts = null, empty = 'Nothing yet.', search = null, textOf = null } = {}) {
  const box = h('div'), wrap = h('div');
  let page = 0, sortIdx = 0, query = '';
  const draw = () => {
    if (!items.length) { box.replaceChildren(h('p', { class: 'muted text-sm' }, empty)); return; }
    const needle = query.trim().toLowerCase();
    const found = needle ? items.filter(x => textOf(x).toLowerCase().includes(needle)) : items;
    const sorted = sorts ? [...found].sort(sorts[sortIdx][1]) : found;
    page = Math.max(0, Math.min(page, Math.ceil(sorted.length / per) - 1));
    box.replaceChildren(
      sorts ? h('div', { class: 'flex justify-end mb-2' }, dropdown({ value: sortIdx, label: 'Sort', size: 'sm', options: sorts.map(([l], i) => ({ value: i, label: l })), onChange: v => { sortIdx = +v; page = 0; draw(); } })) : null,
      sorted.length ? h('div', { class: 'space-y-1.5' }, pageSlice(sorted, page, per).map(renderItem)) : h('p', { class: 'muted text-sm py-3 text-center' }, 'No match.'),
      pager(sorted.length, page, per, p => { page = p; draw(); }));
  };
  draw();
  fill(wrap, search && items.length ? h('div', { class: 'mb-2' }, searchBox(search, '', v => { query = v; page = 0; draw(); })) : null, box);
  return wrap;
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
    case 'study': return ['📖', e.sent ? 'Submitted what she studied' : 'Ticked a topic she studied', `${e.n} topic(s)${e.date !== localDate() ? ` · ${niceDate(e.date)}` : ''}`];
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
        h('button', { 'aria-pressed': String(source?.kind === 'cloud'), title: syncEnabled() ? 'Her live progress' : 'Cloud sync is not set up yet', onclick: () => { if (syncEnabled()) pickSource('cloud'); else location.hash = '#/admin/controls/sync'; } }, syncEnabled() ? '☁️ Cloud' : '☁️ Cloud · set up'),
        h('button', { 'aria-pressed': String(source?.kind === 'device'), onclick: () => pickSource('device') }, '📱 This device'),
        h('button', { 'aria-pressed': String(source?.kind === 'file'), onclick: () => pickSource('file') }, '📄 Progress file')),
      source ? h('span', { class: 'live-stamp text-[0.7rem] muted flex items-center gap-1.5' }, source.kind === 'cloud' ? h('span', { class: 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse' }) : null, source.kind === 'cloud' ? `live · checked ${relTime(source.at)}` : `loaded ${relTime(source.at)}`) : null, fileIn),
    (() => {
      const ids = [...new Set([...studentIds(), ...Object.keys(source?.users || {})])];
      if (ids.length < 2) return null;
      const cu = id => (getConfig().users || []).find(x => x.id === id);
      const sel = dropdown({ value: picked, label: 'Student', title: 'Choose a student', search: true, placeholder: 'Search students…', onChange: v => { picked = v; draw(); },
        options: ids.map(id => { const u = source?.users[id], c = cu(id); return { value: id, label: nameOf(id), sub: [c?.nickname ? `“${c.nickname}”` : null, `ID ${id}`, isOnline(u) ? 'online now' : u?.lastSeen ? `seen ${relTime(u.lastSeen)}` : null].filter(Boolean).join(' · '), dot: isOnline(u) ? '#10b981' : u?.attempts?.length ? 'rgb(var(--mut))' : undefined, badge: u?.attempts?.length ? `${u.attempts.length} test${u.attempts.length > 1 ? 's' : ''}` : 'no data yet' }; }) });
      return h('div', { class: 'card px-4 py-3 mt-3 flex items-center gap-3' }, h('span', { class: 'text-xs font-bold muted uppercase tracking-wider flex-none' }, 'Student'), h('div', { class: 'flex-1 min-w-0' }, sel));
    })(),
    !syncEnabled() ? h('p', { class: 'text-xs muted mt-2 px-1' }, '☁️ Cloud sync is off, so her progress stays on her phone. Tap “Cloud · set up” (about 5 minutes, free). Your GitHub token is separate: it only publishes DPPs and settings. Until then, she can send you her progress file (Settings → Download my progress file) and you load it with 📄.') : null);
    if (!source) { body.replaceChildren(emptyState('grid', 'Pick a data source', syncEnabled() ? 'Load from the cloud to see her latest progress.' : 'Load a progress file she sent you, or this device\'s data.')); return; }
    const d = picked && source.users[picked];
    if (!d) {
      const why = source.kind === 'cloud'
        ? `${nameOf(picked)} is set up, but nothing from her has reached the cloud yet. It appears here within a few seconds of her next sign-in, test, or task tick. If she has used the app before, her old progress is uploaded automatically on her next visit.`
        : source.kind === 'device'
          ? `${nameOf(picked)} is set up, but her progress is saved on HER phone, not on this device. ${syncEnabled() ? 'Switch to ☁️ Cloud above to see it live.' : 'Turn on Cloud sync (Controls → Cloud sync, about 5 minutes, free) to see it here live. Until then, ask her for her progress file and load it with 📄.'}`
          : `This progress file has no data for ${nameOf(picked)}.`;
      body.replaceChildren(emptyState('user', `No data from ${nameOf(picked)} yet`, why, !syncEnabled() ? h('a', { href: '#/admin/controls/sync', class: 'btn btn-primary' }, '☁️ Set up cloud sync') : null));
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

// ---------------------------------------------------------------- one student's dashboard (tabs)
let dashTab = 'overview';
const SUBJ_COLOR = { Physics: '#38bdf8', Chemistry: '#fbbf24', Biology: '#34d399' };
const scoreCls = p => (p >= 65 ? 'text-emerald-300' : p >= 40 ? 'text-amber-300' : 'text-rose-300');
const soft = { background: 'rgb(var(--line) / .04)' };
const stampOf = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Score trend as a line chart (0–100 %), with the 40 % and 65 % lines. */
function lineChart(points) {
  if (!points.length) return h('div', { class: 'h-36 grid place-items-center rounded-xl text-sm muted', style: soft }, 'No tests yet.');
  const W = 320, H = 130, L = 26, R = 8, T = 8, B = 18;
  const x = i => (points.length < 2 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (points.length - 1));
  const y = v => T + (1 - v / 100) * (H - T - B);
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'w-full h-auto block', role: 'img', 'aria-label': 'Score trend' });
  for (const g of [0, 40, 65, 100]) {
    svg.append(el('line', { x1: L, x2: W - R, y1: y(g), y2: y(g), stroke: g === 40 ? 'rgb(251 113 133 / .35)' : g === 65 ? 'rgb(52 211 153 / .35)' : 'rgb(var(--line) / .12)', 'stroke-dasharray': g === 40 || g === 65 ? '4 4' : '' }));
    svg.append(el('text', { x: L - 4, y: y(g) + 3, 'text-anchor': 'end', 'font-size': 8, fill: 'currentColor', opacity: 0.55 }, `${g}`));
  }
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  if (points.length > 1) {
    svg.append(el('path', { d: `${d} L${x(points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`, fill: 'rgb(var(--b500) / .12)' }));
    svg.append(el('path', { d, fill: 'none', stroke: 'rgb(var(--b500))', 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  points.forEach((p, i) => {
    const c = el('circle', { cx: x(i), cy: y(p.v), r: 3.6, fill: p.v >= 65 ? '#34d399' : p.v >= 40 ? '#fbbf24' : '#fb7185', stroke: 'rgb(var(--s2, 15 23 42))', 'stroke-width': 1.2 });
    c.append(el('title', {}, `${p.label}: ${p.v}%`));
    svg.append(c);
    if (points.length <= 12 || i % 2 === points.length % 2 - 1 || i === points.length - 1) svg.append(el('text', { x: x(i), y: H - 5, 'text-anchor': 'middle', 'font-size': 7.5, fill: 'currentColor', opacity: 0.55 }, String(i + 1)));
  });
  return h('div', null, svg);
}

/** Accuracy row: name, bar, "c/t · %". */
function accRow(left, c, t, color, extra = null) {
  const p = pct(c, t);
  return h('div', { class: 'min-w-0' },
    h('div', { class: 'flex items-center gap-2 text-sm mb-1 min-w-0' }, left, h('span', { class: `ml-auto flex-none tabular text-xs font-bold ${scoreCls(p)}` }, `${p}%`), h('span', { class: 'flex-none muted tabular text-[0.7rem]' }, `${c}/${t}`), extra),
    h('div', { class: 'bar' }, h('i', { style: { width: `${Math.max(3, p)}%`, background: color } })));
}

/** Everything the tabs need, worked out once. */
function analyse(d) {
  const bySubj = {}, byCh = {}, byTopic = {}, wrongQ = {};
  d.attempts.forEach(a => (a.questions || []).forEach((q, i) => {
    if (isOut(a, i)) return;
    const pick = a.answers?.[i];
    const ok = pick === q.correctIndex;
    const S = (bySubj[q.subject] ||= { c: 0, t: 0 }); S.t++; if (ok) S.c++;
    const C = (byCh[`${q.subject}::${q.chapter}`] ||= { c: 0, t: 0, s: q.subject, ch: q.chapter }); C.t++; if (ok) C.c++;
    if (q.topic) { const T = (byTopic[`${q.subject}::${q.chapter}::${q.topic}`] ||= { c: 0, t: 0, s: q.subject, ch: q.chapter, tp: q.topic }); T.t++; if (ok) T.c++; }
    if (ok) return;
    const key = q.uid || `${q.subject}|${q.question}`;
    const W = (wrongQ[key] ||= { key, q, wrong: 0, skipped: 0, seen: 0, last: 0, pick: null, tests: new Set() });
    if (pick == null) W.skipped++; else W.wrong++;
    W.tests.add(a.title);
    if (a.submittedAt >= W.last) { W.last = a.submittedAt; W.pick = pick; W.q = q; }
  }));
  // how often she saw each failed question (to show "wrong 2 of 3")
  d.attempts.forEach(a => (a.questions || []).forEach((q, i) => { if (isOut(a, i)) return; const W = wrongQ[q.uid || `${q.subject}|${q.question}`]; if (W) W.seen++; }));
  const rank = (a, b) => a.c / a.t - b.c / b.t || b.t - a.t;
  return {
    bySubj,
    chapters: Object.values(byCh).filter(x => x.t >= 2).sort(rank),
    topics: Object.values(byTopic).filter(x => x.t >= 2).sort(rank),
    wrong: Object.values(wrongQ).filter(w => w.wrong + w.skipped > 0),
  };
}

async function renderStudent(body, uid, d) {
  const s = summarize(d);
  const index = await getIndex().catch(() => ({ dpps: [], exams: [] }));
  const today = localDate();
  const task = resolveTask(today, index, d);
  const A = analyse(d);
  const studyDays = Object.entries(d.study || {}).filter(([, v]) => v?.items?.length).sort((a, b) => b[0].localeCompare(a[0]));
  const todayStudy = (d.study || {})[today];
  const online = isOnline(d);
  const redraw = () => renderStudent(body, uid, d);

  const hero = h('div', { class: 'hero p-4 sm:p-5 mb-3 fade-up' },
    h('div', { class: 'flex items-center gap-3 sm:gap-4' },
      h('div', { class: 'relative flex-none w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/20 grid place-items-center text-2xl font-extrabold' }, nameOf(uid).replace(/^Dr\.?\s*/i, '').slice(0, 1),
        h('span', { class: `absolute -right-1 -bottom-1 w-3.5 h-3.5 rounded-full ring-2 ring-white/70 ${online ? 'bg-emerald-400' : 'bg-slate-400'}` })),
      h('div', { class: 'min-w-0 flex-1' },
        h('div', { class: 'text-lg sm:text-xl font-extrabold truncate' }, nameOf(uid)),
        h('div', { class: 'text-xs sm:text-sm text-white/85 truncate' }, source.kind === 'cloud' ? nowLine(d) : `ID ${uid} · ${source.label}`)),
      task ? h('div', { class: 'flex-none text-right' }, h('div', { class: 'text-2xl sm:text-3xl font-extrabold tabular' }, `${task.doneCount}/${task.items.length}`), h('div', { class: 'text-[0.7rem] text-white/80' }, "today's task")) : null),
    h('div', { class: 'flex gap-2 mt-3 flex-wrap' },
      h('a', { href: `#/admin/controls/students/${encodeURIComponent(uid)}`, class: 'btn text-xs py-1.5 px-3 bg-white/20 hover:bg-white/30 text-white' }, '⏰ Study alarm / message'),
      h('a', { href: '#/admin/controls/tasks', class: 'btn text-xs py-1.5 px-3 bg-white/20 hover:bg-white/30 text-white' }, '📋 Set daily task'),
      h('button', { type: 'button', class: 'btn text-xs py-1.5 px-3 bg-white/20 hover:bg-white/30 text-white', onclick: () => prefillCreate([]) }, '📝 New DPP')));

  const kpis = [
    statTile('Today', fmtDur(s.today), task ? `task ${task.doneCount}/${task.items.length} done` : todayStudy?.items?.length ? `${todayStudy.items.length} topic(s) studied` : 'no task set'),
    statTile('Avg score', s.tests ? `${s.avg}%` : '–', s.tests ? `accuracy ${s.accuracy}% · ${s.tests} test(s)` : 'no tests yet', s.tests ? scoreCls(s.avg) : ''),
    statTile('Streak', `🔥 ${s.streak.current}`, `best ${s.streak.best} day(s)`),
    statTile('Last active', s.last ? relTime(s.last) : 'never', s.last ? stampOf(s.last) : ''),
  ];
  kpis.forEach(t => t.classList.add('pop-in'));

  const TABS = [
    { id: 'overview', label: '📊 Overview' },
    { id: 'weak', label: `🎯 Weak spots${A.wrong.length ? ` · ${A.wrong.length}` : ''}` },
    { id: 'tests', label: `📝 Tests · ${d.attempts.length}` },
    { id: 'study', label: `📖 Study log${studyDays.length ? ` · ${studyDays.length}` : ''}` },
    { id: 'activity', label: `${online ? '🟢' : '🕑'} Activity` },
  ];
  const pane = h('div', { class: 'fade-up' });
  const tabBar = h('div', { class: 'dash-tabs mb-3' });
  const pick = id => { dashTab = id; drawTabs(); drawPane(); };
  const drawTabs = () => tabBar.replaceChildren(tabs(TABS, dashTab, pick));

  function overview() {
    const days = [...Array(14)].map((_, i) => { const x = new Date(); x.setDate(x.getDate() - 13 + i); return localDate(x); });
    const mins = days.map(k => Math.round((d.usage[k] || 0) / 60));
    const labels = days.map(k => String(+k.slice(8)));
    const recent = d.attempts.slice(-15);
    const totalMin = mins.reduce((a, b) => a + b, 0);
    return h('div', { class: 'grid md:grid-cols-2 gap-3' },
      card("✅ Today", task ? h('div', { class: 'space-y-1.5' },
        h('div', { class: 'font-bold text-sm mb-1' }, task.title),
        task.items.map(it => h('div', { class: 'flex items-center gap-2 text-sm' }, h('span', null, it.done ? '✅' : '⬜'), h('span', { class: `min-w-0 flex-1 truncate ${it.done ? 'muted line-through' : ''}` }, it.label))))
        : h('p', { class: 'muted text-sm' }, 'No task set for today. ', h('a', { href: '#/admin/controls/tasks', class: 'text-brand-300 font-bold' }, 'Set one →')),
        h('div', { class: 'mt-3 pt-3', style: { borderTop: '1px solid rgb(var(--line) / .08)' } },
          h('div', { class: 'text-xs font-bold muted uppercase tracking-wider mb-1.5' }, todayStudy?.sent ? `📖 Studied today · sent ${clock(todayStudy.sent)}` : '📖 Studied today'),
          todayStudy?.items?.length ? h('div', { class: 'flex flex-wrap gap-1.5' }, todayStudy.items.map(x => h('span', { class: 'chip chip-soft' }, `${x.custom ? '✏️ ' : ''}${x.t || x.c}`)))
            : h('p', { class: 'muted text-xs' }, 'Nothing ticked yet today.'))),
      card('📈 Score trend', h('div', { class: 'text-[0.7rem] muted -mt-2 mb-2' }, `last ${recent.length} test(s) · dashed lines: 40% and 65%`), lineChart(recent.map(a => ({ v: pctOf(a), label: a.title })))),
      card('⏱️ Time in app · last 14 days', h('div', { class: 'text-[0.7rem] muted -mt-2 mb-2' }, `${fmtDur(totalMin * 60)} in 14 days · ${fmtDur(s.studySec)} in all`), bars(mins, labels, 'rgb(var(--b500))', v => `${v} min`)),
      card('🧪 Subject accuracy', Object.keys(A.bySubj).length ? h('div', { class: 'space-y-3' }, Object.entries(A.bySubj).sort((a, b) => a[1].c / a[1].t - b[1].c / b[1].t).map(([k, v]) => accRow(h('span', { class: 'font-bold' }, k), v.c, v.t, SUBJ_COLOR[k] || 'rgb(var(--b500))'))) : h('p', { class: 'muted text-sm' }, 'No answers yet.'),
        h('div', { class: 'grid grid-cols-2 gap-2 mt-4 text-center' },
          h('div', { class: 'rounded-xl py-2', style: soft }, h('div', { class: 'text-lg font-extrabold tabular' }, s.focus != null ? `${s.focus}%` : '–'), h('div', { class: 'text-[0.68rem] muted' }, '👀 camera focus')),
          h('div', { class: 'rounded-xl py-2', style: soft }, h('div', { class: `text-lg font-extrabold tabular ${s.exits ? 'text-rose-300' : 'text-emerald-300'}` }, String(s.exits)), h('div', { class: 'text-[0.68rem] muted' }, '⚠️ screen exits')))));
  }

  function weak() {
    let mode = A.topics.length ? 'topics' : 'chapters';
    const listBox = h('div');
    const rowsOf = () => (mode === 'topics' ? A.topics : A.chapters);
    const itemOf = x => ({ s: x.s, c: x.ch, t: x.tp || '' });
    const drawList = () => {
      const rows = rowsOf();
      listBox.replaceChildren(
        h('div', { class: 'flex items-center gap-2 mb-3 flex-wrap' },
          h('div', { class: 'seg' },
            h('button', { 'aria-pressed': String(mode === 'topics'), onclick: () => { mode = 'topics'; drawList(); } }, 'Topics'),
            h('button', { 'aria-pressed': String(mode === 'chapters'), onclick: () => { mode = 'chapters'; drawList(); } }, 'Chapters')),
          rows.length ? h('button', { type: 'button', class: 'btn btn-primary text-xs py-1.5 px-3 ml-auto', onclick: () => prefillCreate(rows.slice(0, 5).map(itemOf), `Focus on her weak ${mode}: she scored lowest here.`) }, `📝 DPP on weakest ${Math.min(5, rows.length)}`) : null),
        rows.length ? pagedList(rows, x => h('div', { class: 'rounded-xl px-3 py-2', style: soft },
          accRow(h('span', { class: 'flex items-center gap-2 min-w-0' }, subjChip(x.s), h('span', { class: 'font-semibold truncate' }, x.tp || x.ch)), x.c, x.t, SUBJ_COLOR[x.s],
            h('button', { type: 'button', class: 'icon-btn flex-none text-xs', title: 'Make a DPP on this', 'aria-label': 'Make a DPP on this', onclick: () => prefillCreate([itemOf(x)], `She is weak here: ${x.c}/${x.t} right.`) }, '📝')),
          x.tp ? h('div', { class: 'text-[0.68rem] muted mt-1 truncate' }, x.ch) : null),
          { per: 6, search: `Search ${mode}…`, textOf: x => `${x.s} ${x.ch} ${x.tp || ''}` })
          : h('p', { class: 'muted text-sm' }, 'Needs at least 2 answers in a chapter or topic. Shows up after a few tests.'));
    };
    drawList();

    const qRow = w => {
      const q = w.q;
      const open = h('div', { class: 'hidden mt-2 space-y-1.5' },
        rich('div', 'qtext text-sm', q.question),
        (q.options || []).map((o, j) => h('div', { class: `option text-sm py-1.5 ${j === q.correctIndex ? 'correct' : j === w.pick ? 'wrong' : ''}` }, h('span', { class: 'key' }, LETTERS[j]), rich('span', 'otext', o))),
        q.explanation ? rich('div', 'explain text-xs mt-1', q.explanation) : null);
      return h('div', { class: 'rounded-xl px-3 py-2.5 tap', style: soft, onclick: e => { if (!e.target.closest('.option')) open.classList.toggle('hidden'); } },
        h('div', { class: 'flex items-center gap-2 text-[0.7rem] muted font-semibold mb-1 min-w-0' }, subjChip(q.subject), h('span', { class: 'truncate' }, `${q.chapter}${q.topic ? ` › ${q.topic}` : ''}`)),
        rich('div', 'text-sm clamp-2 leading-snug', String(q.question || '').split('\n')[0]),
        h('div', { class: 'flex items-center gap-x-3 gap-y-1 mt-1.5 text-[0.7rem] flex-wrap' },
          h('span', { class: 'font-extrabold text-rose-300' }, `✗ ${w.wrong ? `wrong ${w.wrong}×` : ''}${w.wrong && w.skipped ? ' · ' : ''}${w.skipped ? `skipped ${w.skipped}×` : ''}`),
          w.seen > 1 ? h('span', { class: 'muted' }, `seen ${w.seen}×`) : null,
          h('span', { class: 'muted' }, w.pick == null ? 'last time: skipped' : `her answer ${LETTERS[w.pick]} · correct ${LETTERS[q.correctIndex]}`),
          h('span', { class: 'muted ml-auto' }, relTime(w.last))),
        open);
    };
    const W = A.wrong;
    return h('div', { class: 'grid lg:grid-cols-2 gap-3 items-start' },
      card('🎯 Where she is weakest', h('p', { class: 'text-[0.72rem] muted -mt-2 mb-3' }, 'Lowest accuracy first. Tap 📝 to make a DPP on it.'), listBox),
      card(`❌ Questions she got wrong (${W.length})`,
        h('p', { class: 'text-[0.72rem] muted -mt-2 mb-3' }, 'Tap a question to see the options, her answer and the explanation.'),
        W.length ? h('button', { type: 'button', class: 'btn btn-ghost text-xs py-1.5 px-3 mb-3 w-full', onclick: () => {
          const seen = new Set(), items = [];
          [...W].sort((a, b) => b.wrong + b.skipped - (a.wrong + a.skipped)).forEach(w => { const k = `${w.q.subject}::${w.q.chapter}::${w.q.topic || ''}`; if (!seen.has(k) && items.length < 6) { seen.add(k); items.push({ s: w.q.subject, c: w.q.chapter, t: w.q.topic || '' }); } });
          prefillCreate(items, 'Re-test the topics of the questions she got wrong most.');
        } }, '📝 Make a DPP from her mistakes') : null,
        pagedList(W, qRow, {
          per: 6, empty: 'No wrong answers yet. 🎉', search: 'Search questions, chapters…',
          textOf: w => `${w.q.subject} ${w.q.chapter} ${w.q.topic || ''} ${w.q.question} ${[...w.tests].join(' ')}`,
          sorts: [['Most wrong', (a, b) => b.wrong + b.skipped - (a.wrong + a.skipped) || b.last - a.last], ['Latest', (a, b) => b.last - a.last], ['Physics first', (a, b) => a.q.subject.localeCompare(b.q.subject) * -1 || b.last - a.last], ['Chapter A→Z', (a, b) => `${a.q.subject}${a.q.chapter}`.localeCompare(`${b.q.subject}${b.q.chapter}`)]],
        })));
  }

  function testsPane() {
    const integrity = [...d.attempts.filter(a => a.integrity?.strikes || a.reason === 'strikes').map(a => ({ t: a.submittedAt, txt: `${a.integrity?.strikes || 0} screen exit(s) in "${a.title}"${a.reason === 'strikes' ? ' → auto-submitted' : ''}`, e: '⚠️' })),
      ...d.attempts.filter(a => a.result?.penalty).map(a => ({ t: a.submittedAt, txt: `−${a.result.penalty} marks for low focus in "${a.title}"`, e: '✂️' }))].sort((a, b) => b.t - a.t);
    return h('div', { class: 'grid lg:grid-cols-[1.4fr_1fr] gap-3 items-start' },
      card('📋 All tests', pagedList(d.attempts, a =>
        h('a', { href: `#/admin/attempt/${uid}/${a.id}`, class: 'flex items-center gap-3 rounded-xl px-3 py-2 tap', style: soft },
          h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'font-bold text-sm truncate' }, a.title),
            h('div', { class: 'text-[0.7rem] muted' }, [a.practice ? '🔁 Practice' : null, stampOf(a.submittedAt), `${a.result.correct}✓ ${a.result.wrong}✗`, a.attention?.score != null ? `👀 ${a.attention.score}%` : null, a.integrity?.strikes ? `⚠️ ${a.integrity.strikes}` : null].filter(Boolean).join(' · '))),
          h('div', { class: 'text-right flex-none' }, h('div', { class: `font-extrabold tabular ${scoreCls(pctOf(a))}` }, `${pctOf(a)}%`), h('div', { class: 'text-[0.68rem] muted tabular' }, `${a.result.score}/${a.result.max}`)),
          icon('right', 'w-4 h-4 muted flex-none')),
        { per: 8, empty: 'No tests yet.', search: 'Search tests…', textOf: a => `${a.title} ${a.kind || ''} ${a.practice ? 'practice' : ''} ${new Date(a.submittedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ${(a.questions || []).map(q => `${q.subject} ${q.chapter}`).join(' ')}`,
          sorts: [['Newest', (a, b) => b.submittedAt - a.submittedAt], ['Oldest', (a, b) => a.submittedAt - b.submittedAt], ['Lowest score', (a, b) => pctOf(a) - pctOf(b)], ['Highest score', (a, b) => pctOf(b) - pctOf(a)]] })),
      card('🛡️ Integrity', h('div', { class: 'grid grid-cols-2 gap-2 mb-3 text-center' },
        h('div', { class: 'rounded-xl py-2', style: soft }, h('div', { class: 'text-lg font-extrabold tabular' }, s.focus != null ? `${s.focus}%` : '–'), h('div', { class: 'text-[0.68rem] muted' }, 'avg camera focus')),
        h('div', { class: 'rounded-xl py-2', style: soft }, h('div', { class: `text-lg font-extrabold tabular ${s.exits ? 'text-rose-300' : 'text-emerald-300'}` }, String(s.exits)), h('div', { class: 'text-[0.68rem] muted' }, 'screen exits'))),
        pagedList(integrity, x => h('div', { class: 'flex gap-2 text-sm' }, h('span', null, x.e), h('span', { class: 'flex-1 min-w-0' }, x.txt), h('span', { class: 'text-[0.7rem] muted whitespace-nowrap' }, relTime(x.t))),
          { per: 6, empty: 'Clean so far: no screen exits or focus cuts. ✅' })));
  }

  function studyPane() {
    const oosKeys = Object.keys(d.oos || {}).filter(k => d.oos[k]);
    const total = new Set(studyDays.flatMap(([, v]) => v.items.map(x => `${x.s}::${x.c}::${x.t}`))).size;
    return h('div', { class: 'grid lg:grid-cols-[1.4fr_1fr] gap-3 items-start' },
      card('📖 What she studied, day by day',
        h('p', { class: 'text-[0.72rem] muted -mt-2 mb-3' }, `She ticks topics on her Today page or in the Syllabus and taps Submit. ${total} different topic(s) so far.`),
        pagedList(studyDays, ([date, v]) => {
          const bySub = {};
          v.items.forEach(x => (bySub[x.s || 'Other'] ||= []).push(x));
          return h('div', { class: 'rounded-xl px-3 py-2.5', style: soft },
            h('div', { class: 'flex items-center gap-2 mb-2 flex-wrap' },
              h('span', { class: 'font-extrabold text-sm' }, date === today ? 'Today' : niceDate(date)),
              v.sent ? h('span', { class: 'chip chip-soft text-[0.65rem]' }, `📨 sent ${clock(v.sent)}`) : h('span', { class: 'text-[0.68rem] muted' }, 'not submitted yet'),
              h('button', { type: 'button', class: 'btn btn-primary text-xs py-1 px-2.5 ml-auto', onclick: () => prefillCreate(v.items, `Topics she studied on ${niceDate(date)}.`) }, '📝 Make DPP')),
            Object.entries(bySub).map(([sub, xs]) => h('div', { class: 'flex items-start gap-2 mt-1' }, subjChip(sub),
              h('div', { class: 'flex flex-wrap gap-1 min-w-0' }, xs.map(x => h('span', { class: 'chip chip-soft text-[0.7rem]', title: x.c }, `${x.custom ? '✏️ ' : ''}${x.t || `${x.c} (whole)`}`))))));
        }, { per: 5, empty: 'Nothing yet. When she ticks what she studied and taps Submit, it shows here so you can make a DPP on it.', search: 'Search topics…', textOf: ([date, v]) => `${date} ${niceDate(date)} ${v.items.map(x => `${x.s} ${x.c} ${x.t}`).join(' ')}` })),
      card('🚩 She marked out of syllabus', oosKeys.length ? h('div', { class: 'flex flex-wrap gap-1.5' }, oosKeys.map(k => { const [sub, ...rest] = k.split('::'); return h('span', { class: 'chip chip-soft text-[0.7rem]' }, `${sub} · ${rest.join(' › ')}`); }))
        : h('p', { class: 'muted text-sm' }, 'Nothing marked. She can mark a whole chapter or one topic in her Syllabus.')));
  }

  function activityPane() {
    const signs = [...d.logins].sort((a, b) => b - a);
    return h('div', { class: 'grid lg:grid-cols-[1.4fr_1fr] gap-3 items-start' },
      source.kind === 'cloud' ? livePanel(d) : card('🕑 Live activity', h('p', { class: 'muted text-sm' }, 'Live activity comes from ☁️ Cloud. Pick Cloud at the top to see what she is doing right now.')),
      card(`🔑 Sign-ins (${signs.length})`, pagedList(signs, t => h('div', { class: 'flex gap-2 text-sm' }, h('span', null, '🔑'), h('span', { class: 'flex-1' }, stampOf(t)), h('span', { class: 'text-[0.7rem] muted' }, relTime(t))), { per: 8, empty: 'No sign-ins recorded yet.' })));
  }

  const drawPane = () => {
    const f = { overview, weak, tests: testsPane, study: studyPane, activity: activityPane }[dashTab] || overview;
    pane.replaceChildren(f());
    pane.classList.remove('fade-up'); void pane.offsetWidth; pane.classList.add('fade-up');
  };
  drawTabs();
  drawPane();

  body.replaceChildren(
    hero,
    h('div', { class: 'grid grid-cols-2 lg:grid-cols-4 gap-2 mb-3' }, stagger(kpis)),
    hasFlags(d) ? flagReviewCard(uid, d, redraw) : null,
    tabBar, pane,
    flagSaveBar());
}

function attemptView(view, uid, id) {
  const a = source?.users?.[uid]?.attempts.find(x => x.id === id);
  if (!a) { view.append(emptyState('alert', 'Load the data first', 'Open the dashboard and pick a data source, then tap the attempt.', h('a', { href: '#/admin', class: 'btn btn-ghost' }, 'Dashboard'))); return; }
  view.append(h('div', { class: 'chip chip-soft mb-3' }, `👀 Viewing ${nameOf(uid)}'s attempt (read-only)`));
  renderResult(view, a, { back: '#/admin', backLabel: 'Dashboard', name: null, readOnly: true });
  return mountFeedback(view, uid, a); // ✍️ feedback on this test (config.notes)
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

  const ta = h('textarea', { class: 'input', rows: 10, placeholder: 'Paste the JSON the AI returned. One paper, or several days at once. Missing details (date, id, title, time) are filled in for you.', spellcheck: 'false' });
  const fileIn = h('input', { type: 'file', accept: '.json,application/json,text/plain', class: 'hidden' });
  fileIn.addEventListener('change', async () => { if (fileIn.files[0]) { ta.value = await fileIn.files[0].text(); check(); } });
  ta.addEventListener('paste', () => setTimeout(check, 50));
  const out = h('div', { class: 'mt-4' });
  view.append(h('div', { class: 'card card-pad fade-up' }, ta,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-2' }, h('button', { class: 'btn btn-ghost', onclick: () => fileIn.click() }, icon('upload', 'w-4 h-4'), 'Choose file'), h('button', { class: 'btn btn-primary', onclick: () => check() }, icon('check', 'w-4 h-4'), 'Check')), fileIn), out);

  const pre = sessionStorage.getItem(UPLOAD_DRAFT);
  if (pre) { sessionStorage.removeItem(UPLOAD_DRAFT); ta.value = pre; setTimeout(check, 0); }

  let panel = null;
  function check() {
    panel?.stop?.();
    if (!ta.value.trim()) { out.replaceChildren(); return; }
    let docs;
    try { docs = parsePasted(ta.value).map(d => fillPaper(d)); }
    catch (err) { out.replaceChildren(card(null, h('p', { class: 'text-rose-300 font-bold text-sm' }, `✗ Not valid JSON: ${err.message}`), h('p', { class: 'muted text-xs mt-1' }, 'Ask the AI: "Return only the corrected JSON, nothing else."'))); return; }
    panel = reviewPanel(docs, { syllabus });
    out.replaceChildren(panel);
  }
}

// ---------------------------------------------------------------- controls
// ---------------------------------------------------------------- router
export default async function admin(view, tab, a, b) {
  if (tab === 'upload') return upload(view);
  if (tab === 'create') return create(view);
  if (tab === 'controls') return controls(view, a, b);
  if (tab === 'papers') return papers(view);
  if (tab === 'attempt') return attemptView(view, a, b);
  return dashboard(view);
}
