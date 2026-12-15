// Out-of-syllabus flags, student side: the "how flagging works" demo and the toasts when the mentor decides.
// Her flag is a request: the marks stay the same until the mentor accepts it (config.flagReviews → engine.applyFlagReviews).
import { h, icon, toast, openOverlay } from '../ui.js';
import * as store from '../store.js';

const SEEN = 'neet27:flagDemoSeen:v1';
const NS = 'http://www.w3.org/2000/svg';
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// the demo's numbers: a wrong answer (−1) on a question that turns out to be out of syllabus
const FROM = { score: 47, max: 60 }, TO = { score: 48, max: 56 };
const pctOf = (s, m) => Math.round((Math.max(0, s) / m) * 100);

function ring() {
  const r = 26, c = 2 * Math.PI * r;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('class', 'fd-ring'); svg.setAttribute('aria-hidden', 'true');
  const mk = cls => { const e = document.createElementNS(NS, 'circle'); e.setAttribute('cx', 32); e.setAttribute('cy', 32); e.setAttribute('r', r); e.setAttribute('class', cls); return e; };
  const track = mk('fd-ring-track'), arc = mk('fd-ring-arc');
  arc.setAttribute('stroke-dasharray', String(c));
  svg.append(track, arc);
  const set = p => arc.setAttribute('stroke-dashoffset', String(c * (1 - p / 100)));
  set(pctOf(FROM.score, FROM.max));
  return { svg, set };
}

function countTo(el, from, to, ms, fmt = String) {
  if (from === to || ms <= 0) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** The animated explainer (about 4 s). Opens as a pop-up; auto = shown on her first flag. */
export function flagDemo({ auto = false } = {}) {
  try { localStorage.setItem(SEEN, '1'); } catch {}
  const st = store.streak?.() || { current: 0 };
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));

  const score = h('span', { class: 'fd-num' }, String(FROM.score));
  const max = h('span', { class: 'fd-max' }, String(FROM.max));
  const pctEl = h('span', null, String(pctOf(FROM.score, FROM.max)));
  const rg = ring();
  const steps = ['Flag', 'Review', 'Re-marked'].map((t, k) => h('li', { class: 'fd-step', 'data-n': k + 1 }, h('span', { class: 'fd-dot' }, String(k + 1)), h('span', null, t)));
  const stage = h('div', { class: 'fd-stage', 'data-step': '0' },
    h('ol', { class: 'fd-steps', 'aria-hidden': 'true' }, steps),
    // the question
    h('div', { class: 'fd-q' },
      h('div', { class: 'flex items-center gap-1.5 mb-2' },
        h('span', { class: 'chip bg-brand-500/20 text-brand-300' }, 'Q7'),
        h('span', { class: 'fd-mark' }, h('span', { class: 'fd-mark-a' }, '✗ Wrong · −1'), h('span', { class: 'fd-mark-b' }, '🚩 Not marked'))),
      h('i', { class: 'fd-line' }), h('i', { class: 'fd-line fd-line-s' }),
      h('div', { class: 'fd-flag-row' },
        h('span', { class: 'fd-flag' }, h('span', { class: 'fd-flag-a' }, '🚩 Out of syllabus?'), h('span', { class: 'fd-flag-b' }, '🚩 Sent for review')),
        h('span', { class: 'fd-tap', 'aria-hidden': 'true' }),
        h('span', { class: 'fd-plane', 'aria-hidden': 'true' }, '📨'))),
    // what happens meanwhile
    h('div', { class: 'fd-status' },
      h('span', { class: 'fd-s fd-s0' }, 'Spot a question that is not in your syllabus…'),
      h('span', { class: 'fd-s fd-s1' }, h('span', { class: 'fd-wait' }, '⏳'), ' Waiting for your mentor · ', h('b', null, 'score stays the same')),
      h('span', { class: 'fd-s fd-s2' }, '✅ ', h('b', null, 'Mentor approved'), ' · Q7 is left out')),
    // the score
    h('div', { class: 'fd-score' },
      h('div', { class: 'fd-ring-box' }, rg.svg, h('div', { class: 'fd-ring-txt' }, h('span', null, pctEl, '%'))),
      h('div', { class: 'min-w-0' },
        h('div', { class: 'text-[0.68rem] font-extrabold uppercase tracking-wider muted' }, 'Your score'),
        h('div', { class: 'fd-big tabular' }, score, h('span', { class: 'fd-of' }, ' / ', max)),
        h('div', { class: 'fd-tags' }, h('span', { class: 'fd-tag fd-same' }, '= same score'), h('span', { class: 'fd-tag fd-up' }, '↑ smaller total, higher %')))),
    h('div', { class: 'fd-end' },
      h('p', { class: 'text-sm leading-relaxed' }, 'If your mentor says it ', h('b', null, 'is'), ' in the syllabus, nothing changes: it still counts.'),
      st.current > 0 ? h('span', { class: 'chip bg-amber-500/15 text-amber-300 fd-streak' }, `🔥 ${st.current}-day streak · keep it going!`) : null));

  const replayBtn = h('button', { class: 'btn btn-ghost' }, icon('refresh', 'w-4 h-4'), 'Replay');
  const content = h('div', { class: 'fd' },
    h('h3', { class: 'text-lg font-extrabold pr-10' }, auto ? '🚩 Flag sent! Here is what happens' : '🚩 How flagging works'),
    h('p', { class: 'muted text-xs mt-1 mb-3 leading-relaxed' }, 'Your flag goes to your mentor. Your score only changes if your mentor agrees.'),
    stage,
    h('div', { class: 'grid grid-cols-2 gap-2 mt-4' }, replayBtn, h('button', { class: 'btn btn-primary', onclick: () => ov.close() }, 'Got it')));
  const ov = openOverlay({ kind: 'modal', content, onClose: () => timers.forEach(clearTimeout) });
  ov.box.classList.add('fd-modal');

  function play() {
    timers.forEach(clearTimeout); timers.length = 0;
    // step n switches on classes on1 … onN (CSS reads "from step k on" as .onK)
    const at = n => { stage.dataset.step = String(n); stage.className = ['fd-stage', ...Array.from({ length: n }, (_, k) => `on${k + 1}`)].join(' '); };
    if (reduced()) {
      at(5); score.textContent = TO.score; max.textContent = TO.max; pctEl.textContent = pctOf(TO.score, TO.max); rg.set(pctOf(TO.score, TO.max));
      return;
    }
    at(0); score.textContent = FROM.score; max.textContent = FROM.max; pctEl.textContent = pctOf(FROM.score, FROM.max); rg.set(pctOf(FROM.score, FROM.max));
    later(450, () => at(1));                       // tap
    later(800, () => at(2));                       // sent for review: score stays the same
    later(2100, () => at(3));                      // mentor approved
    later(2500, () => {                            // re-marked: score up, total down, percent up
      at(4);
      countTo(score, FROM.score, TO.score, 900);
      countTo(max, FROM.max, TO.max, 900);
      countTo(pctEl, pctOf(FROM.score, FROM.max), pctOf(TO.score, TO.max), 900);
      rg.set(pctOf(TO.score, TO.max));
    });
    later(3600, () => at(5));                      // the end: what a "no" means, streak
  }
  replayBtn.addEventListener('click', play);
  requestAnimationFrame(play);
  return ov;
}

