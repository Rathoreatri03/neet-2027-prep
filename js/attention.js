// On-device focus tracker using MediaPipe Face Landmarker.
// Video is processed locally in the browser; nothing is uploaded or recorded.
// Only a per-sample state is produced: focused | away | absent | eyes-closed.
//
// Looking DOWN (rough work on paper) is allowed. Turning the head sideways,
// looking far off-screen, leaving the frame, or long eye closure counts as distraction.

const VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const SAMPLE_MS = 300;
const CALIBRATION_SAMPLES = 8;
const YAW_LIMIT = 0.25;       // head turned ~25° left/right from her normal posture
const PITCH_UP_RATIO = 0.6;   // looking clearly up/away above the screen (looking down is allowed)
const GAZE_X_LIMIT = 0.5;    // eyes far to the side
const CLOSED_MS = 2000;

let landmarker = null;
let loading = null;
let stream = null;
let video = null;
let timer = null;
let listener = null;
let baseline = null;
let calib = [];
let closedSince = null;
let lastState = 'absent';
const previews = new Set();      // <video> previews showing the stream (re-attached after a camera restart)
let failCount = 0, lastFrameT = -1, sameFrames = 0, reviving = null;

export const isRunning = () => !!stream;
export const getStream = () => stream;

// ---------- strict focus rules, set per paper by the mentor: config.papers[id].strict ----------
export const SPEEDS = [1, 1.5, 2, 3];          // 1 = no speed-up
export const PENALTIES = [0, 0.5, 1, 2];
export const GRACES = [0, 1, 2, 3, 4, 5];
export const LOOK_AWAY_MS = 3000;            // a glance shorter than this never counts
export const STRICT_DEFAULT = { camera: true, speed: 2, penalty: 1, grace: 2 };

/** Normalised strict rule for a paper ({ camera, speed, penalty, grace }), or null when the paper is not strict. */
export function strictRule(raw) {
  if (!raw || typeof raw !== 'object' || raw.camera === false) return null;
  const pick = (v, list, d) => (list.includes(Number(v)) ? Number(v) : d);
  return { camera: true, speed: pick(raw.speed, SPEEDS, 2), penalty: pick(raw.penalty, PENALTIES, 1), grace: pick(raw.grace, GRACES, 2) };
}
export const strictOf = (id, cfg) => strictRule(cfg?.papers?.[id]?.strict);
export const fmtMarks = m => `${m} mark${m === 1 ? '' : 's'}`;

/** One plain sentence for a strict rule. who: 'you' (her) or 'she' (the mentor's preview). */
export function describeStrict(r, who = 'you') {
  if (!r) return who === 'she' ? 'Off. The normal test rules apply.' : '';
  const S = who === 'she';
  const [Sub, sub, pos] = S ? ['She', 'she', 'her'] : ['You', 'you', 'your'];
  const parts = [`${Sub} must keep the focus tracker on to start.`];
  parts.push(`Looking away for more than ${LOOK_AWAY_MS / 1000} seconds counts as a look-away.`);
  if (r.speed > 1) parts.push(`While ${sub} ${S ? 'is' : 'are'} looking away, the clock runs ${r.speed}× faster.`);
  if (r.penalty > 0) {
    parts.push(r.grace
      ? `${S ? 'Her' : 'Your'} first ${r.grace} look-away${r.grace > 1 ? 's are' : ' is'} free; after that each one cuts ${fmtMarks(r.penalty)} from ${pos} score.`
      : `Every look-away cuts ${fmtMarks(r.penalty)} from ${pos} score.`);
  } else parts.push(`Look-aways are noted but cost no marks.`);
  if (r.speed <= 1 && r.penalty <= 0) parts.push('(The tracker only records focus.)');
  return parts.join(' ');
}

// ---------- test hook (local e2e only): simulate the tracker without a real face ----------
// Active only on localhost/127.0.0.1 AND with localStorage 'neet27:focusSim' = '1'. Never on the live site.
const SIM = (() => {
  try { return ['127.0.0.1', 'localhost'].includes(location.hostname) && localStorage.getItem('neet27:focusSim') === '1'; } catch { return false; }
})();
let simState = 'focused';
if (SIM) window.__neetAttentionTest = { set: st => { simState = st; }, get: () => simState };

let delegateUsed = 'GPU';
export async function loadModel(onProgress = () => {}) {
  if (SIM) { landmarker ||= { sim: true }; return landmarker; }
  if (landmarker) return landmarker;
  if (loading) return loading;
  loading = (async () => {
    onProgress('Loading focus tracker (one-time ~12 MB)…');
    const vision = await import(VISION_URL);
    const files = await vision.FilesetResolver.forVisionTasks(WASM_URL);
    const opts = delegate => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO', numFaces: 1,
      outputFaceBlendshapes: true,
    });
    if (delegateUsed === 'GPU') {
      try { landmarker = await vision.FaceLandmarker.createFromOptions(files, opts('GPU')); }
      catch { delegateUsed = 'CPU'; landmarker = await vision.FaceLandmarker.createFromOptions(files, opts('CPU')); }
    } else landmarker = await vision.FaceLandmarker.createFromOptions(files, opts('CPU'));
    return landmarker;
  })();
  try { return await loading; } finally { loading = null; }
}

export async function startCamera() {
  if (stream && streamOk()) return stream;
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera is not available in this browser.');
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 24 } },
    audio: false,
  });
  video ||= document.createElement('video');
  video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
  video.srcObject = stream;
  await video.play().catch(() => {});
  for (const v of previews) { if (!v.isConnected) { previews.delete(v); continue; } v.srcObject = stream; v.play().catch(() => {}); }
  lastFrameT = -1; sameFrames = 0;
  return stream;
}
const streamOk = () => !!stream && stream.active && stream.getVideoTracks().some(t => t.readyState === 'live' && !t.muted);

