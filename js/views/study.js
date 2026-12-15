// Student: "📖 Today's study" — tick the syllabus topics she studied today (or add her own), then send it to the mentor.
import { h, icon, toast, openOverlay, localDate, searchBox, pager, pageSlice } from '../ui.js';
import * as store from '../store.js';
import { getSyllabus } from '../api.js';

const SUBJECTS = ['Physics', 'Chemistry', 'Biology'];
const COLOR = { Physics: '#38bdf8', Chemistry: '#fbbf24', Biology: '#34d399' };
const clock = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Home card. onChange() is called after any change (to refresh the page). */
export function studyCard(date = localDate(), onChange = () => {}) {
  const box = h('div', { class: 'card card-pad fade-up study-card' });
  const draw = () => {
    const items = store.studyOn(date);
    const sent = store.get().study[date]?.sent;
    box.replaceChildren(
      h('div', { class: 'flex items-center justify-between gap-2 mb-1' },
        h('h3', { class: 'font-extrabold' }, "📖 Today's study"),
        items.length ? h('span', { class: 'chip chip-soft' }, `${items.length} topic${items.length > 1 ? 's' : ''}`) : null),
      h('p', { class: 'text-xs muted mb-3' }, 'Tick what you studied from the syllabus. Your mentor sees it and can make a DPP on it.'),
      items.length ? h('div', { class: 'space-y-1.5 mb-3' }, items.map(x => h('div', { class: 'flex items-center gap-2 rounded-xl px-3 py-2', style: { background: 'rgb(var(--line) / .05)' } },
        h('span', { class: 'w-2 h-2 rounded-full flex-none', style: { background: COLOR[x.s] || 'rgb(var(--mut))' } }),
        h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'text-sm font-semibold leading-snug break-words' }, x.t), h('div', { class: 'text-[0.68rem] muted break-words' }, [x.s, x.c !== x.t ? x.c : null, x.custom ? 'your own topic' : null].filter(Boolean).join(' · '))),
        h('button', { type: 'button', class: 'icon-btn w-8 h-8 flex-none', 'aria-label': `Remove ${x.t}`, onclick: () => { store.toggleStudy(date, x, false); draw(); onChange(); } }, icon('x', 'w-4 h-4'))))) : null,
      h('div', { class: 'grid grid-cols-2 gap-2' },
        h('button', { type: 'button', class: 'btn btn-ghost py-2 text-sm', onclick: () => openStudyPicker(date, () => { draw(); onChange(); }) }, '+ Add topic'),
        h('button', { type: 'button', class: 'btn btn-primary py-2 text-sm', disabled: !items.length, onclick: () => { store.submitStudy(date); toast('Sent to your mentor ✓', 'ok'); draw(); onChange(); } }, sent ? '✓ Send again' : '📨 Submit')),
      sent ? h('p', { class: 'text-[0.7rem] text-emerald-400 font-semibold mt-2 text-center' }, `✓ Sent to your mentor at ${clock(sent)}`) : null);
  };
  draw();
  return box;
}

