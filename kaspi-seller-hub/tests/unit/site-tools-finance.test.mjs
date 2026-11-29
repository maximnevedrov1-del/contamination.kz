// Task 21B — 8 public finance calculators (margin, markup, ROI, KZ tax load, working capital, inventory turnover, revenue forecast, profit planning).
// Exact values are hand-computed; formulas for profit/break-even are NOT re-tested here (Stage 10/17 suites own them), only reused-parity.
//   node tests/unit/site-tools-finance.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeT, flatKeys } from '../../site-tools/core/i18n.js';
import { TOOLS, toolBySlug, runTool } from '../../site-tools/core/calc-adapter.js';
import { renderToolPage, renderResult, labelKey } from '../../site-tools/core/shell.js';
import { breakEven, marginMarkup, priceForMargin, priceForMarkup, roi, workingCapital, inventoryTurnover, compoundForecast, kzMsmeTax, KZ_TAX_RULES } from '../../shared/analytics-core.js';
import { checkIsolation } from '../../tools/check-tools-isolation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dict = (l) => JSON.parse(fs.readFileSync(path.join(ROOT, `site-tools/locales/${l}.json`), 'utf8'));
const T = { ru: makeT('ru', dict('ru')), kk: makeT('kk', dict('kk'), dict('ru')) };
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const run = (slug, v) => runTool(toolBySlug(slug), v);
const val = (r, k) => r.rows.find((x) => x.key === k)?.value;
const NEW = ['margin', 'markup', 'roi', 'kz-tax-load', 'working-capital', 'inventory-turnover', 'revenue-forecast', 'profit-planning'];
const SAMPLE = {
  margin: { price: '10000', unitCost: '6000', targetMarginPct: '50' }, markup: { unitCost: '6000', markupPct: '25' }, roi: { investment: '100000', income: '130000', months: '6' },
  'kz-tax-load': { annualRevenue: '20000000', expenses: '12000000' }, 'working-capital': { cash: '100000', inventory: '500000', receivables: '100000', payables: '200000' },
  'inventory-turnover': { cogs: '1200000', openingInventory: '100000', closingInventory: '100000' }, 'revenue-forecast': { baseRevenue: '1000000', growthPct: '10', periods: '3' },
  'profit-planning': { targetProfit: '50000', fixedCosts: '100000', price: '10000', unitCost: '6000', commissionPct: '10' },
};

t('registry: the 8 new slugs exist next to the 12 earlier tools (+10 trade tools of Task 22 = 30), unique ids/slugs, dated', () => {
  for (const s of NEW) assert.ok(toolBySlug(s), s);
  assert.equal(TOOLS.length, 30); assert.equal(new Set(TOOLS.map((x) => x.slug)).size, 30); assert.equal(new Set(TOOLS.map((x) => x.id)).size, 30);
  for (const s of NEW) assert.match(toolBySlug(s).source.updated, /^\d{4}-\d{2}-\d{2}$/);
});

t('margin: golden, zero cost, negative margin, target price, loss', () => {
  let r = run('margin', SAMPLE.margin);
  assert.equal(val(r, 'marginPct'), 40); assert.equal(val(r, 'profit'), 4000); assert.equal(val(r, 'markupPct'), 66.67); assert.equal(val(r, 'targetPrice'), 12000);
  r = run('margin', { price: '100', unitCost: '0' }); assert.equal(val(r, 'marginPct'), 100); assert.equal(val(r, 'markupPct'), undefined);   // markup of a zero cost is undefined, never Infinity
  r = run('margin', { price: '100', unitCost: '150' }); assert.equal(val(r, 'marginPct'), -50); assert.equal(val(r, 'profit'), -50); assert.equal(val(r, 'markupPct'), -33.33);
  r = run('margin', { price: '100', unitCost: '100' }); assert.equal(val(r, 'marginPct'), 0);
  assert.equal(priceForMargin(10000, 33.33), 15000);       // 10000 / 0.6667 = 14999.25 → 15000 (at 14999 margin is 33.329 % < 33.33 %)
  assert.equal(priceForMargin(10000, 100), null); assert.equal(priceForMargin(0, 20), 0);
  assert.equal(run('margin', { price: '0', unitCost: '1' }).ok, false);
});

