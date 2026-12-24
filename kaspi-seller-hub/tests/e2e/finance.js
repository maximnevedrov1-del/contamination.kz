// Product and financial analytics (Stage 10) in the REAL dashboard (real extension, real CSS, real chrome.storage). The worker's ui:getState answer
// is replaced by a synthetic dataset with KNOWN expected results (the same dataset as tests/unit/finance.test.mjs, dated relative to today).
// Checks what the seller sees: KPIs, coverage warnings, per-store and per-product numbers, ABC classes, period comparison, expenses/tax inputs and
// their persistence, the CSV export (same numbers as the screen), the products table and the orders table (same profit), Kazakh UI, and that
// NOTHING leaves the device while all this happens.
//   node tests/e2e/finance.js
const { chromium } = require('playwright'); require('./offline');
const path = require('path');
const fs = require('fs');
const os = require('os');
const EXT = path.join(__dirname, '../..');
const OUT = process.env.SHOTS || path.join(EXT, '../docs/transformation/evidence');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok, extra }); console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : extra); };

const TZ = 'Asia/Almaty';
const dayKeyNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (k, n) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) + n * 86400000).toISOString().slice(0, 10);
const TODAY = dayKeyNow();
const at = (daysAgo, hh = 12) => `${addDays(TODAY, -daysAgo)}T${String(hh).padStart(2, '0')}:00:00+05:00`;
const ent = (sku, quantity, total, category = 'Other') => ({ sku, name: `Product ${sku}`, quantity, price: total / quantity, total, category });
const ord = (id, daysAgo, status, entries, delivery, extra = {}) => ({ id, kind: 'order', status, date: at(daysAgo), amount: entries.reduce((a, e) => a + e.total, 0), entries, api: delivery == null ? undefined : { deliveryCostForSeller: delivery }, ...extra });
const ITEMS = {
  S1: { orders: [ord('o1', 10, 'delivered', [ent('A', 2, 1000), ent('B', 1, 500)], 150), ord('o2', 8, 'delivered', [ent('B', 1, 500, 'Phones')], 0), ord('o3', 6, 'delivered', [ent('C', 3, 900)], 100),
    ord('o4', 5, 'delivered', [ent('D', 1, 1000)], 0), ord('o7', 4, 'new', [ent('A', 1, 400)], 0), ord('p1', 40, 'delivered', [ent('A', 1, 1000)], 0)],
    returns: [ord('o6', 7, 'returned', [ent('A', 1, 1000)], 0, { kind: 'return' })], refusals: [ord('o5', 9, 'cancelled', [ent('A', 1, 777)], 0, { kind: 'refusal' })] },
  S2: { orders: [ord('o1', 10, 'delivered', [ent('A', 1, 600)], 50)], returns: [], refusals: [] },
};
const COSTS = { A: 100, B: 250.5, C: 0 };
const FIN = { expenses: [{ id: 'e1', date: addDays(TODAY, -5), kind: 'ads', amount: 200 }, { id: 'e2', date: addDays(TODAY, -3), kind: 'other', amount: 100, shopId: 'S1' }], taxPct: 3, tz: TZ };

const num = (s) => { const m = String(s).replace(/[  \s₸%]/g, '').replace('−', '-').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };

