// Encouraging, specific feedback after each DPP.
import { fmtDur } from './ui.js';

// A stable pick per day so the message changes daily but not on refresh.
function pick(list, seed) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

const BANDS = [
  { min: 85, emoji: '🏆', titles: ['Topper energy!', 'Outstanding work!', 'That was AIR-level focus!'], lines: [
    'You are not just preparing; you are dominating. Keep this standard every single day.',
    'This is what consistency looks like. Protect this momentum like your rank depends on it, because it does.',
    'Clean, sharp and accurate. Now push the difficulty: hard questions are where ranks are made.'] },
  { min: 65, emoji: '🚀', titles: ['Strong performance!', 'Solid progress!', 'You are on track!'], lines: [
    'Good accuracy. Review the few misses carefully, because each one is a mark you will not lose in May.',
    'You are building real exam strength. Fix today\'s mistakes and tomorrow\'s score climbs.',
    'Great base. Turning "almost right" into "right" is the final 10% that toppers master.'] },
  { min: 40, emoji: '💪', titles: ['Building up!', 'Good fight today!', 'Progress over perfection'], lines: [
    'Every wrong answer here is a lesson you learned before the exam, not during it. Read the explanations slowly.',
    'You showed up, and that is half the battle. Revise the weak concept tonight and you will feel the difference.',
    'Middle scores are where the biggest jumps happen. Stay with it.'] },
  { min: -Infinity, emoji: '🌱', titles: ['Tough one, and that is okay', 'Learning day!', 'This is how toppers are made'], lines: [
    'Hard days build the strongest foundations. Go through every explanation once; you will remember them in the exam.',
    'A low score in practice costs nothing. A concept learned today is worth +4 in NEET. You are winning the long game.',
    'Do not judge one day. Judge the streak, and yours is still alive because you showed up.'] },
];

export function buildMessage({ attempt, name, streak, previous, daysLeft }) {
  const r = attempt.result;
  const seed = `${attempt.id}${new Date().toDateString()}`;
  const scorePct = r.max ? (r.score / r.max) * 100 : 0;
  const band = BANDS.find(b => scorePct >= b.min);
  const who = name ? `, ${name}` : '';
  const base = pick(band.titles, seed);
  const title = base.endsWith('!') ? base.slice(0, -1) + who + '!' : base + who;

  const extras = [];
  // streak
  const s = streak.current;
  if (s >= 100) extras.push(`🔥 ${s}-day streak. Legendary discipline.`);
  else if (s >= 30) extras.push(`🔥 ${s} days in a row. A whole month of showing up. That is rare.`);
  else if (s >= 7) extras.push(`🔥 ${s}-day streak! A full week+ of daily practice. Don't break the chain.`);
  else if (s >= 3) extras.push(`🔥 ${s}-day streak. Habits are forming; keep the chain going tomorrow.`);
  else if (s === 2) extras.push('🔥 2 days in a row. Make it 3 tomorrow!');
  else extras.push('🔥 Day 1 of a new streak. Every topper\'s journey has a Day 1.');

  // improvement vs previous attempt
  if (previous) {
    const prevPct = previous.result.max ? (previous.result.score / previous.result.max) * 100 : 0;
    const diff = Math.round(scorePct - prevPct);
    if (diff >= 5) extras.push(`📈 ${diff}% better than your last DPP. Real improvement!`);
    else if (diff <= -10) extras.push('📉 Lower than last time, which is normal when topics change. Revisit the explanations.');
  }

  // time management
  if (r.avgTime > 90) extras.push(`⏱️ You averaged ${fmtDur(r.avgTime)} per question. NEET gives about 60 s per question, so practise skipping and coming back.`);
  else if (r.avgTime > 0 && r.avgTime < 40 && r.accuracy < 60) extras.push('⏱️ You were fast but missed several. Slow down slightly and read every option before choosing.');

  const fastWrong = attempt.questions.filter((q, i) => attempt.answers[i] != null && attempt.answers[i] !== q.correctIndex && attempt.times[i] < 20).length;
  if (fastWrong >= 2) extras.push(`⚠️ ${fastWrong} wrong answers came in under 20 s. Those are likely silly mistakes, so read twice and mark once.`);

  if (r.wrong >= 3 && r.wrong > r.correct) extras.push('🎯 Negative marking hurt today. If you can\'t rule out 2 options, it\'s often smarter to skip.');

  // focus
  if (attempt.attention.enabled && attempt.attention.score != null) {
    if (attempt.attention.score >= 85) extras.push(`👀 Focus score ${attempt.attention.score}%. Laser-sharp attention!`);
    else if (attempt.attention.score < 65) extras.push(`👀 Focus score ${attempt.attention.score}%. Try a quieter spot with your phone on Do Not Disturb.`);
  }
  if (attempt.integrity.strikes > 0) extras.push(`🛡️ You left the test screen ${attempt.integrity.strikes} time(s). In the real exam there's no switching, so train like it.`);

  if (daysLeft != null) extras.push(`📅 ${daysLeft} days to NEET 2027. Every DPP counts.`);

  return { emoji: band.emoji, title, body: pick(band.lines, seed), extras };
}
