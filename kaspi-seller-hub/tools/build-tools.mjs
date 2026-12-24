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
import { LANGS, TRUST_LANGS, makeT } from '../site-tools/core/i18n.js';
import { renderHub, renderToolPage, toolsHref, trustHref } from '../site-tools/core/shell.js';
import { metaTags, ldJson, toolJsonLd, hubJsonLd, pageJsonLd, sitemapXml } from './lib/seo.mjs';
import { loadTrust } from './lib/trust.mjs';
import { renderTrust } from './lib/trust-page.mjs';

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

const DICT = Object.fromEntries(Object.keys(LANGS).map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, `site-tools/locales/${l}.json`), 'utf8'))]));
const T = Object.fromEntries(Object.keys(LANGS).map((l) => [l, makeT(l, DICT[l], DICT.ru)]));
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'";
const pathsFor = (slug) => Object.fromEntries(Object.keys(LANGS).map((l) => [l, toolsHref(l, slug)]));
const trustPaths = Object.fromEntries(TRUST_LANGS.map((l) => [l, trustHref(l)]));
const LASTMOD = TOOLS.map((t) => t.source.updated).sort().at(-1);

/** One page. `body` is the pre-rendered static HTML (same renderer the browser runs), `ld` the JSON-LD object. */
const page = ({ lang, slug, title, description, paths, body, ld, script = true }) => `<!doctype html>
<html lang="${LANGS[lang].htmlLang}" data-lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="no-referrer">
${metaTags({ lang, title, description, paths })}
<script type="application/ld+json">${ldJson(ld)}</script>
<link rel="stylesheet" href="/tools/_core/tools.css"></head>
<body data-tool="${slug}"><div id="app">${body}</div><noscript><p>JavaScript</p></noscript>${slug === 'pdf-merger' ? '<script src="/tools/_vendor/pdf-lib.min.js"></script>' : ''}${script ? '<script type="module" src="/tools/_core/boot.js"></script>' : ''}</body>
</html>
`;
const siteName = (l) => T[l]('meta.siteName');
const sitemapEntries = [];
for (const lang of Object.keys(LANGS)) {
  const t = T[lang];
  const hubPaths = pathsFor('');
  w(`${LANGS[lang].prefix.slice(1)}/tools/index.html`.replace(/^\//, ''), page({ lang, slug: '', title: `${t('shell.hubTitle')} — ${siteName(lang)}`, description: t('shell.hubLead'), paths: hubPaths,
    body: renderHub(TOOLS, lang, t),
    ld: hubJsonLd({ lang, name: t('shell.hubTitle'), description: t('shell.hubLead'), paths: hubPaths, siteName: siteName(lang), items: TOOLS.map((x) => ({ name: t(`tools.${x.id}.title`), path: toolsHref(lang, x.slug) })) }) }));
  for (const tool of TOOLS) {
    const paths = pathsFor(tool.slug);
    const name = t(`tools.${tool.id}.title`);
    const description = t(`tools.${tool.id}.lead`);
    w(`${LANGS[lang].prefix.slice(1)}/tools/${tool.slug}/index.html`.replace(/^\//, ''), page({ lang, slug: tool.slug, title: `${name} — ${siteName(lang)}`, description, paths,
      body: renderToolPage(tool, lang, t),
      ld: toolJsonLd({ lang, name, description, paths, dateModified: tool.source.updated, siteName: siteName(lang), hubName: t('shell.hubTitle') }) }));
  }
}
sitemapEntries.push({ paths: pathsFor(''), lastmod: LASTMOD }, ...TOOLS.map((tool) => ({ paths: pathsFor(tool.slug), lastmod: tool.source.updated })), { paths: trustPaths, lastmod: LASTMOD });

// Trust Center: curated wording joined with registry evidence; the build fails if a claim does not match the registries.
const trust = loadTrust({ claimsPath: path.join(ROOT, 'site-tools/trust/claims.json'), dataFlowPath: path.join(ROOT, '../docs/transformation/DATA-FLOW-REGISTRY.md'), testPath: path.join(ROOT, '../docs/transformation/TEST-REGISTRY.md'), repoRoot: path.join(ROOT, '..') });
for (const lang of TRUST_LANGS) {
  const t = T[lang];
  const name = trust.ui.title[lang];
  w(`${LANGS[lang].prefix.slice(1)}/trust/index.html`.replace(/^\//, ''), page({ lang, slug: 'trust', title: `${name} — ${siteName(lang)}`, description: trust.ui.lead[lang], paths: trustPaths,
    body: renderTrust(trust, lang, t), script: false,
    ld: pageJsonLd({ lang, name, description: trust.ui.lead[lang], paths: trustPaths, dateModified: LASTMOD, siteName: siteName(lang) }) }));
}
w('sitemap-tools.xml', sitemapXml(sitemapEntries));
const HDR = '  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()\n';
// Caching: unversioned files get short browser caching (a new release is visible within minutes); pinned vendor libraries a day.
const CACHE = { '/tools/_core/*': 600, '/tools/_shared/*': 600, '/tools/locales/*': 600, '/tools/_vendor/*': 86400 };
w('_headers', [...Object.values(LANGS).map((l) => `${l.prefix}/tools/*`), ...TRUST_LANGS.map((l) => `${LANGS[l].prefix}/trust/*`)].map((p) => `${p}\n${HDR}`).join('') + Object.entries(CACHE).map(([p, s]) => `${p}\n  Cache-Control: public, max-age=${s}\n`).join(''));
console.log(`built ${OUT} (${TOOLS.length} tool(s) × ${Object.keys(LANGS).length} languages)`);
