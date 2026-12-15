// Admin → Controls: Students · Messages · Daily tasks · Test rules · Cloud sync. One shared draft, one Save & publish.
import { h, icon, toast, localDate, niceDate, confirmDialog, toggle, emptyState, calendar, pager, pageSlice, foldable, dropdown } from '../ui.js';
import { GREETING_PRESETS, personalize, canSee, students } from '../config.js';
import { adminKey, setAdminKey, makeUser, sha256, session, sealToken } from '../auth.js';
import { testSync, isSyncUrl } from '../sync.js';
import { ghToken } from '../github.js';
import { getIndex, getSyllabus } from '../api.js';
import { getDraft, changed, saveBar, discardDraft } from './admin-draft.js';
import { askText, tokenNotice, pickStudent } from './admin.js';
import { viewersOf, givePaper, setAutoPapers, enrollNew } from './papers.js';
import { messageCard, angryStudentCard, angryListCard, alarmCard } from './mentor-notes.js';

const THEMES = ['mint', 'midnight', 'ocean', 'blossom', 'daylight'];
const TABS = [['students', '👥 Students'], ['messages', '💬 Messages'], ['tasks', '✅ Daily tasks'], ['rules', '🛡️ Test rules'], ['sync', '☁️ Cloud sync']];
let tab = 'students', selUser = null, adding = false, previewUid = null;
let spQ = '', spPage = 0, spUid = null;

const card = (title, ...kids) => h('div', { class: 'card card-pad' }, title ? h('h3', { class: 'font-extrabold mb-3' }, title) : null, ...kids);
const lbl = t => h('label', { class: 'text-xs font-bold muted mt-3 mb-1 block' }, t);
const hint = t => h('p', { class: 'text-[0.7rem] muted mt-1' }, t);
const initial = u => (u.name || u.id).replace(/^Dr\.?\s*/i, '').slice(0, 1).toUpperCase();

/** Put {nick}/{name} where the cursor is. */
function insertAt(input, token) {
  const s = input.selectionStart ?? input.value.length, e = input.selectionEnd ?? s;
  input.value = input.value.slice(0, s) + token + input.value.slice(e);
  input.focus(); input.setSelectionRange(s + token.length, s + token.length);
  input.dispatchEvent(new Event('input'));
}
const tokenChips = input => h('div', { class: 'flex gap-1.5 flex-wrap mt-1.5' }, ['{nick}', '{name}', '{time}'].map(t =>
  h('button', { type: 'button', class: 'chip chip-soft px-2 py-1 text-[0.7rem] tap', title: `Insert ${t}`, onclick: () => insertAt(input, t) }, `+ ${t}`)));

/** Live preview line for text with {nick}/{name}/{time}. */
function previewOf(text, who) {
  return /\{(nick|name|time)\}/.test(text || '') ? h('div', { class: 'text-[0.72rem] mt-1 px-2 py-1 rounded-lg', style: { background: 'rgb(var(--b500) / .1)' } }, '👀 ', personalize(text, who)) : null;
}

