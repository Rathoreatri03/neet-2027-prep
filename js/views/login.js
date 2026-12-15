import { h, icon } from '../ui.js';
import { signIn, setAdminKey, openToken } from '../auth.js';
import { setGhToken } from '../github.js';
import { onSignedIn } from '../main.js';
import { getConfig } from '../config.js';
import { rememberSyncKey } from '../sync.js';

const QUOTES = [
  'Small daily progress becomes a big rank.',
  'Consistency beats intensity. Show up today.',
  'Every DPP is +4 waiting to happen.',
  'Discipline today, white coat tomorrow. 🩺',
];

export default function login(view) {
  const id = h('input', { class: 'input', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Your ID', required: true });
  const pw = h('input', { class: 'input pr-12', type: 'password', autocomplete: 'current-password', placeholder: 'Password', required: true });
  const eye = h('button', { type: 'button', class: 'absolute right-2 top-1/2 -translate-y-1/2 icon-btn w-9 h-9', 'aria-label': 'Show password', onclick: () => { pw.type = pw.type === 'password' ? 'text' : 'password'; } }, icon('eye', 'w-4 h-4'));
  const err = h('p', { class: 'text-sm text-rose-300 min-h-[1.25rem] font-semibold', role: 'alert' });
  const btn = h('button', { class: 'btn btn-primary w-full py-3.5 text-base' }, 'Sign in', icon('right', 'w-4 h-4'));
  let tries = 0;

  const form = h('form', {
    class: 'space-y-3', onsubmit: async e => {
      e.preventDefault();
      if (tries >= 5) { err.textContent = 'Too many attempts. Wait 30 seconds.'; return; }
      btn.disabled = true; btn.firstChild.textContent = 'Checking…'; err.textContent = '';
      try {
        const s = await signIn(id.value, pw.value);
        if (s.role === 'admin') {
          setAdminKey(pw.value); // lets the dashboard read cloud data this session without asking again
          const vault = (getConfig().users || []).find(u => u.id === s.uid)?.vault;
          if (vault) { btn.firstChild.textContent = 'Unlocking publishing…'; const t = await openToken(vault, pw.value); if (t) setGhToken(t); }
        }
        else { btn.firstChild.textContent = 'Getting your progress…'; await rememberSyncKey(s.uid, pw.value); }
        pw.value = '';
        onSignedIn(s);
      } catch (ex) {
        tries++;
        if (tries >= 5) setTimeout(() => { tries = 0; }, 30000);
        err.textContent = ex.message;
        form.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 300 });
      } finally { btn.disabled = false; btn.firstChild.textContent = 'Sign in'; }
    },
  },
  h('label', { class: 'block' }, h('span', { class: 'text-xs font-bold muted ml-1' }, 'ID'), id),
  h('label', { class: 'block' }, h('span', { class: 'text-xs font-bold muted ml-1' }, 'Password'), h('div', { class: 'relative' }, pw, eye)),
  err, btn);

  view.append(h('div', { class: 'min-h-screen grid lg:grid-cols-2' },
    // brand panel (desktop) / header (mobile)
    h('div', { class: 'hero rounded-none lg:rounded-none px-6 pt-14 pb-16 lg:p-16 flex flex-col justify-center safe-top' },
      h('img', { src: 'icon.svg', alt: '', class: 'w-16 h-16 rounded-2xl shadow-2xl mb-6 float pop-in' }),
      h('h1', { class: 'text-3xl lg:text-5xl font-extrabold tracking-tight leading-tight fade-up' }, 'NEET 2027', h('br'), 'Daily Practice'),
      h('p', { class: 'mt-3 text-white/80 text-base lg:text-lg max-w-md fade-up', style: { '--i': 2 } }, QUOTES[new Date().getDate() % QUOTES.length]),
      h('div', { class: 'hidden lg:flex gap-3 mt-10 flex-wrap' }, ['📝 Daily DPPs', '🏆 Mock exams', '📚 NCERT syllabus', '🎯 Mistake bank'].map((t, i) =>
        h('span', { class: 'chip bg-white/15 text-white text-sm px-3 py-2 pop-in', style: { '--i': i + 3 } }, t)))),
    h('div', { class: 'flex items-start lg:items-center justify-center px-5 -mt-8 lg:mt-0 pb-10' },
      h('div', { class: 'card card-pad w-full max-w-sm p-6 shadow-2xl fade-up', style: { '--i': 3 } },
        h('h2', { class: 'text-xl font-extrabold' }, 'Welcome back 👋'),
        h('p', { class: 'text-sm muted mb-5' }, 'Sign in with the ID and password your mentor gave you.'),
        form,
        h('p', { class: 'text-xs muted text-center mt-5' }, 'Forgot your password? Ask your mentor to reset it.'),
        getConfig().announcement ? null : null))));
  setTimeout(() => id.focus(), 300);
}
