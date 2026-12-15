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
 *   Updating it later: paste the new version over the old one → Deploy → Manage deployments → ✏️ → Version: New version → Deploy
 *   (the /exec URL stays the same). Google asks you to allow the new permissions once: allow them.
 *
 * Also sends study alarms and mentor messages to her phone as notifications, even when the app is closed
 * (Web Push; she allows notifications once in the app). It checks every minute with a timer it creates itself.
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
    const user = cleanUser_(body.user);
    const err = checkKey_(user, String(body.fp || '').replace(/[^a-f0-9]/g, '').slice(0, 32), String(body.key || ''));
    if (err) return out_({ ok: false, error: err });
    const values = sheet_().getDataRange().getValues();
    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const v = values[i];
      if (v[1] !== user || MINE.indexOf(v[2]) < 0) continue;
      rows.push({ ts: new Date(v[0]).toISOString(), type: v[2], id: v[3], data: safeParse_(v.slice(4).filter(function (x) { return x !== ''; }).join('')) });
    }
    return out_({ ok: true, rows: rows });
  }
  const pushed = pushAction_(body);
  if (pushed) return out_(pushed);
  return out_({ ok: false, error: 'unknown action' });
}

// ================================================================= phone push (alarms + messages even when her app is closed)
// Standard Web Push without a payload: this script signs a VAPID token (ECDSA P-256, below), pokes her phone's push
// service, and her phone then asks this script (action "inbox") what to show. Keys are made here and never leave Google.
const B_ = function (n) { return BigInt(n); };
const EC_P = B_('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const EC_N = B_('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const EC_G = [B_('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), B_('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'), B_(1)];
const Z0_ = B_(0), Z1_ = B_(1), Z2_ = B_(2), Z3_ = B_(3), Z4_ = B_(4), Z8_ = B_(8);
function md_(a, m) { const r = a % m; return r < Z0_ ? r + m : r; }
function inv_(a, m) { let lo = Z1_, hi = Z0_, l = md_(a, m), h = m; while (l > Z1_) { const q = h / l; const nm = hi - lo * q, nw = h - l * q; hi = lo; h = l; lo = nm; l = nw; } return md_(lo, m); }
function dbl_(p) {
  if (!p || p[1] === Z0_) return null;
  const X = p[0], Y = p[1], Z = p[2], P = EC_P;
  const d = md_(Z * Z, P), g = md_(Y * Y, P), b = md_(X * g, P), a = md_(Z3_ * (X - d) * (X + d), P);
  const X3 = md_(a * a - Z8_ * b, P), Z3 = md_((Y + Z) * (Y + Z) - g - d, P), Y3 = md_(a * (Z4_ * b - X3) - Z8_ * g * g, P);
  return [X3, Y3, Z3];
}
function add_(p, q) {
  if (!p) return q; if (!q) return p;
  const P = EC_P;
  const z1 = md_(p[2] * p[2], P), z2 = md_(q[2] * q[2], P);
  const u1 = md_(p[0] * z2, P), u2 = md_(q[0] * z1, P), s1 = md_(p[1] * q[2] * z2, P), s2 = md_(q[1] * p[2] * z1, P);
  const H = md_(u2 - u1, P), r = md_(s2 - s1, P);
  if (H === Z0_) return r === Z0_ ? dbl_(p) : null;
  const HH = md_(H * H, P), HHH = md_(H * HH, P), V = md_(u1 * HH, P);
  const X3 = md_(r * r - HHH - Z2_ * V, P);
  return [X3, md_(r * (V - X3) - s1 * HHH, P), md_(p[2] * q[2] * H, P)];
}
function mul_(k, p) { let R = null, Q = p; while (k > Z0_) { if (k & Z1_) R = add_(R, Q); Q = dbl_(Q); k >>= Z1_; } return R; }
function affine_(p) { const zi = inv_(p[2], EC_P), zi2 = md_(zi * zi, EC_P); return [md_(p[0] * zi2, EC_P), md_(p[1] * zi2 * zi, EC_P)]; }
function toBytes_(n) { let hex = n.toString(16); while (hex.length < 64) hex = '0' + hex; const out = []; for (let i = 0; i < 64; i += 2) { const v = parseInt(hex.substr(i, 2), 16); out.push(v > 127 ? v - 256 : v); } return out; }
function toInt_(bytes) { return B_('0x' + bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('')); }
function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function strBytes_(s) { return Utilities.newBlob(s).getBytes(); }

/** The VAPID key pair: made once, kept in this script's properties. */
function vapid_() {
  const props = PropertiesService.getScriptProperties();
  const have = safeParse_(props.getProperty('vapid') || '');
  if (have && have.d && have.pub) return have;
  let d = Z0_;
  while (d <= Z0_ || d >= EC_N) d = md_(toInt_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random(), Utilities.Charset.UTF_8)), EC_N);
  const pt = affine_(mul_(d, EC_G));
  const key = { d: d.toString(16), pub: b64u_([4].concat(toBytes_(pt[0]), toBytes_(pt[1]))) };
  props.setProperty('vapid', JSON.stringify(key));
  return key;
}
/** ES256 signature (r||s) of a string; the nonce comes from HMAC(key, message), so it is never reused. */
function es256_(input, dHex) {
  const d = B_('0x' + dHex);
  const z = toInt_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, strBytes_(input)));
  for (let i = 0; i < 50; i++) {
    const k = md_(toInt_(Utilities.computeHmacSha256Signature(strBytes_(input + '|' + i), toBytes_(d))), EC_N);
    if (k === Z0_) continue;
    const r = md_(affine_(mul_(k, EC_G))[0], EC_N);
    if (r === Z0_) continue;
    const s = md_(inv_(k, EC_N) * (z + r * d), EC_N);
    if (s === Z0_) continue;
    return b64u_(toBytes_(r).concat(toBytes_(s)));
  }
  throw new Error('sign failed');
}
function vapidHeader_(endpoint, site) {
  const aud = endpoint.match(/^https:\/\/[^/]+/)[0];
  const cache = CacheService.getScriptCache();
  const hit = cache.get('jwt|' + aud);
  const key = vapid_();
  if (hit) return 'vapid t=' + hit + ', k=' + key.pub;
  const enc = function (o) { return b64u_(strBytes_(JSON.stringify(o))); };
  const body = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: /^https:/.test(site || '') ? site.replace(/\/$/, '') : 'mailto:neet27@example.com' });
  const jwt = body + '.' + es256_(body, key.d);
  cache.put('jwt|' + aud, jwt, 6 * 3600);
  return 'vapid t=' + jwt + ', k=' + key.pub;
}

