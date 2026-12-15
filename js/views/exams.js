import { h, icon, emptyState, tabs, subjChip, openOverlay, niceDate, toast, stagger, calendar, pager, pageSlice, sideLayout, foldable, searchBox } from '../ui.js';
import * as store from '../store.js';
import { getIndex, isOpen, examWindow } from '../api.js';
import { getConfig } from '../config.js';
import { strictOf } from '../attention.js';
import { downloadPdf, buildSyllabusSheet } from '../pdf.js';

let tab = 'open';
let day = null, subj = 'All', page = 0, query = '';
const PER = 6;

function countdown(ms) {
  const d = Math.floor(ms / 86400000), hr = Math.floor((ms % 86400000) / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return d > 0 ? `${d}d ${hr}h` : hr > 0 ? `${hr}h ${m}m` : `${m}m`;
}

export function showExamSyllabus(e) {
  const btn = h('button', { class: 'btn btn-primary w-full mt-5' }, icon('download', 'w-4 h-4'), 'Download syllabus PDF');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await downloadPdf(buildSyllabusSheet({ title: `${e.title} · Syllabus`, subtitle: `${niceDate(e.date)} · ${e.questionCount} questions · ${e.durationMinutes} min`, chapters: e.syllabus }), `${e.id}-syllabus.pdf`);
      toast('Syllabus downloaded', 'ok');
    } catch (err) { toast(err.message, 'bad'); } finally { btn.disabled = false; }
  });
  openOverlay({
    kind: 'sheet',
    content: h('div', null,
      h('div', { class: 'pr-10' }, h('span', { class: 'chip bg-amber-500/15 text-amber-300 mb-2' }, '📋 Exam syllabus'), h('h2', { class: 'text-xl font-extrabold' }, e.title),
        h('p', { class: 'text-sm muted mt-1' }, `${niceDate(e.date)} · ${e.questionCount} Qs · ${e.durationMinutes} min · +4/−1`)),
      e.instructions ? h('p', { class: 'text-sm mt-3 p-3 rounded-2xl bg-white/5' }, e.instructions) : null,
      h('div', { class: 'mt-4 space-y-3' }, (e.syllabus || []).map((c, i) => h('div', { class: 'card card-pad fade-up', style: { '--i': i } },
        h('div', { class: 'flex items-center gap-2 mb-2' }, subjChip(c.subject), h('span', { class: 'font-extrabold text-sm' }, c.chapter)),
        h('ul', { class: 'text-sm space-y-1' }, (c.topics || []).map(t => h('li', { class: 'flex gap-2' }, h('span', { class: 'text-brand-300' }, '•'), t)))))),
      btn),
  });
}

const hhmm = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function examCard(e, i) {
  const open = isOpen(e);
  const win = examWindow(e);
  const live = win.phase === 'live', practice = open && win.phase === 'practice';
  const strict = strictOf(e.id, getConfig());
  const tries = store.attemptsFor(e.id);
  const best = tries.reduce((b, a) => (!b || a.result.score > b.result.score ? a : b), null);
  const ms = Date.parse(e.availableFrom) - Date.now();
  const sylBtn = h('button', { class: 'btn btn-ghost py-2 text-sm', onclick: ev => { ev.preventDefault(); showExamSyllabus(e); } }, icon('list', 'w-4 h-4'), 'Syllabus');
  return h('div', { class: 'card card-pad fade-up flex flex-col gap-3', style: { '--i': i, ...(live ? { borderColor: 'rgb(244 63 94 / .45)' } : open ? {} : { borderColor: 'rgb(245 158 11 / .35)' }) } },
    h('div', { class: 'flex items-center gap-1.5 flex-wrap' },
      live ? h('span', { class: 'chip bg-rose-500/15 text-rose-300 live-dot' }, `● Live · ends ${hhmm(win.ends)}`)
        : practice ? h('span', { class: 'chip bg-brand-500/15 text-brand-300' }, '🔁 Practice · exam closed')
          : open ? h('span', { class: 'chip bg-emerald-500/15 text-emerald-300' }, '● Open now') : h('span', { class: 'chip bg-amber-500/15 text-amber-300' }, `⏳ Opens in ${countdown(ms)}`),
      strict ? h('span', { class: 'chip bg-rose-500/10 text-rose-300', title: 'Strict focus rules' }, '🛡️ Focus rules') : null,
      e.subjects.map(subjChip)),
    h('div', null, h('div', { class: 'font-extrabold text-lg leading-snug' }, e.title), h('div', { class: 'text-xs muted mt-1' }, `${niceDate(e.date)} · ${e.questionCount} questions · ${e.durationMinutes} min · max ${e.questionCount * 4}`)),
    best ? h('div', { class: 'text-sm font-bold text-emerald-300' }, `✓ Best ${best.result.score}/${best.result.max} · ${best.result.accuracy}% accuracy${best.practice ? ' (practice)' : ''}`) : null,
    live ? h('div', { class: 'text-xs font-semibold text-rose-300' }, `⏱ Time-bound: start before ${hhmm(win.ends)}. The clock stops then even if you start late.`) : null,
    h('div', { class: 'flex gap-2 mt-auto' }, sylBtn,
      open ? h('a', { href: `#/exam/${e.id}`, class: 'btn btn-primary py-2 text-sm flex-1' }, icon('play', 'w-4 h-4'), practice ? (best ? 'Practise again' : 'Practice') : best ? 'Re-attempt' : 'Start exam')
        : h('span', { class: 'btn btn-ghost py-2 text-sm flex-1', 'aria-disabled': 'true' }, `🔒 ${new Date(e.availableFrom).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`)));
}

