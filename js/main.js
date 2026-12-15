import { h, clear, icon, emptyState, toast, closeOverlays } from './ui.js';
import * as store from './store.js';
import { loadConfig, getConfig, isPaperOos } from './config.js';
import { clearDataCache } from './api.js';
import { session, signOut, authEnabled } from './auth.js';
import { applyPrefs, setUserTheme } from './prefs.js';
import { startSync, flush, backfill, pullMine, outboxItems, forgetSyncKey } from './sync.js';
import login from './views/login.js';
import home from './views/home.js';
import dpps from './views/dpps.js';
import exams from './views/exams.js';
import vault, { chapterPage } from './views/vault.js';
import mistakes from './views/mistakes.js';
import settings from './views/settings.js';
import { prestartPaper, prestartCustom } from './views/prestart.js';
import test from './views/test.js';
import result from './views/result.js';
import admin from './views/admin.js';
import { announceReviews } from './views/flags.js';
import { mountBells, refreshNotifications, initNotify, setupPush } from './notify.js';

const routes = [
  ['login', /^#\/login$/, login, 'public'],
  ['today', /^#\/today$/, home],
  ['dpps', /^#\/dpps$/, dpps],
  ['exams', /^#\/exams$/, exams],
  ['vault', /^#\/vault$/, vault],
  ['chapter', /^#\/vault\/(Physics|Chemistry|Biology)\/([^/]+)$/, chapterPage],
  ['mistakes', /^#\/mistakes$/, mistakes],
  ['settings', /^#\/settings$/, settings],
  ['paper', /^#\/(dpp|exam)\/([a-z0-9-]+)$/, prestartPaper],
  ['practice', /^#\/practice$/, prestartCustom],
  ['test', /^#\/test$/, test],
  ['result', /^#\/result\/([\w-]+)$/, result],
  ['admin', /^#\/admin(?:\/(\w+))?(?:\/([\w-]+))?(?:\/([\w-]+))?$/, admin, 'admin'],
];

const STUDENT_NAV = [
  ['today', '#/today', 'sun', 'Today'],
  ['dpps', '#/dpps', 'zap', 'DPP'],
  ['exams', '#/exams', 'trophy', 'Exams'],
  ['vault', '#/vault', 'book', 'Syllabus'],
  ['mistakes', '#/mistakes', 'target', 'Mistakes'],
];
const ADMIN_NAV = [
  ['admin', '#/admin', 'grid', 'Dashboard'],
  ['admin-papers', '#/admin/papers', 'book', 'Papers'],
  ['admin-create', '#/admin/create', 'sparkles', 'Create'],
  ['admin-upload', '#/admin/upload', 'upload', 'Upload'],
  ['admin-controls', '#/admin/controls', 'settings', 'Controls'],
  ['dpps', '#/dpps', 'zap', 'DPPs', 'rail'],
  ['exams', '#/exams', 'trophy', 'Exams', 'rail'],
  ['vault', '#/vault', 'book', 'Syllabus', 'rail'],
];
const TAB_OF = { today: 'today', paper: null, result: 'today', dpps: 'dpps', exams: 'exams', vault: 'vault', chapter: 'vault', practice: 'vault', mistakes: 'mistakes' };

let current = null, cleanup = null, seq = 0, me = null;

function navItems() { return me?.role === 'admin' ? ADMIN_NAV : STUDENT_NAV; }

function buildNav() {
  const items = navItems();
  const bottomItems = items.filter(x => x[4] !== 'rail');
  const bottom = document.getElementById('bottomNavInner');
  bottom.style.gridTemplateColumns = `repeat(${bottomItems.length}, minmax(0, 1fr))`;
  bottom.replaceChildren(...bottomItems.map(([id, href, ic, label]) =>
    h('a', { href, 'data-tab': id, class: 'nav-tab' }, icon(ic), h('span', null, label), id === 'mistakes' ? h('b', { class: 'nav-badge hidden', 'data-badge': '' }) : null)));
  const rail = document.getElementById('railNav');
  rail.replaceChildren(...items.map(([id, href, ic, label]) =>
    h('a', { href, 'data-tab': id, class: 'rail-link' }, icon(ic), label, id === 'mistakes' ? h('b', { class: 'nav-badge hidden', 'data-badge': '' }) : null)));
  document.getElementById('railFoot').replaceChildren(
    h('a', { href: '#/settings', class: 'card px-3 py-3 flex items-center gap-3 tap' },
      h('div', { class: 'w-10 h-10 rounded-2xl grid place-items-center font-extrabold text-white', style: { background: 'linear-gradient(135deg, rgb(var(--b500)), rgb(var(--acc)))' } }, (me?.name || 'U').replace(/^Dr\.?\s*/i, '').slice(0, 1).toUpperCase()),
      h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'font-bold text-sm truncate' }, me?.name || 'Student'), h('div', { class: 'text-xs muted' }, me?.role === 'admin' ? 'Admin · Settings' : 'Theme & settings')),
      icon('settings', 'w-4 h-4 muted')));
  const sb = document.getElementById('settingsBtn');
  sb.replaceChildren(icon('settings'));
  mountBells(me); // 🔔 notifications (students): top bar + side rail
}

export function refreshChrome() {
  if (!me) return;
  const s = store.streak();
  const chip = document.getElementById('streakChip');
  clear(chip).append(icon('flame', 'w-3.5 h-3.5'), `${s.current}`);
  chip.classList.toggle('hidden', me.role === 'admin');
  const n = store.activeMistakeCount();
  document.querySelectorAll('[data-badge]').forEach(b => { b.textContent = n > 99 ? '99+' : String(n); b.classList.toggle('hidden', n === 0); });
}

async function route() {
  const hash = location.hash || '#/today';
  me = session();
  if (!me && hash !== '#/login') { location.replace('#/login'); return; }
  if (me && hash === '#/login') { location.replace(me.role === 'admin' ? '#/admin' : '#/today'); return; }

  const active = me && store.getActive();
  if (active && hash !== '#/test') {
    if (current === 'test') toast('Finish or submit your test first.', 'warn');
    location.replace('#/test');
    return;
  }
  if (active && current === 'test') return;
  if (!active && hash === '#/test') { location.replace('#/today'); return; }

  const match = routes.map(([name, re, fn, access]) => [name, hash.match(re), fn, access]).find(([, m]) => m);
  if (!match) { location.replace(me?.role === 'admin' ? '#/admin' : '#/today'); return; }
  const [name, m, fn, access] = match;
  if (access === 'admin' && me?.role !== 'admin') { location.replace('#/today'); return; }

  closeOverlays();
  if (me && me.role !== 'admin' && name !== 'test') store.setNow({ doing: 'browsing', page: PAGE_NAMES[name] || name });
  try { cleanup?.(); } catch {}
  cleanup = null;
  current = name;
  const my = ++seq;

  document.body.classList.toggle('testing', name === 'test');
  document.body.classList.toggle('bare', name === 'login');
  document.getElementById('topbar').classList.toggle('hidden', name === 'test');
  document.getElementById('bottomnav').classList.toggle('hidden', name === 'test');
  const tab = name === 'admin' ? (m[1] && ['upload', 'controls', 'create', 'papers'].includes(m[1]) ? `admin-${m[1]}` : 'admin') : TAB_OF[name];
  document.querySelectorAll('[data-tab]').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));

  const view = document.getElementById('view');
  clear(view);
  view.className = name === 'test' || name === 'login'
    ? 'flex-1 w-full'
    : 'flex-1 w-full max-w-2xl lg:max-w-6xl mx-auto px-4 lg:px-10 pt-4 lg:pt-8 pb-28 lg:pb-12';
  window.scrollTo(0, 0);
  refreshChrome();

  try {
    // each navigation renders into its own container; a slow, superseded page then draws into a detached node
    const pageEl = h('div', { class: 'contents' });
    view.append(pageEl);
    const c = await fn(pageEl, ...m.slice(1));
    setTimeout(() => pageEl.classList.add('settled'), 1100); // later redraws (filters, ticks) don't replay the fade-in
    if (my === seq) cleanup = typeof c === 'function' ? c : null;
    else if (typeof c === 'function') c();
  } catch (e) {
    console.error(e);
    if (my === seq) clear(view).append(emptyState('alert', 'Something went wrong', e.message || String(e), h('a', { href: '#/today', class: 'btn btn-ghost' }, 'Go home')));
  }
}

const PAGE_NAMES = { today: 'Home', dpps: 'DPPs', exams: 'Exams', vault: 'Syllabus', mistakes: 'Mistake Bank', settings: 'Settings', chapter: 'a Syllabus chapter', result: 'a result', paper: 'a test start screen', practice: 'custom practice' };
// live presence for the admin: app hidden/closed vs back again
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!me || me.role === 'admin') return;
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); store.setNow({ doing: 'closed', page: current === 'test' ? 'left the test screen' : PAGE_NAMES[current] || current }); }
  else { if (hiddenAt && Date.now() - hiddenAt > 5 * 60000) store.logActivity('open', { how: 'came back' }); if (current !== 'test') store.setNow({ doing: 'browsing', page: PAGE_NAMES[current] || current }); }
});

const resetAtOf = uid => +((getConfig().users || []).find(u => u.id === uid)?.resetAt) || 0;
// questions the mentor marked out of syllabus: re-mark her past tests so scores count only the rest
// …and her own flags the mentor has reviewed (config.flagReviews[uid]): accepted ones leave her marks, she gets a toast
const applyMentorOos = () => {
  const n = store.applyPaperOosAll(q => isPaperOos(q));
  const ev = store.applyFlagReviewsAll(getConfig().flagReviews?.[store.currentUid()] || {});
  if (ev.length) setTimeout(() => announceReviews(ev), 900);
  return n + ev.length;
};
const paperOosOf = c => JSON.stringify(Object.entries(c.papers || {}).filter(([, p]) => p.oos?.length).map(([k, p]) => [k, p.oos]));

/** Called by the login view after a successful sign-in. */
export function onSignedIn(s) {
  me = session() || s;
  setUserTheme(me.theme); applyPrefs();
  store.init(s.uid, resetAtOf(s.uid));
  store.recordLogin();
  buildNav();
  if (me.role !== 'admin') { startSync(s.uid); applyMentorOos(); backfill(s.uid, store.get()); store.logActivity('open', { how: 'signed in' }); refreshNotifications(); pullOthers(true); setTimeout(() => setupPush(s.uid).catch(() => {}), 3000); }
  location.hash = s.role === 'admin' ? '#/admin' : '#/today';
}

// Her progress from her other phone/laptop (cloud) → this device.
let pulling = null, lastPull = 0;
function pullOthers(force = false) {
  if (!me || me.role === 'admin' || pulling || (!force && Date.now() - lastPull < 45000)) return pulling;
  lastPull = Date.now();
  const uid = me.uid;
  pulling = (async () => {
    const rows = await pullMine(uid);
    if (!rows || !me || me.uid !== uid) return false;
    const changed = store.mergeRemote(rows, outboxItems(uid), resetAtOf(uid));
    if (!changed) return false;
    applyMentorOos();
    refreshChrome();
    if (current !== 'test' && ['today', 'dpps', 'exams', 'mistakes', 'result', 'vault', 'paper'].includes(current)) route();
    return true;
  })().finally(() => { pulling = null; });
  return pulling;
}

export function doSignOut() {
  flush();
  if (me && me.role !== 'admin') forgetSyncKey(me.uid);
  signOut();
  me = null;
  location.hash = '#/login';
  location.reload();
}

// Study-time tracker: counts foreground minutes in the app (students only).
let lastBeat = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.round((now - lastBeat) / 1000);
  lastBeat = now;
  if (me && me.role !== 'admin' && document.visibilityState === 'visible' && dt > 0 && dt < 90) store.addUsage(dt);
}, 30000);
document.addEventListener('visibilitychange', () => { lastBeat = Date.now(); });

// Sync on every tap: a moment after she presses a button, send what changed and fetch what her other phone did.
let tapTimer = null, lastTapPull = 0;
document.addEventListener('pointerup', e => {
  if (!me || me.role === 'admin' || !e.target?.closest?.('button, a, [role=button], [role=switch], label, .tap')) return;
  clearTimeout(tapTimer);
  tapTimer = setTimeout(() => {
    flush();
    if (current !== 'test' && Date.now() - lastTapPull > 15000) { lastTapPull = Date.now(); pullOthers(true); }
  }, 1200);
}, true);

// Pick up new tasks / DPPs / exams the admin publishes while the app stays open.
let lastFresh = Date.now();
// everything in config that changes what her pages show (tasks, texts, greetings, nickname…)
const shownConfig = () => { const c = getConfig(); return JSON.stringify([paperOosOf(c), c.tasks, c.announcement, c.texts, c.cheers, c.quotes, c.goals, c.examDate, (c.users || []).map(u => [u.id, u.name, u.nickname, u.greetings, u.theme])]); };
// New version of the app published? (the deploy stamps file addresses with ?v=<commit>.) Compare the version this page
// runs with the one the site serves now; if different, reload once (never during a test, with a pop-up open, or twice in 5 min).
const RUNNING = (import.meta.url.match(/[?&]v=([\w-]+)/) || [])[1] || '';
let updating = false;
async function checkUpdate() {
  if (updating || !RUNNING) return; // unversioned copy (local testing): nothing to compare
  try {
    const html = await (await fetch(`./?check=${Date.now()}`, { cache: 'no-store' })).text();
    const live = (html.match(/js\/main\.js\?v=([\w-]+)/) || [])[1];
    if (!live || live === RUNNING) return;
    if (current === 'test' || document.querySelector('.alarm-ring, .modal, .sheet') || document.activeElement?.matches?.('input, textarea')) return;
    if (Date.now() - (+sessionStorage.getItem('neet27:reloadedAt') || 0) < 5 * 60000) return;
    updating = true;
    sessionStorage.setItem('neet27:reloadedAt', String(Date.now()));
    location.reload();
  } catch { /* offline */ }
}

async function refreshData(force = false) {
  checkUpdate();
  if (!force && Date.now() - lastFresh < 25000) return;
  lastFresh = Date.now();
  const before = shownConfig();
  await loadConfig(true);
  clearDataCache();
  const after = shownConfig();
  if (!session()) { location.replace('#/login'); return; }
  if (me && me.role !== 'admin') refreshNotifications();
  if (me && store.applyReset(resetAtOf(me.uid))) { refreshChrome(); if (current !== 'test') route(); return; }
  const remarked = me && me.role !== 'admin' ? applyMentorOos() : 0;
  if (me && me.role !== 'admin') { backfill(me.uid, store.get()); flush(); pullOthers(); } // sync just switched on, or retry
  if ((before !== after && ['today', 'dpps', 'exams'].includes(current)) || (remarked && ['today', 'dpps', 'exams', 'result', 'mistakes'].includes(current))) route();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && current !== 'test') refreshData(); });
