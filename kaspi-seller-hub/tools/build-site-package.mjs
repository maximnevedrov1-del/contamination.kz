#!/usr/bin/env node
/**
 * SaudaPulse — one folder with the whole saudapulse.kz site, ready to upload
 * (Cloudflare Pages «Upload assets», or any static host).
 *
 *   node tools/build-app.mjs && node tools/build-site-package.mjs
 *   → dist/site-package/
 *        landing = site-landing/ (the Manus landing, one self-contained index.html, RU/KK switch inside),
 *        /offer, /privacy, /legal and their styles from the previous site (dist/site, else site-deploy/),
 *        /app (phone app), /install-button.js on every page, /captcha, /kk → /?lang=kk,
 *        _headers (security headers, Cloudflare Pages)
 *   /tools, /kk/tools, /trust, /kk/trust, sitemap-tools.xml and their _headers are included (the landing links to them; run
 *        `node tools/build-tools.mjs` first, or this script runs it). `--no-tools` leaves them out.
 */
import { LANGS } from '../site-tools/core/i18n.js';
import { ORIGIN, abs } from './lib/seo.mjs';
import { LANDING_LANGS, landingPath, loadCopy, renderLandingPage, homeAlternates, llmsBlock } from './lib/landing-pages.mjs';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'site-package');
const need = (p) => {
  if (!fs.existsSync(path.join(ROOT, p))) {
    console.error(`missing ${p}`);
    process.exit(1);
  }
};
need('site-landing/index.html');
need('dist/app-site/app/index.html');
const BASE = fs.existsSync(path.join(ROOT, 'dist/site/offer/index.html')) ? 'dist/site' : 'site-deploy';
need(`${BASE}/offer/index.html`);

fs.rmSync(OUT, { recursive: true, force: true });
// legal pages + their shared styles/assets from the previous site
fs.mkdirSync(OUT, { recursive: true });
for (const keep of ['offer', 'privacy', 'legal', 'assets', 'styles.css', '404.html', 'open.html', 'app.js']) {
  const from = path.join(ROOT, BASE, keep);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(OUT, keep), { recursive: true });
}
fs.rmSync(path.join(OUT, 'assets', 'install-button.js'), { force: true });
// the landing itself (Manus): index.html, og image, logo, robots, llms.txt
for (const f of fs.readdirSync(path.join(ROOT, 'site-landing'))) {
  if (f === 'source' || f === 'seo') continue; // editable Vite sources / SEO page copy (rendered by tools/lib/landing-pages.mjs), not served
  fs.cpSync(path.join(ROOT, 'site-landing', f), path.join(OUT, f), { recursive: true });
}
// the old Kazakh page address keeps working: the landing switches language itself
fs.mkdirSync(path.join(OUT, 'kk'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'kk', 'index.html'), '<!doctype html><meta charset="utf-8"><title>SaudaPulse</title><meta http-equiv="refresh" content="0; url=/?lang=kk"><link rel="canonical" href="https://saudapulse.kz/?lang=kk"><a href="/?lang=kk">SaudaPulse</a>\n');
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url><loc>https://saudapulse.kz/</loc><xhtml:link rel="alternate" hreflang="ru-KZ" href="https://saudapulse.kz/"/><xhtml:link rel="alternate" hreflang="kk-KZ" href="https://saudapulse.kz/?lang=kk"/><xhtml:link rel="alternate" hreflang="x-default" href="https://saudapulse.kz/"/></url>
  <url><loc>https://saudapulse.kz/?lang=kk</loc><xhtml:link rel="alternate" hreflang="ru-KZ" href="https://saudapulse.kz/"/><xhtml:link rel="alternate" hreflang="kk-KZ" href="https://saudapulse.kz/?lang=kk"/><xhtml:link rel="alternate" hreflang="x-default" href="https://saudapulse.kz/"/></url>
  <url><loc>https://saudapulse.kz/offer</loc></url>
  <url><loc>https://saudapulse.kz/privacy</loc></url>
