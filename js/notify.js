// Student notification centre: 🔔 in the top bar / side rail, a sheet with the history, optional phone notifications.
// Events are found by comparing the live config + papers index with a per-user snapshot kept in localStorage
// (the first run only takes the snapshot, so nothing floods in; recent mentor messages are the exception).
import { h, icon, openOverlay, relTime, toast, toggle, localDate, niceDate, pager, pageSlice } from './ui.js';
import { getConfig, canSee, paperOosIds, personalize, notesFor, alarmsFor } from './config.js';
import { session } from './auth.js';
import * as store from './store.js';
import { syncUrl, syncEnabled, syncKeyOf } from './sync.js';
import { fetchFresh } from './fresh.js';

const LIST = uid => `neet27:notifs:v1:${uid}`;
const SNAP = uid => `neet27:notifSnap:v1:${uid}`;
const SYS = uid => `neet27:notifSys:v1:${uid}`;
const CAP = 100;
const RECENT = 14 * 86400000;   // first run: mentor messages / flag reviews from the last 14 days still show

const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full: skip */ } };
const student = () => { const me = session(); return me && me.role !== 'admin' && !me.open ? me : null; };

export const listFor = uid => (Array.isArray(read(LIST(uid), [])) ? read(LIST(uid), []) : []);
export const unreadCount = uid => listFor(uid).filter(x => !x.read).length;
const save = (uid, arr) => { write(LIST(uid), arr.slice(0, CAP)); paintBadges(); };

export function markAllRead(uid) { save(uid, listFor(uid).map(x => ({ ...x, read: true }))); }
export function removeNotif(uid, id) { save(uid, listFor(uid).filter(x => x.id !== id)); }
export function clearAll(uid) { save(uid, []); }
export function markRead(uid, id) { save(uid, listFor(uid).map(x => (x.id === id ? { ...x, read: true } : x))); }

/** Add new items (skips ids already in the history). Returns the ones actually added. */
function add(uid, items) {
  if (!items.length) return [];
  const cur = listFor(uid);
  const have = new Set(cur.map(x => x.id));
  const fresh = items.filter(x => !have.has(x.id));
  if (!fresh.length) return [];
  save(uid, [...fresh, ...cur].sort((a, b) => b.at - a.at));
  return fresh;
}

// ---------------------------------------------------------------- detection
const THEME_NAMES = { mint: 'Mint', midnight: 'Midnight', ocean: 'Ocean', blossom: 'Blossom', daylight: 'Daylight' };
const quoteT = t => `“${t}”`;
function whenText(t) {
  const d = new Date(t), today = localDate(), tom = new Date(); tom.setDate(tom.getDate() + 1);
  const hm = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return localDate(d) === today ? `today at ${hm}` : localDate(d) === localDate(tom) ? `tomorrow at ${hm}` : `${niceDate(localDate(d))}, ${hm}`;
}
const latestAttempt = id => store.attemptsFor(id).sort((a, b) => b.submittedAt - a.submittedAt)[0];

