import { h, icon, subjChip, toggle, toast, niceDate, pct, emptyState, openOverlay, fmtDur, fill } from '../ui.js';
import * as store from '../store.js';
import { getDpp } from '../api.js';
import { createSession } from '../engine.js';
import { enterFullscreen, fullscreenSupported } from '../proctor.js';
import * as attention from '../attention.js';
import { buildWorksheet, downloadPdf } from '../pdf.js';

export async function prestartDpp(view, id) {
  const dpp = await getDpp(id);
  return render(view, {
    dppId: dpp.id, kind: 'dpp', title: dpp.title, date: dpp.date, topic: dpp.topic,
    subjectLabel: dpp.subject, questions: dpp.questions,
    durationMinutes: dpp.durationMinutes || Math.ceil(dpp.questions.length * 1.5),
    back: '#/today',
  });
}

export async function prestartCustom(view) {
  const p = store.getPending();
  if (!p?.questions?.length) {
    view.append(emptyState('list', 'Nothing to practise', 'Build a practice set from the Chapter Vault or the Mistake Bank.', h('a', { href: '#/vault', class: 'btn btn-ghost' }, 'Open the vault')));
    return;
  }
  return render(view, { ...p, back: p.kind === 'mistakes' ? '#/mistakes' : '#/vault' });
}

function rule(ic, title, text) {
  return h('li', { class: 'flex gap-3' },
    h('span', { class: 'w-8 h-8 flex-none rounded-xl grid place-items-center bg-white/5 text-brand-300' }, icon(ic, 'w-4 h-4')),
    h('div', null, h('div', { class: 'font-bold text-sm' }, title), h('div', { class: 'text-xs muted leading-relaxed' }, text)));
}

