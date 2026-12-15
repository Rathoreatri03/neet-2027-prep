// Admin → Create: tick chapters/topics (up to the whole syllabus), then either
//  (A) copy a ready AI prompt for brand-new questions, or
//  (B) shuffle questions already in the bank into a new DPP / test.
import { h, icon, toast, localDate, niceDate, shuffle, tabs, stagger } from '../ui.js';
import { getIndex, getSyllabus, getPaper } from '../api.js';
import { slug, addDays, parsePasted, fillPaper, uniqueIds, reviewPanel } from './publish.js';

const SUBJECTS = ['Physics', 'Chemistry', 'Biology'];
const sel = new Map();           // 'Subject::Chapter' -> Set(topics); empty set = whole chapter
let kind = 'dpp';
let subjTab = 'Physics';
const form = { count: 15, date: localDate(), opens: '', title: '', id: '', instructions: '', days: 1, pyq: 'half', extra: '' };
const PYQ = { some: ['A few', 30], half: ['About half', 50], most: ['Mostly', 70] };
let expanded = null;

const mix = n => { const e = Math.round(n * 0.33), hd = Math.round(n * 0.27); return { Easy: e, Medium: n - e - hd, Hard: hd }; };
const duration = n => Math.max(5, Math.ceil(n * (kind === 'exam' ? 1 : 1.3)));
export const UPLOAD_DRAFT = 'neet27:uploadDraft';

/**
 * Open Create with these topics ticked (from the dashboard: what she studied, or where she is weak).
 * items: [{ s, c, t, custom? }]; custom topics (not in the syllabus) go into the extra instructions.
 */
export function prefillCreate(items, note = '') {
  sel.clear();
  const custom = [];
  for (const x of items) {
    if (x.custom || !x.c || x.c === 'Custom') { custom.push(`${x.t}${x.s ? ` (${x.s})` : ''}`); continue; }
    const k = `${x.s}::${x.c}`;
    if (!sel.has(k)) sel.set(k, new Set());
    if (x.t && x.t !== x.c) sel.get(k).add(x.t);
  }
  const first = items.find(x => !x.custom && x.s);
  if (first) subjTab = first.s;
  kind = 'dpp'; form.date = localDate(); form.title = ''; form.id = '';
  form.extra = [note, custom.length ? `Also cover these topics she studied: ${custom.join('; ')}.` : ''].filter(Boolean).join('\n');
  location.hash = '#/admin/create';
}

function selection() {
  return [...sel.entries()].map(([k, topics]) => { const [subject, chapter] = k.split('::'); return { subject, chapter, topics: [...topics] }; });
}
function meta() {
  const s = selection();
  const subjects = [...new Set(s.map(x => x.subject))];
  const subject = subjects.length === 1 ? subjects[0] : 'Mixed';
  const chapter = s.length === 1 ? s[0].chapter : 'Mixed';
  const topic = s.length === 1 && s[0].topics.length ? s[0].topics.join(' · ') : s.length === 1 ? 'Whole chapter' : `${s.length} chapters`;
  const short = { Physics: 'phy', Chemistry: 'chem', Biology: 'bio', Mixed: 'mix' }[subject];
  const id = form.id || `${form.date}-${kind === 'exam' ? 'exam' : short}-${slug(s.length === 1 ? (s[0].topics[0] || s[0].chapter) : `${s.length}-chapters`)}`;
  const title = form.title || `${kind === 'exam' ? 'Test' : 'DPP'} · ${subject === 'Mixed' ? 'Mixed' : subject} · ${s.length === 1 ? (s[0].topics.length === 1 ? s[0].topics[0] : s[0].chapter) : `${s.length} chapters`}`;
  return { subject, chapter, topic, id, title };
}

