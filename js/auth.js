// Sign-in against config/app.json. Passwords are stored there only as salted PBKDF2-SHA256 hashes.
// NOTE: this is a static site — the login is a gate for the app UI, not server-side security.
import { getConfig } from './config.js';

const SESSION = 'neet27:session:v1';
const ADMIN_KEY = 'neet27:adminKey';
const MAX_AGE = 30 * 86400000;

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array(s.match(/../g).map(h => parseInt(h, 16)));

export async function pbkdf2(password, saltHex, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unhex(saltHex), iterations, hash: 'SHA-256' }, key, 256);
  return hex(bits);
}

export async function makeUser(id, name, role, password) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await pbkdf2(password, salt, iterations());
  return { id: id.trim().toLowerCase(), name: name.trim() || id, role, salt, hash };
}

export async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

const iterations = () => getConfig().auth?.iterations || 150000;
export const authEnabled = () => !!getConfig().auth?.enabled && (getConfig().users || []).length > 0;

export async function signIn(id, password) {
  if (!window.crypto?.subtle) throw new Error('This browser is too old for secure sign-in. Please update it.');
  const u = (getConfig().users || []).find(x => x.id === String(id).trim().toLowerCase());
  // Always run the hash, so timing doesn't reveal whether the id exists.
  const hash = await pbkdf2(password, u?.salt || '00'.repeat(16), iterations());
  if (!u || hash !== u.hash) throw new Error('Wrong ID or password.');
  const s = { uid: u.id, role: u.role, name: u.name, fp: u.hash.slice(0, 16), at: Date.now() };
  localStorage.setItem(SESSION, JSON.stringify(s));
  if (u.role === 'admin') sessionStorage.setItem(ADMIN_KEY, password); // used as the cloud-sync read key
  return s;
}

/** Current session, or null. Invalid if the user was removed or their password changed. */
export function session() {
  if (!authEnabled()) return { uid: 'local', role: 'student', name: '', open: true };
  let s;
  try { s = JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch { s = null; }
  if (!s) return null;
  const u = (getConfig().users || []).find(x => x.id === s.uid);
  if (!u || u.hash.slice(0, 16) !== s.fp || Date.now() - s.at > MAX_AGE) { signOut(); return null; }
  return { ...s, name: u.name, nickname: u.nickname || '', theme: u.theme || '', role: u.role };
}

export function signOut() {
  localStorage.removeItem(SESSION);
  sessionStorage.removeItem(ADMIN_KEY);
}

export const adminKey = () => sessionStorage.getItem(ADMIN_KEY) || '';
export const setAdminKey = k => sessionStorage.setItem(ADMIN_KEY, k);
export const isAdmin = () => session()?.role === 'admin';
