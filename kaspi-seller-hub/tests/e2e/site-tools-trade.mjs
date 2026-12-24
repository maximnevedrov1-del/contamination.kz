// Browser e2e for the 10 public trade-operations tools (Task 22), RU + KZ, against the built dist/tools-site:
// render, real flows (barcode / tags / QR / NKT / Excel validator / dedupe / procurement / templates / ABC), print-ready output (PDF page count + size),
// and the privacy invariant: uploaded files never leave the tab (no request after selection; a canary string from the file appears in no request).
//   node tools/build-tools.mjs && node tests/e2e/site-tools-trade.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { readXlsx } from '../../site-tools/core/trade-sheet-io.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const DIST = path.join(ROOT, 'dist/tools-site');
const EVID = process.env.EVIDENCE_DIR || path.resolve(ROOT, '../docs/transformation/evidence');
const PDFLib = createRequire(import.meta.url)(path.join(ROOT, 'site-tools/vendor/pdf-lib.min.js'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !fs.existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(0);
const origin = `http://127.0.0.1:${server.address().port}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trade-e2e-'));
fs.mkdirSync(EVID, { recursive: true });

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('FAIL', m)); };
const browser = await chromium.launch();
const CANARY = `CANARY-${Math.random().toString(36).slice(2, 10)}`;
const wr = (name, text) => { const f = path.join(TMP, name); fs.writeFileSync(f, text); return f; };
const FIXTURE = path.join(ROOT, 'tests/fixtures/trade/products-openpyxl.xlsx');
const read = (p) => fs.readFileSync(p);

async function open(lang, slug, { width = 1100 } = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const reqs = [], errors = [];
  page.on('request', (r) => reqs.push({ url: r.url(), method: r.method(), body: r.postData() }));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => {
    window.__touched = []; window.__printed = 0;
    const trap = (obj, prop, label) => { try { Object.defineProperty(obj, prop, { configurable: true, get() { window.__touched.push(label); return undefined; } }); } catch {} };
    trap(window, 'indexedDB', 'indexedDB'); trap(window, 'localStorage', 'localStorage'); trap(window, 'sessionStorage', 'sessionStorage'); trap(window, 'chrome', 'chrome'); trap(navigator, 'serviceWorker', 'serviceWorker');
    try { navigator.sendBeacon = () => { window.__touched.push('sendBeacon'); return false; }; } catch {}
    window.print = () => { window.__printed++; };   // headless: record the call, no dialog; afterprint never fires so the injected @page rule stays for page.pdf()
  });
  const base = lang === 'kk' ? '/kk/tools/' : '/tools/';
  const resp = await page.goto(`${origin}${base}${slug}/`);
  await page.waitForSelector('html[data-ready]');
  return { ctx, page, reqs, errors, status: resp.status() };
}
const close = async (h, tag, { expectRequests = null } = {}) => {
  ok(h.reqs.every((r) => r.url.startsWith(origin) || r.url.startsWith('blob:')), `${tag}: only same-origin/blob requests: ${h.reqs.filter((r) => !r.url.startsWith(origin) && !r.url.startsWith('blob:')).map((r) => r.url)}`);
  ok(h.reqs.every((r) => r.method === 'GET' && !r.body), `${tag}: every request is a bodyless GET`);
  ok(!h.reqs.some((r) => (r.url + (r.body || '')).includes(CANARY)), `${tag}: canary from the uploaded file appears in no request`);
  ok((await h.page.evaluate(() => window.__touched)).length === 0, `${tag}: storage/serviceWorker/beacon touched: ${await h.page.evaluate(() => window.__touched.join(','))}`);
  ok(h.errors.length === 0, `${tag}: console/page errors: ${h.errors.join(' | ')}`);
  await h.ctx.close();
};
const dl = async (page, selector) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(selector)]); return { name: d.suggestedFilename(), bytes: read(await d.path()) }; };
const text = (page, sel) => page.locator(sel).innerText();
// NOTE: Chromium honours the CSS @page size only on the FIRST page.pdf() call after the print state changed; call it once per state and reuse the bytes.
let lastPdf = null;
const pdfInfo = async (page) => { lastPdf = await page.pdf({ preferCSSPageSize: true, printBackground: true }); const d = await PDFLib.PDFDocument.load(lastPdf); return d.getPages().map((p) => [p.getWidth(), p.getHeight()]); };
const mm = (v) => (v * 72) / 25.4;
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

const SLUGS = ['barcode-generator', 'price-tag-generator', 'qr-generator', 'nkt-helper', 'excel-validator', 'duplicate-remover', 'procurement-calculator', 'warehouse-template', 'expense-template', 'assortment-abc'];

for (const [lang, base] of [['ru', '/tools/'], ['kk', '/kk/tools/']]) {
  // ---------- hub + every route renders ----------
  for (const slug of SLUGS) {
    const tag = `${lang}/${slug}`, h = await open(lang, slug), { page } = h;
    ok(h.status === 200, `${tag}: HTTP 200`);
    ok((await page.locator('html').getAttribute('lang')) === (lang === 'kk' ? 'kk' : 'ru'), `${tag}: html lang`);
    ok((await text(page, 'h1')).trim().length > 5 && !/tools\.|shell\.|trade\./.test(await text(page, 'main')), `${tag}: title, no leaked i18n keys`);
    ok(/^\d{4}-\d{2}-\d{2}$/.test(await page.locator('footer.citation time').getAttribute('datetime')), `${tag}: citation date`);
    ok((await page.locator('footer.citation p').first().innerText()).length > 60, `${tag}: source footnote`);
    ok((await page.locator('a[data-cta]').getAttribute('href')) === (lang === 'kk' ? '/kk/' : '/'), `${tag}: CTA`);
    ok((await page.locator(`header a[hreflang="${lang === 'kk' ? 'ru' : 'kk'}"]`).getAttribute('href')) === `${lang === 'kk' ? '' : '/kk'}/tools/${slug}/`, `${tag}: language switch keeps the tool`);
    ok((await page.locator('.privacy').innerText()).length > 30, `${tag}: privacy line`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: no horizontal overflow (desktop)`);
    await close(h, tag);
  }
  {
    const h = await open(lang, ''); // hub
    ok((await h.page.locator('ul.tools a').count()) === 30, `${lang}: hub lists 30 tools`);
    for (const s of SLUGS) ok((await h.page.locator(`ul.tools a[href="${base}${s}/"]`).count()) === 1, `${lang}: hub links ${s}`);
    await close(h, `${lang}/hub`);
  }

  // ---------- 1. barcode generator ----------
  {
    const tag = `${lang}/barcode`, h = await open(lang, 'barcode-generator'), { page } = h;
    await page.fill('#ti-text', '4006381333931\n400638133393\nSKU-77\n4006381333932\nҚазақ');
    await page.click('#bc-make');
    ok((await page.locator('.bc-item').count()) === 3, `${tag}: 3 valid barcodes`);
    const msg = await text(page, '#bc-msg');
    ok(msg.includes('4006381333932') && msg.includes('Қазақ'), `${tag}: invalid lines named in the message: ${msg}`);
    ok((await page.locator('.bc-item svg').count()) === 3 && (await page.locator('.bc-item figcaption').first().innerText()).includes('EAN13'), `${tag}: svg + caption`);
    ok(await page.evaluate(() => [...document.querySelectorAll('.bc-item svg')].every((s) => !s.hasAttribute('style') && s.querySelector('path'))), `${tag}: svg has no inline style`);
    if (lang === 'ru') await page.locator('#bc-out').screenshot({ path: path.join(EVID, 'stage22-barcode.png') });
    const d = await dl(page, '.bc-item:nth-child(1) button[data-dl]');
    ok(d.name === 'barcode-4006381333931.svg' && d.bytes.toString().startsWith('<svg') && d.bytes.toString().includes('4006381333931'), `${tag}: SVG download ${d.name}`);
    if (lang === 'ru') fs.writeFileSync(path.join(EVID, 'stage22-barcode-ean13.svg'), d.bytes);
    await page.click('#bc-print'); ok((await page.evaluate(() => window.__printed)) === 1, `${tag}: print called`);
    await page.emulateMedia({ media: 'print' });
    ok(!(await page.locator('header.top').isVisible()) && (await page.locator('#bc-out').isVisible()) && !(await page.locator('footer.citation').isVisible()), `${tag}: print media hides page chrome, keeps barcodes`);
    await page.emulateMedia({ media: 'screen' });
    const f = wr('codes.csv', 'code;name\r\n4870000000012;a\r\n96385074;b\r\n'); const before = h.reqs.length;
    await page.setInputFiles('#ti-file', f); await page.waitForFunction(() => document.querySelector('#ti-msg')?.textContent.length > 0);
    await page.click('#bc-make');   // first column incl. header "code" → Code 128 for the header word, EAN-13 + EAN-8 for the rest
    ok((await page.locator('.bc-item').count()) === 3 && h.reqs.length === before, `${tag}: file import, no request`);
    await page.fill('#ti-text', ''); await page.click('#bc-make');
    await close(h, tag);
  }

  // ---------- 2. price tags + print-ready PDF ----------
  {
    const tag = `${lang}/tags`, h = await open(lang, 'price-tag-generator'), { page } = h;
    await page.fill('#ti-text', 'Футболка белая M;4500;4006381333931;3\nЧехол для телефона;1 200;;2\n<b>XSS</b> "кавычки";99,5;96385074;1\n;5;;\nПлохой;abc;;');
    await page.selectOption('#tg-preset', '58x40'); await page.click('#tg-make');
    ok((await page.locator('.tag').count()) === 6, `${tag}: 6 tags (3+2+1 copies)`);
    const m = await text(page, '#tg-msg'); ok(/[56]/.test(m) && m.split('\n').length >= 2, `${tag}: row errors reported: ${m}`);
    ok((await page.locator('.tag-bc svg').count()) === 4 && (await page.locator('.tag b').count()) === 0 && (await page.locator('.tag-name').nth(5).innerText()).includes('<b>XSS</b>'), `${tag}: barcode on 4 tags; markup in a name stays text`);
    ok((await page.locator('.tag-price').first().innerText()).replace(/\s/g, '').includes('4500'), `${tag}: price formatted`);
    if (lang === 'ru') await page.locator('#tg-out').screenshot({ path: path.join(EVID, 'stage22-pricetags-58x40.png') });
    await page.click('#tg-print'); ok((await page.evaluate(() => window.__printed)) === 1, `${tag}: print called`);
    ok(await page.evaluate(() => [...document.styleSheets].some((s) => [...s.cssRules].some((r) => r.cssText.includes('58mm 40mm')))), `${tag}: @page rule injected via CSSOM (CSP-safe)`);
    const fits = () => page.evaluate(() => [...document.querySelectorAll('.tag')].every((tg) => { const n = tg.querySelector('.tag-name').getBoundingClientRect(), pr = tg.querySelector('.tag-price').getBoundingClientRect(), b = tg.getBoundingClientRect(); const bc = tg.querySelector('.tag-bc svg')?.getBoundingClientRect(); return tg.scrollHeight <= tg.clientHeight + 1 && tg.scrollWidth <= tg.clientWidth + 1 && n.height > 4 && n.top >= b.top - 1 && pr.bottom <= b.bottom + 1 && (!bc || (bc.bottom <= b.bottom + 1 && bc.left >= b.left - 1 && bc.right <= b.right + 1)); }));
    ok(await fits(), `${tag}: 58x40 every tag shows name + price + barcode inside its label (no clipping)`);
    await page.emulateMedia({ media: 'print' });
    let pages = await pdfInfo(page);
    ok(pages.length === 6 && pages.every(([w, hh]) => near(w, mm(58)) && near(hh, mm(40))), `${tag}: PDF = 6 pages of 58×40 mm, got ${JSON.stringify(pages.map((p) => p.map((x) => +(x / 72 * 25.4).toFixed(1))))}`);
    await page.emulateMedia({ media: 'screen' });
    for (const [preset, count, w, hh, expectPages] of [['100x70', 2, 100, 70, 2], ['60x40', 3, 60, 40, 3]]) {
      await page.selectOption('#tg-preset', preset); await page.fill('#ti-text', `Товар;1000;4006381333931;${count}`); await page.click('#tg-make'); await page.click('#tg-print'); await page.emulateMedia({ media: 'print' });
      ok(await fits(), `${tag}: ${preset} content fits the label`);
      pages = await pdfInfo(page); ok(pages.length === expectPages && pages.every(([pw, ph]) => near(pw, mm(w)) && near(ph, mm(hh))), `${tag}: ${preset} → ${expectPages} pages ${w}×${hh} mm (got ${JSON.stringify(pages.map((p) => p.map((x) => Math.round(x))))})`);
      await page.emulateMedia({ media: 'screen' });
    }
    await page.selectOption('#tg-preset', 'a4-3x8'); await page.fill('#ti-text', 'Товар на A4;1000;4006381333931;30'); await page.click('#tg-make');
    if (lang === 'ru') await page.locator('#tg-out').screenshot({ path: path.join(EVID, 'stage22-pricetags-a4.png') });
    ok(await fits(), `${tag}: a4-3x8 content fits the label`);
    await page.click('#tg-print'); await page.emulateMedia({ media: 'print' });
    pages = await pdfInfo(page); ok(pages.length === 2 && pages.every(([pw, ph]) => near(pw, mm(210)) && near(ph, mm(297))), `${tag}: A4 sheet: 30 labels → 2 A4 pages (got ${JSON.stringify(pages.map((p) => p.map((x) => Math.round(x))))})`);
    if (lang === 'ru') fs.writeFileSync(path.join(EVID, 'stage22-pricetags-a4.pdf'), lastPdf);
    await page.emulateMedia({ media: 'screen' });
    await page.fill('#ti-text', 'X;1;;100\nY;1;;100\nZ;1;;100\nW;1;;100\nV;1;;100\nU;1;;1'); await page.click('#tg-make');
    ok((await page.locator('#tg-msg.error').count()) === 1 && (await page.locator('.tag').count()) === 0, `${tag}: more than 500 tags refused`);
    await close(h, tag);
  }

  // ---------- 3. QR ----------
  {
    const tag = `${lang}/qr`, h = await open(lang, 'qr-generator'), { page } = h;
    ok((await page.locator('#qr-out svg').count()) === 0 && (await page.locator('#qr-svg').isDisabled()), `${tag}: empty at start`);
    await page.fill('#qr-text', 'https://saudapulse.kz/app/ — Қазақстан, Привет');
    ok((await page.locator('#qr-out svg').count()) === 1 && !(await page.locator('#qr-svg').isDisabled()), `${tag}: QR drawn`);
    const d1 = await page.locator('#qr-out svg path').getAttribute('d'); await page.selectOption('#qr-level', 'H');
    ok((await page.locator('#qr-out svg path').getAttribute('d')) !== d1, `${tag}: error-correction level changes the code`);
    await page.selectOption('#qr-level', 'M');
    if (lang === 'ru') await page.locator('#qr-out').screenshot({ path: path.join(EVID, 'stage22-qr-screen.png') });
    const svg = await dl(page, '#qr-svg'); ok(svg.name === 'qr.svg' && svg.bytes.toString().includes('viewBox'), `${tag}: SVG download`);
    const png = await dl(page, '#qr-png'); ok(png.name === 'qr.png' && png.bytes.subarray(1, 4).toString() === 'PNG' && png.bytes.length > 500, `${tag}: PNG download`);
    if (lang === 'ru') { fs.writeFileSync(path.join(EVID, 'stage22-qr-text.png'), png.bytes); }
    await page.selectOption('#qr-mode', 'url'); await page.fill('#qr-url', 'javascript:alert(1)');
    ok((await text(page, '#qr-msg')).length > 5 && (await page.locator('#qr-out svg').count()) === 0, `${tag}: javascript: URL refused`);
    await page.fill('#qr-url', 'saudapulse.kz/tools');
    ok((await page.locator('#qr-out svg').count()) === 1, `${tag}: bare host accepted`);
    await page.selectOption('#qr-mode', 'wifi'); await page.fill('#qr-ssid', 'Shop;WiFi'); await page.fill('#qr-pass', 'pa:ss');
    ok((await page.locator('#qr-out svg').count()) === 1, `${tag}: Wi-Fi QR`);
    if (lang === 'ru') await dl(page, '#qr-png').then((x) => fs.writeFileSync(path.join(EVID, 'stage22-qr-wifi.png'), x.bytes));
    await page.selectOption('#qr-mode', 'text'); await page.fill('#qr-text', 'a'.repeat(1300));
    ok((await text(page, '#qr-msg')).length > 5 && (await page.locator('#qr-out svg').count()) === 0, `${tag}: too long refused with a message`);
    await page.click('#qr-print').catch(() => {});
    await close(h, tag);
  }

  // ---------- 4. NKT helper ----------
  {
    const tag = `${lang}/nkt`, h = await open(lang, 'nkt-helper'), { page } = h;
    await page.fill('#ti-text', '4870000000012\n4006381333932\n400638133393\nabc\n96385074');
    await page.click('#nk-run');
    const rows = await page.locator('#nk-out tbody tr').allInnerTexts();
    ok(rows.length === 5 && rows[0].includes('✓') && rows[0].includes('487') && rows[1].includes('✗') && rows[1].includes('1') && rows[2].includes('4006381333931') && rows[2].includes('0') && rows[3].includes('✗') && rows[4].includes('✓'), `${tag}: rows ${JSON.stringify(rows)}`);
    const before = await text(page, '#nk-prog'); await page.check('input[data-nk="gtin"]'); await page.check('input[data-nk="name"]');
    ok((await text(page, '#nk-prog')) !== before && /2/.test(await text(page, '#nk-prog')), `${tag}: checklist progress`);
    await close(h, tag);
  }

  // ---------- 5. Excel validator (xlsx from another writer) ----------
  {
    const tag = `${lang}/excel`, h = await open(lang, 'excel-validator'), { page } = h;
    const before = h.reqs.length;
    await page.setInputFiles('#ti-file', FIXTURE); await page.waitForSelector('#map select');
    ok((await text(page, '#ti-msg')).includes('products-openpyxl.xlsx'), `${tag}: file read`);
    const sel = await page.$$eval('#map select', (els) => Object.fromEntries(els.map((e) => [e.dataset.f, e.value])));
    ok(JSON.stringify(sel) === JSON.stringify({ sku: '0', name: '1', price: '2', qty: '3', barcode: '4' }), `${tag}: columns auto-detected ${JSON.stringify(sel)}`);
    await page.click('#ev-run');
    const out = await text(page, '#ev-out');
    const nIssues = await page.locator('#ev-out table').nth(1).locator('tbody tr').count();
    ok(nIssues === 7 && /5/.test(out) && (await page.locator('#ev-out p.error').count()) === 1, `${tag}: issues listed (${nIssues}): ${out.slice(0, 160).replace(/\n/g, ' ')}`);
    const rowsCol = await page.locator('#ev-out table').nth(1).locator('tbody tr td:first-child').allInnerTexts();
    ok(JSON.stringify(rowsCol) === JSON.stringify(['3', '4', '4', '4', '5', '5', '5']), `${tag}: issue rows reported ${rowsCol}`);
    if (lang === 'ru') await page.locator('#ev-out').screenshot({ path: path.join(EVID, 'stage22-excel-validator.png') });
    const rep = await dl(page, '#ev-csv'); const csv = rep.bytes.toString('utf8');
    ok(rep.name.startsWith('excel-check-') && csv.startsWith('﻿') && csv.split('\r\n').length > 8 && csv.includes('4870000000012') === false, `${tag}: CSV report ${rep.name}`);
    ok(h.reqs.length === before, `${tag}: no request while reading/validating the file (${h.reqs.slice(before).map((r) => r.url)})`);
    // canary: a cell value unique to this run
    const f = wr('canary.csv', `Артикул;Наименование;Цена;Остаток;Штрихкод\r\nZ1;${CANARY};10;1;\r\nZ1;dup;20;2;\r\n`); const b2 = h.reqs.length;
    await page.setInputFiles('#ti-file', f); await page.waitForFunction(() => document.querySelector('#ti-msg')?.textContent.includes('canary.csv')); await page.click('#ev-run');
    ok((await text(page, '#ev-out')).length > 20 && h.reqs.length === b2, `${tag}: second file processed with zero requests`);
    await page.setInputFiles('#ti-file', wr('bad.xlsx', 'not really an xlsx')); await page.waitForSelector('#ti-msg[role=alert]');
    ok((await text(page, '#ti-msg')).length > 10, `${tag}: broken .xlsx → readable error`);
    await page.evaluate(() => { document.querySelector('#ti-text').value = ''; });
    await close(h, tag);
  }

  // ---------- 6. duplicate remover ----------
  {
    const tag = `${lang}/dedupe`, h = await open(lang, 'duplicate-remover'), { page } = h;
    const f = wr('dups.csv', `Артикул;Наименование;Штрихкод\r\nA-1;${CANARY};4006381333931\r\na-1 ;Дубль;4006381333931\r\nB-2;Другой;96385074\r\n;без ключа;\r\n;без ключа 2;\r\nB-2;Ещё дубль;\r\n`);
    const before = h.reqs.length;
    await page.setInputFiles('#ti-file', f); await page.waitForSelector('#cols input[data-col]');
    const checked = await page.$$eval('#cols input[data-col]:checked', (e) => e.map((x) => x.dataset.col));
    ok(JSON.stringify(checked) === '["2"]', `${tag}: barcode column preselected ${checked}`);
    await page.uncheck('#cols input[data-col="2"]'); await page.check('#cols input[data-col="0"]');
    await page.click('#dd-run');
    ok((await text(page, '.row.primary dd')) === '2' && (await page.locator('#dd-out tbody tr').count()) === 2, `${tag}: 2 duplicates found (a-1, B-2); empty keys kept`);
    const x = await dl(page, '#dd-xlsx'); const back = (await readXlsx(x.bytes)).sheets[0].rows;
    ok(x.name.startsWith('clean-') && back.length === 5 && back[0][0] === 'Артикул' && back.some((r) => r[1] === CANARY) && !back.some((r) => r[1] === 'Дубль'), `${tag}: cleaned XLSX has 4 data rows (${back.length - 1})`);
    const c = await dl(page, '#dd-csv'); ok(c.bytes.toString('utf8').split('\r\n').filter(Boolean).length === 5, `${tag}: cleaned CSV`);
    const r = await dl(page, '#dd-rem'); ok(r.bytes.toString('utf8').includes('Дубль') && r.bytes.toString('utf8').includes('Ещё дубль'), `${tag}: removed list`);
    await page.check('#cols input[data-col="2"]'); await page.uncheck('#cols input[data-col="0"]'); await page.selectOption('#dd-keep', 'last'); await page.click('#dd-run');
    ok((await text(page, '.row.primary dd')) === '1', `${tag}: keep last, barcode key → 1 removed`);
    ok(h.reqs.length === before, `${tag}: no request while processing`);
    await close(h, tag);
  }

  // ---------- 7. procurement calculator ----------
  {
    const tag = `${lang}/procurement`, h = await open(lang, 'procurement-calculator'), { page } = h;
    const vals = { dailySales: '3,5', leadTimeDays: '7', coverDays: '30', safetyDays: '3', stock: '20', inTransit: '10', packSize: '12', moq: '24', unitCost: '1500' };
    for (const [k, v] of Object.entries(vals)) await page.fill(`#f-${k}`, v);
    await page.click('button[type=submit]');
    const primary = (await text(page, '#result .row.primary')).replace(/[\s  ]/g, '');
    ok(primary.includes('120'), `${tag}: order 120, got ${primary}`);
    ok((await text(page, '#result')).replace(/[\s  ]/g, '').includes('180000'), `${tag}: order cost 180 000`);
    await page.fill('#f-coverDays', '0'); await page.click('button[type=submit]'); ok((await page.locator('#result [role=alert]').count()) === 1, `${tag}: invalid input alert`);
    await close(h, tag);
  }

  // ---------- 8/9. templates ----------
  for (const [slug, sheetNames, headCol] of [['warehouse-template', lang === 'kk' ? ['Қойма', 'Жиынтығы', 'Қалай пайдалану'] : ['Склад', 'Итого', 'Как пользоваться'], lang === 'kk' ? 'Қалдық' : 'Остаток'], ['expense-template', lang === 'kk' ? ['Шығыстар', 'Қорытынды', 'Қалай пайдалану'] : ['Расходы', 'Итоги', 'Как пользоваться'], lang === 'kk' ? 'Күні' : 'Дата']]) {
    const tag = `${lang}/${slug}`, h = await open(lang, slug), { page } = h;
    ok((await page.locator('ol.cols li').count()) >= 8, `${tag}: columns listed`);
    const x = await dl(page, '#tp-xlsx'); const wb = await readXlsx(x.bytes, { allSheets: true });
    ok(x.name.endsWith('.xlsx') && JSON.stringify(wb.sheets.map((s) => s.name)) === JSON.stringify(sheetNames) && wb.sheets[0].rows[0].includes(headCol), `${tag}: XLSX with sheets ${wb.sheets.map((s) => s.name)}`);
    if (lang === 'ru') fs.writeFileSync(path.join(EVID, `stage22-${slug}-ru.xlsx`), x.bytes);
    const c = await dl(page, '#tp-csv'); ok(c.name.endsWith('.csv') && c.bytes.toString('utf8').startsWith('﻿') && c.bytes.toString('utf8').includes(headCol), `${tag}: CSV`);
    await close(h, tag);
  }

  // ---------- 10. ABC ----------
  {
    const tag = `${lang}/abc`, h = await open(lang, 'assortment-abc'), { page } = h;
    const f = wr('sales.csv', `Артикул;Наименование;Выручка\r\nS1;${CANARY};700\r\nS2;Beta;200\r\nS3;Gamma;60\r\nS4;Delta;40\r\nS1;${CANARY};0\r\nS5;Bad;abc\r\n`);
    const before = h.reqs.length;
    await page.setInputFiles('#ti-file', f); await page.waitForSelector('#map select');
    await page.click('#abc-run');
    const cls = await page.locator('#abc-out table').first().locator('tbody tr').allInnerTexts();
    ok(cls.length === 3 && cls[0].replace(/\s/g, '').startsWith('A2') && cls[1].replace(/\s/g, '').startsWith('B1') && cls[2].replace(/\s/g, '').startsWith('C1'), `${tag}: classes A2/B1/C1: ${JSON.stringify(cls)}`);
    ok((await page.locator('#abc-out table').nth(1).locator('tbody tr').count()) === 4, `${tag}: 4 ranked rows`);
    ok((await text(page, '#abc-out')).includes('2'), `${tag}: skipped rows noted`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: no overflow with results`);
    if (lang === 'ru') await page.locator('#abc-out').screenshot({ path: path.join(EVID, 'stage22-abc.png') });
    const x = await dl(page, '#abc-xlsx'); const back = (await readXlsx(x.bytes)).sheets[0].rows;
    ok(back.length === 5 && back[1][0] === 'A' && back[1][1] === 'S1' && back[1][3] === '700' && back[4][0] === 'C', `${tag}: XLSX export ${JSON.stringify(back.slice(0, 2))}`);
    const c = await dl(page, '#abc-csv'); ok(c.bytes.toString('utf8').includes('S1'), `${tag}: CSV export`);
    ok(h.reqs.length === before, `${tag}: no request while reading/computing/exporting`);
    await close(h, tag);
  }

  // ---------- mobile widths: nothing overflows horizontally (360 px) ----------
  for (const slug of SLUGS) {
    const h = await open(lang, slug, { width: 360 });
    ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${lang}/${slug}: no horizontal overflow at 360 px (scrollWidth ${'?'})`);
    await close(h, `${lang}/${slug}@360`);
  }
}

await browser.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
console.log(`site-tools trade e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
