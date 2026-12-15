// Out-of-syllabus flags, admin side: review her flags on the dashboard (Approve / Reject).
// Decisions go into config (via the shared draft → Save & publish), so they reach her app:
//   config.flagReviews = { "<uid>": { "<attemptId>:<questionIndex>": { "d": "ok" | "no", "at": <epoch ms> } } }
import { h, icon, rich, toast, relTime, pager, pageSlice, subjChip, LETTERS } from '../ui.js';
import { getConfig } from '../config.js';
import { applyFlagReviews, flagKey, rescore } from '../engine.js';
import { getDraft, peekDraft, changed, isDirty, saveBar } from './admin-draft.js';

/** Decisions for one student: the unsaved draft wins over the live config, so a decision shows at once. */
export const reviewsFor = uid => (peekDraft() || getConfig()).flagReviews?.[uid] || {};
/** Re-mark every loaded attempt with the decisions (called when the dashboard loads data). */
export function applyReviews(users) {
  for (const [uid, d] of Object.entries(users || {})) { const r = reviewsFor(uid); for (const a of d.attempts || []) applyFlagReviews(a, r); }
}

/** Her flags in the loaded data: waiting ones and decided ones. */
function flagsOf(d, reviews) {
  const pending = [], decided = [];
  for (const a of d.attempts || []) (a.oos || []).forEach((on, i) => {
    if (!on || a.oosPaper?.[i] || !a.questions[i]) return; // the mentor's own mark already leaves it out
    const r = reviews[flagKey(a, i)];
    if (r && (r.d === 'ok' || r.d === 'no')) decided.push({ a, i, r });
    else pending.push({ a, i, at: +a.oosAt?.[i] || a.submittedAt || 0 });
  });
  pending.sort((x, y) => y.at - x.at);
  decided.sort((x, y) => (y.r.at || 0) - (x.r.at || 0));
  return { pending, decided };
}

/** Marks if the flag were accepted (on a copy; the attempt is untouched). */
function ifApproved(a, i) {
  const t = rescore({ ...a, flagReview: { ...(a.flagReview || {}), [i]: { d: 'ok', at: 0 } } });
  return t.result;
}

const optBox = (label, j, q, tone) => h('div', { class: 'rounded-xl px-2.5 py-2 min-w-0', style: { background: tone === 'ok' ? 'rgb(16 185 129 / .1)' : tone === 'bad' ? 'rgb(244 63 94 / .1)' : 'rgb(var(--line) / .05)' } },
  h('div', { class: `text-[0.62rem] font-extrabold uppercase tracking-wider ${tone === 'ok' ? 'text-emerald-300' : tone === 'bad' ? 'text-rose-300' : 'muted'}` }, label),
  j == null ? h('div', { class: 'text-sm muted' }, 'Skipped') : h('div', { class: 'flex gap-1.5 text-sm min-w-0' }, h('b', { class: 'flex-none' }, `${LETTERS[j]}.`), rich('span', 'min-w-0 fr-opt', q.options[j] ?? '')));

let bar = null;
let pPage = 0, dPage = 0;

/**
 * The "🚩 Flags to review" card for one student. data = her loaded data (attempts are re-marked in place);
 * redraw() re-renders the dashboard so the new score shows straight away.
 */