t('markup: golden, margin identity m = k/(100+k), rounding, invalid', () => {
  const r = run('markup', SAMPLE.markup);
  assert.equal(val(r, 'price'), 7500); assert.equal(val(r, 'profit'), 1500); assert.equal(val(r, 'marginPct'), 20);
  assert.equal(val(run('markup', { unitCost: '100', markupPct: '100' }), 'marginPct'), 50);
  assert.equal(val(run('markup', { unitCost: '100', markupPct: '0' }), 'price'), 100);
  assert.equal(val(run('markup', { unitCost: '0.99', markupPct: '50' }), 'price'), 1.49);   // 99 + round(49.5) = 149 tiyn (half away from zero)
  assert.equal(priceForMarkup(-1, 10), null);
  for (const bad of [{ unitCost: '0', markupPct: '10' }, { unitCost: '10', markupPct: '-1' }, { unitCost: '10' }]) assert.equal(run('markup', bad).ok, false);
});

t('roi: golden, loss, total loss, annualised, zero investment invalid', () => {
  let r = run('roi', SAMPLE.roi);
  assert.equal(val(r, 'roiPct'), 30); assert.equal(val(r, 'netGain'), 30000); assert.equal(val(r, 'multiple'), 1.3); assert.equal(val(r, 'annualizedPct'), 60);
  r = run('roi', { investment: '100000', income: '60000' }); assert.equal(val(r, 'roiPct'), -40); assert.equal(val(r, 'netGain'), -40000); assert.equal(val(r, 'annualizedPct'), undefined);
  r = run('roi', { investment: '100000', income: '0' }); assert.equal(val(r, 'roiPct'), -100); assert.equal(val(r, 'multiple'), 0);
  assert.equal(run('roi', { investment: '0', income: '5' }).ok, false);
  assert.equal(roi(100, 100).roiPct, 0);
});

t('kz tax: rules carry date + source status; simplified vs general; thresholds are strict (> limit)', () => {
  assert.equal(KZ_TAX_RULES.effective, '2026-01-01'); assert.equal(KZ_TAX_RULES.mrp, 4325); assert.equal(KZ_TAX_RULES.verified, false);
  assert.match(KZ_TAX_RULES.checked, /^\d{4}-\d{2}-\d{2}$/);
  let r = run('kz-tax-load', SAMPLE['kz-tax-load']);
  assert.equal(val(r, 'simplifiedTax'), 800000); assert.equal(val(r, 'simplifiedLoadPct'), 4); assert.equal(val(r, 'generalTax'), 800000); assert.equal(val(r, 'cheaper'), 'shell.regime.simplified');
  assert.equal(val(r, 'vatThreshold'), 43250000); assert.equal(val(r, 'vatRequired'), 'shell.no');
  r = run('kz-tax-load', { annualRevenue: '20000000', expenses: '19000000' });   // thin profit → general cheaper
  assert.equal(val(r, 'generalTax'), 100000); assert.equal(val(r, 'cheaper'), 'shell.regime.general');
  r = run('kz-tax-load', { annualRevenue: '20000000', expenses: '30000000' });    // expenses above revenue → no negative tax
  assert.equal(val(r, 'generalTax'), 0);
  assert.equal(val(run('kz-tax-load', { annualRevenue: '43250000' }), 'vatRequired'), 'shell.no');   // exactly 10 000 MRP: not above
  assert.equal(val(run('kz-tax-load', { annualRevenue: '43250000.01' }), 'vatRequired'), 'shell.yes');
  assert.equal(run('kz-tax-load', { annualRevenue: '2595000000' }).never, undefined);                  // exactly 600 000 MRP: still allowed
  r = run('kz-tax-load', { annualRevenue: '2595000000.01' }); assert.equal(r.never, true); assert.equal(val(r, 'cheaper'), 'shell.regime.general');
  assert.equal(val(run('kz-tax-load', { annualRevenue: '1000000', simplifiedRatePct: '2' }), 'simplifiedTax'), 20000);
  for (const bad of [{ annualRevenue: '1000000', simplifiedRatePct: '7' }, { annualRevenue: '1000000', simplifiedRatePct: '1' }, { annualRevenue: '0' }]) assert.equal(run('kz-tax-load', bad).ok, false);
  assert.equal(kzMsmeTax({ revenue: 100, expenses: 0, rules: { ...KZ_TAX_RULES, simplifiedLimitMrp: 0 } }).simplifiedAllowed, false);
});

