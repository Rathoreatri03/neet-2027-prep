// Admin → Papers: every DPP and exam in one place. Who sees it, hide/show, edit details, add to a day, preview, delete.
import { h, icon, rich, toast, emptyState, localDate, niceDate, openOverlay, confirmDialog, subjChip, calendar, pager, pageSlice, sideLayout, foldable, dropdown, searchBox } from '../ui.js';
import { getIndex, getPaper, clearDataCache } from '../api.js';
import { canSee, students } from '../config.js';
import { ghToken, getFile, putFile, deleteFile } from '../github.js';
import { validatePaper } from '../validate.js';
import { getDraft, changed, saveBar } from './admin-draft.js';
import { tokenNotice } from './admin.js';
import { syncIndex } from './publish.js';
import { UPLOAD_DRAFT } from './create.js';
import { toggle } from '../ui.js';
import { strictRule, describeStrict, STRICT_DEFAULT, SPEEDS, PENALTIES, GRACES } from '../attention.js';

const removed = new Set();          // deleted this session (the index rebuilds a minute later)
const sel = new Set();              // papers ticked in the list for "Give to…"
let q = '', kindF = 'all', visF = 'all', subjF = 'All', dayF = null, sortF = 'new', page = 0;
const PER = 10;

const nickOf = u => u.nickname || u.name.replace(/^Dr\.?\s*/i, '').split(' ')[0];

/** "All students" / "Radha only" / "Radha, Tester" / "Hidden" */
export function whoSees(id, draft) {
  const p = draft.papers?.[id] || {};
  if (p.hidden) return { label: '🙈 Hidden from everyone', cls: 'text-slate-400', n: 0 };
  const st = students(draft);
  const yes = st.filter(u => canSee(id, u.id, draft));
  if (!yes.length) return { label: '🚫 No one assigned', cls: 'text-rose-400', n: 0 };
  if (yes.length === st.length) return { label: `👥 All students (${yes.length})`, cls: 'text-emerald-400', n: yes.length };
  return { label: `👤 ${yes.map(nickOf).join(', ')}${yes.length === 1 ? ' only' : ''}`, cls: 'text-brand-300', n: yes.length };
}

// ---------- who gets a paper (config.papers[id].only), shared with Controls → Students → Papers ----------
// Rule: a paper with no `only` list follows each student's "gets all papers" switch (users[].allPapers).
// Anything ticked by hand is stored as an explicit list, so flipping one student's switch, or ticking
// one student, never changes what anyone else gets. The list is dropped only when it means the same
// thing as no list: every student, and every student gets all papers.

/** Students (ids) who get the paper, ignoring "hidden" (so un-hiding restores the same people). */
export function viewersOf(draft, id) {
  const only = draft.papers?.[id]?.only;
  return students(draft).filter(u => (Array.isArray(only) ? only.includes(u.id) : u.allPapers !== false)).map(u => u.id);
}
function writeOnly(draft, id, uids, unhide) {
  const st = students(draft), ids = new Set(uids);
  const p = { ...(draft.papers?.[id] || {}) };
  if (unhide) delete p.hidden;
  if (st.length && st.every(u => ids.has(u.id) && u.allPapers !== false)) delete p.only;
  else p.only = st.filter(u => ids.has(u.id)).map(u => u.id);
  draft.papers ||= {};
  if (Object.keys(p).length) draft.papers[id] = p; else delete draft.papers[id];
  if (!Object.keys(draft.papers).length) delete draft.papers;
}
/** Tick exactly who gets a paper (and show it if it was hidden). */
export function setAccess(draft, id, uids) { writeOnly(draft, id, uids, true); }
/** Give one paper to one student, or take it away; nobody else changes. */
export function givePaper(draft, id, uid, on) {
  const v = new Set(viewersOf(draft, id));
  if (on) v.add(uid); else v.delete(uid);
  writeOnly(draft, id, v, false);
}
/**
 * One student's "gets all papers" switch. Papers that exist keep exactly the same people
 * (they are pinned to today's list first), unless giveExisting: then the student also gets every existing paper.
 */
