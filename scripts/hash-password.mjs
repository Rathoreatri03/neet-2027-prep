#!/usr/bin/env node
// Make a login entry for config/app.json.
// Usage: node scripts/hash-password.mjs <id> <password> [role] [display name]
//   role: student (default) | admin
// Prints a JSON user object to paste into "users". For an admin it also prints the
// SHA-256 needed in backend/apps-script.gs (ADMIN_KEY_SHA256) for cloud sync.
import { pbkdf2Sync, randomBytes, createHash } from 'node:crypto';

const [id, password, role = 'student', ...nameParts] = process.argv.slice(2);
if (!id || !password) {
  console.error('Usage: node scripts/hash-password.mjs <id> <password> [student|admin] [display name]');
  process.exit(1);
}
if (password.length < 8) { console.error('Use at least 8 characters.'); process.exit(1); }
const ITERATIONS = 150000;
const salt = randomBytes(16).toString('hex');
const hash = pbkdf2Sync(password, Buffer.from(salt, 'hex'), ITERATIONS, 32, 'sha256').toString('hex');
const user = { id: id.toLowerCase(), name: nameParts.join(' ') || id, role, salt, hash };
console.log(JSON.stringify(user, null, 2));
if (role === 'admin') console.log(`\nADMIN_KEY_SHA256 for backend/apps-script.gs:\n${createHash('sha256').update(password, 'utf8').digest('hex')}`);
