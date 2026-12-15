// Test session: countdown, per-question stopwatch, answers, scoring.
// The countdown runs on wall-clock time (leaving the app does not pause it),
// while each question's stopwatch only counts while that question is on screen.

export const MARK_CORRECT = 4;
export const MARK_WRONG = -1;

const snapshot = q => ({
  uid: q.uid, id: q.id, dppId: q.dppId, subject: q.subject, chapter: q.chapter, topic: q.topic,
  difficulty: q.difficulty, question: q.question, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation,
  ...(q.type ? { type: q.type } : {}), ...(q.source ? { source: q.source } : {}), ...(q.year ? { year: q.year } : {}),
  ...(q.pyq ? { pyq: true } : {}), ...(q.sourceUrl ? { sourceUrl: q.sourceUrl } : {}),
});

export function createSession({ dppId, kind = 'dpp', title, questions, durationSec, settings, attention, paperOos = [], focusRule = null, practice = false, windowEndsAt = null }) {
  const n = questions.length;
  const now = Date.now();
  return {
    id: `a_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    dppId, kind, title,
    questions: questions.map(snapshot),
    durationSec,
    startedAt: now,
    endsAt: now + durationSec * 1000,
    current: 0,
    answers: Array(n).fill(null),
    times: Array(n).fill(0),
    visited: Array(n).fill(false).map((_, i) => i === 0),
    bookmarks: Array(n).fill(false),
    changes: Array(n).fill(0),
    oos: Array(n).fill(false), // she flagged it "out of syllabus" → excluded from marking
    oosPaper: questions.map((_, i) => !!paperOos[i]), // the mentor marked it out of syllabus for everyone
    qEnteredAt: now,
    lastTick: now,
    strict: !!settings.strict,
    fullscreen: settings.fullscreen !== false,
    maxStrikes: settings.maxExits || settings.maxStrikes || 3,
    strikes: 0,
    events: [],
    awayOpen: false,
    attention: attention
      ? { enabled: true, samples: 0, focused: 0, lookAways: 0, faceLost: 0, perQ: Array(n).fill(null).map(() => ({ s: 0, f: 0 })) }
      : { enabled: false },
    // strict focus rules (config.papers[id].strict): look-aways speed the clock and cut marks
    ...(focusRule ? { focusRule: { speed: focusRule.speed, penalty: focusRule.penalty, grace: focusRule.grace }, focusLog: [], penaltyMarks: 0, fastSec: 0 } : {}),
    // an exam taken after its window closed, or the window end that caps its clock
    ...(practice ? { practice: true } : {}),
    ...(windowEndsAt ? { windowEndsAt } : {}),
  };
}

/** Focus-penalty marks subtracted from a score: result.rawScore keeps the marks before the cut. */
export function withPenalty(result, penaltyMarks) {
  const p = Number(penaltyMarks) || 0;
  if (p <= 0) return result;
  return { ...result, rawScore: result.score, penalty: p, score: result.score - p };
}

/** Bank the time spent on the current question so far. */
export function commitTime(s, now = Date.now()) {
  if (s.qEnteredAt != null) {
    s.times[s.current] += Math.max(0, (now - s.qEnteredAt) / 1000);
    s.qEnteredAt = now;
  }
}
export function pauseClock(s, now = Date.now()) { commitTime(s, now); s.qEnteredAt = null; }
export function resumeClock(s, now = Date.now()) { if (s.qEnteredAt == null) s.qEnteredAt = now; }

/** After a reload we only trust time up to the last heartbeat. */
export function recoverClock(s) {
  if (s.qEnteredAt != null) {
    s.times[s.current] += Math.max(0, ((s.lastTick || s.qEnteredAt) - s.qEnteredAt) / 1000);
    s.qEnteredAt = null;
  }
}

export function goTo(s, i) {
  if (i < 0 || i >= s.questions.length || i === s.current) return false;
  const running = s.qEnteredAt != null;
  commitTime(s);
  s.current = i;
  s.visited[i] = true;
  s.qEnteredAt = running ? Date.now() : null;
  return true;
}

export function choose(s, opt) {
  const i = s.current;
  if (s.answers[i] === opt) s.answers[i] = null; // tap again to clear
  else { if (s.answers[i] != null) s.changes[i]++; s.answers[i] = opt; }
}

export const timeLeft = (s, now = Date.now()) => Math.max(0, (s.endsAt - now) / 1000);
export const liveTime = (s, i = s.current, now = Date.now()) => s.times[i] + (i === s.current && s.qEnteredAt != null ? (now - s.qEnteredAt) / 1000 : 0);

export function counts(s) {
  let answered = 0, notAnswered = 0, notVisited = 0, bookmarked = 0;
  s.answers.forEach((a, i) => {
    if (a != null) answered++; else if (s.visited[i]) notAnswered++; else notVisited++;
    if (s.bookmarks[i]) bookmarked++;
  });
  return { answered, notAnswered, notVisited, bookmarked };
}

export function scoreAttempt(questions, answers, times, oos = []) {
  const blank = () => ({ total: 0, correct: 0, wrong: 0, skipped: 0, time: 0 });
  const byDifficulty = { Easy: blank(), Medium: blank(), Hard: blank() };
  const bySubject = {};
  let correct = 0, wrong = 0, skipped = 0, excluded = 0, totalTime = 0;
  questions.forEach((q, i) => {
    const a = answers[i];
    const t = times[i] || 0;
    if (oos[i]) { excluded++; totalTime += t; return; }
    const kind = a == null ? 'skipped' : a === q.correctIndex ? 'correct' : 'wrong';
    if (kind === 'correct') correct++; else if (kind === 'wrong') wrong++; else skipped++;
    totalTime += t;
    for (const bucket of [byDifficulty[q.difficulty] ||= blank(), bySubject[q.subject] ||= blank()]) {
      bucket.total++; bucket[kind]++; bucket.time += t;
    }
  });
  const n = questions.length;
  const attempted = correct + wrong;
  return {
    n, correct, wrong, skipped, attempted, excluded,
    score: correct * MARK_CORRECT + wrong * MARK_WRONG,
    max: (n - excluded) * MARK_CORRECT,
    accuracy: attempted ? Math.round((correct / attempted) * 100) : 0,
    totalTime, avgTime: n ? totalTime / n : 0,
    byDifficulty, bySubject,
  };
}

/**
 * Out of syllabus → left out of the marks. The mentor's mark (oosPaper) counts at once; her own flag (oos) is only
 * a request for review and counts once the mentor accepts it (flagReview[i].d === 'ok', from config.flagReviews).
 */
export const isOut = (a, i) => !!(a.oosPaper?.[i] || (a.oos?.[i] && a.flagReview?.[i]?.d === 'ok'));
export const outFlags = a => a.questions.map((_, i) => isOut(a, i));
/** Her flag on question i: 'mentor' (marked by the mentor anyway) | 'ok' | 'no' | 'pending' | null (not flagged). */
export function flagState(a, i) {
  if (a.oosPaper?.[i]) return 'mentor';
  if (!a.oos?.[i]) return null;
  const d = a.flagReview?.[i]?.d;
  return d === 'ok' || d === 'no' ? d : 'pending';
}
export const flagIdxs = (a, state) => a.questions.map((_, i) => i).filter(i => flagState(a, i) === state);
/** Key of one flag in config.flagReviews[uid]. */
export const flagKey = (a, i) => `${a.id}:${i}`;
/**
 * Bring an attempt in line with the mentor's reviews of her flags (reviews = config.flagReviews[uid]).
 * Returns [{ i, d, was }] for the flags whose decision changed (empty: nothing to do).
 */
export function applyFlagReviews(a, reviews = {}) {
  const next = {};
  (a.oos || []).forEach((on, i) => { const r = on && reviews?.[flagKey(a, i)]; if (r && (r.d === 'ok' || r.d === 'no')) next[i] = { d: r.d, at: +r.at || 0 }; });
  const keys = new Set([...Object.keys(a.flagReview || {}), ...Object.keys(next)]);
  const changes = [...keys].filter(k => (a.flagReview?.[k]?.d || null) !== (next[k]?.d || null)).map(k => ({ i: +k, d: next[k]?.d || null, was: a.flagReview?.[k]?.d || null }));
  if (!changes.length) return changes;
  if (Object.keys(next).length) a.flagReview = next; else delete a.flagReview;
  if (changes.some(c => c.d === 'ok' || c.was === 'ok')) rescore(a); // a rejection changes no marks
  return changes;
}
/** Recompute the marks of a stored attempt from its current flags. */
export function rescore(a) { a.result = withPenalty(scoreAttempt(a.questions, a.answers, a.times, outFlags(a)), a.penaltyMarks); return a; }
/**
 * Bring an attempt in line with the mentor's per-question marks (config.papers[id].oos = [question ids]).
 * Works for practice sets too, since every question remembers its paper.
 * Returns the indexes of questions whose mark changed (empty: nothing to do).
 */
export function applyPaperOos(a, isMarked) {
  const next = a.questions.map(q => !!isMarked(q));
  const diff = next.map((v, i) => (v !== !!a.oosPaper?.[i] ? i : -1)).filter(i => i >= 0);
  if (!diff.length) return diff;
  if (next.some(Boolean)) a.oosPaper = next; else delete a.oosPaper;
  rescore(a);
  return diff;
}

/** Freeze a session into a stored attempt. */
export function finalize(s, reason = 'submitted') {
  pauseClock(s);
  s.oos ||= Array(s.questions.length).fill(false);
  const result = withPenalty(scoreAttempt(s.questions, s.answers, s.times, outFlags(s)), s.penaltyMarks);
  const att = s.attention.enabled
    ? {
      enabled: true,
      score: s.attention.samples ? Math.round((s.attention.focused / s.attention.samples) * 100) : null,
      lookAways: s.attention.lookAways,
      faceLost: s.attention.faceLost,
      perQ: s.attention.perQ.map(p => (p.s ? Math.round((p.f / p.s) * 100) : null)),
    }
    : { enabled: false };
  return {
    id: s.id, dppId: s.dppId, kind: s.kind, title: s.title,
    startedAt: s.startedAt,
    submittedAt: Date.now(),
    durationSec: s.durationSec,
    elapsedSec: Math.min(s.durationSec, Math.round((Date.now() - s.startedAt) / 1000)),
    questions: s.questions,
    answers: s.answers,
    times: s.times.map(t => Math.round(t)),
    bookmarks: s.bookmarks,
    changes: s.changes,
    oos: s.oos,
    ...(s.oosPaper?.some(Boolean) ? { oosPaper: s.oosPaper } : {}),
    reason,
    ...(s.practice ? { practice: true } : {}),
    ...(s.focusRule ? { focusRule: s.focusRule, penaltyMarks: s.penaltyMarks || 0, focusLog: (s.focusLog || []).slice(-60), fastSec: Math.round(s.fastSec || 0) } : {}),
    integrity: { strikes: s.strikes, maxStrikes: s.maxStrikes, strict: s.strict, events: s.events.slice(-30) },
    attention: att,
    result,
  };
}
