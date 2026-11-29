// Browser smoke for the public tools: RU + KZ render without auth; no private-storage access; no external requests.
//   node tools/build-tools.mjs && node tests/e2e/site-tools.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist/tools-site');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !fs.existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(0);
const origin = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('FAIL', m)); };
const browser = await chromium.launch();
for (const [lang, base, calc, unitsLabel] of [['ru', '/tools/', 'Рассчитать', 'Нужно продать'], ['kk', '/kk/tools/', 'Есептеу', 'Сату керек']]) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const requests = [], errors = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // Tripwires: any touch of private storage APIs is recorded.
  await page.addInitScript(() => {
    window.__touched = [];
    const trap = (obj, prop, label) => { try { Object.defineProperty(obj, prop, { configurable: true, get() { window.__touched.push(label); return undefined; } }); } catch {} };
    trap(window, 'indexedDB', 'indexedDB'); trap(window, 'localStorage', 'localStorage'); trap(window, 'sessionStorage', 'sessionStorage'); trap(window, 'chrome', 'chrome');
    trap(navigator, 'serviceWorker', 'serviceWorker');
  });
  await page.goto(`${origin}${base}`);
  await page.waitForSelector('html[data-ready]');
  ok((await page.locator('html').getAttribute('lang')) === (lang === 'kk' ? 'kk' : 'ru'), `${lang}: html lang`);
  ok((await page.locator('ul.tools a').count()) >= 1, `${lang}: hub lists tools`);
  await page.click('ul.tools a');
  await page.waitForSelector('html[data-ready]');
  ok(page.url().includes(`${base}break-even/`), `${lang}: navigated to tool`);
  ok(await page.locator('#tool-form input').count() === 6, `${lang}: 6 inputs`);
  ok((await page.locator('button[type=submit]').innerText()) === calc, `${lang}: button label`);
  ok((await page.locator('a[data-cta]').getAttribute('href')) === (lang === 'kk' ? '/kk/' : '/'), `${lang}: CTA target`);
  ok((await page.locator('footer.citation time').getAttribute('datetime')) === '2026-11-29', `${lang}: citation date`);
  await page.fill('#f-fixedCosts', '100 000'); await page.fill('#f-price', '10000'); await page.fill('#f-unitCost', '6000');
  await page.fill('#f-commissionPct', '10'); await page.fill('#f-deliveryPerUnit', '500');
  await page.click('button[type=submit]');
  const res = await page.locator('#result').innerText();
  ok(res.includes(unitsLabel) && /\b40\b/.test(res) && /400\s?000/.test(res.replace(/ /g, ' ')), `${lang}: result shows 40 units / 400 000 — got ${JSON.stringify(res)}`);
  await page.fill('#f-price', '-5'); await page.click('button[type=submit]');
  ok((await page.locator('#result [role=alert]').count()) === 1, `${lang}: invalid input shows alert`);
  // language switch keeps the tool
  const sw = await page.locator('header a[hreflang]').getAttribute('href');
  ok(sw === (lang === 'kk' ? '/tools/break-even/' : '/kk/tools/break-even/'), `${lang}: switch link ${sw}`);
  ok(requests.every((u) => u.startsWith(origin)), `${lang}: no external requests: ${requests.filter((u) => !u.startsWith(origin)).join(',')}`);
  ok(!requests.some((u) => /supabase|kaspi|telegram|api\./i.test(u)), `${lang}: no API hosts`);
  ok((await page.evaluate(() => window.__touched)).length === 0, `${lang}: private storage APIs touched: ${await page.evaluate(() => window.__touched.join(','))}`);
  ok(errors.length === 0, `${lang}: console/page errors: ${errors.join(' | ')}`);
  await ctx.close();
}
// CSP is enforced: an inline script must not run.
{
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${origin}/tools/`); await page.waitForSelector('html[data-ready]');
  const ran = await page.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__x=1'; document.head.appendChild(s); return window.__x === 1; });
  ok(ran === false, 'CSP blocks inline script');
}
await browser.close(); server.close();
console.log(`site-tools e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