export function setAutoPapers(draft, uid, on, paperIds, giveExisting = false) {
  const u = (draft.users || []).find(x => x.id === uid);
  if (!u) return;
  const before = new Map(paperIds.map(id => [id, viewersOf(draft, id)]));
  if (on) delete u.allPapers; else u.allPapers = false;
  for (const id of paperIds) {
    const want = new Set(before.get(id));
    if (on && giveExisting) want.add(uid);
    const now = viewersOf(draft, id);
    const same = now.length === want.size && now.every(x => want.has(x));
    if (!same || Array.isArray(draft.papers?.[id]?.only)) writeOnly(draft, id, want, false);
  }
}
/** A new student who gets all papers: also give them every paper that all the other "gets all papers" students have. */
export function enrollNew(draft, uid) {
  const auto = students(draft).filter(u => u.id !== uid && u.allPapers !== false);
  if (!auto.length) return;
  for (const [id, p] of Object.entries(draft.papers || {})) {
    if (Array.isArray(p.only) && !p.only.includes(uid) && auto.every(u => p.only.includes(u.id))) givePaper(draft, id, uid, true);
  }
}
function setHidden(draft, id, on) {
  draft.papers ||= {};
  const p = (draft.papers[id] ||= {});
  if (on) p.hidden = true; else delete p.hidden;
  if (!Object.keys(p).length) delete draft.papers[id];
  if (!Object.keys(draft.papers).length) delete draft.papers;
}

const tickBox = on => h('span', { class: `check flex-none ${on === true ? 'on' : ''}` }, on === true ? icon('check', 'w-4 h-4') : on === 'some' ? '–' : null);
const studentSub = u => `ID ${u.id}${u.nickname ? ` · “${u.nickname}”` : ''}${u.allPapers === false ? ' · only papers ticked for them' : ''}`;

/**
 * Who gets these papers? One paper: tick exactly who. Several: each student shows ✓ (has all), – (some) or ☐ (none);
 * tapping cycles, and a "–" left alone stays as it is on each paper.
 */
function accessSheet(draft, papers, onDone) {
  papers = [papers].flat();
  const st = students(draft);
  const has = new Map(st.map(u => [u.id, papers.filter(p => viewersOf(draft, p.id).includes(u.id)).length]));
  const start = new Map(st.map(u => [u.id, has.get(u.id) === papers.length ? true : has.get(u.id) ? 'some' : false]));
  const state = new Map(start);
  const hiddenN = papers.filter(p => draft.papers?.[p.id]?.hidden).length;
  const cycle = id => { const s = state.get(id); state.set(id, s === true ? false : s === false && start.get(id) === 'some' ? 'some' : !s || s === 'some' ? true : false); };
  const summary = h('p', { class: 'text-xs muted mt-3 mb-1' });
  const list = h('div', { class: 'space-y-1' });
  let query = '', page = 0;
  const PER = 8;
  const find = st.length > 1 ? h('div', { class: 'mb-2' }, searchBox('Search students…', '', v => { query = v; page = 0; draw(); })) : null;
  const draw = () => {
    const needle = query.trim().toLowerCase();
    const rows = st.filter(u => !needle || `${u.name} ${u.nickname || ''} ${u.id}`.toLowerCase().includes(needle));
    const on = st.filter(u => state.get(u.id) === true).length, some = st.filter(u => state.get(u.id) === 'some').length;
    const allOn = st.length > 0 && on === st.length;
    summary.textContent = !st.length ? 'No students yet. Add one in Controls → Students.' : allOn ? `All ${st.length} students get ${papers.length > 1 ? 'these papers' : 'it'}.` : on || some ? `${on} of ${st.length} student${st.length > 1 ? 's' : ''} ticked${some ? `, ${some} unchanged (–)` : ''}.` : 'Nobody ticked: no student will see it.';
    list.replaceChildren(
      st.length > 1 && !needle ? h('button', { class: 'acc-row acc-all tap', 'aria-pressed': String(allOn), onclick: () => { st.forEach(u => state.set(u.id, !allOn)); draw(); } },
        tickBox(allOn ? true : on || some ? 'some' : false),
        h('div', { class: 'min-w-0' }, h('div', { class: 'font-bold text-sm' }, 'All students'), h('div', { class: 'text-[0.7rem] muted' }, allOn ? 'Tap to untick everyone' : 'Tap to tick everyone'))) : null,
      ...pageSlice(rows, page, PER).map(u => h('button', { class: 'acc-row tap', 'aria-pressed': String(state.get(u.id) === true), onclick: () => { cycle(u.id); draw(); } },
        tickBox(state.get(u.id)),
        h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'font-semibold text-sm break-words' }, u.name), h('div', { class: 'text-[0.7rem] muted break-words' }, studentSub(u))),
        papers.length > 1 && start.get(u.id) === 'some' ? h('span', { class: 'chip chip-soft flex-none' }, `has ${has.get(u.id)}/${papers.length}`) : null)),
      rows.length || !st.length ? pager(rows.length, page, PER, n => { page = n; draw(); }) || '' : h('p', { class: 'text-sm muted py-3 text-center' }, 'No student matches.'));
  };
  draw();
  const title = papers.length > 1 ? `${papers.length} papers` : papers[0].title;
  const ov = openOverlay({ kind: 'sheet', content: h('div', null,
    h('h3', { class: 'text-lg font-extrabold pr-10' }, papers.length > 1 ? 'Who gets these papers?' : 'Who gets this paper?'),
    h('p', { class: 'text-sm muted mt-1 break-words' }, title),
    hiddenN ? h('p', { class: 'text-[0.72rem] text-amber-400 mt-1' }, `🙈 ${papers.length > 1 ? `${hiddenN} of them are` : 'It is'} hidden now. Done shows ${papers.length > 1 ? 'them' : 'it'} to the ticked students.`) : null,
    summary, find, list,
    h('p', { class: 'text-[0.7rem] muted mt-3' }, 'Same ticks as Controls → Students → Papers.'),
    h('div', { class: 'grid grid-cols-2 gap-2 mt-3' },
      h('button', { class: 'btn btn-ghost', onclick: () => ov.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        for (const p of papers) {
          const v = new Set(viewersOf(draft, p.id));
          for (const u of st) { const s = state.get(u.id); if (s === true) v.add(u.id); else if (s === false) v.delete(u.id); }
          setAccess(draft, p.id, v);
        }
        changed(); ov.close(); onDone(); toast(`${papers.length > 1 ? `${papers.length} papers updated` : 'Updated'}. Save & publish to apply.`, 'ok');
      } }, 'Done'))) });
}

