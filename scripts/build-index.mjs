#!/usr/bin/env node
// Validates every paper in data/dpps/*.json and data/exams/*.json and regenerates data/index.json.
// Usage: node scripts/build-index.mjs          (validate + write index)
//        node scripts/build-index.mjs --check  (validate only; fail if index.json is stale)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePaper, indexEntry } from '../js/validate.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const syllabus = JSON.parse(readFileSync(join(root, 'data', 'syllabus.json'), 'utf8'));
const errors = [], warnings = [];
const out = { dpp: [], exam: [] };
const seen = new Set();

for (const folder of ['dpps', 'exams']) {
  const dir = join(root, 'data', folder);
  if (!existsSync(dir)) continue;
  for (const file of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const where = `data/${folder}/${file}`;
    let doc;
    try { doc = JSON.parse(readFileSync(join(dir, file), 'utf8')); }
    catch (e) { errors.push(`${where}: invalid JSON – ${e.message}`); continue; }
    const v = validatePaper(doc, syllabus);
    v.errors.forEach(m => errors.push(`${where}: ${m}`));
    v.warnings.forEach(m => warnings.push(`${where}: ${m}`));
    if (doc.id !== file.replace(/\.json$/, '')) errors.push(`${where}: "id" must equal the file name`);
    if ((folder === 'exams') !== (v.kind === 'exam')) errors.push(`${where}: exams go in data/exams with "kind": "exam"; DPPs go in data/dpps`);
    if (seen.has(doc.id)) errors.push(`${where}: duplicate id "${doc.id}"`);
    seen.add(doc.id);
    if (!v.errors.length) out[v.kind].push(indexEntry(doc));
  }
}

const byDate = (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);
out.dpp.sort(byDate); out.exam.sort(byDate);
const index = { generatedAt: new Date().toISOString().slice(0, 10), total: out.dpp.length + out.exam.length, dpps: out.dpp, exams: out.exam };

for (const w of warnings) console.warn('⚠️  ' + w);
if (errors.length) {
  for (const e of errors) console.error('❌ ' + e);
  console.error(`\n${errors.length} error(s). index.json was NOT written.`);
  process.exit(1);
}

const indexPath = join(root, 'data', 'index.json');
const strip = o => JSON.stringify({ ...o, generatedAt: undefined });
const qCount = [...out.dpp, ...out.exam].reduce((n, e) => n + e.questionCount, 0);
if (process.argv.includes('--check')) {
  let current = null;
  try { current = JSON.parse(readFileSync(indexPath, 'utf8')); } catch {}
  if (!current || strip(current) !== strip(index)) { console.error('❌ data/index.json is out of date. Run: node scripts/build-index.mjs'); process.exit(1); }
  console.log(`✅ ${out.dpp.length} DPP(s) + ${out.exam.length} exam(s) valid, index up to date.`);
} else {
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');
  console.log(`✅ ${out.dpp.length} DPP(s) + ${out.exam.length} exam(s) valid → data/index.json (${qCount} questions).`);
}
