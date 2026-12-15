import { h, icon, subjChip, toggle, toast, niceDate, emptyState, openOverlay, fmtDur } from '../ui.js';
import * as store from '../store.js';
import { getPaper, isOpen } from '../api.js';
import { rulesFor, canSee, isPaperOos } from '../config.js';
import { isAdmin, session } from '../auth.js';
import { createSession } from '../engine.js';
import { enterFullscreen, fullscreenSupported } from '../proctor.js';
import * as attention from '../attention.js';
import { buildWorksheet, downloadPdf } from '../pdf.js';
import { showExamSyllabus } from './exams.js';

export const practiceDuration = n => Math.max(2, Math.ceil(n * 1.2));
const CAM_PREF = 'neet27:camOn';

export async function prestartPaper(view, kind, id) {
  const me = session();
  if (me && !me.open && !isAdmin() && !canSee(id, me.uid)) {
    view.append(emptyState('book', 'Not assigned to you', 'Your mentor has not given you this paper. Check your DPPs and Exams for the ones you have.', h('a', { href: '#/dpps', class: 'btn btn-ghost' }, 'My DPPs')));
    return;
  }
  const doc = await getPaper(kind, id);
  if (kind === 'exam' && !isOpen({ availableFrom: doc.availableFrom || doc.date }) && !isAdmin()) {
    view.append(emptyState('calendar', 'This exam is not open yet', `It opens ${new Date(doc.availableFrom).toLocaleString()}. Prepare its syllabus meanwhile!`, h('a', { href: '#/exams', class: 'btn btn-ghost' }, 'Back to exams')));
    return;
  }
  return render(view, {
    dppId: doc.id, kind, title: doc.title, date: doc.date, topic: doc.topic, instructions: doc.instructions,
    questions: doc.questions, durationMinutes: doc.durationMinutes || Math.ceil(doc.questions.length * (kind === 'exam' ? 1.2 : 1.5)),
    back: kind === 'exam' ? '#/exams' : '#/dpps', syllabus: doc.syllabus,
  });
}

export async function prestartCustom(view) {
  const p = store.getPending();
  if (!p?.questions?.length) {
    view.append(emptyState('list', 'Nothing to practise', 'Build a practice set from the Syllabus page or the Mistake Bank.', h('a', { href: '#/vault', class: 'btn btn-ghost' }, 'Open the syllabus')));
    return;
  }
  return render(view, { ...p, back: p.kind === 'mistakes' ? '#/mistakes' : '#/vault' });
}

function rulesSheet(cfg, rules) {
  const row = (ic, t, d) => h('li', { class: 'flex gap-3 fade-up' }, h('span', { class: 'w-9 h-9 flex-none rounded-xl grid place-items-center bg-white/5 text-brand-300' }, icon(ic, 'w-4 h-4')), h('div', null, h('div', { class: 'font-bold text-sm' }, t), h('div', { class: 'text-xs muted leading-relaxed' }, d)));
  openOverlay({
    kind: 'sheet',
    content: h('div', null,
      h('h2', { class: 'text-xl font-extrabold mb-4 pr-10' }, '📋 How this test works'),
      h('ul', { class: 'space-y-4' },
        row('clock', `${cfg.durationMinutes}-minute countdown`, 'Keeps running even if you leave. At zero the test submits itself.'),
        row('zap', 'Stopwatch on every question', 'Your report shows where your time went.'),
        row('target', 'NEET marking', '+4 correct, −1 wrong, 0 skipped. Tap an option again to clear it.'),
        row('flag', 'Out-of-syllabus flag', 'If a question is outside your syllabus, flag it: it is removed from scoring (no +4/−1) and your mentor is told.'),
        row('alert', rules.strict ? `Max ${rules.maxExits} exits` : 'Exits are recorded', rules.strict ? `Switching apps, locking the phone or leaving full screen counts as an exit. Exit #${rules.maxExits} submits the test.` : 'Leaving the screen is noted in your report.'),
        rules.camera !== 'off' ? row('eye', rules.camera === 'required' ? 'Focus tracker required' : 'Focus tracker (optional)', 'The camera measures attention on your phone only. Nothing is recorded or uploaded.') : null),
      cfg.instructions ? h('p', { class: 'text-sm mt-4 p-3 rounded-2xl bg-white/5' }, cfg.instructions) : null),
  });
}

