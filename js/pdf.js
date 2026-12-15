// A4 PDF export: blank worksheet (+ answer key & solutions at the end) or annotated solution sheet.
import { h, mathify, LETTERS, fmtDur, niceDate, localDate } from './ui.js';

const LIB = { src: 'https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.2/dist/html2pdf.bundle.min.js', integrity: 'sha384-aBc0BOllaGWrQx51DYt978St/L7B+21jzNGc4N/jnGD0NxGwj8S/ftRgW0AkXIak' };
let libPromise = null;

function loadLib() {
  if (window.html2pdf) return Promise.resolve(window.html2pdf);
  libPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = LIB.src; s.integrity = LIB.integrity; s.crossOrigin = 'anonymous';
    s.onload = () => resolve(window.html2pdf);
    s.onerror = () => { libPromise = null; reject(new Error('Could not load the PDF library. Check your connection.')); };
    document.head.append(s);
  });
  return libPromise;
}

// One block per line so page breaks fall between lines, never through one.
const lines = text => String(text).split('\n').map(l => h('div', { class: 'pdf-line' }, l));

const isLong = opts => opts.some(o => o.replace(/\$[^$]*\$/g, 'xxxx').length > 38);

function header(title, metaItems) {
  return h('div', { class: 'pdf-head' },
    h('div', { style: { fontSize: '10.5px', letterSpacing: '.14em', textTransform: 'uppercase', opacity: '.85', fontWeight: '700' } }, 'NEET 2027 · Daily Practice Problems'),
    h('h1', null, title),
    h('div', { class: 'pdf-meta' }, metaItems.map(m => h('span', null, m))));
}

function questionBlock(q, i, { attempt } = {}) {
  const ans = attempt?.answers[i];
  const status = !attempt ? null : ans == null ? ['skip', 'Not attempted · 0'] : ans === q.correctIndex ? ['ok', 'Correct · +4'] : ['bad', 'Wrong · −1'];
  return h('div', { class: 'pdf-q' },
    h('div', { class: 'pdf-qhead' },
      h('span', { style: { color: '#312e81', fontSize: '12.5px' } }, `Q${i + 1}.`),
      h('span', { class: 'pdf-tag' }, q.subject),
      h('span', { class: 'pdf-tag' }, q.difficulty),
      h('span', null, `${q.chapter} › ${q.topic}`),
      status ? h('span', { class: `pdf-status ${status[0]}`, style: { marginLeft: 'auto' } }, status[1]) : null,
      attempt ? h('span', { style: { marginLeft: status ? '8px' : 'auto' } }, `⏱ ${fmtDur(attempt.times[i])}`) : null),
    h('div', { class: 'pdf-qtext' }, lines(q.question)),
    h('div', { class: `pdf-opts ${isLong(q.options) ? 'long' : ''}` },
      q.options.map((o, j) => {
        let cls = 'pdf-opt';
        if (attempt) { if (j === q.correctIndex) cls += ' c'; else if (j === ans) cls += ' w'; }
        return h('div', { class: cls }, `(${LETTERS[j]}) `, o);
      })),
    attempt ? h('div', { class: 'pdf-exp' }, h('div', { class: 'pdf-line' }, h('b', null, `Answer: (${LETTERS[q.correctIndex]})${ans != null && ans !== q.correctIndex ? `  ·  Your answer: (${LETTERS[ans]})` : ''}`)), lines(q.explanation)) : null);
}

export function buildWorksheet({ title, date, subject, topic, questions, durationMinutes }) {
  const sheet = h('div', { class: 'pdf-sheet' },
    header(title, [`📅 ${niceDate(date || localDate())}`, `📚 ${subject}`, `🧩 ${questions.length} questions`, `⏱ ${durationMinutes} min`, 'Marking: +4 / −1 / 0']),
    topic ? h('div', { style: { margin: '8px 2px 0', fontSize: '11.5px', color: '#475569' } }, `Topics: ${topic}`) : null,
    h('div', { class: 'pdf-fill' }, h('span', null, 'Name:'), h('span', null, 'Start time:'), h('span', null, `Score (out of ${questions.length * 4}):`)),
    questions.map((q, i) => questionBlock(q, i)),
    h('div', { class: 'pdf-break' }),
    h('div', { class: 'pdf-h2' }, 'Answer Key'),
    h('div', { class: 'pdf-key' }, questions.map((q, i) => h('div', null, `${i + 1}. (${LETTERS[q.correctIndex]})`))),
    h('div', { class: 'pdf-h2' }, 'Hints & Solutions'),
    questions.map((q, i) => h('div', { class: 'pdf-q' },
      h('div', { class: 'pdf-qhead' }, h('span', { style: { color: '#312e81', fontSize: '12.5px' } }, `Q${i + 1}. Answer (${LETTERS[q.correctIndex]})`), h('span', { class: 'pdf-tag' }, q.difficulty)),
      h('div', { class: 'pdf-exp', style: { marginTop: '2px' } }, lines(q.explanation)))));
  return sheet;
}

