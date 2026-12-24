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
  ctx.setDefaultTimeout(8000);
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
  ok((await page.locator('ul.tools a').count()) === 30, `${lang}: hub lists 30 tools`);
  await page.click(`ul.tools a[href="${base}break-even/"]`);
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
  const sw = await page.locator(`header a[hreflang="${lang === 'kk' ? 'ru' : 'kk'}"]`).getAttribute('href');
  ok(sw === (lang === 'kk' ? '/tools/break-even/' : '/kk/tools/break-even/'), `${lang}: switch link ${sw}`);
  ok(requests.every((u) => u.startsWith(origin)), `${lang}: no external requests: ${requests.filter((u) => !u.startsWith(origin)).join(',')}`);
  ok(!requests.some((u) => /supabase|kaspi|telegram|api\./i.test(u)), `${lang}: no API hosts`);
  ok((await page.evaluate(() => window.__touched)).length === 0, `${lang}: private storage APIs touched: ${await page.evaluate(() => window.__touched.join(','))}`);
  ok(errors.length === 0, `${lang}: console/page errors: ${errors.join(' | ')}`);
  await ctx.close();
}
// ---- 20 tools (12 marketplace + 8 finance, Task 21B) x RU/KZ = 40 routes: render, calculate, citation + fee note, no storage/network side effects ----
const PDFLib = createRequire(import.meta.url)(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-tools/vendor/pdf-lib.min.js'));
const CASES = {
  'kaspi-profit': [{ price: '10000', qty: '10', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500', taxPct: '3' }, '22000'],
  'wb-profit': [{ price: '10000', unitCost: '6000', commissionPct: '15', logisticsPerUnit: '700', storagePerUnit: '50', acquiringPct: '1.5' }, '1600'],
  'ozon-profit': [{ price: '10000', unitCost: '6000', commissionPct: '12', logisticsPerUnit: '600', storagePerUnit: '40', acquiringPct: '1.5', taxPct: '3' }, '1710'],
  commission: [{ price: '10000', commissionPct: '12.5', extraPct: '1', fixedFee: '100' }, '8550'],
  delivery: [{ baseCost: '1500', sellerSharePct: '50', unitsPerShipment: '2', returnRatePct: '10', returnCost: '1000', price: '10000' }, '425'],
  'min-price': [{ unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500', targetMarginPct: '20' }, '9286'],
  discount: [{ price: '10000', discountPct: '10', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500', currentUnits: '100' }, '9000'],
  'ad-roas-acos': [{ adSpend: '50000', adRevenue: '400000', adOrders: '40', marginPct: '20' }, '8×'],
  'break-even': [{ fixedCosts: '100000', price: '10000', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500' }, '40'],
  'marketplace-compare': [{ unitCost: '6000', kaspiPrice: '10000', kaspiCommissionPct: '10', wbPrice: '10500', wbCommissionPct: '15', wbDelivery: '700' }, 'Kaspi.kz'],
  margin: [{ price: '10000', unitCost: '6000', targetMarginPct: '50' }, '40'],
  markup: [{ unitCost: '6000', markupPct: '25' }, '7500'],
  roi: [{ investment: '100000', income: '130000', months: '6' }, '30'],
  'kz-tax-load': [{ annualRevenue: '20000000', expenses: '12000000' }, ['Упрощённаядекларация', 'Оңайлатылғандекларация']],
  'working-capital': [{ cash: '100000', inventory: '500000', receivables: '100000', payables: '200000' }, '500000'],
  'inventory-turnover': [{ cogs: '1200000', openingInventory: '100000', closingInventory: '100000' }, '12'],
  'revenue-forecast': [{ baseRevenue: '1000000', growthPct: '10', periods: '3' }, '1331000'],
  'profit-planning': [{ targetProfit: '50000', fixedCosts: '100000', price: '10000', unitCost: '6000', commissionPct: '10' }, '50'],
  preorder: [{ units: '100', unitCost: '6000', prepayPct: '30', shippingTotal: '50000', otherTotal: '10000', price: '10000', commissionPct: '10', deliveryPerUnit: '500', sellThroughPct: '90' }, '105000'],
};
const SLUGS = [...Object.keys(CASES), 'pdf-merger'];
const mkPdf = async (sizes) => { const d = await PDFLib.PDFDocument.create(); for (const [w, h] of sizes) d.addPage([w, h]); return Buffer.from(await d.save()); };
let routes = 0;
for (const [lang, base] of [['ru', '/tools/'], ['kk', '/kk/tools/']]) {
  for (const slug of SLUGS) {
    const ctx = await browser.newContext({ acceptDownloads: true });
    ctx.setDefaultTimeout(8000);
    const page = await ctx.newPage();
    const reqs = [], errors = [];
    page.on('request', (r) => reqs.push({ url: r.url(), method: r.method(), body: r.postData() }));
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.addInitScript(() => {
      window.__touched = [];
      const trap = (obj, prop, label) => { try { Object.defineProperty(obj, prop, { configurable: true, get() { window.__touched.push(label); return undefined; } }); } catch {} };
      trap(window, 'indexedDB', 'indexedDB'); trap(window, 'localStorage', 'localStorage'); trap(window, 'sessionStorage', 'sessionStorage'); trap(window, 'chrome', 'chrome'); trap(navigator, 'serviceWorker', 'serviceWorker');
      for (const k of ['sendBeacon']) try { navigator[k] = () => { window.__touched.push(k); return false; }; } catch {}
    });
    const tag = `${lang}/${slug}`; if (process.env.E2E_VERBOSE) console.log('route', tag);
    const resp = await page.goto(`${origin}${base}${slug}/`);
    await page.waitForSelector('html[data-ready]');
    ok(resp.status() === 200, `${tag}: HTTP 200`);
    ok((await page.locator('html').getAttribute('lang')) === (lang === 'kk' ? 'kk' : 'ru'), `${tag}: html lang`);
    ok((await page.locator('h1').innerText()).trim().length > 3 && !/tools\.|shell\./.test(await page.locator('main').innerText()), `${tag}: title, no leaked i18n keys`);
    ok(/^\d{4}-\d{2}-\d{2}$/.test(await page.locator('footer.citation time').getAttribute('datetime')), `${tag}: citation date`);
    ok((await page.locator('footer.citation p').first().innerText()).length > 40, `${tag}: source footnote`);
    ok((await page.locator('footer.citation p').count()) === (slug === 'pdf-merger' || ['break-even', 'ad-roas-acos', 'margin', 'markup', 'roi', 'kz-tax-load', 'working-capital', 'inventory-turnover', 'revenue-forecast', 'profit-planning'].includes(slug) ? 2 : 3), `${tag}: fee note shown only for tools that use marketplace fees`);
    ok((await page.locator('a[data-cta]').getAttribute('href')) === (lang === 'kk' ? '/kk/' : '/'), `${tag}: CTA`);
    ok((await page.locator(`header a[hreflang="${lang === 'kk' ? 'ru' : 'kk'}"]`).getAttribute('href')) === `${lang === 'kk' ? '' : '/kk'}/tools/${slug}/`, `${tag}: language switch keeps tool`);
    if (slug !== 'pdf-merger') {
      const [vals, exp] = CASES[slug]; const expect = Array.isArray(exp) ? exp[lang === 'kk' ? 1 : 0] : exp;
      for (const [k, v] of Object.entries(vals)) await page.fill(`#f-${k}`, v);
      await page.click('button[type=submit]');
      const primary = (await page.locator('#result .row.primary').innerText()).replace(/[\s  ]/g, '');
      ok(primary.includes(expect), `${tag}: primary result has ${expect}; got ${JSON.stringify(primary)}`);
      ok((await page.locator('#result [role=alert]').count()) === 0, `${tag}: no alert on valid input`);
      await page.fill('#f-price' + '', '-1').catch(() => {});
      const firstField = Object.keys(vals)[0];
      await page.fill(`#f-${firstField}`, '-1'); await page.click('button[type=submit]');
      ok((await page.locator('#result [role=alert]').count()) === 1, `${tag}: invalid input shows alert`);
    } else {
      const dir = (await import('node:os')).tmpdir();
      const A = path.join(dir, 'a-waybill.pdf'), B = path.join(dir, 'b-waybill.pdf'), C = path.join(dir, 'c-waybill.pdf'), BAD = path.join(dir, 'not-a.pdf');
      fs.writeFileSync(A, await mkPdf([[200, 300], [210, 310]])); fs.writeFileSync(B, await mkPdf([[400, 500]])); fs.writeFileSync(C, await mkPdf([[300, 300]])); fs.writeFileSync(BAD, 'plain text pretending to be pdf');
      const before = reqs.length;
      ok(await page.locator('#pdf-merge').isDisabled(), `${tag}: merge disabled with no files`);
      await page.setInputFiles('#pdf-input', [A, B]);
      await page.waitForSelector('#pdf-list li .name');
      ok((await page.locator('#pdf-list li .name').count()) === 2 && !(await page.locator('#pdf-merge').isDisabled()), `${tag}: 2 files listed, merge enabled`);
      await page.setInputFiles('#pdf-input', [BAD]);
      await page.waitForSelector('#pdf-msg[role=alert]');
      ok((await page.locator('#pdf-list li .name').count()) === 2 && (await page.locator('#pdf-msg').innerText()).includes('not-a.pdf'), `${tag}: non-PDF rejected with its name`);
      await page.setInputFiles('#pdf-input', [C]);
      await page.waitForFunction(() => document.querySelectorAll('#pdf-list li .name').length === 3);
      await page.click('#pdf-list li:nth-child(3) button[data-op=up]');      // order → A, C, B
      await page.click('#pdf-list li:nth-child(1) button[data-op=down]');    // order → C, A, B
      await page.click('#pdf-merge');
      await page.waitForSelector('#pdf-download');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pdf-download')]);
      ok(dl.suggestedFilename() === 'merged.pdf', `${tag}: download name`);
      const out = await PDFLib.PDFDocument.load(fs.readFileSync(await dl.path()));
      const sizes = out.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
      ok(JSON.stringify(sizes) === JSON.stringify([[300, 300], [200, 300], [210, 310], [400, 500]]), `${tag}: merged order/pages ${JSON.stringify(sizes)}`);
      // privacy: selecting, reordering and merging produced ZERO network traffic
      ok(reqs.length === before, `${tag}: no requests while handling files (${reqs.slice(before).map((r) => r.url).join(',')})`);
      await page.click('#pdf-clear');
      ok((await page.locator('#pdf-download').count()) === 0 && (await page.locator('#pdf-merge').isDisabled()), `${tag}: clear drops result`);
    }
    ok(reqs.every((r) => r.url.startsWith(origin) || r.url.startsWith('blob:')), `${tag}: only same-origin/blob requests: ${reqs.filter((r) => !r.url.startsWith(origin) && !r.url.startsWith('blob:')).map((r) => r.url).join(',')}`);
    ok(reqs.every((r) => r.method === 'GET' && !r.body), `${tag}: every request is a bodyless GET`);
    ok((await page.evaluate(() => window.__touched)).length === 0, `${tag}: private storage / beacon touched: ${await page.evaluate(() => window.__touched.join(','))}`);
    ok(errors.length === 0, `${tag}: console/page errors: ${errors.join(' | ')}`);
    routes++;
    await ctx.close();
  }
}
ok(routes === 40, `40 routes verified (got ${routes})`);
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
