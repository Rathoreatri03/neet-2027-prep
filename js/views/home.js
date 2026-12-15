import { h, icon, subjChip, statTile, emptyState, localDate, niceDate, pct, openOverlay, stagger, fmtDur } from '../ui.js';
import * as store from '../store.js';
import { getIndex, isOpen } from '../api.js';
import { getConfig, examDate, texts, goalsFor, quoteFor, personalize, cheerFor } from '../config.js';
import { session } from '../auth.js';
import { todayTask } from '../tasks.js';

function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Late-night grind' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
}
const daysTo = iso => Math.max(0, Math.ceil((new Date(iso + 'T09:00:00') - new Date()) / 86400000));

function weekStrip(days) {
  const out = [];
  const d = new Date(); d.setDate(d.getDate() - 6);
  for (let i = 0; i < 7; i++) {
    const done = days.has(localDate(d));
    const isToday = i === 6;
    out.push(h('div', { class: 'flex flex-col items-center gap-1.5 flex-1 pop-in', style: { '--i': i } },
      h('span', { class: 'text-[0.65rem] font-bold muted' }, d.toLocaleDateString(undefined, { weekday: 'narrow' })),
      h('span', { class: `w-8 h-8 rounded-full grid place-items-center text-xs font-extrabold ${done ? 'text-white shadow-lg' : isToday ? 'border-2 border-dashed text-brand-300' : 'bg-white/5 muted'}`, style: done ? { background: 'linear-gradient(135deg,#fb923c,#f43f5e)' } : isToday ? { borderColor: 'rgb(var(--b400) / .6)' } : null },
        done ? icon('flame', 'w-4 h-4') : String(d.getDate()))));
    d.setDate(d.getDate() + 1);
  }
  return h('div', { class: 'flex justify-between' }, out);
}

/** The checklist used both on the page and in the popup. */
export function taskList(task, onChange) {
  return h('div', { class: 'space-y-2' }, task.items.map((it, k) => {
    const check = h('span', { class: `check ${it.done ? 'on' : ''}` }, it.done ? icon('check', 'w-4 h-4') : null);
    const body = h('div', { class: 'flex-1 min-w-0' },
      h('div', { class: `font-bold text-sm ${it.done ? 'line-through muted' : ''}` }, it.label),
      it.kind !== 'todo' ? h('div', { class: 'text-xs muted' }, `${it.kind === 'exam' ? '🏆 Exam' : '📝 DPP'} · ${it.paper.questionCount} Qs · ${it.paper.durationMinutes} min${it.best ? ` · best ${it.best.result.score}/${it.best.result.max}` : ''}`) : null);
    const row = it.kind === 'todo'
      ? h('button', { class: 'w-full text-left flex items-center gap-3 p-3 rounded-2xl bg-white/5 tap fade-up', style: { '--i': k }, onclick: () => { if (it.missing) return; store.toggleTick(task.date, it.i, task.items.length); onChange?.(); } }, check, body)
      : h('a', { href: it.href, class: 'flex items-center gap-3 p-3 rounded-2xl bg-white/5 tap fade-up', style: { '--i': k } }, check, body, icon('right', 'w-4 h-4 muted'));
    return row;
  }));
}

function showTaskPopup(task, me) {
  const ov = openOverlay({
    kind: 'sheet',
    content: h('div', null,
      h('div', { class: 'text-center mb-4' },
        h('div', { class: 'text-5xl mb-2 pop-in' }, '🎯'),
        h('p', { class: 'text-sm font-bold text-brand-300' }, personalize('Hey {nick}! Here is your plan for today', me)),
        h('h2', { class: 'text-xl font-extrabold' }, personalize(task.title, me)),
        task.message ? h('p', { class: 'muted text-sm mt-1 max-w-sm mx-auto' }, personalize(task.message, me)) : null),
      taskList(task, () => { ov.close(); location.reload(); }),
      h('button', { class: 'btn btn-primary w-full mt-5', onclick: () => ov.close() }, "Let's go! 💪")),
  });
}