export function flagReviewCard(uid, data, redraw) {
  const reviews = reviewsFor(uid);
  const live = getConfig().flagReviews?.[uid] || {};
  const { pending, decided } = flagsOf(data, reviews);

  async function decide(a, i, d) {
    let dr;
    try { dr = await getDraft(); } catch (e) { toast(`Could not open the settings: ${e.message || e}`, 'bad', 5000); redraw(); return; }
    const key = flagKey(a, i);
    const mine = ((dr.flagReviews ||= {})[uid] ||= {});
    if (d) mine[key] = { d, at: Date.now() };
    else delete mine[key];
    if (!Object.keys(mine).length) delete dr.flagReviews[uid];
    if (!Object.keys(dr.flagReviews).length) delete dr.flagReviews;
    changed();
    const now = dr.flagReviews?.[uid] || {};
    for (const x of data.attempts || []) applyFlagReviews(x, now);
    const r = a.result;
    if (d === 'ok') toast(`✅ Approved Q${i + 1}. Her score is now ${r.score}/${r.max}. Save & publish to send it to her.`, 'ok', 4500);
    else if (d === 'no') toast(`❌ Rejected Q${i + 1}: it still counts (${r.score}/${r.max}). Save & publish to send it to her.`, 'warn', 4500);
    else toast(`Undone: Q${i + 1} is waiting for review again (${r.score}/${r.max}).`, '', 3000);
    redraw();
  }

  const PP = 3, DP = 5;
  pPage = Math.min(pPage, Math.max(0, Math.ceil(pending.length / PP) - 1));
  dPage = Math.min(dPage, Math.max(0, Math.ceil(decided.length / DP) - 1));
  const pendBox = h('div'), decBox = h('div');
  const drawPending = () => pendBox.replaceChildren(
    h('div', { class: 'grid gap-3 lg:grid-cols-3' }, pageSlice(pending, pPage, PP).map(({ a, i, at }) => {
      const q = a.questions[i], ans = a.answers[i], r = a.result, nx = ifApproved(a, i);
      const ok = h('button', { class: 'btn btn-primary py-2 text-sm' }, icon('check', 'w-4 h-4'), 'Approve');
      const no = h('button', { class: 'btn btn-ghost py-2 text-sm' }, icon('x', 'w-4 h-4'), 'Reject');
      ok.addEventListener('click', () => { ok.disabled = no.disabled = true; decide(a, i, 'ok'); });
      no.addEventListener('click', () => { ok.disabled = no.disabled = true; decide(a, i, 'no'); });
      return h('div', { class: 'fr-item rounded-2xl p-3 min-w-0 flex flex-col', style: { background: 'rgb(var(--line) / .035)', border: '1px solid rgb(245 158 11 / .3)' } },
        h('div', { class: 'flex items-center gap-1.5 mb-1 min-w-0' }, h('span', { class: 'chip bg-amber-500/15 text-amber-300 flex-none' }, `Q${i + 1}`), q.subject ? subjChip(q.subject) : null, h('span', { class: 'text-[0.68rem] muted ml-auto whitespace-nowrap' }, at ? relTime(at) : '')),
        h('div', { class: 'text-xs font-bold truncate mb-1.5', title: a.title }, a.title),
        rich('div', 'fr-q text-sm leading-relaxed', q.question),
        h('div', { class: 'grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2' },
          optBox(ans == null ? 'Her answer' : ans === q.correctIndex ? 'Her answer ✓' : 'Her answer ✗', ans, q, ans == null ? '' : ans === q.correctIndex ? 'ok' : 'bad'),
          optBox('Correct answer', q.correctIndex, q, 'ok')),
        h('div', { class: 'text-[0.7rem] muted mt-2 mb-2' }, 'If approved: ', h('b', { class: 'tabular' }, `${r.score}/${r.max}`), ' → ', h('b', { class: 'tabular text-emerald-300' }, `${nx.score}/${nx.max}`)),
        h('div', { class: 'grid grid-cols-2 gap-2 mt-auto' }, ok, no));
    })),
    pager(pending.length, pPage, PP, p => { pPage = p; drawPending(); }));
  const drawDecided = () => decBox.replaceChildren(
    h('div', { class: 'space-y-1.5' }, pageSlice(decided, dPage, DP).map(({ a, i, r }) => {
      const unsent = live[flagKey(a, i)]?.d !== r.d;
      return h('div', { class: 'flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm min-w-0', style: { background: 'rgb(var(--line) / .04)' } },
        h('span', { class: 'flex-none' }, r.d === 'ok' ? '✅' : '❌'),
        h('div', { class: 'min-w-0 flex-1' },
          h('div', { class: 'font-semibold truncate' }, `Q${i + 1} · ${a.title}`),
          h('div', { class: 'text-[0.7rem] muted' }, `${r.d === 'ok' ? 'Approved' : 'Rejected'}${r.at ? ` ${relTime(r.at)}` : ''} · score ${a.result.score}/${a.result.max}`, unsent ? h('span', { class: 'text-amber-300 font-bold' }, ' · not published yet') : null)),
        h('button', { class: 'text-xs font-bold text-brand-300 flex-none px-1', onclick: () => decide(a, i, null) }, 'Undo'));
    })),
    pager(decided.length, dPage, DP, p => { dPage = p; drawDecided(); }));
  drawPending(); drawDecided();

  return h('div', { class: 'card card-pad mb-4 fade-up', id: 'flag-review' },
    h('div', { class: 'flex items-center gap-2 mb-1 flex-wrap' },
      h('h3', { class: 'font-extrabold' }, '🚩 Flags to review'),
      pending.length ? h('span', { class: 'chip bg-amber-500/15 text-amber-300' }, `${pending.length} waiting`) : h('span', { class: 'chip chip-soft' }, 'all checked ✓')),
    h('p', { class: 'text-xs muted mb-3' }, 'She thinks these questions are out of syllabus. Her score does not change until you approve. Approve leaves the question out of her marks; Reject keeps it counted.'),
    pending.length ? pendBox : h('p', { class: 'text-sm muted mb-1' }, 'Nothing waiting. New flags appear here.'),
    decided.length ? h('div', { class: 'mt-4' }, h('div', { class: 'text-xs font-bold muted uppercase tracking-wider mb-1.5' }, 'Recent decisions'), decBox) : null);
}

/** "Save & publish" bar for the dashboard, only while there is something unsaved. */
export function flagSaveBar() {
  bar?.cleanup?.();
  bar = isDirty() ? saveBar() : null;
  return bar;
}

/** Any flag at all (waiting or decided) in this student's data. */
export const hasFlags = d => (d?.attempts || []).some(a => (a.oos || []).some((on, i) => on && !a.oosPaper?.[i]));
