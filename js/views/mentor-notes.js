// Admin side of mentor messages (config.notes) and missed-day messages (config.angry, users[].angry).
import { h, icon, toast, localDate, relTime } from '../ui.js';
import { getConfig, notesFor, newNoteId, personalize, ANGRY_PRESETS, angryShared, angryFor } from '../config.js';
import { getDraft, changed, saveBar } from './admin-draft.js';

const nickOf = u => u.nickname || (u.name || u.id || '').replace(/^Dr\.?\s*/i, '').split(' ')[0] || 'her';
const whoOf = u => ({ uid: u.id, name: u.name, nickname: u.nickname });
const isLive = (uid, id) => notesFor(uid, getConfig()).some(n => n.id === id);
const stamp = at => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function addNote(draft, uid, text, ref) {
  draft.notes = draft.notes && typeof draft.notes === 'object' && !Array.isArray(draft.notes) ? draft.notes : {};
  if (!Array.isArray(draft.notes[uid])) draft.notes[uid] = [];
  draft.notes[uid].push({ id: newNoteId(), at: Date.now(), text, ...(ref ? { ref } : {}) });
  changed();
}
function delNote(draft, uid, id) {
  if (!Array.isArray(draft.notes?.[uid])) return;
  draft.notes[uid] = draft.notes[uid].filter(n => n?.id !== id);
  if (!draft.notes[uid].length) delete draft.notes[uid];
  if (!Object.keys(draft.notes).length) delete draft.notes;
  changed();
}

/** Text box + {nick} chips + preview + Send. */
function composer({ kit, who, placeholder, button, onSend }) {
  const prev = h('div');
  const ta = h('textarea', { class: 'input', rows: 3, maxlength: 600, placeholder, style: { fontFamily: 'inherit', fontSize: '.9rem' }, oninput: () => prev.replaceChildren(kit.previewOf(ta.value, who) || '') });
  const send = h('button', { type: 'button', class: 'btn btn-primary w-full mt-2 py-2', onclick: () => { const v = ta.value.trim(); if (!v) { toast('Write something first', 'bad'); return; } onSend(v); } }, button);
  return h('div', null, ta, kit.tokenChips(ta), prev, send);
}

function noteRow(draft, uid, n, who, onDelete) {
  const live = isLive(uid, n.id);
  return h('div', { class: 'flex gap-2 items-start rounded-xl px-3 py-2', style: { background: 'rgb(var(--line) / .04)' } },
    h('span', { class: 'flex-none pt-0.5' }, n.ref ? '✍️' : '💬'),
    h('div', { class: 'min-w-0 flex-1' },
      h('div', { class: 'text-sm leading-snug break-words whitespace-pre-line' }, personalize(n.text, who)),
      h('div', { class: 'text-[0.68rem] muted mt-0.5 flex flex-wrap gap-x-2' }, h('span', null, `${stamp(n.at)} · ${relTime(n.at)}`), n.ref ? h('span', null, 'feedback on a test') : null,
        live ? h('span', { class: 'text-emerald-300 font-bold' }, '✓ sent') : h('span', { class: 'text-amber-300 font-bold' }, '● not sent yet: Save & publish'))),
    h('button', { type: 'button', class: 'icon-btn flex-none', 'aria-label': 'Delete message', onclick: () => { delNote(draft, uid, n.id); onDelete(); } }, icon('trash', 'w-4 h-4')));
}

