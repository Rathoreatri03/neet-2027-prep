// Shared validator for DPP / exam JSON. Used by the browser (Admin → Upload) and by scripts/build-index.mjs.
export const SUBJECTS = ['Physics', 'Chemistry', 'Biology'];
export const DIFFS = ['Easy', 'Medium', 'Hard'];
export const TYPES = ['concept', 'numerical', 'assertion-reason', 'statements', 'multi-statement', 'match', 'sequence', 'graph-table', 'diagram', 'ncert-line', 'exception', 'case-based'];

const isStr = v => typeof v === 'string' && v.trim().length > 0;
// Odd number of unescaped $ → broken LaTeX.
const dollarsOk = s => ((s.replace(/\\\$/g, '').match(/\$/g) || []).length % 2) === 0;

/**
 * @param {object} doc     parsed JSON
 * @param {object} syllabus data/syllabus.json
 * @returns {{errors: string[], warnings: string[], kind: 'dpp'|'exam'}}
 */
export function validatePaper(doc, syllabus) {
  const errors = [], warnings = [];
  const E = m => errors.push(m), W = m => warnings.push(m);
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { errors: ['Top level must be a JSON object { ... }'], warnings, kind: 'dpp' };
  const kind = doc.kind === 'exam' ? 'exam' : 'dpp';
  const chapterSet = Object.fromEntries(SUBJECTS.map(s => [s, new Set((syllabus?.subjects?.[s] || []).map(c => c.name))]));

  if (!/^[a-z0-9-]{3,60}$/.test(doc.id || '')) E('"id" must be 3–60 chars: lowercase letters, digits, dashes (e.g. "2026-12-16-phy-laws-of-motion")');
  for (const k of ['title', 'date', 'subject', 'chapter', 'topic']) if (!isStr(doc[k])) E(`missing "${k}"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(doc.date || '')) E('"date" must be YYYY-MM-DD');
  if (!['Mixed', ...SUBJECTS].includes(doc.subject)) E('"subject" must be Mixed, Physics, Chemistry or Biology');
  if (doc.durationMinutes != null && !(Number.isFinite(doc.durationMinutes) && doc.durationMinutes > 0 && doc.durationMinutes <= 400)) E('"durationMinutes" must be a number between 1 and 400');
  if (doc.availableFrom != null && isNaN(Date.parse(doc.availableFrom))) E('"availableFrom" must be an ISO date-time like 2026-12-20T09:00:00+05:30');
  if (doc.syllabus != null && !Array.isArray(doc.syllabus)) E('"syllabus" must be an array');
  if (!Array.isArray(doc.questions) || !doc.questions.length) { E('needs a non-empty "questions" array'); return { errors, warnings, kind }; }
  if (doc.questions.length > 200) E('at most 200 questions per file');

  const ids = new Set();
  const spread = [0, 0, 0, 0];
  doc.questions.forEach((q, i) => {
    const at = `Q${i + 1}${q && q.id ? ` (${q.id})` : ''}`;
    if (!q || typeof q !== 'object') { E(`${at}: not an object`); return; }
    if (!isStr(q.id)) E(`${at}: missing "id"`);
    else if (ids.has(q.id)) E(`${at}: duplicate id`);
    ids.add(q.id);
    if (!SUBJECTS.includes(q.subject)) E(`${at}: subject must be Physics, Chemistry or Biology`);
    else if (!chapterSet[q.subject].has(q.chapter)) W(`${at}: chapter "${q.chapter}" is not in the ${q.subject} syllabus list`);
    if (!isStr(q.topic)) E(`${at}: missing "topic"`);
    if (!DIFFS.includes(q.difficulty)) E(`${at}: difficulty must be Easy, Medium or Hard`);
    if (!isStr(q.question) || q.question.length < 5) E(`${at}: missing "question"`);
    if (!Array.isArray(q.options) || q.options.length !== 4 || !q.options.every(isStr)) E(`${at}: needs exactly 4 non-empty options`);
    else if (new Set(q.options.map(o => o.trim())).size !== 4) E(`${at}: options must all be different`);
    if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex > 3) E(`${at}: correctIndex must be 0, 1, 2 or 3`);
    else spread[q.correctIndex]++;
    if (!isStr(q.explanation) || q.explanation.length < 20) E(`${at}: explanation missing or too short`);
    if (q.type != null && !TYPES.includes(q.type)) W(`${at}: unknown type "${q.type}" (use one of ${TYPES.join(', ')})`);
    if (q.source != null && typeof q.source !== 'string') E(`${at}: "source" must be text, e.g. "NEET 2021" or "NCERT Exemplar"`);
    if (q.year != null && !(Number.isInteger(q.year) && q.year >= 1988 && q.year <= new Date().getFullYear())) E(`${at}: "year" must be a past exam year like 2019`);
    if (q.pyq === true && !q.year) W(`${at}: marked as a PYQ but has no "year"`);
    for (const [k, v] of [['question', q.question], ['explanation', q.explanation], ...(Array.isArray(q.options) ? q.options : []).map((o, j) => [`option ${'ABCD'[j]}`, o])]) {
      if (typeof v === 'string' && !dollarsOk(v)) E(`${at}: unbalanced $ in ${k}`);
    }
  });
  const noSrc = doc.questions.filter(q => q && !q.source).length;
  if (noSrc) W(`${noSrc} question(s) have no "source" (e.g. "NEET 2021", "NCERT Exemplar", "Practice")`);
  if (doc.questions.length >= 10 && new Set(doc.questions.map(q => q?.type).filter(Boolean)).size < 4) W('little variety: fewer than 4 question types');
  if (doc.questions.length >= 8 && spread.some(n => n === 0)) W(`answer key never uses some option (A/B/C/D = ${spread.join('/')})`);
  return { errors, warnings, kind };
}

/** The manifest entry stored in data/index.json for a paper. */
export function indexEntry(doc) {
  const qs = doc.questions;
  const count = k => qs.filter(q => q.difficulty === k).length;
  const entry = {
    id: doc.id,
    kind: doc.kind === 'exam' ? 'exam' : 'dpp',
    title: doc.title,
    date: doc.date,
    subject: doc.subject,
    subjects: [...new Set(qs.map(q => q.subject))],
    chapter: doc.chapter,
    chapters: [...new Set(qs.map(q => q.chapter))],
    topic: doc.topic,
    questionCount: qs.length,
    durationMinutes: doc.durationMinutes || Math.ceil(qs.length * (doc.kind === 'exam' ? 1.2 : 1.5)),
    difficulty: { Easy: count('Easy'), Medium: count('Medium'), Hard: count('Hard') },
  };
  if (doc.kind === 'exam') {
    entry.availableFrom = doc.availableFrom || `${doc.date}T00:00:00`;
    entry.instructions = doc.instructions || '';
    entry.syllabus = Array.isArray(doc.syllabus) && doc.syllabus.length
      ? doc.syllabus
      : entry.chapters.map(ch => ({ subject: qs.find(q => q.chapter === ch).subject, chapter: ch, topics: [...new Set(qs.filter(q => q.chapter === ch).map(q => q.topic))] }));
  }
  return entry;
}