async function editSheet(paper, kind, onDone) {
  if (!ghToken()) { toast('Add your GitHub token in Settings first.', 'bad', 4000); return; }
  const path = `data/${kind === 'exam' ? 'exams' : 'dpps'}/${paper.id}.json`;
  let doc;
  try { doc = JSON.parse(await getFile(path)); } catch (e) { toast(e.message, 'bad', 5000); return; }
  const field = (label, input) => h('div', null, h('label', { class: 'text-xs font-bold muted mt-3 mb-1 block' }, label), input);
  const title = h('input', { class: 'input py-2', value: doc.title || '' });
  const date = h('input', { class: 'input py-2', type: 'date', value: doc.date || '' });
  const mins = h('input', { class: 'input py-2', type: 'number', min: 1, max: 400, value: doc.durationMinutes || '' });
  const opens = kind === 'exam' ? h('input', { class: 'input py-2', type: 'datetime-local', value: (doc.availableFrom || '').slice(0, 16) }) : null;
  const instr = h('textarea', { class: 'input', rows: 3, style: { fontFamily: 'inherit', fontSize: '.9rem' } }, doc.instructions || '');
  const save = h('button', { class: 'btn btn-primary' }, 'Save to site');
  const ov = openOverlay({ kind: 'sheet', content: h('div', null,
    h('h3', { class: 'text-lg font-extrabold pr-10' }, 'Edit details'),
    h('p', { class: 'text-xs muted mt-1' }, `${paper.id} · ${doc.questions.length} questions. To change questions, use "Edit questions (JSON)".`),
    field('Title', title), h('div', { class: 'grid grid-cols-2 gap-2' }, field('Date', date), field('Minutes', mins)),
    opens ? field('Opens at (her local time)', opens) : null, field('Instructions (optional)', instr),
    h('div', { class: 'grid grid-cols-2 gap-2 mt-4' }, h('button', { class: 'btn btn-ghost', onclick: () => ov.close() }, 'Cancel'), save)) });
  save.addEventListener('click', async () => {
    doc.title = title.value.trim() || doc.title; doc.date = date.value || doc.date;
    const m = parseInt(mins.value, 10); if (m > 0) doc.durationMinutes = m; else delete doc.durationMinutes;
    if (opens && opens.value) doc.availableFrom = new Date(opens.value).toISOString().replace(/\.\d+Z$/, 'Z');
    if (instr.value.trim()) doc.instructions = instr.value.trim(); else delete doc.instructions;
    const v = validatePaper(doc);
    if (v.errors.length) { toast(v.errors[0], 'bad', 6000); return; }
    save.disabled = true; save.textContent = 'Saving…';
    try { await putFile(path, JSON.stringify(doc, null, 2) + '\n', `Edit ${paper.id} details`); await syncIndex([doc]); clearDataCache(); toast('Saved. Live for her now.', 'ok', 4000); ov.close(); onDone(); }
    catch (e) { toast(e.message, 'bad', 6000); save.disabled = false; save.textContent = 'Save to site'; }
  });
}