/** Controls → Students → student: "💬 Message to <nick>". */
export function messageCard(draft, u, kit) {
  const box = h('div', { class: 'card card-pad' });
  let all = false;
  const draw = () => {
    const who = whoOf(u);
    const list = notesFor(u.id, draft).slice().sort((a, b) => b.at - a.at);
    const shown = all ? list : list.slice(0, 4);
    box.replaceChildren(
      h('h3', { class: 'font-extrabold mb-1' }, `💬 Message to ${nickOf(u)}`),
      kit.hint('She gets it in her 🔔 notifications (and as a phone pop-up if she turned that on) after Save & publish.'),
      h('div', { class: 'mt-2' }, composer({ kit, who, placeholder: 'e.g. Great work this week, {nick}! Tomorrow: Physics numericals.', button: '📨 Add message', onSend: v => { addNote(draft, u.id, v); toast('Added. Save & publish to send it.', 'ok'); draw(); } })),
      list.length ? h('div', { class: 'mt-3 pt-3 space-y-2', style: { borderTop: '1px solid rgb(var(--line) / .08)' } },
        h('div', { class: 'text-xs font-bold muted' }, `Sent (${list.length})`),
        shown.map(n => noteRow(draft, u.id, n, who, draw)),
        list.length > shown.length ? h('button', { type: 'button', class: 'btn btn-ghost w-full text-xs py-1.5', onclick: () => { all = true; draw(); } }, `Show all ${list.length}`) : null) : null);
  };
  draw();
  return box;
}

/** Controls → Students → student: their own missed-day messages (tick shared ones and/or write custom). */
export function angryStudentCard(draft, u, kit) {
  const box = h('div', { class: 'card card-pad' });
  const draw = () => {
    const who = whoOf(u);
    const shared = angryShared(draft);
    const own = Array.isArray(u.angry) ? u.angry.filter(x => typeof x === 'string' && x.trim()) : [];
    const ticked = new Set(own);
    const custom = own.filter(x => !shared.includes(x));
    const setList = list => { if (list.length) u.angry = list; else delete u.angry; changed(); draw(); };
    const row = (g, isCustom) => h('div', { class: 'flex items-center gap-2' },
      h('button', { type: 'button', class: 'flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg px-2 py-2 tap', 'aria-pressed': String(ticked.has(g)), onclick: () => setList(ticked.has(g) ? own.filter(x => x !== g) : [...own, g]) },
        h('span', { class: `check flex-none ${ticked.has(g) ? 'on' : ''}`, style: { width: '1.3rem', height: '1.3rem' } }, ticked.has(g) ? icon('check', 'w-3 h-3') : null),
        h('span', { class: 'text-sm leading-snug min-w-0 break-words' }, personalize(g, who))),
      isCustom ? h('button', { type: 'button', class: 'icon-btn flex-none', 'aria-label': 'Delete message', onclick: () => setList(own.filter(x => x !== g)) }, icon('trash', 'w-4 h-4')) : null);
    const inp = h('input', { class: 'input py-2', placeholder: 'Write your own, e.g. {nick}, no DPP yesterday? Not OK. 😠', maxlength: 220 });
    const addOne = () => { const v = inp.value.trim(); if (!v) return; if (own.includes(v)) { toast('Already added'); return; } setList([...own, v]); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addOne(); } });
    box.replaceChildren(
      h('h3', { class: 'font-extrabold mb-1' }, `😠 If ${nickOf(u)} misses a day`),
      kit.hint(own.length ? `${own.length} picked for ${nickOf(u)}; a different one shows each day.` : 'Nothing ticked: she gets the shared list (Messages → 😠 Missed-day messages). Tick or write some to make them hers.'),
      h('div', { class: 'space-y-0.5 mt-1' }, shared.map(g => row(g, false)), custom.map(g => row(g, true))),
      h('div', { class: 'flex gap-2 mt-2' }, inp, h('button', { type: 'button', class: 'btn btn-ghost py-2 flex-none', onclick: addOne }, '+ Add')), kit.tokenChips(inp),
      h('div', { class: 'rounded-xl px-3 py-2.5 mt-3 angry-preview' },
        h('div', { class: 'text-[0.65rem] uppercase tracking-wider font-bold muted' }, 'If she missed yesterday, today she sees'),
        h('div', { class: 'font-semibold text-sm mt-0.5 break-words' }, '😠 ', angryFor(localDate(), who, draft))));
  };
  draw();
  return box;
}

