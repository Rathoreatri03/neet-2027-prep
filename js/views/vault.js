import { h, icon, emptyState, pct, shuffle, tabs, toggle, openOverlay, toast, subjChip, stagger, dropdown, localDate } from '../ui.js';
import * as store from '../store.js';
import { getAllQuestions, getIndex, getSyllabus } from '../api.js';
import { practiceDuration } from './prestart.js';
import { downloadPdf, buildSyllabusSheet } from '../pdf.js';

const COLOR = { Physics: 'var(--phy)', Chemistry: 'var(--chem)', Biology: 'var(--bio)' };
let subject = 'Physics';
let showExtra = true;

function seenMap() {
  const seen = new Map();
  for (const a of store.get().attempts) a.questions.forEach((q, i) => {
    const s = seen.get(q.uid) || { n: 0, correct: 0 };
    s.n++; if (a.answers[i] === q.correctIndex) s.correct++;
    seen.set(q.uid, s);
  });
  return seen;
}

function startPractice(qs, title, topic, subjectLabel) {
  const seen = seenMap();
  const pool = [...shuffle(qs.filter(q => !seen.has(q.uid))), ...shuffle(qs.filter(q => seen.has(q.uid)))];
  store.setPending({ kind: 'custom', title, topic, subjectLabel, questions: pool, durationMinutes: practiceDuration(pool.length) });
  location.hash = '#/practice';
}

async function downloadSyllabus(syl, subjects, btn) {
  btn.disabled = true;
  try {
    const chapters = subjects.flatMap(s => syl.subjects[s].filter(c => showExtra || c.status !== 'extra').map(c => ({ subject: s, chapter: c.name, topics: c.topics, extraTopics: showExtra ? c.extraTopics : [], ncert: c.ncert, extra: c.status === 'extra' })));
    await downloadPdf(buildSyllabusSheet({ title: subjects.length > 1 ? 'NEET 2027 · Complete Syllabus' : `NEET 2027 · ${subjects[0]} Syllabus`, subtitle: 'Official NMC NEET-UG list + NCERT topics', chapters, note: syl.source }), `neet-syllabus-${subjects.length > 1 ? 'all' : subjects[0].toLowerCase()}.pdf`);
    toast('Syllabus downloaded', 'ok');
  } catch (e) { toast(e.message, 'bad'); } finally { btn.disabled = false; }
}

function whatsNew(syl) {
  const n = syl.neet2027 || {};
  openOverlay({
    kind: 'sheet',
    content: h('div', null,
      h('div', { class: 'text-4xl mb-2' }, '🗞️'),
      h('h2', { class: 'text-xl font-extrabold pr-10' }, 'NEET 2027: what we know'),
      h('p', { class: 'text-sm mt-2 leading-relaxed' }, n.summary || 'No official NEET 2027 syllabus notice yet.'),
      h('p', { class: 'text-xs muted mt-3' }, `Checked ${n.checkedAt || ''}. Official 2027 change: ${n.officialChange ? 'YES' : 'not announced yet'}.`),
      h('div', { class: 'mt-4 space-y-2' }, (n.claims || []).map((c, i) => h('div', { class: 'card px-3 py-2.5 fade-up', style: { '--i': i } },
        h('div', { class: 'text-xs font-bold text-brand-300' }, `${c.source}${c.date ? ` · ${c.date}` : ''}`),
        h('div', { class: 'text-sm mt-0.5' }, c.claim)))),
      h('p', { class: 'text-xs muted mt-4' }, syl.source)),
  });
}