/** Compare config c + index idx with the previous snapshot → { items, snap }. */
export function detect(uid, c, idx, prev) {
  const u = (c.users || []).find(x => x.id === uid);
  if (!u) return { items: [], snap: prev };
  const who = { uid, name: u.name, nickname: u.nickname };
  const P = t => personalize(t, who);
  const now = Date.now(), today = localDate();
  const first = !prev || typeof prev !== 'object';
  const was = first ? {} : prev;
  const items = [];
  const push = (id, ic, text, href = null, at = now) => items.push({ id, at: Number.isFinite(+at) && +at > 0 ? Math.min(+at, now) : now, ic, text, href });
  const snap = { v: 1 };

  // --- papers given to her, exams opening, questions marked out of syllabus
  if (idx) {
    const dpps = (idx.dpps || []).filter(p => canSee(p.id, uid, c));
    const exams = (idx.exams || []).filter(p => canSee(p.id, uid, c));
    const all = [...dpps, ...exams];
    snap.papers = all.map(p => p.id);
    const old = Array.isArray(was.papers) ? new Set(was.papers) : null;
    const newD = old ? dpps.filter(p => !old.has(p.id)) : [];
    const newE = old ? exams.filter(p => !old.has(p.id)) : [];
    if (newD.length > 4) push(`dpps:${newD.map(p => p.id).join(',')}`, '📝', `${newD.length} new DPPs for you. Start with ${quoteT(newD[0].title)}.`, '#/dpps');
    else newD.forEach(p => push(`paper:${p.id}`, '📝', `New DPP for you: ${p.title}`, `#/dpp/${p.id}`));
    newE.forEach(p => {
      const t = Date.parse(p.availableFrom || p.date);
      push(`paper:${p.id}`, '🏆', `New exam for you: ${p.title}${Number.isFinite(t) && t > now ? ` · opens ${whenText(t)}` : ' · open now'}`, `#/exam/${p.id}`);
    });

    snap.exams = {};
    for (const e of exams) {
      const t = Date.parse(e.availableFrom || e.date);
      if (!Number.isFinite(t)) continue;
      const st = t <= now ? 'open' : t - now <= 86400000 ? 'soon' : 'later';
      snap.exams[e.id] = st;
      const before = was.exams?.[e.id];
      if (!was.exams || before === undefined || before === st || newE.includes(e)) continue;
      if (st === 'soon') push(`exam-soon:${e.id}`, '⏳', `${e.title} opens ${whenText(t)}. Get ready, ${P('{nick}')}!`, `#/exam/${e.id}`);
      else if (st === 'open' && now - t < 2 * 86400000) push(`exam-open:${e.id}`, '🏆', `${e.title} is open now. All the best, ${P('{nick}')}! 🍀`, `#/exam/${e.id}`);
    }

    snap.oos = {};
    for (const p of all) { const ids = paperOosIds(p.id, c); if (ids.length) snap.oos[p.id] = [...ids]; }
    if (was.oos && old) {
      for (const p of all) {
        if (!old.has(p.id)) continue;
        const b = new Set(was.oos[p.id] || []), a = new Set(snap.oos[p.id] || []);
        const added = [...a].filter(x => !b.has(x)), removed = [...b].filter(x => !a.has(x));
        const at = latestAttempt(p.id);
        const href = at ? `#/result/${at.id}` : `#/${p.kind === 'exam' ? 'exam' : 'dpp'}/${p.id}`;
        if (added.length) push(`oos:${p.id}:+${[...a].sort().join(',')}`, '🚩', `Your mentor marked ${added.length} question${added.length > 1 ? 's' : ''} out of syllabus in ${quoteT(p.title)}. ${added.length > 1 ? 'They' : 'It'} no longer count${added.length > 1 ? '' : 's'}${at ? '; your marks were re-counted' : ''}.`, href);
        if (removed.length) push(`oos:${p.id}:-${[...a].sort().join(',')}:${now}`, '↩️', `${removed.length} question${removed.length > 1 ? 's' : ''} in ${quoteT(p.title)} count${removed.length > 1 ? '' : 's'} again (your mentor un-marked ${removed.length > 1 ? 'them' : 'it'}).`, href);
      }
    }
  } else {
    // index not available right now: keep the old paper snapshot so nothing is lost or re-announced
    for (const k of ['papers', 'exams', 'oos']) if (was[k] !== undefined) snap[k] = was[k];
  }

  // --- her details
  snap.me = { name: u.name || '', nickname: u.nickname || '', theme: u.theme || '', greetings: JSON.stringify(u.greetings || []), resetAt: +u.resetAt || 0, pw: String(u.hash || '').slice(0, 16) };
  if (was.me) {
    const m = was.me, s = snap.me;
    if (s.resetAt > m.resetAt) push(`me:reset:${s.resetAt}`, '🧹', 'Fresh start! Your mentor cleared your old progress so you can begin again. 💪', '#/today');
    if (s.pw && m.pw && s.pw !== m.pw) push(`me:pw:${s.pw}`, '🔒', 'Your mentor changed your password.');
    if (s.name !== m.name && s.name) push(`me:name:${now}`, '🪪', `Your name now shows as ${quoteT(s.name)}.`, '#/settings');
    if (s.nickname !== m.nickname) push(`me:nick:${now}`, '💜', s.nickname ? `Your mentor now calls you ${quoteT(s.nickname)}.` : 'Your nickname was removed.', '#/today');
    if (s.theme !== m.theme) push(`me:theme:${now}`, '🎨', `Your mentor picked a new theme for you: ${THEME_NAMES[s.theme || 'midnight'] || s.theme}. You can still change it in Settings.`, '#/settings');
    if (s.greetings !== m.greetings) push(`me:greet:${now}`, '👋', 'Your mentor set a new home-screen greeting for you.', '#/today');
  }

  // --- today's task
  const t = (c.tasks || {})[today] || null;
  snap.task = { day: today, j: t ? JSON.stringify(t) : '' };
  if (was.task && t) {
    const title = P(t.title || "Today's task");
    if (was.task.day !== today) push(`task:${today}`, '📋', `Today's plan: ${title}`, '#/today');
    else if (was.task.j !== snap.task.j) push(`task:${today}:${now}`, '📋', was.task.j ? `Today's plan was updated: ${title}` : `Today's plan is ready: ${title}`, '#/today');
  }

  // --- announcement
  snap.ann = String(c.announcement || '');
  if (was.ann !== undefined && snap.ann.trim() && snap.ann !== was.ann) push(`ann:${now}`, '📣', P(snap.ann), '#/today');

  // --- her out-of-syllabus flags the mentor reviewed: config.flagReviews[uid]["<attemptId>:<qIndex>"] = { d: 'ok'|'no', at }
  const fr = c.flagReviews && typeof c.flagReviews === 'object' ? c.flagReviews[uid] : null;
  snap.flags = {};
  if (fr && typeof fr === 'object' && !Array.isArray(fr)) {
    for (const [k, v] of Object.entries(fr)) {
      const d = typeof v === 'string' ? v : v?.d;
      const cut = k.lastIndexOf(':');
      if ((d !== 'ok' && d !== 'no') || cut < 1) continue;
      snap.flags[k] = d;
      const at = +(v?.at) || 0;
      if (was.flags ? was.flags[k] === d : !(at && now - at < RECENT)) continue;
      const aid = k.slice(0, cut), qn = (parseInt(k.slice(cut + 1), 10) || 0) + 1;
      const a = store.attemptById(aid);
      const name = a ? quoteT(a.title) : 'your test';
      push(`flag:${k}:${d}`, d === 'ok' ? '✅' : '❌', d === 'ok'
        ? `Your mentor agreed: Q${qn} in ${name} is out of syllabus, so it doesn't count.`
        : `Your mentor checked Q${qn} in ${name}: it is in the syllabus, so it still counts.`, a ? `#/result/${aid}` : null, at || now);
    }
  }

  // --- mentor messages & test feedback
  const notes = notesFor(uid, c);
  snap.notes = notes.map(n => n.id).slice(-300);
  const seen = new Set(Array.isArray(was.notes) ? was.notes : []);
  for (const n of notes) {
    if (seen.has(n.id)) continue;
    if (!Array.isArray(was.notes) && !(+n.at && now - n.at < RECENT)) continue;
    if (n.ref) { const a = store.attemptById(n.ref); push(`note:${n.id}`, '✍️', `Feedback on ${a ? quoteT(a.title) : 'your test'}: ${P(n.text)}`, `#/result/${n.ref}`, n.at); }
    else if (n.alarm) { push(`note:${n.id}`, '⏰', P(n.text), '#/today', n.at); items[items.length - 1].alarm = true; }
    else push(`note:${n.id}`, '💬', `Message from your mentor: ${P(n.text)}`, null, n.at);
  }

  return { items, snap };
}