// ---------- out of syllabus, per question (config.papers[id].oos = [question ids]) ----------
function setOos(draft, id, ids) {
  draft.papers ||= {};
  const p = (draft.papers[id] ||= {});
  if (ids.length) p.oos = ids; else delete p.oos;
  if (!Object.keys(p).length) delete draft.papers[id];
  if (!Object.keys(draft.papers).length) delete draft.papers;
}

async function oosSheet(draft, paper, onDone) {
  let doc;
  try { doc = await getPaper(paper.kind, paper.id); } catch (e) { toast(e.message, 'bad', 5000); return; }
  const qs = doc.questions;
  const out = new Set((draft.papers?.[paper.id]?.oos || []).filter(id => qs.some(q => q.id === id)));
  // questions grouped by subject › chapter, so a whole chapter can be ticked at once
  const groups = [];
  qs.forEach((q, i) => {
    const name = `${q.subject} › ${q.chapter}`;
    let g = groups.find(x => x.name === name);
    if (!g) groups.push(g = { name, subject: q.subject, items: [] });
    g.items.push({ q, i });
  });
  const summary = h('div', { class: 'text-sm mt-1' });
  const list = h('div', { class: 'space-y-3 mt-3' });
  const tick = on => h('span', { class: `check flex-none ${on === true ? 'on' : ''}` }, on === true ? icon('check', 'w-4 h-4') : on === 'some' ? '–' : null);
  const flip = ids => { const all = ids.every(id => out.has(id)); ids.forEach(id => all ? out.delete(id) : out.add(id)); draw(); };
  function draw() {
    const left = qs.length - out.size;
    summary.replaceChildren(out.size
      ? h('span', null, h('b', { class: 'text-amber-300' }, `🚩 ${out.size} of ${qs.length} out of syllabus`), h('span', { class: 'muted' }, ` · marks out of ${left * 4} (${left} questions)`))
      : h('span', { class: 'muted' }, `All ${qs.length} questions count · marks out of ${qs.length * 4}`));
    list.replaceChildren(...groups.map(g => {
      const ids = g.items.map(x => x.q.id), n = ids.filter(id => out.has(id)).length;
      return h('div', { class: 'rounded-2xl overflow-hidden', style: { background: 'rgb(var(--line) / .04)' } },
        h('button', { class: 'w-full flex items-center gap-3 px-3 py-2.5 text-left tap', 'aria-label': `Whole chapter ${g.name}`, onclick: () => flip(ids) },
          tick(n === ids.length ? true : n ? 'some' : false),
          h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'font-bold text-sm truncate' }, g.name), h('div', { class: 'text-[0.7rem] muted' }, `${ids.length} question${ids.length > 1 ? 's' : ''}${n ? ` · ${n} out` : ''} · tap to tick the whole chapter`))),
        ...g.items.map(({ q, i }) => h('button', { class: 'w-full flex items-start gap-3 px-3 py-2 text-left tap', style: { borderTop: '1px solid rgb(var(--line) / .06)' }, 'aria-pressed': String(out.has(q.id)), 'aria-label': `Q${i + 1} out of syllabus`, onclick: () => flip([q.id]) },
          tick(out.has(q.id)),
          h('div', { class: 'min-w-0 flex-1' },
            h('div', { class: 'text-[0.7rem] font-bold muted' }, `Q${i + 1} · ${q.topic || ''}`),
            rich('div', `text-sm clamp-2 leading-snug ${out.has(q.id) ? 'line-through opacity-60' : ''}`, String(q.question || '').split('\n')[0]))))); 
    }));
  }
  draw();
  const ov = openOverlay({ kind: 'sheet', wide: true, content: h('div', null,
    h('h3', { class: 'text-lg font-extrabold pr-10' }, '🚩 Out of syllabus questions'),
    h('p', { class: 'text-xs muted mt-1' }, `${paper.title}. Ticked questions still show in the test, but count for no one, and marks are out of the rest. Tests already taken are re-marked too.`),
    summary,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-3' },
      h('button', { class: 'btn btn-ghost text-sm py-2', onclick: () => { qs.forEach(q => out.add(q.id)); draw(); } }, 'Whole paper'),
      h('button', { class: 'btn btn-ghost text-sm py-2', onclick: () => { out.clear(); draw(); } }, 'None (all count)')),
    list,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-4 sticky bottom-0 py-2', style: { background: 'rgb(var(--s2))' } },
      h('button', { class: 'btn btn-ghost', onclick: () => ov.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        setOos(draft, paper.id, qs.filter(q => out.has(q.id)).map(q => q.id));
        changed(); ov.close(); onDone();
        toast(out.size ? `${out.size} marked out of syllabus. Save & publish to apply.` : 'All questions count again. Save & publish to apply.', 'ok', 4000);
      } }, 'Done'))) });
}

