// Cloud sync to a Google Apps Script web app + Google Sheet (see backend/apps-script.gs, Controls → Cloud sync).
// Her device saves everything locally first (instant, works offline), then pushes each event to the sheet
// within about a second. The admin dashboard reads the sheet live.
import { getConfig } from './config.js';
import { pbkdf2, sha256 } from './auth.js';

const OUTBOX = uid => `neet27:outbox:v1:${uid}`;
const LAST_OK = uid => `neet27:lastSync:v1:${uid}`;
const BACKFILL = uid => `neet27:backfill:v1:${uid}`;
const MAX_CHARS = 700000; // per request (the script accepts 900 kB)
let timer = null, timerDue = 0;
let uidRef = null;

export const syncUrl = () => (getConfig().sync?.url || '').trim();
export const isSyncUrl = u => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(u || '').trim());
export const syncEnabled = () => isSyncUrl(syncUrl());

let started = false;
export function startSync(uid) {
  uidRef = uid;
  if (started) return;
  started = true;
  window.addEventListener('online', () => flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });
  window.addEventListener('pagehide', () => flush(true));
  setInterval(() => flush(), 60000);
  setTimeout(flush, 1500);
}

function readBox(key) { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } }

export function enqueue(type, id, data) {
  if (!uidRef) return;
  const key = OUTBOX(uidRef);
  let box = readBox(key);
  // keep only the latest snapshot for "replaceable" items (usage per day, ticks per day, oos list)
  if (type !== 'attempt' && type !== 'login') box = box.filter(x => !(x.type === type && x.id === String(id || '')));
  box.push({ type, id: String(id || ''), data, t: Date.now() });
  // never drop attempts when trimming; trim the oldest other events first
  while (box.length > 400) { const i = box.findIndex(x => x.type !== 'attempt'); if (i < 0) break; box.splice(i, 1); }
  try { localStorage.setItem(key, JSON.stringify(box)); } catch {}
  // results, ticks, activity: sent within ~a second; study time / live position at most every few seconds
  const due = Date.now() + (type === 'usage' || type === 'now' ? 3000 : 250);
  if (!timer || due < timerDue) { clearTimeout(timer); timerDue = due; timer = setTimeout(() => { timer = null; flush(); }, due - Date.now()); }
}

/** First time sync is on for this user (or the sync URL changed): send everything already on this device. */
export function backfill(uid, data) {
  if (!syncEnabled() || !uid || !data) return;
  const mark = `${syncUrl()}|${data.resetAt || 0}`;
  if (localStorage.getItem(BACKFILL(uid)) === mark) return;
  const prev = uidRef; uidRef = uid;
  const key = OUTBOX(uid);
  const box = readBox(key);
  const have = new Set(box.map(x => x.type + x.id));
  for (const a of data.attempts || []) if (!have.has('attempt' + a.id)) box.push({ type: 'attempt', id: a.id, data: a, t: a.submittedAt || Date.now() });
  for (const [d, sec] of Object.entries(data.usage || {})) box.push({ type: 'usage', id: d, data: { date: d, seconds: sec }, t: Date.now() });
  for (const [d, t] of Object.entries(data.ticks || {})) box.push({ type: 'tasks', id: d, data: { date: d, done: Object.keys(t).map(Number) }, t: Date.now() });
  for (const at of (data.logins || []).slice(-30)) box.push({ type: 'login', id: '', data: { at }, t: at });
  for (const [d, v] of Object.entries(data.study || {})) box.push({ type: 'study', id: d, data: { date: d, ...v }, t: Date.now() });
  if (Object.keys(data.oos || {}).length) box.push({ type: 'oos', id: 'chapters', data: { chapters: Object.keys(data.oos) }, t: Date.now() });
  try { localStorage.setItem(key, JSON.stringify(box)); localStorage.setItem(BACKFILL(uid), mark); } catch {}
  uidRef = prev || uid;
  setTimeout(flush, 300);
}