async function fetchJSON(url) { return fetchFresh(url); }

let running = null;
/** Check for new events now (boot, sign-in, every config refresh). cfg: use this config instead of the loaded one. */
export function refreshNotifications(cfg) {
  const me = student();
  if (!me) { paintBadges(); return Promise.resolve([]); }
  if (running) return running;
  running = (async () => {
    const idx = await fetchJSON('data/index.json').catch(() => null);
    const prev = read(SNAP(me.uid), null);
    const { items, snap } = detect(me.uid, cfg || getConfig(), idx, prev);
    write(SNAP(me.uid), snap);
    const fresh = add(me.uid, items);
    paintBadges();
    if (fresh.length) announce(me.uid, fresh);
    return fresh;
  })().finally(() => { running = null; });
  return running;
}

// ---------------------------------------------------------------- phone notifications (Notification API)
const sysSupported = () => typeof window.Notification === 'function';
const sysOn = uid => localStorage.getItem(SYS(uid)) === '1' && sysSupported() && Notification.permission === 'granted';
let swReg = null;
async function swReady() {
  if (swReg || !('serviceWorker' in navigator)) return swReg;
  try { swReg = await navigator.serviceWorker.register('js/notify-sw.js', { scope: 'js/' }); } catch { swReg = null; }
  return swReg;
}
async function showSystem(n) {
  const opts = { body: n.text, tag: n.id, icon: 'icon.svg', badge: 'icon.svg', data: { href: n.href || '#/today' } };
  const title = `${n.ic} NEET'27 DPP`;
  try {
    const reg = await swReady();
    if (reg?.showNotification) { await reg.showNotification(title, opts); return; }
  } catch { /* fall back below */ }
  try {
    const x = new Notification(title, opts);
    x.onclick = () => { window.focus(); if (n.href) location.hash = n.href; x.close(); };
  } catch { /* this browser only allows notifications from an installed app */ }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { const href = e.data?.neetNotif; if (typeof href === 'string' && href.startsWith('#/')) { if (location.hash === href) dispatchEvent(new HashChangeEvent('hashchange')); } if (typeof href === 'string' && href.startsWith('#/') && location.hash !== href) location.hash = href; });