function pget_(k, d) { const v = safeParse_(PropertiesService.getScriptProperties().getProperty(k) || ''); return v == null ? d : v; }
function pset_(k, v) { PropertiesService.getScriptProperties().setProperty(k, JSON.stringify(v)); }
function cleanUser_(u) { return String(u || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40); }

/** Her own device proves who it is with the same password key as "mine" (first device registers it). */
function checkKey_(user, fp, key) {
  if (!user || !fp || key.length < 32) return 'bad request';
  const got = sha256_(key);
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const ks = keys_(), kv = ks.getDataRange().getValues();
    let found = null;
    for (let i = 1; i < kv.length; i++) if (kv[i][0] === user && String(kv[i][1]) === fp) { found = String(kv[i][2]); break; }
    if (!found) ks.appendRow([user, fp, got, new Date()]);
    else if (found !== got) return 'key';
  } finally { lock.releaseLock(); }
  return '';
}

/** Run it every minute (made automatically on her first subscription; or run setupPush once from the editor). */
function ensureTrigger_() {
  if (ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'pushTick'; })) return;
  ScriptApp.newTrigger('pushTick').timeBased().everyMinutes(1).create();
}
function setupPush() { UrlFetchApp.fetch('https://fcm.googleapis.com/', { muteHttpExceptions: true }); vapid_(); ensureTrigger_(); return 'Push ready: alarms are checked every minute.'; }

