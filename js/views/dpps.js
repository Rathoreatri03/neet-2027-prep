import { h, icon, emptyState, localDate, niceDate, stagger, calendar, pager, pageSlice, sideLayout, foldable, dropdown } from '../ui.js';
import * as store from '../store.js';
import { getIndex } from '../api.js';
import { dppCard } from './home.js';

let subj = 'All';
let show = 'all';
let day = null;       // null = all dates, else 'YYYY-MM-DD'
let query = '';
let sort = 'new';
let page = 0;
const PER = 9;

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
  if (day && !list.some(d => d.date === day)) day = null;

  const search = h('input', { class: 'input pl-10', type: 'search', placeholder: 'Search topic, chapter or title…', value: query, autocomplete: 'off' });
  search.addEventListener('input', () => { query = search.value; page = 0; renderList(); });
  const calBox = h('div'), filters = h('div', { class: 'space-y-2' }), listBox = h('div');
  const calLabel = h('span');
  const fold = foldable(calLabel, calBox, false);

  view.append(sideLayout(
    [h('div', { class: 'card px-3 py-3 space-y-3' }, h('div', { class: 'relative' }, h('span', { class: 'absolute left-3 top-1/2 -translate-y-1/2 muted' }, icon('filter', 'w-4 h-4')), search), filters), fold],
    listBox));

  function renderSide() {
    const marks = {}; list.forEach(d => { marks[d.date] = (marks[d.date] || 0) + 1; });
    calLabel.textContent = day ? `📅 ${dayLabel(day)} · tap to change` : '📅 Calendar: pick a day';
    calBox.replaceChildren(calendar({ marks, selected: day, title: 'DPPs', onPick: d => { day = d; page = 0; renderSide(); renderList(); } }));
    const seg = (opts, cur, set) => h('div', { class: 'seg' }, opts.map(([id, label]) => h('button', { 'aria-pressed': String(cur === id), onclick: () => { set(id); page = 0; renderSide(); renderList(); } }, label)));
    filters.replaceChildren(
      seg([['All', 'All'], ['Physics', 'Physics'], ['Chemistry', 'Chemistry'], ['Biology', 'Biology']], subj, v => { subj = v; }),
      seg([['all', 'Any status'], ['todo', 'Not done'], ['done', 'Done']], show, v => { show = v; }),
      h('div', { class: 'flex items-center gap-2 text-xs font-bold muted' }, 'Sort',
        h('div', { class: 'flex-1 min-w-0' }, dropdown({ value: sort, label: 'Sort', size: 'sm', className: 'w-full', options: [['new', 'Newest first'], ['old', 'Oldest first'], ['title', 'Title A–Z'], ['subject', 'Subject']].map(([value, label]) => ({ value, label })), onChange: v => { sort = v; page = 0; renderList(); } }))));
  }

  function renderList() {
    const done = new Set(store.get().attempts.map(a => a.dppId));
    const q = query.trim().toLowerCase();
    const items = list.filter(d =>
      (!day || d.date === day) &&
      (subj === 'All' || d.subjects.includes(subj)) &&
      (show === 'all' || (show === 'todo' ? !done.has(d.id) : done.has(d.id))) &&
      (!q || [d.title, d.topic, d.chapter, ...(d.chapters || []), ...(d.subjects || [])].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => sort === 'old' ? a.date.localeCompare(b.date) || a.title.localeCompare(b.title)
        : sort === 'title' ? a.title.localeCompare(b.title)
          : sort === 'subject' ? (a.subject || '').localeCompare(b.subject || '') || b.date.localeCompare(a.date)
            : b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
    if (!items.length) {
      listBox.replaceChildren(emptyState('check', 'Nothing here', q ? `No DPP matches “${query}”.` : show === 'todo' ? 'You have done every DPP in this filter. 🎉' : 'Try another date or filter.'));
      return;
    }
    const pages = Math.ceil(items.length / PER); page = Math.min(page, pages - 1);
    const slice = pageSlice(items, page, PER);
    const byDate = sort === 'new' || sort === 'old';
    const head = h('div', { class: 'flex items-center justify-between mb-2' },
      h('h2', { class: 'font-extrabold' }, day ? dayLabel(day) : 'All DPPs'),
      h('span', { class: 'text-xs muted' }, `${items.filter(d => done.has(d.id)).length}/${items.length} done`));
    let body;
    if (byDate) {
      const groups = new Map();
      for (const d of slice) { if (!groups.has(d.date)) groups.set(d.date, []); groups.get(d.date).push(d); }
      let i = 0;
      body = [...groups.entries()].map(([date, ds]) => h('section', { class: 'mb-4' },
        day ? null : h('div', { class: 'flex items-center gap-2 mb-2' }, h('h3', { class: 'font-bold text-sm' }, dayLabel(date)), date === localDate() ? null : h('span', { class: 'text-xs muted' }, new Date(date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long' }))),
        h('div', { class: 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' }, stagger(ds.map(d => dppCard(d, i++))))));
    } else body = [h('div', { class: 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' }, stagger(slice.map((d, i) => dppCard(d, i))))];
    listBox.replaceChildren(head, ...body, pager(items.length, page, PER, p => { page = p; renderList(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  }

  renderSide();
  renderList();
}