/**
 * After she switches app / locks the phone the browser may pause the video, mute or end the camera,
 * or lose the tracker's GPU context. Bring everything back (called on return and whenever frames stop).
 */
export function revive(force = false) {
  if (!stream || reviving || SIM) return reviving;
  reviving = (async () => {
    try {
      if (force && stream) { stream.getTracks().forEach(t => t.stop()); }
      if (force || !streamOk()) await startCamera();
      else {
        if (video?.paused) await video.play().catch(() => {});
        for (const v of previews) if (v.isConnected && v.paused) v.play().catch(() => {});
      }
      if (failCount >= 3 && landmarker && !landmarker.sim) { // tracker broken (GPU context lost): rebuild it on the CPU
        try { landmarker.close?.(); } catch { /* already gone */ }
        landmarker = null; delegateUsed = 'CPU'; failCount = 0;
        await loadModel();
      }
    } catch { /* camera refused right now: try again on the next sample */ }
  })().finally(() => { reviving = null; });
  return reviving;
}
for (const ev of ['visibilitychange', 'pageshow', 'focus']) {
  (ev === 'visibilitychange' ? document : window).addEventListener(ev, () => { if (document.visibilityState === 'visible' && stream) setTimeout(revive, 250); });
}

/** A <video> element showing the same stream (for previews). */
export function previewEl() {
  const v = document.createElement('video');
  v.muted = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', '');
  if (stream) { v.srcObject = stream; v.play().catch(() => {}); }
  previews.add(v);
  return v;
}

export function recalibrate() { baseline = null; calib = []; }

/** Start sampling; cb({state, calibrated}) is called every ~300 ms. */
export function track(cb) {
  listener = cb;
  if (timer) return;
  timer = setInterval(sample, SAMPLE_MS);
}
export function untrack() { listener = null; clearInterval(timer); timer = null; }

export function stopCamera() {
  untrack();
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  if (video) { video.srcObject = null; video = null; }
  previews.clear(); failCount = 0;
  recalibrate();
}

function blend(shapes) {
  const g = {};
  for (const c of shapes?.categories || []) g[c.categoryName] = c.score;
  const gazeX = ((g.eyeLookOutLeft || 0) + (g.eyeLookInRight || 0) - (g.eyeLookInLeft || 0) - (g.eyeLookOutRight || 0)) / 2;
  const blink = ((g.eyeBlinkLeft || 0) + (g.eyeBlinkRight || 0)) / 2;
  return { gazeX, blink };
}

// Head pose from 2D landmarks (sign-safe on every device):
//  yaw   → nose offset from the eye midpoint, in eye-widths (≈0.25 ≈ 25° turn)
//  pitch → (eye→nose) / (nose→chin) vertical ratio: drops when looking UP, rises when looking DOWN
function pose(lm) {
  const L = lm[33], R = lm[263], N = lm[1], Ch = lm[152];
  const midX = (L.x + R.x) / 2, eyeY = (L.y + R.y) / 2;
  const eyeDist = Math.hypot(R.x - L.x, R.y - L.y) || 1e-6;
  return { yaw: (N.x - midX) / eyeDist, pitch: (N.y - eyeY) / Math.max(1e-6, Ch.y - N.y) };
}

const median = arr => { const a = [...arr].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };

function sample() {
  if (SIM && landmarker?.sim && video) {
    baseline ||= { yaw: 0, pitch: 1, gazeX: 0 };
    lastState = simState;
    listener?.({ state: simState, calibrated: true });
    return;
  }
  if (document.visibilityState !== 'visible' || !video) return;
  // camera frozen (paused, muted, ended) or tracker failing → revive instead of sitting stuck
  if (video.currentTime === lastFrameT) sameFrames++; else { sameFrames = 0; lastFrameT = video.currentTime; }
  if (sameFrames > 16) { sameFrames = 0; revive(true); return; } // frozen ~5 s even while 'playing': restart the camera
  if (!streamOk() || video.paused || video.readyState < 2 || sameFrames > 6 || failCount >= 3) { revive(); if (!landmarker || video.readyState < 2) return; }
  if (!landmarker || landmarker.sim) return;
  let res;
  try { res = landmarker.detectForVideo(video, performance.now()); failCount = 0; } catch { failCount++; return; }
  let state;
  if (!res.faceLandmarks?.length) {
    state = 'absent';
    closedSince = null;
  } else {
    const p = pose(res.faceLandmarks[0]);
    const { gazeX, blink } = blend(res.faceBlendshapes?.[0]);
    if (!baseline) {
      calib.push({ ...p, gazeX });
      if (calib.length >= CALIBRATION_SAMPLES) {
        baseline = { yaw: median(calib.map(c => c.yaw)), pitch: median(calib.map(c => c.pitch)), gazeX: median(calib.map(c => c.gazeX)) };
      }
      listener?.({ state: 'focused', calibrated: false });
      return;
    }
    const ratio = p.pitch / (baseline.pitch || 1e-6);
    const turned = Math.abs(p.yaw - baseline.yaw) > YAW_LIMIT;
    const eyesSide = Math.abs(gazeX - baseline.gazeX) > GAZE_X_LIMIT;
    const lookingUp = ratio < PITCH_UP_RATIO;
    if (blink > 0.6) { closedSince ??= Date.now(); } else closedSince = null;
    if (closedSince && Date.now() - closedSince > CLOSED_MS) state = 'eyes-closed';
    else if (turned || eyesSide || lookingUp) state = 'away';
    else state = 'focused';
  }
  lastState = state;
  listener?.({ state, calibrated: !!baseline });
}

export const currentState = () => lastState;
