// Product and financial analytics (Stage 10): synthetic datasets with hand-computed expected results.
//   node tests/unit/finance.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const F = await import(pathToFileURL(path.join(ROOT, 'shared/finance.js')).href);
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };
const M = (x) => Math.round(x * 100);   // KZT → tiyn, for the expected values below

/* ------------------------------------------------------------------ dataset ------------------------------------------------------------------ */
// Almaty is UTC+5 (since 2024-03-01). Costs: A 100, B 250.50, C 0 (a zero cost is KNOWN), D unknown. Commission: 10 %, Phones 12.5 %.
const costs = { A: 100, B: 250.5, C: 0, E: 400 };
const profit = { defaultCommission: 10, byCategory: { Phones: 12.5 } };
const ent = (sku, quantity, total, category = 'Other', extra = {}) => ({ sku, name: `Product ${sku}`, quantity, price: total / quantity, total, category, ...extra });
const ord = (shopId, id, date, status, entries, delivery, extra = {}) => ({ shopId, id, kind: 'order', status, date, amount: entries.reduce((a, e) => a + e.total, 0), entries, api: delivery == null ? undefined : { deliveryCostForSeller: delivery }, ...extra });
const ORDERS = [
  ord('S1', 'o1', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 2, 1000), ent('B', 1, 500)], 150),
  ord('S1', 'o2', '2026-11-12T10:00:00+05:00', 'delivered', [ent('B', 1, 500, 'Phones')], 0),
  ord('S1', 'o3', '2026-11-15T10:00:00+05:00', 'delivered', [ent('C', 3, 900)], 100),
  ord('S1', 'o4', '2026-11-16T10:00:00+05:00', 'delivered', [ent('D', 1, 1000)], 0),                       // cost of D unknown → incomplete
  ord('S1', 'o5', '2026-11-11T10:00:00+05:00', 'cancelled', [ent('A', 1, 777)], 0, { kind: 'refusal' }),
  ord('S1', 'o6', '2026-11-13T10:00:00+05:00', 'returned', [ent('A', 1, 1000)], 0, { kind: 'return' }),
  ord('S1', 'o7', '2026-11-17T10:00:00+05:00', 'new', [ent('A', 1, 400)], 0),
  ord('S2', 'o1', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 1, 600)], 50),                        // same order id as S1's o1: a DIFFERENT order
  ord('S1', 'o1', '2026-11-10T10:00:00+05:00', 'delivered', [], 150, { amount: 1500 }),                      // duplicate copy of S1/o1 without contents
];
const EXPENSES = [
  { id: 'e1', date: '2026-11-05', kind: 'ads', amount: 200 },
  { id: 'e1', date: '2026-11-05', kind: 'ads', amount: 200 },                                                // duplicate id
  { id: 'e2', date: '2026-11-20', kind: 'other', amount: 100, shopId: 'S1' },
  { id: 'e3', date: '2026-12-02', kind: 'ads', amount: 999 },                                                // outside the period
  { id: 'e4', date: '2026-11-06', kind: 'ads', amount: -5 },                                                 // invalid
  { id: 'e5', date: 'yesterday', kind: 'ads', amount: 5 },                                                   // invalid date
];
const NOV = { from: '2026-11-01', to: '2026-11-30' };
const S = () => F.summarize({ orders: ORDERS, costs, profit, expenses: EXPENSES, taxPct: 3, ...NOV });

await t('money: tiyn integers; 0.1 + 0.2 is exactly 30 tiyn; rounding is half away from zero', () => {
  assert.equal(F.toMinor(0.1) + F.toMinor(0.2), 30); assert.equal(F.toMinor('1234.56'), 123456); assert.equal(F.toMinor(1.005), 101); assert.equal(F.toMinor(-1.005), -101);
  for (const bad of [null, undefined, '', 'x', NaN, Infinity, true]) assert.equal(F.toMinor(bad), null, String(bad));
  assert.equal(F.fromMinor(123456), 1234.56); assert.equal(F.fromMinor(null), null);
  assert.equal(F.applyBp(10, 500), 1, '5 % of 0.10 KZT = 0.005 → 1 tiyn (half up)'); assert.equal(F.applyBp(-10, 500), -1);
  assert.equal(F.applyBp(33333, 1250), 4167, '12.5 % of 333.33 = 41.66625 → 41.67'); assert.equal(F.applyBp(0, 1000), 0);
  assert.equal(F.toBp(12.5), 1250); for (const bad of [-1, 101, 'x', null, NaN]) assert.equal(F.toBp(bad), null);
});
await t('ratio: no denominator → null, never NaN / Infinity / a fake 0', () => {
  assert.equal(F.ratio(5, 0), null); assert.equal(F.ratio(null, 5), null); assert.equal(F.ratio(5, null), null); assert.equal(F.ratio(NaN, 1), null);
  assert.equal(F.ratio(0, 5), 0); assert.equal(F.ratio(1, 3), 0.333333); assert.equal(F.ratio(1, 3, 2), 0.33);
});
await t('allocate: parts sum exactly to the total (largest remainder), weights of 0 handled', () => {
  assert.deepEqual(F.allocate(100, [1, 1, 1]), [34, 33, 33]); assert.deepEqual(F.allocate(0, [3, 5]), [0, 0]); assert.deepEqual(F.allocate(7, [0, 0]), [7, 0]);
  assert.deepEqual(F.allocate(-100, [1, 1, 1]), [-34, -33, -33]); assert.deepEqual(F.allocate(5, []), []);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 500; i++) { const w = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => Math.floor(rnd() * 5000)); const tot = Math.floor(rnd() * 100000); assert.equal(F.allocate(tot, w).reduce((a, b) => a + b, 0), tot); }
});