function announce(uid, fresh) {
  if (sysOn(uid)) {
    const list = fresh.slice(0, 3);
    list.forEach(showSystem);
    if (fresh.length > 3) showSystem({ id: `more:${Date.now()}`, ic: '🔔', text: `${fresh.length - 3} more update(s) in the app.`, href: '#/today' });
  }
  // the mentor's "Ring now" study alarms (only fresh ones: a new phone must not ring for last week's)
  const rings = fresh.filter(x => x.alarm && Date.now() - x.at < 2 * 3600000).slice(0, 1);
  if (rings.length) pushShown().then(seen => rings.forEach(x => { if (!seen.has(x.id)) { markShown([x.id]); ringAlarm(x.text); } }));
  // flag reviews already get their own toast (views/flags.js); the bell still keeps them
  const t = fresh.filter(x => !x.id.startsWith('flag:') && !x.alarm);
  if (t.length && document.visibilityState === 'visible') toast(`🔔 ${t.length > 1 ? `${t.length} new notifications` : `${t[0].ic} ${t[0].text.slice(0, 90)}${t[0].text.length > 90 ? '…' : ''}`}`, '', 3500);
}

// While the app sits in a background tab with phone notifications on, keep checking (the open app checks on its own).
setInterval(async () => {
  const me = student();
  if (!me || document.visibilityState !== 'hidden' || !sysOn(me.uid)) return;
  try { await refreshNotifications(await fetchJSON('config/app.json')); } catch { /* offline */ }
}, 3 * 60000);

// ---------------------------------------------------------------- bell + sheet
function paintBadges() {
  const me = student();
  const n = me ? unreadCount(me.uid) : 0;
  document.querySelectorAll('[data-notif-badge]').forEach(b => { b.textContent = n > 99 ? '99+' : String(n); b.classList.toggle('hidden', n === 0); });
  document.querySelectorAll('[data-notif-btn]').forEach(b => b.setAttribute('aria-label', n ? `Notifications, ${n} unread` : 'Notifications'));
}
window.addEventListener('storage', e => { if (e.key?.startsWith('neet27:notifs:')) { paintBadges(); redrawSheet?.(); } });
// opening the page a notification points to counts as reading it
window.addEventListener('hashchange', () => {
  const me = student(); if (!me) return;
  const list = listFor(me.uid);
  if (list.some(x => !x.read && x.href === location.hash)) save(me.uid, list.map(x => (x.href === location.hash ? { ...x, read: true } : x)));
});

/** Put the 🔔 in the phone top bar and the desktop side rail (students only). Called when the nav is built. */
export function mountBells(me) {
  document.querySelectorAll('[data-notif-btn]').forEach(b => b.remove());
  if (!me || me.role === 'admin' || me.open) return;
  const top = h('button', { type: 'button', class: 'icon-btn notif-btn', 'data-notif-btn': '', 'aria-label': 'Notifications', onclick: openSheet },
    icon('bell', 'w-5 h-5'), h('b', { class: 'notif-badge hidden', 'data-notif-badge': '' }));
  const chip = document.getElementById('streakChip');
  chip?.parentElement?.insertBefore(top, chip);
  const rail = h('button', { type: 'button', class: 'rail-link w-full mb-2 notif-rail', 'data-notif-btn': '', 'aria-label': 'Notifications', onclick: openSheet },
    icon('bell'), 'Notifications', h('b', { class: 'notif-badge hidden', 'data-notif-badge': '' }));
  document.getElementById('railFoot')?.prepend(rail);
  paintBadges();
}

