// Loads config/app.json — the single file the admin edits (users, rules, daily tasks, sync).
let cfg = null;

const DEFAULT_RULES = { strict: true, maxExits: 3, fullscreen: true, camera: 'optional' };

export async function loadConfig(force = false) {
  if (cfg && !force) return cfg;
  try {
    const r = await fetch('config/app.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(String(r.status));
    const fresh = await r.json();
    cfg = pinned && Date.now() - pinned.at < 180000 && JSON.stringify(fresh) !== JSON.stringify(pinned.cfg) ? pinned.cfg : fresh;
  } catch {
    cfg = {};
  }
  cfg.auth ||= { enabled: false };
  cfg.users ||= [];
  cfg.rules ||= {};
  cfg.tasks ||= {};
  cfg.sync ||= { url: '' };
  return cfg;
}

export const getConfig = () => cfg || {};
/** After the admin publishes, use the new config on this device right away (the site redeploys in ~1 min). */
export function useConfig(next) { cfg = JSON.parse(JSON.stringify(next)); pinned = { at: Date.now(), cfg }; }
let pinned = null;

/** Exam rules for a test kind ('dpp' | 'exam' | 'custom' | 'mistakes'). */
export function rulesFor(kind) {
  const r = getConfig().rules || {};
  const base = kind === 'exam' ? r.exam : r.dpp;
  const out = { ...DEFAULT_RULES, ...(base || {}) };
  out.maxExits = [1, 2, 3, 4, 5].includes(out.maxExits) ? out.maxExits : 3;
  if (!['off', 'optional', 'required'].includes(out.camera)) out.camera = 'optional';
  return out;
}

export function taskFor(date) {
  const t = getConfig().tasks || {};
  return t[date] || t.default || null;
}

/**
 * Who can see a DPP/exam. config.papers[id] = { hidden?: true, only?: [uid…], oos?: [question id…] }.
 * No entry → every student whose users[].allPapers is not false ("gets every new DPP automatically").
 */
export function canSee(id, uid, c = getConfig()) {
  const p = c.papers?.[id] || {};
  if (p.hidden) return false;
  if (Array.isArray(p.only)) return p.only.includes(uid);
  const u = (c.users || []).find(x => x.id === uid);
  return !!u && u.allPapers !== false;
}
/** Questions the mentor marked out of syllabus: config.papers[id].oos = ['q3', 'q7', …]. They count for no one. */
export const paperOosIds = (id, c = getConfig()) => (Array.isArray(c.papers?.[id]?.oos) ? c.papers[id].oos : []);
export const isPaperOos = (q, c = getConfig()) => !!q?.dppId && paperOosIds(q.dppId, c).includes(q.id);
export const students = (c = getConfig()) =>(c.users || []).filter(u => u.role !== 'admin');

export const examDate = () => getConfig().examDate || '2027-05-02';

const DEFAULT_TEXTS = {
  taskChip: "Today's task",
  allDone: '🎉 All done for today, {nick}. Proud of you!',
  noTask: 'No task today. Revise your Mistake Bank or try a chapter practice.',
  goalTitle: "Today's goals",
  popupHello: 'Hey {nick}! Here is your plan for today',
};
/** Replace {nick} / {name} in admin-written text with the signed-in student's names. */
export function personalize(text, me) {
  const full = me?.name || '';
  const nick = me?.nickname || full.replace(/^Dr\.?\s*/i, '').split(' ')[0] || 'Champ';
  return String(text || '').replace(/\{nick\}/g, nick).replace(/\{name\}/g, full || nick).replace(/\{time\}/g, timeOfDay());
}
/** "Good morning" etc. for {time}. */
export function timeOfDay(hr = new Date().getHours()) {
  return hr < 5 ? 'Late-night grind' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
}
/** Ready-made greetings the admin can tick in Controls → Personal touch. */
export const GREETING_PRESETS = [
  '{time}, {nick} 💜',
  'Hey {nick}! Ready to crush today? 💪',
  '{time}, future Dr. {nick} 🩺',
  'Welcome back, {nick}! One step closer to NEET 🌟',
  "{nick}, you've got this! 🔥",
];
/** The home-screen greeting for a user: their ticked/custom greetings rotate daily (users[].greetings). */
export function greetingFor(date, me) {
  const u = (getConfig().users || []).find(x => x.id === me?.uid);
  const list = (u?.greetings || []).filter(g => String(g).trim());
  const pool = list.length ? list : [GREETING_PRESETS[0]];
  const day = Math.floor(Date.parse(date + 'T12:00:00') / 86400000);
  return personalize(pool[((day % pool.length) + pool.length) % pool.length], me);
}
/** UI wording the admin can override in config.texts (supports {nick} and {name}). */
export function texts(me) {
  const t = { ...DEFAULT_TEXTS, ...(getConfig().texts || {}) };
  for (const k of Object.keys(t)) t[k] = personalize(t[k], me);
  return t;
}
/** A cheer for the day from config.cheers, personalised. */
export function cheerFor(date, me, salt = 0) {
  const c = (getConfig().cheers || []).filter(Boolean);
  if (!c.length) return '';
  const n = Math.floor(new Date(date + 'T00:00:00').getTime() / 86400000) + salt;
  return personalize(c[((n % c.length) + c.length) % c.length], me);
}

/** Daily goals: config.goals, overridden per day by tasks[date].goals. */
export function goalsFor(date) {
  const base = { studyMinutes: 0, questions: 0, ...(getConfig().goals || {}) };
  const t = (getConfig().tasks || {})[date];
  return { ...base, ...(t?.goals || {}) };
}

/** A quote for the day, rotating through config.quotes. */
export function quoteFor(date) {
  const q = (getConfig().quotes || []).filter(Boolean);
  if (!q.length) return '';
  const n = Math.floor(new Date(date + 'T00:00:00').getTime() / 86400000);
  return q[((n % q.length) + q.length) % q.length];
}