/** Poke every phone she subscribed; drop the ones the push service says are gone. Returns what each push service answered. */
function pokeUser_(user) {
  const subs = pget_('subs', {});
  const list = subs[user] || [];
  const site = pget_('site', '');
  const keep = [], report = [];
  list.forEach(function (s) {
    try {
      const r = UrlFetchApp.fetch(s.ep, { method: 'post', headers: { Authorization: vapidHeader_(s.ep, site), TTL: '3600', Urgency: 'high' }, muteHttpExceptions: true });
      const c = r.getResponseCode();
      if (c !== 404 && c !== 410) keep.push(s);
      let why = ''; try { why = String(r.getContentText() || '').slice(0, 120); } catch (e) { /* no body */ }
      report.push(c >= 200 && c < 300 ? String(c) : c + ' ' + why);
    } catch (e) { report.push('error ' + String(e && e.message || e).slice(0, 160)); keep.push(s); }
  });
  if (keep.length !== list.length) { subs[user] = keep; pset_('subs', subs); }
  return report;
}
function queue_(user, msg) {
  const inbox = pget_('inbox', {});
  const list = (inbox[user] || []).filter(function (m) { return m.id !== msg.id && Date.now() - m.at < 24 * 3600000; });
  list.push(msg);
  inbox[user] = list.slice(-12);
  pset_('inbox', inbox);
}

/** Every minute: are any of her daily alarms due (her time zone), or did the mentor publish a new message or "Ring now"? */
function pushTick() {
  const subs = pget_('subs', {});
  const users = Object.keys(subs).filter(function (u) { return (subs[u] || []).length; });
  const site = pget_('site', '');
  if (!users.length || !site) return;
  let cfg;
  try { cfg = JSON.parse(UrlFetchApp.fetch(site + 'config/app.json?t=' + Date.now(), { muteHttpExceptions: true }).getContentText()); } catch (e) { return; }
  const sent = pget_('sent', {});
  const now = Date.now();
  let changed = false;
  users.forEach(function (user) {
    const u = (cfg.users || []).filter(function (x) { return x.id === user; })[0];
    if (!u) return;
    const full = u.name || '', nick = u.nickname || full.replace(/^Dr\.?\s*/i, '').split(' ')[0] || 'Champ';
    const P = function (t) { return String(t || '').replace(/\{nick\}/g, nick).replace(/\{name\}/g, full || nick).replace(/\{time\}/g, ''); };
    const tz = (subs[user].slice(-1)[0] || {}).tz || Session.getScriptTimeZone();
    const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    const hm = Utilities.formatDate(new Date(), tz, 'HH:mm').split(':');
    const mins = +hm[0] * 60 + +hm[1];
    const wd = +Utilities.formatDate(new Date(), tz, 'u') % 7; // 0 = Sunday
    const msgs = [];
    const al = cfg.alarms && typeof cfg.alarms === 'object' ? cfg.alarms : {};
    [].concat(al[user] || [], al['*'] || []).forEach(function (a) {
      if (!a || a.off || typeof a.id !== 'string' || !/^\d\d:\d\d$/.test(a.time || '') || !String(a.text || '').trim()) return;
      if (Array.isArray(a.days) && a.days.length && a.days.indexOf(wd) < 0) return;
      const t = a.time.split(':'), diff = mins - (+t[0] * 60 + +t[1]);
      if (diff < 0 || diff > 10) return;
      msgs.push({ id: 'alarm:' + a.id + ':' + today, ic: '⏰', text: P(a.text), href: '#/today', alarm: true });
    });
    const notes = cfg.notes && Array.isArray(cfg.notes[user]) ? cfg.notes[user] : [];
    notes.forEach(function (n) {
      if (!n || typeof n.id !== 'string' || !n.text || !(now - (+n.at || 0) < 30 * 60000)) return;
      msgs.push(n.alarm ? { id: 'note:' + n.id, ic: '⏰', text: P(n.text), href: '#/today', alarm: true }
        : { id: 'note:' + n.id, ic: n.ref ? '✍️' : '💬', text: (n.ref ? 'Feedback on your test: ' : 'Message from your mentor: ') + P(n.text), href: n.ref ? '#/result/' + n.ref : '#/today' });
    });
    const fresh = msgs.filter(function (m) { return !sent[user + '|' + m.id]; });
    if (!fresh.length) return;
    fresh.forEach(function (m) { m.at = now; queue_(user, m); sent[user + '|' + m.id] = now; });
    changed = true;
    pokeUser_(user);
  });
  if (changed) {
    Object.keys(sent).forEach(function (k) { if (now - sent[k] > 3 * 86400000) delete sent[k]; });
    pset_('sent', sent);
  }
}