await t('time zone and date boundaries: the order day is taken in Asia/Almaty, not in UTC or the browser', () => {
  assert.equal(F.dayKey('2026-11-30T19:30:00Z', 'Asia/Almaty'), '2026-12-01'); assert.equal(F.dayKey('2026-11-30T19:30:00Z', 'UTC'), '2026-11-30');
  assert.equal(F.dayKey('2026-11-30T18:59:59Z', 'Asia/Almaty'), '2026-11-30'); assert.equal(F.dayKey('2026-10-31T19:00:00Z', 'Asia/Almaty'), '2026-11-01');
  assert.equal(F.dayKey('2023-12-31T18:30:00Z', 'Asia/Almaty'), '2024-01-01', 'Almaty was UTC+6 until 2024-03-01');
  assert.equal(F.dayKey('garbage'), null); assert.equal(F.dayKey(null), null); assert.equal(F.dayKey('2026-11-01T00:00:00Z', 'No/Such_Zone'), null);
  assert.equal(F.addDays('2026-02-28', 1), '2026-03-01'); assert.equal(F.addDays('2028-02-28', 1), '2028-02-29'); assert.equal(F.spanDays('2026-11-01', '2026-11-30'), 30);
  assert.deepEqual(F.previousPeriod('2026-11-01', '2026-11-30'), { from: '2026-10-02', to: '2026-10-31' });
  assert.ok(F.isDayKey('2026-02-28') && !F.isDayKey('2026-02-30') && !F.isDayKey('2026-2-3') && !F.isDayKey(null));
});
await t('date boundaries: 23:30 on the last day is in, 00:30 on the next day is out; 00:30 on the first day is in', () => {
  const o = (id, d, amt) => ord('S1', id, d, 'delivered', [ent('A', 1, amt)], 0);
  const orders = [o('last', '2026-11-30T23:30:00+05:00', 1000), o('next', '2026-12-01T00:30:00+05:00', 2000), o('first', '2026-11-01T00:30:00+05:00', 3000), o('before', '2026-10-31T23:30:00+05:00', 4000)];
  const r = F.summarize({ orders, costs, profit, ...NOV });
  assert.equal(r.counts.completed, 2); assert.equal(r.excluded.outOfRange, 2); assert.equal(r.revenue.completed, M(4000), 'last (1000) + first (3000)');
  const u = F.summarize({ orders, costs, profit, ...NOV, tz: 'UTC' });   // same instants read in UTC: last 18:30Z and next 19:30Z are both Nov 30; first is Oct 31 19:30Z
  assert.equal(u.revenue.completed, M(3000), 'last (1000) + next (2000): the zone decides the day');
  assert.throws(() => F.summarize({ orders, costs, profit, from: '2026-11-30', to: '2026-11-01' }), /invalid_period/); assert.throws(() => F.summarize({ orders, from: 'x', to: 'y' }), /invalid_period/);
});

