// Per-user persistence in localStorage (this device), mirrored to the cloud via sync.js when configured.
import { localDate, toast } from './ui.js';
import { enqueue } from './sync.js';
import { isOut, applyPaperOos, applyFlagReviews } from './engine.js';

let uid = 'local';
const KEY = () => `neet27:data:v1:${uid}`;
const ACTIVE = () => `neet27:active:v1:${uid}`;
const PENDING = 'neet27:pending:v1';

const defaults = () => ({
  version: 2,
  attempts: [],
  mistakes: {},
  usage: {},        // { 'YYYY-MM-DD': seconds in app }
  ticks: {},        // { 'YYYY-MM-DD': { '<task index>': true } }
  logins: [],       // [timestamp]
  oos: {},          // { '<Subject>::<Chapter>': true } chapters (or '<Subject>::<Chapter>::<Topic>' topics) she marked out of syllabus
  study: {},        // { 'YYYY-MM-DD': { items: [{ s, c, t, custom? }], sent? } } topics she studied that day
  resetAt: 0,       // last admin "fresh start" this copy has applied (users[].resetAt in config)
});

let state = defaults();

export function init(userId, resetAt = 0) {
  uid = userId || 'local';
  // one-time migration from the single-user v1 keys
  const old = localStorage.getItem('neet27:data:v1');
  if (old && !localStorage.getItem(KEY())) {
    localStorage.setItem(KEY(), old);
    const act = localStorage.getItem('neet27:active:v1');
    if (act) localStorage.setItem(ACTIVE(), act);
    localStorage.removeItem('neet27:data:v1');
    localStorage.removeItem('neet27:active:v1');
  }
  state = load(KEY());
  applyReset(resetAt);
}

/** Admin "fresh start": wipe this user's progress on this device once per users[].resetAt. Returns true if wiped. */
export function applyReset(resetAt) {
  if (!(resetAt > (state.resetAt || 0))) return false;
  state = { ...defaults(), resetAt };
  persist();
  clearActive();
  localStorage.removeItem(`neet27:outbox:v1:${uid}`);
  return true;
}
export const currentUid = () => uid;

export function load(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    for (const k of Object.keys(d)) if (raw[k] != null && typeof raw[k] === typeof d[k]) d[k] = raw[k];
    return d;
  } catch { return defaults(); }
}

function persist() {
  try { localStorage.setItem(KEY(), JSON.stringify(state)); return true; }
  catch { toast('Storage is full. Ask your mentor to clear old data.', 'bad', 5000); return false; }
}

export const get = () => state;
export function update(fn) { fn(state); persist(); return state; }

// ---------- active test session ----------
export function getActive() { try { return JSON.parse(localStorage.getItem(ACTIVE()) || 'null'); } catch { return null; } }
export function setActive(s) { try { localStorage.setItem(ACTIVE(), JSON.stringify(s)); } catch {} }
export function clearActive() { localStorage.removeItem(ACTIVE()); }

// ---------- a custom practice set waiting on the start screen ----------
export function setPending(p) { sessionStorage.setItem(PENDING, JSON.stringify(p)); }
export function getPending() { try { return JSON.parse(sessionStorage.getItem(PENDING) || 'null'); } catch { return null; } }

// ---------- attempts & mistake bank ----------
// One question of one attempt → the mistake bank (wrong, skipped or bookmarked goes in; right marks it mastered).
function noteQuestion(s, attempt, i) {
  if (isOut(attempt, i)) { delete s.mistakes[attempt.questions[i].uid]; return; } // out of syllabus: not a mistake
  const q = attempt.questions[i];
  const key = q.uid;
  const ans = attempt.answers[i];
  const correct = ans === q.correctIndex;
  const bookmarked = !!attempt.bookmarks?.[i];
  let m = s.mistakes[key];
  if (!correct || bookmarked) {
    if (!m) m = s.mistakes[key] = { key, q, wrong: 0, skipped: 0, bookmarked: false, mastered: false, firstSeen: attempt.submittedAt };
    m.q = q;
    if (!correct) { ans == null ? m.skipped++ : m.wrong++; m.mastered = false; m.lastPick = ans; }
    if (bookmarked) m.bookmarked = true;
    m.lastSeen = attempt.submittedAt;
  } else if (m) {
    m.mastered = true;
    m.lastSeen = attempt.submittedAt;
  }
}

