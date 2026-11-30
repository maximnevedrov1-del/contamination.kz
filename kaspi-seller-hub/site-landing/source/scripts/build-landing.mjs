#!/usr/bin/env node
/**
 * Builds the landing into ../ (site-landing/): ONE index.html with the CSS and JS inlined (no extra requests for them),
 * fonts as separate, content-hashed woff2 files in ../landing-fonts/ (cacheable for a year, preloaded) instead of base64
 * TTF inside the HTML. Run from site-landing/source:   node scripts/build-landing.mjs
 * Public files (og.png, logo.svg, robots.txt, llms.txt) are maintained directly in site-landing/.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(SRC, '..');
const DIST = path.join(SRC, 'dist');
fs.rmSync(DIST, { recursive: true, force: true });
execFileSync('npx', ['vite', 'build', '--base', './', '--outDir', DIST, '--emptyOutDir'], { cwd: SRC, stdio: 'inherit' });

let html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const fontsDir = path.join(OUT, 'landing-fonts');
fs.rmSync(fontsDir, { recursive: true, force: true });
fs.mkdirSync(fontsDir, { recursive: true });
const fonts = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.woff2'));
for (const f of fonts) fs.copyFileSync(path.join(DIST, 'assets', f), path.join(fontsDir, f));

const asset = (href) => fs.readFileSync(path.join(DIST, href.replace(/^\.\//, '')), 'utf8');
html = html.replace(/<link rel="stylesheet"[^>]*href="(\.\/assets\/[^"]+\.css)"[^>]*>/, (_, href) => {
  const css = asset(href).replace(/url\((['"]?)(?:\.\/|\/assets\/)?(manrope-[^'")]+\.woff2)\1\)/g, 'url($1./landing-fonts/$2$1)');
  return `<style>${css}</style>`;
});
html = html.replace(/<script type="module"[^>]*src="(\.\/assets\/[^"]+\.js)"[^>]*><\/script>/, (_, href) => `<script type="module">${asset(href).replace(/<\/script/gi, '<\\/script')}</script>`);
const critical = fonts.filter((f) => /manrope-(0|3)-/.test(f)); // regular + bold
html = html.replace('</title>', '</title>\n' + critical.map((f) => `    <link rel="preload" href="./landing-fonts/${f}" as="font" type="font/woff2" crossorigin />`).join('\n'));
if (/src="\.\/assets\/|href="\.\/assets\//.test(html)) throw new Error('unresolved ./assets reference left in index.html');
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.rmSync(DIST, { recursive: true, force: true });
console.log(`site-landing/index.html ${(html.length / 1024).toFixed(0)} KB; ${fonts.length} fonts in landing-fonts/ (${fonts.reduce((n, f) => n + fs.statSync(path.join(fontsDir, f)).size, 0) / 1024 | 0} KB)`);
