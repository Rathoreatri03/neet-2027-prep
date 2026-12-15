// Loads the static data served from /data.
import { getConfig, canSee } from './config.js';
import { session } from './auth.js';
import { fetchFresh } from './fresh.js';
const cache = new Map();   // url -> { p, at }

/** ttl in ms: the index is re-checked so newly published DPPs/exams appear without a reload. */
async function getJSON(url, ttl = Infinity) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  // papers and the index come straight from the repo (live seconds after publishing); the big syllabus from the site
  const p = /^data\/(index\.json|dpps\/|exams\/)/.test(url) ? fetchFresh(url) : fetch(url, { cache: 'no-cache' }).then(r => {
    if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
    return r.json();
  });
  cache.set(url, { p, at: Date.now() });
  p.catch(() => cache.delete(url));
  return p;
}
export function clearDataCache() { cache.clear(); }

/** All papers for the admin; for a student only the ones assigned to them (Admin → Papers). */
export async function getIndex() {
  const i = await getJSON('data/index.json', 30000);
  const out = { dpps: i.dpps || [], exams: i.exams || [] };
  const me = session();
  if (!me || me.role === 'admin' || me.open) return out;
  const c = getConfig();
  return { dpps: out.dpps.filter(p => canSee(p.id, me.uid, c)), exams: out.exams.filter(p => canSee(p.id, me.uid, c)) };
}
export const getSyllabus = () => getJSON('data/syllabus.json');

/** kind: 'dpp' | 'exam' */
export async function getPaper(kind, id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Bad id');
  const doc = await getJSON(`data/${kind === 'exam' ? 'exams' : 'dpps'}/${id}.json`, 30000);
  doc.questions.forEach(q => { q.dppId = id; q.uid = `${id}::${q.id}`; });
  return doc;
}
export const getDpp = id => getPaper('dpp', id);

/** Every question from every DPP and exam that is open now (for the vault and custom practice). */
export async function getAllQuestions() {
  const { dpps, exams } = await getIndex();
  const now = Date.now();
  const list = [...dpps.map(d => ['dpp', d]), ...exams.filter(e => Date.parse(e.availableFrom) <= now).map(e => ['exam', e])];
  const docs = await Promise.all(list.map(([k, d]) => getPaper(k, d.id).catch(() => null)));
  return docs.filter(Boolean).flatMap(d => d.questions.map(q => ({ ...q, dppTitle: d.title, dppDate: d.date })));
}

export const isOpen = exam => Date.parse(exam.availableFrom || exam.date) <= Date.now();

/** Late-start grace added to an exam window: 10% of its length, between 5 and 15 minutes. */
export const startGraceMin = minutes => Math.min(15, Math.max(5, Math.round((minutes || 0) * 0.1)));

/**
 * An exam's live window: from availableFrom until availableFrom + durationMinutes + start grace.
 *  upcoming → not open yet · live → time-bound (start inside the window; the clock stops at `ends`)
 *  practice → the window has closed; she can still take it any time, saved as practice.
 */
export function examWindow(exam, now = Date.now()) {
  const opens = Date.parse(exam.availableFrom || exam.date);
  const minutes = exam.durationMinutes || 0;
  const grace = startGraceMin(minutes);
  const ends = opens + (minutes + grace) * 60000;
  const phase = isNaN(opens) || !minutes ? (opens > now ? 'upcoming' : 'practice') : now < opens ? 'upcoming' : now < ends ? 'live' : 'practice';
  return { opens, ends, grace, minutes, phase, leftSec: Math.max(0, Math.floor((ends - now) / 1000)) };
}
