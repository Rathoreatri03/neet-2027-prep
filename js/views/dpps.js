import { h, emptyState, tabs } from '../ui.js';
import * as store from '../store.js';
import { getIndex } from '../api.js';
import { dppCard } from './home.js';

let subj = 'All';
let show = 'all';

export default async function dpps(view) {
  const { dpps: list } = await getIndex();
  view.append(h('div', { class: 'mb-4 fade-up' },
    h('h1', { class: 'text-2xl lg:text-3xl font-extrabold tracking-tight' }, 'Daily Practice (DPP)'),
    h('p', { class: 'muted text-sm' }, 'Short timed sheets, one a day. Practise, check, improve.')));
  if (!list.length) { view.append(emptyState('zap', 'No DPPs yet', 'Your mentor will publish them here.')); return; }

  const body = h('div');
  view.append(body);
  const render = () => {
    const done = new Set(store.get().attempts.map(a => a.dppId));
    const items = list.filter(d => (subj === 'All' || d.subjects.includes(subj)) && (show === 'all' || (show === 'todo' ? !done.has(d.id) : done.has(d.id))));
    body.replaceChildren(
      h('div', { class: 'flex flex-col sm:flex-row gap-2 mb-4' },
        tabs(['All', 'Physics', 'Chemistry', 'Biology'].map(x => ({ id: x, label: x })), subj, v => { subj = v; render(); }),
        tabs([{ id: 'all', label: `All ${list.length}` }, { id: 'todo', label: 'Not done' }, { id: 'done', label: 'Done' }], show, v => { show = v; render(); })),
      items.length
        ? h('div', { class: 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' }, items.map((d, i) => dppCard(d, i)))
        : emptyState('check', 'Nothing here', show === 'todo' ? 'You have done every DPP in this filter. 🎉' : 'Try another filter.'));
  };
  render();
}
