import { h, icon, rich, subjChip, diffChip, srcChip, typeChip, statTile, fmtDur, pct, toast, emptyState, LETTERS, shuffle, tabs, openOverlay, confetti, stagger } from '../ui.js';
import * as store from '../store.js';
import { buildMessage } from '../motivation.js';
import { buildSolutionSheet, downloadPdf } from '../pdf.js';
import { practiceDuration } from './prestart.js';
import { examDate, personalize, cheerFor } from '../config.js';
import { session } from '../auth.js';
import { feedbackCard } from '../notify.js';
import { isOut, flagState, flagIdxs } from '../engine.js';
import { maybeFlagDemo, howLink } from './flags.js';

const NS = 'http://www.w3.org/2000/svg';
function ring(value, max, size = 132) {
  const r = 54, c = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, max ? value / max : 0));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 128 128'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  const mk = attrs => { const e = document.createElementNS(NS, 'circle'); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  svg.append(mk({ cx: 64, cy: 64, r, fill: 'none', stroke: 'rgba(255,255,255,.18)', 'stroke-width': 12 }));
  const arc = mk({ cx: 64, cy: 64, r, fill: 'none', stroke: '#fff', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-dasharray': `${c}`, 'stroke-dashoffset': `${c}`, transform: 'rotate(-90 64 64)' });
  arc.style.transition = 'stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)';
  svg.append(arc);
  requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute('stroke-dashoffset', `${c * (1 - frac)}`)));
  return svg;
}

function breakdownRow(label, b, color) {
  return h('div', { class: 'py-2.5' },
    h('div', { class: 'flex items-center justify-between text-sm mb-1.5' },
      h('span', { class: 'font-bold' }, label),
      h('span', { class: 'muted text-xs tabular' }, `${b.correct}/${b.total} · ${b.wrong} wrong · avg ${fmtDur(b.total ? b.time / b.total : 0)}`)),
    h('div', { class: 'bar' }, h('i', { style: { width: `${pct(b.correct, b.total)}%`, background: color } })));
}

function insights(a) {
  const r = a.result, out = [];
  const avg = r.avgTime || 1;
  a.questions.forEach((q, i) => {
    if (isOut(a, i)) return;
    const t = a.times[i], ans = a.answers[i];
    if (ans != null && ans !== q.correctIndex && t > avg * 1.8 && t > 60) out.push(['⏳', `Q${i + 1} took ${fmtDur(t)} and was still wrong. Skip after about 90 s and come back to it.`]);
    else if (ans != null && ans !== q.correctIndex && t < 20) out.push(['⚡', `Q${i + 1} was answered in ${fmtDur(t)} and was wrong. It may have been a rushed read.`]);
    else if (ans === q.correctIndex && q.difficulty === 'Hard') out.push(['🏅', `You cracked Q${i + 1} (Hard) in ${fmtDur(t)}!`]);
    if ((a.changes?.[i] || 0) >= 2) out.push(['🔁', `You changed your answer on Q${i + 1} ${a.changes[i]} times. Trust your first reasoned answer.`]);
  });
  const subj = Object.entries(r.bySubject).filter(([, b]) => b.total >= 2).sort((x, y) => x[1].correct / x[1].total - y[1].correct / y[1].total)[0];
  if (subj && Object.keys(r.bySubject).length > 1 && subj[1].correct < subj[1].total) out.push(['🎯', `${subj[0]} needs the most work (${subj[1].correct}/${subj[1].total}). Revise those explanations first.`]);
  if (r.excluded) out.push(['🚩', `${r.excluded} question(s) are out of syllabus, so marks are out of ${r.max} instead of ${r.n * 4}.`]);
  return out.slice(0, 7);
}

function statusOf(a, i) {
  const q = a.questions[i], ans = a.answers[i];
  if (a.oosPaper?.[i]) return { kind: 'OOS', cls: 'bg-amber-500/15 text-amber-300', label: '🚩 Out of syllabus (mentor) · not marked' };
  if (isOut(a, i)) return { kind: 'OOS', cls: 'bg-amber-500/15 text-amber-300', label: '🚩 Out of syllabus (approved) · not marked' };
  if (ans == null) return { kind: 'Skipped', cls: 'bg-white/10 text-slate-300', label: '– Skipped · 0' };
  return ans === q.correctIndex ? { kind: 'Correct', cls: 'bg-emerald-500/15 text-emerald-300', label: '✓ Correct · +4' } : { kind: 'Wrong', cls: 'bg-rose-500/15 text-rose-300', label: '✗ Wrong · −1' };
}

