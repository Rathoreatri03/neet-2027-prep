import { h, icon, toggle, toast, confirmDialog, stagger } from '../ui.js';
import * as store from '../store.js';
import { THEMES, SIZES, getPrefs, setPrefs } from '../prefs.js';
import { session, sealToken, pbkdf2, adminKey, setAdminKey } from '../auth.js';
import { doSignOut } from '../main.js';
import { ghToken, setGhToken, checkToken, repoUrl, getFile, putFile } from '../github.js';
import { syncEnabled, pending, lastSynced } from '../sync.js';
import { getConfig, useConfig } from '../config.js';
import { askText } from './admin.js';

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
  const myVault = () => (getConfig().users || []).find(u => u.id === me?.uid)?.vault;
  const tokenIn = h('input', { class: 'input', type: 'password', placeholder: 'github_pat_…', value: ghToken(), autocomplete: 'off' });
  const status = h('p', { class: 'text-xs muted mt-2' }, ghToken() ? (myVault() ? '✓ Saved and remembered for your admin login on every device.' : 'A token is saved on this device.') : 'No token yet. Uploading and Controls need one.');
  // read-modify-write just this admin's vault in the live config (never clobbers other edits)
  async function writeVault(vault) {
    const cfg = JSON.parse((await getFile('config/app.json')) || '{}');
    const u = (cfg.users || []).find(x => x.id === me.uid); if (!u) throw new Error('Your user is not in the live config.');
    if (vault) u.vault = vault; else delete u.vault;
    await putFile('config/app.json', JSON.stringify(cfg, null, 2) + '\n', vault ? 'Remember admin GitHub token (encrypted)' : 'Forget admin GitHub token');
    useConfig(cfg);
  }
  async function adminPassword() {
    const u = (getConfig().users || []).find(x => x.id === me.uid);
    let pw = adminKey();
    for (let i = 0; i < 2; i++) {
      if (pw && u && await pbkdf2(pw, u.salt, getConfig().auth?.iterations || 150000) === u.hash) { setAdminKey(pw); return pw; }
      pw = await askText('Your admin password', 'The token is locked with your admin password, so only your admin sign-in can unlock it.', 'password');
      if (!pw) return null;
    }
    toast('Wrong admin password', 'bad'); return null;
  }
  grid.append(section('🔑 GitHub publishing (admin)',
    h('div', { class: 'text-xs muted leading-relaxed mb-3 space-y-1.5' },
      h('p', null, h('b', null, 'Why: '), 'the app is a free static website on GitHub Pages, with no server of its own. When you press Save & publish or Upload, this page writes the file (tasks, DPPs, users, greetings) straight into your GitHub repo. GitHub needs your permission for that write, and this token is that permission.'),
      h('p', null, h('b', null, 'Paste it once: '), 'it is saved on this device and also remembered for your admin login, locked (AES-256) with your admin password. When you sign in as admin on any phone or laptop, publishing unlocks by itself. The plain token is never put in the repo, and students never need it.'),
      h('p', null, h('b', null, 'Make one (once): '), 'tap Create token. Choose "Only select repositories" → ', h('b', null, getConfig().github?.repo || 'your repo'), ', then under Repository permissions set ', h('b', null, 'Contents: Read and write'), '. Set Expiration to 1 year (or "No expiration"), then generate it, copy it and paste it here.')),
    tokenIn,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-2' },
      h('button', { class: 'btn btn-primary', onclick: async e => {
        const btn = e.currentTarget; btn.disabled = true;
        try {
          const t = tokenIn.value.trim();
          if (!t) {
            if (myVault() && ghToken()) { status.textContent = 'Forgetting it everywhere…'; await writeVault(null).catch(() => {}); }
            setGhToken(''); status.textContent = 'Token removed from this device and from your admin login.'; return;
          }
          setGhToken(t);
          status.textContent = 'Checking…';
          const repo = await checkToken();
          status.textContent = `✓ Can publish to ${repo}. Saving it for your admin login…`;
          const pw = await adminPassword();
          if (!pw) { status.textContent = `✓ Can publish to ${repo} (saved on this device only).`; return; }
          await writeVault(await sealToken(t, pw));
          status.textContent = `✓ Can publish to ${repo}. Remembered: signing in as admin on any device unlocks it, no pasting.`;
          toast('Token saved permanently for your admin login', 'ok', 4000);
        } catch (err) { status.textContent = `✗ ${err.message}`; }
        finally { btn.disabled = false; }
      } }, 'Save & test'),
      h('a', { class: 'btn btn-ghost', href: 'https://github.com/settings/personal-access-tokens/new?name=NEET27%20admin&description=Lets%20the%20NEET27%20admin%20pages%20publish%20tasks%20and%20DPPs&expires_in=365&contents=write', target: '_blank', rel: 'noopener' }, 'Create token ↗')),
    status,
    h('a', { class: 'text-xs text-brand-300 font-bold mt-2 inline-block', href: repoUrl(), target: '_blank', rel: 'noopener' }, 'Open repository ↗')));
}