await t('known dataset: counts and revenue (completed sales only; cancelled / returned / open reported apart)', () => {
  const s = S();
  assert.deepEqual([s.counts.completed, s.counts.open, s.counts.cancelled, s.counts.returned, s.counts.total], [5, 1, 1, 1, 8]);
  assert.equal(s.counts.unitsSold, 9);
  assert.deepEqual(s.revenue, { completed: M(4500), open: M(400), cancelled: M(777), returned: M(1000) });
  assert.equal(s.aov, M(900));
  assert.equal(s.excluded.duplicates, 1, 'S1/o1 appears twice; S2/o1 is another store\'s order and is NOT a duplicate');
  assert.equal(s.counts.completed, 5);
});
await t('known dataset: COGS, commission, delivery, gross profit, contribution over the fully-known orders', () => {
  const s = S();
  assert.deepEqual([s.coverage.complete, s.coverage.total, s.coverage.ratio], [4, 5, 0.8]);
  assert.equal(s.totals.revenue, M(3500)); assert.equal(s.totals.cogs, M(801)); assert.equal(s.totals.commission, M(362.5)); assert.equal(s.totals.delivery, M(300));
  assert.equal(s.totals.grossProfit, M(2699)); assert.equal(s.totals.contribution, M(2036.5));
  assert.equal(s.totals.grossMargin, F.ratio(2699, 3500)); assert.equal(s.totals.contributionMargin, F.ratio(2036.5, 3500));
  assert.deepEqual(s.incomplete, { orders: 1, revenue: M(1000) });
  assert.deepEqual(s.missing.costSkus, ['D']); assert.deepEqual(s.missing.orders, { cost: 1, rate: 0, delivery: 0, entries: 0 });
});
await t('known dataset: expenses (duplicate id, invalid and out-of-period rows ignored), tax, estimated net profit', () => {
  const s = S();
  assert.equal(s.expenses.ads, M(200)); assert.equal(s.expenses.other, M(100)); assert.equal(s.expenses.total, M(300)); assert.equal(s.expenses.duplicates, 1); assert.equal(s.expenses.invalid, 2);
  assert.equal(s.expenses.unassigned, M(200)); assert.equal(s.expenses.adsRecorded, true);
  assert.deepEqual(s.tax, { pct: 3, value: M(135), onCostedRevenue: M(105), basis: 'estimated' }, 'tax is estimated on ALL completed revenue (4 500); 105 is the share on the costed orders');
  assert.equal(s.netProfit.status, 'partial'); assert.equal(s.netProfit.basis, 'estimated');
  assert.equal(s.netProfit.value, null, 'a net profit exists only when EVERY completed order is fully known'); assert.equal(s.netProfit.margin, null); assert.equal(s.netProfit.beforeTax, null);
  assert.equal(s.netProfit.subset, M(1631.5), 'costed orders only: 2036.5 − 300 − 3 % × 3500'); assert.equal(s.netProfit.excludesAds, false);
  assert.equal(s.basis.cogs, 'actual'); assert.equal(s.basis.commission, 'estimated'); assert.equal(s.basis.contribution, 'estimated'); assert.equal(s.basis.revenue, 'actual');
});
await t('store-level and consolidated profitability add up exactly, stores never mix', () => {
  const s = S();
  const [s1, s2] = s.stores;
  assert.equal(s1.shopId, 'S1'); assert.equal(s2.shopId, 'S2');
  assert.equal(s1.revenue, M(3900)); assert.equal(s1.contribution, M(1646.5)); assert.equal(s1.coverage.complete, 3); assert.equal(s1.expensesAssigned, M(100));
  assert.equal(s2.revenue, M(600)); assert.equal(s2.contribution, M(390)); assert.equal(s2.margin, F.ratio(390, 600));
  assert.equal(s1.contribution + s2.contribution, s.totals.contribution); assert.equal(s1.revenue + s2.revenue, s.revenue.completed);
  const only2 = F.summarize({ orders: ORDERS, costs, profit, ...NOV, shopIds: ['S2'] });
  assert.equal(only2.counts.completed, 1); assert.equal(only2.totals.contribution, M(390)); assert.equal(only2.excluded.otherStore, 8);
});
await t('product-level profitability: per product, delivery allocated by line revenue, sums match the orders', () => {
  const s = S(); const by = Object.fromEntries(s.products.map((p) => [p.key, p]));
  assert.deepEqual([by.A.units, by.A.revenue, by.A.cogs, by.A.commission, by.A.delivery, by.A.contribution], [3, M(1600), M(300), M(160), M(150), M(990)]);
  assert.equal(by.A.margin, F.ratio(990, 1600)); assert.deepEqual(by.A.shops, ['S1', 'S2']);
  assert.deepEqual([by.B.revenue, by.B.cogs, by.B.commission, by.B.delivery, by.B.contribution], [M(1000), M(501), M(112.5), M(50), M(336.5)]);
  assert.deepEqual([by.C.cogs, by.C.contribution], [0, M(710)]);
  assert.equal(by.D.known, false); assert.equal(by.D.contribution, null); assert.equal(by.D.margin, null); assert.equal(by.D.revenue, M(1000));
  assert.equal(by.A.contribution + by.B.contribution + by.C.contribution, s.totals.contribution);
});
await t('ABC analysis by revenue: class by cumulative share before the item; 80.0 % exactly is already B; ties by key', () => {
  const s = S(); const a = F.abcAnalysis(s.products, 'revenue');
  assert.deepEqual(a.rows.map((r) => [r.key, r.class]), [['A', 'A'], ['B', 'A'], ['D', 'A'], ['C', 'B']]);
  assert.equal(a.total, M(4500)); assert.equal(a.rows[3].cumulative, 1); assert.equal(a.rows[0].share, F.ratio(1600, 4500));
});
await t('ABC analysis by profit: only products with known, positive profit; unknown ones are counted as excluded', () => {
  const s = S(); const a = F.abcAnalysis(s.products, 'contribution');
  assert.deepEqual(a.rows.map((r) => [r.key, r.class]), [['A', 'A'], ['C', 'A'], ['B', 'B']]); assert.equal(a.excluded, 1);
  assert.deepEqual(F.abcAnalysis([], 'revenue'), { metric: 'revenue', total: 0, rows: [], excluded: 0 });
  assert.equal(F.abcAnalysis([{ key: 'z', revenue: 0 }], 'revenue').rows.length, 0);
});
await t('most profitable and unprofitable products', () => {
  const extra = ord('S1', 'o8', '2026-11-18T10:00:00+05:00', 'delivered', [ent('E', 1, 300)], 0);   // sold below cost: 300 − 400 − 30 = −130
  const s = F.summarize({ orders: [...ORDERS, extra], costs, profit, ...NOV });
  const r = F.rankProducts(s.products, 2);
  assert.deepEqual(r.top.map((p) => p.key), ['A', 'C']); assert.deepEqual(r.unprofitable.map((p) => [p.key, p.contribution]), [['E', M(-130)]]); assert.equal(r.unknown, 1);
  assert.equal(s.totals.contribution, M(2036.5 - 130));
  const negMargin = s.products.find((p) => p.key === 'E').margin; assert.equal(negMargin, F.ratio(-130, 300));
});

