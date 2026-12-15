// Shared, unsaved copy of config/app.json for the admin pages (Controls + Papers) and one Save & publish bar.
import { h, icon, toast, confirmDialog } from '../ui.js';
import { getConfig, loadConfig, useConfig } from '../config.js';
import { ghToken, putFile, getFile, editUrl } from '../github.js';

let draft = null;
let base = '';          // the config this draft started from (to spot changes made elsewhere meanwhile)
const listeners = new Set();

// vaults are written straight to the live config by Settings; they never count as an edit here
const comparable = c => JSON.stringify({ ...c, users: (c.users || []).map(({ vault, _vaultReset, ...u }) => u) });

export async function getDraft() {
  if (!draft) {
    await loadConfig(true);
    draft = JSON.parse(JSON.stringify(getConfig()));
    base = comparable(draft);
  }
  return draft;
}
export const peekDraft = () => draft;
export function discardDraft() { draft = null; base = ''; changed(); }
export const isDirty = () => !!draft && comparable(draft) !== base;
/**
 * Publish one small change straight to the live config (e.g. "Ring now"), without the Save button and without
 * publishing the admin's other unsaved edits. The same change is applied to the draft, which stays as it was otherwise.
 */
export async function publishPatch(fn, message) {
  if (!ghToken()) throw new Error('Add your GitHub token in Settings first (once).');
  await getDraft();
  const live = JSON.parse((await getFile('config/app.json')) || '{}');
  fn(live);
  await putFile('config/app.json', JSON.stringify(live, null, 2) + '\n', message);
  fn(draft);
  base = comparable(fn(JSON.parse(base || '{}')) || JSON.parse(base || '{}'));
  useConfig(live);
  changed();
  return live;
}
/** Call after editing the draft so save bars update their "unsaved" state. */
export function changed() { listeners.forEach(f => f()); }

/** Publish the draft as config/app.json (keeps admin token vaults; warns if the live file changed meanwhile). */
export async function publishDraft() {
  if (!ghToken()) throw new Error('Add your GitHub token in Settings first (once), or use ⬇ Download.');
  if (!(draft.users || []).some(u => u.role === 'admin')) throw new Error('Keep at least one admin.');
  const live = JSON.parse((await getFile('config/app.json')) || '{}');
  if (base && comparable(live) !== base) {
    const ok = await confirmDialog({ title: 'Settings changed elsewhere', body: 'The live settings changed since you started editing (for example, an upload added a task, or you saved on another device). Publishing now replaces them with your version here.', ok: 'Publish mine', danger: true });
    if (!ok) return false;
  }
  for (const u of draft.users || []) {
    const lu = (live.users || []).find(x => x.id === u.id);
    if (u._vaultReset) delete u._vaultReset;
    else if (lu?.vault) u.vault = lu.vault;
  }
  await putFile('config/app.json', JSON.stringify(draft, null, 2) + '\n', 'Update app config via admin');
  useConfig(draft);
  base = comparable(draft);
  changed();
  return true;
}

/** Sticky bar: unsaved indicator + Save & publish + download + edit on GitHub. */
export function saveBar() {
  const dot = h('span', { class: 'text-[0.7rem] font-bold' });
  const save = h('button', { class: 'btn btn-primary flex-1 min-w-0 px-2 whitespace-nowrap' }, icon('upload', 'w-4 h-4'), 'Save & publish');
  let bar;
  const refresh = () => {
    const dirty = isDirty();
    dot.textContent = dirty ? '● Unsaved changes' : '✓ All saved · live';
    dot.className = `text-[0.7rem] font-bold px-1 ${dirty ? 'text-amber-400' : 'text-emerald-400'}`;
    // pinned above the bottom bar only while there is something to save
    if (bar) bar.className = dirty ? 'sticky bottom-20 lg:bottom-4 mt-4 z-20' : 'mt-6';
  };
  listeners.add(refresh);
  refresh();
  save.addEventListener('click', async () => {
    save.disabled = true;
    try { if (await publishDraft()) toast('Saved! Live for her now: her app picks it up within a few seconds.', 'ok', 5000); }
    catch (e) { toast(e.message, 'bad', 6000); } finally { save.disabled = false; }
  });
  bar = h('div', { class: 'sticky bottom-20 lg:bottom-4 mt-4 z-20' }, h('div', { class: 'card px-3 py-2.5 glass' },
    dot,
    h('div', { class: 'flex gap-2 mt-1.5' }, save,
      h('button', { class: 'btn btn-ghost', title: 'Download app.json', 'aria-label': 'Download app.json', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2) + '\n'], { type: 'application/json' })), download: 'app.json' }); document.body.append(a); a.click(); a.remove(); } }, icon('download', 'w-4 h-4')),
      h('a', { class: 'btn btn-ghost', href: editUrl('config/app.json'), target: '_blank', rel: 'noopener', title: 'Edit on GitHub', 'aria-label': 'Edit on GitHub' }, '↗'))));
  refresh();
  bar.cleanup = () => listeners.delete(refresh);
  return bar;
}

/** After another page wrote the live config directly (e.g. Upload → add to a day), apply the same change to the draft. */
export function patchDraft(fn) {
  if (!draft) return;
  fn(draft);
  if (base) { const b = JSON.parse(base); fn(b); base = comparable(b); }
  changed();
}