/** Editable, paginated list of one-line messages (quotes, cheers). */
function listEditor({ get, set, noun, placeholder, who, perPage = 5 }) {
  const box = h('div');
  let page = 0;
  const draw = () => {
    const arr = get() || [];
    const pages = Math.max(1, Math.ceil(arr.length / perPage));
    page = Math.min(page, pages - 1);
    const start = page * perPage;
    const addIn = h('input', { class: 'input py-2', placeholder, maxlength: 220 });
    const add = () => { const v = addIn.value.trim(); if (!v) return; const next = [...arr, v]; set(next); page = Math.ceil(next.length / perPage) - 1; changed(); draw(); toast(`${noun} added`, 'ok', 1500); };
    addIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    box.replaceChildren(
      h('div', { class: 'flex items-center justify-between mb-2' }, h('span', { class: 'text-xs muted' }, `${arr.length} ${noun.toLowerCase()}${arr.length === 1 ? '' : 's'} · one shows per day, in turn`)),
      arr.length ? h('div', { class: 'space-y-2' }, arr.slice(start, start + perPage).map((text, k) => {
        const i = start + k;
        const prev = h('div');
        const inp = h('input', { class: 'input py-2 text-sm', value: text, maxlength: 220, oninput: e => { arr[i] = e.target.value; prev.replaceChildren(previewOf(e.target.value, who()) || ''); changed(); }, onchange: e => { if (!e.target.value.trim()) { arr.splice(i, 1); set(arr); changed(); draw(); } } });
        prev.replaceChildren(previewOf(text, who()) || '');
        return h('div', { class: 'flex gap-2 items-start' },
          h('span', { class: 'w-6 flex-none text-[0.7rem] muted font-bold pt-3 text-right' }, `${i + 1}.`),
          h('div', { class: 'min-w-0 flex-1' }, inp, prev),
          h('button', { class: 'icon-btn flex-none mt-0.5', 'aria-label': `Delete ${noun.toLowerCase()} ${i + 1}`, onclick: () => { arr.splice(i, 1); set(arr); changed(); draw(); } }, icon('trash', 'w-4 h-4')));
      })) : h('p', { class: 'text-sm muted py-2' }, `No ${noun.toLowerCase()}s yet.`),
      pages > 1 ? h('div', { class: 'flex items-center justify-center gap-3 mt-3' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous page', disabled: page === 0, onclick: () => { page--; draw(); } }, icon('left', 'w-4 h-4')),
        h('span', { class: 'text-xs font-bold muted tabular' }, `Page ${page + 1} of ${pages}`),
        h('button', { class: 'icon-btn', 'aria-label': 'Next page', disabled: page >= pages - 1, onclick: () => { page++; draw(); } }, icon('right', 'w-4 h-4'))) : null,
      h('div', { class: 'mt-3 pt-3', style: { borderTop: '1px solid rgb(var(--line) / .08)' } },
        h('div', { class: 'flex gap-2' }, addIn, h('button', { class: 'btn btn-primary py-2 flex-none', onclick: add }, '+ Add')),
        tokenChips(addIn)));
  };
  draw();
  return box;
}

/** Controls → Students → Papers: "Give all papers" / "Only the ones I tick" + a searchable tick list of every paper. */
function studentPapers(draft, u, index, onChange) {
  const PER = 8;
  const box = h('div');
  const papers = [...index.dpps.map(p => ({ ...p, kind: 'dpp' })), ...index.exams.map(p => ({ ...p, kind: 'exam' }))]
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
  const ids = papers.map(p => p.id);
  if (spUid !== u.id) { spUid = u.id; spQ = ''; spPage = 0; }
  const search = h('input', { class: 'input py-2 pl-9 text-sm', type: 'search', placeholder: 'Search papers…', value: spQ, 'aria-label': 'Search papers' });
  const listBox = h('div');
  const head = h('div');
  const nick = u.nickname || u.name;
  const tick = on => h('span', { class: `check flex-none ${on ? 'on' : ''}` }, on ? icon('check', 'w-4 h-4') : null);
  const drawHead = () => {
    const auto = u.allPapers !== false;
    const n = papers.filter(p => viewersOf(draft, p.id).includes(u.id)).length;
    head.replaceChildren(
      h('div', { class: 'seg seg-fill', role: 'group', 'aria-label': 'How they get papers' },
        h('button', { 'aria-pressed': String(auto), title: 'Give all papers, now and new ones', onclick: () => { if (auto) return; setAutoPapers(draft, u.id, true, ids, true); onChange(); draw(); toast(`${nick} now gets every paper, including new ones.`, 'ok'); } }, '📚 All papers'),
        h('button', { 'aria-pressed': String(!auto), title: 'Only the papers I tick', onclick: () => { if (!auto) return; setAutoPapers(draft, u.id, false, ids); onChange(); draw(); toast(`New papers go to ${nick} only when you tick them. Nothing they have now changed.`, 'ok', 4000); } }, '☑️ Only ticked')),
      h('p', { class: 'text-[0.7rem] muted mt-1.5' }, auto ? 'Gets every paper, and new ones automatically. Untick any paper below to keep it from them.' : 'Gets only the papers ticked below (or in Papers → 👥). New papers wait for your tick.'),
      h('div', { class: 'flex items-center justify-between gap-2 mt-3 flex-wrap' },
        h('div', { class: 'text-sm' }, h('b', { class: 'tabular' }, `${n} of ${papers.length}`), ' papers given'),
        h('a', { href: '#/admin/papers', class: 'text-xs font-bold text-brand-300' }, 'Open Papers →')));
  };
  const drawList = () => {
    const needle = spQ.trim().toLowerCase();
    const rows = papers.filter(p => !needle || [p.title, p.id, p.topic, ...(p.chapters || []), ...(p.subjects || [p.subject])].join(' ').toLowerCase().includes(needle));
    const pages = Math.max(1, Math.ceil(rows.length / PER));
    spPage = Math.min(spPage, pages - 1);
    const shown = pageSlice(rows, spPage, PER);
    const allOn = rows.length > 0 && rows.every(p => viewersOf(draft, p.id).includes(u.id));
    const setMany = (list, on) => { list.forEach(p => givePaper(draft, p.id, u.id, on)); onChange(); draw(); };
    listBox.replaceChildren(
      rows.length ? h('div', { class: 'flex items-center gap-2 mt-2 flex-wrap' },
        h('button', { class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: () => setMany(rows, !allOn) }, allOn ? `Untick all ${needle ? 'found' : ''} (${rows.length})` : `Tick all ${needle ? 'found' : ''} (${rows.length})`)) : null,
      rows.length ? h('div', { class: 'mt-2 rounded-2xl overflow-hidden', style: { background: 'rgb(var(--line) / .035)' } }, shown.map((p, i) => {
        const on = viewersOf(draft, p.id).includes(u.id);
        const hidden = !!draft.papers?.[p.id]?.hidden;
        return h('button', { class: 'acc-row rounded-none', style: i ? { borderTop: '1px solid rgb(var(--line) / .06)' } : null, 'aria-pressed': String(on), onclick: () => { givePaper(draft, p.id, u.id, !on); onChange(); draw(); } },
          tick(on),
          h('div', { class: 'min-w-0 flex-1' },
            h('div', { class: 'font-semibold text-sm truncate', title: p.title }, `${p.kind === 'exam' ? '🏆' : '📝'} ${p.title}`),
            h('div', { class: 'text-[0.7rem] muted truncate' }, [p.date ? niceDate(p.date) : null, `${p.questionCount} Qs`, hidden ? '🙈 hidden from everyone' : null].filter(Boolean).join(' · '))));
      })) : h('p', { class: 'text-sm muted py-3 text-center' }, papers.length ? 'No paper matches.' : 'No papers yet.'),
      pager(rows.length, spPage, PER, n => { spPage = n; drawList(); }));
  };
  const draw = () => { drawHead(); drawList(); };
  search.addEventListener('input', () => { spQ = search.value; spPage = 0; drawList(); });
  draw();
  box.append(head, h('div', { class: 'relative mt-3' }, h('span', { class: 'absolute left-3 top-1/2 -translate-y-1/2 muted' }, icon('search', 'w-4 h-4')), search), listBox);
  return box;
}

// ---------------------------------------------------------------- students
function studentsTab(draft, box, index) {
  const me = session();
  const all = () => draft.users ||= [];
  const nPapers = [...index.dpps, ...index.exams];
  const redraw = () => studentsTab(draft, box, index);

  if (adding) { box.replaceChildren(addUserForm(draft, redraw)); return; }
  if (!all().some(x => x.id === selUser)) selUser = (all().find(x => x.role !== 'admin') || all()[0])?.id || null;
  const u = all().find(x => x.id === selUser);
  const picker = h('div', { class: 'card px-4 py-3 flex items-center gap-2 flex-wrap mb-4' },
    h('span', { class: 'text-xs font-bold muted uppercase tracking-wider' }, 'User'),
    h('div', { class: 'flex-1 min-w-[12rem]' }, dropdown({ value: selUser, label: 'Choose a user', title: 'Choose a user', search: true, placeholder: 'Search by name or ID…', onChange: v => { selUser = v; redraw(); },
      options: [...all().filter(x => x.role !== 'admin'), ...all().filter(x => x.role === 'admin')].map(x => x.role === 'admin'
        ? { value: x.id, group: 'Admins', label: `${x.name}${x.id === me?.uid ? ' (you)' : ''}`, sub: `ID ${x.id} · admin` }
        : { value: x.id, group: 'Students', label: x.name, sub: [x.nickname ? `“${x.nickname}”` : null, `ID ${x.id}`, x.allPapers === false ? 'assigned papers only' : null].filter(Boolean).join(' · '), badge: `${nPapers.filter(p => canSee(p.id, x.id, draft)).length}/${nPapers.length} papers` }) })),
    h('button', { class: 'btn btn-primary text-sm py-2 flex-none', onclick: () => { adding = true; redraw(); } }, '+ Add user'));
  if (!u) { box.replaceChildren(picker, emptyState('user', 'No users yet', 'Add the first one.')); return; }
  const isStu = u.role !== 'admin';
  const who = () => ({ uid: u.id, name: u.name, nickname: u.nickname });
  const field = (label, value, set, ph, type = 'text') => h('div', null, lbl(label), h('input', { class: 'input py-2', type, value: value || '', placeholder: ph, oninput: e => { set(e.target.value.trim()); changed(); }, onchange: () => redraw() }));
  const sections = [];

  sections.push(card(null,
    h('div', { class: 'flex items-center gap-3' },
      h('div', { class: 'w-14 h-14 rounded-2xl grid place-items-center font-extrabold text-2xl flex-none', style: { background: isStu ? 'rgb(var(--b500) / .18)' : 'rgb(245 158 11 / .18)' } }, initial(u)),
      h('div', { class: 'min-w-0' }, h('div', { class: 'text-xl font-extrabold truncate' }, u.name), h('div', { class: 'text-xs muted' }, `ID ${u.id} · ${isStu ? 'Student' : 'Admin'}`))),
    isStu ? h('button', { class: 'btn btn-ghost w-full text-sm py-2 mt-3', onclick: () => pickStudent(u.id) }, icon('grid', 'w-4 h-4'), 'View progress & live activity') : null));

  sections.push(card('🪪 Profile',
    h('div', { class: 'grid grid-cols-2 gap-2' },
      field('Display name', u.name, v => { if (v) u.name = v; }, 'Dr. Sonali Gupta'),
      field('Nickname ({nick})', u.nickname, v => { if (v) u.nickname = v; else delete u.nickname; }, 'Radha')),
    hint('The nickname is used wherever you write {nick}: greetings, cheers, the announcement and task titles.'),
    lbl('Role'),
    h('div', { class: 'seg' }, [['student', 'Student'], ['admin', 'Admin']].map(([r, l]) => h('button', { 'aria-pressed': String((u.role === 'admin' ? 'admin' : 'student') === r), onclick: () => {
      if (u.id === me?.uid && r !== 'admin') { toast("You can't remove your own admin role.", 'bad'); return; }
      if (r === 'student' && all().filter(x => x.role === 'admin').length <= 1) { toast('Keep at least one admin.', 'bad'); return; }
      u.role = r; changed(); redraw();
    } }, l))),
    isStu ? h('div', null, lbl('Default theme (they can still change it in Settings)'),
      h('div', { class: 'seg' }, THEMES.map(t => h('button', { 'aria-pressed': String((u.theme || 'midnight') === t), onclick: () => { if (t === 'midnight') delete u.theme; else u.theme = t; changed(); redraw(); } }, t[0].toUpperCase() + t.slice(1))))) : null));

  if (isStu) {
    // greetings
    const ticked = new Set(u.greetings || []);
    const custom = (u.greetings || []).filter(g => !GREETING_PRESETS.includes(g));
    const setList = list => { if (list.length) u.greetings = list; else delete u.greetings; changed(); redraw(); };
    const row = (g, isCustom) => h('div', { class: 'flex items-center gap-2' },
      h('button', { class: 'flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg px-2 py-2 tap', 'aria-pressed': String(ticked.has(g)), onclick: () => setList(ticked.has(g) ? (u.greetings || []).filter(x => x !== g) : [...(u.greetings || []), g]) },
        h('span', { class: `check flex-none ${ticked.has(g) ? 'on' : ''}`, style: { width: '1.3rem', height: '1.3rem' } }, ticked.has(g) ? icon('check', 'w-3 h-3') : null),
        h('span', { class: 'text-sm leading-snug min-w-0' }, personalize(g, who()))),
      isCustom ? h('button', { class: 'icon-btn flex-none', 'aria-label': 'Delete greeting', onclick: () => setList((u.greetings || []).filter(x => x !== g)) }, icon('trash', 'w-4 h-4')) : null);
    const gIn = h('input', { class: 'input py-2', placeholder: 'Write your own, e.g. Rise and shine, {nick} ☀️', maxlength: 90 });
    const addG = () => { const v = gIn.value.trim(); if (!v) return; if ((u.greetings || []).includes(v)) { toast('Already added'); return; } setList([...(u.greetings || []), v]); };
    gIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addG(); } });
    const pool = (u.greetings || []).length ? u.greetings : [GREETING_PRESETS[0]];
    const today = personalize(pool[Math.floor(Date.parse(localDate() + 'T12:00:00') / 86400000) % pool.length], who());
    sections.push(card('👋 Greeting on the home screen',
      hint('Tick one or more. If you tick several, a different one shows each day.'),
      h('div', { class: 'space-y-0.5 mt-1' }, GREETING_PRESETS.map(g => row(g, false)), custom.map(g => row(g, true))),
      h('div', { class: 'flex gap-2 mt-2' }, gIn, h('button', { class: 'btn btn-ghost py-2 flex-none', onclick: addG }, '+ Add')), tokenChips(gIn),
      h('div', { class: 'rounded-xl px-3 py-2.5 mt-3', style: { background: 'rgb(var(--b500) / .1)' } },
        h('div', { class: 'text-[0.65rem] uppercase tracking-wider font-bold muted' }, 'Today they see'),
        h('div', { class: 'font-semibold text-sm mt-0.5' }, today), h('div', { class: 'text-lg font-extrabold' }, u.name))));

    // mentor message + missed-day (😠) messages for this student
    const kit = { hint, tokenChips, previewOf, listEditor };
    sections.push(messageCard(draft, u, kit), alarmCard(draft, u, kit), angryStudentCard(draft, u, kit));

    // papers: one tick per paper; same data as Papers → 👥 (config.papers[id].only)
    sections.push(card('📚 Papers', studentPapers(draft, u, index, () => { changed(); })));
  }

  // password
  const pwIn = h('input', { class: 'input py-2', type: 'text', placeholder: 'New password (8+ characters)', autocomplete: 'off' });
  sections.push(card('🔒 Password',
    hint(isStu ? 'Only you can change it. They will need to sign in again.' : 'Changing an admin password also re-locks the saved GitHub token with the new password.'),
    h('div', { class: 'flex gap-2 mt-2' }, pwIn, h('button', { class: 'btn btn-ghost py-2 flex-none', onclick: async () => {
      const pw = pwIn.value; if (pw.length < 8) { toast('Use at least 8 characters', 'bad'); return; }
      const fresh = await makeUser(u.id, u.name, u.role, pw);
      Object.assign(u, { salt: fresh.salt, hash: fresh.hash });
      if (u.role === 'admin') {
        if (u.id === me?.uid && ghToken()) { u.vault = await sealToken(ghToken(), pw); setAdminKey(pw); }
        else delete u.vault;
        u._vaultReset = true;
      }
      changed(); pwIn.value = ''; toast('Password set. Save & publish to apply.', 'ok');
    } }, 'Set'))));

  // danger zone
  sections.push(card('⚠️ Careful',
    h('div', { class: 'grid gap-2' },
      isStu ? h('button', { class: 'btn btn-ghost text-sm py-2', onclick: async () => {
        if (!await confirmDialog({ title: `Fresh start for ${u.name}?`, body: 'All their attempts, Mistake Bank, streak, ticks and study time will be erased on every device the next time the app opens (within about a minute if it is already open). This cannot be undone.', ok: 'Erase progress', danger: true })) return;
        u.resetAt = Date.now(); changed(); toast('Fresh start set. Save & publish to apply.', 'ok'); redraw();
      } }, '🧹 Fresh start (erase progress)') : null,
      isStu && u.resetAt ? hint(`Last fresh start: ${new Date(u.resetAt).toLocaleString()}`) : null,
      u.id !== me?.uid ? h('button', { class: 'btn btn-ghost text-sm py-2 text-rose-400', onclick: async () => {
        if (u.role === 'admin' && all().filter(x => x.role === 'admin').length <= 1) { toast('Keep at least one admin.', 'bad'); return; }
        if (!await confirmDialog({ title: `Remove ${u.name}?`, body: 'They will not be able to sign in. Their progress on their phone is kept until you add them back.', ok: 'Remove', danger: true })) return;
        draft.users = all().filter(x => x !== u); changed(); selUser = null; redraw();
      } }, '🗑 Remove this user') : null)));

  box.replaceChildren(picker, h('div', { class: 'space-y-4' }, sections));
}

