// Optional cloud sync to a Google Apps Script web app (see backend/apps-script.gs + docs/ADMIN_GUIDE.md).
// The student's device pushes attempts / study time / logins / task ticks; the admin dashboard reads them.
import { getConfig } from './config.js';

const OUTBOX = uid => `neet27:outbox:v1:${uid}`;
let timer = null;
let uidRef = null;

export const syncUrl = () => (getConfig().sync?.url || '').trim();
export const syncEnabled = () => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(syncUrl());

export function startSync(uid) {
  uidRef = uid;
  window.addEventListener('online', () => flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  setTimeout(flush, 3000);
}

export function enqueue(type, id, data) {
  if (!uidRef) return;
  const key = OUTBOX(uidRef);
  let box = [];
  try { box = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
  // keep only the latest snapshot for "replaceable" items (usage per day, tasks per day)
  if (type !== 'attempt' && type !== 'login') box = box.filter(x => !(x.type === type && x.id === id));
  box.push({ type, id: String(id || ''), data, t: Date.now() });
  try { localStorage.setItem(key, JSON.stringify(box.slice(-200))); } catch {}
  clearTimeout(timer);
  timer = setTimeout(flush, type === 'attempt' ? 500 : 15000);
}

let flushing = false;
export async function flush() {
  if (!uidRef || flushing || !syncEnabled() || !navigator.onLine) return;
  const key = OUTBOX(uidRef);
  let box = [];
  try { box = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
  if (!box.length) return;
  flushing = true;
  const batch = box.slice(0, 20);
  try {
    const r = await fetch(syncUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'write', user: uidRef, items: batch }) });
    const j = await r.json();
    if (j.ok) {
      let now = [];
      try { now = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
      const sent = new Set(batch.map(b => b.t + b.type + b.id));
      localStorage.setItem(key, JSON.stringify(now.filter(b => !sent.has(b.t + b.type + b.id))));
      if (box.length > batch.length) setTimeout(flush, 500);
    }
  } catch { /* offline or not deployed: retry later */ }
  finally { flushing = false; }
}

export const pending = uid => { try { return JSON.parse(localStorage.getItem(OUTBOX(uid)) || '[]').length; } catch { return 0; } };

/** Admin: read all synced rows. */
export async function readAll(key) {
  const r = await fetch(syncUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'read', key }) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error === 'unauthorized' ? 'Sync key rejected. Check ADMIN_KEY_SHA256 in the Apps Script.' : (j.error || 'Sync read failed'));
  return j.rows || [];
}
