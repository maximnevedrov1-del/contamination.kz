// Extra analytics cards (forecast, payouts, heatmap, cities, break-even) rendered by the REAL extension code
// from seeded local orders; asserts content, no page errors and no network egress. Screenshot → docs/transformation/evidence/.
//   node tests/e2e/analytics-extra.js
const { chromium } = require('playwright'); require('./offline');
const path = require('path');
const fs = require('fs');
const EXT = path.join(__dirname, '../..');
const SHOTS = path.join(EXT, '../docs/transformation/evidence');
fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const check = (n, ok, i = '') => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : i); };
(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, 'xaprof' + Date.now()), { headless: true, channel: 'chromium', viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const errs = [];
  const d = await ctx.newPage();
  d.on('pageerror', (e) => errs.push(e.message));
  d.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|supabase/.test(m.text()) && errs.push(m.text()));
  await d.goto(`chrome-extension://${id}/dashboard/dashboard.html#help`); await d.waitForTimeout(2000);
  const net = [];
  d.on('request', (r) => { if (!/^(chrome-extension|data|blob):/.test(r.url())) net.push(r.url()); });
  const info = await d.evaluate(async () => {
    const { analyticsExtra } = await import('../dashboard/analytics-extra.js');
    const now = new Date();
    const iso = (day, h) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day, h - 5)).toISOString();
    const orders = [];
    for (let day = 1; day <= Math.max(5, Math.min(now.getUTCDate(), 28)); day++) for (let k = 0; k < 3; k++)
      orders.push({ id: `${day}-${k}`, kind: 'order', status: 'delivered', date: iso(day, 10 + k * 4), amount: 10000 + k * 1000, city: k ? 'Алматы' : 'Астана', entries: [{ sku: 's', quantity: 1, total: 10000 + k * 1000, category: 'X' }], api: { plannedDeliveryDate: Date.now() + 86400000 } });
    const el = analyticsExtra({ orders, rangeOrders: orders, profit: { defaultCommission: 10, byCategory: {} } });
    const host = document.createElement('div'); host.id = 'xaHost'; host.style.cssText = 'position:fixed;inset:0;overflow:auto;background:#fff;z-index:99999;padding:16px';
    host.append(el); document.body.append(host);
    return { blocks: [...el.querySelectorAll('[data-block]')].map((b) => b.dataset.block), cells: el.querySelectorAll('.xa-heat__cell').length, text: el.innerText };
  });
  check('five blocks rendered', ['forecast', 'payouts', 'heatmap', 'cities', 'breakeven'].every((b) => info.blocks.includes(b)), info.blocks.join());
  check('heatmap 7×24 cells', info.cells === 168, String(info.cells));
  check('cities listed', info.text.includes('Алматы') && info.text.includes('Астана'));
  check('break-even default: 34 units, no stray "null"', /Штук до безубыточности\s+34\b/.test(info.text) && !/\bnull\b/.test(info.text), info.text.slice(-300));
  await d.fill('#xaBe_price', '100'); await d.fill('#xaBe_unitCost', '100');
  check('break-even unreachable message', /≤ 0/.test(await d.locator('[data-block=breakeven]').innerText()));
  await d.fill('#xaBe_price', '-5');
  check('break-even invalid input message', (await d.locator('[data-block=breakeven]').innerText()).includes('Проверьте'));
  await d.screenshot({ path: path.join(SHOTS, 'task-analytics-extra.png'), fullPage: false });
  check('no network egress', net.length === 0, net.join(' '));
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  await ctx.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
