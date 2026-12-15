// All persistence lives in localStorage (this device only).
import { localDate, toast } from './ui.js';

const KEY = 'neet27:data:v1';
const ACTIVE = 'neet27:active:v1';
const PENDING = 'neet27:pending:v1';

export const DEFAULT_EXAM_DATE = '2027-05-02'; // NEET is usually held on the first Sunday of May. Change it in Settings once NTA announces the date.

const defaults = () => ({
  version: 1,
  profile: { name: '', examDate: DEFAULT_EXAM_DATE },
  settings: { strict: true, maxStrikes: 3, fullscreen: true, camera: false },
  attempts: [],
  mistakes: {},
});

let state = load();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return defaults();
    const d = defaults();
    return {
      ...d, ...raw,
      profile: { ...d.profile, ...(raw.profile || {}) },
      settings: { ...d.settings, ...(raw.settings || {}) },
      attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
      mistakes: raw.mistakes && typeof raw.mistakes === 'object' ? raw.mistakes : {},
    };
  } catch { return defaults(); }
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch (e) { toast('Storage is full. Export a backup from Settings, then clear old data.', 'bad', 5000); return false; }
}

export const get = () => state;
export function update(fn) { fn(state); persist(); return state; }

// ---------- active test session ----------
export function getActive() {
  try { return JSON.parse(localStorage.getItem(ACTIVE) || 'null'); } catch { return null; }
}
export function setActive(s) { try { localStorage.setItem(ACTIVE, JSON.stringify(s)); } catch {} }
export function clearActive() { localStorage.removeItem(ACTIVE); }

// ---------- a custom practice set waiting on the pre-start screen ----------
export function setPending(p) { sessionStorage.setItem(PENDING, JSON.stringify(p)); }
export function getPending() { try { return JSON.parse(sessionStorage.getItem(PENDING) || 'null'); } catch { return null; } }

// ---------- attempts & mistake bank ----------
export function addAttempt(attempt) {
  update(s => {
    s.attempts.push(attempt);
    attempt.questions.forEach((q, i) => {
      const key = q.uid;
      const ans = attempt.answers[i];
      const correct = ans === q.correctIndex;
      const skipped = ans == null;
      const bookmarked = !!attempt.bookmarks[i];
      let m = s.mistakes[key];
      if (!correct || bookmarked) {
        if (!m) m = s.mistakes[key] = { key, q, wrong: 0, skipped: 0, bookmarked: false, mastered: false, firstSeen: attempt.submittedAt };
        m.q = q; // keep the freshest copy
        if (!correct) { skipped ? m.skipped++ : m.wrong++; m.mastered = false; m.lastPick = ans; }
        if (bookmarked) m.bookmarked = true;
        m.lastSeen = attempt.submittedAt;
      } else if (m) {
        m.mastered = true; // answered right later → moves to "Mastered"
        m.lastSeen = attempt.submittedAt;
      }
    });
  });
}

export function attemptsFor(dppId) { return state.attempts.filter(a => a.dppId === dppId); }
export function attemptById(id) { return state.attempts.find(a => a.id === id); }

export function activeMistakeCount() {
  return Object.values(state.mistakes).filter(m => !m.mastered && (m.wrong || m.skipped)).length;
}

// ---------- streak ----------
export function streak() {
  const days = new Set(state.attempts.map(a => localDate(new Date(a.submittedAt))));
  const today = localDate();
  const doneToday = days.has(today);
  const d = new Date();
  if (!doneToday) d.setDate(d.getDate() - 1);
  let current = 0;
  while (days.has(localDate(d))) { current++; d.setDate(d.getDate() - 1); }
  // best streak
  const sorted = [...days].sort();
  let best = 0, run = 0, prev = null;
  for (const day of sorted) {
    const t = new Date(day + 'T00:00:00');
    run = prev && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
    best = Math.max(best, run); prev = t;
  }
  return { current, best: Math.max(best, current), doneToday, days };
}

export function daysToExam() {
  const t = new Date((state.profile.examDate || DEFAULT_EXAM_DATE) + 'T09:00:00');
  return Math.max(0, Math.ceil((t - new Date()) / 86400000));
}

// ---------- backup ----------
export function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: 'neet27-dpp', exportedAt: new Date().toISOString(), data: state }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `neet27-backup-${localDate()}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const isStr = v => typeof v === 'string';
function validQuestion(q) {
  return q && isStr(q.uid) && isStr(q.question) && Array.isArray(q.options) && q.options.length === 4 && q.options.every(isStr)
    && Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4 && isStr(q.subject);
}

/** Validates a backup file strictly before replacing local data. Throws on bad input. */
export function importBackup(text) {
  if (text.length > 4_500_000) throw new Error('File is too large.');
  const parsed = JSON.parse(text);
  const data = parsed?.app === 'neet27-dpp' ? parsed.data : null;
  if (!data || !Array.isArray(data.attempts) || typeof data.mistakes !== 'object') throw new Error('This is not a NEET DPP backup file.');
  for (const a of data.attempts) {
    if (!isStr(a.id) || !Array.isArray(a.questions) || !a.questions.every(validQuestion) || !Array.isArray(a.answers) || !Number.isFinite(a.submittedAt)) {
      throw new Error('Backup contains a damaged attempt.');
    }
  }
  for (const m of Object.values(data.mistakes)) if (!validQuestion(m?.q)) throw new Error('Backup contains a damaged mistake entry.');
  const d = defaults();
  state = {
    ...d,
    profile: { ...d.profile, name: isStr(data.profile?.name) ? data.profile.name.slice(0, 40) : '', examDate: /^\d{4}-\d{2}-\d{2}$/.test(data.profile?.examDate) ? data.profile.examDate : d.profile.examDate },
    settings: {
      strict: data.settings?.strict !== false,
      maxStrikes: [2, 3, 5].includes(data.settings?.maxStrikes) ? data.settings.maxStrikes : 3,
      fullscreen: data.settings?.fullscreen !== false,
      camera: !!data.settings?.camera,
    },
    attempts: data.attempts,
    mistakes: data.mistakes,
  };
  persist();
  return state;
}

export function resetAll() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(ACTIVE);
  sessionStorage.removeItem(PENDING);
  state = defaults();
}

export function storageKB() {
  return Math.round(((localStorage.getItem(KEY) || '').length + (localStorage.getItem(ACTIVE) || '').length) / 1024);
}