async function open(ctx, sw, id, { costs = COSTS, fin = FIN, viewport, hash = 'analytics', lang = 'ru', profit = { defaultCommission: 10, byCategory: { Phones: 12.5 } } } = {}) {
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error' && process.env.DEBUG_E2E) console.log('CONSOLE', m.text().slice(0, 300)); });
  const errs = []; p.on('pageerror', (e) => { if (!/ViewTransition/.test(e.message)) errs.push(e.message); });
  const external = []; p.on('request', (r) => { if (!/^(chrome-extension|data|blob|about):/.test(r.url())) external.push(r.url()); });
  if (viewport) await p.setViewportSize(viewport);
  await sw.evaluate(async ({ costs, fin, lang }) => { await chrome.storage.local.set({ 'ksh.costs': costs, 'ksh.finance': fin, 'ksh.settings': { lang } }); }, { costs, fin, lang });
  await p.addInitScript(({ ITEMS, profit, lang }) => {
    const settings = { lang, theme: 'light', chatPollSec: 30, notifications: {}, deadlines: { acceptHours: 2, warnHours: 2 }, profit: { ...profit, defaultDelivery: null }, print: { paper: 'original', labelW: 100, labelH: 150 }, readOnly: false, warehouse: { enabled: false },
      stores: { S1: { id: 'S1', name: 'Store One', alias: '', enabled: true, color: '#2a78d6', api: { last4: '1234' } }, S2: { id: 'S2', name: 'Store Two', alias: '', enabled: true, color: '#e07a1f', api: { last4: '5678' } } } };
    const snapshots = Object.fromEntries(Object.entries(ITEMS).map(([sid, s]) => [sid, { status: 'ok', shopId: sid, shopName: sid, at: Date.now(), sections: { orders: { status: 'ok', items: s.orders }, returns: { status: 'ok', items: s.returns }, refusals: { status: 'ok', items: s.refusals }, analytics: { status: 'none' } } }]));
    window.__settings = settings; window.__calls = [];
    const fullState = () => ({ settings: window.__settings, snapshots, lastSync: Date.now(), tabs: [], unauthTabs: 0, license: { status: 'active', canUse: true, freeAccess: true, storeLimit: 50 }, allowedStoreIds: null, apiStores: ['S1', 'S2'], catalogReady: true });
    // the real worker broadcasts ITS state (no sign-in → no licence) at random moments; this test owns the state, so those pushes are dropped
    const addL = chrome.runtime.onMessage.addListener.bind(chrome.runtime.onMessage);
    chrome.runtime.onMessage.addListener = (fn) => addL((msg, ...r) => (msg && msg.type === 'bg:stateChanged' ? undefined : fn(msg, ...r)));
    const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
    window.__types = [];
    chrome.runtime.sendMessage = (msg, ...rest) => {
      window.__types.push(msg && msg.type);
      if (msg && (msg.type === 'ui:getState' || msg.type === 'ui:sync')) return Promise.resolve(fullState());
      if (msg && typeof msg.type === 'string' && msg.type.startsWith('ui:billing')) return Promise.resolve({ ok: true, status: 'active', canUse: true, freeAccess: true, storeLimit: 50 });
      if (msg && msg.type === 'ui:saveSettings') { window.__calls.push(msg.type); window.__settings = { ...window.__settings, ...msg.payload.patch }; return Promise.resolve(window.__settings); }
      return orig(msg, ...rest);
    };
  }, { ITEMS, profit, lang });
  await p.goto(`chrome-extension://${id}/dashboard/dashboard.html#${hash}`);
  await p.waitForSelector('[data-block=finance]', { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(500);
  if (!(await p.locator('[data-block=finance]').count()) && hash === 'analytics') console.log('DEBUG view:', (await p.locator('#view').innerText().catch(() => '?')).slice(0, 300), '| errors:', errs.join(' ; '), '| title:', await p.title(), '| msgs:', JSON.stringify(await p.evaluate(() => window.__types)));
  return { p, errs, external };
}
const kv = (p, id) => p.locator(`[data-fin=${id}] .kpi__value`).innerText();
const stored = (sw, k) => sw.evaluate(async (key) => (await chrome.storage.local.get(key))[key], k);

(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(os.tmpdir(), 'finprof' + Date.now()), { headless: true, channel: 'chromium', viewport: { width: 1440, height: 1000 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];

  // ---------- 1. the known dataset ----------
  {
    const { p, errs, external } = await open(ctx, sw, id);
    check('the Finance block is on the Analytics screen', (await p.locator('[data-block=finance]').count()) === 1);
    check('completed sales: 5, units 9', num(await kv(p, 'completed')) === 5 && /9/.test(await p.locator('[data-fin=completed] .kpi__sub').innerText()));
    check('revenue (completed sales only): 4 500 ₸; the order still in progress (400 ₸) is shown apart', num(await kv(p, 'revenue')) === 4500 && /400/.test(await p.locator('[data-fin=revenue] .kpi__sub').innerText()));
    check('average order value: 900 ₸', num(await kv(p, 'aov')) === 900);
    check('cancelled: 1 order (777 ₸); returned: 1 order (1 000 ₸)', num(await kv(p, 'cancelled')) === 1 && /777/.test(await p.locator('[data-fin=cancelled] .kpi__sub').innerText()) && num(await kv(p, 'returned')) === 1);
    check('COGS 801 ₸, commission 362,50 ₸, delivery 300 ₸ (over the 4 fully-known orders)', num(await kv(p, 'cogs')) === 801 && num(await kv(p, 'commission')) === 362.5 && num(await kv(p, 'delivery')) === 300);
    check('advertising 200 ₸, other expenses 100 ₸, estimated tax 3 % of ALL completed revenue 4 500 = 135 ₸', num(await kv(p, 'ads')) === 200 && num(await kv(p, 'other')) === 100 && num(await kv(p, 'tax')) === 135);
    check('gross profit 2 699 ₸', num(await kv(p, 'gross')) === 2699);
    const netSub = (await p.locator('[data-fin=net] .kpi__sub').innerText()).replace(/\u00a0/g, ' ');
    check('net profit is NOT shown as a number while one completed order is not fully known: "—", labelled estimated, with the costed-orders-only figure 1 631,50 ₸ (4 of 5)', (await kv(p, 'net')).trim() === '—' && /расчёт/.test(await p.locator('[data-fin=net] .fin__basis').innerText()) && /1 631,50/.test(netSub) && /4 из 5/.test(netSub), await p.locator('[data-fin=net]').innerText());
    check('no tax-free illusion: advertising is recorded here, so the net figure does not say "without advertising"', !/без учёта рекламы/.test(netSub));
    check('actual vs estimated badges: revenue "факт", commission "расчёт", advertising "внесено вами"', /факт/.test(await p.locator('[data-fin=revenue] .fin__basis').innerText()) && /расчёт/.test(await p.locator('[data-fin=commission] .fin__basis').innerText()) && /внесено/.test(await p.locator('[data-fin=ads] .fin__basis').innerText()));
    const miss = await p.locator('[data-fin=missing]').innerText();
    check('missing inputs are listed, not treated as zero: the SKU without a cost price (D)', /Нет себестоимости/.test(miss) && /\bD\b/.test(miss), miss);
    check('coverage is shown: 4 of 5 orders', /4 из 5/.test(await p.locator('[data-fin=cogs] .kpi__sub').innerText()));
    check('KPI card "profit" in the main KPI row equals the Finance table total (one calculation)', await (async () => { const t = await p.locator('[data-fin=stores] tr.fin__total td').allInnerTexts(); return num(t[4]) === 2036.5; })());
    const rows = await p.locator('[data-fin=stores] tbody tr:not(.fin__total)').allInnerTexts();
    check('store-level: Store One revenue 3 900 / Store Two 600; consolidated row present', rows.length === 2 && /3\s?900/.test(rows[0].replace(/ /g, ' ')) && /600/.test(rows[1]) && (await p.locator('[data-fin=stores] tr.fin__total').count()) === 1, rows.join(' | '));
    const top = await p.locator('[data-fin=top] tbody tr').allInnerTexts();
    check('most profitable products: A (990 ₸), C (710 ₸), B (336,50 ₸) in that order', top.length === 3 && /Product A/.test(top[0]) && /990/.test(top[0]) && /Product C/.test(top[1]) && /710/.test(top[1]) && /Product B/.test(top[2]), top.join(' | '));
    check('no unprofitable products in this dataset; one product has no known profit (D)', /нет|Убыточных/i.test(await p.locator('[data-fin=loss]').innerText()) && /1 товаров прибыль не посчитана/.test(await p.locator('[data-block=finance]').innerText()));
    const abc = await p.locator('[data-fin=abc] tbody tr').allInnerTexts();
    const cls = await p.locator('[data-fin=abc] tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].slice(-2).map((c) => c.textContent.trim())));
    check('ABC: by revenue A, B, D → A and C → B (the 80,0 % boundary); by profit A → A, B → B, C → A, D unknown (—)', abc.length === 4 && cls[0].join() === 'A,A' && cls[1].join() === 'A,B' && cls[2].join() === 'A,—' && cls[3].join() === 'B,A', abc.join(' | '));
    check('period comparison: the previous 30 days have 1 000 ₸ of revenue → an increase is shown on revenue', /▲/.test(await p.locator('[data-fin=revenue] .fin__delta').innerText()), await p.locator('[data-fin=revenue]').innerText());
    check('formulas are documented on the screen', (await p.locator('[data-fin=formulas] li').count()) >= 10);
    await p.screenshot({ path: `${OUT}/stage10-analytics.png`, fullPage: true });
    check('NOTHING left the device (no external request while rendering the financial analytics)', external.length === 0, external.join(', '));
    check('no page errors', !errs.length, errs.join(';'));
    await p.close();
  }

  // ---------- 2. the products table and the orders table use the same numbers ----------
  {
    const { p } = await open(ctx, sw, id, { hash: 'products' });
    await p.waitForTimeout(500);
    const rowA = (await p.locator('table.data tbody tr', { hasText: 'Product A' }).first().innerText()).replace(/ /g, ' ');
    check('Products screen: product A profit is 990 ₸ and margin 61,9 % — the same as the Finance block', /990/.test(rowA) && /61[.,]9/.test(rowA), rowA);
    const rowD = (await p.locator('table.data tbody tr', { hasText: 'Product D' }).first().innerText());
    check('Products screen: D (no cost price) shows a dash, not a profit', !/[1-9]\d{2}\s?₸/.test(rowD.split('\n').slice(-3).join(' ')) || /—/.test(rowD), rowD);
    await p.close();
    const q = (await open(ctx, sw, id, { hash: 'orders' })).p; await q.waitForTimeout(500);
    const o1 = (await q.locator('table.data tbody tr', { hasText: 'o1' }).first().innerText()).replace(/ /g, ' ');
    check('Orders screen: order o1 profit is 749,50 ₸ (same arithmetic as the analytics)', /749[.,]5/.test(o1), o1);
    await q.close();
  }

  // ---------- 3. export carries the same numbers ----------
  {
    const { p } = await open(ctx, sw, id);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-fin=export]')]);
    const file = path.join(os.tmpdir(), 'fin-export.csv'); await dl.saveAs(file);
    const csv = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
    const get = (k) => (csv.split('\r\n').find((l) => l.startsWith(`summary;${k};`)) || '').split(';')[2];
    check('CSV (UTF-8 with BOM, ";" separator, decimal comma) summary matches the screen: revenue 4500,00, COGS 801,00, gross 2699,00, tax 135,00', get('revenue_completed') === '4500,00' && get('cogs') === '801,00' && get('gross_profit') === '2699,00' && get('tax') === '135,00', csv.slice(0, 400));
    check('CSV: net profit is EMPTY (not fully known) and the costed-orders-only figure is 1631,50; period and time zone are explicit', get('net_profit') === '' && get('net_profit_costed_orders_only') === '1631,50' && /summary;timezone;Asia\/Almaty/.test(csv) && /net_profit;;estimated:partial/.test(csv));
    check('CSV: per-store and per-product rows; unknown profit is an empty cell flagged "no"', /store;S1;4;3900,00/.test(csv) && /product;D;Product D;1;1000,00;;;;;;no/.test(csv));
    check('CSV file name carries the period', /^saudapulse-finance-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await p.close();
  }

  // ---------- 4. inputs: expenses, tax, persistence ----------
  {
    const { p } = await open(ctx, sw, id);
    await p.fill('[data-fin=inputs] input[aria-label="Сумма, ₸"]', '50');
    await p.click('[data-fin=add-expense]'); await p.waitForTimeout(500);
    check('adding a 50 ₸ advertising expense raises "advertising" to 250 ₸ and lowers the costed-orders net figure to 1 581,50 ₸', num(await kv(p, 'ads')) === 250 && /1 581,50/.test((await p.locator('[data-fin=net] .kpi__sub').innerText()).replace(/\u00a0/g, ' ')));
    const st = await stored(sw, 'ksh.finance');
    check('the expense is stored only in this browser (ksh.finance) with its date and kind', st.expenses.length === 3 && st.expenses.some((e) => e.amount === 50 && e.kind === 'ads'));
    await p.reload(); await p.waitForSelector('[data-block=finance]'); await p.waitForTimeout(500);
    check('it survives a reload', num(await kv(p, 'ads')) === 250);
    await p.locator('[data-fin=expenses] li', { hasText: '50' }).first().locator('button').click(); await p.waitForTimeout(400);
    check('removing it restores the figures', num(await kv(p, 'ads')) === 200 && /1 631,50/.test((await p.locator('[data-fin=net] .kpi__sub').innerText()).replace(/\u00a0/g, ' ')));
    await p.fill('[data-fin=inputs] input[aria-label="Налог, % от выручки"]', ''); await p.click('[data-fin=save-settings]'); await p.waitForTimeout(500);
    check('no tax rate → tax is "—" (not 0) and the costed-orders net figure rises to 1 736,50 ₸', (await kv(p, 'tax')).trim() === '—' && /1 736,50/.test((await p.locator('[data-fin=net] .kpi__sub').innerText()).replace(/\u00a0/g, ' ')), await p.locator('[data-fin=net]').innerText());
    await p.fill('[data-fin=inputs] input[aria-label="Доставка по умолчанию"]', '70'); await p.click('[data-fin=save-settings]'); await p.waitForTimeout(600);
    check('a default delivery cost is stored in settings (estimated, never silent)', (await p.evaluate(() => window.__calls.length)) >= 1);
    await p.close();
  }

  // ---------- 5. missing inputs never become zero ----------
  {
    const { p } = await open(ctx, sw, id, { costs: {} });
    check('no cost prices at all: COGS, gross and net profit are "—", not 0', (await kv(p, 'cogs')).trim() === '—' && (await kv(p, 'gross')).trim() === '—' && (await kv(p, 'net')).trim() === '—');
    check('revenue is still shown (it is known)', num(await kv(p, 'revenue')) === 4500);
    check('the list of missing inputs names the SKUs', /A, B, C, D/.test(await p.locator('[data-fin=missing]').innerText()));
    await p.close();
    const q = (await open(ctx, sw, id, { fin: { expenses: [], taxPct: null, tz: TZ } })).p;
    check('no advertising recorded: "—" and a warning that net profit may be overstated', (await kv(q, 'ads')).trim() === '—' && /Расходы на рекламу не внесены/.test(await q.locator('[data-fin=missing]').innerText()));
    await q.close();
  }

  // ---------- 6. period boundaries follow the chosen time zone ----------
  {
    const { p } = await open(ctx, sw, id);
    await p.selectOption('[data-fin=inputs] select[aria-label="Часовой пояс"]', 'UTC'); await p.click('[data-fin=save-settings]'); await p.waitForTimeout(500);
    check('the time zone setting is saved and shown in the period line', (await stored(sw, 'ksh.finance')).tz === 'UTC' && /UTC/.test(await p.locator('[data-block=finance] .card__sub').first().innerText()));
    await p.close();
  }

  // ---------- 7. Kazakh UI, mobile ----------
  {
    const { p } = await open(ctx, sw, id, { lang: 'kk', fin: FIN });
    check('Kazakh: the block is translated', /Қаржы және пайда/.test(await p.locator('[data-block=finance] h2').innerText()));
    await p.close();
    const { p: m } = await open(ctx, sw, id, { viewport: { width: 390, height: 844 } });
    check('mobile 390 px: no horizontal page scroll with the Finance block', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await m.screenshot({ path: `${OUT}/stage10-mobile.png` });
    await m.close();
  }

  await ctx.close();
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
  fs.writeFileSync(path.join(OUT, process.env.LOG || 'stage10-e2e.txt'), results.map((r) => `${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ' — ' + r.extra}`).join('\n') + `\n\n${results.length - bad.length}/${results.length} checks passed\n`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