export function addAttempt(attempt) {
  update(s => {
    s.attempts.push(attempt);
    attempt.questions.forEach((q, i) => { if (!isOut(attempt, i)) noteQuestion(s, attempt, i); });
  });
  enqueue('attempt', attempt.id, attempt);
}

/**
 * After submitting she flags a question as out of syllabus (or withdraws a flag still waiting for review).
 * A flag is only a request: the marks stay the same until the mentor accepts it (see applyFlagReviewsAll).
 * Flags the mentor has already decided are final.
 */
export function setAttemptOos(id, i, on) {
  const a = state.attempts.find(x => x.id === id);
  if (!a || !!a.oos?.[i] === !!on || a.flagReview?.[i]) return a;
  update(() => {
    a.oos ||= Array(a.questions.length).fill(false);
    a.oos[i] = !!on;
    if (on) (a.oosAt ||= {})[i] = Date.now();
    else if (a.oosAt) { delete a.oosAt[i]; if (!Object.keys(a.oosAt).length) delete a.oosAt; }
  });
  enqueue('attempt', a.id, a); // the mentor sees the flag on her dashboard
  return a;
}

/**
 * The mentor reviewed her flags (config.flagReviews[uid] = { '<attemptId>:<i>': { d: 'ok'|'no', at } }):
 * re-mark the tests whose flags were accepted, drop those questions from the mistake bank, send the new marks
 * to the cloud. Returns [{ a, i, d, was }] for each decision that is new on this device.
 */
export function applyFlagReviewsAll(reviews = {}) {
  const events = [];
  for (const a of state.attempts) {
    const ch = applyFlagReviews(a, reviews);
    if (!ch.length) continue;
    // accepted → out of the mistake bank; an acceptance taken back → counted (and noted) again
    ch.forEach(c => { events.push({ a, ...c }); if (c.d === 'ok' || c.was === 'ok') noteQuestion(state, a, c.i); });
  }
  if (!events.length) return events;
  persist();
  [...new Set(events.map(e => e.a))].forEach(a => enqueue('attempt', a.id, a));
  return events;
}

/**
 * The mentor marked (or unmarked) questions out of syllabus in a paper: re-mark every test that had them,
 * drop them from the mistake bank, and send the new marks to the cloud. isMarked(q) → true if marked.
 */
export function applyPaperOosAll(isMarked) {
  const touched = [];
  for (const a of state.attempts) {
    const diff = applyPaperOos(a, isMarked);
    if (!diff.length) continue;
    touched.push(a);
    diff.forEach(i => noteQuestion(state, a, i));
  }
  let dropped = false;
  for (const [k, m] of Object.entries(state.mistakes)) if (isMarked(m.q)) { delete state.mistakes[k]; dropped = true; }
  if (touched.length || dropped) persist();
  touched.forEach(a => enqueue('attempt', a.id, a));
  return touched.length;
}

/**
 * Progress from her other devices (cloud rows, oldest first) → this device. Tests are added (or replaced by a newer copy),
 * study time takes the larger number per day, sign-ins are merged, task ticks and her chapter list take the latest copy
 * unless this device still has an unsent change. The mistake bank is rebuilt from all tests. Returns true if anything changed.
 */