await t('missing inputs are never zero: no costs → coverage 0, profit unknown (null), not a confirmed 0', () => {
  const s = F.summarize({ orders: ORDERS, costs: {}, profit, ...NOV });
  assert.equal(s.coverage.complete, 0); assert.equal(s.netProfit.value, null); assert.equal(s.netProfit.status, 'unknown'); assert.equal(s.netProfit.margin, null);
  assert.deepEqual(s.missing.costSkus, ['A', 'B', 'C', 'D']); assert.equal(s.totals.contributionMargin, null); assert.equal(s.revenue.completed, M(4500), 'revenue is still known');
  assert.ok(s.products.every((p) => p.contribution === null));
});
await t('missing commission rate → incomplete (rate is never assumed 0)', () => {
  const s = F.summarize({ orders: ORDERS, costs, profit: { defaultCommission: null, byCategory: { Phones: 12.5 } }, ...NOV });
  assert.equal(s.coverage.complete, 1, 'only the Phones order has a rate'); assert.deepEqual(s.missing.categoriesWithoutRate, ['Other']);
});
await t('missing delivery is unknown, not 0; a seller default makes it estimated', () => {
  const dom = [ord('S1', 'd1', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 1, 1000)], null)];   // no api block (read from the cabinet page)
  const a = F.summarize({ orders: dom, costs, profit, ...NOV });
  assert.equal(a.coverage.complete, 0); assert.equal(a.missing.orders.delivery, 1);
  const b = F.summarize({ orders: dom, costs, profit: { ...profit, defaultDelivery: 70 }, ...NOV });
  assert.equal(b.coverage.complete, 1); assert.equal(b.totals.delivery, M(70)); assert.equal(b.basis.delivery, 'mixed'); assert.equal(b.missing.estimatedDeliveryOrders, 1);
  assert.equal(b.totals.contribution, M(1000 - 100 - 100 - 70));
  const c = F.summarize({ orders: [ord('S1', 'd2', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 1, 1000)], 0)], costs, profit, ...NOV });
  assert.equal(c.coverage.complete, 1, 'an API delivery cost of 0 is a KNOWN zero'); assert.equal(c.basis.delivery, 'actual');
});
await t('an order without contents is counted as revenue (its known total) but never as profit', () => {
  const o = [ord('S1', 'x', '2026-11-10T10:00:00+05:00', 'delivered', [], 0, { amount: 1234.5 })];
  const s = F.summarize({ orders: o, costs, profit, ...NOV });
  assert.equal(s.revenue.completed, M(1234.5)); assert.equal(s.coverage.complete, 0); assert.equal(s.missing.orders.entries, 1);
});

await t('commission change: 10 % → 15 % changes commission and profit by exactly the difference', () => {
  const one = [ORDERS[0]];
  const a = F.summarize({ orders: one, costs, profit: { defaultCommission: 10, byCategory: {} }, ...NOV });
  const b = F.summarize({ orders: one, costs, profit: { defaultCommission: 15, byCategory: {} }, ...NOV });
  assert.equal(a.totals.commission, M(150)); assert.equal(b.totals.commission, M(225)); assert.equal(a.totals.contribution - b.totals.contribution, M(75));
  assert.equal(a.totals.cogs, b.totals.cogs);
});
await t('rounding: per-line half-up; many small lines never drift (integer sums)', () => {
  const lines = Array.from({ length: 3 }, (_, i) => ent(`R${i}`, 1, 33.33));
  const o = [ord('S1', 'r', '2026-11-10T10:00:00+05:00', 'delivered', lines, 0)];
  const c = Object.fromEntries(lines.map((l) => [l.sku, 10]));
  const s = F.summarize({ orders: o, costs: c, profit: { defaultCommission: 10, byCategory: {} }, ...NOV });
  assert.equal(s.totals.revenue, 9999); assert.equal(s.totals.commission, 3 * 333); assert.equal(s.totals.cogs, 3000); assert.equal(Number.isInteger(s.totals.contribution), true);
  const many = Array.from({ length: 1000 }, (_, i) => ord('S1', `m${i}`, '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 1, 0.1)], 0));
  const m = F.summarize({ orders: many, costs: { A: 0.05 }, profit: { defaultCommission: 0, byCategory: {} }, ...NOV });
  assert.equal(m.totals.revenue, 10000, '1000 × 0.10 KZT is exactly 100.00 (a float sum gives 100.00000000000007)'); assert.equal(m.totals.cogs, 5000);
});
await t('partial refunds: only the units sent back reduce revenue, cost and commission; a full refund leaves nothing', () => {
  const o = [ord('S1', 'p', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 4, 400, 'Other', { refundedQty: 1 })], 0)];
  const s = F.summarize({ orders: o, costs, profit, ...NOV });
  assert.equal(s.totals.revenue, M(300)); assert.equal(s.totals.cogs, M(300)); assert.equal(s.totals.commission, M(30)); assert.equal(s.counts.unitsSold, 3);
  const all = F.summarize({ orders: [ord('S1', 'q', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 2, 200, 'Other', { refundedQty: 2 })], 0)], costs, profit, ...NOV });
  assert.equal(all.totals.revenue, 0); assert.equal(all.counts.unitsSold, 0);
  const over = F.summarize({ orders: [ord('S1', 'q2', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 2, 200, 'Other', { refundedQty: 9 })], 0)], costs, profit, ...NOV });
  assert.equal(over.totals.revenue, 0, 'refunded units are capped at the quantity');
});
await t('cancellations and returns never become revenue; their value is reported separately', () => {
  const o = [ord('S1', 'c', '2026-11-10T10:00:00+05:00', 'cancelled', [ent('A', 1, 500)], 0, { kind: 'refusal' }), ord('S1', 'r', '2026-11-10T10:00:00+05:00', 'returned', [ent('A', 1, 700)], 0, { kind: 'return' }),
    ord('S1', 'u', '2026-11-10T10:00:00+05:00', 'weird-status', [ent('A', 1, 300)], 0)];
  const s = F.summarize({ orders: o, costs, profit, ...NOV });
  assert.deepEqual([s.counts.completed, s.counts.cancelled, s.counts.returned, s.counts.open], [0, 1, 1, 1]); assert.equal(s.revenue.completed, 0); assert.equal(s.revenue.cancelled, M(500)); assert.equal(s.revenue.returned, M(700));
  assert.equal(F.classify({ status: 'refused' }), 'cancelled'); assert.equal(F.classify(null), null);
});