function render(view, cfg) {
  const rules = rulesFor(cfg.kind);
  const { questions } = cfg;
  const n = questions.length;
  const subjects = [...new Set(questions.map(q => q.subject))];
  const diff = { Easy: 0, Medium: 0, Hard: 0 };
  questions.forEach(q => diff[q.difficulty]++);
  const past = ['dpp', 'exam'].includes(cfg.kind) ? store.attemptsFor(cfg.dppId) : [];
  const mentorOut = questions.map(q => isPaperOos(q)); // marked out of syllabus by the mentor: shown, but not marked
  const outN = mentorOut.filter(Boolean).length;
  let starting = false, cameraOn = false;

  view.append(h('a', { href: cfg.back, class: 'inline-flex items-center gap-1 text-sm font-bold muted mb-3' }, icon('left', 'w-4 h-4'), 'Back'));

  const left = h('div', { class: 'lg:col-span-3 space-y-4' });
  const right = h('div', { class: 'lg:col-span-2 space-y-4' });
  view.append(h('div', { class: 'grid lg:grid-cols-5 gap-4 items-start' }, left, right));

  left.append(h('div', { class: 'hero p-5 lg:p-7 fade-up' },
    h('div', { class: 'flex flex-wrap gap-1.5 mb-3' },
      h('span', { class: 'chip bg-white/20 text-white' }, cfg.kind === 'exam' ? '🏆 Exam' : cfg.kind === 'dpp' ? '📝 DPP' : '🎯 Practice'),
      subjects.map(subjChip), cfg.date ? h('span', { class: 'chip bg-white/15 text-white' }, niceDate(cfg.date)) : null),
    h('h1', { class: 'text-2xl lg:text-3xl font-extrabold leading-tight' }, cfg.title),
    cfg.topic ? h('p', { class: 'text-white/80 text-sm mt-1.5' }, cfg.topic) : null,
    h('div', { class: 'grid grid-cols-4 gap-2 mt-5' },
      [['Questions', n], ['Minutes', cfg.durationMinutes], ['Correct', '+4'], ['Wrong', '−1']].map(([k, v], i) =>
        h('div', { class: 'hero-stat pop-in', style: { '--i': i } }, h('div', { class: 'text-lg font-extrabold leading-tight' }, String(v)), h('div', { class: 'text-[0.66rem] text-white/80 font-semibold leading-tight truncate' }, k)))),
    h('div', { class: 'flex gap-3 mt-4 text-xs font-bold text-white/90 flex-wrap' },
      h('span', null, `🟢 Easy ${diff.Easy}`), h('span', null, `🟡 Medium ${diff.Medium}`), h('span', null, `🔴 Hard ${diff.Hard}`), h('span', { class: 'ml-auto' }, `Max ${(n - outN) * 4}`))));
  if (outN) left.append(h('div', { class: 'card px-4 py-3 text-sm flex gap-2.5 items-start fade-up', style: { borderColor: 'rgb(245 158 11 / .45)' } },
    h('span', { class: 'text-lg leading-none' }, '🚩'),
    h('div', null, h('b', null, `${outN} of ${n} question${outN > 1 ? 's are' : ' is'} out of syllabus`), h('span', { class: 'muted' }, ` (marked by your mentor). You'll still see ${outN > 1 ? 'them' : 'it'}, but ${outN > 1 ? 'they' : 'it'} won't count. Your marks are out of ${(n - outN) * 4}.`))));

  // compact rule chips + "how it works" popup
  left.append(h('div', { class: 'grid grid-cols-3 gap-2' },
    [['clock', 'Timer runs', `${cfg.durationMinutes} min`], ['shield', rules.strict ? `${rules.maxExits} exits max` : 'Exits logged', rules.fullscreen ? 'Full screen' : 'Normal'], ['flag', 'OOS flag', 'excluded']].map(([ic, a, b], i) =>
      h('div', { class: 'card px-3 py-3 text-center pop-in', style: { '--i': i } }, h('div', { class: 'mx-auto w-9 h-9 rounded-xl grid place-items-center bg-white/5 text-brand-300 mb-1.5' }, icon(ic, 'w-4 h-4')), h('div', { class: 'text-xs font-extrabold' }, a), h('div', { class: 'text-[0.68rem] muted' }, b)))));
  left.append(h('div', { class: 'flex gap-2' },
    h('button', { class: 'btn btn-ghost flex-1 text-sm', onclick: () => rulesSheet(cfg, rules) }, icon('list', 'w-4 h-4'), 'How it works'),
    cfg.syllabus ? h('button', { class: 'btn btn-ghost flex-1 text-sm', onclick: () => showExamSyllabus({ ...cfg, id: cfg.dppId, questionCount: n, syllabus: cfg.syllabus }) }, icon('book', 'w-4 h-4'), 'Syllabus') : null));

  // focus tracker
  const startBtn = h('button', { class: 'btn btn-primary w-full text-lg py-4' }, icon('play', 'w-5 h-5'), past.length ? 'Re-attempt' : cfg.kind === 'exam' ? 'Start exam' : 'Start');
  const status = h('div', { class: 'text-xs muted mt-2' }, rules.camera === 'required' ? 'Required for this test. Turn it on to start.' : 'Optional. Measures your attention span on this phone only.');
  const previewBox = h('div', { class: 'hidden mt-3 flex items-center gap-3' });
  const setStatus = (text, cls = 'muted') => { status.className = `text-xs mt-2 ${cls}`; status.textContent = text; };
  const gate = () => { if (rules.camera === 'required') startBtn.disabled = !cameraOn; };
  let sw;
  async function enableCamera() {
    setStatus('Starting camera…');
    try {
      await Promise.all([attention.startCamera(), attention.loadModel(t => setStatus(t))]);
      cameraOn = true; gate();
      previewBox.classList.remove('hidden');
      previewBox.replaceChildren(h('div', { class: 'cam-preview w-28 flex-none' }, attention.previewEl()), h('div', { class: 'text-xs muted leading-relaxed' }, 'Hold the phone as you normally read. Looking down at rough work is fine.'));
      attention.recalibrate();
      attention.track(({ state, calibrated }) => {
        if (state === 'absent') setStatus('Face not visible: adjust the phone.', 'text-rose-300');
        else if (!calibrated) setStatus('Calibrating… look at the screen.', 'text-amber-300');
        else setStatus(state === 'focused' ? '✓ Ready! You look focused.' : 'Look at the screen.', state === 'focused' ? 'text-emerald-300' : 'text-amber-300');
      });
      localStorage.setItem(CAM_PREF, '1');
    } catch (e) {
      cameraOn = false; gate();
      attention.stopCamera();
      sw.setAttribute('aria-checked', 'false');
      setStatus(e?.name === 'NotAllowedError' ? 'Camera permission denied. Allow it in browser settings.' : `Focus tracker unavailable: ${e.message || e}`, 'text-rose-300');
    }
  }
  function disableCamera() { cameraOn = false; gate(); attention.stopCamera(); previewBox.classList.add('hidden'); setStatus('Focus tracker is off.'); localStorage.removeItem(CAM_PREF); }
  if (rules.camera !== 'off') {
    sw = toggle(false, v => (v ? enableCamera() : disableCamera()), 'Focus tracker');
    right.append(h('div', { class: 'card card-pad fade-up' },
      h('div', { class: 'flex items-center gap-3' },
        h('span', { class: 'w-10 h-10 rounded-2xl grid place-items-center bg-emerald-500/15 text-emerald-300' }, icon('eye', 'w-5 h-5')),
        h('div', { class: 'flex-1' }, h('div', { class: 'font-extrabold' }, 'Focus tracker'), h('div', { class: 'text-xs muted' }, 'Eye & face attention score')), sw),
      status, previewBox));
    if (localStorage.getItem(CAM_PREF) || rules.camera === 'required') { sw.setAttribute('aria-checked', 'true'); enableCamera(); }
  }
  gate();

  if (past.length) {
    right.append(h('div', { class: 'card card-pad fade-up' }, h('h3', { class: 'font-extrabold text-sm mb-2' }, 'Previous attempts'),
      h('div', { class: 'space-y-1.5' }, past.slice().reverse().slice(0, 3).map(a => h('a', { href: `#/result/${a.id}`, class: 'flex justify-between text-sm p-2 rounded-xl bg-white/5' },
        h('span', { class: 'muted' }, new Date(a.submittedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })), h('b', null, `${a.result.score}/${a.result.max} · ${a.result.accuracy}%`))))));
  }

  const pdfBtn = h('button', { class: 'btn btn-ghost w-full text-sm' }, icon('download', 'w-4 h-4'), 'PDF worksheet + answer key');
  right.append(h('div', { class: 'sticky bottom-[4.75rem] lg:static z-10 p-2 -mx-2 lg:m-0 lg:p-0 space-y-2 rounded-3xl glass-bar lg:bg-transparent fade-up' }, startBtn, pdfBtn));

  pdfBtn.addEventListener('click', async () => {
    pdfBtn.disabled = true;
    try {
      await downloadPdf(buildWorksheet({ title: cfg.title, date: cfg.date, subject: subjects.join(', '), topic: cfg.topic, questions, durationMinutes: cfg.durationMinutes }), `${(cfg.dppId || 'practice').replace(/[^a-z0-9-]/gi, '')}-worksheet.pdf`);
      toast('PDF downloaded', 'ok');
    } catch (e) { toast(e.message || 'PDF failed', 'bad', 4000); }
    finally { pdfBtn.disabled = false; }
  });

  startBtn.addEventListener('click', () => {
    if (rules.fullscreen && fullscreenSupported()) enterFullscreen(); // must happen inside the tap
    const withCam = cameraOn && attention.isRunning();
    let count = 3;
    const num = h('div', { class: 'text-8xl font-extrabold tabular text-brand-300 pop-in' }, '3');
    const ov = openOverlay({ dismissible: false, content: h('div', { class: 'text-center py-4' },
      h('p', { class: 'muted font-bold text-sm uppercase tracking-widest mb-2' }, 'Get ready'), num,
      h('p', { class: 'muted text-sm mt-3' }, withCam ? 'Look at the screen: calibrating…' : 'All the best! Read every option carefully. 💜')) });
    const iv = setInterval(() => {
      count--;
      if (count > 0) { num.textContent = String(count); num.classList.remove('pop-in'); void num.offsetWidth; num.classList.add('pop-in'); return; }
      clearInterval(iv);
      ov.close();
      const session = createSession({
        dppId: cfg.dppId, kind: cfg.kind, title: cfg.title, questions,
        durationSec: Math.round(cfg.durationMinutes * 60), settings: rules, attention: withCam, paperOos: mentorOut,
      });
      store.setActive(session);
      store.logActivity('start', { title: cfg.title, testKind: cfg.kind, n: questions.length, minutes: cfg.durationMinutes });
      starting = true;
      location.hash = '#/test';
    }, 1000);
  });

  return () => { if (!starting) attention.stopCamera(); else attention.untrack(); };
}

export const fmtPractice = n => `${n} questions · ${fmtDur(practiceDuration(n) * 60)}`;
