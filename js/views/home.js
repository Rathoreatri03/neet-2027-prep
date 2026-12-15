import { h, icon, subjChip, statTile, emptyState, localDate, niceDate, pct, toast } from '../ui.js';
import * as store from '../store.js';
import { getIndex } from '../api.js';

function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Late-night grind' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
}

function pickToday(index) {
  const today = localDate();
  const attempted = new Set(store.get().attempts.map(a => a.dppId));
  return index.find(d => d.date === today)
    || index.find(d => d.date <= today && !attempted.has(d.id))
    || index.find(d => !attempted.has(d.id))
    || index[0];
}

function diffBar(diff, total) {
  return h('div', { class: 'flex h-1.5 rounded-full overflow-hidden bg-white/10 w-full' },
    h('i', { style: { width: `${pct(diff.Easy, total)}%`, background: '#34d399' } }),
    h('i', { style: { width: `${pct(diff.Medium, total)}%`, background: '#fbbf24' } }),
    h('i', { style: { width: `${pct(diff.Hard, total)}%`, background: '#fb7185' } }));
}

function weekStrip(days) {
  const out = [];
  const d = new Date(); d.setDate(d.getDate() - 6);
  for (let i = 0; i < 7; i++) {
    const key = localDate(d);
    const done = days.has(key);
    const isToday = i === 6;
    out.push(h('div', { class: 'flex flex-col items-center gap-1.5 flex-1' },
      h('span', { class: 'text-[0.65rem] font-bold muted' }, d.toLocaleDateString(undefined, { weekday: 'narrow' })),
      h('span', { class: `w-8 h-8 rounded-full grid place-items-center text-xs font-extrabold ${done ? 'bg-gradient-to-br from-orange-400 to-rose-500 text-white shadow-lg shadow-orange-500/30' : isToday ? 'border-2 border-dashed border-brand-400/60 text-brand-300' : 'bg-white/5 text-slate-500'}` },
        done ? icon('flame', 'w-4 h-4') : String(d.getDate()))));
    d.setDate(d.getDate() + 1);
  }
  return h('div', { class: 'flex justify-between' }, out);
}

