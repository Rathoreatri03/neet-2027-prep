// Loads config/app.json — the single file the admin edits (users, rules, daily tasks, sync).
let cfg = null;

const DEFAULT_RULES = { strict: true, maxExits: 3, fullscreen: true, camera: 'optional' };

export async function loadConfig(force = false) {
  if (cfg && !force) return cfg;
  try {
    const r = await fetch('config/app.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(String(r.status));
    cfg = await r.json();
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

export const examDate = () => getConfig().examDate || '2027-05-02';

const DEFAULT_TEXTS = {
  taskChip: "Today's task",
  allDone: '🎉 All done for today, {nick}. Proud of you!',
  noTask: 'No task today. Revise your Mistake Bank or try a chapter practice.',
  goalTitle: "Today's goals",
};
/** Replace {nick} / {name} in admin-written text with the signed-in student's names. */
export function personalize(text, me) {
  const full = me?.name || '';
  const nick = me?.nickname || full.replace(/^Dr\.?\s*/i, '').split(' ')[0] || 'Champ';
  return String(text || '').replace(/\{nick\}/g, nick).replace(/\{name\}/g, full || nick);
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
