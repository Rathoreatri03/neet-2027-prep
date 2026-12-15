import { h, icon, emptyState, pct, shuffle, fill } from '../ui.js';
import * as store from '../store.js';
import { getAllQuestions, getIndex, getSyllabus } from '../api.js';
import { dppRow } from './home.js';
import { practiceDuration } from './prestart.js';

const SUBJECTS = ['All', 'Physics', 'Chemistry', 'Biology'];
const DIFFS = ['All', 'Easy', 'Medium', 'Hard'];
const COLOR = { Physics: '#38bdf8', Chemistry: '#fbbf24', Biology: '#34d399' };

// Filters persist for the browser session.
const F = JSON.parse(sessionStorage.getItem('neet27:vaultFilter') || 'null') || { subject: 'All', chapter: '', topic: '', diff: 'All', count: 10 };

export default async function vault(view) {
  view.append(h('div', { class: 'mb-4 fade-up' },
    h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Chapter Vault'),
    h('p', { class: 'muted text-sm' }, 'Every DPP, saved by chapter and topic, for last-minute revision.')));

  const [index, all, syllabus] = await Promise.all([getIndex(), getAllQuestions(), getSyllabus()]);
  if (!all.length) { view.append(emptyState('archive', 'Vault is empty', 'DPPs will collect here as they are published.')); return; }

  // attempted-question stats from history
  const seen = new Map(); // uid -> {n, correct}
  for (const a of store.get().attempts) a.questions.forEach((q, i) => {
    const s = seen.get(q.uid) || { n: 0, correct: 0 };
    s.n++; if (a.answers[i] === q.correctIndex) s.correct++;
    seen.set(q.uid, s);
  });

  const save = () => sessionStorage.setItem('neet27:vaultFilter', JSON.stringify(F));
  const filtersBox = h('div', { class: 'card card-pad mb-4 space-y-3 fade-up' });
  const results = h('div');
  view.append(filtersBox, results);

  function matches(q, ignore) {
    return (F.subject === 'All' || q.subject === F.subject)
      && (ignore === 'chapter' || !F.chapter || q.chapter === F.chapter)
      && (ignore === 'topic' || !F.topic || q.topic === F.topic)
      && (F.diff === 'All' || q.difficulty === F.diff);
  }

  function seg(options, value, onPick) {
    const el = h('div', { class: 'seg' }, options.map(o => h('button', { 'aria-pressed': String(o === value), onclick: () => onPick(o) }, o)));
    return el;
  }

  function render() {
    save();
    const chapters = [...new Set(all.filter(q => matches(q, 'chapter')).map(q => q.chapter))].sort();
    if (F.chapter && !chapters.includes(F.chapter)) F.chapter = '';
    const topics = [...new Set(all.filter(q => matches(q, 'topic')).map(q => q.topic))].sort();
    if (F.topic && !topics.includes(F.topic)) F.topic = '';

    const chapterSel = h('select', { class: 'input text-sm', 'aria-label': 'Chapter', onchange: e => { F.chapter = e.target.value; F.topic = ''; render(); } },
      h('option', { value: '' }, `All chapters (${chapters.length})`), chapters.map(c => h('option', { value: c, selected: c === F.chapter }, c)));
    const topicSel = h('select', { class: 'input text-sm', 'aria-label': 'Topic', onchange: e => { F.topic = e.target.value; render(); } },
      h('option', { value: '' }, `All topics (${topics.length})`), topics.map(t => h('option', { value: t, selected: t === F.topic }, t)));

    fill(filtersBox, 
      seg(SUBJECTS, F.subject, v => { F.subject = v; F.chapter = ''; F.topic = ''; render(); }),
      h('div', { class: 'grid grid-cols-1 sm:grid-cols-2 gap-2' }, chapterSel, topicSel),
      h('div', { class: 'flex items-center gap-2' }, h('span', { class: 'text-xs font-bold muted' }, 'Difficulty'), seg(DIFFS, F.diff, v => { F.diff = v; render(); })));

    const qs = all.filter(q => matches(q));
    const unattempted = qs.filter(q => !seen.has(q.uid)).length;
    const counts = [5, 10, 20, 30].filter(c => c < qs.length);
    if (!counts.includes(F.count) && F.count !== 0) F.count = counts.at(-1) || 0;

    const countSeg = qs.length > 5 ? h('div', { class: 'flex items-center gap-2 mt-3' }, h('span', { class: 'text-xs font-bold text-white/80' }, 'How many?'),
      h('div', { class: 'seg' }, [...counts, 0].map(c => h('button', { 'aria-pressed': String(F.count === c), onclick: () => { F.count = c; render(); } }, c === 0 ? `All ${qs.length}` : String(c))))) : null;

    const startBtn = h('button', { class: 'btn bg-white text-ink-900 w-full mt-3', disabled: !qs.length }, icon('play', 'w-4 h-4'), 'Practise this set');
    startBtn.addEventListener('click', () => {
      // unattempted first, then the rest, randomised
      const pool = [...shuffle(qs.filter(q => !seen.has(q.uid))), ...shuffle(qs.filter(q => seen.has(q.uid)))];
      const chosen = F.count ? pool.slice(0, F.count) : pool;
      const label = F.topic || F.chapter || (F.subject === 'All' ? 'All subjects' : F.subject);
      store.setPending({
        kind: 'custom', title: `Revision · ${label}`, topic: [F.subject !== 'All' ? F.subject : null, F.chapter, F.topic, F.diff !== 'All' ? F.diff : null].filter(Boolean).join(' › ') || 'Mixed revision',
        subjectLabel: F.subject === 'All' ? 'Mixed' : F.subject, questions: chosen, durationMinutes: practiceDuration(chosen.length),
      });
      location.hash = '#/practice';
    });

    const dpps = index.filter(d => qs.some(q => q.dppId === d.id));

    fill(results, 
      h('div', { class: 'hero p-4 mb-4 fade-up' },
        h('div', { class: 'flex items-end justify-between' },
          h('div', null, h('div', { class: 'text-3xl font-extrabold' }, String(qs.length)), h('div', { class: 'text-xs font-bold text-white/75' }, 'questions match')),
          h('div', { class: 'text-right text-xs font-bold text-white/80' }, `${unattempted} never attempted`, h('br'), `${qs.length - unattempted} practised`)),
        countSeg, startBtn),
      dpps.length ? h('div', { class: 'section-title' }, `DPPs in this filter (${dpps.length})`) : null,
      h('div', { class: 'space-y-2' }, dpps.map(dppRow)),
      coverage());
  }

  function coverage() {
    const subjects = F.subject === 'All' ? ['Physics', 'Chemistry', 'Biology'] : [F.subject];
    return h('div', null,
      h('div', { class: 'section-title' }, 'Syllabus coverage'),
      h('p', { class: 'text-xs muted -mt-1 mb-3' }, syllabus.source),
      subjects.map(sub => {
        const chapters = syllabus.subjects[sub];
        const rows = chapters.map(ch => {
          const qs = all.filter(q => q.subject === sub && q.chapter === ch.name);
          const done = qs.filter(q => seen.has(q.uid));
          const correct = done.reduce((n, q) => n + (seen.get(q.uid).correct > 0 ? 1 : 0), 0);
          return { ch, qs, done, correct };
        });
        const practised = rows.filter(r => r.done.length).length;
        const details = h('details', { class: 'card mb-2 overflow-hidden' },
          h('summary', { class: 'px-4 py-3 cursor-pointer list-none' },
            h('div', { class: 'flex items-center justify-between mb-2' },
              h('span', { class: 'font-extrabold', style: { color: COLOR[sub] } }, sub),
              h('span', { class: 'text-xs font-bold muted' }, `${practised}/${chapters.length} chapters practised ▾`)),
            h('div', { class: 'bar' }, h('i', { style: { width: `${pct(practised, chapters.length)}%`, background: COLOR[sub] } }))),
          h('div', { class: 'px-4 pb-3 divide-y divide-white/5' }, rows.map(r => h('button', {
            class: 'w-full flex items-center gap-2 py-2 text-left text-sm',
            onclick: () => { if (!r.qs.length) return; F.subject = sub; F.chapter = r.ch.name; F.topic = ''; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
          },
          h('span', { class: `w-2 h-2 rounded-full flex-none ${r.done.length ? 'bg-emerald-400' : r.qs.length ? 'bg-amber-400' : 'bg-white/15'}` }),
          h('span', { class: `flex-1 ${r.qs.length ? '' : 'text-slate-500'}` }, r.ch.name, h('span', { class: 'text-[0.65rem] muted ml-1' }, `· Class ${r.ch.class}`)),
          h('span', { class: 'text-xs muted tabular' }, r.qs.length ? `${r.done.length}/${r.qs.length}` : 'soon')))));
        return details;
      }));
  }

  render();
}
