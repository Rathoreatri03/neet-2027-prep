// Loads the static DPP data served from /data.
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

export const getIndex = () => getJSON('data/index.json').then(i => i.dpps || []);
export const getSyllabus = () => getJSON('data/syllabus.json');

export async function getDpp(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Bad DPP id');
  const dpp = await getJSON(`data/dpps/${id}.json`);
  dpp.questions.forEach(q => { q.dppId = id; q.uid = `${id}::${q.id}`; });
  return dpp;
}

/** Every question from every DPP (for the vault and custom practice). */
export async function getAllQuestions() {
  const index = await getIndex();
  const dpps = await Promise.all(index.map(d => getDpp(d.id).catch(() => null)));
  return dpps.filter(Boolean).flatMap(d => d.questions.map(q => ({ ...q, dppTitle: d.title, dppDate: d.date })));
}
