import { h, icon, rich, subjChip, diffChip, statTile, fmtDur, pct, toast, emptyState, LETTERS, shuffle, fill } from '../ui.js';
import * as store from '../store.js';
import { buildMessage } from '../motivation.js';
import { buildSolutionSheet, downloadPdf } from '../pdf.js';
import { practiceDuration } from './prestart.js';

const NS = 'http://www.w3.org/2000/svg';
function ring(value, max, size = 132) {
  const r = 54, c = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, max ? value / max : 0));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 128 128'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  const mk = (attrs) => { const e = document.createElementNS(NS, 'circle'); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const defs = document.createElementNS(NS, 'defs');
  const g = document.createElementNS(NS, 'linearGradient'); g.id = 'rg'; g.setAttribute('x1', '0'); g.setAttribute('y1', '0'); g.setAttribute('x2', '1'); g.setAttribute('y2', '1');
  for (const [o, col] of [['0', '#c4b5fd'], ['1', '#38bdf8']]) { const st = document.createElementNS(NS, 'stop'); st.setAttribute('offset', o); st.setAttribute('stop-color', col); g.append(st); }
  defs.append(g); svg.append(defs);
  svg.append(mk({ cx: 64, cy: 64, r, fill: 'none', stroke: 'rgba(255,255,255,.15)', 'stroke-width': 12 }));
  const arc = mk({ cx: 64, cy: 64, r, fill: 'none', stroke: 'url(#rg)', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-dasharray': `${c}`, 'stroke-dashoffset': `${c}`, transform: 'rotate(-90 64 64)' });
  arc.style.transition = 'stroke-dashoffset 1.1s cubic-bezier(.2,.8,.2,1)';
  svg.append(arc);
  requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute('stroke-dashoffset', `${c * (1 - frac)}`)));
  return svg;
}

function breakdownRow(label, b, color) {
  const acc = pct(b.correct, b.total);
  return h('div', { class: 'py-2.5' },
    h('div', { class: 'flex items-center justify-between text-sm mb-1.5' },
      h('span', { class: 'font-bold' }, label),
      h('span', { class: 'muted text-xs tabular' }, `${b.correct}/${b.total} correct · ${b.wrong} wrong · avg ${fmtDur(b.total ? b.time / b.total : 0)}`)),
    h('div', { class: 'bar' }, h('i', { style: { width: `${acc}%`, background: color } })));
}

function insights(a) {
  const r = a.result, out = [];
  const avg = r.avgTime || 1;
  a.questions.forEach((q, i) => {
    const t = a.times[i], ans = a.answers[i];
    if (ans != null && ans !== q.correctIndex && t > avg * 1.8 && t > 60) out.push(['⏳', `Q${i + 1} took ${fmtDur(t)} and was still wrong. In NEET, skip such questions after ~90 s and come back.`]);
    else if (ans != null && ans !== q.correctIndex && t < 20) out.push(['⚡', `Q${i + 1} was answered in ${fmtDur(t)} and was wrong. It may have been a rushed read.`]);
    else if (ans === q.correctIndex && q.difficulty === 'Hard') out.push(['🏅', `You cracked Q${i + 1} (Hard) in ${fmtDur(t)}. Great problem solving!`]);
    if ((a.changes?.[i] || 0) >= 2) out.push(['🔁', `You changed your answer on Q${i + 1} ${a.changes[i]} times. Trust your first well-reasoned answer.`]);
  });
  const weakest = Object.entries(r.bySubject).filter(([, b]) => b.total >= 2).sort((x, y) => x[1].correct / x[1].total - y[1].correct / y[1].total)[0];
  if (weakest && Object.keys(r.bySubject).length > 1 && weakest[1].correct < weakest[1].total) out.push(['🎯', `${weakest[0]} needs the most work today (${weakest[1].correct}/${weakest[1].total}). Revise those explanations first.`]);
  return out.slice(0, 6);
}

