// Shared by Admin → Create and Admin → Upload: read what the AI returned, fill in the paper details,
// check it, and publish it (one paper or several days at once), adding each to its day's task.
import { h, icon, rich, toast, subjChip, diffChip, LETTERS, localDate, niceDate, confirmDialog, srcChip, typeChip } from '../ui.js';
import { validatePaper, indexEntry } from '../validate.js';
import { getIndex, clearDataCache } from '../api.js';
import { useConfig } from '../config.js';
import { ghToken, putFile, getFile, listDir } from '../github.js';
import { patchDraft } from './admin-draft.js';

export const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const SHORT = { Physics: 'phy', Chemistry: 'chem', Biology: 'bio', Mixed: 'mix' };
export const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return localDate(d); };
export const pathOf = doc => `data/${doc.kind === 'exam' ? 'exams' : 'dpps'}/${doc.id}.json`;

/** Whatever the AI answered (fences, chatter, one paper, a list, {papers:[…]}) → a list of paper objects. */
export function parsePasted(text) {
  let t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.search(/[[{]/);
  if (a < 0) throw new Error('No JSON found. Paste the whole answer from the AI.');
  const close = t[a] === '[' ? ']' : '}';
  t = t.slice(a, t.lastIndexOf(close) + 1);
  const v = JSON.parse(t);
  const list = Array.isArray(v) ? v : Array.isArray(v?.papers) ? v.papers : [v];
  if (!list.length) throw new Error('The answer has no papers in it.');
  return list;
}

/** Details for a paper from its questions, used when the JSON leaves them out. */
function guessMeta(doc) {
  const qs = Array.isArray(doc.questions) ? doc.questions : [];
  const one = k => { const v = [...new Set(qs.map(q => q[k]).filter(Boolean))]; return v.length === 1 ? v[0] : null; };
  const kind = doc.kind === 'exam' ? 'exam' : 'dpp';
  const subject = doc.subject || one('subject') || 'Mixed';
  const chapter = doc.chapter || one('chapter') || 'Mixed';
  const topic = doc.topic || one('topic') || (chapter === 'Mixed' ? 'Mixed' : 'Whole chapter');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(doc.date || '') ? doc.date : localDate();
  return {
    kind, subject, chapter, topic, date,
    id: `${date}-${kind === 'exam' ? 'exam' : SHORT[subject] || 'mix'}-${slug(topic !== 'Whole chapter' && topic !== 'Mixed' ? topic : chapter)}`,
    title: `${kind === 'exam' ? 'Test' : 'DPP'} · ${subject} · ${topic !== 'Whole chapter' && topic !== 'Mixed' ? topic : chapter}`,
    durationMinutes: Math.max(5, Math.ceil(qs.length * (kind === 'exam' ? 1 : 1.3))),
  };
}

/**
 * Fill in a paper's details. force: the Create form's details win over the AI's (the AI only writes questions);
 * otherwise only missing details are filled (Upload). Question ids are renumbered when missing or repeated.
 */
export function fillPaper(doc, given = {}, force = false) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return doc;
  const out = { ...doc };
  const auto = guessMeta({ ...doc, ...(force ? given : {}) });
  for (const k of ['kind', 'id', 'title', 'date', 'subject', 'chapter', 'topic', 'durationMinutes', 'availableFrom', 'instructions']) {
    const want = given[k] ?? auto[k];
    if (want == null || want === '') continue;
    if (force || out[k] == null || out[k] === '') out[k] = want;
  }
  if (out.kind !== 'exam') { delete out.availableFrom; delete out.instructions; }
  if (Array.isArray(out.questions)) {
    const ids = out.questions.map(q => q?.id);
    const bad = ids.some(id => !id) || new Set(ids).size !== ids.length;
    out.questions = out.questions.map((q, i) => (q && typeof q === 'object' ? { ...q, ...(bad ? { id: `q${i + 1}` } : {}) } : q));
  }
  // keep the order the app expects: details first, questions last
  const { questions, ...rest } = out;
  return { ...rest, questions };
}

/** Make ids unique against what is already published (and each other): same unit on another day never clashes. */
export function uniqueIds(docs, taken) {
  const used = new Set(taken);
  return docs.map(d => {
    let id = d.id, n = 2;
    while (used.has(id)) id = `${d.id.replace(/-\d+$/, '')}-${n++}`;
    used.add(id);
    return id === d.id ? d : { ...d, id };
  });
}

function addToTask(cfg, doc) {
  const t = ((cfg.tasks ||= {})[doc.date] ||= { title: `Plan for ${niceDate(doc.date)}`, message: 'You can do it, {nick}! 💜', items: [] });
  t.items ||= [];
  if (!t.items.some(x => x.id === doc.id)) t.items.push({ type: doc.kind === 'exam' ? 'exam' : 'dpp', id: doc.id });
}

/** Write each paper to the repo, then (optionally) add each to the daily task of its own date in one config commit. */
export async function publishPapers(docs, { assign = true, onStep = () => {} } = {}) {
  if (!ghToken()) throw new Error('Add your GitHub token in Settings first.');
  for (const [i, doc] of docs.entries()) {
    onStep(docs.length > 1 ? `Publishing ${i + 1} of ${docs.length}…` : 'Publishing…');
    await putFile(pathOf(doc), JSON.stringify(doc, null, 2) + '\n', `Add ${doc.kind} ${doc.id}`);
  }
  if (assign) {
    onStep("Adding to the days' tasks…");
    const cfg = JSON.parse((await getFile('config/app.json')) || '{}');
    docs.forEach(d => addToTask(cfg, d));
    await putFile('config/app.json', JSON.stringify(cfg, null, 2) + '\n', `Assign ${docs.map(d => d.id).join(', ')}`);
    useConfig(cfg);
    patchDraft(d => docs.forEach(doc => addToTask(d, doc)));
  }
  onStep('Making it live…');
  await syncIndex(docs);
  clearDataCache();
}

/**
 * Keep data/index.json in the repo up to date right away, so her app (which reads the repo directly) sees new,
 * edited or deleted papers in seconds. The site's build regenerates the same file a minute later.
 */
export async function syncIndex(changed = []) {
  try {
    const names = [...await listDir('data/dpps'), ...await listDir('data/exams')].filter(n => n.endsWith('.json'));
    const ids = new Set(names.map(n => n.slice(0, -5)));
    const site = await fetch(`data/index.json?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).catch(() => ({}));
    const repoIdx = JSON.parse((await getFile('data/index.json')) || '{}');
    const byId = new Map();
    for (const e of [...(repoIdx.dpps || []), ...(repoIdx.exams || [])]) byId.set(e.id, e);
    for (const e of [...(site.dpps || []), ...(site.exams || [])]) byId.set(e.id, e); // the site's build is the reference…
    for (const d of changed) byId.set(d.id, indexEntry(d));                         // …except what was just changed
    const all = [...byId.values()].filter(e => e && ids.has(e.id));
    const byDate = (a, b) => String(b.date).localeCompare(String(a.date)) || a.id.localeCompare(b.id);
    const dpps = all.filter(e => e.kind !== 'exam').sort(byDate), exams = all.filter(e => e.kind === 'exam').sort(byDate);
    const next = { generatedAt: localDate(), total: dpps.length + exams.length, dpps, exams };
    const strip = o => JSON.stringify({ ...o, generatedAt: undefined });
    if (strip(next) !== strip(repoIdx)) await putFile('data/index.json', JSON.stringify(next, null, 2) + '\n', 'Update paper index');
  } catch { /* the site's build still updates it in ~1 min */ }
}

/** What the source labels say about a paper: how many PYQs, which years. */
export function sourceSummary(qs) {
  const pyq = qs.filter(q => q.pyq || /\b(NEET|AIPMT|AIIMS)\b/i.test(q.source || ''));
  const none = qs.filter(q => !q.source).length;
  const types = [...new Set(qs.map(q => q.type).filter(Boolean))];
  return { pyq: pyq.length, years: [...new Set(pyq.map(q => q.year).filter(Boolean))].sort(), none, types };
}

/**
 * The check-and-publish panel. docs are already filled in. auto: publish by itself after a short countdown
 * when everything checks out (Create); replace: ask before overwriting a paper that exists (Upload).
 */
export function reviewPanel(docs, { syllabus, auto = false, onDone } = {}) {
  const box = h('div', { class: 'space-y-3' });
  const checks = docs.map(d => ({ doc: d, ...validatePaper(d, syllabus) }));
  const bad = checks.filter(c => c.errors.length);
  const assignOn = h('input', { type: 'checkbox', class: 'w-4 h-4 accent-violet-500' }); assignOn.checked = true;
  const pub = h('button', { class: 'btn btn-primary w-full', disabled: !!bad.length }, icon('upload', 'w-4 h-4'), docs.length > 1 ? `Publish all ${docs.length}` : 'Publish to site');
  const status = h('p', { class: 'text-xs muted text-center' });
  let timer = null, left = 0;
  const stopAuto = () => { clearInterval(timer); timer = null; status.textContent = ''; };
  const cancel = h('button', { class: 'btn btn-ghost w-full hidden', onclick: () => { stopAuto(); cancel.classList.add('hidden'); status.textContent = 'Stopped. Check it, then press Publish.'; } }, 'Stop, let me check first');

  async function go() {
    stopAuto(); cancel.classList.add('hidden');
    if (!ghToken()) { toast('Add your GitHub token in Settings first.', 'bad', 4000); location.hash = '#/settings'; return; }
    const idx = await getIndex().catch(() => ({ dpps: [], exams: [] }));
    const live = new Set([...idx.dpps, ...idx.exams].map(p => p.id));
    const clash = docs.filter(d => live.has(d.id));
    if (clash.length && !(await confirmDialog({ title: 'Replace existing?', body: `${clash.map(d => `"${d.id}"`).join(', ')} ${clash.length > 1 ? 'are' : 'is'} already published. Replace ${clash.length > 1 ? 'them' : 'it'}?`, ok: 'Replace', danger: true }))) return;
    pub.disabled = true;
    try {
      await publishPapers(docs, { assign: assignOn.checked, onStep: t => { pub.textContent = t; } });
      pub.textContent = '✓ Published';
      status.textContent = 'Live for her now (her app picks it up within a few seconds of opening or refreshing).';
      toast(`Published ${docs.length > 1 ? `${docs.length} papers` : `"${docs[0].title}"`}${assignOn.checked ? ` and added to ${docs.length > 1 ? 'their days' : niceDate(docs[0].date)}` : ''}! Live in about 1–2 minutes.`, 'ok', 6000);
      onDone?.(docs);
    } catch (e) { toast(e.message, 'bad', 6000); pub.disabled = false; pub.textContent = 'Try again'; }
  }
  pub.addEventListener('click', go);

  const fixText = bad.length ? `Fix these problems and return ONLY the corrected JSON, nothing else:\n${bad.flatMap(c => c.errors.map(e => `- ${docs.length > 1 ? `[${c.doc.id}] ` : ''}${e}`)).join('\n')}` : '';
  const fixBtn = bad.length ? h('button', { class: 'btn btn-ghost w-full', onclick: async () => { try { await navigator.clipboard.writeText(fixText); toast('Copied. Paste it to the AI, then paste its new answer here.', 'ok', 4000); } catch { toast('Copy failed. Select the problems and copy them.', 'bad'); } } }, '📋 Copy a fix request for the AI') : null;

  box.append(
    h('div', { class: 'card card-pad' },
      h('h3', { class: `font-extrabold ${bad.length ? 'text-rose-300' : 'text-emerald-300'}` }, bad.length ? `✗ ${bad.reduce((n, c) => n + c.errors.length, 0)} problem(s) to fix` : `✓ ${docs.length > 1 ? `All ${docs.length} papers look good` : 'Looks good'}`),
      h('div', { class: 'space-y-2 mt-3' }, checks.map(c => {
        const qs = Array.isArray(c.doc.questions) ? c.doc.questions : [];
        const src = sourceSummary(qs);
        return h('div', { class: 'rounded-xl px-3 py-2.5', style: { background: 'rgb(var(--line) / .04)' } },
          h('div', { class: 'flex items-center gap-2 flex-wrap' },
            h('span', { class: 'font-bold text-sm' }, c.doc.title || c.doc.id),
            h('span', { class: 'chip chip-soft' }, c.doc.kind === 'exam' ? '🏆 Exam' : '📝 DPP'),
            c.doc.date ? h('span', { class: 'chip chip-soft' }, `📅 ${niceDate(c.doc.date)}`) : null,
            h('span', { class: 'chip chip-soft' }, `${qs.length} Qs`),
            src.pyq ? h('span', { class: 'chip chip-soft' }, `📜 ${src.pyq} PYQ${src.years.length ? ` (${src.years[0]}${src.years.length > 1 ? `–${src.years.at(-1)}` : ''})` : ''}`) : null,
            src.types.length ? h('span', { class: 'chip chip-soft' }, `${src.types.length} question types`) : null),
          h('div', { class: 'text-[0.7rem] muted mt-1' }, `ID ${c.doc.id}${c.doc.availableFrom ? ` · opens ${new Date(c.doc.availableFrom).toLocaleString()}` : ''}`),
          detailsEditor(c.doc, () => box.replaceWith(reviewPanel(docs, { syllabus, auto: false, onDone }))),
          c.errors.length ? h('ul', { class: 'text-xs text-rose-300 space-y-0.5 list-disc pl-5 mt-2' }, c.errors.slice(0, 12).map(x => h('li', null, x)), c.errors.length > 12 ? h('li', null, `…and ${c.errors.length - 12} more`) : null) : null,
          c.warnings.length ? h('ul', { class: 'text-xs text-amber-300 space-y-0.5 list-disc pl-5 mt-2' }, c.warnings.slice(0, 6).map(x => h('li', null, x))) : null);
      })),
      h('label', { class: 'flex items-center gap-2 text-sm mt-3' }, assignOn, docs.length > 1 ? "Also add each one to its day's task" : `Also add to the task for ${niceDate(docs[0].date || localDate())}`),
      h('div', { class: 'grid gap-2 mt-3' }, bad.length ? fixBtn : pub, cancel, status)),
    previewCard(docs));

  if (auto && !bad.length) {
    if (!ghToken()) status.textContent = 'Add your GitHub token in Settings to publish.';
    else {
      left = 5; cancel.classList.remove('hidden');
      const tick = () => { if (left <= 0) { go(); return; } status.textContent = `Publishing by itself in ${left} s…`; left--; };
      tick(); timer = setInterval(tick, 1000);
    }
  }
  box.stop = stopAuto;
  return box;
}

/** "✏️ Edit details" under each uploaded paper: title, DPP/exam, date, minutes, opening time, focus camera, ID. */
function detailsEditor(doc, onSave) {
  const wrap = h('div', { class: 'mt-2' });
  const toLocal = iso => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const open = () => {
    let kind = doc.kind === 'exam' ? 'exam' : 'dpp', cam = ['required', 'off'].includes(doc.camera) ? doc.camera : '';
    const title = h('input', { class: 'input py-2', value: doc.title || '' });
    const date = h('input', { class: 'input py-2', type: 'date', value: doc.date || localDate() });
    const mins = h('input', { class: 'input py-2', type: 'number', min: 1, max: 600, value: doc.durationMinutes || '' , placeholder: 'auto' });
    const opens = h('input', { class: 'input py-2', type: 'datetime-local', value: toLocal(doc.availableFrom) });
    const id = h('input', { class: 'input py-2 font-mono text-xs', value: doc.id || '' });
    const field = (label, el) => h('label', { class: 'block mt-2' }, h('span', { class: 'text-[0.7rem] font-bold muted' }, label), el);
    const seg = (opts, get, set) => { const el = h('div', { class: 'seg mt-1' }); const draw = () => el.replaceChildren(...opts.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(get() === v), onclick: () => { set(v); draw(); } }, l))); draw(); return el; };
    const opensRow = field('Opens at (her time, exams only)', opens);
    const showOpens = () => opensRow.classList.toggle('hidden', kind !== 'exam');
    showOpens();
    // the ID follows the date and type if it was made from them
    const autoId = () => { if (/^\d{4}-\d{2}-\d{2}-/.test(id.value) && date.value) id.value = date.value + id.value.slice(10); };
    date.addEventListener('change', autoId);
    wrap.replaceChildren(h('div', { class: 'rounded-xl p-3 mt-1', style: { background: 'rgb(var(--b500) / .06)', border: '1px solid rgb(var(--b500) / .2)' } },
      field('Title', title),
      h('div', { class: 'mt-2' }, h('span', { class: 'text-[0.7rem] font-bold muted' }, 'Type'), seg([['dpp', '📝 DPP'], ['exam', '🏆 Exam']], () => kind, v => { kind = v; showOpens(); })),
      h('div', { class: 'grid grid-cols-2 gap-2' }, field('Date', date), field('Minutes', mins)),
      opensRow,
      h('div', { class: 'mt-2' }, h('span', { class: 'text-[0.7rem] font-bold muted' }, '👀 Focus camera for this paper'), seg([['', 'Test rules'], ['required', 'Required'], ['off', 'Off']], () => cam, v => { cam = v; })),
      field('ID (file name)', id),
      h('div', { class: 'grid grid-cols-2 gap-2 mt-3' },
        h('button', { type: 'button', class: 'btn btn-ghost py-2', onclick: () => wrap.replaceChildren(btn) }, 'Cancel'),
        h('button', { type: 'button', class: 'btn btn-primary py-2', onclick: () => {
          const newId = id.value.trim().toLowerCase();
          if (!/^[a-z0-9-]+$/.test(newId)) { toast('ID: only small letters, numbers and dashes', 'bad'); return; }
          doc.title = title.value.trim() || doc.title; doc.kind = kind; doc.date = date.value || doc.date; doc.id = newId;
          const m = parseInt(mins.value, 10); if (m > 0) doc.durationMinutes = m; else delete doc.durationMinutes;
          if (kind === 'exam' && opens.value) doc.availableFrom = new Date(opens.value).toISOString().replace(/\.\d+Z$/, 'Z'); else if (kind !== 'exam') delete doc.availableFrom;
          if (cam) doc.camera = cam; else delete doc.camera;
          toast('Details updated ✓', 'ok'); onSave();
        } }, 'Apply'))));
  };
  const btn = h('button', { type: 'button', class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: open }, '✏️ Edit details');
  wrap.append(btn);
  if (doc.camera) wrap.append(h('span', { class: 'chip chip-soft ml-2 text-[0.68rem]' }, doc.camera === 'required' ? '👀 camera required' : '👀 camera off'));
  return wrap;
}

function previewCard(docs) {
  const all = docs.flatMap(d => (Array.isArray(d.questions) ? d.questions : []).map((q, i) => ({ q, i, d })));
  if (!all.length) return null;
  return h('div', { class: 'card card-pad' },
    h('h3', { class: 'font-extrabold mb-3' }, `Preview · ${all.length} questions`),
    h('div', { class: 'space-y-2' }, all.slice(0, 60).map(({ q, i, d }) => h('details', { class: 'rounded-xl px-3 py-2', style: { background: 'rgb(var(--line) / .04)' } },
      h('summary', { class: 'cursor-pointer text-sm font-semibold' }, h('span', { class: 'flex gap-1.5 items-center flex-wrap min-w-0' }, docs.length > 1 ? h('span', { class: 'muted text-xs' }, niceDate(d.date)) : null, `Q${i + 1}`,
        q?.subject ? subjChip(q.subject) : null, q?.difficulty ? diffChip(q.difficulty) : null, typeChip(q), srcChip(q))),
      rich('div', 'qtext text-sm mt-2', q?.question || ''),
      h('div', { class: 'grid gap-1 mt-2' }, (q?.options || []).map((o, j) => h('div', { class: `text-sm flex gap-2 ${j === q.correctIndex ? 'text-emerald-300 font-bold' : ''}` }, h('span', null, `${LETTERS[j]}.`), rich('span', '', o)))),
      rich('div', 'explain text-sm mt-2', q?.explanation || '')))),
    all.length > 60 ? h('p', { class: 'text-xs muted mt-2' }, `Showing the first 60 of ${all.length}.`) : null);
}
