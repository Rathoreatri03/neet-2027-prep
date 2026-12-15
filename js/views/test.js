import { h, icon, rich, mathify, subjChip, diffChip, fmtClock, toast, openOverlay, confirmDialog, LETTERS, fill } from '../ui.js';
import * as store from '../store.js';
import { goTo, choose, timeLeft, liveTime, counts, finalize, pauseClock, resumeClock, recoverClock } from '../engine.js';
import { startProctor, enterFullscreen, exitFullscreen, fullscreenSupported } from '../proctor.js';
import * as attention from '../attention.js';
import { maybeFlagDemo, howLink } from './flags.js';

export default function test(view) {
  const s = store.getActive();
  if (!s) { location.replace('#/today'); return; }
  const n = s.questions.length;
  const wantFs = () => s.fullscreen !== false && fullscreenSupported();
  s.oos ||= Array(n).fill(false);
  let done = false;
  let warnOv = null;
  const rule = s.focusRule || null; // strict focus rules: look-aways speed the clock and cut marks
  const label = s.practice ? `${s.title} · practice` : s.title;
  const live = () => store.setNow({ doing: 'test', title: label, testKind: s.kind, q: s.current + 1, of: s.questions.length, answered: s.answers.filter(x => x != null).length, strikes: s.strikes, endsAt: s.endsAt });
  const save = () => { if (!done) { store.setActive(s); live(); } };

  // ---------- resume after reload / reopening the app ----------
  const resumed = !!s.opened;
  s.opened = true;
  if (resumed) {
    recoverClock(s);
    // One leaving episode = one strike. If a strike was just recorded (e.g. the "Leave site?"
    // dialog kicked her out of full screen right before the reload), don't count the reload again.
    const lastT = s.events.length ? s.events[s.events.length - 1].t : 0;
    const alreadyCounted = s.awayOpen || (s.lastTick && lastT >= s.lastTick - 2000);
    if (!alreadyCounted) { s.strikes++; s.events.push({ t: Date.now(), reason: 'Reloaded or closed the test page' }); }
    s.awayOpen = false;
  }
  resumeClock(s);
  save();

  // ---------- layout ----------
  const timerEl = h('span', { class: 'timer-pill chip chip-soft text-base px-3 py-1.5' });
  const strikesEl = h('span', { class: 'chip px-2 py-1.5', title: 'Screen exits' });
  const camBubble = h('div', { class: 'cam-bubble hidden', title: 'Focus tracker' });
  const qCounter = h('div', { class: 'text-xs font-bold muted truncate' });
  const progress = h('i', { style: { background: 'linear-gradient(90deg,#a78bfa,#38bdf8)', width: '0%' } });
  const nudge = h('div', { style: { top: 'calc(var(--sat) + 5rem)' }, class: 'hidden fixed inset-x-0 z-40 flex justify-center px-4 pointer-events-none' },
    h('div', { class: 'toast warn' }, '👀 Eyes on the question! Your focus is drifting.'));
  const alertHead = h('div', { class: 'font-extrabold text-[0.95rem] leading-tight' }, '👀 Look at the screen!');
  const alertSub = h('div', { class: 'text-xs font-semibold leading-snug mt-0.5' });
  const focusAlert = h('div', { class: 'focus-alert hidden', role: 'alert', 'aria-live': 'assertive' },
    h('div', { class: 'focus-alert-box' }, h('span', { class: 'focus-alert-eye', 'aria-hidden': 'true' }, '👀'), h('div', { class: 'min-w-0 flex-1' }, alertHead, alertSub)));

  const header = h('div', { class: 'sticky top-0 z-30 glass-bar border-b border-white/5 safe-top' },
    h('div', { class: 'flex items-center gap-2 px-4 h-14' },
      h('div', { class: 'flex-1 min-w-0' }, h('div', { class: 'font-extrabold text-sm truncate' }, s.title), qCounter),
      camBubble, strikesEl, timerEl),
    h('div', { class: 'bar rounded-none h-1' }, progress));

  const card = h('div', { class: 'px-4 lg:px-10 pt-4 lg:pt-8 pb-40 lg:pb-32 max-w-3xl w-full mx-auto' });
  const sidePal = h('div', { class: 'palette-grid' });
  const sideCounts = h('div', { class: 'grid grid-cols-2 gap-2 text-xs font-semibold mb-4' });
  const side = h('aside', { class: 'hidden lg:block w-80 flex-none border-l border-white/5 p-6 sticky top-[3.75rem] self-start h-[calc(100vh-3.75rem)] overflow-y-auto' },
    h('h3', { class: 'font-extrabold mb-3' }, 'Question palette'), sideCounts, sidePal,
    h('button', { class: 'btn btn-primary w-full mt-6', onclick: () => askSubmit() }, icon('flag', 'w-4 h-4'), 'Submit test'));
  const prevBtn = h('button', { class: 'btn btn-ghost px-3', 'aria-label': 'Previous question' }, icon('left'));
  const bmBtn = h('button', { class: 'btn btn-ghost px-3', 'aria-label': 'Bookmark' }, icon('bookmark'));
  const palBtn = h('button', { class: 'btn btn-ghost px-3', 'aria-label': 'Question palette' }, icon('grid'));
  const nextBtn = h('button', { class: 'btn btn-primary flex-1' });
  const bottom = h('div', { class: 'fixed bottom-0 inset-x-0 z-30 glass-bar border-t border-white/5 safe-bottom' },
    h('div', { class: 'max-w-2xl mx-auto flex items-center gap-2 px-4 py-3 lg:max-w-3xl' }, prevBtn, bmBtn, palBtn, nextBtn));

  view.append(h('div', { class: 'no-select min-h-screen' }, header, h('div', { class: 'flex' }, h('div', { class: 'flex-1 min-w-0' }, card), side), bottom, nudge, focusAlert));

  // ---------- rendering ----------
  let optionEls = [];
  let stopwatchEl, oosBtn;

  function renderQuestion(dir = 0) {
    const i = s.current;
    const q = s.questions[i];
    stopwatchEl = h('span', { class: 'chip bg-white/5 text-slate-300 tabular' }, icon('clock', 'w-3.5 h-3.5'), '00:00');
    optionEls = q.options.map((o, j) => {
      const b = h('button', { class: 'option', onclick: () => pick(j) }, h('span', { class: 'key' }, LETTERS[j]), rich('span', 'otext', o));
      return b;
    });
    const clearBtn = h('button', { class: 'text-xs font-bold text-brand-300 underline-offset-4 hover:underline', onclick: () => { if (s.answers[s.current] != null) pick(s.answers[s.current]); } }, 'Clear response');
    oosBtn = h('button', { class: 'chip chip-soft py-2 px-3 ml-auto', onclick: () => {
      if (s.oosPaper?.[s.current]) { toast('Your mentor marked this one out of syllabus. It never counts.', '', 2600); return; }
      // a flag is a request: the mentor reviews it after the test; her score changes only if it is accepted
      s.oos[s.current] = !s.oos[s.current];
      refresh(); save();
      toast(s.oos[s.current] ? '🚩 Sent for review. Your score stays the same until your mentor checks it.' : 'Flag withdrawn: it counts as before.', s.oos[s.current] ? 'warn' : '', 2600);
      if (s.oos[s.current]) maybeFlagDemo();
    } }, icon('flag', 'w-3.5 h-3.5'), 'Out of syllabus?');
    fill(card, h('div', { class: dir > 0 ? 'slide-left' : dir < 0 ? 'slide-right' : 'fade-up' },
      h('div', { class: 'flex items-center gap-1.5 flex-wrap mb-3' },
        h('span', { class: 'chip bg-brand-500/20 text-brand-300' }, `Q${i + 1}`), subjChip(q.subject), diffChip(q.difficulty),
        h('span', { class: 'ml-auto' }, stopwatchEl)),
      h('div', { class: 'text-[0.72rem] muted font-semibold mb-2' }, `${q.chapter} › ${q.topic}`),
      rich('div', 'qtext mb-5', q.question),
      h('div', { class: 'space-y-2.5' }, optionEls),
      h('div', { class: 'flex items-center gap-3 mt-4' }, clearBtn, oosBtn),
      s.oosPaper?.[i] ? null : h('div', { class: 'flex justify-end mt-1.5' }, howLink())));
    refresh();
    window.scrollTo({ top: 0 });
  }

  function refresh() {
    const i = s.current;
    optionEls.forEach((el, j) => el.classList.toggle('selected', s.answers[i] === j));
    const c = counts(s);
    progress.style.width = `${(c.answered / n) * 100}%`;
    fill(qCounter, `Q ${i + 1} of ${n} · ${c.answered} done`,
      s.practice ? h('span', { class: 'text-brand-300' }, ' · practice') : null,
      rule ? h('span', { class: s.penaltyMarks ? 'text-rose-300' : '' }, s.penaltyMarks ? ` · ✂️ −${s.penaltyMarks}` : ' · 🛡️') : null);
    bmBtn.classList.toggle('text-brand-300', !!s.bookmarks[i]);
    bmBtn.style.borderColor = s.bookmarks[i] ? 'rgba(167,139,250,.7)' : '';
    bmBtn.querySelector('path')?.setAttribute('fill', s.bookmarks[i] ? 'currentColor' : 'none');
    prevBtn.disabled = i === 0;
    const last = i === n - 1;
    fill(nextBtn, last ? icon('flag', 'w-4 h-4') : null, last ? 'Submit' : (s.answers[i] == null ? 'Skip' : 'Save & Next'), last ? null : icon('right', 'w-4 h-4'));
    if (oosBtn) {
      const mentor = !!s.oosPaper?.[i], on = mentor || !!s.oos[i];
      oosBtn.className = `chip py-2 px-3 ml-auto ${on ? 'bg-amber-500/20 text-amber-300' : 'chip-soft'}`;
      oosBtn.lastChild.textContent = mentor ? 'Out of syllabus (mentor): not marked' : on ? 'Sent for review' : 'Out of syllabus?';
    }
    renderSide(c);
    const left = s.maxStrikes - s.strikes;
    fill(strikesEl, icon('shield', 'w-3.5 h-3.5'), `${s.strikes}/${s.maxStrikes}`);
    strikesEl.className = `chip px-2 py-1.5 ${s.strikes === 0 ? 'bg-white/5 text-slate-300' : left <= 1 && s.strict ? 'bg-rose-500/20 text-rose-200' : 'bg-amber-500/15 text-amber-200'}`;
  }

  function pick(j) {
    choose(s, j);
    refresh();
    save();
    if (navigator.vibrate) navigator.vibrate(8);
  }
  function move(delta) {
    if (goTo(s, s.current + delta)) { save(); renderQuestion(delta); }
  }

  function renderSide(c) {
    fill(sideCounts,
      h('span', { class: 'text-emerald-300' }, `● ${c.answered} answered`), h('span', { class: 'text-rose-300' }, `● ${c.notAnswered} not answered`),
      h('span', { class: 'muted' }, `● ${c.notVisited} not visited`), h('span', { class: 'text-brand-300' }, `● ${c.bookmarked} bookmarked`));
    fill(sidePal, s.questions.map((q, i) => {
      const cls = s.answers[i] != null ? 'ans' : s.visited[i] ? 'na' : 'nv';
      return h('button', { class: `pal ${cls} ${i === s.current ? 'cur' : ''} ${s.bookmarks[i] ? 'bm' : ''}`, onclick: () => { const d = i - s.current; if (goTo(s, i)) { save(); renderQuestion(Math.sign(d)); } } }, String(i + 1));
    }));
  }

  // ---------- palette ----------
  function openPalette() {
    const c = counts(s);
    const legend = (cls, label, v) => h('div', { class: 'flex items-center gap-2 text-xs font-semibold' }, h('span', { class: `pal ${cls} w-6 h-6 text-[0.6rem]` }, String(v)), label);
    const ov = openOverlay({
      kind: 'sheet',
      content: h('div', null,
        h('div', { class: 'flex items-center justify-between mb-3' }, h('h3', { class: 'font-extrabold text-lg' }, 'Question palette'), h('span', { class: 'timer-pill text-sm muted' }, fmtClock(timeLeft(s)) + ' left')),
        h('div', { class: 'grid grid-cols-2 gap-2 mb-4' },
          legend('ans', 'Answered', c.answered), legend('na', 'Not answered', c.notAnswered),
          legend('nv', 'Not visited', c.notVisited), h('div', { class: 'flex items-center gap-2 text-xs font-semibold' }, h('span', { class: 'w-3 h-3 rounded-full bg-brand-400' }), `Bookmarked (${c.bookmarked})`)),
        h('div', { class: 'palette-grid' }, s.questions.map((q, i) => {
          const cls = s.answers[i] != null ? 'ans' : s.visited[i] ? 'na' : 'nv';
          return h('button', { class: `pal ${cls} ${i === s.current ? 'cur' : ''} ${s.bookmarks[i] ? 'bm' : ''}`, onclick: () => { ov.close(); const d = i - s.current; if (goTo(s, i)) { save(); renderQuestion(Math.sign(d)); } } }, String(i + 1));
        })),
        h('button', { class: 'btn btn-primary w-full mt-5', onclick: () => { ov.close(); askSubmit(); } }, icon('flag', 'w-4 h-4'), 'Submit test')),
    });
  }

  async function askSubmit() {
    const c = counts(s);
    const row = (k, v, cls = '') => h('div', { class: 'flex justify-between py-1.5 border-b border-white/5 text-sm' }, h('span', { class: 'muted' }, k), h('b', { class: cls }, String(v)));
    const ok = await confirmDialog({
      title: s.kind === 'exam' ? 'Submit your test?' : 'Submit your DPP?', iconName: 'flag', ok: 'Submit', cancel: 'Keep going',
      body: h('div', { class: 'mt-2' }, row('Answered', c.answered, 'text-emerald-300'), row('Not answered', c.notAnswered + c.notVisited, 'text-rose-300'), row('Bookmarked', c.bookmarked, 'text-brand-300'), row('Time left', fmtClock(timeLeft(s)))),
    });
    if (ok) submit('submitted');
  }

  function submit(reason) {
    if (done) return;
    done = true;
    clearInterval(iv);
    stopProctor();
    attention.stopCamera();
    exitFullscreen();
    warnOv?.close();
    const attempt = finalize(s, reason);
    store.addAttempt(attempt);
    store.clearActive();
    store.logActivity('submit', { title: label, ...(s.practice ? { practice: true } : {}), ...(attempt.result.penalty ? { penalty: attempt.result.penalty } : {}), testKind: s.kind, score: attempt.result.score, max: attempt.result.max, correct: attempt.result.correct, wrong: attempt.result.wrong, reason, strikes: s.strikes, minutes: Math.round((attempt.elapsedSec || 0) / 60) });
    if (reason === 'time') toast("⏰ Time's up! Your DPP was submitted.", 'warn', 4000);
    if (reason === 'strikes') toast(`🛡️ Auto-submitted: you left the test screen ${s.strikes} times.`, 'bad', 5000);
    location.hash = `#/result/${attempt.id}`;
  }

  // ---------- strike warnings ----------
  function showWarning(lastReason) {
    if (done) return;
    warnOv?.close();
    const left = s.maxStrikes - s.strikes;
    const fsNeeded = wantFs() && !document.fullscreenElement;
    const title = s.strict
      ? (left === 1 ? '⚠️ Last warning!' : 'You left the test screen')
      : 'Exit recorded';
    const body = s.strict
      ? (left === 1
        ? `Exit ${s.strikes} of ${s.maxStrikes}. Only 1 attempt left. If you leave once more, your test will be submitted automatically.`
        : `Exit ${s.strikes} of ${s.maxStrikes}. Only ${left} attempts left. Exit #${s.maxStrikes} submits your test automatically.`)
      : `You have left the test ${s.strikes} time(s). This will appear in your report.`;
    warnOv = openOverlay({
      dismissible: false,
      content: h('div', { class: 'text-center' },
        h('div', { class: `w-16 h-16 mx-auto rounded-3xl grid place-items-center mb-3 ${left <= 1 && s.strict ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/15 text-amber-300'}` }, icon('alert', 'w-8 h-8')),
        h('h3', { class: 'text-xl font-extrabold' }, title),
        h('p', { class: 'muted text-sm mt-2 leading-relaxed' }, body),
        lastReason ? h('p', { class: 'text-xs mt-3 text-slate-500' }, `Reason: ${lastReason}`) : null,
        h('div', { class: 'flex justify-center gap-1.5 mt-4' }, Array.from({ length: s.maxStrikes }, (_, k) =>
          h('span', { class: `w-8 h-2 rounded-full ${k < s.strikes ? 'bg-rose-500' : 'bg-white/15'}` }))),
        h('p', { class: 'text-xs muted mt-4' }, '⏳ The countdown kept running while you were away.'),
        h('button', { class: 'btn btn-primary w-full mt-4', onclick: () => {
          if (fsNeeded) enterFullscreen();
          warnOv.close(); warnOv = null;
        } }, fsNeeded ? icon('maximize', 'w-4 h-4') : null, fsNeeded ? 'Continue in full screen' : 'I understand, continue')),
    });
  }

  let lastReason = '';
  const stopProctor = startProctor({
    isFullscreenWanted: () => wantFs() && !done,
    onPause() {
      if (done) return;
      pauseClock(s);
      s.awayOpen = true;
      save();
    },
    onAway(reason) {
      if (done) return;
      pauseClock(s);
      s.awayOpen = true;
      s.strikes++;
      lastReason = reason;
      s.events.push({ t: Date.now(), reason });
      save();
      store.logActivity('leave', { title: s.title, reason, strikes: s.strikes, max: s.maxStrikes });
      refresh();
      if (s.strict && s.strikes >= s.maxStrikes) submit('strikes');
    },
    onReturn() {
      if (done) return;
      s.awayOpen = false;
      resumeClock(s);
      save();
      showWarning(lastReason);
    },
    onFullscreenLost() {
      if (done || document.visibilityState !== 'visible') return;
      // Still on the page: resume the clock but insist on going back to full screen.
      s.awayOpen = false;
      resumeClock(s);
      save();
      showWarning(lastReason || 'Exited full screen');
    },
  });

  // ---------- focus tracker ----------
  // A look-away = not focused for more than LOOK_AWAY_MS. On strict papers each one shows a warning banner,
  // makes the countdown run `speed`× (by pulling endsAt earlier, so it survives reloads) and, after
  // `grace` free ones, cuts `penalty` marks (s.penaltyMarks, subtracted from the final score).
  let awayStart = null, episodeCounted = false, absentCounted = false, lastSampleAt = 0, fastNow = false;
  const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  function speedUp(ms) {
    if (!rule || rule.speed <= 1 || ms <= 0) return;
    const extra = (rule.speed - 1) * ms;
    s.endsAt -= extra;
    s.fastSec = (s.fastSec || 0) + extra / 1000;
  }
  function showFocusAlert(cut) {
    const used = s.focusLog.length, free = Math.max(0, rule.grace - used);
    const fast = rule.speed > 1 ? `the clock runs ${rule.speed}×` : '';
    alertHead.textContent = cut > 0 || (rule.penalty > 0 && !free)
      ? `👀 Look at the screen: ${fast ? `${fast} and ` : ''}marks are being cut`
      : `👀 Look at the screen${fast ? `: ${fast}` : '!'}`;
    alertSub.textContent = cut > 0
      ? `−${attention.fmtMarks(cut)} for this look-away · −${s.penaltyMarks} in total.`
      : rule.penalty > 0
        ? (free ? `Look-away ${used} of ${rule.grace} free. ${plural(free, 'free look-away')} left, then −${attention.fmtMarks(rule.penalty)} each.` : `Next look-away costs −${attention.fmtMarks(rule.penalty)}.`)
        : 'Look back to bring the clock to normal speed.';
    focusAlert.classList.toggle('cut', cut > 0);
    focusAlert.classList.remove('hidden', 'shake'); void focusAlert.offsetWidth; focusAlert.classList.add('shake');
    if (navigator.vibrate) navigator.vibrate([70, 50, 70]);
  }
  function setFast(on) {
    if (fastNow === on) return;
    fastNow = on;
    if (!on) focusAlert.classList.add('hidden');
    drawTimer();
  }
  function onFocusSample({ state, calibrated }) {
    if (done) return;
    camBubble.className = `cam-bubble ${calibrated ? (state === 'focused' ? 'focused' : state === 'absent' ? 'absent' : 'away') : ''}`;
    const now = Date.now();
    const dt = lastSampleAt ? Math.min(1000, now - lastSampleAt) : 0;
    lastSampleAt = now;
    // strict: a hidden face counts even before calibration (covering the camera is no way out)
    if (!(calibrated || (rule && state === 'absent')) || s.qEnteredAt == null) return;
    const a = s.attention;
    a.samples++;
    a.perQ[s.current].s++;
    if (state === 'focused') {
      a.focused++; a.perQ[s.current].f++;
      if (rule && episodeCounted) {
        const last = s.focusLog[s.focusLog.length - 1];
        if (last && last.sec == null) last.sec = Math.round((now - last.t) / 1000);
        save();
      }
      awayStart = null; episodeCounted = false; absentCounted = false;
      nudge.classList.add('hidden');
      setFast(false);
    } else {
      awayStart ??= now;
      if (now - awayStart > attention.LOOK_AWAY_MS && !episodeCounted) {
        a.lookAways++; episodeCounted = true;
        if (rule) {
          const cut = s.focusLog.length + 1 > rule.grace ? rule.penalty : 0;
          s.penaltyMarks = Math.round(((s.penaltyMarks || 0) + cut) * 100) / 100;
          s.focusLog.push({ t: awayStart, q: s.current + 1, state, penalty: cut });
          speedUp(now - awayStart); // the whole look-away runs fast, from the moment she looked away
          showFocusAlert(cut);
          setFast(true);
          refresh(); save();
        }
      } else if (rule && episodeCounted) { speedUp(dt); drawTimer(); }
      if (state === 'absent' && now - awayStart > attention.LOOK_AWAY_MS && !absentCounted) { a.faceLost++; absentCounted = true; }
      if (!rule && now - awayStart > 5000) nudge.classList.remove('hidden');
    }
  }
  if (s.attention.enabled) {
    camBubble.classList.remove('hidden');
    (async () => {
      try {
        if (!attention.isRunning()) { await attention.startCamera(); attention.recalibrate(); }
        await attention.loadModel();
        if (done) return;
        fill(camBubble, attention.previewEl());
        attention.track(onFocusSample);
      } catch {
        if (!done) {
          toast(rule ? '⚠️ Focus tracker stopped: the camera is unavailable. This is noted in your report.' : 'Focus tracker paused (camera unavailable).', 'warn', rule ? 5000 : 2600);
          camBubble.classList.add('hidden');
          if (rule) { s.events.push({ t: Date.now(), reason: 'Focus tracker stopped (camera unavailable)' }); save(); }
        }
      }
    })();
  }

  // ---------- controls ----------
  prevBtn.addEventListener('click', () => move(-1));
  nextBtn.addEventListener('click', () => (s.current === n - 1 ? askSubmit() : move(1)));
  bmBtn.addEventListener('click', () => { s.bookmarks[s.current] = !s.bookmarks[s.current]; refresh(); save(); toast(s.bookmarks[s.current] ? '🔖 Bookmarked, saved to your Mistake Bank' : 'Bookmark removed', '', 1500); });
  palBtn.addEventListener('click', openPalette);

  let tx = 0, ty = 0;
  card.addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  card.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50 && !e.target.closest('.katex-display')) move(dx < 0 ? 1 : -1);
  }, { passive: true });

  const onKey = e => {
    if (document.querySelector('#overlay-root .modal, #overlay-root .sheet')) return;
    const k = e.key.toLowerCase();
    const idx = ['1', '2', '3', '4'].indexOf(k) >= 0 ? ['1', '2', '3', '4'].indexOf(k) : ['a', 'b', 'c', 'd'].indexOf(k);
    if (idx >= 0) pick(idx);
    else if (k === 'arrowright') move(1);
    else if (k === 'arrowleft') move(-1);
    else if (k === 'p') openPalette();
  };
  document.addEventListener('keydown', onKey);
  const onPageHide = () => { if (!done) { pauseClock(s); store.setActive(s); } };
  window.addEventListener('pagehide', onPageHide);

  // ---------- clock ----------
  function drawTimer(now = Date.now()) {
    const left = timeLeft(s, now);
    fill(timerEl, icon('clock', 'w-4 h-4'), fmtClock(left), fastNow && rule?.speed > 1 ? h('b', { class: 'fast-x' }, `${rule.speed}×`) : null);
    timerEl.classList.toggle('low', left <= 60);
    timerEl.classList.toggle('fast', fastNow);
    return left;
  }
  let warned5 = false, warned1 = false;
  function tick() {
    if (done) return;
    const now = Date.now();
    if (document.visibilityState === 'visible') s.lastTick = now;
    const left = drawTimer(now);
    if (stopwatchEl) stopwatchEl.lastChild.textContent = fmtClock(liveTime(s, s.current, now));
    if (!warned5 && left <= 300 && s.durationSec > 600) { warned5 = true; toast('⏳ 5 minutes left', 'warn'); }
    if (!warned1 && left <= 60 && s.durationSec > 120) { warned1 = true; toast('⏳ 1 minute left. Mark your final answers!', 'bad'); }
    if (left <= 0) { submit('time'); return; }
    save();
  }
  const iv = setInterval(tick, 1000);

  renderQuestion();
  tick();
  mathify(card);

  // Post-resume checks
  if (resumed) {
    if (timeLeft(s) <= 0) submit('time');
    else if (s.strict && s.strikes >= s.maxStrikes) submit('strikes');
    else showWarning(s.events.length ? s.events[s.events.length - 1].reason : '');
  }

  return () => {
    clearInterval(iv);
    stopProctor();
    attention.untrack();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('pagehide', onPageHide);
    if (!done) store.setActive(s);
  };
}