export default async function home(view) {
  const me = session();
  const st = store.get();
  const streak = store.streak();
  const attempts = [...st.attempts].sort((a, b) => b.submittedAt - a.submittedAt);
  const totals = attempts.reduce((acc, a) => { acc.c += a.result.correct; acc.t += a.result.attempted; return acc; }, { c: 0, t: 0 });
  const today = localDate();
  const studied = st.usage[today] || 0;

  let index;
  try { index = await getIndex(); } catch (e) { view.append(emptyState('alert', 'Could not load', e.message)); return; }
  const task = todayTask(index, st);

  // ---------- header
  view.append(h('div', { class: 'flex items-end justify-between mb-5 fade-up' },
    h('div', null,
      h('p', { class: 'muted text-sm font-semibold' }, `${greeting()}, ${personalize('{nick}', me)} 💜`),
      h('h1', { class: 'text-2xl lg:text-3xl font-extrabold tracking-tight' }, (me?.name && me.name !== 'local' ? me.name : 'Future Doctor') + ' 👋')),
    h('div', { class: 'text-right' },
      h('div', { class: 'text-3xl font-extrabold tabular text-brand-300' }, String(daysTo(examDate()))),
      h('div', { class: 'text-[0.65rem] uppercase tracking-wider font-bold muted' }, 'days to NEET'))));

  const quote = quoteFor(today);
  if (quote) view.append(h('p', { class: 'text-sm italic muted -mt-3 mb-4 fade-up' }, `“${quote}”`));
  const T = texts(me);
  const cheer = cheerFor(today, me);
  if (cheer) view.append(h('div', { class: 'card px-4 py-3 mb-4 flex gap-3 items-center fade-up' }, h('span', { class: 'text-2xl pop-in' }, '🌸'), h('p', { class: 'text-sm font-semibold leading-relaxed' }, cheer)));
  const ann = personalize(getConfig().announcement, me);
  if (ann) view.append(h('div', { class: 'card px-4 py-3 mb-4 flex gap-3 items-start fade-up', style: { borderColor: 'rgb(var(--b400) / .35)' } },
    h('span', { class: 'text-xl' }, '📣'), h('p', { class: 'text-sm leading-relaxed' }, ann)));

  const left = h('div', { class: 'space-y-4 lg:col-span-2' });
  const right = h('div', { class: 'space-y-4' });
  view.append(h('div', { class: 'grid gap-4 lg:grid-cols-3 items-start' }, left, right));

  // ---------- today's task
  if (task) {
    const pctDone = pct(task.doneCount, task.items.length);
    left.append(h('div', { class: 'hero p-5 lg:p-6 fade-up shadow-glow' },
      h('div', { class: 'flex items-center justify-between mb-1' },
        h('span', { class: 'chip bg-white/15 text-white' }, icon('sparkles', 'w-3.5 h-3.5'), T.taskChip),
        h('span', { class: 'text-xs font-bold text-white/85' }, `${task.doneCount}/${task.items.length} done`)),
      h('h2', { class: 'text-xl lg:text-2xl font-extrabold mt-2' }, personalize(task.title, me)),
      task.message ? h('p', { class: 'text-white/85 text-sm mt-1' }, personalize(task.message, me)) : null,
      h('div', { class: 'h-2 rounded-full bg-black/25 mt-4 overflow-hidden' }, h('i', { class: 'block h-full rounded-full bg-white transition-all', style: { width: `${pctDone}%` } })),
      h('div', { class: 'mt-4 [&_.bg-white\\/5]:bg-black/20' }, taskList(task, () => location.reload())),
      task.doneCount === task.items.length && task.items.length ? h('p', { class: 'mt-4 font-extrabold text-center pop-in' }, T.allDone) : null));
    const seenKey = `neet27:taskSeen:${store.currentUid()}`;
    if (localStorage.getItem(seenKey) !== today && task.doneCount < task.items.length) {
      localStorage.setItem(seenKey, today);
      setTimeout(() => showTaskPopup(task, me), 450);
    }
  } else left.append(h('div', { class: 'card card-pad fade-up text-sm muted' }, '🌿 ', T.noTask));

  // ---------- quick actions
  const latestDpp = index.dpps[0];
  const openExams = index.exams.filter(isOpen);
  const upcoming = index.exams.filter(e => !isOpen(e)).sort((a, b) => Date.parse(a.availableFrom) - Date.parse(b.availableFrom))[0];
  left.append(h('div', { class: 'grid grid-cols-2 gap-3' }, stagger([
    latestDpp ? h('a', { href: `#/dpp/${latestDpp.id}`, class: 'card card-pad tap fade-up' },
      h('div', { class: 'w-10 h-10 rounded-2xl grid place-items-center bg-brand-500/15 text-brand-300 mb-3' }, icon('zap')),
      h('div', { class: 'font-extrabold' }, 'Latest DPP'), h('div', { class: 'text-xs muted clamp-2 mt-0.5' }, latestDpp.title)) : null,
    h('a', { href: '#/exams', class: 'card card-pad tap fade-up' },
      h('div', { class: 'w-10 h-10 rounded-2xl grid place-items-center bg-amber-500/15 text-amber-300 mb-3' }, icon('trophy')),
      h('div', { class: 'font-extrabold' }, 'Exams'), h('div', { class: 'text-xs muted mt-0.5' }, `${openExams.length} open${upcoming ? ' · 1 upcoming' : ''}`)),
    h('a', { href: '#/vault', class: 'card card-pad tap fade-up' },
      h('div', { class: 'w-10 h-10 rounded-2xl grid place-items-center bg-emerald-500/15 text-emerald-300 mb-3' }, icon('book')),
      h('div', { class: 'font-extrabold' }, 'Syllabus'), h('div', { class: 'text-xs muted mt-0.5' }, 'NCERT chapters & topics')),
    h('a', { href: '#/mistakes', class: 'card card-pad tap fade-up' },
      h('div', { class: 'w-10 h-10 rounded-2xl grid place-items-center bg-rose-500/15 text-rose-300 mb-3' }, icon('target')),
      h('div', { class: 'font-extrabold' }, 'Mistakes'), h('div', { class: 'text-xs muted mt-0.5' }, `${store.activeMistakeCount()} to fix`)),
  ].filter(Boolean))));

  // ---------- recent attempts
  if (attempts.length) {
    left.append(h('div', { class: 'section-title' }, 'Recent attempts'));
    left.append(h('div', { class: 'space-y-2' }, stagger(attempts.slice(0, 4).map(a => {
      const r = a.result, p = r.max ? r.score / r.max : 0;
      return h('a', { href: `#/result/${a.id}`, class: 'card px-4 py-3 flex items-center gap-3 tap fade-up' },
        h('div', { class: `w-11 h-11 rounded-2xl grid place-items-center font-extrabold text-sm ${p >= 0.65 ? 'bg-emerald-500/15 text-emerald-300' : p >= 0.4 ? 'bg-amber-500/15 text-amber-300' : 'bg-rose-500/15 text-rose-300'}` }, `${pct(Math.max(0, r.score), r.max)}%`),
        h('div', { class: 'flex-1 min-w-0' },
          h('div', { class: 'font-bold truncate' }, a.title),
          h('div', { class: 'text-xs muted' }, `${new Date(a.submittedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${r.score}/${r.max} · ${r.correct}✓ ${r.wrong}✗`)),
        icon('right', 'w-4 h-4 muted'));
    }))));
  }

  // ---------- right column: stats, week, upcoming exam
  right.append(h('div', { class: 'grid grid-cols-2 gap-2' }, stagger([
    statTile('Streak', `${streak.current}🔥`, `best ${streak.best}`),
    statTile('Studied today', fmtDur(studied), 'in the app'),
    statTile('Tests done', String(attempts.length), 'DPPs + exams'),
    statTile('Accuracy', totals.t ? `${pct(totals.c, totals.t)}%` : '–', 'overall'),
  ].map(t => { t.classList.add('pop-in'); return t; }))));
  right.append(h('div', { class: 'card card-pad fade-up' },
    h('div', { class: 'flex items-center justify-between mb-3' },
      h('span', { class: 'font-extrabold text-sm' }, 'This week'),
      h('span', { class: `chip ${streak.doneToday ? 'bg-emerald-500/15 text-emerald-300' : 'bg-orange-500/15 text-orange-300'}` }, streak.doneToday ? '✓ Today done' : 'Keep the streak alive!')),
    weekStrip(streak.days)));
  const goals = goalsFor(today);
  const qsToday = attempts.filter(a => localDate(new Date(a.submittedAt)) === today).reduce((s, a) => s + (a.result.attempted || 0), 0);
  const goalRows = [
    goals.studyMinutes > 0 ? ['⏱️ Study time', Math.round(studied / 60), goals.studyMinutes, 'min'] : null,
    goals.questions > 0 ? ['✍️ Questions solved', qsToday, goals.questions, 'Qs'] : null,
  ].filter(Boolean);
  if (goalRows.length) right.prepend(h('div', { class: 'card card-pad fade-up' },
    h('div', { class: 'font-extrabold text-sm mb-3' }, T.goalTitle),
    h('div', { class: 'space-y-3' }, goalRows.map(([label, v, goal, unit]) => h('div', null,
      h('div', { class: 'flex justify-between text-sm mb-1' }, h('span', { class: 'font-semibold' }, label), h('span', { class: `tabular text-xs font-bold ${v >= goal ? 'text-emerald-300' : 'muted'}` }, `${v}/${goal} ${unit}${v >= goal ? ' ✓' : ''}`)),
      h('div', { class: 'bar' }, h('i', { style: { width: `${Math.min(100, pct(v, goal))}%`, background: v >= goal ? '#10b981' : 'rgb(var(--b500))' } })))))));
  if (upcoming) {
    const ms = Date.parse(upcoming.availableFrom) - Date.now();
    right.append(h('a', { href: '#/exams', class: 'card card-pad block tap fade-up', style: { borderColor: 'rgb(245 158 11 / .35)' } },
      h('div', { class: 'flex items-center gap-2 mb-2' }, h('span', { class: 'chip bg-amber-500/15 text-amber-300' }, '⏳ Upcoming exam'), h('span', { class: 'text-xs muted ml-auto' }, `in ${Math.ceil(ms / 86400000)} day(s)`)),
      h('div', { class: 'font-extrabold' }, upcoming.title),
      h('div', { class: 'text-xs muted mt-1' }, `${niceDate(upcoming.date)} · ${upcoming.questionCount} Qs · tap to see the syllabus`)));
  }
}

