// Read config and papers straight from the GitHub repo (seconds after the admin publishes), instead of waiting
// 1–2 minutes for the site to rebuild. Falls back to the site's own copy if GitHub is slow, blocked or rate-limited.
// Unchanged files cost nothing: the browser re-asks with an ETag and GitHub answers 304 (not counted in its limit).
let repo = 'Rathoreatri03/neet-2027-prep', branch = 'main', offUntil = 0;
export function setRepo(r, b) { if (/^[\w.-]+\/[\w.-]+$/.test(r || '')) repo = r; if (/^[\w./-]+$/.test(b || '')) branch = b; }

export async function fetchFresh(path) {
  if (Date.now() > offUntil && location.protocol === 'https:') {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}&view=raw`, { cache: 'no-cache', signal: ctl.signal, headers: { Accept: 'application/vnd.github.raw+json' } });
      if (r.ok) return await r.json();
      if (r.status === 403 || r.status === 429) offUntil = Date.now() + 15 * 60000; // over GitHub's free limit: use the site for a while
    } catch { offUntil = Date.now() + 3 * 60000; }
    finally { clearTimeout(t); }
  }
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
  return r.json();
}