export function mergeRemote(rows, waiting = [], resetAt = 0) {
  const rev = a => Math.max(+a.submittedAt || 0, ...Object.values(a.oosAt || {}).map(Number));
  const pend = new Set(waiting.map(x => `${x.type}|${x.id}`));
  let changed = false, retest = false;
  const s = state;
  const lastTicks = {}, lastStudy = {}; let lastOos = null;
  for (const r of rows) {
    const x = r.data || {};
    if ((Date.parse(r.ts) || 0) < resetAt) continue; // before the mentor's last "fresh start"
    if (r.type === 'attempt' && x.id && x.result && Array.isArray(x.questions)) {
      const k = s.attempts.findIndex(a => a.id === x.id);
      if (k < 0) { s.attempts.push(x); changed = retest = true; }
      else if (rev(x) > rev(s.attempts[k]) && !pend.has(`attempt|${x.id}`)) { s.attempts[k] = x; changed = retest = true; }
    } else if (r.type === 'usage' && x.date && (+x.seconds || 0) > (s.usage[x.date] || 0)) { s.usage[x.date] = +x.seconds; changed = true; }
    else if (r.type === 'login' && +x.at && !s.logins.includes(+x.at)) { s.logins.push(+x.at); changed = true; }
    else if (r.type === 'tasks' && x.date) lastTicks[x.date] = x.done || [];
    else if (r.type === 'oos') lastOos = x.chapters || [];
    else if (r.type === 'study' && x.date) lastStudy[x.date] = { items: x.items || [], ...(x.sent ? { sent: x.sent } : {}) };
  }
  for (const [d, done] of Object.entries(lastTicks)) {
    if (pend.has(`tasks|${d}`)) continue;
    const want = Object.fromEntries(done.map(i => [i, true]));
    if (JSON.stringify(Object.keys(want).sort()) !== JSON.stringify(Object.keys(s.ticks[d] || {}).sort())) { s.ticks[d] = want; changed = true; }
  }
  for (const [d, v] of Object.entries(lastStudy)) {
    if (pend.has(`study|${d}`) || JSON.stringify(v) === JSON.stringify(s.study[d] || null)) continue;
    if (v.items.length || v.sent) s.study[d] = v; else delete s.study[d];
    changed = true;
  }
  if (lastOos && !pend.has('oos|chapters')) {
    const want = Object.fromEntries(lastOos.map(c => [c, true]));
    if (JSON.stringify(Object.keys(want).sort()) !== JSON.stringify(Object.keys(s.oos).sort())) { s.oos = want; changed = true; }
  }
  if (!changed) return false;
  s.logins.sort((a, b) => a - b); if (s.logins.length > 300) s.logins = s.logins.slice(-300);
  if (retest) {
    s.attempts.sort((a, b) => a.submittedAt - b.submittedAt);
    s.mistakes = {};
    for (const a of s.attempts) a.questions.forEach((q, i) => { if (!isOut(a, i)) noteQuestion(s, a, i); });
  }
  persist();
  return true;
}

export const attemptsFor = id => state.attempts.filter(a => a.dppId === id);
export const attemptById = id => state.attempts.find(a => a.id === id);
export const activeMistakeCount = () => Object.values(state.mistakes).filter(m => !m.mastered && (m.wrong || m.skipped)).length;

// ---------- live activity (cloud only: what she is doing right now, for the admin dashboard) ----------
export function logActivity(kind, data = {}) { enqueue('activity', '', { kind, at: Date.now(), ...data }); }
export function setNow(data) { enqueue('now', 'now', { ...data, at: Date.now() }); }

// ---------- usage, logins, tasks, out-of-syllabus ----------
export function addUsage(seconds) {
  const d = localDate();
  state.usage[d] = (state.usage[d] || 0) + seconds;
  persist();
  enqueue('usage', d, { date: d, seconds: state.usage[d] });
}
export function recordLogin() {
  update(s => { s.logins.push(Date.now()); s.logins = s.logins.slice(-100); });
  enqueue('login', '', { at: Date.now(), ua: navigator.userAgent.slice(0, 120) });
}
export function toggleTick(date, idx, total) {
  update(s => {
    const t = (s.ticks[date] ||= {});
    if (t[idx]) delete t[idx]; else t[idx] = true;
  });
  enqueue('tasks', date, { date, done: Object.keys(state.ticks[date] || {}).map(Number), total });
}
export const isOos = (subject, chapter) => !!state.oos[`${subject}::${chapter}`];
/** A topic is out of syllabus if she marked it, or its whole chapter. */
export const isTopicOos = (subject, chapter, topic) => !!state.oos[`${subject}::${chapter}`] || (!!topic && !!state.oos[`${subject}::${chapter}::${topic}`]);
export const isQuestionOos = q => isTopicOos(q.subject, q.chapter, q.topic);
export function setTopicOos(subject, chapter, topic, on) {
  const k = `${subject}::${chapter}::${topic}`;
  update(s => { if (on) s.oos[k] = true; else delete s.oos[k]; });
  enqueue('oos', 'chapters', { chapters: Object.keys(state.oos) });
}

