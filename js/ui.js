// DOM helpers. All user/data text goes in via text nodes (never innerHTML),
// then KaTeX renders $…$ math with trust disabled, so data cannot inject HTML.

// Conditional UI pieces are written as `cond ? node : null`; never let a null/false show up as the text "null".
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  for (const m of ['append', 'prepend', 'replaceChildren']) {
    const orig = proto[m];
    proto[m] = function (...nodes) { return orig.apply(this, nodes.filter(n => n != null && n !== false)); };
  }
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value' && 'value' in el) el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of [children].flat(Infinity)) {
    if (c == null || c === false || c === '') continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }

/** Like el.replaceChildren(), but skips null/false (replaceChildren would print "null"). */
export function fill(el, ...children) { clear(el); return append(el, children); }

/** Text that may contain $…$ / $$…$$ LaTeX (incl. \ce{} via mhchem). */
export function rich(tag, cls, text) {
  const el = h(tag, { class: cls }, ...formatQ(String(text ?? '')));
  mathify(el);
  return el;
}

// ---------- question layout: Match List-I/II → table, Statement / Assertion / Reason → blocks, markdown tables ----------
const LIST_LINE = /^\s*(List[\s-]*(?:I{1,2}|[12]))\b\s*(\([^)]*\))?\s*[:：]\s*(.+)$/i;
const ITEM_KEY = /\((?:[a-hA-HP-Sp-s]|i{1,3}|iv|vi{0,3}|I{1,3}|IV|VI{0,3}|[1-8])\)/g;
const STMT_LINE = /^\s*((?:Statement|Assertion|Reason)\s*(?:\([A-Za-z]+\)|[IVX\d]+)?|[A-Z]\))\s*[:：]\s*(.+)$/;
const NUM_LINE = /^\s*((?:I{1,3}|IV|VI{0,3}|[1-9])[.)]|\((?:[a-h]|i{1,3}|iv|v)\))\s+(.+)$/;
function listItems(s) {
  const keys = [...s.matchAll(ITEM_KEY)];
  if (keys.length < 2) return null;
  return keys.map((m, i) => ({ k: m[0], t: s.slice(m.index + m[0].length, i + 1 < keys.length ? keys[i + 1].index : undefined).trim().replace(/[;,]\s*$/, '') }));
}
const cellRow = it => it ? [h('span', { class: 'q-key' }, it.k), ' ', it.t] : [''];
function formatQ(text) {
  if (!/List|Statement|Assertion|Reason|\n\s*\||\n\s*(?:I{1,3}|IV|[1-9])[.)]\s|\n\s*\([a-d]\)\s/i.test(text)) return [text];
  const lines = text.split('\n');
  const out = [];
  let buf = [];
  const flush = () => { if (buf.length) { out.push(buf.join('\n')); buf = []; } };
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    const a = L.match(LIST_LINE), b = lines[i + 1]?.match(LIST_LINE);
    const A = a && listItems(a[3]), B = b && listItems(b[3]);
    if (A && B) {
      flush();
      const n = Math.max(A.length, B.length);
      const head = m => [m[1].replace(/\s+/, '-').replace(/-+/, '-'), m[2] ? h('span', { class: 'q-th-sub' }, ` ${m[2]}`) : null];
      out.push(h('div', { class: 'q-table-wrap' }, h('table', { class: 'q-table' },
        h('thead', null, h('tr', null, h('th', null, ...head(a)), h('th', null, ...head(b)))),
        h('tbody', null, [...Array(n)].map((_, r) => h('tr', null, h('td', null, ...cellRow(A[r])), h('td', null, ...cellRow(B[r]))))))));
      i++; continue;
    }
    if (/^\s*\|.*\|\s*$/.test(L) && /^\s*\|.*\|\s*$/.test(lines[i + 1] || '')) {
      flush();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map(c => c.trim())); i++; }
      i--;
      const [hd, ...body] = rows;
      out.push(h('div', { class: 'q-table-wrap' }, h('table', { class: 'q-table' },
        h('thead', null, h('tr', null, hd.map(c => h('th', null, c)))), h('tbody', null, body.map(r => h('tr', null, r.map(c => h('td', null, c))))))));
      continue;
    }
    const st = L.match(STMT_LINE);
    if (st) { flush(); out.push(h('div', { class: 'q-stmt' }, h('b', null, st[1]), st[2])); continue; }
    const nm = L.match(NUM_LINE);
    if (nm && i > 0) { flush(); out.push(h('div', { class: 'q-item' }, h('span', { class: 'q-key' }, nm[1]), h('span', { class: 'min-w-0' }, nm[2]))); continue; }
    buf.push(L);
  }
  flush();
  return out;
}