function addUserForm(draft, done) {
  const f = { id: '', name: '', nick: '', pw: '', role: 'student' };
  const inp = (key, ph, type = 'text') => h('input', { class: 'input py-2', type, placeholder: ph, autocomplete: 'off', oninput: e => { f[key] = e.target.value; } });
  const roleSeg = h('div', { class: 'seg' }, [['student', 'Student'], ['admin', 'Admin']].map(([r, l]) => h('button', { 'aria-pressed': String(f.role === r), onclick: e => { f.role = r; roleSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, l)));
  return h('div', null,
    h('button', { class: 'text-sm font-bold text-brand-300 mb-3 flex items-center gap-1', onclick: () => { adding = false; done(); } }, icon('left', 'w-4 h-4'), 'Back'),
    card('➕ Add a user',
      h('div', { class: 'grid grid-cols-2 gap-2' },
        h('div', null, lbl('Sign-in ID'), inp('id', 'e.g. priya')),
        h('div', null, lbl('Password (8+)'), inp('pw', 'they sign in with this'))),
      h('div', { class: 'grid grid-cols-2 gap-2' },
        h('div', null, lbl('Display name'), inp('name', 'e.g. Dr. Priya Sharma')),
        h('div', null, lbl('Nickname (optional)'), inp('nick', 'e.g. Priyu'))),
      lbl('Role'), roleSeg,
      hint('New students get every paper automatically and the Mint theme; change it after adding.'),
      h('button', { class: 'btn btn-primary w-full mt-4', onclick: async () => {
        const id = f.id.trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,30}$/.test(id)) { toast('ID: 3–30 lowercase letters, digits, . _ -', 'bad', 4000); return; }
        if ((draft.users || []).some(u => u.id === id)) { toast('That ID already exists', 'bad'); return; }
        if (!f.name.trim()) { toast('Add a display name', 'bad'); return; }
        if (f.pw.length < 8) { toast('Password needs at least 8 characters', 'bad'); return; }
        const u = await makeUser(id, f.name, f.role, f.pw);
        if (f.nick.trim()) u.nickname = f.nick.trim();
        if (f.role !== 'admin') u.theme = 'mint';
        (draft.users ||= []).push(u);
        if (u.role !== 'admin') enrollNew(draft, u.id); // gets what everyone else on "All papers" has
        changed(); adding = false; selUser = id; done();
        toast(`${u.name} added. Save & publish so they can sign in.`, 'ok', 4000);
      } }, 'Add user')));
}

