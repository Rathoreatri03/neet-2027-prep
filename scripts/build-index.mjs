#!/usr/bin/env node
// Validates every DPP in data/dpps/*.json and regenerates data/index.json.
// Usage: node scripts/build-index.mjs          (validate + write index)
//        node scripts/build-index.mjs --check  (validate only; fail if index.json is stale)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dppDir = join(root, 'data', 'dpps');
const syllabus = JSON.parse(readFileSync(join(root, 'data', 'syllabus.json'), 'utf8'));
const SUBJECTS = ['Physics', 'Chemistry', 'Biology'];
const DIFFS = ['Easy', 'Medium', 'Hard'];
const chapterSet = Object.fromEntries(SUBJECTS.map(s => [s, new Set(syllabus.subjects[s].map(c => c.name))]));

const errors = [];
const warnings = [];
const err = (f, m) => errors.push(`${f}: ${m}`);
const warn = (f, m) => warnings.push(`${f}: ${m}`);

// Count unescaped $ signs; an odd count means broken LaTeX delimiters.
const dollarsBalanced = s => ((s.replace(/\\\$/g, '').match(/\$/g) || []).length % 2) === 0;

const entries = [];
const seenIds = new Set();
for (const file of readdirSync(dppDir).filter(f => f.endsWith('.json')).sort()) {
  let dpp;
  try { dpp = JSON.parse(readFileSync(join(dppDir, file), 'utf8')); }
  catch (e) { err(file, `invalid JSON – ${e.message}`); continue; }

  const id = file.replace(/\.json$/, '');
  if (dpp.id !== id) err(file, `"id" must equal the file name ("${id}")`);
  if (!/^[a-z0-9-]+$/.test(id)) err(file, 'file name must be lowercase letters, digits and dashes only');
  if (seenIds.has(id)) err(file, 'duplicate id');
  seenIds.add(id);
  for (const k of ['title', 'date', 'subject', 'chapter', 'topic']) if (typeof dpp[k] !== 'string' || !dpp[k].trim()) err(file, `missing "${k}"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dpp.date || '')) err(file, '"date" must be YYYY-MM-DD');
  if (!['Mixed', ...SUBJECTS].includes(dpp.subject)) err(file, `"subject" must be Mixed/Physics/Chemistry/Biology`);
  if (dpp.durationMinutes != null && !(Number.isFinite(dpp.durationMinutes) && dpp.durationMinutes > 0)) err(file, '"durationMinutes" must be a positive number');
  if (!Array.isArray(dpp.questions) || dpp.questions.length === 0) { err(file, 'needs a non-empty "questions" array'); continue; }

  const qIds = new Set();
  const answerSpread = [0, 0, 0, 0];
  dpp.questions.forEach((q, i) => {
    const where = `${file} › Q${i + 1} (${q.id ?? 'no id'})`;
    if (typeof q.id !== 'string' || !q.id) err(where, 'missing "id"');
    if (qIds.has(q.id)) err(where, 'duplicate question id');
    qIds.add(q.id);
    if (!SUBJECTS.includes(q.subject)) err(where, `bad subject "${q.subject}"`);
    else if (!chapterSet[q.subject].has(q.chapter)) warn(where, `chapter "${q.chapter}" is not in data/syllabus.json for ${q.subject}`);
    if (!q.topic) err(where, 'missing "topic"');
    if (!DIFFS.includes(q.difficulty)) err(where, `difficulty must be Easy/Medium/Hard`);
    if (typeof q.question !== 'string' || q.question.length < 5) err(where, 'missing "question"');
    if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some(o => typeof o !== 'string' || !o.trim())) err(where, 'needs exactly 4 non-empty options');
    else if (new Set(q.options.map(o => o.trim())).size !== 4) err(where, 'options must be distinct');
    if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex > 3) err(where, 'correctIndex must be 0–3');
    else answerSpread[q.correctIndex]++;
    if (typeof q.explanation !== 'string' || q.explanation.length < 20) err(where, 'explanation is missing or too short');
    for (const [k, v] of [['question', q.question], ['explanation', q.explanation], ...(q.options || []).map((o, j) => [`option ${j + 1}`, o])]) {
      if (typeof v === 'string' && !dollarsBalanced(v)) err(where, `unbalanced $ in ${k}`);
    }
  });
  if (dpp.questions.length >= 8 && answerSpread.some(n => n === 0)) warn(file, `answer key never uses some option (spread A–D: ${answerSpread.join('/')})`);

  const count = k => dpp.questions.filter(q => q.difficulty === k).length;
  entries.push({
    id,
    title: dpp.title,
    date: dpp.date,
    subject: dpp.subject,
    subjects: [...new Set(dpp.questions.map(q => q.subject))],
    chapter: dpp.chapter,
    chapters: [...new Set(dpp.questions.map(q => q.chapter))],
    topic: dpp.topic,
    questionCount: dpp.questions.length,
    durationMinutes: dpp.durationMinutes ?? Math.ceil(dpp.questions.length * 1.5),
    difficulty: { Easy: count('Easy'), Medium: count('Medium'), Hard: count('Hard') },
  });
}

entries.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
const index = { generatedAt: new Date().toISOString().slice(0, 10), total: entries.length, dpps: entries };

for (const w of warnings) console.warn('⚠️  ' + w);
if (errors.length) {
  for (const e of errors) console.error('❌ ' + e);
  console.error(`\n${errors.length} error(s). index.json was NOT written.`);
  process.exit(1);
}

const indexPath = join(root, 'data', 'index.json');
const strip = o => JSON.stringify({ ...o, generatedAt: undefined });
if (process.argv.includes('--check')) {
  let current = null;
  try { current = JSON.parse(readFileSync(indexPath, 'utf8')); } catch {}
  if (!current || strip(current) !== strip(index)) {
    console.error('❌ data/index.json is out of date. Run: node scripts/build-index.mjs');
    process.exit(1);
  }
  console.log(`✅ ${entries.length} DPP(s) valid, index up to date.`);
} else {
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');
  console.log(`✅ ${entries.length} DPP(s) valid → data/index.json written (${entries.reduce((n, e) => n + e.questionCount, 0)} questions).`);
}
