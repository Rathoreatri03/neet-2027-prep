// Service worker for phone notifications: shows them (Android Chrome needs one) and receives Web Push from the
// Google script (study alarms and mentor messages while the app is closed). No caching of the app, no fetch handler.
const STORE = 'neet27-push';
const KEY = name => `${self.location.origin}/__neet27/${name}`; // same absolute key as the page uses
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function readJSON(name, d) { try { const r = await (await caches.open(STORE)).match(KEY(name)); return r ? await r.json() : d; } catch { return d; } }
async function writeJSON(name, v) { try { await (await caches.open(STORE)).put(KEY(name), new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } })); } catch { /* storage full */ } }

// The push carries no data: ask the script what to show (only this phone's registered address can read it).
async function onPush() {
  const meta = await readJSON('meta', null);
  let msgs = null;
  if (meta?.url) {
    try {
      const r = await fetch(meta.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'inbox', user: meta.user, ep: meta.ep }) });
      const j = await r.json();
      if (j.ok) msgs = j.msgs || [];
    } catch { /* offline: generic reminder below */ }
  }
  const shown = await readJSON('shown', []);
  // pushes held back by the phone arrive together: show only the newest alarm and the newest message
  const all = (msgs || []).filter(m => m && m.id && !shown.includes(m.id));
  const lastAlarm = all.filter(m => m.alarm).slice(-1), lastMsg = all.filter(m => !m.alarm).slice(-1);
  const fresh = [...lastMsg, ...lastAlarm];
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = wins.find(w => w.visibilityState === 'visible');
  if (open && fresh.length) {
    // the app is on screen: it rings with its own pop-up
    open.postMessage({ neetPush: fresh });
  } else if (fresh.length) {
    for (const m of fresh) {
      await self.registration.showNotification(`${m.ic || '🔔'} NEET'27 DPP`, {
        // one alarm and one message in the phone's bar (newest replaces older), full list in the app's 🔔
        body: m.text, tag: m.alarm ? 'neet27-alarm' : 'neet27-msg', renotify: true, icon: '../icon.svg', badge: '../icon.svg', data: { href: m.href || '#/today', msg: m },
        vibrate: m.alarm ? [500, 200, 500, 200, 500, 600, 500] : [200, 100, 200], requireInteraction: !!m.alarm,
      });
    }
  } else if (msgs === null) {
    await self.registration.showNotification("⏰ NEET'27 DPP", { body: 'Time to study! Open the app for your plan.', tag: 'study-reminder', icon: '../icon.svg', data: { href: '#/today' } });
  }
  if (all.length) await writeJSON('shown', [...shown, ...all.map(m => m.id)].slice(-150));
}
// one push at a time, so a burst of held-back pushes never shows (or rings) the same alarm twice
let chain = Promise.resolve();
self.addEventListener('push', e => { chain = chain.then(onPush, onPush).catch(() => {}); e.waitUntil(chain); });

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const href = typeof e.notification.data?.href === 'string' && e.notification.data.href.startsWith('#/') ? e.notification.data.href : '#/today';
  e.waitUntil((async () => {
    const app = new URL('../', self.location.href).href;
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find(c => c.url.startsWith(app));
    if (w) {
      try { await w.focus(); w.postMessage({ neetNotif: href }); return; } catch { /* could not bring it forward: open a fresh one */ }
    }
    await self.clients.openWindow(app + href);
  })());
});