// ---------------------------------------------------------------- messages
function messagesTab(draft, box) {
  const st = students(draft);
  previewUid = st.some(u => u.id === previewUid) ? previewUid : st[0]?.id;
  const who = () => { const u = (draft.users || []).find(x => x.id === previewUid) || {}; return { uid: u.id, name: u.name, nickname: u.nickname }; };
  draft.goals ||= {}; draft.texts ||= {};
  const num = (obj, key, ph) => h('input', { class: 'input py-2', type: 'number', min: 0, max: 1000, placeholder: ph, value: obj[key] ?? '', oninput: e => { const v = parseInt(e.target.value, 10); if (Number.isFinite(v) && v > 0) obj[key] = v; else delete obj[key]; changed(); } });
  const annPrev = h('div');
  const ann = h('textarea', { class: 'input', rows: 2, style: { fontFamily: 'inherit', fontSize: '.9rem' }, oninput: e => { draft.announcement = e.target.value; annPrev.replaceChildren(previewOf(e.target.value, who()) || ''); changed(); } }, draft.announcement || '');
  annPrev.replaceChildren(previewOf(draft.announcement, who()) || '');
  const txt = (key, label, ph) => { const p = h('div'); const i = h('input', { class: 'input py-2', placeholder: ph, value: draft.texts[key] || '', oninput: e => { if (e.target.value.trim()) draft.texts[key] = e.target.value; else delete draft.texts[key]; p.replaceChildren(previewOf(e.target.value, who()) || ''); changed(); } }); p.replaceChildren(previewOf(draft.texts[key], who()) || ''); return h('div', null, lbl(label), i, p); };

  box.replaceChildren(h('div', { class: 'space-y-4' },
    st.length > 1 ? h('div', { class: 'flex items-center gap-2 flex-wrap' }, h('span', { class: 'text-xs font-bold muted' }, 'Preview as'),
      h('div', { class: 'seg' }, st.map(u => h('button', { 'aria-pressed': String(u.id === previewUid), onclick: () => { previewUid = u.id; messagesTab(draft, box); } }, u.nickname || u.name)))) : null,
    card('📣 Home screen',
      lbl('NEET exam date (countdown)'), h('input', { class: 'input', type: 'date', value: draft.examDate || '2027-05-02', onchange: e => { draft.examDate = e.target.value; changed(); } }),
      lbl('Announcement (top of the home screen; leave empty to show a cheer instead)'), ann, tokenChips(ann), annPrev,
      h('div', { class: 'grid grid-cols-2 gap-2' }, h('div', null, lbl('Daily study goal (minutes)'), num(draft.goals, 'studyMinutes', 'e.g. 120')), h('div', null, lbl('Daily questions goal'), num(draft.goals, 'questions', 'e.g. 45'))),
      hint('A day in Daily tasks can have its own goals.')),
    card('💡 Quotes', listEditor({ get: () => draft.quotes, set: a => { draft.quotes = a; }, noun: 'Quote', placeholder: 'Add a quote…', who })),
    card('💜 Cheering messages', hint('Tap + {nick} to drop in the nickname; the 👀 line shows how it reads.'), h('div', { class: 'mt-2' }, listEditor({ get: () => draft.cheers, set: a => { draft.cheers = a; }, noun: 'Cheer', placeholder: 'e.g. You are doing great, {nick}! 💪', who }))),
    angryListCard(draft, who, { hint, tokenChips, previewOf, listEditor }),
    card('✏️ Other wording',
      txt('taskChip', 'Task badge', "Today's task"),
      txt('allDone', 'When every task is done', '🎉 All done for today, {nick}!'),
      txt('noTask', 'On days with no task', 'No task today…'),
      txt('goalTitle', 'Goals card title', "Today's goals"),
      txt('popupHello', 'Pop-up greeting when she opens the app', 'Hey {nick}! Here is your plan for today'))));
}

