import { h, icon, rich, subjChip, diffChip, emptyState, LETTERS, shuffle, toast, fill, pager, pageSlice, searchBox } from '../ui.js';
import * as store from '../store.js';
import { practiceDuration } from './prestart.js';
import { refreshChrome } from '../main.js';

const TABS = ['To fix', 'Bookmarked', 'Mastered'];
const SUBJ = ['All', 'Physics', 'Chemistry', 'Biology'];
let tab = 'To fix';
let subj = 'All';
let page = 0, query = '';
const PER = 8;

export default function mistakes(view) {
  view.append(h('div', { class: 'mb-4 fade-up' },
    h('h1', { class: 'text-2xl font-extrabold tracking-tight' }, 'Mistake Bank'),
    h('p', { class: 'muted text-sm' }, 'Every question you got wrong, skipped or bookmarked, so you can fix weak concepts before the exam.')));

  const body = h('div');
  if (Object.keys(store.get().mistakes).length) view.append(h('div', { class: 'mb-3' }, searchBox('Search questions, chapters…', query, v => { query = v; page = 0; render(); })));
  view.append(body);

  function entries() {
    return Object.values(store.get().mistakes).filter(m => {
      if (subj !== 'All' && m.q.subject !== subj) return false;
      const needle = query.trim().toLowerCase();
      if (needle && !`${m.q.question} ${m.q.chapter} ${m.q.topic} ${m.q.subject}`.toLowerCase().includes(needle)) return false;
      if (tab === 'To fix') return !m.mastered && (m.wrong || m.skipped);
      if (tab === 'Bookmarked') return m.bookmarked;
      return m.mastered;
    }).sort((a, b) => (b.wrong + b.skipped) - (a.wrong + a.skipped) || (b.lastSeen || 0) - (a.lastSeen || 0));
  }

  function render() {
    const list = entries();
    const all = Object.values(store.get().mistakes);
    const n = t => all.filter(m => t === 'To fix' ? !m.mastered && (m.wrong || m.skipped) : t === 'Bookmarked' ? m.bookmarked : m.mastered).length;

    const practiceBtn = h('button', { class: 'btn btn-primary w-full', disabled: !list.length }, icon('play', 'w-4 h-4'), `Practise ${Math.min(20, list.length)} ${tab === 'Mastered' ? 'mastered' : tab === 'Bookmarked' ? 'bookmarked' : 'weak'} questions`);
    practiceBtn.addEventListener('click', () => {
      const qs = shuffle(list).slice(0, 20).map(m => m.q);
      store.setPending({ kind: 'mistakes', title: `Mistake Bank · ${subj === 'All' ? 'Mixed' : subj}`, topic: `${tab}: re-practise your weak concepts`, subjectLabel: subj === 'All' ? 'Mixed' : subj, questions: qs, durationMinutes: practiceDuration(qs.length) });
      location.hash = '#/practice';
    });

    fill(body, 
      h('div', { class: 'grid grid-cols-3 gap-2 mb-3' }, TABS.map(t => h('button', {
        class: `card py-3 text-center transition ${t === tab ? 'ring-2 ring-brand-400/70' : ''}`,
        onclick: () => { tab = t; page = 0; render(); },
      }, h('div', { class: `text-2xl font-extrabold ${t === 'To fix' ? 'text-rose-300' : t === 'Bookmarked' ? 'text-brand-300' : 'text-emerald-300'}` }, String(n(t))), h('div', { class: 'text-[0.7rem] font-bold muted' }, t)))),
      h('div', { class: 'seg mb-3' }, SUBJ.map(s => h('button', { 'aria-pressed': String(s === subj), onclick: () => { subj = s; page = 0; render(); } }, s))),
      list.length ? h('div', { class: 'mb-4' }, practiceBtn) : null,
      list.length ? h('div', { class: 'space-y-3' }, (page = Math.min(page, Math.ceil(list.length / PER) - 1), pageSlice(list, page, PER).map(card)), pager(list.length, page, PER, p => { page = p; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); })) : emptyState(tab === 'Mastered' ? 'trophy' : 'target',
        query.trim() ? 'No match' : tab === 'To fix' ? 'No mistakes to fix 🎉' : tab === 'Bookmarked' ? 'No bookmarks yet' : 'Nothing mastered yet',
        query.trim() ? 'Try another word, or clear the search.' : tab === 'To fix' ? 'Wrong and skipped questions from your DPPs will appear here automatically.'
          : tab === 'Bookmarked' ? 'Tap the bookmark button during a test to save tricky questions here.'
            : 'Get a mistake right when you re-practise and it moves here.'));
    refreshChrome();
  }

  function card(m) {
    const q = m.q;
    const open = h('div', { class: 'hidden mt-3' });
    let built = false;
    const toggleBtn = h('button', { class: 'text-xs font-bold text-brand-300' }, 'Show answer & explanation ▾');
    toggleBtn.addEventListener('click', () => {
      if (!built) {
        built = true;
        open.append(
          h('div', { class: 'space-y-2' }, q.options.map((o, j) => h('div', { class: `option ${j === q.correctIndex ? 'correct' : j === m.lastPick ? 'wrong' : ''}` }, h('span', { class: 'key' }, LETTERS[j]), rich('span', 'otext', o)))),
          rich('div', 'explain mt-3', q.explanation),
          h('div', { class: 'flex gap-2 mt-3' },
            !m.mastered ? h('button', { class: 'btn btn-ghost text-sm py-2', onclick: () => { store.update(s => { s.mistakes[m.key].mastered = true; }); toast('Moved to Mastered ✓', 'ok'); render(); } }, icon('check', 'w-4 h-4'), 'Mark mastered') : null,
            m.bookmarked ? h('button', { class: 'btn btn-ghost text-sm py-2', onclick: () => { store.update(s => { s.mistakes[m.key].bookmarked = false; }); render(); } }, icon('bookmark', 'w-4 h-4'), 'Remove bookmark') : null,
            h('button', { class: 'btn btn-ghost text-sm py-2 ml-auto text-rose-300', 'aria-label': 'Delete', onclick: () => { store.update(s => { delete s.mistakes[m.key]; }); render(); } }, icon('trash', 'w-4 h-4'))));
      }
      const hidden = open.classList.toggle('hidden');
      toggleBtn.textContent = hidden ? 'Show answer & explanation ▾' : 'Hide ▴';
    });
    return h('div', { class: 'card card-pad fade-up' },
      h('div', { class: 'flex items-center gap-1.5 flex-wrap mb-2' }, subjChip(q.subject), diffChip(q.difficulty),
        m.wrong ? h('span', { class: 'chip bg-rose-500/15 text-rose-300' }, `✗ wrong ×${m.wrong}`) : null,
        m.skipped ? h('span', { class: 'chip bg-white/10 text-slate-300' }, `– skipped ×${m.skipped}`) : null,
        m.bookmarked ? h('span', { class: 'chip bg-brand-500/15 text-brand-300' }, '🔖') : null),
      h('div', { class: 'text-[0.72rem] muted font-semibold mb-1.5' }, `${q.chapter} › ${q.topic}`),
      rich('div', 'qtext text-[0.95rem] mb-2', q.question),
      toggleBtn, open);
  }

  render();
}