function practiceBuilder(all) {
  const F = { subject: 'All', chapter: '', diff: 'All', count: 10 };
  const box = h('div');
  const ov = openOverlay({ kind: 'sheet', content: h('div', null, h('h2', { class: 'text-xl font-extrabold mb-1 pr-10' }, '🎯 Custom practice'), h('p', { class: 'text-sm muted mb-4' }, 'Pick what to revise. New questions come first.'), box) });
  const render = () => {
    const usable = all.filter(q => !store.isQuestionOos(q));
    const chapters = [...new Set(usable.filter(q => F.subject === 'All' || q.subject === F.subject).map(q => q.chapter))].sort();
    if (F.chapter && !chapters.includes(F.chapter)) F.chapter = '';
    const qs = usable.filter(q => (F.subject === 'All' || q.subject === F.subject) && (!F.chapter || q.chapter === F.chapter) && (F.diff === 'All' || q.difficulty === F.diff));
    const n = F.count ? Math.min(F.count, qs.length) : qs.length;
    box.replaceChildren(
      tabs(['All', 'Physics', 'Chemistry', 'Biology'].map(x => ({ id: x, label: x })), F.subject, v => { F.subject = v; render(); }),
      h('div', { class: 'mt-3' }, dropdown({ value: F.chapter || '', label: 'Chapter', title: 'Choose a chapter', search: true, placeholder: 'Search chapters…', onChange: v => { F.chapter = v; render(); },
        options: [{ value: '', label: `All chapters (${chapters.length})` }, ...chapters.map(c => ({ value: c, label: c }))] })),
      h('div', { class: 'mt-3' }, tabs(['All', 'Easy', 'Medium', 'Hard'].map(x => ({ id: x, label: x })), F.diff, v => { F.diff = v; render(); })),
      h('div', { class: 'mt-3' }, tabs([5, 10, 20, 0].map(x => ({ id: x, label: x ? `${x} Qs` : 'All' })), F.count, v => { F.count = v; render(); })),
      h('button', { class: 'btn btn-primary w-full mt-5', disabled: !qs.length, onclick: () => {
        ov.close();
        startPractice(qs.slice(0, n || qs.length), `Revision · ${F.chapter || F.subject}`, [F.subject, F.chapter, F.diff !== 'All' ? F.diff : ''].filter(Boolean).join(' › '), F.subject === 'All' ? 'Mixed' : F.subject);
      } }, icon('play', 'w-4 h-4'), qs.length ? `Start ${n} questions` : 'No questions match yet'));
  };
  render();
}