// ---------------------------------------------------------------- daily tasks
let openDay = null, taskPage = 0, taskSort = 'new';
const TASKS_PER = 8;
function tasksTab(draft, box, index, syl) {
  const t = (draft.tasks ||= {});
  const dated = Object.keys(t).filter(k => k !== 'default').sort((a, b) => taskSort === 'old' ? a.localeCompare(b) : b.localeCompare(a));
  const pages = Math.max(1, Math.ceil(dated.length / TASKS_PER)); taskPage = Math.min(taskPage, pages - 1);
  const keys = [...(t.default ? ['default'] : []), ...pageSlice(dated, taskPage, TASKS_PER)];
  openDay ??= t[localDate()] ? localDate() : null;
  const redraw = () => tasksTab(draft, box, index, syl);
  const paperOpts = type => [...(type === 'dpp' ? [['latest', '⭐ Latest DPP (automatic)']] : []), ...(type === 'exam' ? index.exams : index.dpps).map(p => [p.id, p.title])];
  const num = (obj, key, ph) => h('input', { class: 'input py-2', type: 'number', min: 0, max: 1000, placeholder: ph, value: obj[key] ?? '', oninput: e => { const v = parseInt(e.target.value, 10); if (Number.isFinite(v) && v > 0) obj[key] = v; else delete obj[key]; changed(); } });
  const addIn = h('input', { class: 'input py-2 min-w-0 flex-1', type: 'date', value: (() => { const x = new Date(); x.setDate(x.getDate() + 1); return localDate(x); })() });
  const st = students(draft);

  const marks = {}; dated.forEach(k => { marks[k] = (t[k].items || []).length || 1; });
  const cal = calendar({ marks, selected: openDay && openDay !== 'default' ? openDay : null, title: 'Plans', onPick: d => {
    if (!d) { openDay = null; redraw(); return; }
    if (!t[d]) { addIn.value = d; toast(`No plan on ${niceDate(d)} yet. Press + Add day to make one.`, '', 3000); return; }
    openDay = d; const at = dated.indexOf(d); if (at >= 0) taskPage = Math.floor(at / TASKS_PER); redraw();
  } });
  box.replaceChildren(h('div', { class: 'space-y-4' },
    foldable('📅 Calendar of plans', cal, false),
    card('📅 Plan a day',
      hint('"default" shows on any day that has no plan of its own. Titles and messages can use {nick}.'),
      h('div', { class: 'flex gap-2 mt-2' }, addIn, h('button', { class: 'btn btn-primary py-2 flex-none', onclick: () => { const k = addIn.value; if (!k) return; t[k] ||= { title: `Plan for ${niceDate(k)}`, message: '', items: [{ type: 'dpp', id: 'latest' }] }; openDay = k; changed(); redraw(); } }, '+ Add day'))),
    h('div', { class: 'flex items-center justify-between gap-2' }, h('span', { class: 'text-xs muted' }, `${dated.length} planned day(s)`),
      dropdown({ value: taskSort, label: 'Sort days', size: 'sm', options: [{ value: 'new', label: 'Latest first' }, { value: 'old', label: 'Earliest first' }], onChange: v => { taskSort = v; taskPage = 0; redraw(); } })),
    h('div', { class: 'space-y-2' }, keys.map(k => {
      const task = t[k];
      const isOpen = openDay === k;
      const head = h('button', { class: 'w-full flex items-center gap-2 text-left', 'aria-expanded': String(isOpen), onclick: () => { openDay = isOpen ? null : k; redraw(); } },
        h('span', { class: `chip ${k === localDate() ? 'chip-soft' : ''}` }, k === 'default' ? 'default' : k === localDate() ? `Today · ${niceDate(k)}` : niceDate(k)),
        h('span', { class: 'font-bold text-sm flex-1 truncate' }, task.title || ''),
        h('span', { class: 'text-xs muted flex-none' }, `${(task.items || []).length} item(s)`),
        h('span', { class: 'w-8 h-8 grid place-items-center flex-none' }, icon(isOpen ? 'x' : 'right', 'w-4 h-4 muted')));
      if (!isOpen) return h('div', { class: 'card px-3 py-2' }, head);
      task.items ||= [];
      return h('div', { class: 'card px-4 py-3' }, head,
        lbl('Title'), h('input', { class: 'input py-2', value: task.title || '', oninput: e => { task.title = e.target.value; changed(); } }),
        lbl('Message for her (optional)'), h('input', { class: 'input py-2', value: task.message || '', placeholder: 'e.g. Focus on units today, {nick}!', oninput: e => { task.message = e.target.value; changed(); } }),
        h('div', { class: 'grid grid-cols-2 gap-2' }, h('div', null, lbl('Study goal (min)'), num((task.goals ||= {}), 'studyMinutes', 'use default')), h('div', null, lbl('Questions goal'), num(task.goals, 'questions', 'use default'))),
        lbl('What to do'),
        h('div', { class: 'space-y-2' }, task.items.map((it, i) => {
          const type = h('div', { class: 'w-32 flex-none' }, dropdown({ value: it.type, label: 'Item type', search: false, options: [{ value: 'dpp', label: '📝 DPP' }, { value: 'exam', label: '🏆 Exam' }, { value: 'todo', label: '✅ To-do' }, { value: 'study', label: '📖 Study topic' }], onChange: v => { task.items[i] = v === 'todo' ? { type: 'todo', text: '' } : v === 'study' ? { type: 'study', subject: 'Physics', chapter: '', topic: '' } : { type: v, id: v === 'dpp' ? 'latest' : (index.exams[0]?.id || '') }; changed(); redraw(); } }));
          let val, warn = null;
          if (it.type === 'study') {
            // one topic (or a whole chapter) from the syllabus: she ticks it when studied
            const opts = [];
            for (const s of ['Physics', 'Chemistry', 'Biology']) for (const c of (syl?.subjects?.[s] || []).filter(x => x.status !== 'extra')) {
              opts.push({ value: JSON.stringify([s, c.name, '']), label: `${c.name} (whole chapter)`, sub: s, group: s });
              for (const t of c.topics) opts.push({ value: JSON.stringify([s, c.name, t]), label: t, sub: `${s} · ${c.name}`, group: s });
            }
            val = dropdown({ value: JSON.stringify([it.subject || '', it.chapter || '', it.topic || '']), label: 'Topic', title: 'Choose a topic to study', search: true, placeholder: 'Search topics or chapters…', options: opts.length ? opts : [{ value: '', label: 'Syllabus not loaded' }],
              onChange: v => { const [s, c, t] = JSON.parse(v); Object.assign(it, { subject: s, chapter: c, topic: t }); if (!t) delete it.topic; changed(); redraw(); } });
            if (!it.chapter) warn = h('p', { class: 'text-[0.7rem] text-amber-400 mt-1' }, 'Pick a topic.');
          } else if (it.type === 'todo') val = h('input', { class: 'input py-2', placeholder: 'e.g. Read NCERT Ch 5, pages 70–80', value: it.text || '', oninput: e => { it.text = e.target.value; changed(); } });
          else {
            const papersOf = it.type === 'exam' ? index.exams : index.dpps;
            val = dropdown({ value: it.id, label: 'Paper', title: it.type === 'exam' ? 'Choose an exam' : 'Choose a DPP', search: true, placeholder: 'Search papers…', onChange: v => { it.id = v; changed(); redraw(); },
              options: paperOpts(it.type).map(([v, l]) => { const p = papersOf.find(x => x.id === v); return { value: v, label: l, sub: p ? [p.date ? niceDate(p.date) : null, `${p.questionCount} Qs`, (p.subjects || [p.subject]).join(', ')].filter(Boolean).join(' · ') : 'whatever DPP is newest that day' }; }) });
            if (it.id !== 'latest') { const missing = st.filter(u => !canSee(it.id, u.id, draft)); if (missing.length) warn = h('p', { class: 'text-[0.7rem] text-amber-400 mt-1' }, `⚠️ Not given to ${missing.map(u => u.nickname || u.name).join(', ')}; they won't see it. Change in Papers.`); }
          }
          return h('div', null, h('div', { class: 'flex gap-2 items-center' }, type, h('div', { class: 'min-w-0 flex-1' }, val),
            h('button', { class: 'icon-btn flex-none', 'aria-label': 'Remove item', onclick: () => { task.items.splice(i, 1); changed(); redraw(); } }, icon('trash', 'w-4 h-4'))), warn);
        })),
        h('div', { class: 'flex gap-2 mt-3 flex-wrap' },
          h('button', { class: 'btn btn-ghost py-2 text-sm flex-1', onclick: () => { task.items.push({ type: 'dpp', id: 'latest' }); changed(); redraw(); } }, '+ Paper'),
          h('button', { class: 'btn btn-ghost py-2 text-sm flex-1', onclick: () => { task.items.push({ type: 'todo', text: '' }); changed(); redraw(); } }, '+ To-do'),
          h('button', { class: 'btn btn-ghost py-2 text-sm flex-1', onclick: () => { task.items.push({ type: 'study', subject: 'Physics', chapter: '', topic: '' }); changed(); redraw(); } }, '+ Study topic'),
          k !== 'default' ? h('button', { class: 'btn btn-ghost py-2 text-sm text-rose-400', onclick: async () => { if (await confirmDialog({ title: `Delete ${niceDate(k)}?`, body: 'This day\'s plan is removed (the papers stay).', ok: 'Delete', danger: true })) { delete t[k]; changed(); redraw(); } } }, icon('trash', 'w-4 h-4'), 'Day') : null));
    })),
    pager(dated.length, taskPage, TASKS_PER, p => { taskPage = p; redraw(); })));
}