/** Sheet: search the syllabus or browse chapters, tick topics; or add a custom topic. */
export async function openStudyPicker(date = localDate(), onDone = () => {}) {
  const syl = await getSyllabus();
  let subj = 'Physics', query = '', page = 0, open = null;
  const PER = 12;
  const body = h('div');
  const customSubj = { v: 'Physics' };
  const customIn = h('input', { class: 'input py-2 min-w-0 flex-1', placeholder: 'Your own topic, e.g. Wave optics revision', maxlength: 120 });
  const addCustom = () => {
    const t = customIn.value.trim(); if (!t) { toast('Write the topic first', 'bad'); return; }
    store.toggleStudy(date, { s: customSubj.v, c: 'Custom', t, custom: true }, true);
    customIn.value = ''; toast('Added ✓', 'ok'); draw(); onDone();
  };
  customIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });
  const tick = on => h('span', { class: `check flex-none ${on ? 'on' : ''}`, style: { width: '1.35rem', height: '1.35rem' } }, on ? icon('check', 'w-3.5 h-3.5') : null);
  const topicRow = (s, c, t) => {
    const on = store.studiedOnDay(date, s, c, t);
    const out = store.isTopicOos(s, c, t);
    return h('button', { type: 'button', class: 'w-full flex items-start gap-2.5 text-left rounded-lg px-2 py-2 tap', 'aria-pressed': String(on), onclick: () => { store.toggleStudy(date, { s, c, t }); draw(); onDone(); } },
      tick(on), h('span', { class: `text-sm leading-snug min-w-0 break-words ${out ? 'muted line-through' : ''}` }, t));
  };
  function draw() {
    const needle = query.trim().toLowerCase();
    let list;
    if (needle) {
      const hits = [];
      for (const s of SUBJECTS) for (const c of syl.subjects[s]) for (const t of [...c.topics, ...(c.extraTopics || [])]) if (`${t} ${c.name}`.toLowerCase().includes(needle)) hits.push({ s, c: c.name, t });
      page = Math.min(page, Math.max(0, Math.ceil(hits.length / PER) - 1));
      list = hits.length ? h('div', null, h('div', { class: 'space-y-0.5' }, pageSlice(hits, page, PER).map(x => h('div', null, topicRow(x.s, x.c, x.t), h('div', { class: 'text-[0.66rem] muted -mt-1 mb-1 pl-10' }, `${x.s} · ${x.c}`)))), pager(hits.length, page, PER, p => { page = p; draw(); }))
        : h('p', { class: 'text-sm muted text-center py-4' }, 'Not in the syllabus. Add it as your own topic below.');
    } else {
      list = h('div', null,
        h('div', { class: 'seg mb-2' }, SUBJECTS.map(s => h('button', { 'aria-pressed': String(s === subj), onclick: () => { subj = s; open = null; draw(); } }, s))),
        h('div', { class: 'space-y-1' }, syl.subjects[subj].filter(c => c.status !== 'extra').map(c => {
          const k = `${subj}::${c.name}`, isOpen = open === k;
          const n = store.studyOn(date).filter(x => x.s === subj && x.c === c.name).length;
          return h('div', { class: 'rounded-xl', style: { background: 'rgb(var(--line) / .04)' } },
            h('button', { type: 'button', class: 'w-full flex items-center gap-2 px-3 py-2.5 text-left', 'aria-expanded': String(isOpen), onclick: () => { open = isOpen ? null : k; draw(); } },
              h('span', { class: 'flex-1 min-w-0 font-bold text-sm' }, c.name), n ? h('span', { class: 'chip chip-soft flex-none' }, `${n} ✓`) : null, icon('chev', `w-4 h-4 muted flex-none ${isOpen ? 'rotate-180' : ''}`)),
            isOpen ? h('div', { class: 'px-1 pb-2' }, [...c.topics, ...(c.extraTopics || [])].map(t => topicRow(subj, c.name, t))) : null);
        })));
    }
    body.replaceChildren(
      h('div', { class: 'mb-3' }, searchBox('Search topics…', query, v => { query = v; page = 0; draw(); })),
      list,
      h('div', { class: 'mt-4 pt-3', style: { borderTop: '1px solid rgb(var(--line) / .08)' } },
        h('div', { class: 'text-xs font-bold muted mb-2' }, '➕ Not in the list? Add your own'),
        h('div', { class: 'seg seg-fill mb-2' }, SUBJECTS.map(s => h('button', { 'aria-pressed': String(customSubj.v === s), onclick: () => { customSubj.v = s; draw(); } }, s))),
        h('div', { class: 'flex gap-2' }, customIn, h('button', { type: 'button', class: 'btn btn-ghost py-2 flex-none', onclick: addCustom }, 'Add'))));
  }
  draw();
  const ov = openOverlay({ kind: 'sheet', content: h('div', null,
    h('h2', { class: 'text-xl font-extrabold pr-10' }, '📖 What did you study?'),
    h('p', { class: 'text-xs muted mb-3' }, 'Tap topics to tick them for today.'), body,
    h('button', { type: 'button', class: 'btn btn-primary w-full mt-4', onclick: () => ov.close() }, 'Done')) });
}
