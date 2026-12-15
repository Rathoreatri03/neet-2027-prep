// Device-level look & feel. The student may change these (and nothing else).
const KEY = 'neet27:prefs:v1';
export const THEMES = [
  { id: 'midnight', name: 'Midnight', mode: 'dark', sw: ['#8b5cf6', '#0b0f1e'] },
  { id: 'ocean', name: 'Ocean', mode: 'dark', sw: ['#06b6d4', '#04111c'] },
  { id: 'blossom', name: 'Blossom', mode: 'dark', sw: ['#ec4899', '#160918'] },
  { id: 'daylight', name: 'Daylight', mode: 'light', sw: ['#7c3aed', '#f4f5fb'] },
  { id: 'mint', name: 'Mint', mode: 'light', sw: ['#059669', '#f0f9f4'] },
];
export const SIZES = [{ id: 's', name: 'Small' }, { id: 'm', name: 'Normal' }, { id: 'l', name: 'Large' }, { id: 'xl', name: 'Extra large' }];
const PX = { s: '15px', m: '16px', l: '17.5px', xl: '19px' };

// The admin can give each user a default theme (config users[].theme); her own choice always wins.
let userTheme = null;
export function setUserTheme(t) { userTheme = THEMES.some(x => x.id === t) ? t : null; }
export function getPrefs() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  return { size: 'm', motion: 'full', ...saved, theme: saved.theme || userTheme || 'midnight' };
}
export function setPrefs(patch) {
  const p = { ...getPrefs(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(p));
  applyPrefs(p);
  return p;
}
export function applyPrefs(p = getPrefs()) {
  const t = THEMES.find(x => x.id === p.theme) || THEMES[0];
  const el = document.documentElement;
  el.setAttribute('data-theme', t.id);
  try { localStorage.setItem('neet27:themeCache', t.id); } catch {}
  el.setAttribute('data-mode', t.mode);
  el.style.fontSize = PX[p.size] || PX.m;
  if (p.motion === 'reduce') el.setAttribute('data-motion', 'reduce'); else el.removeAttribute('data-motion');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.sw[1]);
}
