import { h, icon, emptyState, localDate, niceDate, stagger } from '../ui.js';
import * as store from '../store.js';
import { getIndex } from '../api.js';
import { dppCard } from './home.js';

let subj = 'All';
let show = 'all';
let day = 'all';      // 'all' | 'YYYY-MM-DD'
let query = '';

function dayLabel(iso) {
  const today = localDate();
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (iso === today) return 'Today';
  if (iso === localDate(y)) return 'Yesterday';
  return niceDate(iso);
}

export default async function dpps(view) {
  const { dpps: list } = await getIndex();
  view.append(h('div', { class: 'mb-4 fade-up' },
    h('h1', { class: 'text-2xl lg:text-3xl font-extrabold tracking-tight' }, 'Daily Practice (DPP)'),
    h('p', { class: 'muted text-sm' }, 'Short timed sheets. Practise, check, improve.')));
  if (!list.length) { view.append(emptyState('zap', 'No DPPs yet', 'Your mentor will publish them here.')); return; }

  const dates = [...new Set(list.map(d => d.date))].sort().reverse();
  if (day !== 'all' && !dates.includes(day)) day = 'all';

  // ---- controls (built once so the search box keeps focus)
  const search = h('input', { class: 'input pl-10', type: 'search', placeholder: 'Search topic, chapter or title…', value: query, autocomplete: 'off' });
  search.addEventListener('input', () => { query = search.value; renderList(); });
  const datePick = h('input', { class: 'input py-2 basis-full sm:basis-auto sm:w-44 flex-none', type: 'date', value: day === 'all' ? '' : day, min: dates.at(-1), max: dates[0], 'aria-label': 'Pick a date' });
  datePick.addEventListener('change', () => { day = datePick.value || 'all'; renderChips(); renderList(); });

  const dateChips = h('div', { class: 'seg flex-1 min-w-0' });
  const filters = h('div', { class: 'flex flex-wrap gap-2' });
  const listBox = h('div');

  view.append(
    h('div', { class: 'card px-3 py-3 mb-4 space-y-3 fade-up' },
      h('div', { class: 'relative' }, h('span', { class: 'absolute left-3 top-1/2 -translate-y-1/2 muted' }, icon('filter', 'w-4 h-4')), search),
      h('div', { class: 'flex flex-wrap sm:flex-nowrap items-center gap-2' }, icon('calendar', 'w-4 h-4 muted flex-none'), dateChips, datePick),
      filters),
    listBox);

  function renderChips() {
    dateChips.replaceChildren(
      h('button', { 'aria-pressed': String(day === 'all'), onclick: () => { day = 'all'; datePick.value = ''; renderChips(); renderList(); } }, 'All dates'),
      ...dates.slice(0, 14).map(d => h('button', { 'aria-pressed': String(day === d), onclick: () => { day = d; datePick.value = d; renderChips(); renderList(); } },
        `${dayLabel(d)} · ${list.filter(x => x.date === d).length}`)));
    const seg = (opts, cur, set) => h('div', { class: 'seg' }, opts.map(([id, label]) => h('button', { 'aria-pressed': String(cur === id), onclick: () => { set(id); renderChips(); renderList(); } }, label)));
    filters.replaceChildren(
      seg([['All', 'All subjects'], ['Physics', 'Physics'], ['Chemistry', 'Chemistry'], ['Biology', 'Biology']], subj, v => { subj = v; }),
      seg([['all', 'Any status'], ['todo', 'Not done'], ['done', 'Done']], show, v => { show = v; }));
  }

  function renderList() {
    const done = new Set(store.get().attempts.map(a => a.dppId));
    const q = query.trim().toLowerCase();
    const items = list.filter(d =>
      (day === 'all' || d.date === day) &&
      (subj === 'All' || d.subjects.includes(subj)) &&
      (show === 'all' || (show === 'todo' ? !done.has(d.id) : done.has(d.id))) &&
      (!q || [d.title, d.topic, d.chapter, ...(d.chapters || []), ...(d.subjects || [])].join(' ').toLowerCase().includes(q)));
    if (!items.length) {
      listBox.replaceChildren(emptyState('check', 'Nothing here', q ? `No DPP matches “${query}”.` : show === 'todo' ? 'You have done every DPP in this filter. 🎉' : 'Try another date or filter.'));
      return;
    }
    const groups = new Map();
    for (const d of items) { if (!groups.has(d.date)) groups.set(d.date, []); groups.get(d.date).push(d); }
    let i = 0;
    listBox.replaceChildren(...[...groups.entries()].map(([date, ds]) => h('section', { class: 'mb-5' },
      h('div', { class: 'flex items-center gap-2 mb-2' }, h('h2', { class: 'font-extrabold' }, dayLabel(date)), date === localDate() ? null : h('span', { class: 'text-xs muted' }, new Date(date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long' })),
        h('span', { class: 'text-xs muted ml-auto' }, `${ds.filter(d => done.has(d.id)).length}/${ds.length} done`)),
      h('div', { class: 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' }, stagger(ds.map(d => dppCard(d, i++)))))));
  }

  renderChips();
  renderList();
}