export default async function vault(view) {
  const [syl, all] = await Promise.all([getSyllabus(), getAllQuestions()]);
  const seen = seenMap();

  view.append(h('div', { class: 'flex flex-wrap items-end justify-between gap-3 mb-4 fade-up' },
    h('div', null,
      h('h1', { class: 'text-2xl lg:text-3xl font-extrabold tracking-tight' }, 'Chapter Vault'),
      h('p', { class: 'muted text-sm' }, 'The full NEET syllabus, chapter by chapter. ', h('b', { class: 'text-brand-300' }, 'NCERT-based.'))),
    h('div', { class: 'flex gap-2' },
      h('button', { class: 'btn btn-ghost py-2 text-sm', onclick: () => whatsNew(syl) }, '🗞️ NEET 2027'),
      h('button', { class: 'btn btn-primary py-2 text-sm', onclick: () => practiceBuilder(all) }, icon('play', 'w-4 h-4'), 'Custom practice'))));

  const body = h('div');
  view.append(body);
  const render = () => {
    const chapters = syl.subjects[subject].map((c, idx) => ({ ...c, idx })).filter(c => showExtra || c.status !== 'extra');
    const core = syl.subjects[subject].filter(c => c.status !== 'extra' && !store.isOos(subject, c.name));
    const practised = core.filter(c => all.some(q => q.subject === subject && q.chapter === c.name && seen.has(q.uid))).length;
    const dlSub = h('button', { class: 'btn btn-ghost py-2 text-sm' }, icon('download', 'w-4 h-4'), `${subject} PDF`);
    dlSub.addEventListener('click', () => downloadSyllabus(syl, [subject], dlSub));
    const dlAll = h('button', { class: 'btn btn-ghost py-2 text-sm' }, icon('download', 'w-4 h-4'), 'Full syllabus PDF');
    dlAll.addEventListener('click', () => downloadSyllabus(syl, ['Physics', 'Chemistry', 'Biology'], dlAll));

    body.replaceChildren(
      h('div', { class: 'grid gap-4 items-start lg:grid-cols-[18rem_minmax(0,1fr)]' },
        h('aside', { class: 'space-y-3 lg:sticky lg:top-8 min-w-0' },
          tabs(['Physics', 'Chemistry', 'Biology'].map(x => ({ id: x, label: x })), subject, v => { subject = v; render(); }),
          h('div', { class: 'card card-pad fade-up' },
            h('div', { class: 'flex items-baseline justify-between gap-2 mb-2' }, h('span', { class: 'font-extrabold', style: { color: COLOR[subject] } }, subject), h('span', { class: 'text-xs font-bold muted text-right' }, `${practised}/${core.length} practised`)),
            h('div', { class: 'bar' }, h('i', { style: { width: `${pct(practised, core.length)}%`, background: COLOR[subject] } })),
            h('div', { class: 'grid grid-cols-3 gap-2 mt-4 text-center' },
              [['Chapters', core.length], ['Topics', core.reduce((n, c) => n + c.topics.length, 0)], ['Questions', all.filter(q => q.subject === subject).length]].map(([k, v]) =>
                h('div', { class: 'rounded-2xl py-2 px-1 min-w-0', style: { background: 'rgb(var(--line) / .05)' } }, h('div', { class: 'font-extrabold text-lg leading-tight' }, String(v)), h('div', { class: 'text-[0.66rem] muted font-bold truncate' }, k)))),
            h('label', { class: 'flex items-center justify-between gap-3 mt-4 text-sm font-semibold' }, h('span', { class: 'min-w-0' }, 'Show extra chapters', h('span', { class: 'block text-xs muted font-normal' }, 'NCERT chapters outside the official NMC list')), toggle(showExtra, v => { showExtra = v; render(); }, 'Show extra')),
            h('div', { class: 'grid grid-cols-2 gap-2 mt-4' }, dlSub, dlAll)),
          h('details', { class: 'card px-4 py-3 text-xs' }, h('summary', { class: 'cursor-pointer font-bold muted' }, 'ℹ️ Where this syllabus comes from'),
            h('p', { class: 'muted leading-relaxed mt-2', style: { overflowWrap: 'anywhere' } }, syl.source))),
        h('div', { class: 'space-y-2 min-w-0' }, stagger(chapters.map((c, i) => {
          const qs = all.filter(q => q.subject === subject && q.chapter === c.name);
          const done = qs.filter(q => seen.has(q.uid)).length;
          const oos = store.isOos(subject, c.name);
          return h('a', { href: `#/vault/${subject}/${c.idx}`, class: `card px-4 py-3 flex items-center gap-3 tap fade-up ${oos ? 'opacity-50' : ''}` },
            h('div', { class: 'w-10 h-10 flex-none rounded-2xl grid place-items-center font-extrabold text-sm', style: { background: 'rgb(var(--line) / .06)', color: COLOR[subject] } }, String(i + 1)),
            h('div', { class: 'flex-1 min-w-0' },
              h('div', { class: 'font-bold leading-snug' }, c.name),
              h('div', { class: 'flex items-center gap-1.5 flex-wrap mt-1' },
                h('span', { class: 'chip chip-soft' }, `Class ${c.class}`),
                h('span', { class: 'text-xs muted' }, `${c.topics.length} topics`),
                c.status === 'extra' ? h('span', { class: 'chip bg-amber-500/15 text-amber-300' }, 'Extra') : null,
                oos ? h('span', { class: 'chip bg-rose-500/15 text-rose-300' }, 'Out of syllabus') : (() => { const n = c.topics.filter(t => store.isTopicOos(subject, c.name, t)).length; return n ? h('span', { class: 'chip bg-rose-500/10 text-rose-300' }, `${n} topic${n > 1 ? 's' : ''} out`) : null; })())),
            h('div', { class: 'text-right flex-none' },
              h('div', { class: `text-xs font-extrabold ${qs.length ? 'text-emerald-300' : 'muted'}` }, qs.length ? `${done}/${qs.length} Qs` : 'Qs soon'),
              icon('right', 'w-4 h-4 muted ml-auto mt-1')));
        })))));
  };
  render();
}