await t('zero denominators: no sales → every ratio is null, nothing is NaN', () => {
  const s = F.summarize({ orders: [], costs, profit, ...NOV });
  assert.equal(s.aov, null); assert.equal(s.coverage.ratio, null); assert.equal(s.totals.grossMargin, null); assert.equal(s.totals.contributionMargin, null); assert.equal(s.netProfit.value, null); assert.equal(s.netProfit.status, 'none');
  assert.deepEqual(s.products, []); assert.deepEqual(s.stores, []);
  JSON.stringify(s, (k, v) => { if (typeof v === 'number') assert.ok(Number.isFinite(v), k); return v; });
  const zeroRev = F.summarize({ orders: [ord('S1', 'z', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 1, 0)], 0)], costs, profit, ...NOV });
  assert.equal(zeroRev.totals.grossMargin, null, 'revenue 0 → margin undefined, not 0');
});
await t('tax is only an estimate and only when the seller gave a rate; none otherwise', () => {
  const FULL = ORDERS.filter((o) => ['o1', 'o2', 'o3'].includes(o.id) && o.entries.length || o.shopId === 'S2');   // only fully-known completed orders
  const s = F.summarize({ orders: FULL, costs, profit, ...NOV });
  assert.deepEqual(s.tax, { pct: null, value: null, onCostedRevenue: null, basis: 'none' }); assert.equal(s.netProfit.status, 'complete'); assert.equal(s.netProfit.value, M(2036.5)); assert.equal(s.netProfit.excludesAds, true, 'no advertising recorded → the figure says so');
  assert.equal(F.summarize({ orders: FULL, costs, profit, ...NOV, taxPct: 0 }).tax.value, 0); assert.equal(F.summarize({ orders: FULL, costs, profit, ...NOV, taxPct: 150 }).tax.basis, 'none');
  assert.equal(F.summarize({ orders: FULL, costs, profit, ...NOV, taxPct: 3 }).netProfit.value, M(2036.5 - 3500 * 0.03), 'complete: net = contribution − tax on all completed revenue');
});

await t('period comparison: previous period of the same length; relative change is null when the previous value is 0', () => {
  const oct = [ord('S1', 'k1', '2026-10-20T10:00:00+05:00', 'delivered', [ent('A', 1, 1000)], 0), ord('S1', 'k2', '2026-10-25T10:00:00+05:00', 'delivered', [ent('B', 1, 500)], 0)];
  const cur = F.summarize({ orders: [...ORDERS, ...oct], costs, profit, ...NOV });
  const pp = F.previousPeriod(NOV.from, NOV.to); const prev = F.summarize({ orders: [...ORDERS, ...oct], costs, profit, ...pp });
  const c = F.comparePeriods(cur, prev);
  assert.equal(c.revenue.cur, M(4500)); assert.equal(c.revenue.prev, M(1500)); assert.equal(c.revenue.delta, M(3000)); assert.equal(c.revenue.deltaPct, 2);
  assert.equal(c.completed.delta, 3); assert.equal(c.aov.prev, M(750));
  const none = F.comparePeriods(cur, F.summarize({ orders: [], costs, profit, from: '2026-09-01', to: '2026-09-30' }));
  assert.equal(none.revenue.prev, 0); assert.equal(none.revenue.deltaPct, null); assert.equal(none.aov.delta, null); assert.equal(none.netProfit.delta, null);
  assert.equal(c.comparable, false, 'November has an order with an unknown cost');
  const clean = F.comparePeriods(F.summarize({ orders: oct, costs, profit, from: '2026-10-01', to: '2026-10-31' }), F.summarize({ orders: [], costs, profit, from: '2026-09-01', to: '2026-09-30' }));
  assert.equal(clean.comparable, false, 'no completed sales in the previous period → there is no profit to compare');
});

