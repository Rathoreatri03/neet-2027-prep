import { h, icon, toggle, toast, confirmDialog, stagger } from '../ui.js';
import * as store from '../store.js';
import { THEMES, SIZES, getPrefs, setPrefs } from '../prefs.js';
import { session } from '../auth.js';
import { doSignOut } from '../main.js';
import { ghToken, setGhToken, checkToken, repoUrl } from '../github.js';
import { syncEnabled, pending } from '../sync.js';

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
      h('p', { class: 'text-[0.7rem] muted mt-1.5' }, `Stored on this phone: ${store.storageKB()} KB${syncEnabled() ? ` · ${pending(me?.uid)} item(s) waiting to sync` : ''}`)) : null,
    h('button', { class: 'btn btn-ghost w-full mt-3 text-rose-300', onclick: async () => {
      if (await confirmDialog({ title: 'Sign out?', body: 'Your progress stays saved on this device.', ok: 'Sign out', danger: true, iconName: 'x' })) doSignOut();
    } }, 'Sign out')));

  if (!admin) return;

  // ---- admin: GitHub publishing ----
  const tokenIn = h('input', { class: 'input', type: 'password', placeholder: 'github_pat_…', value: ghToken(), autocomplete: 'off' });
  const status = h('p', { class: 'text-xs muted mt-2' }, ghToken() ? 'A token is saved on this device.' : 'No token yet. Uploading and Controls need one.');
  grid.append(section('🔑 GitHub publishing (admin)',
    h('p', { class: 'text-xs muted leading-relaxed mb-3' }, 'Uploads and Controls save files straight to the repo, and the site redeploys in about a minute. Create a fine-grained token with access only to this repo and the "Contents: Read and write" permission. It stays on this device only.'),
    tokenIn,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-2' },
      h('button', { class: 'btn btn-primary', onclick: async () => {
        setGhToken(tokenIn.value);
        if (!tokenIn.value.trim()) { status.textContent = 'Token removed.'; return; }
        status.textContent = 'Checking…';
        try { status.textContent = `✓ Can publish to ${await checkToken()}`; toast('Token works', 'ok'); }
        catch (e) { status.textContent = `✗ ${e.message}`; }
      } }, 'Save & test'),
      h('a', { class: 'btn btn-ghost', href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'Create token ↗')),
    status,
    h('a', { class: 'text-xs text-brand-300 font-bold mt-2 inline-block', href: repoUrl(), target: '_blank', rel: 'noopener' }, 'Open repository ↗')));
}