</urlset>
`);
fs.cpSync(path.join(ROOT, 'dist/app-site/app'), path.join(OUT, 'app'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'site-widgets/install-button.js'), path.join(OUT, 'install-button.js'));
fs.mkdirSync(path.join(OUT, 'captcha'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'billing/captcha/index.html'), path.join(OUT, 'captcha/index.html'));

const storeUrl = (process.argv.find((a) => a.startsWith('--store-url=')) || '').split('=').slice(1).join('=');
const tag = `<script src="/install-button.js" defer${storeUrl ? ` data-store-url="${storeUrl.replace(/"/g, '')}"` : ''}></script>\n`;
let pages = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    const rel = path.relative(OUT, p).split(path.sep).join('/');
    if (e.isDirectory()) {
      if (!['app', 'captcha', 'legal', 'assets', 'kk'].includes(rel)) walk(p);
    } else if (e.name.endsWith('.html')) {
      let s = fs.readFileSync(p, 'utf8');
      if (s.includes('install-button.js') || !s.includes('</body>')) continue;
      const i = s.lastIndexOf('</body>');
      fs.writeFileSync(p, s.slice(0, i) + tag + s.slice(i));
      pages++;
    }
  }
};
walk(OUT);

// opt-in: public tools + Trust Center from dist/tools-site (copied AFTER the install-button pass: those pages stay script-free)
const withTools = !process.argv.includes('--no-tools');
if (withTools) {
  const T = path.join(ROOT, 'dist', 'tools-site');
  execFileSync('node', [path.join(ROOT, 'tools/build-tools.mjs')], { cwd: ROOT, stdio: 'ignore' }); // always fresh
  const toolDirs = ['tools', ...Object.values(LANGS).filter((l) => l.prefix).map((l) => `${l.prefix.slice(1)}/tools`), 'trust', 'kk/trust'];
  for (const d of toolDirs) fs.cpSync(path.join(T, d), path.join(OUT, d), { recursive: true });
  fs.copyFileSync(path.join(T, 'sitemap-tools.xml'), path.join(OUT, 'sitemap-tools.xml'));

  // Localized entry pages (/en/ … /fr/), home-page hreflang for them, sitemap and llms.txt blocks (same opt-in as the tools: D-064).
  const copy = Object.fromEntries(LANDING_LANGS.map((l) => [l, loadCopy(ROOT, l)]));
  for (const l of LANDING_LANGS) {
    fs.mkdirSync(path.join(OUT, l), { recursive: true });
    fs.writeFileSync(path.join(OUT, l, 'index.html'), renderLandingPage(l, copy[l]));
  }
  const alts = homeAlternates();
  const altXml = alts.map(([h, u]) => `<xhtml:link rel="alternate" hreflang="${h}" href="${u}"/>`).join('');
  const altHtml = alts.map(([h, u]) => `    <link rel="alternate" hreflang="${h}" href="${u}" />`).join('\n');
  const indexPath = path.join(OUT, 'index.html');
  let home = fs.readFileSync(indexPath, 'utf8');
  const hreflangRe = /(?:[ \t]*<link rel="alternate" hreflang="[^"]+" href="[^"]+" \/>\r?\n)+/;
  if (!hreflangRe.test(home)) throw new Error('home page: hreflang block not found');
  fs.writeFileSync(indexPath, home.replace(hreflangRe, altHtml + '\n'));
  const urls = [`${ORIGIN}/`, `${ORIGIN}/?lang=kk`, ...LANDING_LANGS.map((l) => abs(landingPath(l)))];
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.map((u) => `  <url><loc>${u.replace(/&/g, '&amp;')}</loc>${altXml}</url>`).join('\n')}
  <url><loc>${ORIGIN}/offer</loc></url>
  <url><loc>${ORIGIN}/privacy</loc></url>
</urlset>
`);
  fs.appendFileSync(path.join(OUT, 'llms.txt'), '\n' + LANDING_LANGS.map((l) => llmsBlock(l, copy[l])).join('\n'));
}

fs.writeFileSync(
  path.join(OUT, '_headers'),
  `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(), microphone=(), payment=()

/app/*
  Content-Security-Policy: frame-ancestors 'self' https://web.telegram.org https://webk.telegram.org https://webz.telegram.org
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=()

/assets/*
  Cache-Control: public, max-age=86400

/landing-fonts/*
  Cache-Control: public, max-age=31536000, immutable

/app/sw.js
  Cache-Control: no-cache

/app/index.html
  Cache-Control: no-cache
` + (withTools ? '\n' + fs.readFileSync(path.join(ROOT, 'dist/tools-site/_headers'), 'utf8') : ''),
);
console.log(`dist/site-package (legal pages from ${BASE}): Manus landing + /app + /captcha, «Установить» on ${pages} pages${withTools ? ', + /tools /trust' : ''}${storeUrl ? '' : ' (no store link yet: desktop button goes to «Как подключить»)'}`);