let redrawSheet = null;
export function openSheet() {
  const me = student(); if (!me) return;
  const uid = me.uid;
  const box = h('div');
  let pg = 0;
  const PER = 8;
  const draw = () => {
    const all = listFor(uid);
    const unread = all.filter(x => !x.read).length;
    const row = (n, i) => {
      const body = [
        h('span', { class: 'notif-ic' }, n.ic || '🔔'),
        h('div', { class: 'flex-1 min-w-0' },
          h('div', { class: `text-sm leading-snug notif-text ${n.read ? 'muted' : 'font-semibold'}` }, n.text),
          h('div', { class: 'text-[0.7rem] muted mt-1 flex items-center gap-1.5' }, relTime(n.at), n.href ? h('span', { class: 'text-brand-300 font-bold' }, '· Open ›') : null)),
        n.read ? null : h('span', { class: 'notif-dot', 'aria-label': 'unread' })];
      const cls = `notif-row tap fade-up ${n.read ? '' : 'unread'}`;
      const onclick = () => {
        markRead(uid, n.id);
        if (!n.href) { draw(); return; }
        ov.close();
        if (location.hash === n.href) dispatchEvent(new HashChangeEvent('hashchange')); // already there: open it fresh
        else location.hash = n.href;
      };
      return h('div', { class: 'relative' },
        h('button', { type: 'button', class: cls, style: { '--i': Math.min(i, 8), paddingRight: '2.6rem' }, onclick }, ...body),
        h('button', { type: 'button', class: 'icon-btn notif-del', 'aria-label': 'Delete notification', title: 'Delete', onclick: e => { e.stopPropagation(); removeNotif(uid, n.id); draw(); } }, icon('x', 'w-3.5 h-3.5')));
    };
    const sys = sysSupported();
    const on = sysOn(uid);
    box.replaceChildren(
      h('div', { class: 'flex items-center justify-between gap-2 mb-3 pr-10' },
        h('div', { class: 'min-w-0' }, h('h2', { class: 'text-xl font-extrabold flex items-center gap-2' }, '🔔 Notifications'),
          h('p', { class: 'text-xs muted' }, unread ? `${unread} unread` : 'All caught up ✨')),
        h('div', { class: 'flex gap-1.5 flex-none' },
          unread ? h('button', { type: 'button', class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: () => { markAllRead(uid); draw(); } }, icon('check', 'w-3.5 h-3.5'), 'Read all') : null,
          all.length ? h('button', { type: 'button', class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: () => { clearAll(uid); draw(); } }, icon('trash', 'w-3.5 h-3.5'), 'Clear all') : null)),
      (pg = Math.max(0, Math.min(pg, Math.ceil(all.length / PER) - 1)), all.length) ? h('div', { class: 'space-y-1.5' }, pageSlice(all, pg, PER).map(row))
        : h('div', { class: 'text-center py-8' }, h('div', { class: 'text-4xl mb-2' }, '📭'), h('p', { class: 'font-bold' }, 'Nothing yet'),
          h('p', { class: 'text-sm muted max-w-xs mx-auto mt-1' }, 'Messages from your mentor, new DPPs and exams, and changes to your plan will show up here.')),
      all.length > PER ? pager(all.length, pg, PER, p => { pg = p; draw(); }) : null,
      h('div', { class: 'notif-phone mt-4' },
        h('div', { class: 'flex items-center justify-between gap-3' },
          h('div', { class: 'min-w-0' }, h('div', { class: 'text-sm font-bold' }, '📲 Show on this phone too'),
            h('div', { class: 'text-[0.72rem] muted leading-snug mt-0.5' }, !sys ? "This browser can't show notifications." : Notification.permission === 'denied' ? 'Blocked in your browser settings. Allow notifications for this site there, then come back.' : on ? 'On for this device.' : 'Pop-ups on your phone for new messages and DPPs.')),
          sys && Notification.permission !== 'denied' ? toggle(on, async v => {
            if (!v) { localStorage.removeItem(SYS(uid)); draw(); return; }
            let p = Notification.permission;
            if (p === 'default') { try { p = await Notification.requestPermission(); } catch { p = 'denied'; } }
            if (p === 'granted') { localStorage.setItem(SYS(uid), '1'); await swReady(); const st = await setupPush(uid, { test: true }); toast(st === 'ok' ? 'Notifications on ✓ Alarms reach you even when the app is closed.' : 'Phone notifications on ✓', 'ok', 3500); if (st !== 'ok') showSystem({ id: 'hello', ic: '🔔', text: `Notifications are on, ${personalize('{nick}', me)}! 💜`, href: '#/today' }); }
            else { localStorage.removeItem(SYS(uid)); toast('Notifications were not allowed.', 'warn'); }
            draw();
          }, 'Show notifications on this phone') : null),
        h('p', { class: 'text-[0.7rem] muted leading-snug mt-2' }, pushReady(uid) ? '✅ Study alarms and messages reach this phone even when the app is closed.' : !pushSupported() ? "This browser can't get alarms while the app is closed. Open the app in Chrome and add it to your Home screen from there." : 'Turn this on to get study alarms and messages even when the app is closed.')));
  };
  draw();
  const ov = openOverlay({ kind: 'sheet', content: box, onClose: () => { redrawSheet = null; } });
  redrawSheet = draw;
}