/** Controls → Messages: the shared missed-day list (config.angry; built-in set until customised). */
export function angryListCard(draft, who, kit) {
  const box = h('div', { class: 'card card-pad' });
  const draw = () => {
    const custom = Array.isArray(draft.angry);
    box.replaceChildren(
      h('div', { class: 'flex items-center justify-between gap-2 mb-1 flex-wrap' }, h('h3', { class: 'font-extrabold' }, '😠 Missed-day messages'),
        custom ? h('button', { type: 'button', class: 'btn btn-ghost text-xs py-1.5 px-3', onclick: () => { delete draft.angry; changed(); draw(); } }, '↺ Use built-in set') : null),
      kit.hint('When she skips a day\'s DPP, her Home shows a big 😠 with one of these (a different one each day). A student can have their own in Students.'),
      custom ? h('div', { class: 'mt-2' }, kit.listEditor({ get: () => draft.angry, set: a => { draft.angry = a; }, noun: 'Message', placeholder: "e.g. {nick}, yesterday was empty. Do today's DPP now. 😠", who }))
        : h('div', { class: 'mt-2' },
          h('div', { class: 'space-y-1.5' }, ANGRY_PRESETS.map(t => h('div', { class: 'text-sm rounded-lg px-3 py-2 break-words', style: { background: 'rgb(var(--line) / .04)' } }, personalize(t, who())))),
          h('button', { type: 'button', class: 'btn btn-ghost w-full text-sm py-2 mt-3', onclick: () => { draft.angry = [...ANGRY_PRESETS]; changed(); draw(); } }, '✏️ Edit this list')));
  };
  draw();
  return box;
}

/** Admin attempt view: "✍️ Feedback on this test", placed under the score card. Returns a cleanup function. */
export function mountFeedback(view, uid, attempt) {
  const box = h('div', { class: 'card card-pad mb-4 fade-up' }, h('p', { class: 'text-sm muted' }, 'Loading…'));
  const hero = view.querySelector('.hero');
  if (hero) hero.after(box); else view.prepend(box);
  let bar = null, gone = false;
  const kit = {
    previewOf: (t, who) => (/\{(nick|name|time)\}/.test(t || '') ? h('div', { class: 'text-[0.72rem] mt-1 px-2 py-1 rounded-lg', style: { background: 'rgb(var(--b500) / .1)' } }, '👀 ', personalize(t, who)) : null),
    tokenChips: input => h('div', { class: 'flex gap-1.5 flex-wrap mt-1.5' }, ['{nick}', '{name}'].map(t => h('button', { type: 'button', class: 'chip chip-soft px-2 py-1 text-[0.7rem] tap', onclick: () => { const s = input.selectionStart ?? input.value.length; input.value = input.value.slice(0, s) + t + input.value.slice(input.selectionEnd ?? s); input.focus(); input.dispatchEvent(new Event('input')); } }, `+ ${t}`))),
  };
  getDraft().then(draft => {
    if (gone) return;
    const u = (draft.users || []).find(x => x.id === uid) || { id: uid, name: uid };
    const who = whoOf(u);
    const draw = () => {
      const list = notesFor(uid, draft).filter(n => n.ref === attempt.id).sort((a, b) => b.at - a.at);
      box.replaceChildren(
        h('h3', { class: 'font-extrabold mb-1' }, '✍️ Feedback on this test'),
        h('p', { class: 'text-[0.7rem] muted' }, `${nickOf(u)} gets it in her 🔔 notifications, linked to this result, after Save & publish.`),
        h('div', { class: 'mt-2' }, composer({ kit, who, placeholder: 'e.g. Good speed, {nick}! Re-read the explanation for Q4 and Q9.', button: '✍️ Add feedback', onSend: v => { addNote(draft, uid, v, attempt.id); toast('Added. Save & publish to send it.', 'ok'); draw(); } })),
        list.length ? h('div', { class: 'mt-3 space-y-2' }, list.map(n => noteRow(draft, uid, n, who, draw))) : null);
    };
    draw();
    bar = saveBar();
    view.append(bar);
  }).catch(e => box.replaceChildren(h('p', { class: 'text-sm text-rose-300' }, `Could not load settings: ${e.message}`)));
  return () => { gone = true; bar?.cleanup(); };
}