function pushAction_(body) {
  if (body.action === 'vapid') return { ok: true, key: vapid_().pub };
  // admin "Ring now": push it to her phone at once (the minute check then skips it)
  if (body.action === 'ring') {
    if (sha256_(String(body.key || '')) !== ADMIN_KEY_SHA256) return { ok: false, error: 'unauthorized' };
    const who = cleanUser_(body.user), text = String(body.text || '').slice(0, 300), id = 'note:' + String(body.id || Date.now()).slice(0, 60);
    if (!who || !text) return { ok: false, error: 'bad request' };
    const sent = pget_('sent', {}); sent[who + '|' + id] = Date.now(); pset_('sent', sent);
    queue_(who, { id: id, ic: '⏰', text: text, href: '#/today', alarm: true, at: Date.now() });
    const phones = (pget_('subs', {})[who] || []).length;
    const report = phones ? pokeUser_(who) : [];
    return { ok: true, phones: phones, report: report };
  }
  const user = cleanUser_(body.user);
  if (body.action === 'subscribe' || body.action === 'unsubscribe') {
    const err = checkKey_(user, String(body.fp || '').replace(/[^a-f0-9]/g, '').slice(0, 32), String(body.key || ''));
    if (err) return { ok: false, error: err };
    const ep = String((body.sub && body.sub.endpoint) || '');
    if (!/^https:\/\/[^\s]{10,900}$/.test(ep)) return { ok: false, error: 'bad endpoint' };
    const lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      const subs = pget_('subs', {});
      const list = (subs[user] || []).filter(function (s) { return s.ep !== ep; });
      if (body.action === 'subscribe') list.push({ ep: ep, tz: String(body.tz || '').slice(0, 60) || Session.getScriptTimeZone(), at: Date.now() });
      subs[user] = list.slice(-4);   // up to 4 phones per student
      pset_('subs', subs);
      if (/^https:\/\/[\w.-]+(\/[\w.~-]*)*\/$/.test(String(body.site || ''))) pset_('site', body.site);
    } finally { lock.releaseLock(); }
    if (body.action === 'subscribe') {
      try { ensureTrigger_(); } catch (e) { return { ok: true, trigger: false }; }
      if (body.test) { queue_(user, { id: 'test:' + Date.now(), ic: '✅', text: 'Alarms are on. You will get them here even when the app is closed.', href: '#/today', at: Date.now() }); pokeUser_(user); }
    }
    return { ok: true, trigger: true };
  }
  if (body.action === 'inbox') {
    const ep = String(body.ep || '');
    const mine = (pget_('subs', {})[user] || []).some(function (s) { return s.ep === ep; });
    if (!mine) return { ok: false, error: 'unknown device' };
    const list = (pget_('inbox', {})[user] || []).filter(function (m) { return Date.now() - m.at < 6 * 3600000; });
    return { ok: true, msgs: list };
  }
  return null;
}

