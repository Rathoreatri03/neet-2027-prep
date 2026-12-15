// Admin → Create: tick chapters/topics (up to the whole syllabus), then either
//  (A) copy a ready AI prompt for brand-new questions, or
//  (B) shuffle questions already in the bank into a new DPP / test.
import { h, icon, toast, localDate, shuffle, tabs, stagger } from '../ui.js';
import { getIndex, getSyllabus, getPaper } from '../api.js';

const SUBJECTS = ['Physics', 'Chemistry', 'Biology'];
const sel = new Map();           // 'Subject::Chapter' -> Set(topics); empty set = whole chapter
let kind = 'dpp';
let subjTab = 'Physics';
const form = { count: 15, date: localDate(), opens: '', title: '', id: '', instructions: '' };
let expanded = null;

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const mix = n => { const e = Math.round(n * 0.33), hd = Math.round(n * 0.27); return { Easy: e, Medium: n - e - hd, Hard: hd }; };
const duration = n => Math.max(5, Math.ceil(n * (kind === 'exam' ? 1 : 1.3)));
export const UPLOAD_DRAFT = 'neet27:uploadDraft';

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
  const right = h('div', { class: 'space-y-4 lg:col-span-2 lg:sticky lg:top-6' });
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

  function drawDetails() {
    const s = selection();
    const m = meta();
    const n = Math.max(1, form.count | 0), mx = mix(n);
    const inp = (key, props) => h('input', { class: 'input py-2', value: form[key], oninput: e => { form[key] = e.target.value; }, onchange: () => { if (['count', 'date', 'opens'].includes(key)) drawDetails(); }, ...props });
    const bankInfo = h('span', { class: 'text-[0.7rem] muted' }, 'checking the bank…');
    const shuffleBtn = h('button', { class: 'btn btn-ghost w-full', disabled: !s.length }, '🔀 Shuffle from my question bank');
    const aiBtn = h('button', { class: 'btn btn-primary w-full', disabled: !s.length }, '🤖 Copy AI prompt');
    let bank = [];
    if (s.length) bankFor().then(b => { bank = b; bankInfo.textContent = `${b.length} matching question(s) already in your DPPs/tests`; shuffleBtn.disabled = !b.length; }).catch(() => { bankInfo.textContent = ''; });
    else bankInfo.textContent = '';

    aiBtn.addEventListener('click', async () => {
      let base = '';
      try { base = await (await fetch('docs/AI_PROMPT.md', { cache: 'no-cache' })).text(); } catch {}
      const used = bank.slice(0, 40).map(q => `  - ${q.question.replace(/\s+/g, ' ').slice(0, 110)}`);
      const req = [
        `Create a ${kind === 'exam' ? 'TEST (kind "exam")' : 'DPP (kind "dpp")'} with exactly these settings:`,
        `- id: "${m.id}"`, `- kind: "${kind}"`, `- title: "${m.title}"`, `- date: "${form.date}"`,
        kind === 'exam' ? `- availableFrom: "${(form.opens || form.date + 'T09:00')}:00+05:30"` : null,
        kind === 'exam' && form.instructions ? `- instructions: "${form.instructions}"` : null,
        `- durationMinutes: ${duration(n)}`, `- subject: "${m.subject}"`, `- chapter: "${m.chapter}"`, `- topic: "${m.topic}"`,
        `- Exactly ${n} questions: ${mx.Easy} Easy, ${mx.Medium} Medium, ${mx.Hard} Hard.`,
        `- Cover ONLY the following (spread questions evenly across them):`,
        ...s.map(x => `  • ${x.subject} › ${x.chapter}: ${x.topics.length ? x.topics.join('; ') : 'whole chapter (all NCERT topics)'}`),
        used.length ? `- These questions already exist. Do NOT repeat them; write fresh ones:\n${used.join('\n')}` : null,
        `Return only the JSON object.`,
      ].filter(Boolean).join('\n');
      const text = `${base.trim() || 'Return one NEET question-paper JSON object (see docs/AI_PROMPT.md).'}\n\n${req}\n`;
      try { await navigator.clipboard.writeText(text); toast('Prompt copied! Paste it in any AI, then paste its JSON in Upload.', 'ok', 4500); }
      catch { const ta = h('textarea', { class: 'input mt-2', rows: 8, readonly: true }, text); aiBtn.after(ta); ta.select(); toast('Copy the prompt from the box', '', 3000); }
      goUpload.classList.remove('hidden');
    });

    shuffleBtn.addEventListener('click', () => {
      const pool = shuffle(bank);
      const pick = [];
      for (const d of ['Easy', 'Medium', 'Hard']) pick.push(...pool.filter(q => q.difficulty === d).slice(0, mx[d]));
      for (const q of pool) if (pick.length < n && !pick.includes(q)) pick.push(q);
      if (!pick.length) { toast('No matching questions yet. Use the AI prompt.', 'bad'); return; }
      const order = { Easy: 0, Medium: 1, Hard: 2 };
      const questions = shuffle(pick).sort((a, b) => order[a.difficulty] - order[b.difficulty]).map((q, i) => ({
        id: `q${i + 1}`, subject: q.subject, chapter: q.chapter, topic: q.topic, difficulty: q.difficulty, question: q.question, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation,
      }));
      const doc = { id: m.id, kind, title: m.title, date: form.date, subject: m.subject, chapter: m.chapter, topic: m.topic, durationMinutes: duration(questions.length) };
      if (kind === 'exam') { doc.availableFrom = `${form.opens || form.date + 'T09:00'}:00+05:30`; if (form.instructions) doc.instructions = form.instructions; }
      doc.questions = questions;
      if (questions.length < n) toast(`Only ${questions.length} matching questions were found. Using all of them.`, '', 4000);
      sessionStorage.setItem(UPLOAD_DRAFT, JSON.stringify(doc, null, 2));
      location.hash = '#/admin/upload';
    });

    const goUpload = h('a', { href: '#/admin/upload', class: 'btn btn-ghost w-full hidden' }, icon('upload', 'w-4 h-4'), 'Next: paste the AI result →');
    details.replaceChildren(h('div', { class: 'card card-pad fade-up' },
      h('h3', { class: 'font-extrabold mb-3' }, '2 · Details'),
      h('div', { class: 'seg mb-3' }, h('button', { 'aria-pressed': String(kind === 'dpp'), onclick: () => { kind = 'dpp'; form.count = 15; drawDetails(); } }, '📝 DPP'), h('button', { 'aria-pressed': String(kind === 'exam'), onclick: () => { kind = 'exam'; form.count = Math.max(form.count, 45); drawDetails(); } }, '🏆 Test / Exam')),
      s.length ? h('div', { class: 'flex flex-wrap gap-1 mb-3' }, s.slice(0, 12).map(x => h('span', { class: 'chip chip-soft' }, `${x.subject[0]} · ${x.chapter}${x.topics.length ? ` (${x.topics.length})` : ''}`)), s.length > 12 ? h('span', { class: 'chip chip-soft' }, `+${s.length - 12} more`) : null) : h('p', { class: 'text-sm text-amber-300 mb-3' }, '← Tick at least one chapter or topic.'),
      h('div', { class: 'grid grid-cols-2 gap-2' },
        h('label', { class: 'text-xs font-bold muted' }, 'Questions', inp('count', { type: 'number', min: 1, max: 200 })),
        h('label', { class: 'text-xs font-bold muted' }, 'Date', inp('date', { type: 'date' }))),
      kind === 'exam' ? h('label', { class: 'text-xs font-bold muted block mt-2' }, 'Opens at (IST)', inp('opens', { type: 'datetime-local' })) : null,
      h('p', { class: 'text-xs muted mt-2' }, `Mix ${mx.Easy} Easy · ${mx.Medium} Medium · ${mx.Hard} Hard · ${duration(n)} min`),
      h('label', { class: 'text-xs font-bold muted block mt-2' }, 'Title (optional)', inp('title', { placeholder: m.title })),
      h('label', { class: 'text-xs font-bold muted block mt-2' }, 'ID (optional)', inp('id', { placeholder: m.id })),
      kind === 'exam' ? h('label', { class: 'text-xs font-bold muted block mt-2' }, 'Instructions (optional)', inp('instructions', { placeholder: 'e.g. Full syllabus mock. No calculator.' })) : null),
      h('div', { class: 'card card-pad fade-up space-y-2' },
        h('h3', { class: 'font-extrabold' }, '3 · Get the questions'),
        aiBtn, h('p', { class: 'text-[0.7rem] muted' }, 'New questions: paste the prompt in ChatGPT, Claude or Gemini. It already lists questions you have, so they are not repeated.'),
        goUpload,
        h('div', { class: 'border-t border-white/5 my-2' }),
        shuffleBtn, bankInfo));
  }

  function draw() { drawPicker(); drawDetails(); }
  draw();
}