/** Her own flag still waiting, or turned down (accepted ones show in statusOf). */
function flagChip(a, i) {
  const fs = flagState(a, i);
  if (fs === 'pending') return h('span', { class: 'chip bg-amber-500/15 text-amber-300 flag-chip' }, '🚩 Sent for review');
  if (fs === 'no') return h('span', { class: 'chip chip-soft flag-chip' }, '❌ Not accepted');
  return null;
}

/** A full question in a pop-up, with previous and next buttons. */
function openQuestion(a, start, order, onChange) {
  let pos = Math.max(0, order.indexOf(start));
  const body = h('div');
  const ov = openOverlay({ kind: 'sheet', wide: true, content: body });
  const go = d => { pos += d; render(d); body.parentElement?.scrollTo?.({ top: 0 }); };
  function render(dir) {
    const i = order[pos], q = a.questions[i], ans = a.answers[i], st = statusOf(a, i);
    const focusQ = a.attention?.enabled ? a.attention.perQ?.[i] : null;
    body.replaceChildren(h('div', { class: dir > 0 ? 'slide-left' : dir < 0 ? 'slide-right' : 'fade-up' },
      h('div', { class: 'flex items-center gap-1.5 flex-wrap mb-2 pr-10' }, h('span', { class: 'chip bg-brand-500/20 text-brand-300' }, `Q${i + 1}`), subjChip(q.subject), diffChip(q.difficulty), typeChip(q), srcChip(q), h('span', { class: `chip ${st.cls}` }, st.label), flagChip(a, i)),
      h('div', { class: 'flex gap-3 text-xs muted font-semibold mb-3 flex-wrap' }, h('span', null, `⏱ ${fmtDur(a.times[i])}`), focusQ != null ? h('span', null, `👀 ${focusQ}% focus`) : null, h('span', null, `${q.chapter} › ${q.topic}`)),
      rich('div', 'qtext mb-4', q.question),
      h('div', { class: 'space-y-2' }, q.options.map((o, j) => {
        const cls = j === q.correctIndex ? 'correct' : j === ans ? 'wrong' : '';
        const tag = j === q.correctIndex ? (j === ans ? 'Your answer ✓' : 'Correct answer') : j === ans ? 'Your answer' : null;
        return h('div', { class: `option ${cls}` }, h('span', { class: 'key' }, LETTERS[j]),
          h('div', { class: 'flex-1 min-w-0' }, rich('span', 'otext block', o), tag ? h('span', { class: `text-[0.68rem] font-extrabold uppercase tracking-wide ${j === q.correctIndex ? 'text-emerald-300' : 'text-rose-300'}` }, tag) : null));
      })),
      h('div', { class: 'mt-4' }, h('div', { class: 'text-xs font-extrabold uppercase tracking-wider text-brand-300 mb-1.5' }, '💡 Explanation'), rich('div', 'explain', q.explanation)),
      oosRow(i),
      h('div', { class: 'grid grid-cols-2 gap-2 mt-5' },
        h('button', { class: 'btn btn-ghost', disabled: pos === 0, onclick: () => go(-1) }, icon('left', 'w-4 h-4'), 'Previous'),
        pos < order.length - 1 ? h('button', { class: 'btn btn-primary', onclick: () => go(1) }, 'Next', icon('right', 'w-4 h-4')) : h('button', { class: 'btn btn-primary', onclick: () => ov.close() }, 'Done ✓'))));
  }
  // out of syllabus: her flag is a request for the mentor to review; her marks stay the same until it is accepted
  function oosRow(i) {
    const note = (bg, ...kids) => h('div', { class: 'mt-4 text-xs rounded-xl px-3 py-2.5 leading-relaxed', style: { background: bg } }, ...kids);
    const fs = flagState(a, i);
    if (fs === 'mentor') return note('rgb(245 158 11 / .1)', h('span', { class: 'muted' }, '🚩 Your mentor marked this question out of syllabus, so it does not count for anyone.'));
    if (fs === 'ok') return note('rgb(16 185 129 / .12)', h('b', { class: 'text-emerald-300' }, '✅ Flag accepted.'), h('span', { class: 'muted' }, ' Your mentor agreed it is out of syllabus, so it is left out of your marks.'));
    if (fs === 'no') return note('rgb(var(--line) / .06)', h('b', null, '❌ Not accepted.'), h('span', { class: 'muted' }, ' Your mentor checked it: it is in your syllabus, so it still counts.'));
    if (!onChange) return fs === 'pending' ? note('rgb(245 158 11 / .1)', h('b', { class: 'text-amber-300' }, '🚩 Sent for review'), h('span', { class: 'muted' }, ' · waiting for the mentor\'s decision.')) : null;
    const on = fs === 'pending';
    return h('div', { class: 'mt-4' },
      h('button', { class: `w-full rounded-xl px-3 py-2.5 text-left text-sm flex items-center gap-2.5 tap ${on ? 'text-amber-300' : ''}`, style: { background: on ? 'rgb(245 158 11 / .15)' : 'rgb(var(--line) / .05)' }, 'aria-pressed': String(on),
        onclick: () => {
          store.setAttemptOos(a.id, i, !on);
          const r = a.result;
          if (!on) { toast(`🚩 Sent for review. Your score stays ${r.score}/${r.max} until your mentor checks it.`, 'warn', 3200); maybeFlagDemo(); }
          else toast('Flag withdrawn. Nothing changes: it counts as before.', '', 2400);
          render(0); onChange();
        } },
        h('span', { class: `check flex-none ${on ? 'on' : ''}`, style: on ? { background: '#f59e0b', borderColor: '#f59e0b' } : null }, on ? icon('flag', 'w-3.5 h-3.5') : null),
        h('span', { class: 'min-w-0' }, h('b', null, on ? '🚩 Sent for review' : 'Out of syllabus?'),
          h('span', { class: 'block text-xs muted' }, on ? 'Your score stays the same until your mentor checks it. Tap to withdraw.' : 'Ask your mentor to leave it out. Your score changes only if they agree.'))),
      h('div', { class: 'flex justify-end mt-1.5' }, howLink()));
  }
  render(0);
}

