#!/usr/bin/env node
/**
 * SaudaPulse Tools — build of the public, registration-free tool pages.
 *
 *   node tools/build-tools.mjs      → dist/tools-site/{tools,kk/tools}/…  (+ _headers)
 *
 * Runs tools/check-tools-isolation.mjs first and refuses to build if it fails.
 * Copies only: site-tools/{core,locales} and the pure shared modules the adapter reaches
 * (analytics-core, utils, finance). Nothing else from shared/ is ever copied.
 * Does not deploy anything.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkIsolation } from './check-tools-isolation.mjs';
import { TOOLS } from '../site-tools/core/calc-adapter.js';
import { LANGS } from '../site-tools/core/i18n.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'tools-site');
const iso = checkIsolation();
if (!iso.ok) { console.error('ISOLATION FAILED:\n' + iso.errors.join('\n')); process.exit(1); }

fs.rmSync(OUT, { recursive: true, force: true });
const w = (p, s) => { fs.mkdirSync(path.dirname(path.join(OUT, p)), { recursive: true }); fs.writeFileSync(path.join(OUT, p), s); };
const cp = (from, to, rewrite) => { let s = fs.readFileSync(path.join(ROOT, from), 'utf8'); if (rewrite) s = rewrite(s); w(to, s); };

// assets (RU tree owns them; KZ pages reference the same absolute paths)
for (const f of fs.readdirSync(path.join(ROOT, 'site-tools/core'))) cp(`site-tools/core/${f}`, `tools/_core/${f}`, (s) => s.replaceAll("'../../shared/", "'../_shared/").replaceAll("'../vendor/", "'../_vendor/"));
for (const f of iso.sharedModules) cp(`shared/${f}`, `tools/_shared/${f}`);
for (const f of fs.readdirSync(path.join(ROOT, 'site-tools/vendor'))) cp(`site-tools/vendor/${f}`, `tools/_vendor/${f}`);
for (const l of Object.keys(LANGS)) cp(`site-tools/locales/${l}.json`, `tools/locales/${l}.json`);

const page = (lang, slug, title) => `<!doctype html>
<html lang="${LANGS[lang].htmlLang}" data-lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer"><title>${title}</title>
${Object.keys(LANGS).map((l) => `<link rel="alternate" hreflang="${l}" href="${LANGS[l].prefix}/tools/${slug ? slug + '/' : ''}">`).join('\n')}
<link rel="stylesheet" href="/tools/_core/tools.css"></head>
<body data-tool="${slug}"><div id="app"></div><noscript><p>JavaScript</p></noscript>${slug === 'pdf-merger' ? '<script src="/tools/_vendor/pdf-lib.min.js"></script>' : ''}<script type="module" src="/tools/_core/boot.js"></script></body></html>
`;
for (const lang of Object.keys(LANGS)) {
  w(`${LANGS[lang].prefix.slice(1)}/tools/index.html`.replace(/^\//, ''), page(lang, '', 'SaudaPulse'));
  for (const t of TOOLS) w(`${LANGS[lang].prefix.slice(1)}/tools/${t.slug}/index.html`.replace(/^\//, ''), page(lang, t.slug, 'SaudaPulse'));
}
w('_headers', `/tools/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()\n/kk/tools/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()\n`);
console.log(`built ${OUT} (${TOOLS.length} tool(s) × ${Object.keys(LANGS).length} languages)`);
