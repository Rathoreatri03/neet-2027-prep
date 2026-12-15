// Admin-only: publish files to the GitHub repo with a fine-grained token kept on the admin's device.
import { getConfig } from './config.js';

const TOKEN = 'neet27:ghToken';
export const ghToken = () => localStorage.getItem(TOKEN) || '';
export const setGhToken = t => (t ? localStorage.setItem(TOKEN, t.trim()) : localStorage.removeItem(TOKEN));
const repo = () => getConfig().github?.repo || 'Rathoreatri03/neet-2027-prep';
const branch = () => getConfig().github?.branch || 'main';

function b64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function api(path, opts = {}) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${repo()}${path ? `/${path}` : ''}`, { // no trailing slash: GitHub's CORS check 404s on it
      cache: 'no-store', // never reuse a cached copy (the app also reads these files in another format)
      ...opts,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${ghToken()}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
    });
  } catch (e) {
    // the browser never reached GitHub: usually an ad/privacy blocker, a work network, or no internet
    if (/invalid|header|ISO-8859/i.test(e.message)) throw new Error('The token has a stray character in it. Copy it again from GitHub and paste only the token.');
    throw new Error("Couldn't reach GitHub from this browser. Turn off ad-block or privacy extensions for this site (or try a private window or another browser), check the internet, then try again.");
  }
  if (r.status === 404) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `GitHub error ${r.status}`);
  return j;
}

/** Create or update one file. The site redeploys automatically (~1 min). */
export async function putFile(path, text, message) {
  if (!ghToken()) throw new Error('Add your GitHub token in Admin → Settings first.');
  const existing = await api(`contents/${path}?ref=${encodeURIComponent(branch())}`);
  return api(`contents/${path}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: b64(text), branch: branch(), ...(existing?.sha ? { sha: existing.sha } : {}) }),
  });
}

/** Delete one file (Admin → Papers → Delete). The site redeploys and the index is rebuilt automatically. */
export async function deleteFile(path, message) {
  if (!ghToken()) throw new Error('Add your GitHub token in Settings first.');
  const existing = await api(`contents/${path}?ref=${encodeURIComponent(branch())}`);
  if (!existing?.sha) return null;
  return api(`contents/${path}`, { method: 'DELETE', body: JSON.stringify({ message, sha: existing.sha, branch: branch() }) });
}

export async function checkToken() {
  const j = await api('');
  if (!j) throw new Error('Repository not found for this token.');
  if (!j.permissions?.push) throw new Error('Token cannot write to this repo (needs Contents: Read and write).');
  return j.full_name;
}

export const repoUrl = () => `https://github.com/${repo()}`;
export const editUrl = path => `https://github.com/${repo()}/edit/${branch()}/${path}`;

/** Read a file's current text straight from the repo (so we never overwrite a newer version). */
export async function getFile(path) {
  if (!ghToken()) throw new Error('Add your GitHub token in Settings first.');
  const j = await api(`contents/${path}?ref=${encodeURIComponent(branch())}`);
  if (!j) return null;
  if (typeof j.content !== 'string' || (j.encoding && j.encoding !== 'base64')) { // large file or unexpected answer: ask for the raw text
    const r = await fetch(`https://api.github.com/repos/${repo()}/contents/${path}?ref=${encodeURIComponent(branch())}`, { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw+json', Authorization: `Bearer ${ghToken()}` } });
    if (!r.ok) throw new Error(`GitHub error ${r.status}`);
    return r.text();
  }
  const bin = atob(j.content.replace(/\n/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

/** File names in a repo folder (admin). */
export async function listDir(path) {
  if (!ghToken()) throw new Error('Add your GitHub token in Settings first.');
  const j = await api(`contents/${path}?ref=${encodeURIComponent(branch())}`);
  return Array.isArray(j) ? j.map(f => f.name) : [];
}