/** First flag ever: show the demo once. Returns true if it was shown. */
export function maybeFlagDemo() {
  let seen = false;
  try { seen = !!localStorage.getItem(SEEN); } catch {}
  if (seen) return false;
  flagDemo({ auto: true });
  return true;
}

/** "How flagging works ▶" link. */
export const howLink = (cls = '') => h('button', { type: 'button', class: `fd-how ${cls}`, onclick: e => { e.stopPropagation(); flagDemo(); } }, 'How flagging works ▶');

/** Her app picked up the mentor's decisions: a toast per decision (a summary when there are many). */
export function announceReviews(events) {
  const fresh = events.filter(e => e.d);
  if (!fresh.length) return;
  const one = ({ a, i, d }) => (d === 'ok'
    ? toast(`✅ Your flag on Q${i + 1} was accepted: new score ${a.result.score}/${a.result.max}`, 'ok', 6500)
    : toast(`❌ Flag on Q${i + 1} not accepted: it still counts`, 'warn', 6500));
  if (fresh.length <= 3) { fresh.forEach((e, k) => setTimeout(() => one(e), k * 450)); return; }
  const ok = fresh.filter(e => e.d === 'ok').length, no = fresh.length - ok;
  toast([ok ? `✅ ${ok} flag${ok > 1 ? 's' : ''} accepted` : null, no ? `❌ ${no} not accepted` : null].filter(Boolean).join(' · ') + (ok ? '. Your scores are updated.' : '. Those questions still count.'), ok ? 'ok' : 'warn', 7000);
}
