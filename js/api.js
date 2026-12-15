// Loads the static data served from /data.
const cache = new Map();

async function getJSON(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url, { cache: 'no-cache' }).then(r => {
    if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
    return r.json();
  });
  cache.set(url, p);
  p.catch(() => cache.delete(url));
  return p;
}

export async function getIndex() {
  const i = await getJSON('data/index.json');
  return { dpps: i.dpps || [], exams: i.exams || [] };
}
export const getSyllabus = () => getJSON('data/syllabus.json');

/** kind: 'dpp' | 'exam' */
export async function getPaper(kind, id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Bad id');
  const doc = await getJSON(`data/${kind === 'exam' ? 'exams' : 'dpps'}/${id}.json`);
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