export function buildSolutionSheet(attempt) {
  const r = attempt.result;
  const sheet = h('div', { class: 'pdf-sheet' },
    header(`${attempt.title} · Solutions`, [`📅 ${new Date(attempt.submittedAt).toLocaleString()}`, `🧩 ${r.n} questions`, `⏱ ${fmtDur(r.totalTime)} on questions`]),
    h('div', { class: 'pdf-score' },
      h('div', null, h('b', null, `${r.score} / ${r.max}`), 'Score'),
      h('div', null, h('b', null, `${r.accuracy}%`), 'Accuracy'),
      h('div', null, h('b', null, `${r.correct} / ${r.wrong} / ${r.skipped}`), 'Right / Wrong / Skipped'),
      h('div', null, h('b', null, attempt.attention.enabled && attempt.attention.score != null ? `${attempt.attention.score}%` : fmtDur(r.avgTime)), attempt.attention.enabled && attempt.attention.score != null ? 'Focus score' : 'Avg / question')),
    attempt.questions.map((q, i) => questionBlock(q, i, { attempt })));
  return sheet;
}

// html2canvas cannot paint KaTeX's inline <svg> (√ signs, long arrows), so swap each for an <img>.
function inlineSvgsAsImages(root) {
  const ser = new XMLSerializer();
  root.querySelectorAll('.katex svg').forEach(svg => {
    const cs = getComputedStyle(svg);
    const clone = svg.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', cs.width);
    clone.setAttribute('height', cs.height);
    clone.setAttribute('fill', '#0f172a');
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(ser.serializeToString(clone));
    img.style.cssText = `display:block;width:${cs.width};height:${cs.height};max-width:none;position:${cs.position};left:${cs.left};top:${cs.top}`;
    svg.replaceWith(img);
  });
  return Promise.all([...root.querySelectorAll('img')].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }))));
}

// ---------- downloads: one at a time, a few questions at a time, so the app never freezes ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const idle = () => new Promise(r => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 120 }) : setTimeout(r, 30)));
let panel = null;
const jobs = [];
let running = false;

function drawPanel() {
  if (!panel) {
    panel = h('div', { class: 'dl-panel', role: 'status', 'aria-live': 'polite' });
    document.body.append(panel);
  }
  const shown = jobs.filter(j => j.state !== 'gone');
  panel.classList.toggle('hidden', !shown.length);
  panel.replaceChildren(h('div', { class: 'dl-title' }, '⬇️ Downloads'), ...shown.map(j => h('div', { class: `dl-row ${j.state}` },
    h('div', { class: 'dl-name', title: j.filename }, j.filename),
    h('div', { class: 'dl-sub' }, j.state === 'wait' ? 'Waiting…' : j.state === 'run' ? `${j.msg || 'Making PDF…'} ${Math.round(j.p * 100)}%` : j.state === 'done' ? '✓ Saved to your downloads' : `✗ ${j.msg}`),
    h('div', { class: 'dl-bar' }, h('i', { style: { width: `${Math.round((j.state === 'done' ? 1 : j.p) * 100)}%` } })))));
}

/** Queue a PDF. Resolves when it is saved (or rejects with the reason). The app stays usable meanwhile. */
export function downloadPdf(sheet, filename) {
  return new Promise((resolve, reject) => {
    jobs.push({ sheet, filename, state: 'wait', p: 0, resolve, reject });
    drawPanel();
    runQueue();
  });
}

async function runQueue() {
  if (running) return;
  running = true;
  try {
    for (let job; (job = jobs.find(j => j.state === 'wait'));) {
      job.state = 'run'; drawPanel();
      try { await makePdf(job); job.state = 'done'; job.resolve(); }
      catch (e) { job.state = 'bad'; job.msg = e?.message || 'Could not make the PDF'; job.reject(e); }
      drawPanel();
      setTimeout(() => { job.state = 'gone'; drawPanel(); }, job.state === 'done' ? 4000 : 9000);
    }
  } finally { running = false; }
}