export default async function create(view) {
  const [syl, index] = await Promise.all([getSyllabus(), getIndex()]);
  view.append(h('div', { class: 'mb-4 fade-up' }, h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Create a DPP or test'),
    h('p', { class: 'muted text-sm' }, 'Tick chapters or topics, then get an AI prompt for new questions, or shuffle questions you already have.')));

  const left = h('div', { class: 'space-y-4 lg:col-span-3' });
  const right = h('div', { class: 'space-y-4 lg:col-span-2' });
  view.append(h('div', { class: 'grid lg:grid-cols-5 gap-4 items-start' }, left, right));

  // ---------- syllabus picker
  const picker = h('div');
  left.append(h('div', { class: 'card card-pad fade-up' },
    h('div', { class: 'flex items-center justify-between gap-2 mb-3 flex-wrap' }, h('h3', { class: 'font-extrabold' }, '1 · Pick the syllabus'),
      h('div', { class: 'flex gap-2' },
        h('button', { class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: () => { for (const s of SUBJECTS) for (const c of syl.subjects[s]) if (c.status !== 'extra') sel.set(`${s}::${c.name}`, new Set()); draw(); } }, '☑ Whole syllabus'),
        h('button', { class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: () => { sel.clear(); draw(); } }, 'Clear'))), picker));

  // ---------- details + actions
  const details = h('div');
  right.append(details);

  function drawPicker() {
    const chapters = syl.subjects[subjTab];
    const allOn = chapters.filter(c => c.status !== 'extra').every(c => sel.has(`${subjTab}::${c.name}`));
    picker.replaceChildren(
      tabs(SUBJECTS.map(s => ({ id: s, label: `${s}${[...sel.keys()].filter(k => k.startsWith(s + '::')).length ? ` · ${[...sel.keys()].filter(k => k.startsWith(s + '::')).length}` : ''}` })), subjTab, v => { subjTab = v; expanded = null; drawPicker(); }),
      h('button', { class: 'text-xs font-bold text-brand-300 my-3', onclick: () => { chapters.forEach(c => { const k = `${subjTab}::${c.name}`; if (allOn) sel.delete(k); else if (c.status !== 'extra') sel.set(k, new Set()); }); draw(); } }, allOn ? `Untick all ${subjTab}` : `Tick all ${subjTab} chapters`),
      h('div', { class: 'space-y-1.5' }, stagger(chapters.map((c, ci) => {
        const k = `${subjTab}::${c.name}`;
        const on = sel.has(k), topics = sel.get(k);
        const partial = on && topics.size > 0;
        const isOpen = expanded === k;
        const allTopics = [...c.topics, ...(c.extraTopics || [])];
        return h('div', { class: 'rounded-xl fade-up', style: { background: on ? 'rgb(var(--b500) / .1)' : 'rgb(var(--line) / .04)' } },
          h('div', { class: 'flex items-center gap-3 px-3 py-2.5' },
            h('button', { class: `check ${on ? 'on' : ''}`, 'aria-label': `Tick ${c.name}`, onclick: () => { if (on && !partial) sel.delete(k); else sel.set(k, new Set()); draw(); } }, on ? (partial ? '–' : icon('check', 'w-4 h-4')) : null),
            h('button', { class: 'flex-1 min-w-0 self-stretch flex items-center gap-2 text-left', 'aria-expanded': String(isOpen), 'aria-label': `${isOpen ? 'Hide' : 'Show'} topics of ${c.name}`, onclick: () => { expanded = isOpen ? null : k; drawPicker(); } },
              h('div', { class: 'min-w-0 flex-1' },
                h('div', { class: 'font-bold text-sm truncate' }, `${ci + 1}. ${c.name}`),
                h('div', { class: 'text-[0.7rem] muted' }, partial ? `${topics.size} of ${allTopics.length} topics` : on ? 'Whole chapter' : `${allTopics.length} topics${c.status === 'extra' ? ' · extra (not in official list)' : ''}`)),
              h('span', { class: 'w-8 h-8 -mr-1 flex-none grid place-items-center rounded-full', style: { background: isOpen ? 'rgb(var(--line) / .08)' : 'transparent' } }, icon(isOpen ? 'x' : 'right', 'w-4 h-4 muted')))),
          isOpen ? h('div', { class: 'px-3 pb-3 grid sm:grid-cols-2 gap-1' }, allTopics.map((t, ti) => {
            const tOn = on && (topics.size === 0 || topics.has(t));
            return h('button', { class: 'flex items-start gap-2 text-left text-sm rounded-lg px-2 py-1.5 tap', onclick: () => {
              let set = sel.get(k);
              if (!set) { set = new Set(); sel.set(k, set); set.add(t); }
              else if (set.size === 0) { allTopics.forEach(x => x !== t && set.add(x)); }
              else if (set.has(t)) { set.delete(t); if (!set.size) sel.delete(k); }
              else { set.add(t); if (set.size === allTopics.length) set.clear(); }
              draw();
            } }, h('span', { class: `check flex-none ${tOn ? 'on' : ''}`, style: { width: '1.25rem', height: '1.25rem' } }, tOn ? icon('check', 'w-3 h-3') : null), h('span', { class: 'leading-snug' }, `${ci + 1}.${ti + 1} ${t}`));
          })) : null);
      }))));
  }

  async function bankFor() {
    const papers = await Promise.all([...index.dpps.map(d => getPaper('dpp', d.id).catch(() => null)), ...index.exams.map(e => getPaper('exam', e.id).catch(() => null))]);
    const s = selection();
    const seen = new Set();
    return papers.filter(Boolean).flatMap(p => p.questions).filter(q => {
      const m = s.find(x => x.subject === q.subject && x.chapter === q.chapter);
      if (!m) return false;
      const key = `${q.question}`.slice(0, 160);
      if (seen.has(key)) return false; seen.add(key);
      if (!m.topics.length) return true;
      const qt = (q.topic || '').toLowerCase();
      return m.topics.some(t => { const tt = t.toLowerCase(); return qt.includes(tt) || tt.includes(qt) || tt.split(/\W+/).filter(w => w.length > 4).some(w => qt.includes(w)); });
    });
  }

  // the papers this will make: one per day, each with its own date and an id nobody has used yet
  function plan() {
    const m = meta(), n = Math.max(1, form.count | 0), days = Math.min(7, Math.max(1, form.days | 0));
    const taken = [...index.dpps, ...index.exams].map(p => p.id);
    const list = [...Array(days)].map((_, i) => {
      const date = addDays(form.date, i);
      const id = form.id ? (days > 1 ? `${form.id}-d${i + 1}` : form.id) : m.id.replace(form.date, date);
      const d = { kind, id, title: days > 1 ? `${m.title} · Day ${i + 1}` : m.title, date, subject: m.subject, chapter: m.chapter, topic: m.topic, durationMinutes: duration(n) };
      if (kind === 'exam') { d.availableFrom = `${form.opens ? (days > 1 ? `${date}T${form.opens.slice(11) || '09:00'}` : form.opens) : `${date}T09:00`}:00+05:30`; if (form.instructions) d.instructions = form.instructions; }
      return d;
    });
    return uniqueIds(list, taken);
  }

  function promptText(base, bank) {
    const s = selection(), papers = plan(), n = Math.max(1, form.count | 0), mx = mix(n);
    const many = papers.length > 1, word = kind === 'exam' ? 'test' : 'DPP';
    const minTypes = n >= 15 ? 6 : n >= 10 ? 5 : 3;
    const [pyqWord, pyqPct] = PYQ[form.pyq] || PYQ.half;
    const used = bank.slice(0, 80).map(q => `  - ${q.question.replace(/\s+/g, ' ').slice(0, 90)}`);
    const req = [
      many ? `Create ${papers.length} separate ${word}s, one for each day below. Use the details exactly as given:` : `Create one ${word}. Use these details exactly:`,
      ...papers.map((p, i) => `${many ? `Day ${i + 1}: ` : ''}id "${p.id}", date "${p.date}", title "${p.title}"${p.availableFrom ? `, availableFrom "${p.availableFrom}"` : ''}`),
      `For ${many ? 'every paper' : 'the paper'}: kind "${kind}", subject "${papers[0].subject}", chapter "${papers[0].chapter}", topic "${papers[0].topic}", durationMinutes ${papers[0].durationMinutes}${papers[0].instructions ? `, instructions "${papers[0].instructions}"` : ''}.`,
      `${many ? 'Each paper has' : 'It has'} exactly ${n} questions: ${mx.Easy} Easy, ${mx.Medium} Medium, ${mx.Hard} Hard.`,
      `Cover ONLY the following. Spread the questions across all of them and pick topics at random, not in textbook order:`,
      ...s.map(x => `  • ${x.subject} › ${x.chapter}: ${x.topics.length ? x.topics.join('; ') : 'whole chapter (all NCERT topics)'}`),
      `Question variety (mandatory): use at least ${minTypes} different "type" values in ${many ? 'each paper' : 'the paper'}, mixed through the paper, never several of one type in a row.`,
      `Previous-year questions: ${pyqWord.toLowerCase()} (about ${pyqPct}%) of the questions should be real NEET / AIPMT previous-year questions on these topics, labelled with the exam and year. The rest are fresh NEET-style questions. Follow the PYQ and source rules exactly: never invent a year.`,
      many ? `No question may repeat across the days, and each day should cover a different mix of the topics.` : null,
      used.length ? `These questions are already in the app. Do NOT repeat them or near-copies of them:\n${used.join('\n')}` : null,
      form.extra.trim() ? `Extra instructions from the mentor (follow them):\n${form.extra.trim()}` : null,
      many ? `Return ONLY a JSON array of ${papers.length} paper objects in the day order above, starting with [ and ending with ]. Nothing else.` : `Return ONLY the JSON object, starting with { and ending with }. Nothing else.`,
    ].filter(Boolean).join('\n');
    return `${base.trim() || 'Return NEET question-paper JSON (see docs/AI_PROMPT.md).'}\n\n${req}\n`;
  }

  let promptBase = null;
  const loadBase = async () => (promptBase ??= await fetch('docs/AI_PROMPT.md', { cache: 'no-cache' }).then(r => r.text()).catch(() => ''));

  function drawDetails() {
    const s = selection();
    const m = meta();
    const n = Math.max(1, form.count | 0), mx = mix(n);
    const papers = s.length ? plan() : [];
    const inp = (key, props) => h('input', { class: 'input py-2', value: form[key], oninput: e => { form[key] = e.target.value; }, onchange: () => { if (['count', 'date', 'opens', 'days', 'id', 'title'].includes(key)) drawDetails(); }, ...props });
    const bankInfo = h('span', { class: 'text-[0.7rem] muted' }, 'checking the bank…');
    const shuffleBtn = h('button', { class: 'btn btn-ghost w-full', disabled: !s.length }, '🔀 Shuffle from my question bank');
    const aiBtn = h('button', { class: 'btn btn-primary w-full', disabled: !s.length }, '🤖 Copy AI prompt');
    const promptBox = h('textarea', { class: 'input mt-2 text-xs', rows: 12, spellcheck: 'false', style: { fontFamily: 'ui-monospace, monospace' } });
    let promptEdited = false;
    promptBox.addEventListener('input', () => { promptEdited = true; });
    const promptFold = h('details', { class: 'text-sm' }, h('summary', { class: 'cursor-pointer font-bold muted text-xs', onclick: async () => { if (!promptEdited) promptBox.value = promptText(await loadBase(), bank); } }, '✏️ See or edit the prompt before copying'), promptBox);
    let bank = [];
    if (s.length) bankFor().then(b => { bank = b; bankInfo.textContent = `${b.length} matching question(s) already in your DPPs/tests`; shuffleBtn.disabled = !b.length; }).catch(() => { bankInfo.textContent = ''; });
    else bankInfo.textContent = '';

    // step 4: paste the AI's answer here; it is filled in, checked and published by itself
    const paste = h('textarea', { class: 'input text-xs', rows: 6, spellcheck: 'false', placeholder: papers.length > 1 ? `Paste the AI's whole answer here (all ${papers.length} days).` : "Paste the AI's whole answer here." , style: { fontFamily: 'ui-monospace, monospace' } });
    const result = h('div', { class: 'mt-3' });
    let panel = null;
    const step4 = h('div', { class: `card card-pad fade-up ${sessionStorage.getItem('neet27:createStep4') ? '' : 'hidden'}` },
      h('h3', { class: 'font-extrabold' }, "4 · Paste the AI's answer"),
      h('p', { class: 'text-[0.7rem] muted mt-1 mb-2' }, 'The id, date, title and time come from step 2, so the AI only writes questions. It is checked at once and published by itself if all is well (you can stop it).'),
      paste, result);
    function checkPaste() {
      panel?.stop?.();
      if (!paste.value.trim()) { result.replaceChildren(); return; }
      let got;
      try { got = parsePasted(paste.value); }
      catch (e) { result.replaceChildren(h('p', { class: 'text-sm text-rose-300 font-bold' }, `✗ Not valid JSON: ${e.message}`), h('p', { class: 'text-xs muted mt-1' }, 'Ask the AI: "Return only the corrected JSON, nothing else."')); return; }
      const want = plan();
      let docs = got.map((d, i) => fillPaper(d, want[i] || { ...want.at(-1), id: `${want.at(-1).id}-${i + 1}`, date: addDays(want.at(-1).date, i - want.length + 1) }, true));
      docs = uniqueIds(docs, [...index.dpps, ...index.exams].map(p => p.id));
      const note = got.length !== want.length ? h('p', { class: 'text-xs text-amber-300 mb-2' }, `⚠️ You asked for ${want.length} paper(s) but the answer has ${got.length}. Each one gets the next day.`) : null;
      panel = reviewPanel(docs, { syllabus: syl, auto: true, onDone: () => { sessionStorage.removeItem('neet27:createStep4'); paste.value = ''; } });
      result.replaceChildren(...[note, panel].filter(Boolean));
      result.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    paste.addEventListener('paste', () => setTimeout(checkPaste, 50));
    paste.addEventListener('change', checkPaste);

    aiBtn.addEventListener('click', async () => {
      const text = promptEdited ? promptBox.value : promptText(await loadBase(), bank);
      try { await navigator.clipboard.writeText(text); toast('Prompt copied! Paste it into any AI, then paste its answer in step 4 below.', 'ok', 4500); }
      catch { promptFold.open = true; promptBox.value = text; promptBox.select(); toast('Copy the prompt from the box', '', 3000); }
      sessionStorage.setItem('neet27:createStep4', '1');
      step4.classList.remove('hidden');
      paste.focus({ preventScroll: true });
      step4.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    shuffleBtn.addEventListener('click', () => {
      const pool = shuffle(bank);
      const want = plan();
      const per = n, need = per * want.length;
      const pick = [];
      for (const d of ['Easy', 'Medium', 'Hard']) pick.push(...pool.filter(q => q.difficulty === d).slice(0, mx[d] * want.length));
      for (const q of pool) if (pick.length < need && !pick.includes(q)) pick.push(q);
      if (!pick.length) { toast('No matching questions yet. Use the AI prompt.', 'bad'); return; }
      const order = { Easy: 0, Medium: 1, Hard: 2 };
      const strip = ({ dppId, uid, ...q }) => q;
      const all = shuffle(pick);
      const docs = want.map((w, d) => {
        const qs = all.slice(d * per, d * per + per).sort((a, b) => order[a.difficulty] - order[b.difficulty]).map((q, i) => ({ ...strip(q), id: `q${i + 1}` }));
        return fillPaper({ questions: qs }, { ...w, durationMinutes: duration(qs.length) }, true);
      }).filter(d => d.questions.length);
      if (pick.length < need) toast(`Only ${pick.length} matching questions were found, so the papers are shorter.`, '', 4500);
      step4.classList.remove('hidden');
      paste.value = '';
      panel?.stop?.();
      panel = reviewPanel(docs, { syllabus: syl });
      result.replaceChildren(panel);
      step4.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    const daysTxt = papers.length > 1 ? `${papers.length} papers: ${niceDate(papers[0].date)} → ${niceDate(papers.at(-1).date)}` : '';
    details.replaceChildren(h('div', { class: 'card card-pad fade-up' },
      h('h3', { class: 'font-extrabold mb-3' }, '2 · Details'),
      h('div', { class: 'seg mb-3' }, h('button', { 'aria-pressed': String(kind === 'dpp'), onclick: () => { kind = 'dpp'; form.count = 15; drawDetails(); } }, '📝 DPP'), h('button', { 'aria-pressed': String(kind === 'exam'), onclick: () => { kind = 'exam'; form.count = Math.max(form.count, 45); drawDetails(); } }, '🏆 Test / Exam')),
      s.length ? h('div', { class: 'flex flex-wrap gap-1 mb-3' }, s.slice(0, 12).map(x => h('span', { class: 'chip chip-soft' }, `${x.subject[0]} · ${x.chapter}${x.topics.length ? ` (${x.topics.length})` : ''}`)), s.length > 12 ? h('span', { class: 'chip chip-soft' }, `+${s.length - 12} more`) : null) : h('p', { class: 'text-sm text-amber-300 mb-3' }, '← Tick at least one chapter or topic.'),
      h('div', { class: 'grid grid-cols-3 gap-2' },
        h('label', { class: 'text-xs font-bold muted' }, 'Questions', inp('count', { type: 'number', min: 1, max: 200 })),
        h('label', { class: 'text-xs font-bold muted' }, kind === 'exam' ? 'Tests' : 'Days', inp('days', { type: 'number', min: 1, max: 7, title: 'One paper per day, same unit, different questions' })),
        h('label', { class: 'text-xs font-bold muted' }, papers.length > 1 ? 'From' : 'Date', inp('date', { type: 'date' }))),
      kind === 'exam' ? h('label', { class: 'text-xs font-bold muted block mt-2' }, 'Opens at (IST)', inp('opens', { type: 'datetime-local' })) : null,
      h('p', { class: 'text-xs muted mt-2' }, `Mix ${mx.Easy} Easy · ${mx.Medium} Medium · ${mx.Hard} Hard · ${duration(n)} min${daysTxt ? ` · ${daysTxt}` : ''}`),
      h('div', { class: 'text-xs font-bold muted mt-3 mb-1' }, 'Previous-year questions (PYQs)'),
      h('div', { class: 'seg' }, Object.entries(PYQ).map(([k, [l, p]]) => h('button', { 'aria-pressed': String(form.pyq === k), onclick: () => { form.pyq = k; drawDetails(); } }, `${l} · ${p}%`))),
      h('label', { class: 'text-xs font-bold muted block mt-3' }, 'Your instructions for the AI (optional)',
        h('textarea', { class: 'input py-2 text-sm', rows: 2, placeholder: 'e.g. More numericals on significant figures. Include 2 diagram-based questions. Match NEET 2024 difficulty.', oninput: e => { form.extra = e.target.value; } }, form.extra)),
      h('details', { class: 'mt-3' }, h('summary', { class: 'cursor-pointer text-xs font-bold muted' }, 'Title and ID (filled in for you)'),
        h('label', { class: 'text-xs font-bold muted block mt-2' }, 'Title', inp('title', { placeholder: m.title })),
        h('label', { class: 'text-xs font-bold muted block mt-2' }, 'ID', inp('id', { placeholder: papers[0]?.id || m.id })),
        papers.length > 1 ? h('p', { class: 'text-[0.7rem] muted mt-1' }, `IDs: ${papers.map(p => p.id).join(', ')}`) : null),
      kind === 'exam' ? h('label', { class: 'text-xs font-bold muted block mt-2' }, 'Instructions for her (optional)', inp('instructions', { placeholder: 'e.g. Full syllabus mock. No calculator.' })) : null),
      h('div', { class: 'card card-pad fade-up space-y-2' },
        h('h3', { class: 'font-extrabold' }, '3 · Get the questions'),
        aiBtn, h('p', { class: 'text-[0.7rem] muted' }, 'Paste the prompt in ChatGPT, Claude or Gemini. It asks for every NEET question type, real PYQs with the exam year, and a source on each question, and lists the questions you already have so none repeat.'),
        promptFold,
        h('div', { class: 'border-t my-2', style: { borderColor: 'rgb(var(--line) / .08)' } }),
        shuffleBtn, bankInfo),
      step4);
  }

  function draw() { drawPicker(); drawDetails(); }
  draw();
}
