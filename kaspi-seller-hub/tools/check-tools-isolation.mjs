#!/usr/bin/env node
/**
 * Static isolation check for the public tools (site-tools/).
 *   node tools/check-tools-isolation.mjs
 * Walks the import graph from every file in site-tools/core and fails when:
 *  - any reachable file is not on the allow-list (private storage, crypto, ads, support, …);
 *  - any reachable file uses a forbidden API (indexedDB, localStorage, sessionStorage, chrome.*,
 *    crypto.subtle, cookies, XMLHttpRequest, WebSocket, sendBeacon, eval/new Function, dynamic import);
 *  - fetch() is used anywhere except the dictionary loader (boot.js);
 *  - an absolute http(s):// URL appears in executable code of a reachable file.
 * Exports checkIsolation() for the build and tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE = path.join(ROOT, 'site-tools/core');
/** Pure computation modules from shared/ that public pages may reach. Everything else is private. */
export const SHARED_ALLOW = new Set(['analytics-core.js', 'utils.js', 'finance.js']);

const FORBIDDEN = [
  [/\bindexedDB\b|\bIDBDatabase\b/, 'IndexedDB'], [/\blocalStorage\b|\bsessionStorage\b/, 'Web Storage'],
  [/\bchrome\s*\./, 'chrome.* API'], [/\bbrowser\s*\.\s*(storage|runtime)/, 'browser.* API'],
  [/\bcrypto\s*\.\s*subtle\b|\bSubtleCrypto\b/, 'WebCrypto (AES-GCM storage)'], [/\bdocument\s*\.\s*cookie\b|\bcookieStore\b/, 'cookies'],
  [/\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/, 'network API'],
  [/\beval\s*\(|\bnew\s+Function\b|\bimport\s*\(/, 'dynamic code/import'],
  [/\bserviceWorker\b|\bcaches\s*\./, 'service worker/Cache'],
];

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const importsOf = (src) => [...strip(src).matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)].map((m) => m[1] || m[2]);

export function checkIsolation() {
  const errors = [];
  const seen = new Set();
  const sharedModules = new Set();
  const queue = fs.readdirSync(CORE).filter((f) => f.endsWith('.js')).map((f) => path.join(CORE, f));
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const rel = path.relative(ROOT, file);
    const src = fs.readFileSync(file, 'utf8');
    const code = strip(src);
    for (const [re, label] of FORBIDDEN) if (re.test(code)) errors.push(`${rel}: forbidden ${label}`);
    if (/\bfetch\s*\(/.test(code) && path.basename(file) !== 'boot.js') errors.push(`${rel}: fetch() outside boot.js`);
    for (const m of code.matchAll(/['"`](https?:)?\/\/[^'"`\s]+/g)) if (!/^['"`]http:\/\/www\.w3\.org\//.test(m[0])) errors.push(`${rel}: absolute/external URL literal ${m[0]}`);
    for (const spec of importsOf(src)) {
      if (!spec.startsWith('.')) { errors.push(`${rel}: bare/external import '${spec}'`); continue; }
      const target = path.resolve(path.dirname(file), spec);
      const inCore = target.startsWith(CORE + path.sep);
      const inShared = path.dirname(target) === path.join(ROOT, 'shared');
      if (inShared && SHARED_ALLOW.has(path.basename(target))) sharedModules.add(path.basename(target));
      else if (!inCore && !inShared) errors.push(`${rel}: import '${spec}' leaves the allowed area`);
      else if (inShared) errors.push(`${rel}: import of private/non-allow-listed shared/${path.basename(target)}`);
      if ((inCore || (inShared && SHARED_ALLOW.has(path.basename(target)))) && fs.existsSync(target)) queue.push(target);
      else if (!fs.existsSync(target)) errors.push(`${rel}: unresolved import '${spec}'`);
    }
  }
  return { ok: errors.length === 0, errors, files: [...seen].map((f) => path.relative(ROOT, f)).sort(), sharedModules: [...sharedModules].sort() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = checkIsolation();
  console.log(`reachable files (${r.files.length}):\n  ${r.files.join('\n  ')}`);
  if (!r.ok) { console.error('ISOLATION FAILED:\n  ' + r.errors.join('\n  ')); process.exit(1); }
  console.log('isolation OK');
}