// ---------- strict exam rules (config.papers[id].strict = { camera, speed, penalty, grace }) ----------
function setStrict(draft, id, rule) {
  draft.papers ||= {};
  const p = (draft.papers[id] ||= {});
  if (rule) p.strict = { camera: true, speed: rule.speed, penalty: rule.penalty, grace: rule.grace }; else delete p.strict;
  if (!Object.keys(p).length) delete draft.papers[id];
  if (!Object.keys(draft.papers).length) delete draft.papers;
}

function examRulesSheet(draft, paper, onDone) {
  const had = strictRule(draft.papers?.[paper.id]?.strict);
  const r = { ...STRICT_DEFAULT, ...(had || {}) };
  let on = !!had;
  const body = h('div');
  const preview = h('p', { class: 'text-sm leading-relaxed' });
  const sw = toggle(on, v => { on = v; draw(); }, 'Focus tracker required');
  const pickRow = (title, sub, list, key, fmt) => h('div', { class: 'mt-4' },
    h('div', { class: 'text-sm font-bold' }, title), sub ? h('div', { class: 'text-[0.7rem] muted mb-1.5' }, sub) : null,
    h('div', { class: 'pick-grid', style: { gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` } }, list.map(v => h('button', { type: 'button', 'aria-pressed': String(r[key] === v), disabled: !on, onclick: () => { r[key] = v; draw(); } }, fmt(v)))));
  function draw() {
    body.replaceChildren(
      h('div', { class: `strict-opts ${on ? '' : 'off'}` },
        pickRow('Speed-up while looking away', 'The countdown runs this much faster until she looks back.', SPEEDS, 'speed', v => (v === 1 ? 'Off' : `${v}×`)),
        pickRow('Marks cut per look-away', 'Only after the allowed look-aways below.', PENALTIES, 'penalty', v => (v === 0 ? 'None' : `−${v}`)),
        pickRow('Allowed look-aways before marks are cut', null, GRACES, 'grace', v => String(v))));
    preview.textContent = describeStrict(on ? strictRule(r) : null, 'she');
  }
  draw();
  const ov = openOverlay({ kind: 'sheet', content: h('div', null,
    h('h3', { class: 'text-lg font-extrabold pr-10' }, '🛡️ Exam rules'),
    h('p', { class: 'text-xs muted mt-1' }, `${paper.title} · ${paper.kind === 'exam' ? 'exam' : 'DPP'}`),
    h('div', { class: 'flex items-center gap-3 mt-4 rounded-2xl px-3 py-3', style: { background: 'rgb(var(--line) / .05)' } },
      h('span', { class: 'text-xl flex-none' }, '📷'),
      h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'font-bold text-sm' }, 'Focus tracker required'), h('div', { class: 'text-[0.7rem] muted' }, 'She cannot start until the camera sees her face.')),
      sw),
    body,
    h('div', { class: 'mt-4 rounded-2xl px-3 py-3 strict-preview' }, h('div', { class: 'text-[0.68rem] uppercase tracking-wider font-extrabold muted mb-1' }, "What she'll experience"), preview),
    h('div', { class: 'grid grid-cols-2 gap-2 mt-4' },
      h('button', { class: 'btn btn-ghost', onclick: () => ov.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        setStrict(draft, paper.id, on ? r : null);
        changed(); ov.close(); onDone();
        toast(on ? '🛡️ Strict rules set. Save & publish to apply.' : 'Strict rules off. Save & publish to apply.', 'ok', 3500);
      } }, 'Done'))) });
}

function addToDaySheet(draft, paper, kind, onDone) {
  const day = h('input', { class: 'input py-2', type: 'date', value: localDate() });
  const ov = openOverlay({ kind: 'sheet', content: h('div', null,
    h('h3', { class: 'text-lg font-extrabold pr-10' }, "Add to a day's task"),
    h('p', { class: 'text-sm muted mt-1 mb-3' }, paper.title), day,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-4' }, h('button', { class: 'btn btn-ghost', onclick: () => ov.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        const k = day.value; if (!k) return;
        const t = ((draft.tasks ||= {})[k] ||= { title: `Plan for ${niceDate(k)}`, message: 'You can do it, {nick}! 💜', items: [] });
        t.items ||= [];
        if (!t.items.some(x => x.id === paper.id)) t.items.push({ type: kind, id: paper.id });
        changed(); ov.close(); onDone(); toast(`Added to ${niceDate(k)}. Save & publish to apply.`, 'ok');
      } }, 'Add'))) });
}

export default async function papers(view) {
  const draft = await getDraft();
  view.append(h('div', { class: 'flex items-start justify-between gap-3 mb-4 fade-up flex-wrap' },
    h('div', null, h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Papers'), h('p', { class: 'muted text-sm' }, 'Every DPP and exam. Choose who gets each one.')),
    h('div', { class: 'flex gap-2 flex-wrap' },
      h('a', { href: '#/admin/create', class: 'btn btn-primary text-sm py-2' }, icon('sparkles', 'w-4 h-4'), 'New DPP / test'),
      h('a', { href: '#/admin/upload', class: 'btn btn-ghost text-sm py-2' }, icon('upload', 'w-4 h-4'), 'Paste JSON'))));
  if (!ghToken()) view.append(tokenNotice());

  const idx = await getIndex().catch(() => ({ dpps: [], exams: [] }));
  const all = [...idx.dpps.map(p => ({ ...p, kind: 'dpp' })), ...idx.exams.map(p => ({ ...p, kind: 'exam' }))]
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));

  // how each student gets papers
  const defaultsBox = h('div');
  const drawDefaults = () => defaultsBox.replaceChildren(h('div', { class: 'card px-3 py-3' },
    h('div', { class: 'text-xs font-bold muted mb-1.5' }, 'New papers automatically go to'),
    h('p', { class: 'text-[0.68rem] muted mb-2' }, 'Changing this never changes papers you already gave.'),
    h('div', { class: 'flex flex-wrap gap-1.5' }, students(draft).map(u => h('button', { class: `chip px-2.5 py-1 tap ${u.allPapers !== false ? 'chip-soft' : ''}`, 'aria-pressed': String(u.allPapers !== false), title: u.allPapers !== false ? 'Gets every new paper. Tap to give only assigned ones.' : 'Only assigned papers. Tap to give every new paper.', onclick: () => { setAutoPapers(draft, u.id, u.allPapers === false, all.map(p => p.id)); changed(); drawDefaults(); drawList(); toast(u.allPapers === false ? `${nickOf(u)}: new papers only when you tick them. Existing papers unchanged.` : `${nickOf(u)} gets new papers automatically. Existing papers unchanged.`, 'ok', 3500); } },
      u.allPapers !== false ? '☑ ' : '☐ ', u.nickname || u.name)))));

  const search = h('input', { class: 'input pl-10', placeholder: 'Search title, chapter or topic…', value: q, oninput: e => { q = e.target.value; page = 0; drawList(); } });
  const filt = h('div', { class: 'space-y-2' }), calBox = h('div'), calLabel = h('span'), list = h('div');
  const drawFilters = () => {
    const seg = (opts, cur, set) => h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', { 'aria-pressed': String(cur === v), onclick: () => { set(v); page = 0; drawFilters(); drawList(); } }, l)));
    filt.replaceChildren(
      seg([['all', 'All'], ['dpp', 'DPPs'], ['exam', 'Exams']], kindF, v => { kindF = v; }),
      seg([['All', 'All'], ['Physics', 'Physics'], ['Chemistry', 'Chemistry'], ['Biology', 'Biology']], subjF, v => { subjF = v; }),
      seg([['all', 'Anyone'], ['shown', 'Given'], ['hidden', 'Hidden']], visF, v => { visF = v; }),
      h('div', { class: 'flex items-center gap-2 text-xs font-bold muted' }, 'Sort',
        h('div', { class: 'flex-1 min-w-0' }, dropdown({ value: sortF, label: 'Sort', size: 'sm', className: 'w-full', options: [['new', 'Newest first'], ['old', 'Oldest first'], ['title', 'Title A–Z'], ['subject', 'Subject']].map(([value, label]) => ({ value, label })), onChange: v => { sortF = v; page = 0; drawList(); } }))));
    const marks = {}; all.filter(p => !removed.has(p.id)).forEach(p => { marks[p.date] = (marks[p.date] || 0) + 1; });
    calLabel.textContent = dayF ? `📅 ${niceDate(dayF)} · tap to change` : '📅 Calendar: pick a day';
    calBox.replaceChildren(calendar({ marks, selected: dayF, title: 'Papers', onPick: d => { dayF = d; page = 0; drawFilters(); drawList(); } }));
  };
  view.append(sideLayout(
    [defaultsBox, h('div', { class: 'card px-3 py-3 space-y-2' }, h('div', { class: 'relative' }, h('span', { class: 'absolute left-3 top-1/2 -translate-y-1/2 muted' }, icon('filter', 'w-4 h-4')), search), filt), foldable(calLabel, calBox, false)],
    list));

  function moreSheet(p) {
    const ov = openOverlay({ kind: 'sheet', content: h('div', null,
      h('h3', { class: 'text-lg font-extrabold pr-10' }, p.title),
      h('p', { class: 'text-xs muted mt-1 mb-3' }, `${p.id} · ${p.questionCount} questions · ${p.durationMinutes} min`),
      h('div', { class: 'grid gap-2' },
        h('a', { href: `#/${p.kind}/${p.id}`, class: 'btn btn-ghost justify-start' }, '👁 Preview as a student'),
        h('button', { class: 'btn btn-ghost justify-start', onclick: () => { ov.close(); editSheet(p, p.kind, () => {}); } }, '✏️ Edit details (title, date, time)'),
        h('button', { class: 'btn btn-ghost justify-start', onclick: async () => {
          try { const doc = await getPaper(p.kind, p.id); const clean = JSON.parse(JSON.stringify(doc)); clean.questions.forEach(x => { delete x.dppId; delete x.uid; }); sessionStorage.setItem(UPLOAD_DRAFT, JSON.stringify(clean, null, 2)); ov.close(); location.hash = '#/admin/upload'; }
          catch (e) { toast(e.message, 'bad'); }
        } }, '🧩 Edit questions (JSON)'),
        h('button', { class: 'btn btn-ghost justify-start', onclick: () => { ov.close(); oosSheet(draft, p, drawList); } }, `🚩 Out of syllabus questions${draft.papers?.[p.id]?.oos?.length ? ` (${draft.papers[p.id].oos.length})` : ''}`),
        h('button', { class: 'btn btn-ghost justify-start', onclick: () => { ov.close(); examRulesSheet(draft, p, drawList); } }, `🛡️ Exam rules${draft.papers?.[p.id]?.strict ? ' (strict on)' : ''}`),
        h('button', { class: 'btn btn-ghost justify-start', onclick: () => { ov.close(); addToDaySheet(draft, p, p.kind, drawList); } }, "📅 Add to a day's task"),
        h('button', { class: 'btn btn-ghost justify-start text-rose-400', onclick: async () => {
          ov.close();
          if (!ghToken()) { toast('Add your GitHub token in Settings first.', 'bad', 4000); return; }
          if (!await confirmDialog({ title: `Delete "${p.title}"?`, body: 'The paper is removed from the site for everyone, and from any daily tasks. Results already taken stay in history. This cannot be undone.', ok: 'Delete', danger: true })) return;
          try {
            await deleteFile(`data/${p.kind === 'exam' ? 'exams' : 'dpps'}/${p.id}.json`, `Delete ${p.kind} ${p.id}`);
            await syncIndex();
            removed.add(p.id);
            if (draft.papers?.[p.id]) { delete draft.papers[p.id]; if (!Object.keys(draft.papers).length) delete draft.papers; }
            for (const t of Object.values(draft.tasks || {})) if (t.items) t.items = t.items.filter(x => x.id !== p.id);
            changed(); clearDataCache(); drawFilters(); drawList();
            toast('Deleted from the site. Press Save & publish to remove it from tasks too.', 'ok', 6000);
          } catch (e) { toast(e.message, 'bad', 6000); }
        } }, '🗑 Delete'))) });
  }

  function drawList() {
    const needle = q.trim().toLowerCase();
    const rows = all.filter(p => !removed.has(p.id))
      .filter(p => kindF === 'all' || p.kind === kindF)
      .filter(p => subjF === 'All' || (p.subjects || [p.subject]).includes(subjF))
      .filter(p => !dayF || p.date === dayF)
      .filter(p => { const w = whoSees(p.id, draft); return visF === 'all' || (visF === 'hidden' ? !w.n : w.n > 0); })
      .filter(p => !needle || [p.title, p.id, p.topic, ...(p.chapters || []), ...(p.subjects || [])].join(' ').toLowerCase().includes(needle))
      .sort((a, b) => sortF === 'old' ? (a.date || '').localeCompare(b.date || '') || a.title.localeCompare(b.title)
        : sortF === 'title' ? a.title.localeCompare(b.title)
          : sortF === 'subject' ? (a.subject || '').localeCompare(b.subject || '') || (b.date || '').localeCompare(a.date || '')
            : (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
    if (!rows.length) { list.replaceChildren(emptyState('book', all.length ? 'Nothing matches' : 'No papers yet', all.length ? 'Try another date, search or filter.' : 'Make one with New DPP / test.')); return; }
    page = Math.min(page, Math.ceil(rows.length / PER) - 1);
    for (const id of sel) if (removed.has(id)) sel.delete(id);
    const pageRows = pageSlice(rows, page, PER);
    const pageAll = pageRows.every(p => sel.has(p.id)), pageSome = pageRows.some(p => sel.has(p.id));
    const selPapers = () => all.filter(p => sel.has(p.id) && !removed.has(p.id));
    list.replaceChildren(
      h('div', { class: 'flex items-center justify-between gap-2 mb-2 px-1 flex-wrap' }, h('h2', { class: 'font-extrabold' }, dayF ? niceDate(dayF) : 'All papers'), h('span', { class: 'text-xs muted' }, `${rows.length} paper(s)`)),
      h('div', { class: `bulk-bar card px-3 py-2 mb-2 ${sel.size ? 'on' : ''}` },
        h('button', { class: 'flex items-center gap-2 text-sm font-bold text-left min-w-0', 'aria-pressed': String(pageAll), onclick: () => { pageRows.forEach(p => pageAll ? sel.delete(p.id) : sel.add(p.id)); drawList(); } },
          tickBox(pageAll ? true : pageSome ? 'some' : false), h('span', null, pageAll ? 'Unselect this page' : 'Select this page')),
        sel.size ? h('div', { class: 'flex items-center gap-1.5 ml-auto flex-wrap justify-end' },
          h('span', { class: 'text-xs font-bold muted tabular' }, `${sel.size} selected`),
          h('button', { class: 'btn btn-primary text-xs py-1.5 px-3', onclick: () => accessSheet(draft, selPapers(), () => { drawList(); }) }, '👥 Give to…'),
          h('button', { class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: () => { sel.clear(); drawList(); } }, 'Clear')) : h('span', { class: 'text-[0.7rem] muted ml-auto' }, 'Tick papers to change several at once')),
      h('div', { class: 'card divide-y', style: { '--tw-divide-opacity': 1 } }, ...pageRows.map(p => {
        const w = whoSees(p.id, draft);
        const hidden = !!draft.papers?.[p.id]?.hidden;
        const inTask = Object.values(draft.tasks || {}).some(t => (t.items || []).some(x => x.id === p.id));
        const on = sel.has(p.id);
        return h('div', { class: `paper-row ${on ? 'sel' : ''}`, style: { borderColor: 'rgb(var(--line) / .07)' } },
          h('button', { class: 'paper-pick', 'aria-pressed': String(on), 'aria-label': `Select ${p.title}`, onclick: () => { on ? sel.delete(p.id) : sel.add(p.id); drawList(); } }, tickBox(on)),
          h('span', { class: `paper-kind ${hidden ? 'opacity-60' : ''}`, title: p.kind === 'exam' ? 'Exam' : 'DPP' }, p.kind === 'exam' ? '🏆' : '📝'),
          h('div', { class: `paper-info ${hidden ? 'opacity-60' : ''}` },
            h('div', { class: 'font-bold text-sm truncate', title: p.title }, p.title),
            h('div', { class: 'text-[0.7rem] muted truncate' },
              draft.papers?.[p.id]?.strict ? h('span', { class: 'font-bold text-rose-300', title: 'Strict exam rules' }, '🛡️ strict · ') : null,
              h('span', { class: `font-semibold ${w.cls}` }, w.label), ` · ${p.date ? niceDate(p.date) : ''} · ${p.questionCount} Qs${draft.papers?.[p.id]?.oos?.length ? ` · 🚩 ${draft.papers[p.id].oos.length} out` : ''}${inTask ? ' · 📅 in a task' : ''}`)),
          h('div', { class: 'paper-acts' },
            h('button', { class: 'icon-btn', title: 'Who gets it', 'aria-label': `Who gets ${p.title}`, onclick: () => accessSheet(draft, p, drawList) }, '👥'),
            h('button', { class: 'icon-btn', title: hidden ? 'Show' : 'Hide', 'aria-label': `${hidden ? 'Show' : 'Hide'} ${p.title}`, onclick: () => { setHidden(draft, p.id, !hidden); changed(); drawList(); toast(hidden ? 'Shown again. Save & publish to apply.' : 'Hidden. Save & publish to apply.', 'ok'); } }, hidden ? '👁' : '🙈'),
            h('button', { class: 'icon-btn', title: 'More', 'aria-label': `More for ${p.title}`, onclick: () => moreSheet(p) }, '⋯')));
      })),
      pager(rows.length, page, PER, n => { page = n; drawList(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  }
  drawFilters();
  drawDefaults();
  drawList();
  const bar = saveBar();
  view.append(bar);
  return () => bar.cleanup();
}