// ---------------------------------------------------------------- rules
function rulesTab(draft, box) {
  box.replaceChildren(h('div', { class: 'space-y-4' }, ['dpp', 'exam'].map(kind => {
    const r = (draft.rules ||= {})[kind] ||= { strict: true, maxExits: 3, fullscreen: true, camera: 'optional' };
    const redraw = () => rulesTab(draft, box);
    const row = (label, sub, ctl) => h('div', { class: 'flex items-center justify-between gap-3 py-2' }, h('div', null, h('div', { class: 'text-sm font-semibold' }, label), sub ? h('div', { class: 'text-[0.7rem] muted' }, sub) : null), ctl);
    return card(kind === 'exam' ? '🏆 Exams' : '📝 DPPs & practice',
      row('Screen-leave warnings', 'Counts each time she leaves the test screen', toggle(r.strict !== false, v => { r.strict = v; changed(); }, 'strict')),
      row('Force fullscreen', null, toggle(r.fullscreen !== false, v => { r.fullscreen = v; changed(); }, 'fullscreen')),
      row('Exits before auto-submit', null, h('div', { class: 'seg' }, [1, 2, 3, 4, 5].map(n => h('button', { 'aria-pressed': String(r.maxExits === n), onclick: () => { r.maxExits = n; changed(); redraw(); } }, String(n))))),
      row('Focus camera', 'Eye-tracking during the test', h('div', { class: 'seg' }, ['off', 'optional', 'required'].map(c => h('button', { 'aria-pressed': String(r.camera === c), onclick: () => { r.camera = c; changed(); redraw(); } }, c)))));
  })));
}