await t('isolation: orders without a store are excluded, never attached to one; same order id in two stores is two orders', () => {
  const s = F.summarize({ orders: [{ ...ORDERS[0], shopId: undefined }, { ...ORDERS[0], shopId: '' }, ORDERS[0], { ...ORDERS[0], shopId: 'S2' }], costs, profit, ...NOV });
  assert.equal(s.excluded.noStore, 2); assert.equal(s.counts.completed, 2); assert.deepEqual(s.stores.map((x) => x.shopId), ['S1', 'S2']);
  const other = F.summarize({ orders: ORDERS, costs, profit, ...NOV, shopIds: ['NOPE'] }); assert.equal(other.counts.total, 0);
});
await t('bad rows never throw: junk orders, dates, entries, expenses', () => {
  const junk = [null, undefined, {}, { id: 1 }, { shopId: 'S', id: 'a', date: 'nope', status: 'delivered' }, { shopId: 'S', id: 'b', date: '2026-11-10T10:00:00Z', status: 'delivered', entries: [{}, { sku: 'A', quantity: -3, total: 'x' }, null].filter(Boolean) }];
  const s = F.summarize({ orders: junk, costs, profit, expenses: [null, {}, { id: 1, date: '2026-11-10', amount: 'x' }], ...NOV });
  assert.ok(s.excluded.noId + s.excluded.noStore + s.excluded.noDate >= 4); assert.ok(Number.isFinite(s.revenue.completed));
});

await t('the legacy order helper (tables, order card, exports) uses the same integer arithmetic and the same completeness rule', () => {
  const a = F.orderProfitLegacy(ORDERS[0], costs, profit);
  assert.deepEqual(a, { revenue: 1500, cogs: 450.5, commission: 150, delivery: 150, profit: 749.5, margin: F.ratio(749.5, 1500), complete: true });
  assert.equal(F.orderProfitLegacy(ORDERS[3], costs, profit).complete, false); assert.equal(F.orderProfitLegacy(ORDERS[3], costs, profit).margin, null); assert.equal(F.orderProfitLegacy(ORDERS[3], costs, profit).profit, null, 'an incomplete order has no profit figure');
  assert.equal(F.orderProfitLegacy(ORDERS[4], costs, profit), null); assert.equal(F.orderProfitLegacy(ORDERS[5], costs, profit), null); assert.equal(F.orderProfitLegacy({ kind: 'order', status: 'delivered', entries: [] }, costs, profit), null);
  const sum = F.summarize({ orders: ORDERS.slice(0, 3), costs, profit, ...NOV });
  assert.equal(Math.round(ORDERS.slice(0, 3).reduce((x, o) => x + F.orderProfitLegacy(o, costs, profit).profit, 0) * 100), sum.totals.contribution);
});

