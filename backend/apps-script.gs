/**
 * NEET 2027 DPP: optional cloud sync (free, Google Apps Script + Google Sheet).
 *
 * Her phone POSTs her attempts, study time, logins, task ticks and out-of-syllabus flags here.
 * The admin dashboard reads them back with the admin key.
 *
 * Setup (5 minutes, see docs/ADMIN_GUIDE.md):
 *   1. Create a Google Sheet → Extensions → Apps Script → paste this file.
 *   2. Put your ADMIN_KEY_SHA256 below (Admin → Controls → "Copy ADMIN_KEY_SHA256").
 *   3. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → Deploy.
 *   4. Copy the /exec URL into Admin → Controls → Cloud sync → Save & publish.
 */
const ADMIN_KEY_SHA256 = 'PASTE_YOUR_ADMIN_KEY_SHA256_HERE';
const MAX_BODY = 900000;          // bytes per request
const CELL = 45000;               // Sheets cell limit is 50k characters
const TYPES = ['attempt', 'usage', 'login', 'tasks', 'oos', 'activity', 'now', 'study'];
const MINE = ['attempt', 'usage', 'login', 'tasks', 'oos', 'study']; // what her other devices download

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('events');
  if (!sh) { sh = ss.insertSheet('events'); sh.appendRow(['ts', 'user', 'type', 'id', 'data']); }
  return sh;
}
// Her own devices read back her progress with a key made from her password (never stored here: only its hash).
// The first device to ask for a given password version (fp) registers the key; later ones must match it.
function keys_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('keys');
  if (!sh) { sh = ss.insertSheet('keys'); sh.appendRow(['user', 'fp', 'keyhash', 'since']); }
  return sh;
}
function out_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function safeParse_(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function doGet() { return out_({ ok: true, app: 'neet27-sync' }); }

function doPost(e) {
  const raw = (e && e.postData && e.postData.contents) || '';
  if (raw.length > MAX_BODY) return out_({ ok: false, error: 'too large' });
  const body = safeParse_(raw);
  if (!body) return out_({ ok: false, error: 'bad json' });

  if (body.action === 'write') {
    const user = String(body.user || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
    if (!user || !Array.isArray(body.items)) return out_({ ok: false, error: 'bad request' });
    const lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      const sh = sheet_();
      const rows = [];
      body.items.slice(0, 50).forEach(function (it) {
        if (!it || TYPES.indexOf(it.type) < 0) return;
        const json = JSON.stringify(it.data || {});
        const parts = [];
        for (let i = 0; i < json.length; i += CELL) parts.push(json.slice(i, i + CELL));
        rows.push([new Date(it.t || Date.now()), user, it.type, String(it.id || '').slice(0, 80)].concat(parts.length ? parts : ['{}']));
      });
      rows.forEach(function (r) { sh.appendRow(r); });
      return out_({ ok: true, saved: rows.length });
    } finally { lock.releaseLock(); }
  }

  if (body.action === 'read') {
    if (sha256_(String(body.key || '')) !== ADMIN_KEY_SHA256) return out_({ ok: false, error: 'unauthorized' });
    const values = sheet_().getDataRange().getValues();
    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const v = values[i];
      const data = safeParse_(v.slice(4).filter(function (x) { return x !== ''; }).join(''));
      rows.push({ ts: new Date(v[0]).toISOString(), user: v[1], type: v[2], id: v[3], data: data });
    }
    return out_({ ok: true, rows: rows });
  }
  if (body.action === 'mine') {
    const user = String(body.user || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
    const fp = String(body.fp || '').replace(/[^a-f0-9]/g, '').slice(0, 32);
    const key = String(body.key || '');
    if (!user || !fp || key.length < 32) return out_({ ok: false, error: 'bad request' });
    const got = sha256_(key);
    const lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      const ks = keys_(), kv = ks.getDataRange().getValues();
      let found = null;
      for (let i = 1; i < kv.length; i++) if (kv[i][0] === user && String(kv[i][1]) === fp) { found = String(kv[i][2]); break; }
      if (!found) ks.appendRow([user, fp, got, new Date()]);
      else if (found !== got) return out_({ ok: false, error: 'key' });
    } finally { lock.releaseLock(); }
    const values = sheet_().getDataRange().getValues();
    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const v = values[i];
      if (v[1] !== user || MINE.indexOf(v[2]) < 0) continue;
      rows.push({ ts: new Date(v[0]).toISOString(), type: v[2], id: v[3], data: safeParse_(v.slice(4).filter(function (x) { return x !== ''; }).join('')) });
    }
    return out_({ ok: true, rows: rows });
  }
  return out_({ ok: false, error: 'unknown action' });
}
