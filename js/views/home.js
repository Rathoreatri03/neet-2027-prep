import { h, icon, subjChip, statTile, emptyState, localDate, niceDate, pct, openOverlay, stagger, fmtDur, toast } from '../ui.js';
import * as store from '../store.js';
import { getIndex, isOpen } from '../api.js';
import { getConfig, examDate, texts, goalsFor, quoteFor, personalize, cheerFor, greetingFor, angryFor } from '../config.js';
import { session } from '../auth.js';
import { todayTask } from '../tasks.js';
import { dayLog, backlogFace } from '../daylog.js';
import { studyCard } from './study.js';
import { pushCard } from '../notify.js';

const daysTo = iso => Math.max(0, Math.ceil((new Date(iso + 'T09:00:00') - new Date()) / 86400000));

// ---------- daily accountability: last 14 days (✓ did the day's task · 😠 missed it · grey no task / before start / future)
const DAY_INFO = { done: ['✓', 'Done'], missed: ['😡', 'Missed: nothing done'], partial: ['😤', 'Part done'], pending: ['', 'Today: not done yet'], none: ['', 'No task that day'], before: ['', 'Before your start'], future: ['', 'Coming up'] };
function dayStrip(log) {
  const today = localDate();
  const cells = log.days.map((d, i) => {
    let [mark, what] = DAY_INFO[d.status] || DAY_INFO.none;
    if (d.status === 'partial' || d.status === 'missed') { mark = backlogFace(d.left); what = d.status === 'missed' ? 'Missed: nothing done' : `${Math.round(d.left * 100)}% of the task left`; }
    const dt = new Date(d.date + 'T12:00:00');
    const label = `${dt.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}: ${what}${d.title && ['done', 'missed', 'partial'].includes(d.status) ? ` (${personalize(d.title, session())})` : ''}`;
    return h('button', { type: 'button', class: 'day-col pop-in', style: { '--i': Math.min(i, 12) }, title: label, 'aria-label': label, onclick: () => toast(label, d.status === 'missed' || d.status === 'partial' ? 'bad' : d.status === 'done' ? 'ok' : '', 2600) },
      h('span', { class: 'day-wd' }, d.date === today ? 'Today' : dt.toLocaleDateString(undefined, { weekday: 'narrow' })),
      h('span', { class: `day-cell ${d.status}` }, mark || String(dt.getDate())));
  });
  return h('div', null,
    h('div', { class: 'flex items-center justify-between gap-2 mb-2' },
      h('span', { class: 'text-xs font-extrabold uppercase tracking-wider muted' }, 'Last 14 days'),
      log.missed ? h('span', { class: 'chip bg-rose-500/15 text-rose-300' }, `😠 ${log.missed} day(s) with backlog`) : h('span', { class: 'chip bg-emerald-500/15 text-emerald-300' }, 'No backlog 💪')),
    h('div', { class: 'day-grid' }, cells),
    h('div', { class: 'flex items-center gap-3 flex-wrap mt-2 text-[0.68rem] muted font-semibold' },
      h('span', { class: 'inline-flex items-center gap-1' }, h('i', { class: 'day-dot done' }), 'did the task'),
      h('span', { class: 'inline-flex items-center gap-1' }, h('i', { class: 'day-dot missed' }), 'missed / backlog (😕 a little → 😡 all)'),
      h('span', { class: 'inline-flex items-center gap-1' }, h('i', { class: 'day-dot none' }), 'no task')));
}

