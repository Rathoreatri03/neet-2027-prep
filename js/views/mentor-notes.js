// Admin side of mentor messages (config.notes) and missed-day messages (config.angry, users[].angry).
import { h, icon, toast, localDate, relTime, toggle } from '../ui.js';
import { getConfig, notesFor, newNoteId, personalize, ANGRY_PRESETS, angryShared, angryFor, ALARM_PRESETS } from '../config.js';
import { getDraft, changed, saveBar, publishPatch } from './admin-draft.js';
import { adminKey, setAdminKey } from '../auth.js';
import { askText } from './admin.js';
import { syncUrl, syncEnabled } from '../sync.js';

const nickOf = u => u.nickname || (u.name || u.id || '').replace(/^Dr\.?\s*/i, '').split(' ')[0] || 'her';
const whoOf = u => ({ uid: u.id, name: u.name, nickname: u.nickname });
const isLive = (uid, id) => notesFor(uid, getConfig()).some(n => n.id === id);
const stamp = at => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function addNote(draft, uid, text, ref, extra = {}) {
  draft.notes = draft.notes && typeof draft.notes === 'object' && !Array.isArray(draft.notes) ? draft.notes : {};
  if (!Array.isArray(draft.notes[uid])) draft.notes[uid] = [];
  draft.notes[uid].push({ id: newNoteId(), at: Date.now(), text, ...(ref ? { ref } : {}), ...extra });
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
    h('span', { class: 'flex-none pt-0.5' }, n.alarm ? '⏰' : n.ref ? '✍️' : '💬'),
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
      kit.hint('Sent at once (no Save needed): she gets it in her 🔔 and as a phone notification if she allowed them.'),
      h('div', { class: 'mt-2' }, composer({ kit, who, placeholder: 'e.g. Great work this week, {nick}! Tomorrow: Physics numericals.', button: '📨 Send message', onSend: async v => {
        const note = { id: newNoteId(), at: Date.now(), text: v };
        try {
          await publishPatch(c => { c.notes = c.notes && typeof c.notes === 'object' && !Array.isArray(c.notes) ? c.notes : {}; if (!Array.isArray(c.notes[u.id])) c.notes[u.id] = []; if (!c.notes[u.id].some(n => n.id === note.id)) c.notes[u.id].push({ ...note }); return c; }, `Message to ${u.id}`);
          toast(`📨 Sent to ${nickOf(u)}`, 'ok');
        } catch (err) { toast(err.message, 'bad', 5000); }
        draw();
      } })),
      list.length ? h('div', { class: 'mt-3 pt-3 space-y-2', style: { borderTop: '1px solid rgb(var(--line) / .08)' } },
        h('div', { class: 'text-xs font-bold muted' }, `Sent (${list.length})`),
        shown.map(n => noteRow(draft, u.id, n, who, draw)),
        list.length > shown.length ? h('button', { type: 'button', class: 'btn btn-ghost w-full text-xs py-1.5', onclick: () => { all = true; draw(); } }, `Show all ${list.length}`) : null) : null);
  };
  draw();
  return box;
}

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const newAlarmId = () => `a_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
const daysText = days => (!days?.length || days.length === 7 ? 'Every day' : days.length === 5 && [1, 2, 3, 4, 5].every(d => days.includes(d)) ? 'Mon–Fri' : [...days].sort().map(d => DAY_NAMES[d]).join(', '));
const time12 = t => { const [H, M] = t.split(':').map(Number); return `${((H + 11) % 12) + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'am' : 'pm'}`; };

/** Controls → Students → student: "⏰ Study alarms": ring now (with ready-made or own text) + daily alarms at set times. */
export function alarmCard(draft, u, kit) {
  const box = h('div', { class: 'card card-pad' });
  let text = ALARM_PRESETS[0];
  const listOf = () => (draft.alarms && Array.isArray(draft.alarms[u.id]) ? draft.alarms[u.id] : []);
  const setList = list => {
    draft.alarms = draft.alarms && typeof draft.alarms === 'object' && !Array.isArray(draft.alarms) ? draft.alarms : {};
    if (list.length) draft.alarms[u.id] = list; else delete draft.alarms[u.id];
    if (!Object.keys(draft.alarms).length) delete draft.alarms;
    changed();
  };
  const draw = () => {
    const who = whoOf(u);
    const ta = h('textarea', { class: 'input', rows: 2, maxlength: 300, style: { fontFamily: 'inherit', fontSize: '.9rem' }, oninput: () => { text = ta.value; } });
    ta.value = text;
    const presetPick = h('div', { class: 'flex gap-1.5 overflow-x-auto pb-1 mt-2 no-scrollbar' }, ALARM_PRESETS.map(p => h('button', { type: 'button', class: `chip ${p === text ? 'chip-on' : 'chip-soft'} px-2.5 py-1 text-[0.7rem] tap whitespace-nowrap flex-none`, title: personalize(p, who), onclick: () => { text = p; draw(); } }, personalize(p, who).slice(0, 34) + (p.length > 34 ? '…' : ''))));
    // Ring now: sent at once (no Save button): saved to the live settings + pushed to her phone by the cloud script
    const ring = async e => {
      const v = ta.value.trim();
      if (!v) { toast('Write the alarm text first', 'bad'); return; }
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = '🔔 Ringing…';
      const note = { id: newNoteId(), at: Date.now(), text: v, alarm: true };
      try {
        let key = adminKey();
        // the instant ring needs your admin password once per browser session (it is how the cloud knows it's you)
        if (syncEnabled() && !key) { key = await askText('Admin password', 'Enter your admin password once so Ring now reaches her phone instantly.', 'password'); if (key) setAdminKey(key); }
        // ring her phone first (seconds); saving it to the live settings runs at the same time
        const ringing = syncEnabled() && key
          ? fetch(syncUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'ring', key, user: u.id, id: note.id, text: personalize(v, who) }) }).then(r => r.json()).catch(() => null)
          : Promise.resolve(null);
        const saving = publishPatch(c => {
          c.notes = c.notes && typeof c.notes === 'object' && !Array.isArray(c.notes) ? c.notes : {};
          if (!Array.isArray(c.notes[u.id])) c.notes[u.id] = [];
          if (!c.notes[u.id].some(n => n.id === note.id)) c.notes[u.id].push({ ...note });
          return c;
        }, `Ring ${u.id}`);
        const j = await ringing;
        let phones = null, bad = false;
        if (j && j.ok) { phones = j.phones; if (Array.isArray(j.report) && j.report.some(x => !/^2\d\d$/.test(x))) { bad = true; toast(`Her phone's push service said: ${j.report.join(' | ')}`, 'bad', 9000); } }
        else if (j && j.error === 'unauthorized') { sessionStorage.removeItem('neet27:adminKey'); toast('Wrong admin password. It still rings within about a minute.', 'warn', 4500); }
        if (!bad && !(j && j.error === 'unauthorized')) toast(phones ? `🔔 Ringing ${nickOf(u)}'s phone now` : phones === 0 ? `🔔 Sent. ${nickOf(u)} hasn't allowed notifications on her phone yet, so it rings when she opens the app.` : `🔔 Sent. Her phone rings within about a minute.`, 'ok', 4500);
        btn.textContent = '🔔 Saving…';
        await saving;
      } catch (err) { toast(err.message, 'bad', 5000); }
      draw();
    };
    const add = (time, t = text) => { setList([...listOf(), { id: newAlarmId(), time, days: [], text: (t || ALARM_PRESETS[0]).trim() }]); draw(); };
    const alarmRow = a => {
      const upd = patch => { setList(listOf().map(x => (x.id === a.id ? { ...x, ...patch } : x))); };
      const days = Array.isArray(a.days) ? a.days : [];
      const timeIn = h('input', { type: 'time', class: 'input py-1.5 w-[7.5rem] flex-none tabular', value: a.time, onchange: e => { if (/^\d{2}:\d{2}$/.test(e.target.value)) { upd({ time: e.target.value }); draw(); } } });
      const txt = h('input', { class: 'input py-1.5 text-sm', value: a.text, maxlength: 300, onchange: e => { const v = e.target.value.trim(); if (v) upd({ text: v }); else e.target.value = a.text; } });
      return h('div', { class: `rounded-xl px-3 py-2.5 space-y-2 ${a.off ? 'opacity-60' : ''}`, style: { background: 'rgb(var(--line) / .04)' } },
        h('div', { class: 'flex items-center gap-2' }, timeIn,
          h('span', { class: 'text-[0.72rem] muted min-w-0 truncate' }, `${time12(a.time)} · ${daysText(days)}`),
          h('span', { class: 'ml-auto flex-none' }, toggle(!a.off, v => { upd({ off: !v || undefined }); draw(); }, 'Alarm on')),
          h('button', { type: 'button', class: 'icon-btn flex-none', 'aria-label': 'Delete alarm', onclick: () => { setList(listOf().filter(x => x.id !== a.id)); draw(); } }, icon('trash', 'w-4 h-4'))),
        h('div', { class: 'flex gap-1' }, DAYS.map((d, i) => h('button', { type: 'button', class: `day-chip ${days.includes(i) ? 'on' : ''}`, title: DAY_NAMES[i], 'aria-pressed': String(days.includes(i)), onclick: () => { const nd = days.includes(i) ? days.filter(x => x !== i) : [...days, i].sort(); upd({ days: nd.length === 7 ? [] : nd }); draw(); } }, d)),
          h('span', { class: 'text-[0.66rem] muted self-center ml-1' }, days.length ? '' : 'none picked = every day')),
        txt);
    };
    const list = listOf().slice().sort((a, b) => a.time.localeCompare(b.time));
    const rung = notesFor(u.id, draft).filter(n => n.alarm).sort((a, b) => b.at - a.at).slice(0, 3);
    box.replaceChildren(
      h('h3', { class: 'font-extrabold mb-1' }, `⏰ Study alarms for ${nickOf(u)}`),
      kit.hint('🔔 Ring now goes out at once (no Save needed). Daily alarms need Save & publish. Pick a ready-made line or write your own.'),
      h('div', { class: 'mt-2' }, presetPick, ta, kit.tokenChips(ta),
        h('div', { class: 'grid grid-cols-2 gap-2 mt-2' },
          h('button', { type: 'button', class: 'btn btn-primary py-2', onclick: ring }, '🔔 Ring now'),
          h('button', { type: 'button', class: 'btn btn-ghost py-2', onclick: () => add('18:00', ta.value) }, '+ Daily alarm'))),
      rung.length ? h('div', { class: 'mt-3 space-y-1.5' }, h('div', { class: 'text-xs font-bold muted' }, 'Rung recently'), rung.map(n => noteRow(draft, u.id, n, who, draw))) : null,
      h('div', { class: 'mt-4 pt-3', style: { borderTop: '1px solid rgb(var(--line) / .08)' } },
        h('div', { class: 'flex items-center gap-2 mb-2 flex-wrap' }, h('div', { class: 'text-xs font-bold muted uppercase tracking-wider' }, `Daily alarms (${list.length})`),
          h('div', { class: 'ml-auto flex gap-1.5 flex-wrap' },
            [['06:00', '🌅', ALARM_PRESETS[5]], ['16:00', '📚', ALARM_PRESETS[1]], ['21:30', '🌙', ALARM_PRESETS[6]]].map(([t, e, p]) => h('button', { type: 'button', class: 'chip chip-soft px-2 py-1 text-[0.7rem] tap', onclick: () => add(t, p) }, `${e} ${time12(t)}`)))),
        list.length ? h('div', { class: 'space-y-2' }, list.map(alarmRow)) : h('p', { class: 'muted text-sm' }, 'No daily alarms. Add one to ring her at the same time every day.'),
        h('p', { class: 'text-[0.68rem] muted mt-2 leading-snug' }, 'With notifications allowed on her phone, alarms ring even when the app is closed. Otherwise they ring when she opens the app (up to 1 hour late).')));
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
