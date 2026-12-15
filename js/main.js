import { h, clear, icon, hydrateIcons, emptyState, toast } from './ui.js';
import * as store from './store.js';
import home from './views/home.js';
import vault from './views/vault.js';
import mistakes from './views/mistakes.js';
import settings from './views/settings.js';
import { prestartDpp, prestartCustom } from './views/prestart.js';
import test from './views/test.js';
import result from './views/result.js';

const routes = [
  ['today', /^#\/today$/, home],
  ['vault', /^#\/vault$/, vault],
  ['mistakes', /^#\/mistakes$/, mistakes],
  ['settings', /^#\/settings$/, settings],
  ['dpp', /^#\/dpp\/([a-z0-9-]+)$/, prestartDpp],
  ['practice', /^#\/practice$/, prestartCustom],
  ['test', /^#\/test$/, test],
  ['result', /^#\/result\/([\w-]+)$/, result],
];
const TAB_OF = { today: 'today', dpp: 'today', result: 'today', vault: 'vault', practice: 'vault', mistakes: 'mistakes' };

let current = null;
let cleanup = null;
let seq = 0;

export function refreshChrome() {
  const s = store.streak();
  const chip = document.getElementById('streakChip');
  clear(chip).append(icon('flame', 'w-3.5 h-3.5'), `${s.current}`);
  chip.title = `${s.current}-day streak (best ${s.best})`;
  const n = store.activeMistakeCount();
  const badge = document.getElementById('mistakeBadge');
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.classList.toggle('hidden', n === 0);
}

async function route() {
  const hash = location.hash || '#/today';
  const active = store.getActive();

  // A running test owns the screen until it is submitted.
  if (active && hash !== '#/test') {
    if (current === 'test') toast('Finish or submit your test first.', 'warn');
    location.replace('#/test');
    return;
  }
  if (active && current === 'test') return;
  if (!active && hash === '#/test') { location.replace('#/today'); return; }

  const match = routes.map(([name, re, fn]) => [name, hash.match(re), fn]).find(([, m]) => m);
  if (!match) { location.replace('#/today'); return; }
  const [name, m, fn] = match;

  try { cleanup?.(); } catch {}
  cleanup = null;
  current = name;
  const my = ++seq;

  document.body.classList.toggle('testing', name === 'test');
  document.getElementById('topbar').classList.toggle('hidden', name === 'test');
  document.getElementById('bottomnav').classList.toggle('hidden', name === 'test');
  document.querySelectorAll('.nav-tab').forEach(a => a.classList.toggle('active', a.dataset.tab === TAB_OF[name]));

  const view = document.getElementById('view');
  clear(view);
  view.className = name === 'test' ? 'flex-1 w-full max-w-2xl mx-auto' : 'flex-1 w-full max-w-2xl mx-auto px-4 pt-4 pb-28';
  window.scrollTo(0, 0);
  refreshChrome();

  try {
    const c = await fn(view, ...m.slice(1));
    if (my === seq) cleanup = typeof c === 'function' ? c : null;
    else if (typeof c === 'function') c();
  } catch (e) {
    console.error(e);
    if (my === seq) {
      clear(view).append(emptyState('alert', 'Something went wrong', e.message || String(e),
        h('a', { href: '#/today', class: 'btn btn-ghost' }, 'Go home')));
    }
  }
}

hydrateIcons();
document.getElementById('settingsBtn').append(icon('settings'));
window.addEventListener('hashchange', route);
window.addEventListener('storage', e => { if (e.key?.startsWith('neet27:')) refreshChrome(); });
route();
