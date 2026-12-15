import { h, icon, toggle, toast, confirmDialog, stagger } from '../ui.js';
import * as store from '../store.js';
import { THEMES, SIZES, getPrefs, setPrefs } from '../prefs.js';
import { session } from '../auth.js';
import { doSignOut } from '../main.js';
import { ghToken, setGhToken, checkToken, repoUrl } from '../github.js';
import { syncEnabled, pending, lastSynced } from '../sync.js';
import { getConfig } from '../config.js';

const section = (title, ...kids) => h('div', { class: 'card card-pad fade-up' }, h('h2', { class: 'font-extrabold mb-3' }, title), ...kids);
const row = (label, sub, control) => h('div', { class: 'flex items-center justify-between gap-3 py-2' },
  h('div', { class: 'min-w-0' }, h('div', { class: 'font-semibold text-sm' }, label), sub ? h('div', { class: 'text-xs muted mt-0.5' }, sub) : null), control);

export default function settings(view) {
  const me = session();
  const admin = me?.role === 'admin';
  view.append(h('div', { class: 'mb-4 fade-up' },
    h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Settings'),
    h('p', { class: 'muted text-sm' }, admin ? 'Appearance for this device, plus your admin tools.' : 'Make the app look the way you like.')));

  const grid = h('div', { class: 'grid lg:grid-cols-2 gap-4 items-start' });
  view.append(grid);

  // ---- appearance (everyone) ----
  const themeBox = h('div', { class: 'grid grid-cols-3 sm:grid-cols-5 gap-2' });
  const drawThemes = () => themeBox.replaceChildren(...stagger(THEMES.map(t => {
    const on = getPrefs().theme === t.id;
    return h('button', { class: `card p-2 tap pop-in text-center ${on ? 'ring-2 ring-brand-400' : ''}`, 'aria-pressed': String(on), onclick: () => { setPrefs({ theme: t.id }); drawThemes(); toast(`${t.name} theme on`, 'ok', 1200); } },
      h('div', { class: 'h-12 rounded-xl mb-1.5 relative overflow-hidden', style: { background: t.sw[1], border: '1px solid rgba(128,128,128,.25)' } },
        h('div', { class: 'absolute left-2 bottom-2 w-6 h-6 rounded-full', style: { background: t.sw[0] } }),
        on ? h('div', { class: 'absolute right-1.5 top-1.5 text-white bg-black/30 rounded-full w-5 h-5 grid place-items-center' }, icon('check', 'w-3 h-3')) : null),
      h('div', { class: 'text-xs font-bold' }, t.name), h('div', { class: 'text-[0.65rem] muted' }, t.mode === 'dark' ? 'Dark' : 'Light'));
  })));
  drawThemes();

  const sizeBox = h('div', { class: 'seg' });
  const drawSizes = () => sizeBox.replaceChildren(...SIZES.map(s => h('button', { 'aria-pressed': String(getPrefs().size === s.id), onclick: () => { setPrefs({ size: s.id }); drawSizes(); } }, s.name)));
  drawSizes();

  grid.append(section('🎨 Appearance',
    h('div', { class: 'text-xs font-bold muted uppercase tracking-wider mb-2' }, 'Theme'), themeBox,
    h('div', { class: 'text-xs font-bold muted uppercase tracking-wider mt-4 mb-2' }, 'Text size'), sizeBox,
    h('div', { class: 'mt-3 border-t border-white/5 pt-2' }, row('Reduce animations', 'Calmer screens, less movement', toggle(getPrefs().motion === 'reduce', v => setPrefs({ motion: v ? 'reduce' : 'full' }), 'Reduce animations')))));

  // ---- account ----
  grid.append(section('👤 Account',
    row(me?.name || 'Student', `ID: ${me?.uid || '–'} · ${admin ? 'Admin' : 'Student'}`, h('span', { class: 'chip chip-soft' }, admin ? 'Admin' : 'Signed in')),
    !admin ? h('p', { class: 'text-xs muted leading-relaxed mt-1' }, '🔒 Your ID, password, tests and rules are managed by your mentor. Ask them if anything needs changing.') : null,
    !admin ? h('div', { class: 'mt-3' }, h('button', { class: 'btn btn-ghost w-full', onclick: () => { store.exportBackup(me?.uid); toast('Progress file downloaded', 'ok'); } }, icon('download', 'w-4 h-4'), 'Download my progress file'),
      h('p', { class: 'text-[0.7rem] muted mt-1.5' }, `Saved on this phone: ${store.storageKB()} KB${syncEnabled() ? (pending(me?.uid) ? ` · ${pending(me?.uid)} item(s) ${navigator.onLine ? 'syncing…' : 'waiting: will sync when online'}` : ` · ☁️ backed up${lastSynced(me?.uid) ? ' ' + new Date(lastSynced(me?.uid)).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}`) : ''}`)) : null,
    h('button', { class: 'btn btn-ghost w-full mt-3 text-rose-300', onclick: async () => {
      if (await confirmDialog({ title: 'Sign out?', body: 'Your progress stays saved on this device.', ok: 'Sign out', danger: true, iconName: 'x' })) doSignOut();
    } }, 'Sign out')));

  if (!admin) return;

  // ---- admin: GitHub publishing ----
  const tokenIn = h('input', { class: 'input', type: 'password', placeholder: 'github_pat_…', value: ghToken(), autocomplete: 'off' });
  const status = h('p', { class: 'text-xs muted mt-2' }, ghToken() ? 'A token is saved on this device.' : 'No token yet. Uploading and Controls need one.');
  grid.append(section('🔑 GitHub publishing (admin)',
    h('div', { class: 'text-xs muted leading-relaxed mb-3 space-y-1.5' },
      h('p', null, h('b', null, 'Why: '), 'the app is a free static website on GitHub Pages, with no server of its own. When you press Save & publish or Upload, this page writes the file (tasks, DPPs, users, greetings) straight into your GitHub repo, and the site updates in about a minute. GitHub needs your permission for that write. This token is that permission.'),
      h('p', null, h('b', null, 'Where it is kept: '), 'only in this browser on this device. It is never put in the repo or the website, and it is sent only to api.github.com. Radha never needs it. Remove it any time (clear the box and Save), or revoke it on GitHub.'),
      h('p', null, h('b', null, 'Make one (once): '), 'tap Create token. Choose "Only select repositories" → ', h('b', null, getConfig().github?.repo || 'your repo'), ', then under Repository permissions set ', h('b', null, 'Contents: Read and write'), '. Generate it, copy it and paste it here.')),
    tokenIn,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-2' },
      h('button', { class: 'btn btn-primary', onclick: async () => {
        setGhToken(tokenIn.value);
        if (!tokenIn.value.trim()) { status.textContent = 'Token removed.'; return; }
        status.textContent = 'Checking…';
        try { status.textContent = `✓ Can publish to ${await checkToken()}`; toast('Token works', 'ok'); }
        catch (e) { status.textContent = `✗ ${e.message}`; }
      } }, 'Save & test'),
      h('a', { class: 'btn btn-ghost', href: 'https://github.com/settings/personal-access-tokens/new?name=NEET27%20admin&description=Lets%20the%20NEET27%20admin%20pages%20publish%20tasks%20and%20DPPs&expires_in=365&contents=write', target: '_blank', rel: 'noopener' }, 'Create token ↗')),
    status,
    h('a', { class: 'text-xs text-brand-300 font-bold mt-2 inline-block', href: repoUrl(), target: '_blank', rel: 'noopener' }, 'Open repository ↗')));
}