let flushing = false;
export async function flush(leaving = false) {
  if (!uidRef || flushing || !syncEnabled() || !navigator.onLine) return;
  const key = OUTBOX(uidRef);
  const box = readBox(key);
  if (!box.length) return;
  flushing = true;
  const batch = [];
  let size = 0;
  for (const it of box) { const n = JSON.stringify(it).length; if (batch.length && (size + n > MAX_CHARS || batch.length >= 50)) break; batch.push(it); size += n; } // the script takes 50 per request
  const body = JSON.stringify({ action: 'write', user: uidRef, items: batch });
  try {
    const r = await fetch(syncUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, keepalive: leaving && body.length < 60000 });
    const j = await r.json();
    if (j.ok) {
      const sent = new Set(batch.map(b => b.t + b.type + b.id));
      localStorage.setItem(key, JSON.stringify(readBox(key).filter(b => !sent.has(b.t + b.type + b.id))));
      localStorage.setItem(LAST_OK(uidRef), String(Date.now()));
      if (box.length > batch.length) setTimeout(flush, 300);
    }
  } catch { /* offline, closing, or not deployed: the outbox keeps it and retries */ }
  finally { flushing = false; }
}

export const pending = uid => readBox(OUTBOX(uid)).length;
export const lastSynced = uid => +localStorage.getItem(LAST_OK(uid)) || 0;

async function call(url, payload) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) });
  return r.json();
}

/** Admin: read all synced rows. */
export async function readAll(key, url = syncUrl()) {
  const j = await call(url, { action: 'read', key });
  if (!j.ok) throw new Error(j.error === 'unauthorized' ? 'The cloud rejected the admin password. Copy the script again from Controls → Cloud sync (it has your current password key) and redeploy.' : (j.error || 'Sync read failed'));
  return j.rows || [];
}

/** Admin: check a sync URL end to end (reachable, right script, password accepted). */
export async function testSync(url, key) {
  if (!isSyncUrl(url)) return { ok: false, msg: 'That is not an Apps Script web-app URL. It should look like https://script.google.com/macros/s/…/exec' };
  try {
    const rows = await readAll(key, url.trim());
    return { ok: true, msg: `Connected ✓ ${rows.length} event(s) stored so far.` };
  } catch (e) {
    return { ok: false, msg: /Failed to fetch|NetworkError|Load failed/.test(e.message) ? 'Could not reach it. In the deployment, set "Who has access" to Anyone, then copy the new /exec URL.' : e.message };
  }
}

// ---------- her other devices: download her own progress (needs the script version with "mine") ----------
const SK = uid => `neet27:sk:v1:${uid}`;
/** At sign-in (the only time the password is known): a key from her password, the same on every device. */
export async function rememberSyncKey(uid, password) {
  try { localStorage.setItem(SK(uid), await pbkdf2(password, await sha256(`neet27-sync|${uid}`), 150000)); } catch { /* old browser */ }
}
export const forgetSyncKey = uid => localStorage.removeItem(SK(uid));
export const hasSyncKey = uid => !!localStorage.getItem(SK(uid));
export const syncKeyOf = uid => localStorage.getItem(SK(uid)) || '';
export let pullStatus = '';
/** Her rows from the sheet, or null (sync off, no key, older script, offline). */
export async function pullMine(uid) {
  const key = localStorage.getItem(SK(uid));
  const fp = String((getConfig().users || []).find(u => u.id === uid)?.hash || '').slice(0, 16);
  if (!syncEnabled() || !key || !fp || !navigator.onLine) { pullStatus = !key ? 'nokey' : 'off'; return null; }
  try {
    const j = await call(syncUrl(), { action: 'mine', user: uid, fp, key });
    if (!j.ok) { pullStatus = j.error === 'unknown action' ? 'oldscript' : j.error || 'error'; return null; }
    pullStatus = 'ok';
    return j.rows || [];
  } catch { pullStatus = 'offline'; return null; }
}
/** Items still waiting to be sent from this device (they win over the cloud copy). */
export const outboxItems = uid => readBox(OUTBOX(uid));