export default async function exams(view) {
  const { exams: list } = await getIndex();
  view.append(h('div', { class: 'mb-4 fade-up' },
    h('h1', { class: 'text-2xl lg:text-3xl font-extrabold tracking-tight' }, 'Exams'),
    h('p', { class: 'muted text-sm' }, 'Full mock tests in strict NEET conditions. Check the syllabus before each one.')));
  if (!list.length) { view.append(emptyState('trophy', 'No exams yet', 'Mock tests will appear here when your mentor schedules them.')); return; }

  const body = h('div'), calBox = h('div'), filt = h('div', { class: 'mt-2' });
  const find = searchBox('Search exams…', query, v => { query = v; page = 0; render(); });
  const calLabel = h('span');
  view.append(sideLayout([h('div', { class: 'card px-3 py-3' }, find, filt), foldable(calLabel, calBox, false)], body));
  {
    const doneIds = new Set(store.get().attempts.map(a => a.dppId));
    const hasOpen = list.some(e => isOpen(e) && !doneIds.has(e.id));
    if (tab === 'open' && !hasOpen) tab = list.some(e => !isOpen(e)) ? 'upcoming' : 'done';
  }
  const render = () => {
    const done = new Set(store.get().attempts.map(a => a.dppId));
    const needle = query.trim().toLowerCase();
    const match = e => (!needle || [e.title, e.topic, e.date, niceDate(e.date), ...(e.chapters || []), ...(e.subjects || [])].join(' ').toLowerCase().includes(needle)) && (!day || e.date === day || (e.availableFrom || '').slice(0, 10) === day) && (subj === 'All' || (e.subjects || []).includes(subj));
    const groups = {
      open: list.filter(e => isOpen(e) && !done.has(e.id) && match(e)).sort((a, b) => (examWindow(b).phase === 'live') - (examWindow(a).phase === 'live') || b.date.localeCompare(a.date)),
      upcoming: list.filter(e => !isOpen(e) && match(e)).sort((a, b) => Date.parse(a.availableFrom) - Date.parse(b.availableFrom)),
      done: list.filter(e => done.has(e.id) && match(e)).sort((a, b) => b.date.localeCompare(a.date)),
    };
    const marks = {}; list.forEach(e => { marks[e.date] = (marks[e.date] || 0) + 1; });
    calLabel.textContent = day ? `📅 ${niceDate(day)} · tap to change` : '📅 Calendar: pick a day';
    calBox.replaceChildren(calendar({ marks, selected: day, title: 'Exams', onPick: d => { day = d; page = 0; render(); } }));
    filt.replaceChildren(h('div', { class: 'seg' }, [['All', 'All'], ['Physics', 'Physics'], ['Chemistry', 'Chemistry'], ['Biology', 'Biology']].map(([v, l]) => h('button', { 'aria-pressed': String(subj === v), onclick: () => { subj = v; page = 0; render(); } }, l))));
    const items = groups[tab];
    page = Math.min(page, Math.max(0, Math.ceil(items.length / PER) - 1));
    body.replaceChildren(
      h('div', { class: 'mb-4 max-w-md' }, tabs([{ id: 'open', label: `Open (${groups.open.length})` }, { id: 'upcoming', label: `Upcoming (${groups.upcoming.length})` }, { id: 'done', label: `Done (${groups.done.length})` }], tab, v => { tab = v; page = 0; render(); })),
      items.length ? h('div', { class: 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' }, stagger(pageSlice(items, page, PER).map(examCard)))
        : emptyState(tab === 'done' ? 'trophy' : 'calendar', day || needle || subj !== 'All' ? 'Nothing for this filter' : tab === 'open' ? 'No open exams' : tab === 'upcoming' ? 'Nothing scheduled' : 'No exams taken yet',
          day || needle || subj !== 'All' ? 'Try another search, date or subject.' : tab === 'open' ? 'Check the Upcoming tab and prepare its syllabus.' : tab === 'upcoming' ? 'Your mentor will schedule the next one soon.' : 'Finished exams appear here with your best score.'),
      pager(items.length, page, PER, p => { page = p; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  };
  render();
}