/** Big angry card when the last day with a task was skipped or left unfinished. It stays until she closes it (✕). */
const ANGRY_SEEN = uid => `neet27:angryClosed:v1:${uid}`;
function angryCard(log, task, index, me) {
  const last = log.lastTaskDay;
  if (!last || !(last.status === 'missed' || last.status === 'partial')) return null;
  if (me?.uid && localStorage.getItem(ANGRY_SEEN(me.uid)) === last.date) return null; // she closed it for this day
  let run = 0;
  for (const d of [...log.days].reverse()) { if (d.date >= localDate()) continue; if (d.status === 'missed' || d.status === 'partial') run++; else if (d.status === 'done') break; }
  const y = new Date(); y.setDate(y.getDate() - 1);
  const when = last.date === localDate(y) ? 'Yesterday' : new Date(last.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
  const next = task?.items.find(it => !it.done && it.href) || task?.items.find(it => it.href);
  const href = next?.href || (index.dpps[0] ? `#/dpp/${index.dpps[0].id}` : '#/dpps');
  const pctLeft = Math.round((last.left || 1) * 100);
  const card = h('div', { class: 'angry-card card card-pad mb-4 fade-up relative', role: 'alert' },
    h('button', { type: 'button', class: 'icon-btn absolute top-2 right-2', 'aria-label': 'Close', title: 'Close', onclick: () => { if (me?.uid) localStorage.setItem(ANGRY_SEEN(me.uid), last.date); card.classList.add('fade-out'); setTimeout(() => card.remove(), 220); } }, icon('x', 'w-4 h-4')),
    h('div', { class: 'flex items-start gap-3 pr-8' },
      h('span', { class: 'angry-face', 'aria-hidden': 'true' }, backlogFace(last.left || 1)),
      h('div', { class: 'min-w-0 flex-1' },
        h('div', { class: 'text-[0.7rem] font-extrabold uppercase tracking-wider text-rose-300' }, run > 1 ? `${run} days with backlog` : last.status === 'missed' ? `${when} was empty` : `${when}: ${pctLeft}% of the task left`),
        h('p', { class: 'font-extrabold text-base leading-snug mt-0.5 break-words' }, angryFor(localDate(), me)))),
    h('a', { href, class: 'btn btn-primary w-full mt-3 angry-go' }, icon('play', 'w-4 h-4'), "Do today's DPP now"));
  return card;
}

/** The checklist used both on the page and in the popup. */
export function taskList(task, onChange) {
  return h('div', { class: 'space-y-2' }, task.items.map((it, k) => {
    const check = h('span', { class: `check ${it.done ? 'on' : ''}` }, it.done ? icon('check', 'w-4 h-4') : null);
    const body = h('div', { class: 'flex-1 min-w-0' },
      h('div', { class: `font-bold text-sm ${it.done ? 'line-through muted' : ''}` }, it.label),
      it.kind === 'study' ? h('div', { class: 'text-xs muted' }, `${it.sub} · tap ✓ when studied`) : it.kind !== 'todo' ? h('div', { class: 'text-xs muted' }, `${it.kind === 'exam' ? '🏆 Exam' : '📝 DPP'} · ${it.paper.questionCount} Qs · ${it.paper.durationMinutes} min${it.best ? ` · best ${it.best.result.score}/${it.best.result.max}` : ''}`) : null);
    if (it.kind === 'study') {
      const tick = h('button', { type: 'button', class: 'flex-none', 'aria-label': it.done ? 'Mark not studied' : 'Mark studied', onclick: () => { store.toggleStudy(task.date, it.study, !it.done); onChange?.(); } }, check);
      return h('div', { class: 'flex items-center gap-3 p-3 rounded-2xl bg-white/5 fade-up', style: { '--i': k } }, tick, h('a', { href: it.href, class: 'flex-1 min-w-0 flex items-center gap-2 tap' }, body, icon('right', 'w-4 h-4 muted')));
    }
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
        h('p', { class: 'text-sm font-bold text-brand-300' }, texts(me).popupHello),
        h('h2', { class: 'text-xl font-extrabold' }, personalize(task.title, me)),
        task.message ? h('p', { class: 'muted text-sm mt-1 max-w-sm mx-auto' }, personalize(task.message, me)) : null),
      taskList(task, () => { ov.close(); location.reload(); }),
      h('button', { class: 'btn btn-primary w-full mt-5', onclick: () => ov.close() }, "Let's go! 💪"),
      quoteFor(localDate()) ? h('p', { class: 'text-xs italic muted text-center mt-3' }, `“${quoteFor(localDate())}”`) : null),
  });
}