export function mathify(el) {
  if (typeof window.renderMathInElement !== 'function') return el;
  try {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '\\(', right: '\\)', display: false },
        { left: '$', right: '$', display: false },
      ],
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
  } catch { /* leave raw text */ }
  return el;
}

// ---------- icons (lucide-style strokes) ----------
const NS = 'http://www.w3.org/2000/svg';
const C = (cx, cy, r) => ({ t: 'circle', cx, cy, r });
const ICONS = {
  sun: [C(12, 12, 4), 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'],
  archive: ['M3 4h18v4H3z', 'M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8', 'M10 12h4'],
  target: [C(12, 12, 10), C(12, 12, 6), C(12, 12, 2)],
  settings: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M1 14h6', 'M9 8h6', 'M17 16h6'],
  clock: [C(12, 12, 10), 'M12 6v6l4 2'],
  bookmark: ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z'],
  grid: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M14 14h7v7h-7z', 'M3 14h7v7H3z'],
  left: ['m15 18-6-6 6-6'],
  right: ['m9 18 6-6-6-6'],
  check: ['M20 6 9 17l-5-5'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  play: ['M6 3l14 9-14 9V3z'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  flame: ['M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z'],
  eye: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z', C(12, 12, 3)],
  user: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', C(12, 7, 4)],
  camera: ['M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z', C(12, 13, 4)],
  trash: ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  refresh: ['M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16', 'M8 16H3v5'],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
  trophy: ['M8 21h8', 'M12 17v4', 'M7 4h10v5a5 5 0 0 1-10 0V4z', 'M17 5h3v2a3 3 0 0 1-3 3', 'M7 5H4v2a3 3 0 0 0 3 3'],
  alert: ['M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z', 'M12 9v4', 'M12 17h.01'],
  book: ['M4 19.5A2.5 2.5 0 0 1 6.5 17H20', 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z'],
  zap: ['M13 2 3 14h9l-1 8 10-12h-9l1-8z'],
  flag: ['M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z', 'M4 22v-7'],
  maximize: ['M8 3H5a2 2 0 0 0-2 2v3', 'M21 8V5a2 2 0 0 0-2-2h-3', 'M3 16v3a2 2 0 0 0 2 2h3', 'M16 21h3a2 2 0 0 0 2-2v-3'],
  calendar: ['M3 5h18v16H3z', 'M16 3v4', 'M8 3v4', 'M3 10h18'],
  sparkles: ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', 'M19 3v4', 'M21 5h-4'],
  filter: ['M22 3H2l8 9.46V19l4 2v-8.54L22 3z'],
  list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  chev: ['M6 9l6 6 6-6'],
  search: ['M21 21l-4.3-4.3', 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z'],
  bell: ['M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9', 'M13.7 21a2 2 0 0 1-3.4 0'],
};

export function icon(name, cls = 'w-5 h-5') {
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: cls, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const p of ICONS[name] || []) {
    const el = document.createElementNS(NS, typeof p === 'string' ? 'path' : p.t);
    if (typeof p === 'string') el.setAttribute('d', p);
    else for (const [k, v] of Object.entries(p)) if (k !== 't') el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}

export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(el => { if (!el.firstChild) el.append(icon(el.dataset.icon)); });
}

// ---------- formatting ----------
export const fmtClock = sec => {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
export const fmtDur = sec => {
  sec = Math.max(0, Math.round(sec));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60), s = sec % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
};
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const LETTERS = ['A', 'B', 'C', 'D'];
export function localDate(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function niceDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- chips ----------
export const subjChip = s => h('span', { class: `chip subj-chip subj-${s}` }, s);
export const diffChip = d => h('span', { class: `chip diff-${d}` }, d);
/** NEET question styles the AI prompt asks for (questions[].type). */
export const QTYPES = {
  concept: 'Concept', numerical: 'Numerical', 'assertion-reason': 'Assertion–Reason', statements: 'Statement I / II',
  'multi-statement': 'How many correct', match: 'Match the column', sequence: 'Sequence / order', 'graph-table': 'Graph / table',
  diagram: 'Diagram-based', 'ncert-line': 'NCERT line', exception: 'Incorrect / exception', 'case-based': 'Case-based',
};
export const typeChip = q => (q?.type && QTYPES[q.type] ? h('span', { class: 'chip chip-soft' }, QTYPES[q.type]) : null);
/** Where a question comes from: a NEET/AIPMT year for previous-year questions, otherwise its source. */
export const srcLabel = q => {
  if (!q?.source && !q?.year) return '';
  const s = String(q.source || '').trim();
  return q.year && !s.includes(String(q.year)) ? `${s || 'PYQ'} ${q.year}`.trim() : s;
};
export const srcChip = q => {
  const t = srcLabel(q);
  if (!t) return null;
  const pyq = q.pyq || /\b(NEET|AIPMT|AIIMS)\b/i.test(t);
  return h('span', { class: `chip ${pyq ? 'bg-amber-500/15 text-amber-300' : 'chip-soft'}`, title: q.sourceUrl || t }, `${pyq ? '📜' : '📘'} ${t}`);
};

// ---------- toast ----------
export function toast(msg, kind = '', ms = 2600) {
  const root = document.getElementById('toast-root');
  const t = h('div', { class: `toast ${kind}`, role: 'status' }, msg);
  root.append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, ms);
}

// ---------- modal / sheet ----------
const openOverlays = new Set();
/** Close every open pop-up (called when the page changes, e.g. the phone's back button). */
export function closeOverlays() { [...openOverlays].forEach(c => c()); }

export function openOverlay({ kind = 'modal', wide = false, content, dismissible = true, onClose }) {
  const root = document.getElementById('overlay-root');
  const backdrop = h('div', { class: 'backdrop' });
  const box = h('div', { class: `${kind}${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true' }, kind === 'sheet' ? h('div', { class: 'grab' }) : null,
    dismissible ? h('button', { class: 'icon-btn ov-close', 'aria-label': 'Close', onclick: () => close() }, icon('x', 'w-4 h-4')) : null, h('div', { class: 'ov-scroll' }, content));
  box.style.position = 'fixed';
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    openOverlays.delete(close);
    // play a short close animation, then remove (instant when motion is reduced)
    if (reducedMotion()) { backdrop.remove(); box.remove(); }
    else {
      backdrop.classList.add('closing'); box.classList.add('closing');
      backdrop.style.pointerEvents = box.style.pointerEvents = 'none';
      setTimeout(() => { backdrop.remove(); box.remove(); }, 200);
    }
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = e => { if (e.key === 'Escape' && dismissible) close(); };
  if (dismissible) backdrop.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  root.append(backdrop, box);
  openOverlays.add(close);
  mathify(box);
  return { close, box };
}

export function confirmDialog({ title, body, ok = 'Confirm', cancel = 'Cancel', danger = false, iconName = 'alert' }) {
  return new Promise(resolve => {
    let result = false;
    const ov = openOverlay({
      content: h('div', null,
        h('div', { class: `w-12 h-12 rounded-2xl grid place-items-center mb-3 ${danger ? 'bg-rose-500/15 text-rose-300' : 'bg-brand-500/15 text-brand-300'}` }, icon(iconName, 'w-6 h-6')),
        h('h3', { class: 'text-lg font-extrabold mb-1' }, title),
        typeof body === 'string' ? h('p', { class: 'muted text-sm leading-relaxed' }, body) : body,
        h('div', { class: 'grid grid-cols-2 gap-2 mt-5' },
          h('button', { class: 'btn btn-ghost', onclick: () => ov.close() }, cancel),
          h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => { result = true; ov.close(); } }, ok)),
      ),
      onClose: () => resolve(result),
    });
  });
}

export function emptyState(iconName, title, text, action) {
  return h('div', { class: 'card card-pad text-center py-10 fade-up' },
    h('div', { class: 'w-14 h-14 mx-auto rounded-2xl grid place-items-center bg-white/5 text-slate-300 mb-3' }, icon(iconName, 'w-7 h-7')),
    h('h3', { class: 'font-extrabold text-lg' }, title),
    h('p', { class: 'muted text-sm mt-1 max-w-xs mx-auto' }, text),
    action ? h('div', { class: 'mt-4' }, action) : null);
}

export function statTile(label, value, sub, accent = '') {
  const num = h('div', { class: `text-xl font-extrabold tabular mt-0.5 ${accent}` }, value);
  countUp(num);
  return h('div', { class: 'card px-3 py-3 min-w-0' },
    h('div', { class: 'text-[0.68rem] uppercase tracking-wider font-bold muted' }, label),
    num,
    sub ? h('div', { class: 'text-[0.7rem] muted mt-0.5' }, sub) : null);
}

/** True when the user (app setting or phone setting) asked for less motion. */
export function reducedMotion() {
  return document.documentElement.getAttribute('data-motion') === 'reduce' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Count a number up from 0 when the element first appears ("87%", "1,240", "12 / 45", "3.5h" all work: the first number animates).
 * Skipped on redraws of a settled page and when motion is reduced.
 */
export function countUp(el, ms = 650) {
  const txt = el.textContent;
  const m = txt.match(/^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/s);
  if (!m || reducedMotion()) return el;
  const target = parseFloat(m[2].replace(/,/g, ''));
  if (!(target > 1)) return el;
  const dec = (m[2].split('.')[1] || '').length, comma = m[2].includes(',');
  const fmt = v => { const s = v.toFixed(dec); return comma ? Number(s).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : s; };
  requestAnimationFrame(() => {
    if (!el.isConnected || el.closest('.settled') || el.children.length) return;
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      el.textContent = m[1] + fmt(target * e) + m[3];
      if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = txt;
    };
    el.textContent = m[1] + fmt(0) + m[3];
    requestAnimationFrame(step);
  });
  return el;
}

/** A short green glow on an element, e.g. a button after a successful save. */
export function pulse(el) {
  if (!el || reducedMotion()) return el;
  el.classList.remove('pulse-ok'); void el.offsetWidth; el.classList.add('pulse-ok');
  setTimeout(() => el.classList.remove('pulse-ok'), 800);
  return el;
}

export function toggle(checked, onChange, label) {
  const b = h('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(!!checked), 'aria-label': label });
  b.addEventListener('click', () => {
    const v = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(v));
    onChange(v);
  });
  return b;
}

// ---------- extras ----------
export function confetti(n = 70) {
  if (document.documentElement.getAttribute('data-motion') === 'reduce') return;
  const colors = ['#a78bfa', '#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#fb7185'];
  const box = h('div', { class: 'confetti' });
  for (let i = 0; i < n; i++) {
    const c = h('i');
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = colors[i % colors.length];
    c.style.setProperty('--dx', `${(Math.random() - 0.5) * 220}px`);
    c.style.setProperty('--r', `${Math.random() * 900 - 450}deg`);
    c.style.animationDelay = `${Math.random() * 0.5}s`;
    box.append(c);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3600);
}

/** Pill tabs. items: [{id, label}] */
export function tabs(items, active, onPick) {
  const el = h('div', { class: 'tabs', role: 'tablist' }, items.map(it =>
    h('button', { role: 'tab', 'aria-selected': String(it.id === active), onclick: () => onPick(it.id) }, it.label)));
  return el;
}

/** Stagger children entrance: sets --i on each element. */
export function stagger(nodes) { nodes.forEach((n, i) => n && n.style && n.style.setProperty('--i', String(Math.min(i, 12)))); return nodes; }

export const relTime = ts => {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};

// ---------- pagination ----------
export const pageSlice = (arr, page, per) => arr.slice(page * per, page * per + per);
/** ‹ 1 2 3 › with "11–20 of 34". Returns null when everything fits on one page. */
export function pager(total, page, per, onPage) {
  const pages = Math.ceil(total / per);
  if (pages <= 1) return null;
  const btn = (label, to, opts = {}) => h('button', { class: `pg ${opts.cur ? 'cur' : ''}`, disabled: opts.disabled, 'aria-label': opts.aria || `Page ${to + 1}`, 'aria-current': opts.cur ? 'page' : null, onclick: () => onPage(to) }, label);
  let from = Math.max(0, Math.min(page - 2, pages - 5)); const to = Math.min(pages, from + 5);
  const nums = []; for (let i = from; i < to; i++) nums.push(btn(String(i + 1), i, { cur: i === page }));
  return h('div', { class: 'flex items-center justify-between gap-2 flex-wrap mt-3' },
    h('span', { class: 'text-[0.72rem] muted tabular' }, `${page * per + 1}–${Math.min(total, (page + 1) * per)} of ${total}`),
    h('div', { class: 'flex items-center gap-1' },
      btn('‹', page - 1, { disabled: page === 0, aria: 'Previous page' }), ...nums, btn('›', page + 1, { disabled: page >= pages - 1, aria: 'Next page' })));
}

/** Search field with a magnifier, same look everywhere. onInput(text). */
export function searchBox(placeholder, value, onInput) {
  const q = h('input', { class: 'input py-2 pl-9 text-sm w-full', type: 'search', placeholder, 'aria-label': placeholder.replace('…', ''), value: value || '', autocomplete: 'off' });
  q.addEventListener('input', () => onInput(q.value));
  return h('div', { class: 'relative' }, h('span', { class: 'absolute left-3 top-1/2 -translate-y-1/2 muted pointer-events-none' }, icon('search', 'w-4 h-4')), q);
}

// ---------- month calendar ----------
const WD = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
/**
 * Month grid. marks: { 'YYYY-MM-DD': count }. selected: date or null. onPick(date|null).
 * Days with something on them get a dot + count; tapping the selected day clears it.
 */
export function calendar({ marks = {}, selected = null, onPick, title = 'Calendar' }) {
  const el = h('div', { class: 'cal' });
  const today = localDate();
  const latest = Object.keys(marks).sort().at(-1);
  let ym = (selected || (marks[today] ? today : latest) || today).slice(0, 7);
  const draw = () => {
    const [y, m] = ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const lead = (first.getDay() + 6) % 7;
    const days = new Date(y, m, 0).getDate();
    const shift = d => { const x = new Date(y, m - 1 + d, 1); ym = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; draw(); };
    const inMonth = Object.entries(marks).filter(([k]) => k.startsWith(ym)).reduce((s, [, n]) => s + n, 0);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(h('span'));
    for (let d = 1; d <= days; d++) {
      const k = `${ym}-${String(d).padStart(2, '0')}`;
      const n = marks[k] || 0;
      cells.push(h('button', { class: `cal-d ${k === selected ? 'sel' : ''} ${k === today ? 'today' : ''} ${n ? 'has' : ''}`, 'aria-label': `${niceDate(k)}${n ? `, ${n}` : ''}`, 'aria-pressed': String(k === selected), onclick: () => onPick(k === selected ? null : k) },
        h('span', null, String(d)), n ? h('i', null, n > 9 ? '9+' : String(n)) : null));
    }
    el.replaceChildren(
      h('div', { class: 'flex items-center justify-between mb-2' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => shift(-1) }, icon('left', 'w-4 h-4')),
        h('div', { class: 'text-center' }, h('div', { class: 'font-extrabold text-sm' }, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })), h('div', { class: 'text-[0.65rem] muted' }, inMonth ? `${inMonth} ${title.toLowerCase()} this month` : 'nothing this month')),
        h('button', { class: 'icon-btn', 'aria-label': 'Next month', onclick: () => shift(1) }, icon('right', 'w-4 h-4'))),
      h('div', { class: 'grid grid-cols-7 gap-1 text-center' }, ...WD.map(w => h('span', { class: 'text-[0.6rem] font-bold muted py-1' }, w)), ...cells),
      h('div', { class: 'flex gap-2 mt-2' },
        h('button', { class: `btn btn-ghost flex-1 text-xs py-1.5 ${selected ? '' : 'opacity-60'}`, disabled: !selected, onclick: () => onPick(null) }, 'All dates'),
        h('button', { class: 'btn btn-ghost flex-1 text-xs py-1.5', onclick: () => { ym = today.slice(0, 7); onPick(today); } }, 'Today')));
  };
  draw();
  return el;
}

/** Sidebar (filters/calendar) + main column; the sidebar stacks on top on phones. */
export function sideLayout(side, main) {
  return h('div', { class: 'grid gap-4 lg:grid-cols-[19rem_minmax(0,1fr)] items-start' },
    h('aside', { class: 'space-y-3 lg:sticky lg:top-6 min-w-0' }, side), h('div', { class: 'min-w-0' }, main));
}
/** On phones the calendar folds behind a button so lists stay near the top; always open on desktop. */
export function foldable(label, content, startOpen = false) {
  const body = h('div', { class: `${startOpen ? '' : 'hidden'} lg:block mt-2` }, content);
  const btn = h('button', { class: 'lg:hidden w-full flex items-center justify-between gap-2 text-sm font-bold', 'aria-expanded': String(startOpen), onclick: () => { const open = body.classList.toggle('hidden'); btn.setAttribute('aria-expanded', String(!open)); btn.lastChild.replaceWith(icon('chev', `w-4 h-4 muted ${open ? '' : 'rotate-180'}`)); } }, h('span', null, label), icon('chev', `w-4 h-4 muted ${startOpen ? 'rotate-180' : ''}`));
  return h('div', { class: 'card px-3 py-3' }, btn, body);
}

/**
 * A tidy dropdown in place of <select>: a button that opens a list, with a name search when the list is long.
 * options: [{ value, label, sub?, group?, badge?, dot? }]. On phones it opens as a bottom sheet.
 */
export function dropdown({ value, options, onChange, label = '', search, placeholder = 'Search by name…', size = 'md', className = '', title = '' }) {
  const withSearch = search ?? options.length > 5;
  const same = (a, b) => String(a) === String(b);
  const cur = () => options.find(o => same(o.value, value));
  const btn = h('button', { type: 'button', class: `dd ${size === 'sm' ? 'dd-sm' : ''} ${className}`, 'aria-haspopup': 'listbox', 'aria-expanded': 'false' });
  const dot = c => h('span', { class: 'dd-dot', style: { background: c } });
  const paint = () => {
    const o = cur();
    btn.dataset.value = String(value ?? '');
    btn.setAttribute('aria-label', `${label ? `${label}: ` : ''}${o?.label || 'choose'}`);
    fill(btn, o?.dot ? dot(o.dot) : null,
      h('span', { class: 'dd-text' }, h('span', { class: 'dd-label' }, o ? o.label : 'Choose…'), o?.sub && size !== 'sm' ? h('span', { class: 'dd-sub' }, o.sub) : null),
      o?.badge && size !== 'sm' ? h('span', { class: 'dd-badge' }, o.badge) : null,
      icon('chev', 'w-4 h-4 dd-chev'));
  };
  paint();
  btn.addEventListener('click', () => open());

  function open() {
    const phone = innerWidth < 640;
    const q = withSearch ? h('input', { class: 'input dd-search', type: 'search', placeholder, 'aria-label': 'Search', autocomplete: 'off' }) : null;
    const list = h('div', { class: 'dd-list', role: 'listbox', 'aria-label': label || 'Options' });
    let active = Math.max(0, options.findIndex(o => same(o.value, value))), shown = [];
    const mark = () => list.querySelectorAll('.dd-opt').forEach((el, i) => { el.classList.toggle('act', i === active); if (i === active) el.scrollIntoView({ block: 'nearest' }); });
    const draw = () => {
      const needle = (q?.value || '').trim().toLowerCase();
      shown = options.filter(o => !needle || `${o.label} ${o.sub || ''} ${o.badge || ''} ${o.value}`.toLowerCase().includes(needle));
      active = Math.max(0, Math.min(active, shown.length - 1));
      const out = []; let g;
      shown.forEach((o, i) => {
        if (o.group && o.group !== g) { g = o.group; out.push(h('div', { class: 'dd-group' }, g)); }
        const on = same(o.value, value);
        out.push(h('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: `dd-opt ${i === active ? 'act' : ''}`, onclick: () => pick(o), onmousemove: () => { if (active !== i) { active = i; mark(); } } },
          o.dot ? dot(o.dot) : null,
          h('span', { class: 'dd-text' }, h('span', { class: 'dd-label' }, o.label), o.sub ? h('span', { class: 'dd-sub' }, o.sub) : null),
          o.badge ? h('span', { class: 'dd-badge' }, o.badge) : null,
          on ? icon('check', 'w-4 h-4 dd-tick') : h('span', { class: 'w-4 flex-none' })));
      });
      list.replaceChildren(...(out.length ? out : [h('p', { class: 'dd-empty' }, 'No match')]));
    };
    const onKey = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, Math.min(shown.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) pick(shown[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus(); }
    };
    q?.addEventListener('input', () => { active = 0; draw(); });
    draw();
    let close;
    btn.setAttribute('aria-expanded', 'true');
    if (phone) {
      const ov = openOverlay({ kind: 'sheet', content: h('div', { class: 'dd-sheet' }, h('h3', { class: 'text-lg font-extrabold pr-10 mb-3' }, title || label || 'Choose'), q, list), onClose: () => btn.setAttribute('aria-expanded', 'false') });
      close = ov.close;
      ov.box.addEventListener('keydown', onKey);
    } else {
      const pop = h('div', { class: 'dd-pop' }, q, list);
      const r = btn.getBoundingClientRect();
      const below = innerHeight - r.bottom - 12, above = r.top - 12;
      const up = below < 220 && above > below;
      Object.assign(pop.style, { left: `${Math.min(r.left, innerWidth - Math.max(r.width, 260) - 8)}px`, width: `${Math.max(r.width, 260)}px`, maxHeight: `${Math.min(380, up ? above : below)}px`, ...(up ? { bottom: `${innerHeight - r.top + 6}px` } : { top: `${r.bottom + 6}px` }) });
      document.body.append(pop);
      const outside = e => { if (!pop.contains(e.target) && !btn.contains(e.target)) close(); };
      const onScroll = e => { if (!pop.contains(e.target)) close(); };
      close = () => {
        if (reducedMotion()) pop.remove(); else { pop.classList.add('closing'); pop.style.pointerEvents = 'none'; setTimeout(() => pop.remove(), 120); }
        openOverlays.delete(close); btn.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', close); window.removeEventListener('scroll', onScroll, true);
      };
      openOverlays.add(close);
      setTimeout(() => { document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', close); window.addEventListener('scroll', onScroll, true); }, 0);
      document.addEventListener('keydown', onKey, true);
    }
    setTimeout(() => { (q && !phone ? q : list.querySelector('[aria-selected=true]') || list.querySelector('.dd-opt'))?.focus({ preventScroll: true }); mark(); }, 30);
    function pick(o) { close(); if (same(o.value, value)) return; value = o.value; paint(); onChange?.(o.value); }
  }
  btn.setValue = v => { value = v; paint(); };
  return btn;
}