/** On boot: re-register the notification worker if she turned phone notifications on earlier. */
export function initNotify() {
  const me = student();
  if (me && sysOn(me.uid)) { swReady(); setTimeout(() => setupPush(me.uid).catch(() => {}), 4000); }
  paintBadges();
}

/** Result page: the mentor's feedback on this attempt (config.notes with ref = attempt id), or null. */
export function feedbackCard(attempt) {
  const me = student();
  if (!me || !attempt) return null;
  const list = notesFor(me.uid).filter(n => n.ref === attempt.id).sort((a, b) => a.at - b.at);
  if (!list.length) return null;
  return h('div', { class: 'card card-pad mb-4 fade-up mentor-fb' },
    h('div', { class: 'text-xs font-extrabold uppercase tracking-wider text-brand-300 mb-1.5' }, '✍️ Your mentor says'),
    h('div', { class: 'space-y-2' }, list.map(n => h('div', null,
      h('p', { class: 'text-sm leading-relaxed break-words whitespace-pre-line' }, personalize(n.text, me)),
      h('p', { class: 'text-[0.68rem] muted mt-0.5' }, relTime(n.at))))));
}

// ---------------------------------------------------------------- study alarms (config.alarms + "Ring now")
const FIRED = uid => `neet27:alarmFired:v1:${uid}`;
const SNOOZE = uid => `neet27:alarmSnooze:v1:${uid}`;
let ringing = null, pendingRing = null;

// One audio engine, unlocked by her first tap (phones only allow sound after a tap), so alarms can ring later.
let actx = null;
function audio() {
  try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch { actx = null; }
  return actx;
}
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, () => { if (student()) audio(); }, { capture: true, passive: true }));
// classic alarm clock: four quick loud beeps, a short gap, again
function beep(ctx, t0) {
  for (let k = 0; k < 4; k++) {
    const at = t0 + k * 0.12;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = k % 2 ? 1568 : 1319;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.5, at + 0.01); g.gain.setValueAtTime(0.5, at + 0.07); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.1);
  }
}

/** Big ringing pop-up with sound + vibration until she taps a button (sound stops after 40 s). */
export function ringAlarm(text) {
  if (document.body.classList.contains('testing')) return; // never disturb a running test (it stays in the 🔔)
  if (document.visibilityState !== 'visible') { pendingRing = text; return; }
  // already ringing: show the newest text, don't start a second alarm on top
  if (ringing) { const t = document.querySelector('.alarm-ring .alarm-text'); if (t) t.textContent = text; return; }
  let timer = null, buzz = null;
  const ctx = audio();
  if (ctx) { const loop = () => { if (ctx.state === 'running') beep(ctx, ctx.currentTime + 0.02); else ctx.resume?.(); }; loop(); timer = setInterval(loop, 750); }
  const vib = () => { try { navigator.vibrate?.([300, 100, 300, 100, 300]); } catch { /* ignore */ } };
  vib(); buzz = setInterval(vib, 1600);
  const stopAt = setTimeout(() => { clearInterval(timer); clearInterval(buzz); }, 60000);
  const me = student();
  const el = h('div', { class: 'alarm-ring', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'Study alarm' },
    h('div', { class: 'alarm-card' },
      h('div', { class: 'alarm-bell' }, '⏰'),
      h('div', { class: 'text-[0.7rem] uppercase tracking-[0.2em] font-extrabold muted' }, `Study alarm · ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`),
      h('div', { class: 'alarm-text text-lg font-extrabold leading-snug mt-2 break-words' }, text),
      h('div', { class: 'grid gap-2 mt-5' },
        h('button', { type: 'button', class: 'btn btn-primary py-3 text-base', onclick: () => { stop(); location.hash = '#/today'; } }, "✅ I'm studying now"),
        h('button', { type: 'button', class: 'btn btn-ghost py-2.5', onclick: () => { stop(); if (me) write(SNOOZE(me.uid), { text, at: Date.now() + 10 * 60000 }); toast('😴 OK, ringing again in 10 minutes.', '', 3000); } }, '😴 Snooze 10 min'))));
  const stop = () => { clearInterval(timer); clearInterval(buzz); clearTimeout(stopAt); try { navigator.vibrate?.(0); } catch {} el.remove(); ringing = null; };
  ringing = { stop };
  document.body.append(el);
  el.querySelector('.btn-primary')?.focus();
}