function render(view, cfg) {
  const st = store.get();
  const { questions } = cfg;
  const n = questions.length;
  const subjects = [...new Set(questions.map(q => q.subject))];
  const diff = { Easy: 0, Medium: 0, Hard: 0 };
  questions.forEach(q => diff[q.difficulty]++);
  const past = cfg.kind === 'dpp' ? store.attemptsFor(cfg.dppId) : [];
  let starting = false;
  let cameraOn = false;

  view.append(h('a', { href: cfg.back, class: 'inline-flex items-center gap-1 text-sm font-bold muted mb-3' }, icon('left', 'w-4 h-4'), 'Back'));

  view.append(h('div', { class: 'hero p-5 mb-4 fade-up' },
    h('div', { class: 'flex flex-wrap gap-1.5 mb-3' }, subjects.map(subjChip), cfg.date ? h('span', { class: 'chip bg-white/15 text-white' }, niceDate(cfg.date)) : null),
    h('h1', { class: 'text-2xl font-extrabold leading-tight' }, cfg.title),
    cfg.topic ? h('p', { class: 'text-white/80 text-sm mt-1.5' }, cfg.topic) : null,
    h('div', { class: 'grid grid-cols-4 gap-2 mt-5 text-center' },
      [['Qs', n], ['Min', cfg.durationMinutes], ['Correct', '+4'], ['Wrong', '−1']].map(([k, v]) =>
        h('div', { class: 'rounded-2xl bg-black/25 py-2.5' }, h('div', { class: 'text-lg font-extrabold' }, String(v)), h('div', { class: 'text-[0.62rem] uppercase tracking-wider text-white/70 font-bold' }, k)))),
    h('div', { class: 'flex gap-3 mt-4 text-xs font-bold text-white/85' },
      h('span', null, `🟢 Easy ${diff.Easy}`), h('span', null, `🟡 Medium ${diff.Medium}`), h('span', null, `🔴 Hard ${diff.Hard}`),
      h('span', { class: 'ml-auto' }, `Max ${n * 4}`))));

  // ----- rules
  const maxS = st.settings.maxStrikes;
  view.append(h('div', { class: 'card card-pad mb-4 fade-up' },
    h('h3', { class: 'font-extrabold mb-3 flex items-center gap-2' }, icon('shield', 'w-5 h-5 text-brand-300'), 'Exam rules'),
    h('ul', { class: 'space-y-3' },
      rule('clock', `${cfg.durationMinutes}-minute countdown`, 'The timer keeps running even if you leave the app. When it hits zero the test is submitted automatically.'),
      rule('zap', 'Per-question stopwatch', 'Every second you spend on each question is recorded, so you can see where your time goes.'),
      rule('alert', st.settings.strict ? `Maximum ${maxS} exits` : 'Exits are recorded',
        st.settings.strict
          ? `Switching apps/tabs, locking the phone or leaving full screen counts as an exit. You'll be warned each time; exit #${maxS} auto-submits the test.`
          : 'Switching apps/tabs or leaving full screen is recorded in your report (strict mode is off in Settings).'),
      rule('target', 'NEET marking', '+4 for correct, −1 for wrong, 0 for unattempted. Tap a selected option again to clear it.'))));

  // ----- focus tracker
  const status = h('div', { class: 'text-xs muted mt-2' }, 'Optional. Uses the front camera to measure your attention span. Video is processed on this phone only; nothing is recorded or uploaded.');
  const previewBox = h('div', { class: 'hidden mt-3 flex items-center gap-3' });
  let sw;
  const setStatus = (text, cls = 'muted') => { status.className = `text-xs mt-2 ${cls}`; status.textContent = text; };
  async function enableCamera() {
    setStatus('Starting camera…');
    try {
      await Promise.all([attention.startCamera(), attention.loadModel(t => setStatus(t))]);
      cameraOn = true;
      previewBox.classList.remove('hidden');
      fill(previewBox, h('div', { class: 'cam-preview w-32 flex-none' }, attention.previewEl()), h('div', { class: 'text-xs muted leading-relaxed' },
        'Hold the phone as you normally read. Looking down at your rough sheet is fine. Turning away, leaving the frame or closing your eyes for long lowers the focus score.'));
      attention.recalibrate();
      attention.track(({ state, calibrated }) => {
        if (state === 'absent') setStatus('Face not visible: adjust the phone so your face is in the frame.', 'text-rose-300');
        else if (!calibrated) setStatus('Calibrating… look at the screen normally.', 'text-amber-300');
        else setStatus(state === 'focused' ? '✓ Face detected and you look focused. Ready!' : 'Detected. Look at the screen to start.', state === 'focused' ? 'text-emerald-300' : 'text-amber-300');
      });
      store.update(s => { s.settings.camera = true; });
    } catch (e) {
      cameraOn = false;
      attention.stopCamera();
      sw.setAttribute('aria-checked', 'false');
      setStatus(e?.name === 'NotAllowedError' ? 'Camera permission denied. Allow it in your browser settings to use focus tracking.' : `Focus tracker unavailable: ${e.message || e}`, 'text-rose-300');
    }
  }
  function disableCamera() {
    cameraOn = false;
    attention.stopCamera();
    previewBox.classList.add('hidden');
    setStatus('Focus tracking is off.');
    store.update(s => { s.settings.camera = false; });
  }
  sw = toggle(false, v => (v ? enableCamera() : disableCamera()), 'Focus tracking');
  view.append(h('div', { class: 'card card-pad mb-4 fade-up' },
    h('div', { class: 'flex items-center gap-3' },
      h('span', { class: 'w-10 h-10 rounded-2xl grid place-items-center bg-emerald-500/15 text-emerald-300' }, icon('eye', 'w-5 h-5')),
      h('div', { class: 'flex-1' }, h('div', { class: 'font-extrabold' }, 'Focus tracker'), h('div', { class: 'text-xs muted' }, 'Eye and face attention score')),
      sw),
    status, previewBox));
  if (st.settings.camera) { sw.setAttribute('aria-checked', 'true'); enableCamera(); }

  // ----- past attempts
  if (past.length) {
    view.append(h('div', { class: 'section-title' }, 'Your previous attempts'));
    view.append(h('div', { class: 'space-y-2 mb-2' }, past.slice().reverse().slice(0, 3).map(a => h('a', { href: `#/result/${a.id}`, class: 'card px-4 py-3 flex items-center justify-between' },
      h('span', { class: 'text-sm font-semibold' }, new Date(a.submittedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })),
      h('span', { class: 'text-sm font-extrabold' }, `${a.result.score}/${a.result.max} · ${a.result.accuracy}%`)))));
  }

  // ----- actions
  const startBtn = h('button', { class: 'btn btn-primary w-full text-lg py-4' }, icon('play', 'w-5 h-5'), past.length ? 'Re-attempt DPP' : 'Start DPP');
  const pdfBtn = h('button', { class: 'btn btn-ghost w-full' }, icon('download', 'w-4 h-4'), 'PDF worksheet + answer key');
  view.append(h('div', { class: 'sticky bottom-[4.75rem] z-10 mt-4 p-2 -mx-2 space-y-2 rounded-3xl glass-bar border border-white/5 fade-up' }, startBtn, pdfBtn));

  pdfBtn.addEventListener('click', async () => {
    pdfBtn.disabled = true; const label = pdfBtn.lastChild.textContent; pdfBtn.lastChild.textContent = 'Preparing PDF…';
    try {
      await downloadPdf(buildWorksheet({ title: cfg.title, date: cfg.date, subject: subjects.join(', '), topic: cfg.topic, questions, durationMinutes: cfg.durationMinutes }),
        `${(cfg.dppId || 'practice').replace(/[^a-z0-9-]/gi, '')}-worksheet.pdf`);
      toast('PDF downloaded', 'ok');
    } catch (e) { toast(e.message || 'PDF failed', 'bad', 4000); }
    finally { pdfBtn.disabled = false; pdfBtn.lastChild.textContent = label; }
  });

  startBtn.addEventListener('click', () => {
    const settings = store.get().settings;
    // Must be requested inside the tap handler.
    if (settings.fullscreen && fullscreenSupported()) enterFullscreen();
    const withCam = cameraOn && attention.isRunning();
    let count = 3;
    const num = h('div', { class: 'text-7xl font-extrabold tabular bg-gradient-to-br from-brand-300 to-phy-300 bg-clip-text text-transparent' }, '3');
    const ov = openOverlay({ dismissible: false, content: h('div', { class: 'text-center py-4' },
      h('p', { class: 'muted font-bold text-sm uppercase tracking-widest mb-2' }, 'Get ready'), num,
      h('p', { class: 'muted text-sm mt-3' }, withCam ? 'Look at the screen. Calibrating focus tracker…' : 'All the best! Read every option carefully.')) });
    const iv = setInterval(() => {
      count--;
      if (count > 0) { num.textContent = String(count); return; }
      clearInterval(iv);
      ov.close();
      const session = createSession({
        dppId: cfg.dppId, kind: cfg.kind, title: cfg.title, questions,
        durationSec: Math.round(cfg.durationMinutes * 60), settings, attention: withCam,
      });
      store.setActive(session);
      starting = true;
      location.hash = '#/test';
    }, 1000);
  });

  return () => { if (!starting) attention.stopCamera(); else attention.untrack(); };
}

export function practiceDuration(n) { return Math.max(2, Math.ceil(n * 1.2)); }
export const fmtPractice = n => `${n} questions · ${fmtDur(practiceDuration(n) * 60)}`;