// ---------- study log: topics she studied, per day (sent to the mentor) ----------
const sameItem = (a, b) => a.s === b.s && a.c === b.c && a.t === b.t;
export const studyOn = date => state.study[date]?.items || [];
export const studiedEver = (s, c, t) => Object.values(state.study).some(d => (d.items || []).some(x => sameItem(x, { s, c, t })));
export const studiedOnDay = (date, s, c, t) => studyOn(date).some(x => sameItem(x, { s, c, t }));
function sendStudy(date) { enqueue('study', date, { date, ...(state.study[date] || { items: [] }) }); }
/** Tick / untick a topic for a day. item = { s, c, t, custom? } */
export function toggleStudy(date, item, on) {
  update(s => {
    const d = (s.study[date] ||= { items: [] });
    const has = d.items.some(x => sameItem(x, item));
    const want = on ?? !has;
    if (want && !has) d.items.push({ s: item.s || '', c: item.c || '', t: item.t, ...(item.custom ? { custom: true } : {}) });
    if (!want && has) d.items = d.items.filter(x => !sameItem(x, item));
    if (!d.items.length && !d.sent) delete s.study[date];
  });
  sendStudy(date);
}
/** "Submit today's study": marks the day as sent (the mentor sees the time). */
export function submitStudy(date) {
  update(s => { (s.study[date] ||= { items: [] }).sent = Date.now(); });
  sendStudy(date);
}
export function setOos(subject, chapter, on) {
  update(s => { if (on) s.oos[`${subject}::${chapter}`] = true; else delete s.oos[`${subject}::${chapter}`]; });
  enqueue('oos', 'chapters', { chapters: Object.keys(state.oos) });
}

// ---------- streak ----------
export function streakOf(attempts) {
  const days = new Set(attempts.map(a => localDate(new Date(a.submittedAt))));
  const doneToday = days.has(localDate());
  const d = new Date();
  if (!doneToday) d.setDate(d.getDate() - 1);
  let current = 0;
  while (days.has(localDate(d))) { current++; d.setDate(d.getDate() - 1); }
  let best = 0, run = 0, prev = null;
  for (const day of [...days].sort()) {
    const t = new Date(day + 'T00:00:00');
    run = prev && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
    best = Math.max(best, run); prev = t;
  }
  return { current, best: Math.max(best, current), doneToday, days };
}
export const streak = () => streakOf(state.attempts);

// ---------- backup (export only for students) ----------
export function exportBackup(name = uid) {
  const blob = new Blob([JSON.stringify({ app: 'neet27-dpp', user: uid, exportedAt: new Date().toISOString(), data: state }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `neet27-progress-${name}-${localDate()}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Parse a progress file for the admin dashboard (read-only; never written into the student's storage). */
export function parseBackup(text) {
  if (text.length > 8_000_000) throw new Error('File is too large.');
  const j = JSON.parse(text);
  if (j?.app !== 'neet27-dpp' || !j.data || !Array.isArray(j.data.attempts)) throw new Error('This is not a NEET DPP progress file.');
  const d = defaults();
  for (const k of Object.keys(d)) if (j.data[k] != null && typeof j.data[k] === typeof d[k]) d[k] = j.data[k];
  d.attempts = d.attempts.filter(a => a && typeof a.id === 'string' && Array.isArray(a.questions) && a.result);
  return { user: j.user || 'imported', data: d };
}

export function storageKB() { return Math.round(((localStorage.getItem(KEY()) || '').length) / 1024); }