t('working capital: golden, negative, zero liabilities, all-zero', () => {
  let r = run('working-capital', SAMPLE['working-capital']);
  assert.equal(val(r, 'workingCapital'), 500000); assert.equal(val(r, 'assets'), 700000); assert.equal(val(r, 'liabilities'), 200000); assert.equal(val(r, 'currentRatio'), 3.5); assert.equal(val(r, 'quickRatio'), 1);
  r = run('working-capital', { cash: '100', payables: '300' }); assert.equal(val(r, 'workingCapital'), -200); assert.equal(r.never, true);
  r = run('working-capital', { cash: '100' }); assert.equal(val(r, 'currentRatio'), undefined); assert.equal(val(r, 'workingCapital'), 100);   // no liabilities → ratio undefined, not Infinity
  assert.equal(val(run('working-capital', {}), 'workingCapital'), 0);
  assert.equal(workingCapital({ cash: -1 }), null);
});

t('inventory turnover: golden, odd tiyn average, zero sales, zero stock', () => {
  let r = run('inventory-turnover', SAMPLE['inventory-turnover']);
  assert.equal(val(r, 'turnover'), 12); assert.equal(val(r, 'days'), 30.42); assert.equal(val(r, 'avgInventory'), 100000);
  r = run('inventory-turnover', { cogs: '900', openingInventory: '100', closingInventory: '200', periodDays: '30' }); assert.equal(val(r, 'avgInventory'), 150); assert.equal(val(r, 'turnover'), 6); assert.equal(val(r, 'days'), 5);
  assert.equal(inventoryTurnover({ cogs: 100, openingInventory: 1, closingInventory: 2 }).avgInventory, 2);   // 1.5 tiyn → 2
  r = run('inventory-turnover', { cogs: '0', openingInventory: '100', closingInventory: '100' }); assert.equal(r.never, true); assert.equal(val(r, 'turnover'), 0); assert.equal(val(r, 'days'), undefined);   // nothing sold: turnover 0, days undefined
  r = run('inventory-turnover', { cogs: '100', openingInventory: '0', closingInventory: '0' }); assert.equal(r.never, true); assert.equal(val(r, 'turnover'), undefined);
  assert.equal(run('inventory-turnover', { ...SAMPLE['inventory-turnover'], periodDays: '0' }).ok, false);
});

t('revenue forecast: compound golden, decline, zero growth, bounds', () => {
  let r = run('revenue-forecast', SAMPLE['revenue-forecast']);
  assert.equal(val(r, 'finalRevenue'), 1331000); assert.equal(val(r, 'totalRevenue'), 3641000); assert.equal(val(r, 'totalGrowthPct'), 33.1);
  r = run('revenue-forecast', { baseRevenue: '1000000', growthPct: '-10', periods: '3' }); assert.equal(val(r, 'finalRevenue'), 729000); assert.equal(val(r, 'totalRevenue'), 2439000); assert.equal(val(r, 'totalGrowthPct'), -27.1);
  r = run('revenue-forecast', { baseRevenue: '500', growthPct: '0', periods: '5' }); assert.equal(val(r, 'finalRevenue'), 500); assert.equal(val(r, 'totalRevenue'), 2500);
  assert.deepEqual(compoundForecast(1000, 50, 2).series, [1500, 2250]);
  assert.deepEqual(compoundForecast(1, 50, 2).series, [2, 3]);        // 1.5 → 2 tiyn, 3 exactly
  for (const bad of [{ baseRevenue: '1000', growthPct: '-100', periods: '2' }, { baseRevenue: '1000', growthPct: '5', periods: '0' }, { baseRevenue: '1000', growthPct: '5', periods: '121' }, { baseRevenue: '1000', growthPct: '5', periods: '2.5' }]) assert.equal(run('revenue-forecast', bad).ok, false);
});

t('profit planning: equals Stage 17 breakEven (no duplicated formula), target 0 == break-even, never when contribution ≤ 0', () => {
  const r = run('profit-planning', SAMPLE['profit-planning']);
  assert.equal(val(r, 'unitsForTarget'), 50); assert.equal(val(r, 'revenueForTarget'), 500000); assert.equal(val(r, 'breakEvenUnits'), 34); assert.equal(val(r, 'contribution'), 3000); assert.equal(val(r, 'marginPct'), 30);
  const be = breakEven({ fixedCosts: 150000, price: 10000, unitCost: 6000, commissionPct: 10, deliveryPerUnit: 0 });
  assert.equal(val(r, 'unitsForTarget'), be.units); assert.equal(val(r, 'revenueForTarget'), be.revenue);
  const z = run('profit-planning', { ...SAMPLE['profit-planning'], targetProfit: '0' }); assert.equal(val(z, 'unitsForTarget'), val(z, 'breakEvenUnits'));
  const tx = run('profit-planning', { ...SAMPLE['profit-planning'], taxPct: '4', deliveryPerUnit: '500' });   // contribution 10000−6000−1400−500 = 2100
  assert.equal(val(tx, 'contribution'), 2100); assert.equal(val(tx, 'unitsForTarget'), 72);
  const nv = run('profit-planning', { targetProfit: '1', fixedCosts: '0', price: '100', unitCost: '100' }); assert.equal(nv.never, true); assert.equal(val(nv, 'contribution'), 0);
  assert.equal(run('profit-planning', { ...SAMPLE['profit-planning'], commissionPct: '60', taxPct: '50' }).ok, false);
});