export default async function home(view) {
  const st = store.get();
  const streak = store.streak();
  const attempts = [...st.attempts].sort((a, b) => b.submittedAt - a.submittedAt);
  const totals = attempts.reduce((acc, a) => { acc.c += a.result.correct; acc.t += a.result.attempted; return acc; }, { c: 0, t: 0 });
  const focus = attempts.filter(a => a.attention?.enabled && a.attention.score != null);
  const days = store.daysToExam();

  // --- greeting + name onboarding
  const name = st.profile.name;
  view.append(h('div', { class: 'flex items-end justify-between mb-4 fade-up' },
    h('div', null,
      h('p', { class: 'muted text-sm font-semibold' }, greeting() + (name ? ',' : '')),
      h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, name || 'Future Doctor 🩺')),
    h('div', { class: 'text-right' },
      h('div', { class: 'text-2xl font-extrabold tabular bg-gradient-to-r from-brand-300 to-phy-300 bg-clip-text text-transparent' }, String(days)),
      h('div', { class: 'text-[0.65rem] uppercase tracking-wider font-bold muted' }, 'days to NEET'))));

  if (!name) {
    const input = h('input', { class: 'input', placeholder: 'Your first name', maxlength: '30', autocomplete: 'given-name' });
    view.append(h('form', {
      class: 'card card-pad mb-4 fade-up flex gap-2 items-center', onsubmit: e => {
        e.preventDefault();
        const v = input.value.trim();
        if (!v) return;
        store.update(s => { s.profile.name = v; });
        toast(`Welcome, ${v}! Let's crack NEET 2027 together 💜`, 'ok');
        location.reload();
      },
    }, h('div', { class: 'flex-1' }, h('p', { class: 'text-sm font-bold mb-2' }, 'What should we call you?'), input),
    h('button', { class: 'btn btn-primary self-end' }, 'Save')));
  }

  // --- stats row
  view.append(h('div', { class: 'grid grid-cols-4 gap-2 mb-4 fade-up' },
    statTile('Streak', `${streak.current}🔥`, `best ${streak.best}`),
    statTile('DPPs', String(attempts.length), 'completed'),
    statTile('Accuracy', totals.t ? `${pct(totals.c, totals.t)}%` : '–', 'overall'),
    statTile('Focus', focus.length ? `${Math.round(focus.reduce((s, a) => s + a.attention.score, 0) / focus.length)}%` : '–', 'avg')));

  // --- streak week
  view.append(h('div', { class: 'card card-pad mb-4 fade-up' },
    h('div', { class: 'flex items-center justify-between mb-3' },
      h('span', { class: 'font-extrabold text-sm' }, 'This week'),
      h('span', { class: `chip ${streak.doneToday ? 'bg-emerald-500/15 text-emerald-300' : 'bg-orange-500/15 text-orange-300'}` },
        streak.doneToday ? '✓ Today done' : streak.current ? 'Keep the streak alive today!' : 'Start your streak today')),
    weekStrip(streak.days)));

  // --- today's DPP
  let index = [];
  try { index = await getIndex(); } catch (e) { view.append(emptyState('alert', 'Could not load DPPs', e.message)); return; }
  if (!index.length) { view.append(emptyState('book', 'No DPPs yet', 'New daily practice sheets will appear here.')); return; }

  const today = pickToday(index);
  const tAttempts = store.attemptsFor(today.id);
  const best = tAttempts.reduce((b, a) => (!b || a.result.score > b.result.score ? a : b), null);
  view.append(h('a', { href: `#/dpp/${today.id}`, class: 'hero block p-5 mb-2 shadow-glow fade-up' },
    h('div', { class: 'flex items-center justify-between mb-3' },
      h('span', { class: 'chip bg-white/15 text-white' }, icon('sparkles', 'w-3.5 h-3.5'), today.date === localDate() ? "Today's DPP" : 'Up next'),
      h('span', { class: 'text-xs font-semibold text-white/80' }, niceDate(today.date))),
    h('h2', { class: 'text-xl font-extrabold leading-tight' }, today.title),
    h('p', { class: 'text-white/80 text-sm mt-1' }, today.topic),
    h('div', { class: 'flex flex-wrap gap-1.5 mt-3' }, today.subjects.map(subjChip)),
    h('div', { class: 'grid grid-cols-3 gap-2 mt-4 text-center' },
      [['Questions', today.questionCount], ['Minutes', today.durationMinutes], ['Max marks', today.questionCount * 4]].map(([k, v]) =>
        h('div', { class: 'rounded-2xl bg-black/20 py-2' }, h('div', { class: 'text-lg font-extrabold' }, String(v)), h('div', { class: 'text-[0.65rem] uppercase tracking-wider text-white/70 font-bold' }, k)))),
    h('div', { class: 'mt-4' }, diffBar(today.difficulty, today.questionCount)),
    h('div', { class: 'mt-4 flex items-center justify-between' },
      h('span', { class: 'text-sm font-semibold text-white/85' }, best ? `Best: ${best.result.score}/${best.result.max} · ${best.result.accuracy}% acc` : 'Not attempted yet'),
      h('span', { class: 'btn bg-white text-ink-900 py-2.5' }, icon('play', 'w-4 h-4'), best ? 'Open' : 'Start'))));

  // --- recent attempts
  if (attempts.length) {
    view.append(h('div', { class: 'section-title' }, 'Recent attempts'));
    view.append(h('div', { class: 'space-y-2' }, attempts.slice(0, 5).map(a => {
      const r = a.result;
      return h('a', { href: `#/result/${a.id}`, class: 'card px-4 py-3 flex items-center gap-3 fade-up' },
        h('div', { class: `w-11 h-11 rounded-2xl grid place-items-center font-extrabold text-sm ${r.score / r.max >= 0.65 ? 'bg-emerald-500/15 text-emerald-300' : r.score / r.max >= 0.4 ? 'bg-amber-500/15 text-amber-300' : 'bg-rose-500/15 text-rose-300'}` }, `${pct(Math.max(0, r.score), r.max)}%`),
        h('div', { class: 'flex-1 min-w-0' },
          h('div', { class: 'font-bold truncate' }, a.title),
          h('div', { class: 'text-xs muted' }, `${new Date(a.submittedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${r.score}/${r.max} · ${r.correct}✓ ${r.wrong}✗ ${r.skipped}–`)),
        icon('right', 'w-4 h-4 text-slate-500'));
    })));
  }

  // --- all DPPs
  const others = index.filter(d => d.id !== today.id).slice(0, 8);
  if (others.length) {
    view.append(h('div', { class: 'section-title' }, 'Previous DPPs'));
    view.append(h('div', { class: 'space-y-2' }, others.map(d => dppRow(d))));
    view.append(h('a', { href: '#/vault', class: 'btn btn-ghost w-full mt-3' }, icon('archive', 'w-4 h-4'), 'Open the Chapter Vault'));
  }
}

export function dppRow(d) {
  const done = store.attemptsFor(d.id);
  const best = done.reduce((b, a) => (!b || a.result.score > b.result.score ? a : b), null);
  return h('a', { href: `#/dpp/${d.id}`, class: 'card px-4 py-3 flex items-center gap-3 fade-up' },
    h('div', { class: 'flex-1 min-w-0' },
      h('div', { class: 'flex items-center gap-1.5 mb-1 flex-wrap' }, d.subjects.map(subjChip), h('span', { class: 'text-[0.7rem] muted ml-1' }, niceDate(d.date))),
      h('div', { class: 'font-bold truncate' }, d.title),
      h('div', { class: 'text-xs muted truncate' }, `${d.questionCount} Qs · ${d.durationMinutes} min · ${d.topic}`)),
    best ? h('span', { class: 'chip bg-emerald-500/15 text-emerald-300' }, icon('check', 'w-3 h-3'), `${best.result.score}/${best.result.max}`)
      : h('span', { class: 'chip bg-white/5 text-slate-300' }, 'New'));
}