export default async function home(view) {
  const me = session();
  const st = store.get();
  const streak = store.streak();
  const attempts = st.attempts;
  const totals = attempts.reduce((acc, a) => { acc.c += a.result.correct; acc.t += a.result.attempted; return acc; }, { c: 0, t: 0 });
  const today = localDate();
  const studied = st.usage[today] || 0;
  const T = texts(me);

  let index;
  try { index = await getIndex(); } catch (e) { view.append(emptyState('alert', 'Could not load', e.message)); return; }
  const task = todayTask(index, st);
  const log = me && !me.open ? dayLog(me.uid, index, st) : { days: [], missed: 0, lastTaskDay: null, today: null };

  // ---------- 1. greeting
  view.append(h('div', { class: 'flex items-end justify-between gap-3 mb-4 fade-up' },
    h('div', { class: 'min-w-0' },
      h('p', { class: 'muted text-sm font-semibold' }, greetingFor(localDate(), me)),
      h('h1', { class: 'text-2xl lg:text-3xl font-extrabold tracking-tight truncate' }, me?.name && me.name !== 'local' ? me.name : 'Future Doctor')),
    h('div', { class: 'text-right flex-none' },
      h('div', { class: 'text-3xl font-extrabold tabular text-brand-300 leading-none' }, String(daysTo(examDate()))),
      h('div', { class: 'text-[0.65rem] uppercase tracking-wider font-bold muted mt-1' }, 'days to NEET'))));

  // ---------- 1a. one tap to get alarms on the phone
  if (me && !me.open && me.role !== 'admin') { const pc = pushCard(me.uid); if (pc) view.append(pc); }

  // ---------- 1b. missed the last task day → angry card
  const angry = angryCard(log, task, index, me);
  if (angry) view.append(angry);

  // ---------- 2. one message (announcement, else today's cheer)
  const msg = personalize(getConfig().announcement, me) || cheerFor(today, me);
  if (msg) view.append(h('p', { class: 'text-sm leading-relaxed mb-5 px-4 py-3 rounded-2xl fade-up', style: { background: 'rgb(var(--b500) / .1)' } }, msg));

  const left = h('div', { class: 'lg:col-span-2' });
  const right = h('div', { class: 'space-y-4' });
  view.append(h('div', { class: 'grid gap-4 lg:grid-cols-3 items-start' }, left, right));

  // ---------- 3. today's task (with goals inside)
  const goals = goalsFor(today);
  const qsToday = attempts.filter(a => localDate(new Date(a.submittedAt)) === today).reduce((s, a) => s + (a.result.attempted || 0), 0);
  const goalRows = [
    goals.studyMinutes > 0 ? ['⏱️ Study', Math.round(studied / 60), goals.studyMinutes, 'min'] : null,
    goals.questions > 0 ? ['✍️ Questions', qsToday, goals.questions, ''] : null,
  ].filter(Boolean);
  const goalBox = goalRows.length ? h('div', { class: 'grid grid-cols-2 gap-3 mt-4' }, goalRows.map(([label, v, goal, unit]) => h('div', null,
    h('div', { class: 'flex justify-between text-xs font-bold text-white/90 mb-1' }, h('span', null, label), h('span', { class: 'tabular' }, `${v}/${goal}${unit ? ' ' + unit : ''}${v >= goal ? ' ✓' : ''}`)),
    h('div', { class: 'h-1.5 rounded-full bg-black/25 overflow-hidden' }, h('i', { class: 'block h-full rounded-full bg-white', style: { width: `${Math.min(100, pct(v, goal))}%` } }))))) : null;

  if (task) {
    const allDone = task.doneCount === task.items.length && task.items.length;
    left.append(h('div', { class: 'hero p-5 lg:p-6 fade-up shadow-glow' },
      h('div', { class: 'flex items-center justify-between mb-1' },
        h('span', { class: 'chip bg-white/15 text-white' }, icon('sparkles', 'w-3.5 h-3.5'), T.taskChip),
        h('span', { class: 'text-xs font-bold text-white/85' }, `${task.doneCount}/${task.items.length} done`)),
      h('h2', { class: 'text-xl lg:text-2xl font-extrabold mt-2' }, personalize(task.title, me)),
      task.message ? h('p', { class: 'text-white/85 text-sm mt-1' }, personalize(task.message, me)) : null,
      goalBox,
      h('div', { class: 'mt-4 [&_.bg-white\\/5]:bg-black/20' }, taskList(task, () => location.reload())),
      allDone ? h('p', { class: 'mt-4 font-extrabold text-center pop-in' }, T.allDone) : null));
    const seenKey = `neet27:taskSeen:${store.currentUid()}`;
    if (localStorage.getItem(seenKey) !== today && !allDone) {
      localStorage.setItem(seenKey, today);
      setTimeout(() => showTaskPopup(task, me), 450);
    }
  } else {
    left.append(h('div', { class: 'hero p-5 fade-up' }, h('p', { class: 'font-bold' }, '🌿 ', T.noTask), goalBox,
      index.dpps[0] ? h('a', { href: `#/dpp/${index.dpps[0].id}`, class: 'btn bg-white/20 text-white mt-4' }, icon('play', 'w-4 h-4'), 'Latest DPP') : null));
  }

  // ---------- 3b. what she studied today (sent to the mentor)
  if (me && !me.open) right.append(studyCard(today, () => { if (task?.items.some(it => it.kind === 'study')) dispatchEvent(new HashChangeEvent('hashchange')); }));

  // ---------- 4. compact progress + next exam
  const stat = (emoji, value, label) => h('div', { class: 'text-center flex-1' }, h('div', { class: 'text-xl font-extrabold tabular' }, `${emoji} ${value}`), h('div', { class: 'text-[0.68rem] font-bold muted uppercase tracking-wide mt-0.5 whitespace-nowrap' }, label));
  const streakStat = stat('🔥', streak.current, 'streak');
  if (log.missed) streakStat.append(h('span', { class: 'chip bg-rose-500/15 text-rose-300 mt-1 px-1.5 py-0.5 text-[0.62rem]', title: `${log.missed} missed day(s) in the last 14 days` }, `😠 ${log.missed}`));
  right.append(h('div', { class: 'card card-pad fade-up' },
    h('div', { class: 'flex divide-x divide-white/10' },
      streakStat, stat('⏱️', fmtDur(studied), 'today'), stat('🎯', totals.t ? `${pct(totals.c, totals.t)}%` : '–', 'accuracy')),
    h('div', { class: 'mt-4' }, log.days.length ? dayStrip(log) : null)));

  const upcoming = index.exams.filter(e => !isOpen(e)).sort((a, b) => Date.parse(a.availableFrom) - Date.parse(b.availableFrom))[0];
  const openNotDone = index.exams.filter(e => isOpen(e) && !store.attemptsFor(e.id).length);
  if (openNotDone.length) right.append(h('a', { href: '#/exams', class: 'card px-4 py-3 flex items-center gap-3 tap fade-up' }, h('span', { class: 'text-2xl' }, '🏆'), h('div', { class: 'flex-1 min-w-0' }, h('div', { class: 'font-bold text-sm' }, `${openNotDone.length} test(s) open`), h('div', { class: 'text-xs muted truncate' }, openNotDone[0].title)), icon('right', 'w-4 h-4 muted')));
  else if (upcoming) right.append(h('a', { href: '#/exams', class: 'card px-4 py-3 flex items-center gap-3 tap fade-up' }, h('span', { class: 'text-2xl' }, '⏳'), h('div', { class: 'flex-1 min-w-0' }, h('div', { class: 'font-bold text-sm truncate' }, upcoming.title), h('div', { class: 'text-xs muted' }, `opens in ${Math.max(1, Math.ceil((Date.parse(upcoming.availableFrom) - Date.now()) / 86400000))} day(s)`)), icon('right', 'w-4 h-4 muted')));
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
