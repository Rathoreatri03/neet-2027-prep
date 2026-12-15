// Resolves the admin-defined daily task (config/app.json → tasks) against a student's data.
import { taskFor } from './config.js';
import { localDate } from './ui.js';

export function resolveTask(date, index, data) {
  const task = taskFor(date);
  if (!task) return null;
  const dayStart = new Date(date + 'T00:00:00').getTime();
  const items = (task.items || []).map((it, i) => {
    if (it.type === 'todo') return { i, kind: 'todo', label: it.text || 'Task', done: !!data.ticks?.[date]?.[i] };
    if (it.type === 'study') {
      // done when she ticked that topic (or, for a whole chapter, any topic of it) as studied that day
      const log = data.study?.[date]?.items || [];
      const done = log.some(x => x.s === it.subject && x.c === it.chapter && (!it.topic || x.t === it.topic)) || !!data.ticks?.[date]?.[i];
      return { i, kind: 'study', label: it.topic ? `📖 Study: ${it.topic}` : `📖 Study: ${it.chapter}`, sub: `${it.subject} · ${it.chapter}`, study: { s: it.subject, c: it.chapter, t: it.topic || it.chapter }, href: `#/vault/${it.subject}/${encodeURIComponent(it.chapter)}`, done };
    }
    const list = it.type === 'exam' ? index.exams : index.dpps;
    let paper = it.id === 'latest' ? (list.find(d => d.date <= date) || list[0]) : list.find(d => d.id === it.id);
    if (!paper) return { i, kind: 'todo', label: `${it.type === 'exam' ? 'Exam' : 'DPP'} "${it.id}" (not published yet)`, done: false, missing: true };
    const tries = data.attempts.filter(a => a.dppId === paper.id);
    const done = it.type === 'exam' ? tries.length > 0 : tries.some(a => a.submittedAt >= dayStart);
    const best = tries.reduce((b, a) => (!b || a.result.score > b.result.score ? a : b), null);
    return { i, kind: it.type === 'exam' ? 'exam' : 'dpp', paper, label: paper.title, href: `#/${it.type === 'exam' ? 'exam' : 'dpp'}/${paper.id}`, done, best };
  });
  return { date, title: task.title || "Today's task", message: task.message || '', items, doneCount: items.filter(x => x.done).length };
}

export const todayTask = (index, data) => resolveTask(localDate(), index, data);