/** Split the sheet into pieces of a few questions (new piece also at each forced page break). */
function pieces(sheet, per) {
  const out = [];
  let cur = [], qs = 0;
  const push = () => { if (cur.length) out.push(cur); cur = []; qs = 0; };
  for (const el of [...sheet.children]) {
    if (el.classList.contains('pdf-break')) { push(); continue; }
    cur.push(el);
    if ((el.classList.contains('pdf-q') || el.classList.contains('pdf-ch')) && ++qs >= (el.classList.contains('pdf-ch') ? per * 2 : per)) push();
  }
  push();
  return out.map(els => { const d = h('div', { class: 'pdf-sheet' }); d.append(...els); return d; });
}

async function makePdf(job) {
  const set = (p, msg) => { job.p = p; if (msg) job.msg = msg; drawPanel(); };
  set(0.02, 'Loading…');
  const html2pdf = await loadLib();
  const phone = innerWidth < 700 || (navigator.deviceMemory || 8) <= 4;
  const parts = pieces(job.sheet, phone ? 4 : 6);
  const host = h('div', { class: 'pdf-host', 'aria-hidden': 'true' }, ...parts);
  document.body.append(host);
  try {
    await document.fonts?.ready;
    for (let k = 0; k < parts.length; k++) { mathify(parts[k]); await inlineSvgsAsImages(parts[k]); set(0.05 + 0.15 * (k + 1) / parts.length, 'Preparing…'); await idle(); }
    const opt = {
      margin: [12, 11, 14, 11],
      filename: job.filename,
      image: { type: 'jpeg', quality: 0.92 },
      html2canvas: { scale: phone ? 1.4 : 2, useCORS: true, backgroundColor: '#ffffff', logging: false },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: ['css', 'legacy'], avoid: ['.pdf-line', '.pdf-opt', '.pdf-qhead', '.pdf-head', '.pdf-score', '.pdf-fill', '.pdf-h2', '.pdf-key div'] },
    };
    let worker = html2pdf().set(opt).from(parts[0]).toPdf();
    await worker;
    for (let k = 1; k < parts.length; k++) {
      set(0.2 + 0.75 * k / parts.length, 'Making PDF…');
      await sleep(40); // let the app breathe between pieces
      worker = worker.get('pdf').then(pdf => { pdf.addPage(); }).from(parts[k]).toContainer().toCanvas().toPdf();
      await worker;
    }
    set(0.97, 'Saving…');
    await worker.get('pdf').then(pdf => {
      const total = pdf.internal.getNumberOfPages();
      const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
      for (let p = 1; p <= total; p++) {
        pdf.setPage(p); pdf.setFontSize(8); pdf.setTextColor(140);
        pdf.text('NEET 2027 DPP', 11, H - 6);
        pdf.text(`Page ${p} of ${total}`, W - 11, H - 6, { align: 'right' });
      }
    });
    await worker.save();
  } finally {
    host.remove();
  }
}

/** Syllabus PDF. chapters: [{subject, chapter, topics[], ncert?[], extraTopics?[], extra?}] */
export function buildSyllabusSheet({ title, subtitle, chapters, note }) {
  const bySubject = {};
  for (const c of chapters) (bySubject[c.subject] ||= []).push(c);
  return h('div', { class: 'pdf-sheet' },
    header(title, [subtitle || '', 'NCERT-based', `Generated ${new Date().toLocaleDateString()}`].filter(Boolean)),
    note ? h('div', { style: { margin: '8px 2px', fontSize: '11px', color: '#475569' } }, note) : null,
    Object.entries(bySubject).map(([subject, list]) => [
      h('div', { class: 'pdf-h2' }, subject),
      list.map((c, i) => h('div', { class: 'pdf-ch' },
        h('div', { class: 'pdf-line' }, h('b', null, `${i + 1}. ${c.chapter}`), c.extra ? '  (extra: outside the official list)' : '', c.ncert?.length ? `  ·  ${c.ncert.join(' | ')}` : ''),
        h('div', { class: 'pdf-topics' }, (c.topics || []).map((t, j) => h('div', { class: 'pdf-line' }, `${i + 1}.${j + 1}  ${t}`)),
          (c.extraTopics || []).map(t => h('div', { class: 'pdf-line', style: { color: '#7c3aed' } }, `+  ${t} (extra)`))))),
    ]));
}