// ---------------------------------------------------------------- cloud sync
function syncTab(draft, box) {
  const syncIn = h('input', { class: 'input mt-2', placeholder: 'https://script.google.com/macros/s/…/exec', value: draft.sync?.url || '', oninput: e => { (draft.sync ||= {}).url = e.target.value.trim(); syncMsg.textContent = ''; changed(); } });
  const syncMsg = h('p', { class: 'text-xs mt-2 font-semibold' });
  const needKey = async () => { const k = adminKey() || await askText('Admin password', 'Your admin password. It is turned into a one-way key inside the script; the password itself is not copied.', 'password'); if (k) setAdminKey(k); return k; };
  const copyScript = h('button', { class: 'btn btn-primary w-full text-sm py-2.5', onclick: async () => {
    const k = await needKey(); if (!k) return;
    try {
      const r = await fetch('backend/apps-script.gs', { cache: 'no-cache' }); if (!r.ok) throw new Error('Could not load the script (' + r.status + ')');
      const code = (await r.text()).replace("'PASTE_YOUR_ADMIN_KEY_SHA256_HERE'", `'${await sha256(k)}'`);
      await navigator.clipboard.writeText(code); toast('Script copied, with your key filled in ✓', 'ok'); copyScript.lastChild.textContent = '✓ Copied. Now do step 2';
    } catch (e) { toast(e.message, 'bad', 5000); }
  } }, icon('download', 'w-4 h-4'), h('span', null, 'Copy the script (your key is filled in)'));
  const testBtn = h('button', { class: 'btn btn-ghost w-full text-sm py-2.5', onclick: async () => {
    const k = await needKey(); if (!k) return;
    testBtn.disabled = true; syncMsg.className = 'text-xs mt-2 font-semibold muted'; syncMsg.textContent = 'Testing…';
    const r = await testSync(syncIn.value, k);
    syncMsg.className = `text-xs mt-2 font-semibold ${r.ok ? 'text-emerald-400' : 'text-rose-400'}`;
    syncMsg.textContent = r.ok ? `${r.msg} Now press Save & publish.` : r.msg;
    testBtn.disabled = false;
  } }, 'Test connection');
  const step = (n, ...kids) => h('li', { class: 'flex gap-2.5 text-xs leading-relaxed' }, h('span', { class: 'w-5 h-5 flex-none rounded-full grid place-items-center text-[0.65rem] font-extrabold', style: { background: 'rgb(var(--b500) / .2)' } }, String(n)), h('div', { class: 'min-w-0 flex-1' }, ...kids));
  const on = isSyncUrl(draft.sync?.url);
  box.replaceChildren(card('☁️ See her progress live',
    h('div', { class: `rounded-xl px-3 py-2 mb-3 text-xs font-semibold ${on ? 'text-emerald-400' : 'text-amber-400'}`, style: { background: on ? 'rgb(16 185 129 / .1)' : 'rgb(245 158 11 / .1)' } },
      on ? '● On. Her tests, ticks, screen exits and study time reach your Dashboard within seconds.' : '○ Off. Her progress stays only on her phone, so your Dashboard cannot see it. Setup is free and takes about 5 minutes, once.'),
    h('ol', { class: 'space-y-3' },
      step(1, copyScript),
      step(2, 'Open ', h('a', { href: 'https://sheets.new', target: '_blank', rel: 'noopener', class: 'font-bold text-brand-300 underline' }, 'a new Google Sheet ↗'), ' (your own Google account). Menu ', h('b', null, 'Extensions → Apps Script'), '. Delete what is there, paste, and press 💾 Save.'),
      step(3, h('b', null, 'Deploy → New deployment'), ' → ⚙️ type ', h('b', null, 'Web app'), ' → Execute as ', h('b', null, 'Me'), ', Who has access ', h('b', null, 'Anyone'), ' → Deploy. Allow access (Advanced → Go to project → Allow). Copy the ', h('b', null, 'Web app URL'), ' and paste it here:', syncIn),
      step(4, testBtn, syncMsg),
      step(5, h('b', null, 'Save & publish'), ' below. Her app switches sync on the next time it opens, and uploads everything she has already done.')),
    hint('Her data goes only to your Google Sheet: nothing public, no third party. If you change the admin password later, copy the script again and use "Manage deployments → Edit → New version".')));
}