export default function result(view, id) {
  const a = store.attemptById(id);
  if (!a) { view.append(emptyState('alert', 'Attempt not found', 'It may have been deleted or is on another device.', h('a', { href: '#/today', class: 'btn btn-ghost' }, 'Go home'))); return; }
  const r = a.result;
  const st = store.get();
  const all = st.attempts.filter(x => x.submittedAt < a.submittedAt).sort((x, y) => y.submittedAt - x.submittedAt);
  const msg = buildMessage({ attempt: a, name: st.profile.name, streak: store.streak(), previous: all[0], daysLeft: store.daysToExam() });

  view.append(h('a', { href: '#/today', class: 'inline-flex items-center gap-1 text-sm font-bold muted mb-3' }, icon('left', 'w-4 h-4'), 'Home'));

  const reasonChip = a.reason === 'time' ? h('span', { class: 'chip bg-amber-500/20 text-amber-200' }, "⏰ Time's up: auto-submitted")
    : a.reason === 'strikes' ? h('span', { class: 'chip bg-rose-500/25 text-rose-100' }, '🛡️ Auto-submitted (left screen)') : h('span', { class: 'chip bg-white/15 text-white' }, '✓ Submitted');

  // ---------- hero ----------
  const scoreCenter = h('div', { class: 'absolute inset-0 grid place-items-center text-center' },
    h('div', null, h('div', { class: 'text-3xl font-extrabold tabular' }, String(r.score)), h('div', { class: 'text-xs font-bold text-white/70' }, `of ${r.max}`)));
  view.append(h('div', { class: 'hero p-5 mb-4 fade-up' },
    h('div', { class: 'flex items-center justify-between mb-2' }, reasonChip, h('span', { class: 'text-xs text-white/75 font-semibold' }, new Date(a.submittedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))),
    h('h1', { class: 'text-xl font-extrabold leading-tight' }, a.title),
    h('div', { class: 'flex items-center gap-5 mt-4' },
      h('div', { class: 'relative flex-none' }, ring(Math.max(0, r.score), r.max), scoreCenter),
      h('div', { class: 'flex-1 space-y-2' },
        h('div', { class: 'text-3xl font-extrabold' }, `${r.accuracy}%`, h('span', { class: 'text-sm font-bold text-white/70 ml-1' }, 'accuracy')),
        h('div', { class: 'flex flex-wrap gap-1.5' },
          h('span', { class: 'chip bg-emerald-400/20 text-emerald-100' }, `✓ ${r.correct} correct`),
          h('span', { class: 'chip bg-rose-400/20 text-rose-100' }, `✗ ${r.wrong} wrong`),
          h('span', { class: 'chip bg-white/15 text-white' }, `– ${r.skipped} skipped`)),
        h('div', { class: 'text-xs text-white/75' }, `+${r.correct * 4} for correct, −${r.wrong} for wrong`)))));

  // ---------- motivation ----------
  view.append(h('div', { class: 'card card-pad mb-4 fade-up border-brand-400/25' },
    h('div', { class: 'flex gap-3' },
      h('div', { class: 'text-4xl leading-none' }, msg.emoji),
      h('div', null, h('h2', { class: 'font-extrabold text-lg' }, msg.title), h('p', { class: 'text-sm text-slate-300 mt-1 leading-relaxed' }, msg.body))),
    h('ul', { class: 'mt-3 space-y-1.5' }, msg.extras.map(t => h('li', { class: 'text-sm text-slate-300 leading-relaxed' }, t)))));

  // ---------- stats ----------
  const att = a.attention;
  view.append(h('div', { class: 'grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4 fade-up' },
    statTile('Time used', fmtDur(a.elapsedSec), `of ${fmtDur(a.durationSec)}`),
    statTile('Avg / question', fmtDur(r.avgTime), 'NEET pace ≈ 60s', r.avgTime > 90 ? 'text-amber-300' : 'text-white'),
    statTile('Focus score', att.enabled && att.score != null ? `${att.score}%` : '–', att.enabled ? `${att.lookAways} look-aways` : 'tracker off', att.enabled && att.score != null ? (att.score >= 80 ? 'text-emerald-300' : att.score >= 60 ? 'text-amber-300' : 'text-rose-300') : 'text-white'),
    statTile('Screen exits', `${a.integrity.strikes}/${a.integrity.maxStrikes}`, a.integrity.strikes ? 'left the test' : 'perfect integrity', a.integrity.strikes ? 'text-rose-300' : 'text-emerald-300')));

  // ---------- breakdowns ----------
  const bd = r.byDifficulty;
  view.append(h('div', { class: 'card card-pad mb-4 fade-up' },
    h('h3', { class: 'font-extrabold mb-1' }, 'Difficulty breakdown'),
    ['Easy', 'Medium', 'Hard'].filter(k => bd[k]?.total).map(k => breakdownRow(k, bd[k], k === 'Easy' ? '#34d399' : k === 'Medium' ? '#fbbf24' : '#fb7185')),
    Object.keys(r.bySubject).length > 1 ? [h('h3', { class: 'font-extrabold mt-3 mb-1' }, 'Subject breakdown'),
      Object.entries(r.bySubject).map(([k, b]) => breakdownRow(k, b, k === 'Physics' ? '#38bdf8' : k === 'Chemistry' ? '#fbbf24' : '#34d399'))] : null));

  // ---------- time per question ----------
  const maxT = Math.max(...a.times, 1);
  view.append(h('div', { class: 'card card-pad mb-4 fade-up' },
    h('div', { class: 'flex items-center justify-between mb-3' }, h('h3', { class: 'font-extrabold' }, 'Time per question'),
      h('div', { class: 'flex gap-3 text-[0.68rem] font-bold muted' }, h('span', null, '🟩 correct'), h('span', null, '🟥 wrong'), h('span', null, '⬜ skipped'))),
    h('div', { class: 'space-y-1.5' }, a.questions.map((q, i) => {
      const ans = a.answers[i];
      const col = ans == null ? 'rgba(148,163,184,.5)' : ans === q.correctIndex ? '#10b981' : '#f43f5e';
      return h('a', { href: `#q-${i + 1}`, class: 'flex items-center gap-2 text-xs', onclick: e => { e.preventDefault(); document.getElementById(`q-${i + 1}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
        h('span', { class: 'w-7 font-bold muted' }, `Q${i + 1}`),
        h('div', { class: 'flex-1 bar h-3' }, h('i', { style: { width: `${Math.max(3, (a.times[i] / maxT) * 100)}%`, background: col } })),
        h('span', { class: 'w-12 text-right tabular font-semibold' }, fmtDur(a.times[i])));
    }))));

  const tips = insights(a);
  if (tips.length) {
    view.append(h('div', { class: 'card card-pad mb-4 fade-up' }, h('h3', { class: 'font-extrabold mb-2' }, 'Smart insights'),
      h('ul', { class: 'space-y-2' }, tips.map(([e, t]) => h('li', { class: 'flex gap-2 text-sm text-slate-300 leading-relaxed' }, h('span', null, e), h('span', null, t))))));
  }

  // ---------- actions ----------
  const pdfBtn = h('button', { class: 'btn btn-ghost' }, icon('download', 'w-4 h-4'), 'Solution PDF');
  pdfBtn.addEventListener('click', async () => {
    pdfBtn.disabled = true;
    try { await downloadPdf(buildSolutionSheet(a), `${(a.dppId || 'practice').replace(/[^a-z0-9-]/gi, '')}-solutions.pdf`); toast('PDF downloaded', 'ok'); }
    catch (e) { toast(e.message || 'PDF failed', 'bad', 4000); }
    finally { pdfBtn.disabled = false; }
  });
  const wrongQs = a.questions.filter((q, i) => a.answers[i] !== q.correctIndex);
  const retryWrong = h('button', { class: 'btn btn-ghost', disabled: !wrongQs.length }, icon('refresh', 'w-4 h-4'), `Retry ${wrongQs.length} missed`);
  retryWrong.addEventListener('click', () => {
    store.setPending({ kind: 'mistakes', title: `Retry · ${a.title}`, topic: 'Questions you missed', subjectLabel: 'Mixed', questions: shuffle(wrongQs), durationMinutes: practiceDuration(wrongQs.length) });
    location.hash = '#/practice';
  });
  view.append(h('div', { class: 'grid grid-cols-2 gap-2 mb-2' }, pdfBtn, retryWrong));
  if (a.kind === 'dpp') view.append(h('a', { href: `#/dpp/${a.dppId}`, class: 'btn btn-ghost w-full mb-2' }, icon('play', 'w-4 h-4'), 'Re-attempt this DPP'));

  // ---------- review ----------
  view.append(h('div', { class: 'section-title' }, 'Question-by-question review'));
  const filters = ['All', 'Wrong', 'Skipped', 'Correct', 'Bookmarked'];
  let filter = 'All';
  const list = h('div', { class: 'space-y-3' });
  const seg = h('div', { class: 'seg mb-3' }, filters.map(f => h('button', { 'aria-pressed': String(f === filter), onclick: e => { filter = f; seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); renderList(); } }, f)));
  view.append(seg, list);

  function renderList() {
    fill(list, ...a.questions.map((q, i) => {
      const ans = a.answers[i];
      const kind = ans == null ? 'Skipped' : ans === q.correctIndex ? 'Correct' : 'Wrong';
      if (filter === 'Bookmarked' ? !a.bookmarks[i] : filter !== 'All' && filter !== kind) return null;
      const badge = kind === 'Correct' ? ['bg-emerald-500/15 text-emerald-300', '✓ Correct · +4'] : kind === 'Wrong' ? ['bg-rose-500/15 text-rose-300', '✗ Wrong · −1'] : ['bg-white/10 text-slate-300', '– Skipped · 0'];
      const focusQ = att.enabled ? att.perQ?.[i] : null;
      return h('div', { id: `q-${i + 1}`, class: 'card card-pad scroll-mt-20' },
        h('div', { class: 'flex items-center gap-1.5 flex-wrap mb-2' },
          h('span', { class: 'chip bg-brand-500/20 text-brand-300' }, `Q${i + 1}`), subjChip(q.subject), diffChip(q.difficulty),
          a.bookmarks[i] ? h('span', { class: 'chip bg-brand-500/15 text-brand-300' }, '🔖') : null,
          h('span', { class: `chip ml-auto ${badge[0]}` }, badge[1])),
        h('div', { class: 'flex gap-3 text-[0.72rem] muted font-semibold mb-2' },
          h('span', null, `⏱ ${fmtDur(a.times[i])} spent`), focusQ != null ? h('span', null, `👀 ${focusQ}% focus`) : null,
          h('span', { class: 'truncate' }, `${q.chapter} › ${q.topic}`)),
        rich('div', 'qtext mb-3', q.question),
        h('div', { class: 'space-y-2' }, q.options.map((o, j) => {
          const cls = j === q.correctIndex ? 'correct' : j === ans ? 'wrong' : '';
          const tag = j === q.correctIndex ? (j === ans ? 'Your answer ✓' : 'Correct answer') : j === ans ? 'Your answer' : null;
          return h('div', { class: `option ${cls}` }, h('span', { class: 'key' }, LETTERS[j]), h('div', { class: 'flex-1 min-w-0' }, rich('span', 'otext block', o), tag ? h('span', { class: `text-[0.68rem] font-extrabold uppercase tracking-wide ${j === q.correctIndex ? 'text-emerald-300' : 'text-rose-300'}` }, tag) : null));
        })),
        h('div', { class: 'mt-3' }, h('div', { class: 'text-xs font-extrabold uppercase tracking-wider text-brand-300 mb-1.5' }, '💡 Explanation'), rich('div', 'explain', q.explanation)));
    }).filter(Boolean));
    if (!list.children.length) list.append(h('p', { class: 'muted text-sm text-center py-6' }, `No ${filter.toLowerCase()} questions here.`));
  }
  renderList();

  view.append(h('a', { href: '#/today', class: 'btn btn-primary w-full mt-6' }, 'Back to home'));
}