setInterval(() => { if (document.visibilityState === 'visible' && current !== 'test') refreshData(); }, 30000); // also how fast a "Ring now" reaches an open app (GitHub answers 304 when nothing changed)

// Home-screen app on phones that draw it under the status bar but report no safe area (some Android versions):
// keep the top bar below the clock/battery so its buttons stay tappable.
function fixStatusBar() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;height:0;padding-top:env(safe-area-inset-top,0px);visibility:hidden';
  document.body.append(probe);
  const env = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  const under = standalone && env === 0 && innerHeight >= screen.height - 8 && innerWidth < 1024;
  document.documentElement.style.setProperty('--sat', under ? '28px' : 'env(safe-area-inset-top, 0px)');
}
fixStatusBar();
addEventListener('resize', fixStatusBar);

(async function boot() {
  applyPrefs();
  await loadConfig();
  me = session();
  if (me) { setUserTheme(me.theme); applyPrefs(); store.init(me.uid, resetAtOf(me.uid)); buildNav(); if (me.role !== 'admin') { startSync(me.uid); applyMentorOos(); backfill(me.uid, store.get()); store.logActivity('open', { how: 'opened the app' }); initNotify(); refreshNotifications(); pullOthers(true); } }
  if (!authEnabled() && me) { /* open mode */ }
  window.addEventListener('hashchange', route);
  window.addEventListener('storage', e => { if (e.key?.startsWith('neet27:')) refreshChrome(); });
  route();
})();