/** Check the daily alarms (and a snoozed one) against the clock. Rings at most one at a time. */
export function checkAlarms(c = getConfig()) {
  const me = student();
  if (!me || ringing) return;
  const now = Date.now(), today = localDate(), visible = document.visibilityState === 'visible';
  const canRing = visible || sysOn(me.uid);
  if (!canRing || document.body.classList.contains('testing')) return;
  const sn = read(SNOOZE(me.uid), null);
  if (sn && sn.at <= now) {
    localStorage.removeItem(SNOOZE(me.uid));
    if (now - sn.at < 3600000) { fire({ id: `snooze:${sn.at}`, text: sn.text }); return; }
  }
  const fired = read(FIRED(me.uid), {});
  const who = (c.users || []).find(u => u.id === me.uid) || {};
  const wd = new Date().getDay();
  for (const a of alarmsFor(me.uid, c)) {
    if (a.off || fired[a.id] === today) continue;
    if (Array.isArray(a.days) && a.days.length && !a.days.includes(wd)) continue;
    const at = Date.parse(`${today}T${a.time}:00`);
    if (!(now >= at && now - at < 3600000)) continue;
    fired[a.id] = today;
    write(FIRED(me.uid), fired);
    fire({ id: `alarm:${a.id}:${today}`, text: personalize(a.text, { uid: me.uid, name: who.name, nickname: who.nickname }), at });
    return;
  }
  function fire(x) {
    add(me.uid, [{ id: x.id, at: x.at || now, ic: '⏰', text: x.text, href: '#/today' }]);
    pushShown().then(seen => {
      if (seen.has(x.id)) return; // the phone notification already rang for it
      markShown([x.id]);
      if (!visible) showSystem({ id: x.id, ic: '⏰', text: x.text, href: '#/today' });
      ringAlarm(x.text);
    });
  }
}
setInterval(() => { try { checkAlarms(); } catch { /* ignore */ } }, 20000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (pendingRing) { const t = pendingRing; pendingRing = null; ringAlarm(t); }
  setTimeout(() => { try { checkAlarms(); } catch { /* ignore */ } }, 1500);
});

// ---------------------------------------------------------------- Web Push (alarms + messages while the app is closed)
const PUSH = uid => `neet27:push:v1:${uid}`;
const STORE = 'neet27-push';
export const pushSupported = () => sysSupported() && 'serviceWorker' in navigator && 'PushManager' in window;
export const pushReady = uid => { const p = read(PUSH(uid), null); return !!(p && p.ep && pushSupported() && Notification.permission === 'granted'); };
async function cacheJSON(name, v) {
  const c = await caches.open(STORE);
  const key = `${location.origin}/__neet27/${name}`; // the service worker reads the same absolute key
  if (v === undefined) { const r = await c.match(key); return r ? r.json() : null; }
  await c.put(key, new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } }));
}
/** Ids the phone notification (service worker) or this page already rang. */
export async function pushShown() { try { return new Set((await cacheJSON('shown')) || []); } catch { return new Set(); } }
async function markShown(ids) { try { const cur = (await cacheJSON('shown')) || []; await cacheJSON('shown', [...cur, ...ids].slice(-150)); } catch { /* no Cache API */ } }
const b64ToBytes = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function scriptCall(payload) {
  const r = await fetch(syncUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) });
  return r.json();
}
let pushBusy = null;
/**
 * Register this phone with the Google script for push. Returns 'ok' or why not:
 * unsupported | nosync | perm | denied | nokey | oldscript | error.
 * ask: show the browser's "Allow notifications?" prompt; test: the script sends a "you're set" notification.
 */
