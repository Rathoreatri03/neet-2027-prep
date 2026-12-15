#!/usr/bin/env node
// Deploy step: give every app file a version in its address (js/notify.js?v=<commit>), so phones load the new version
// right after a deploy instead of reusing a cached old file for up to 10 minutes. Runs on the _site copy only.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const site = process.argv[2] || '_site';
const v = (process.env.GITHUB_SHA || String(Date.now())).slice(0, 10);
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
let n = 0;
for (const file of walk(join(site, 'js')).filter(f => f.endsWith('.js'))) {
  const src = readFileSync(file, 'utf8');
  // static imports/exports "from './x.js'" and side-effect "import './x.js'" (relative paths only)
  const out = src.replace(/((?:\bfrom|^\s*import)\s*)(['"])(\.{1,2}\/[^'"?]+?\.js)\2/gm, (m, a, q, p) => { n++; return `${a}${q}${p}?v=${v}${q}`; });
  if (out !== src) writeFileSync(file, out);
}
const idx = join(site, 'index.html');
writeFileSync(idx, readFileSync(idx, 'utf8')
  .replace(/(src|href)="((?:js|css)\/[^"?]+\.(?:js|css))"/g, (m, a, p) => `${a}="${p}?v=${v}"`));
console.log(`Stamped ${n} imports with ?v=${v}`);
