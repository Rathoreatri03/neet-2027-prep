import { h, icon, toggle, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';

function row(title, desc, control) {
  return h('div', { class: 'flex items-center gap-3 py-3' },
    h('div', { class: 'flex-1' }, h('div', { class: 'font-bold text-sm' }, title), desc ? h('div', { class: 'text-xs muted leading-relaxed mt-0.5' }, desc) : null),
    control);
}

export default function settings(view) {
  const st = store.get();
  const set = fn => { store.update(fn); toast('Saved', 'ok', 1200); };

  view.append(h('h1', { class: 'text-2xl font-extrabold tracking-tight mb-4 fade-up' }, 'Settings'));

  // profile
  const nameIn = h('input', { class: 'input', value: st.profile.name, maxlength: '30', placeholder: 'Your name' });
  nameIn.addEventListener('change', () => set(s => { s.profile.name = nameIn.value.trim(); }));
  const dateIn = h('input', { class: 'input', type: 'date', value: st.profile.examDate });
  dateIn.addEventListener('change', () => { if (/^\d{4}-\d{2}-\d{2}$/.test(dateIn.value)) set(s => { s.profile.examDate = dateIn.value; }); });
  view.append(h('div', { class: 'card card-pad mb-4 space-y-3 fade-up' },
    h('h3', { class: 'font-extrabold' }, 'Profile'),
    h('label', { class: 'block' }, h('span', { class: 'text-xs font-bold muted' }, 'Name (used in motivation messages)'), nameIn),
    h('label', { class: 'block' }, h('span', { class: 'text-xs font-bold muted' }, 'NEET 2027 exam date (update when NTA announces it)'), dateIn)));

  // test rules
  const strikesSel = h('select', { class: 'input w-24 text-sm' }, [2, 3, 5].map(n => h('option', { value: String(n), selected: n === st.settings.maxStrikes }, String(n))));
  strikesSel.addEventListener('change', () => set(s => { s.settings.maxStrikes = Number(strikesSel.value); }));
  view.append(h('div', { class: 'card card-pad mb-4 fade-up divide-y divide-white/5' },
    h('h3', { class: 'font-extrabold pb-2 flex items-center gap-2' }, icon('shield', 'w-5 h-5 text-brand-300'), 'Exam mode'),
    row('Strict mode', 'Auto-submit the test when she leaves the screen too many times.', toggle(st.settings.strict, v => set(s => { s.settings.strict = v; }), 'Strict mode')),
    row('Allowed screen exits', 'The last one auto-submits (strict mode). With 3, the first exit says "2 attempts left".', strikesSel),
    row('Full screen during tests', 'Recommended. Exiting full screen counts as leaving. (iPhone Safari does not support full screen; the other checks still work.)', toggle(st.settings.fullscreen, v => set(s => { s.settings.fullscreen = v; }), 'Full screen')),
    row('Focus tracker on by default', 'Turns on the camera-based attention score on the start screen.', toggle(st.settings.camera, v => set(s => { s.settings.camera = v; }), 'Camera default'))));

  // backup
  const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'hidden' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    const ok = await confirmDialog({ title: 'Replace data with this backup?', body: 'All attempts, streaks and mistakes on this device will be replaced by the backup file.', ok: 'Import', danger: true, iconName: 'upload' });
    if (!ok) return;
    try { store.importBackup(await f.text()); toast('Backup restored ✓', 'ok'); setTimeout(() => location.reload(), 600); }
    catch (e) { toast(`Import failed: ${e.message}`, 'bad', 5000); }
  });
  view.append(h('div', { class: 'card card-pad mb-4 fade-up' },
    h('h3', { class: 'font-extrabold mb-1 flex items-center gap-2' }, icon('download', 'w-5 h-5 text-brand-300'), 'Backup'),
    h('p', { class: 'text-xs muted mb-3 leading-relaxed' }, `Your progress lives only in this browser (${st.attempts.length} attempts, ${Object.keys(st.mistakes).length} mistake-bank entries, ~${store.storageKB()} KB). Export a backup weekly, and before switching phones or clearing browser data.`),
    h('div', { class: 'grid grid-cols-2 gap-2' },
      h('button', { class: 'btn btn-ghost', onclick: () => { store.exportBackup(); toast('Backup downloaded', 'ok'); } }, icon('download', 'w-4 h-4'), 'Export JSON'),
      h('button', { class: 'btn btn-ghost', onclick: () => file.click() }, icon('upload', 'w-4 h-4'), 'Import JSON')),
    file));

  // danger
  view.append(h('div', { class: 'card card-pad mb-4 fade-up border-rose-500/20' },
    h('h3', { class: 'font-extrabold mb-1 text-rose-300' }, 'Reset'),
    h('p', { class: 'text-xs muted mb-3' }, 'Deletes all attempts, streaks, bookmarks and mistakes from this device.'),
    h('button', { class: 'btn btn-ghost text-rose-300 w-full', onclick: async () => {
      if (await confirmDialog({ title: 'Delete everything?', body: 'This cannot be undone. Export a backup first if you might need it.', ok: 'Delete all', danger: true, iconName: 'trash' })) {
        store.resetAll(); toast('All data cleared', 'ok'); setTimeout(() => { location.hash = '#/today'; location.reload(); }, 500);
      }
    } }, icon('trash', 'w-4 h-4'), 'Reset all data')));

  view.append(h('p', { class: 'text-center text-xs muted mt-6 leading-relaxed' },
    'NEET 2027 DPP · made with 💜 for daily practice.', h('br'),
    'Everything stays on this device. The focus tracker processes video locally and never uploads it.'));
}