export function dppCard(d, i = 0) {
  const done = store.attemptsFor(d.id);
  const best = done.reduce((b, a) => (!b || a.result.score > b.result.score ? a : b), null);
  const isToday = d.date === localDate();
  return h('a', { href: `#/${d.kind === 'exam' ? 'exam' : 'dpp'}/${d.id}`, class: 'card card-pad tap fade-up flex flex-col gap-2', style: { '--i': i, ...(isToday ? { borderColor: 'rgb(var(--b400) / .5)' } : {}) } },
    h('div', { class: 'flex items-center gap-1.5 flex-wrap' }, isToday ? h('span', { class: 'chip bg-brand-500/20 text-brand-300' }, '✨ Today') : null, d.subjects.map(subjChip), h('span', { class: 'text-[0.7rem] muted ml-auto' }, niceDate(d.date))),
    h('div', { class: 'font-extrabold leading-snug' }, d.title),
    h('div', { class: 'text-xs muted clamp-2' }, d.topic),
    h('div', { class: 'flex items-center gap-2 mt-auto pt-1' },
      h('span', { class: 'text-xs font-bold muted' }, `${d.questionCount} Qs · ${d.durationMinutes} min`),
      best ? h('span', { class: 'chip bg-emerald-500/15 text-emerald-300 ml-auto' }, icon('check', 'w-3 h-3'), `${best.result.score}/${best.result.max}`)
        : h('span', { class: 'chip chip-soft ml-auto' }, 'New')));
}