export default function result(view, id) {
  const a = store.attemptById(id);
  if (!a) { view.append(emptyState('alert', 'Attempt not found', 'It may have been taken on another device.', h('a', { href: '#/today', class: 'btn btn-ghost' }, 'Go home'))); return; }
  const prev = store.get().attempts.filter(x => x.submittedAt < a.submittedAt).sort((x, y) => y.submittedAt - x.submittedAt)[0];
  const me = session();
  const name = personalize('{nick}', me);
  const cheer = cheerFor(new Date().toISOString().slice(0, 10), me, a.submittedAt % 97);
  renderResult(view, a, { back: '#/today', backLabel: 'Home', name, cheer, streak: store.streak(), previous: prev, celebrate: Date.now() - a.submittedAt < 15000 });
  const fb = feedbackCard(a); if (fb) (view.querySelector('.hero') || view.firstChild)?.after(fb); // mentor feedback (notify.js)
}

let tab = 'summary';

/** Renders an attempt. Also used by the admin dashboard (readOnly). */
export function renderResult(view, a, opts = {}) {
  const r = a.result;
  const readOnly = !!opts.readOnly;
  const daysLeft = Math.max(0, Math.ceil((new Date(examDate() + 'T09:00:00') - new Date()) / 86400000));
  const msg = buildMessage({ attempt: a, name: opts.name, streak: opts.streak || { current: 0 }, previous: opts.previous, daysLeft });
  if (opts.celebrate && r.max && r.score / r.max >= 0.65) setTimeout(() => confetti(), 400);

  if (opts.back) view.append(h('a', { href: opts.back, class: 'inline-flex items-center gap-1 text-sm font-bold muted mb-3' }, icon('left', 'w-4 h-4'), opts.backLabel || 'Back'));

  const reasonChip = a.reason === 'time' ? "⏰ Time's up: auto-submitted" : a.reason === 'strikes' ? '🛡️ Auto-submitted (left the screen)' : '✓ Submitted';
  view.append(h('div', { class: 'hero p-5 lg:p-7 mb-4 fade-up' },
    h('div', { class: 'flex items-center justify-between mb-2 gap-2 flex-wrap' }, h('div', { class: 'flex flex-wrap gap-1.5' }, h('span', { class: 'chip bg-white/15 text-white' }, reasonChip), a.practice ? h('span', { class: 'chip bg-white/25 text-white', title: 'Taken after the exam window closed' }, '🔁 Practice · exam closed') : null), h('span', { class: 'text-xs text-white/80 font-semibold' }, new Date(a.submittedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))),
    h('h1', { class: 'text-xl lg:text-2xl font-extrabold leading-tight' }, a.title),
    h('div', { class: 'flex items-center gap-3 min-[380px]:gap-5 mt-4' },
      h('div', { class: 'relative flex-none' }, ring(Math.max(0, r.score), r.max, innerWidth < 380 ? 100 : 132),
        h('div', { class: 'absolute inset-0 grid place-items-center text-center' }, h('div', null, h('div', { class: 'text-3xl font-extrabold tabular' }, String(r.score)), h('div', { class: 'text-xs font-bold text-white/75' }, r.max ? `of ${r.max}` : 'not marked')))),
      h('div', { class: 'flex-1 min-w-0 space-y-2' },
        h('div', { class: 'text-3xl font-extrabold' }, `${r.accuracy}% `, h('span', { class: 'text-sm font-bold text-white/75 whitespace-nowrap inline-block' }, 'accuracy')),
        h('div', { class: 'flex flex-wrap gap-1.5' },
          h('span', { class: 'chip bg-white/20 text-white' }, `✓ ${r.correct}`), h('span', { class: 'chip bg-white/20 text-white' }, `✗ ${r.wrong}`), h('span', { class: 'chip bg-white/20 text-white' }, `– ${r.skipped}`),
          r.excluded ? h('span', { class: 'chip bg-amber-400/30 text-white' }, `🚩 ${r.excluded} out of syllabus`) : null,
          r.penalty ? h('span', { class: 'chip bg-rose-500/40 text-white', title: `Focus penalty: ${r.rawScore} before the cut` }, `✂️ −${r.penalty} focus penalty`) : null,
          flagIdxs(a, 'pending').length ? h('span', { class: 'chip bg-white/20 text-white', title: 'Your flags: your score changes only if your mentor accepts them' }, `🚩 ${flagIdxs(a, 'pending').length} waiting for review`) : null,
          !readOnly && opts.streak?.current > 0 ? h('span', { class: 'chip bg-white/20 text-white' }, `🔥 ${opts.streak.current}-day streak`) : null),
        h('div', { class: 'text-xs text-white/80' }, `+${r.correct * 4} for correct, −${r.wrong} for wrong`)))));

  const body = h('div');
  const tabsBox = h('div', { class: 'mb-4' });
  view.append(tabsBox, body);
  const pick = v => { tab = v; renderTabs(); renderBody(); };
  const renderTabs = () => tabsBox.replaceChildren(tabs([{ id: 'summary', label: '✨ Summary' }, { id: 'analysis', label: '📊 Analysis' }, { id: 'review', label: '📝 Review' }], tab, pick));
  const att = a.attention || { enabled: false };
  // her flag changed in the question pop-up: redraw the marks, staying on the same tab
  const onChange = readOnly ? null : () => { const keep = tab, f = filter; view.replaceChildren(); renderResult(view, a, { ...opts, celebrate: false, tab: keep, filter: f }); };

  function summary() {
    const pdfBtn = h('button', { class: 'btn btn-ghost' }, icon('download', 'w-4 h-4'), 'Solution PDF');
    pdfBtn.addEventListener('click', async () => {
      pdfBtn.disabled = true;
      try { await downloadPdf(buildSolutionSheet(a), `${(a.dppId || 'practice').replace(/[^a-z0-9-]/gi, '')}-solutions.pdf`); toast('PDF downloaded', 'ok'); }
      catch (e) { toast(e.message || 'PDF failed', 'bad', 4000); } finally { pdfBtn.disabled = false; }
    });
    const wrongQs = a.questions.filter((q, i) => !isOut(a, i) && a.answers[i] !== q.correctIndex);
    const retry = readOnly ? null : h('button', { class: 'btn btn-ghost', disabled: !wrongQs.length }, icon('refresh', 'w-4 h-4'), `Retry ${wrongQs.length} missed`);
    retry?.addEventListener('click', () => {
      store.setPending({ kind: 'mistakes', title: `Retry · ${a.title}`, topic: 'Questions you missed', subjectLabel: 'Mixed', questions: shuffle(wrongQs), durationMinutes: practiceDuration(wrongQs.length) });
      location.hash = '#/practice';
    });
    const tiles = [
      statTile('Time used', fmtDur(a.elapsedSec), `of ${fmtDur(a.durationSec)}`),
      statTile('Avg / question', fmtDur(r.avgTime), 'NEET pace ≈ 60s', r.avgTime > 90 ? 'text-amber-300' : ''),
      statTile('Focus score', att.enabled && att.score != null ? `${att.score}%` : '–', att.enabled ? `${att.lookAways || 0} look-aways` : 'tracker off', att.enabled && att.score != null ? (att.score >= 80 ? 'text-emerald-300' : att.score >= 60 ? 'text-amber-300' : 'text-rose-300') : ''),
      statTile('Screen exits', `${a.integrity.strikes}/${a.integrity.maxStrikes}`, a.integrity.strikes ? 'left the test' : 'perfect integrity', a.integrity.strikes ? 'text-rose-300' : 'text-emerald-300'),
    ];
    tiles.forEach(t => t.classList.add('pop-in'));
    return h('div', { class: 'grid lg:grid-cols-2 gap-4 items-start' },
      h('div', { class: 'card card-pad fade-up' },
        h('div', { class: 'flex gap-3' }, h('div', { class: 'text-4xl leading-none pop-in' }, msg.emoji),
          h('div', null, h('h2', { class: 'font-extrabold text-lg' }, msg.title), h('p', { class: 'text-sm muted mt-1 leading-relaxed' }, msg.body))),
        opts.cheer ? h('p', { class: 'mt-3 text-sm font-bold text-brand-300' }, `🌸 ${opts.cheer}`) : null,
        msg.extras.length ? h('ul', { class: 'mt-3 space-y-1.5' }, stagger(msg.extras.map(t => h('li', { class: 'text-sm leading-relaxed fade-up' }, t)))) : null),
      h('div', { class: 'space-y-3' },
        h('div', { class: 'grid grid-cols-2 gap-2' }, stagger(tiles)),
        h('div', { class: `grid ${retry ? 'grid-cols-2' : 'grid-cols-1'} gap-2` }, pdfBtn, retry),
        !readOnly && (a.kind === 'dpp' || a.kind === 'exam') ? h('a', { href: `#/${a.kind}/${a.dppId}`, class: 'btn btn-ghost w-full' }, icon('play', 'w-4 h-4'), 'Re-attempt') : null,
        h('button', { class: 'btn btn-primary w-full', onclick: () => { pick('review'); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, '📝 Review answers & explanations')));
  }

  function analysis() {
    const bd = r.byDifficulty;
    const maxT = Math.max(...a.times, 1);
    const tips = insights(a);
    return h('div', { class: 'grid lg:grid-cols-2 gap-4 items-start' },
      h('div', { class: 'space-y-4' },
        h('div', { class: 'card card-pad fade-up' }, h('h3', { class: 'font-extrabold mb-1' }, 'Difficulty'),
          ['Easy', 'Medium', 'Hard'].filter(k => bd[k]?.total).map(k => breakdownRow(k, bd[k], k === 'Easy' ? '#34d399' : k === 'Medium' ? '#fbbf24' : '#fb7185'))),
        Object.keys(r.bySubject).length > 1 ? h('div', { class: 'card card-pad fade-up' }, h('h3', { class: 'font-extrabold mb-1' }, 'Subjects'),
          Object.entries(r.bySubject).map(([k, b]) => breakdownRow(k, b, k === 'Physics' ? '#38bdf8' : k === 'Chemistry' ? '#fbbf24' : '#34d399'))) : null,
        tips.length ? h('div', { class: 'card card-pad fade-up' }, h('h3', { class: 'font-extrabold mb-2' }, 'Smart insights'),
          h('ul', { class: 'space-y-2' }, tips.map(([e, t]) => h('li', { class: 'flex gap-2 text-sm leading-relaxed' }, h('span', null, e), h('span', null, t))))) : null),
      h('div', { class: 'card card-pad fade-up' },
        h('div', { class: 'flex items-center justify-between mb-3 gap-2 flex-wrap' }, h('h3', { class: 'font-extrabold' }, 'Time per question'),
          h('div', { class: 'flex gap-3 text-[0.68rem] font-bold muted' }, h('span', null, '🟩 right'), h('span', null, '🟥 wrong'), h('span', null, '⬜ skipped'))),
        h('div', { class: 'space-y-1.5' }, a.questions.map((q, i) => {
          const st = statusOf(a, i);
          const col = st.kind === 'OOS' ? '#f59e0b' : st.kind === 'Skipped' ? 'rgba(148,163,184,.5)' : st.kind === 'Correct' ? '#10b981' : '#f43f5e';
          return h('button', { class: 'w-full flex items-center gap-2 text-xs', onclick: () => openQuestion(a, i, a.questions.map((_, k) => k), onChange) },
            h('span', { class: 'w-8 font-bold muted text-left' }, `Q${i + 1}`),
            h('div', { class: 'flex-1 bar h-3' }, h('i', { style: { width: `${Math.max(3, (a.times[i] / maxT) * 100)}%`, background: col } })),
            h('span', { class: 'w-12 text-right tabular font-semibold' }, fmtDur(a.times[i])));
        }))));
  }

  let filter = opts.filter || 'All';
  function review() {
    const flagged = i => ['pending', 'no', 'ok'].includes(flagState(a, i));
    const filters = ['All', 'Wrong', 'Skipped', 'Correct', 'Bookmarked', ...(r.excluded ? ['Out of syllabus'] : []), ...(a.questions.some((_, i) => flagged(i)) ? ['Flagged'] : [])];
    if (!filters.includes(filter)) filter = 'All';
    const idxs = a.questions.map((_, i) => i).filter(i => filter === 'All' || (filter === 'Bookmarked' ? a.bookmarks?.[i] : filter === 'Out of syllabus' ? isOut(a, i) : filter === 'Flagged' ? flagged(i) : statusOf(a, i).kind === filter));
    return h('div', null,
      h('div', { class: 'seg mb-3' }, filters.map(f => h('button', { 'aria-pressed': String(f === filter), onclick: () => { filter = f; renderBody(); } }, f))),
      readOnly ? null : h('div', { class: 'flex items-start gap-x-3 gap-y-1 flex-wrap mb-3' }, h('p', { class: 'text-xs muted flex-1 min-w-[12rem]' }, '🚩 A question not in your syllabus? Open it and tap "Out of syllabus?". Your mentor reviews it; your marks change only if they agree.'), howLink()),
      idxs.length ? h('div', { class: 'grid gap-2 lg:grid-cols-2' }, stagger(idxs.map(i => {
        const q = a.questions[i], st = statusOf(a, i);
        return h('button', { class: 'card px-4 py-3 text-left tap fade-up', onclick: () => openQuestion(a, i, idxs, onChange) },
          h('div', { class: 'flex items-center gap-1.5 mb-1.5 flex-wrap' }, h('span', { class: 'chip bg-brand-500/20 text-brand-300' }, `Q${i + 1}`), diffChip(q.difficulty), srcChip(q), h('span', { class: `chip ${st.cls} ml-auto` }, st.label), flagChip(a, i)),
          rich('div', 'text-sm clamp-2 leading-relaxed', q.question.split('\n')[0]),
          h('div', { class: 'text-xs muted mt-1.5 flex gap-3' }, h('span', null, `⏱ ${fmtDur(a.times[i])}`), h('span', { class: 'text-brand-300 font-bold ml-auto' }, 'Tap for explanation →')));
      }))) : h('p', { class: 'muted text-sm text-center py-8' }, `No ${filter.toLowerCase()} questions.`));
  }

  function renderBody() { body.replaceChildren(tab === 'analysis' ? analysis() : tab === 'review' ? review() : summary()); }
  tab = opts.tab || 'summary';
  renderTabs(); renderBody();
}
