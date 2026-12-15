// Exam-integrity guard for an active test.
// Counts a "strike" when she leaves the test: switches app/tab, the screen goes away,
// stays on another window, or exits fullscreen. Strict mode auto-submits at the limit.
// Also keeps the screen awake, blocks copy/right-click and warns before closing the tab.

const DEDUPE_MS = 2500;   // one "leaving" episode often fires several events
const BLUR_GRACE_MS = 3000;

export function startProctor({ onAway, onPause, onReturn, onFullscreenLost, isFullscreenWanted }) {
  let lastViolation = 0;
  let blurTimer = null;
  let wakeLock = null;
  let away = false;

  const violation = reason => {
    const now = Date.now();
    if (now - lastViolation < DEDUPE_MS) return;
    lastViolation = now;
    onAway(reason);
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      away = true;
      onPause(); // always stop the question stopwatch, even if this episode was already counted
      violation('Left the test screen (switched app/tab or locked phone)');
    } else if (away) {
      away = false;
      requestWakeLock();
      onReturn();
    }
  };

  const onBlur = () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (document.visibilityState === 'visible' && !document.hasFocus()) {
        away = true;
        violation('Switched to another window');
      }
    }, BLUR_GRACE_MS);
  };
  const onFocus = () => {
    clearTimeout(blurTimer);
    if (away && document.visibilityState === 'visible') { away = false; onReturn(); }
  };

  const onFsChange = () => {
    if (!document.fullscreenElement && isFullscreenWanted()) {
      violation('Exited full screen');
      if (document.visibilityState === 'visible') onFullscreenLost();
    }
  };

  const block = e => e.preventDefault();
  const onBeforeUnload = e => { e.preventDefault(); e.returnValue = ''; };

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch { /* not supported / denied: fine */ }
  }

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('copy', block);
  document.addEventListener('cut', block);
  document.addEventListener('contextmenu', block);
  window.addEventListener('beforeunload', onBeforeUnload);
  requestWakeLock();

  return function stop() {
    clearTimeout(blurTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('copy', block);
    document.removeEventListener('cut', block);
    document.removeEventListener('contextmenu', block);
    window.removeEventListener('beforeunload', onBeforeUnload);
    try { wakeLock?.release(); } catch {}
  };
}

export const fullscreenSupported = () => !!document.documentElement.requestFullscreen;

export function enterFullscreen() {
  try {
    if (fullscreenSupported() && !document.fullscreenElement) {
      return document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false);
    }
  } catch {}
  return Promise.resolve(!!document.fullscreenElement);
}

export function exitFullscreen() {
  try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
}