export function setupPush(uid, { ask = false, test = false } = {}) {
  if (pushBusy) return pushBusy;
  pushBusy = (async () => {
    if (!pushSupported()) return 'unsupported';
    if (!syncEnabled()) return 'nosync';
    let perm = Notification.permission;
    if (perm === 'default' && ask) { try { perm = await Notification.requestPermission(); } catch { perm = 'denied'; } }
    if (perm === 'denied') return 'denied';
    if (perm !== 'granted') return 'perm';
    localStorage.setItem(SYS(uid), '1');
    const key = syncKeyOf(uid);
    const fp = String((getConfig().users || []).find(u => u.id === uid)?.hash || '').slice(0, 16);
    if (!key || !fp) return 'nokey';
    const prev = read(PUSH(uid), null);
    if (!test && prev?.ep && prev.url === syncUrl() && Date.now() - prev.at < 86400000) return 'ok'; // checked today
    try {
      const reg = await swReady();
      if (!reg) return 'unsupported';
      if (!reg.active) await new Promise(res => { const w = reg.installing || reg.waiting; if (!w) return res(); w.addEventListener('statechange', () => { if (w.state === 'activated') res(); }); setTimeout(res, 4000); });
      const v = await scriptCall({ action: 'vapid' });
      if (!v.ok) return v.error === 'unknown action' ? 'oldscript' : 'error';
      const want = b64ToBytes(v.key);
      let sub = await reg.pushManager.getSubscription();
      const same = sub?.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).every((b, i) => b === want[i]);
      if (sub && !same) { await sub.unsubscribe().catch(() => {}); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
      const site = location.origin + location.pathname.replace(/[^/]*$/, '');
      const j = await scriptCall({ action: 'subscribe', user: uid, fp, key, sub: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '', site, test });
      if (!j.ok) return j.error === 'unknown action' ? 'oldscript' : 'error';
      await cacheJSON('meta', { url: syncUrl(), user: uid, ep: sub.endpoint });
      write(PUSH(uid), { ep: sub.endpoint, url: syncUrl(), at: Date.now() });
      return 'ok';
    } catch { return 'error'; }
  })().finally(() => { pushBusy = null; });
  return pushBusy;
}
// a push arrived while the app is on screen: the service worker hands it over, the page rings / shows it
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
  const msgs = e.data?.neetPush;
  const me = student();
  if (!Array.isArray(msgs) || !me) return;
  add(me.uid, msgs.map(m => ({ id: m.id, at: m.at || Date.now(), ic: m.ic || '🔔', text: m.text, href: m.href || '#/today' })));
  const ring = msgs.filter(m => m.alarm).slice(-1)[0]; // only the newest alarm rings
  if (ring) ringAlarm(ring.text);
  else if (msgs[0]) toast(`${msgs[0].ic || '🔔'} ${String(msgs[0].text).slice(0, 90)}`, '', 3500);
});

/** Home: one card that turns alarms on with one tap (only when it would help). */
export function pushCard(uid) {
  if (!syncEnabled() || pushReady(uid) || Date.now() < +localStorage.getItem(`neet27:pushLater:v1:${uid}`)) return null;
  const sup = pushSupported();
  const perm = sup ? Notification.permission : 'unsupported';
  const box = h('div', { class: 'card card-pad mb-4 fade-up push-card' });
  const later = () => { localStorage.setItem(`neet27:pushLater:v1:${uid}`, String(Date.now() + 3 * 86400000)); box.remove(); };
  const draw = (note = '') => box.replaceChildren(
    h('div', { class: 'flex items-start gap-3' },
      h('div', { class: 'text-3xl leading-none flex-none' }, '⏰'),
      h('div', { class: 'min-w-0 flex-1' },
        h('div', { class: 'font-extrabold' }, 'Turn on study alarms'),
        h('p', { class: 'text-xs muted leading-snug mt-0.5' }, !sup
          ? "This browser can't ring alarms when the app is closed. Open this page in Chrome, then ⋮ → Add to Home screen, and sign in there."
          : perm === 'denied' ? 'Notifications are blocked. Tap the 🔒 next to the address (or Site settings) → Notifications → Allow, then tap the button again.'
            : 'Your mentor can ring a study alarm or send a message. Allow notifications so they reach you even when the app is closed.'),
        note ? h('p', { class: 'text-xs font-bold mt-1.5 text-amber-300' }, note) : null,
        h('div', { class: 'flex gap-2 mt-3 flex-wrap' },
          sup ? h('button', { type: 'button', class: 'btn btn-primary text-sm py-2 px-4', onclick: async e => {
            e.currentTarget.disabled = true;
            const st = await setupPush(uid, { ask: true, test: true });
            if (st === 'ok') { toast('⏰ Alarms are on ✓', 'ok', 3000); box.remove(); paintBadges(); return; }
            draw({ denied: 'Notifications were not allowed.', perm: 'Tap Allow when the browser asks.', nokey: 'Sign out and sign in once, then try again.', oldscript: 'Ask your mentor to update the cloud script.', unsupported: "This browser can't do it. Use Chrome.", nosync: 'Cloud sync is off.' }[st] || 'Could not reach the server. Check the internet and try again.');
          } }, '🔔 Allow notifications') : h('button', { type: 'button', class: 'btn btn-primary text-sm py-2 px-4', onclick: async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname); toast('Link copied. Paste it in Chrome.', 'ok'); } catch { toast(location.origin + location.pathname, '', 6000); } } }, '📋 Copy link for Chrome'),
          h('button', { type: 'button', class: 'btn btn-ghost text-sm py-2 px-3', onclick: later }, 'Later')))));
  draw();
  return box;
}