await t('CSV export carries the same numbers as the summary; text cells cannot become formulas; unknown = empty', () => {
  const s = S();
  s.products[0].name = '=HYPERLINK("http://x")'; s.products[1].name = 'Name, with "quotes"';
  const csv = F.financeCsv(s); const lines = csv.split('\r\n');
  const get = (k) => lines.find((l) => l.startsWith(`summary,${k},`)).split(',')[2];
  assert.equal(get('revenue_completed'), '4500.00'); assert.equal(get('cogs'), '801.00'); assert.equal(get('gross_profit'), '2699.00'); assert.equal(get('contribution'), '2036.50');
  assert.equal(get('net_profit'), ''); assert.equal(get('net_profit_costed_orders_only'), '1631.50'); assert.equal(get('tax'), '135.00'); assert.equal(get('advertising'), '200.00'); assert.equal(get('aov'), '900.00'); assert.equal(get('timezone'), 'Asia/Almaty');
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/x""\)"/); assert.match(csv, /"Name, with ""quotes"""/);
  const d = lines.find((l) => l.startsWith('product,D,')); assert.match(d, /,,,,,no$/, 'unknown profit cells are empty and flagged');
  assert.ok(csv.endsWith('\r\n')); assert.ok(!/NaN|undefined|Infinity/.test(csv));
  assert.equal(F.financeCsv(F.summarize({ orders: [], costs, profit, ...NOV })).includes('net_profit,,'), true);
});

await t('partial refunds are exact for quantities that do not divide evenly (1 of 3, 2 of 7)', () => {
  const r = (q, rf, tot) => F.summarize({ orders: [ord('S1', 'x', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', q, tot, 'Other', { refundedQty: rf })], 0)], costs, profit: { defaultCommission: 0, byCategory: {} }, ...NOV });
  assert.equal(r(3, 1, 900).totals.revenue, M(600), '2/3 of 900.00 is exactly 600.00 (not 600.03)');
  assert.equal(r(7, 2, 1000).totals.revenue, 71429, '5/7 of 1000.00 = 714.2857… → 714.29');
  assert.equal(r(3, 1, 1000000).totals.revenue, M(666666.67), 'no drift on a large line');
});
await t('CSV never writes an unknown as 0.00 and matches the screen: no costs → empty cells; no advertising → empty', () => {
  const s = F.summarize({ orders: ORDERS, costs: {}, profit, ...NOV }); const csv = F.financeCsv(s); const get = (k) => csv.split('\r\n').find((l) => l.startsWith(`summary,${k},`)).split(',')[2];
  for (const k of ['cogs', 'gross_profit', 'commission', 'delivery', 'contribution', 'net_profit', 'revenue_costed', 'advertising', 'other_expenses', 'tax']) assert.equal(get(k), '', k);
  assert.equal(get('revenue_completed'), '4500.00', 'revenue is known');
  assert.match(csv.split('\r\n').find((l) => l.startsWith('store,S2,')), /^store,S2,1,600\.00,1,,,,1?/, 'per-store profit cells are empty too');
  assert.equal(s.totals.grossProfit, null); assert.equal(s.stores[0].contribution, null);
});
await t('CSV with ";" uses a decimal comma (RU/KK spreadsheets), with "," a decimal point', () => {
  const s = S(); const a = F.financeCsv(s, { sep: ';' }); const b = F.financeCsv(s);
  assert.match(a, /summary;revenue_completed;4500,00;actual/); assert.match(a, /summary;gross_margin_pct;77,11/); assert.match(b, /summary,revenue_completed,4500\.00,actual/);
});
await t('profit comparison only when BOTH periods are fully costed; revenue and counts are always compared', () => {
  const FULLNOV = ORDERS.filter((o) => ['o1', 'o2', 'o3'].includes(o.id) && o.entries.length || o.shopId === 'S2');
  const oct = [ord('S1', 'k1', '2026-10-20T10:00:00+05:00', 'delivered', [ent('A', 1, 1000)], 0)];
  const costed = F.comparePeriods(F.summarize({ orders: [...FULLNOV, ...oct], costs, profit, ...NOV }), F.summarize({ orders: [...FULLNOV, ...oct], costs, profit, ...F.previousPeriod(NOV.from, NOV.to) }));
  assert.equal(costed.comparable, true); assert.notEqual(costed.grossProfit.delta, null);
  const noCostsPrev = F.comparePeriods(F.summarize({ orders: [...FULLNOV, ...oct], costs, profit, ...NOV }), F.summarize({ orders: [ord('S1', 'k2', '2026-10-20T10:00:00+05:00', 'delivered', [ent('Z', 1, 700)], 0)], costs, profit, ...F.previousPeriod(NOV.from, NOV.to) }));
  assert.equal(noCostsPrev.comparable, false); assert.equal(noCostsPrev.grossProfit.delta, null); assert.equal(noCostsPrev.contribution.delta, null); assert.equal(noCostsPrev.netProfit.delta, null);
  assert.equal(noCostsPrev.revenue.prev, M(700)); assert.notEqual(noCostsPrev.revenue.delta, null, 'revenue is compared regardless');
});
await t('one order, one outcome: the same order in the orders and returns lists is counted ONCE, as the strongest status', () => {
  const sold = ord('S1', 'dup', '2026-11-10T10:00:00+05:00', 'delivered', [ent('A', 1, 1000)], 0);
  const back = { ...sold, kind: 'return', status: 'returned' };
  for (const list of [[sold, back], [back, sold]]) { const r = F.summarize({ orders: list, costs, profit, ...NOV }); assert.deepEqual([r.counts.completed, r.counts.returned], [0, 1]); assert.equal(r.revenue.completed, 0); }
  const backNoEntries = { ...back, entries: [] };
  const r2 = F.summarize({ orders: [sold, backNoEntries], costs, profit, ...NOV }); assert.deepEqual([r2.counts.completed, r2.counts.returned], [0, 1]); assert.equal(r2.revenue.returned, M(1000), 'the contents come from the richest copy');
  const canc = { ...sold, kind: 'refusal', status: 'cancelled' }; const r3 = F.summarize({ orders: [sold, canc], costs, profit, ...NOV }); assert.deepEqual([r3.counts.completed, r3.counts.cancelled], [0, 1]);
  assert.equal(F.summarize({ orders: [sold, sold, sold], costs, profit, ...NOV }).counts.completed, 1);
});
await t('net profit: only "complete" when every completed order is known; otherwise null + a labelled costed-orders figure; advertising absence is flagged', () => {
  const partial = S(); assert.equal(partial.netProfit.value, null); assert.equal(partial.netProfit.status, 'partial'); assert.notEqual(partial.netProfit.subset, null);
  const FULLNOV = ORDERS.filter((o) => ['o1', 'o2', 'o3'].includes(o.id) && o.entries.length || o.shopId === 'S2');
  const withAds = F.summarize({ orders: FULLNOV, costs, profit, expenses: [{ id: 'a', date: '2026-11-05', kind: 'ads', amount: 100 }], ...NOV });
  assert.equal(withAds.netProfit.status, 'complete'); assert.equal(withAds.netProfit.excludesAds, false); assert.equal(withAds.netProfit.value, M(1936.5)); assert.equal(withAds.netProfit.subset, null);
  assert.equal(F.summarize({ orders: FULLNOV, costs, profit, ...NOV }).netProfit.excludesAds, true);
});
await t('expenses scope: unassigned expenses are not charged to a single store; other stores\' expenses never leak in', () => {
  const ex = [{ id: 'u', date: '2026-11-05', kind: 'ads', amount: 200 }, { id: 's1', date: '2026-11-06', kind: 'other', amount: 50, shopId: 'S1' }, { id: 's9', date: '2026-11-06', kind: 'other', amount: 999, shopId: 'S9' }];
  const all = F.summarize({ orders: ORDERS, costs, profit, expenses: ex, ...NOV, shopIds: ['S1', 'S2'] });
  assert.equal(all.expenses.total, M(250), 'S9 is not among the selected stores'); assert.equal(all.expenses.unassigned, M(200));
  const one = F.summarize({ orders: ORDERS, costs, profit, expenses: ex, ...NOV, shopIds: ['S1'], includeUnassigned: false });
  assert.equal(one.expenses.total, M(50)); assert.equal(one.expenses.unassignedHidden, M(200)); assert.equal(one.expenses.unassigned, 0);
  const two = F.summarize({ orders: ORDERS, costs, profit, expenses: ex, ...NOV, shopIds: ['S2'], includeUnassigned: false });
  assert.equal(two.expenses.total, 0, 'the same 200 is not charged to S2 as well');
});
await t('a line with no amount at all is a missing input (the order is incomplete), not a confirmed 0', () => {
  const o = [ord('S1', 'na', '2026-11-10T10:00:00+05:00', 'delivered', [{ sku: 'A', name: 'A', quantity: 1, category: 'Other' }], 0)];
  const s = F.summarize({ orders: o, costs, profit, ...NOV });
  assert.equal(s.coverage.complete, 0); assert.equal(s.missing.orders.entries, 1);
});
await t('counters: an order without an id is counted as noId, not as noDate', () => {
  const s = F.summarize({ orders: [{ shopId: 'S', status: 'delivered', date: '2026-11-10T10:00:00Z' }, { shopId: 'S', id: 'b', date: 'bad' }], costs, profit, ...NOV });
  assert.equal(s.excluded.noId, 1); assert.equal(s.excluded.noDate, 1);
});

await t('invariants on 600 random orders: stores add up to the total, shuffling changes nothing, products add up, nothing is NaN', () => {
  let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const skus = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']; const cs = { P1: 120.55, P2: 99.99, P3: 0, P4: 1500, P5: 33.33 };   // P6 has no cost
  const cats = ['Phones', 'Other', 'Home', 'Toys']; const pr = { defaultCommission: 9.5, byCategory: { Phones: 12, Toys: 7.25 } };
  const statuses = ['delivered', 'delivered', 'delivered', 'delivered', 'cancelled', 'returned', 'new', 'packed'];
  const orders = Array.from({ length: 600 }, (_, i) => {
    const day = 1 + Math.floor(rnd() * 31); const lines = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => { const q = 1 + Math.floor(rnd() * 4); const sku = skus[Math.floor(rnd() * 6)]; return ent(sku, q, Math.round(rnd() * 90000) / 100 + 1, cats[Math.floor(rnd() * 4)]); });
    const st = statuses[Math.floor(rnd() * statuses.length)];
    return ord(`S${1 + Math.floor(rnd() * 3)}`, `r${i}`, `2026-10-${String(day).padStart(2, '0')}T${String(Math.floor(rnd() * 24)).padStart(2, '0')}:15:00+05:00`, st, lines, rnd() < 0.8 ? Math.round(rnd() * 500) : null, st === 'cancelled' ? { kind: 'refusal' } : st === 'returned' ? { kind: 'return' } : {});
  });
  const full = F.summarize({ orders, costs: cs, profit: { ...pr, defaultDelivery: 100 }, from: '2026-10-01', to: '2026-10-31' });
  const shuffled = [...orders].sort(() => rnd() - 0.5);
  assert.deepEqual(F.summarize({ orders: shuffled, costs: cs, profit: { ...pr, defaultDelivery: 100 }, from: '2026-10-01', to: '2026-10-31' }), full);
  assert.equal(full.stores.reduce((a, s) => a + s.revenue, 0), full.revenue.completed); assert.equal(full.stores.reduce((a, s) => a + s.contribution, 0), full.totals.contribution);
  assert.equal(full.stores.reduce((a, s) => a + s.count.completed, 0), full.counts.completed);
  assert.equal(full.products.reduce((a, p) => a + p.revenue, 0), full.revenue.completed, 'every sold line belongs to a product');
  assert.equal(full.products.reduce((a, p) => a + p.units, 0), full.counts.unitsSold);
  const perStoreSummaries = ['S1', 'S2', 'S3'].map((id) => F.summarize({ orders, costs: cs, profit: { ...pr, defaultDelivery: 100 }, from: '2026-10-01', to: '2026-10-31', shopIds: [id] }));
  assert.equal(perStoreSummaries.reduce((a, s) => a + s.totals.contribution, 0), full.totals.contribution);
  assert.equal(perStoreSummaries.reduce((a, s) => a + s.counts.total, 0), full.counts.total);
  JSON.stringify(full, (k, v) => { if (typeof v === 'number') assert.ok(Number.isFinite(v), k); return v; });
  assert.ok(full.coverage.complete > 0 && full.coverage.complete < full.coverage.total);
  const idsKnown = full.products.filter((p) => p.known); assert.ok(idsKnown.length > 0 && idsKnown.length < full.products.length);
  const dayWise = F.summarize({ orders, costs: cs, profit: { ...pr, defaultDelivery: 100 }, from: '2026-10-01', to: '2026-10-15' }); const dayWise2 = F.summarize({ orders, costs: cs, profit: { ...pr, defaultDelivery: 100 }, from: '2026-10-16', to: '2026-10-31' });
  assert.equal(dayWise.revenue.completed + dayWise2.revenue.completed, full.revenue.completed, 'adjacent periods partition the data with no overlap or gap');
  assert.equal(dayWise.totals.contribution + dayWise2.totals.contribution, full.totals.contribution);
});

console.log(`\n${n} passed`);