t('all 8: invalid/empty input never throws and is rejected; negatives rejected', () => {
  for (const s of NEW) {
    const tool = toolBySlug(s);
    assert.equal(runTool(tool, {}).ok, tool.fields.every((f) => !f.required) && s === 'working-capital', s);
    for (const f of tool.fields.filter((x) => x.required)) assert.equal(runTool(tool, { ...SAMPLE[s], [f.name]: 'abc' }).ok, false, `${s}.${f.name}`);
    for (const f of tool.fields.filter((x) => x.min === 0)) assert.equal(runTool(tool, { ...SAMPLE[s], [f.name]: '-1' }).ok, false, `${s}.${f.name} negative`);
  }
});

for (const l of ['ru', 'kk']) {
  t(`i18n[${l}]: every label/result key resolves; pages render with source+date, no fee note unless tool.fees, no leaked keys`, () => {
    for (const s of NEW) {
      const tool = toolBySlug(s), r = run(s, SAMPLE[s]);
      assert.equal(r.ok, true, s);
      for (const k of ['title', 'lead', 'source']) assert.ok(T[l].has(`tools.${tool.id}.${k}`), `${l} ${s} ${k}`);
      for (const f of tool.fields) assert.ok(T[l].has(labelKey(T[l], tool, 'in', f.name)), `${l} ${s} in.${f.name}`);
      for (const row of r.rows) assert.ok(T[l].has(labelKey(T[l], tool, 'out', row.key)), `${l} ${s} out.${row.key}`);
      for (const row of r.rows.filter((x) => x.unit === 'i18n')) assert.ok(T[l].has(row.value), row.value);
      const html = renderToolPage(tool, l, T[l], { result: r });
      assert.ok(html.includes(T[l](`tools.${tool.id}.source`)) && html.includes(`datetime="${tool.source.updated}"`) && html.includes('data-cta'));
      assert.ok(!/undefined|\[object|tools\.|fields\.|outputs\.|shell\./.test(html), `${l} ${s} leaked key`);
      assert.ok(!renderResult(tool, r, T[l]).includes('NaN'));
    }
    for (const id of ['kzTax', 'workingCapital', 'inventoryTurnover', 'profitPlan']) assert.ok(T[l].has(`tools.${id}.never`), id);
    for (const k of ['yes', 'no', 'regime.simplified', 'regime.general']) assert.ok(T[l].has(`shell.${k}`), k);
  });
}
t('i18n: RU/KZ key sets identical; KZ text differs from RU for every new tool string; KZ uses Kazakh letters', () => {
  const a = flatKeys(dict('ru')), b = flatKeys(dict('kk'));
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  for (const k of Object.keys(a)) if (/^tools\.(marginCalc|markupCalc|roiCalc|kzTax|workingCapital|inventoryTurnover|revenueForecast|profitPlan)\./.test(k) && !/ROI$/.test(a[k])) assert.notEqual(a[k], b[k], k);
  assert.match(JSON.stringify(dict('kk').tools.kzTax), /[әіңғүұқөһ]/);
});
t('KZ tax copy: carries effective date, MRP, thresholds, check date and a primary-source pointer in both languages', () => {
  for (const l of ['ru', 'kk']) { const s = dict(l).tools.kzTax.source; for (const needle of ['01.01.2026', '4 325', '600 000', '10 000', '2026-11-29', 'adilet.zan.kz']) assert.ok(s.includes(needle), `${l} ${needle}`); }
  assert.equal(toolBySlug('kz-tax-load').source.rules, KZ_TAX_RULES.effective);
});
t('isolation: new math stays inside allow-listed pure modules (analytics-core ↔ finance only)', () => {
  const r = checkIsolation(); assert.deepEqual(r.errors, []); assert.deepEqual(r.sharedModules, ['analytics-core.js', 'finance.js', 'utils.js']);
  assert.equal(marginMarkup(0, 1), null);
});
console.log(`site-tools-finance: ${n} checks`);
