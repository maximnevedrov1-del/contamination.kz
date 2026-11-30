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
import { createHash } from 'node:crypto';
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

/** Vendored browser libraries the public pages may load as classic scripts: pinned by hash, scanned like our own code. */
export const VENDOR = Object.freeze({ 'pdf-lib.min.js': '0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f' });
/** Vendored ES modules the core may import (relative '../vendor/…'): same pinning and scan as VENDOR. qrcode-generator 1.4.4 (MIT) for the QR tool. */
export const VENDOR_MODULES = Object.freeze({ 'qrcode.module.js': '621274cde94b14a3b1c69465c78149a02739061786dd99e1b078b8f11cf36e29' });
const VENDOR_FORBIDDEN = FORBIDDEN.filter(([, label]) => label !== 'dynamic code/import').concat([[/\bfetch\s*\(/, 'fetch()'], [/\beval\s*\(|\bnew\s+Function\b/, 'eval/new Function']]);

function checkVendor(errors) {
  const dir = path.join(ROOT, 'site-tools/vendor');
  for (const [name, sha] of Object.entries({ ...VENDOR, ...VENDOR_MODULES })) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) { errors.push(`vendor/${name}: missing`); continue; }
    const buf = fs.readFileSync(file);
    if (createHash('sha256').update(buf).digest('hex') !== sha) errors.push(`vendor/${name}: sha256 differs from the pinned hash`);
    const code = buf.toString('utf8');
    for (const [re, label] of VENDOR_FORBIDDEN) if (re.test(code)) errors.push(`vendor/${name}: forbidden ${label}`);
    for (const m of code.matchAll(/['"`](https?:)?\/\/[^'"`\s]+/g)) if (!/^['"`]http:\/\/www\.w3\.org\/2000\/svg$/.test(m[0])) errors.push(`vendor/${name}: absolute/external URL literal ${m[0]}`);   // the SVG XML-namespace identifier is not a request
  }
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (/\.m?js$/.test(f) && !(f in VENDOR) && !(f in VENDOR_MODULES)) errors.push(`vendor/${f}: not on the vendor allow-list`);
}

export function checkIsolation() {
  const errors = [];
  checkVendor(errors);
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
      if (path.dirname(target) === path.join(ROOT, 'site-tools/vendor')) {   // pinned + scanned by checkVendor; not walked as our own code
        if (!(path.basename(target) in VENDOR_MODULES)) errors.push(`${rel}: import of non-allow-listed vendor '${spec}'`);
        continue;
      }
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