export async function chapterPage(view, subj, idxStr) {
  const [syl, all, index] = await Promise.all([getSyllabus(), getAllQuestions(), getIndex()]);
  const list = syl.subjects[subj];
  let idx = /^\d+$/.test(idxStr) ? Number(idxStr) : (list || []).findIndex(x => x.name === decodeURIComponent(idxStr));
  const c = list?.[idx];
  if (!c) { view.append(emptyState('book', 'Chapter not found', '', h('a', { href: '#/vault', class: 'btn btn-ghost' }, 'Back'))); return; }
  const num = list.slice(0, idx + 1).filter(x => showExtra || x.status !== 'extra').length;
  const qs = all.filter(q => q.subject === subj && q.chapter === c.name);
  const seen = seenMap();
  const papers = [...index.dpps, ...index.exams].filter(p => (p.chapters || []).includes(c.name));

  view.append(h('a', { href: '#/vault', class: 'inline-flex items-center gap-1 text-sm font-bold muted mb-3' }, icon('left', 'w-4 h-4'), 'Syllabus'));
  const oosSwitch = toggle(store.isOos(subj, c.name), v => { store.setOos(subj, c.name, v); drawTopics(); toast(v ? 'Marked out of syllabus: excluded from practice and coverage' : 'Back in your syllabus', 'ok'); }, 'Out of syllabus');
  const dl = h('button', { class: 'btn btn-ghost py-2.5 text-sm' }, icon('download', 'w-4 h-4'), 'Chapter PDF');
  dl.addEventListener('click', async () => {
    dl.disabled = true;
    try { await downloadPdf(buildSyllabusSheet({ title: `${c.name} · Syllabus`, subtitle: subj, chapters: [{ subject: subj, chapter: c.name, topics: c.topics, extraTopics: c.extraTopics, ncert: c.ncert, extra: c.status === 'extra' }] }), `${c.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.pdf`); }
    catch (e) { toast(e.message, 'bad'); } finally { dl.disabled = false; }
  });

  view.append(h('div', { class: 'hero p-5 lg:p-7 mb-4 fade-up' },
    h('div', { class: 'flex gap-1.5 flex-wrap mb-2' }, subjChip(subj), h('span', { class: 'chip bg-white/15 text-white' }, `Class ${c.class}`), h('span', { class: 'chip bg-white/15 text-white' }, 'NCERT-based'), c.status === 'extra' ? h('span', { class: 'chip bg-amber-400/30 text-white' }, 'Extra chapter') : null),
    h('h1', { class: 'text-2xl lg:text-3xl font-extrabold leading-tight' }, `${num}. ${c.name}`),
    h('p', { class: 'text-white/80 text-sm mt-2' }, (c.ncert || []).join(' · ')),
    c.note ? h('p', { class: 'text-white/80 text-xs mt-2' }, `ℹ️ ${c.note}`) : null,
    h('div', { class: 'grid grid-cols-3 gap-2 mt-4' },
      [['Topics', c.topics.length], ['Questions', qs.length], ['Practised', qs.filter(q => seen.has(q.uid)).length]].map(([k, v]) =>
        h('div', { class: 'hero-stat' }, h('div', { class: 'text-lg font-extrabold' }, String(v)), h('div', { class: 'text-[0.62rem] uppercase tracking-wider text-white/75 font-bold' }, k))))));

  const left = h('div', { class: 'lg:col-span-2 space-y-4' });
  const right = h('div', { class: 'space-y-3' });
  view.append(h('div', { class: 'grid lg:grid-cols-3 gap-4 items-start' }, left, right));

  const today = localDate();
  const topicList = h('ol', { class: 'space-y-1.5' });
  const drawTopics = () => topicList.replaceChildren(...c.topics.map((t, j) => {
    const done = store.studiedOnDay(today, subj, c.name, t), ever = store.studiedEver(subj, c.name, t);
    const out = store.isTopicOos(subj, c.name, t), chOut = store.isOos(subj, c.name);
    return h('li', { class: `flex gap-2 items-center p-2 rounded-xl ${out ? 'opacity-60' : ''}`, style: { background: 'rgb(var(--line) / .03)' } },
      h('span', { class: 'text-xs font-extrabold tabular text-brand-300 w-10 flex-none' }, `${num}.${j + 1}`),
      h('span', { class: `text-sm leading-relaxed flex-1 min-w-0 break-words ${out ? 'line-through' : ''}` }, t, ever && !done ? h('span', { class: 'text-[0.66rem] text-emerald-400 font-bold ml-1.5 whitespace-nowrap' }, '✓ studied before') : null),
      h('button', { type: 'button', class: `topic-btn ${done ? 'on-ok' : ''}`, 'aria-pressed': String(done), 'aria-label': `${done ? 'Untick' : 'Tick'} ${t} as studied today`, onclick: () => { store.toggleStudy(today, { s: subj, c: c.name, t }); drawTopics(); toast(done ? 'Removed from today' : 'Ticked for today ✓', done ? '' : 'ok', 1600); } }, icon('check', 'w-4 h-4')),
      h('button', { type: 'button', class: `topic-btn ${out ? 'on-bad' : ''}`, disabled: chOut, title: chOut ? 'The whole chapter is out of syllabus' : '', 'aria-pressed': String(out), 'aria-label': `${t}: ${out ? 'back in syllabus' : 'out of syllabus'}`, onclick: () => { store.setTopicOos(subj, c.name, t, !out); drawTopics(); toast(!out ? '🚩 Topic out of syllabus: left out of practice' : 'Topic back in your syllabus', 'ok', 2000); } }, '🚩'));
  }));
  drawTopics();
  left.append(h('div', { class: 'card card-pad fade-up' },
    h('h3', { class: 'font-extrabold mb-3' }, '📚 Topics (index)'),
    h('p', { class: 'text-xs muted -mt-2 mb-3' }, 'Tap ✓ when you study a topic today (your mentor sees it). 🚩 marks just that topic out of syllabus.'),
    topicList,
    c.extraTopics?.length ? [h('h4', { class: 'font-extrabold text-sm mt-5 mb-2 text-amber-300' }, '➕ Extra topics (NCERT, outside the official list)'),
      h('ul', { class: 'space-y-1' }, c.extraTopics.map(t => h('li', { class: 'text-sm muted flex gap-2' }, h('span', null, '•'), t)))] : null));

  right.append(
    h('div', { class: 'card card-pad space-y-3 fade-up' },
      h('button', { class: 'btn btn-primary w-full', disabled: !qs.length, onclick: () => startPractice(qs, `Chapter · ${c.name}`, c.name, subj) }, icon('play', 'w-4 h-4'), qs.length ? `Practise ${qs.length} questions` : 'No questions yet'),
      dl,
      h('label', { class: 'flex items-center justify-between gap-3 text-sm font-semibold pt-2' }, h('span', null, 'Mark out of syllabus', h('span', { class: 'block text-xs muted font-normal' }, 'The whole chapter. For single topics use 🚩 next to each topic.')), oosSwitch)),
    papers.length ? h('div', { class: 'card card-pad fade-up' }, h('h3', { class: 'font-extrabold mb-2 text-sm' }, 'Appears in'),
      h('div', { class: 'space-y-1.5' }, papers.map(p => h('a', { href: `#/${p.kind === 'exam' ? 'exam' : 'dpp'}/${p.id}`, class: 'flex items-center gap-2 text-sm p-2 rounded-xl bg-white/5' }, p.kind === 'exam' ? '🏆' : '📝', h('span', { class: 'truncate flex-1' }, p.title), icon('right', 'w-4 h-4 muted'))))) : null);
}
