// Runs synchronously in <head>: apply saved theme/text size before first paint,
// then configure the Tailwind Play CDN. (A file, not inline, so the CSP can forbid inline scripts.)
(function () {
  var THEMES = { midnight: 'dark', ocean: 'dark', blossom: 'dark', daylight: 'light', mint: 'light' };
  var SIZES = { s: '15px', m: '16px', l: '17.5px', xl: '19px' };
  var p = {};
  try { p = JSON.parse(localStorage.getItem('neet27:prefs:v1') || '{}') || {}; } catch (e) {}
  var cached = null;
  try { cached = localStorage.getItem('neet27:themeCache'); } catch (e) {}
  var theme = THEMES[p.theme] ? p.theme : THEMES[cached] ? cached : 'midnight';
  var el = document.documentElement;
  el.setAttribute('data-theme', theme);
  el.setAttribute('data-mode', THEMES[theme]);
  el.style.fontSize = SIZES[p.size] || SIZES.m;
  if (p.motion === 'reduce') el.setAttribute('data-motion', 'reduce');
})();

var v = function (name) { return 'rgb(var(--' + name + ') / <alpha-value>)'; };
tailwind.config = {
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        ink: { 950: v('bg'), 900: '#111629', 850: '#151b31', 800: '#1b2240', 700: '#262f55' },
        brand: { 300: v('b300'), 400: v('b400'), 500: v('b500'), 600: v('b600'), 700: v('b600') },
        phy: { 300: '#7dd3fc', 400: '#38bdf8', 500: '#0ea5e9' },
        chem: { 300: '#fcd34d', 400: '#fbbf24', 500: '#f59e0b' },
        bio: { 300: '#6ee7b7', 400: '#34d399', 500: '#10b981' },
      },
      boxShadow: { glow: '0 10px 40px -10px rgb(var(--b500) / .55)' },
    },
  },
};