// ---------------------------------------------------------------- page
export default async function controls(view, sub, who) {
  if (TABS.some(([id]) => id === sub)) tab = sub;
  if (sub === 'students' && who) { selUser = who; adding = false; }
  const draft = await getDraft();
  const [index, syl] = await Promise.all([getIndex().catch(() => ({ dpps: [], exams: [] })), getSyllabus().catch(() => null)]);
  view.append(h('div', { class: 'flex items-start justify-between gap-3 mb-4 fade-up flex-wrap' },
    h('div', null, h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Controls'), h('p', { class: 'muted text-sm' }, 'Everything she sees. Changes go live after Save & publish.')),
    h('button', { class: 'btn btn-ghost text-sm py-2', onclick: async () => { if (await confirmDialog({ title: 'Discard unsaved edits?', body: 'Go back to the settings that are live now.', ok: 'Discard', danger: true })) { discardDraft(); selUser = null; adding = false; dispatchEvent(new HashChangeEvent('hashchange')); } } }, icon('refresh', 'w-4 h-4'), 'Discard edits')));
  if (!ghToken()) view.append(tokenNotice());

  const wrap = h('div', { class: 'max-w-3xl' });
  const body = h('div');
  const tabBar = h('div', { class: 'seg mb-4', role: 'tablist' });
  const drawTabs = () => tabBar.replaceChildren(...TABS.map(([id, label]) => h('button', { role: 'tab', 'aria-pressed': String(tab === id), 'aria-selected': String(tab === id), onclick: () => { tab = id; drawTabs(); show(); history.replaceState(null, '', `#/admin/controls/${id}`); } }, label)));
  const show = () => {
    if (tab === 'students') studentsTab(draft, body, index);
    else if (tab === 'messages') messagesTab(draft, body);
    else if (tab === 'tasks') tasksTab(draft, body, index, syl);
    else if (tab === 'rules') rulesTab(draft, body);
    else syncTab(draft, body);
  };
  drawTabs(); show();
  const bar = saveBar();
  wrap.append(tabBar, body, bar);
  view.append(wrap);
  return () => bar.cleanup();
}
