// Daily accountability: did she do each day's task? (green ✓ done · red 😠 missed · grey no task / before her start / future)
import { getConfig } from './config.js';
import { localDate } from './ui.js';

const dayOf = ts => localDate(new Date(ts));
const shift = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return localDate(d); };

/**
 * The first day that counts: her first sign-in / test on this device (remembered, since logins are capped),
 * never before the mentor's last "fresh start" (users[].resetAt).
 */
export function startDay(uid, data, c = getConfig(), remember = true) {
  const reset = +((c.users || []).find(u => u.id === uid)?.resetAt) || 0;
  const seen = [data.logins?.[0], ...(data.attempts || []).map(a => a.submittedAt)].filter(t => Number.isFinite(t) && t > 0);
  let first = seen.length ? Math.min(...seen) : Date.now();
  if (remember) {
    const key = `neet27:since:${uid}`;
    const kept = +localStorage.getItem(key) || 0;
    if (kept && kept < first) first = kept;
    try { localStorage.setItem(key, String(first)); } catch { /* full */ }
  }
  return dayOf(Math.max(first, reset));
}

/** Did she do the task of `date`? Papers in the plan count on that day; "latest"/default plans accept any DPP that day. */
function didTask(task, date, tries, data, index, isDefault) {
  const papers = (task.items || []).filter(it => it.type === 'dpp' || it.type === 'exam');
  if (!papers.length) return tries.length > 0 || Object.keys(data.ticks?.[date] || {}).length > 0;
  const known = new Set([...(index?.dpps || []), ...(index?.exams || [])].map(p => p.id));
  const ids = papers.filter(it => it.id && it.id !== 'latest' && known.has(it.id)).map(it => it.id);
  const anyDpp = isDefault || !ids.length || papers.some(it => it.id === 'latest');
  const dppIds = new Set((index?.dpps || []).map(p => p.id));
  return tries.some(a => ids.includes(a.dppId) || (anyDpp && (a.kind === 'dpp' || dppIds.has(a.dppId))));
}

/**
 * The last `n` days, oldest first: [{ date, status, title }] with status
 * 'done' | 'missed' | 'pending' (today, not done yet) | 'none' (no task) | 'before' (before her start) | 'future'.
 */
export function dayLog(uid, index, data, { n = 14, c = getConfig(), remember = true, today = localDate() } = {}) {
  const start = startDay(uid, data, c, remember);
  const byDay = {};
  for (const a of data.attempts || []) if (a?.submittedAt) (byDay[dayOf(a.submittedAt)] ||= []).push(a);
  const tasks = c.tasks || {};
  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = shift(today, -i);
    const own = tasks[date], task = own || tasks.default || null;
    let status;
    if (date > today) status = 'future';
    else if (date < start) status = 'before';
    else if (!task) status = 'none';
    else if (didTask(task, date, byDay[date] || [], data, index, !own)) status = 'done';
    else status = date === today ? 'pending' : 'missed';
    days.push({ date, status, title: task?.title || '' });
  }
  const past = days.filter(d => d.date < today && (d.status === 'done' || d.status === 'missed'));
  return { days, missed: days.filter(d => d.status === 'missed').length, lastTaskDay: past.at(-1) || null, today: days.at(-1) };
}
