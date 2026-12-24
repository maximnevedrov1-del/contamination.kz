// Analytics core: break-even, hourly heatmap, sales by city, month-end forecast, payout calendar.
//   node tests/unit/analytics-core.test.mjs
import assert from 'node:assert/strict';
import { breakEven, hourlyHeatmap, salesByCity, forecastMonthEnd, payoutCalendar } from '../../shared/analytics-core.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
// Local time is UTC+5: 2026-11-16 is a Monday.
const at = (day, hh, mm = 0) => new Date(Date.UTC(2026, 10, day, hh - 5, mm)).toISOString();
const ord = (id, day, hh, amount, extra = {}) => ({ id, kind: 'order', status: 'delivered', date: at(day, hh), amount, ...extra });

t('breakEven: 100 000 fixed, price 10 000, cost 6 000, 10 % commission, 500 delivery → cm 2 500, 40 units, 400 000', () => {
  const r = breakEven({ fixedCosts: 100000, price: 10000, unitCost: 6000, commissionPct: 10, deliveryPerUnit: 500, plannedUnits: 50 });
  assert.deepEqual(r, { contributionPerUnit: 2500, marginPct: 25, units: 40, revenue: 400000, safetyMarginPct: 20 });
});
t('breakEven: rounds units up; zero fixed costs → 0 units', () => {
  assert.equal(breakEven({ fixedCosts: 10001, price: 100, unitCost: 50 }).units, 201);
  assert.equal(breakEven({ fixedCosts: 0, price: 100, unitCost: 50 }).units, 0);
});
t('breakEven: non-positive contribution → units null; invalid input → null', () => {
  assert.equal(breakEven({ fixedCosts: 1000, price: 100, unitCost: 100 }).units, null);
  assert.equal(breakEven({ fixedCosts: 1000, price: 100, unitCost: 95, commissionPct: 10 }).revenue, null);
  assert.equal(breakEven({ fixedCosts: 1000, price: 0, unitCost: 1 }), null);
  assert.equal(breakEven({ fixedCosts: 1000, price: 100, unitCost: 1, commissionPct: 100 }), null);
  assert.equal(breakEven({ fixedCosts: -1, price: 100, unitCost: 1 }), null);
  assert.equal(breakEven(undefined), null);
});

t('heatmap: Monday 14:xx twice, Sunday 23:30 once; cancelled/returns/refusals ignored; local UTC+5', () => {
  const orders = [ord('1', 16, 14, 1000), ord('2', 16, 14, 500), ord('3', 22, 23, 700, { date: at(22, 23, 30) }),
    ord('4', 16, 14, 999, { status: 'cancelled' }), { id: '5', kind: 'return', status: 'returned', date: at(16, 14), amount: 5 }, ord('6', 16, 9, null)];
  const h = hourlyHeatmap(orders);
  assert.equal(h.total, 3);
  assert.equal(h.orders[0][14], 2);
  assert.equal(h.revenue[0][14], 1500);
  assert.equal(h.orders[6][23], 1);
  assert.deepEqual(h.peak, { day: 0, hour: 14, orders: 2 });
  assert.equal(h.maxOrders, 2);
});
t('heatmap: timezone offset moves the bucket across midnight; empty input is all zeros', () => {
  const o = [{ id: '1', kind: 'order', status: 'new', date: '2026-11-16T20:00:00Z', amount: 1 }]; // Mon 20:00 UTC
  assert.equal(hourlyHeatmap(o, { tzOffsetHours: 5 }).orders[1][1], 1); // Tue 01:00
  assert.equal(hourlyHeatmap(o, { tzOffsetHours: 0 }).orders[0][20], 1);
  const e = hourlyHeatmap([]);
  assert.equal(e.total, 0); assert.equal(e.peak, null);
});

t('salesByCity: groups case/space-insensitively, sorts by revenue, shares sum with unknown', () => {
  const o = [ord('1', 1, 10, 3000, { city: 'Алматы' }), ord('2', 2, 10, 2000, { city: ' алматы ' }), ord('3', 3, 10, 4000, { city: 'Астана' }),
    ord('4', 4, 10, 1000), ord('5', 5, 10, 9999, { city: 'Шымкент', status: 'cancelled' })];
  const r = salesByCity(o);
  assert.deepEqual(r.rows.map((x) => [x.city, x.orders, x.revenue]), [['Алматы', 2, 5000], ['Астана', 1, 4000]]);
  assert.deepEqual(r.unknown, { orders: 1, revenue: 1000 });
  assert.deepEqual(r.total, { orders: 4, revenue: 10000 });
  assert.equal(r.rows[0].share, 0.5);
});

t('forecast: day 10 of a 30-day month, 50 000 MTD → 5 000/day → 150 000; low/high from weakest/strongest day', () => {
  const now = Date.UTC(2026, 10, 10, 12); // 17:00 local on 10 Nov
  const o = [];
  for (let d = 1; d <= 10; d++) o.push(ord(`a${d}`, d, 12, d === 1 ? 2000 : d === 2 ? 8000 : 5000 * 1)); // 2000+8000+8×5000 = 50 000
  o.push(ord('x', 9, 12, 1000, { status: 'cancelled' }), ord('prev', 1, 12, 1e6, { date: '2026-10-30T10:00:00Z' }));
  const f = forecastMonthEnd(o, { now });
  assert.equal(f.mtd, 50000); assert.equal(f.elapsedDays, 10); assert.equal(f.remainingDays, 20); assert.equal(f.daysInMonth, 30);
  assert.equal(f.dailyAvg, 5000); assert.equal(f.projected, 150000);
  assert.equal(f.low, 50000 + 2000 * 20); assert.equal(f.high, 50000 + 8000 * 20);
  assert.equal(f.monthStart, '2026-11-01');
});
t('forecast: too few days → no projection; last day → projection equals MTD; February leap handled', () => {
  assert.equal(forecastMonthEnd([ord('1', 2, 10, 100)], { now: Date.UTC(2026, 10, 2, 12) }).projected, null);
  const f = forecastMonthEnd([ord('1', 30, 10, 100)], { now: Date.UTC(2026, 10, 30, 12) });
  assert.equal(f.remainingDays, 0); assert.equal(f.projected, f.mtd);
  assert.equal(forecastMonthEnd([], { now: Date.UTC(2028, 1, 10, 12) }).daysInMonth, 29);
});

const profit = { defaultCommission: 10, byCategory: { Phones: 5 } };
t('payout: net of commission and delivery, lag 3 business days from planned delivery (Fri → Wed)', () => {
  const o = [{ id: '1', kind: 'order', status: 'delivering', date: at(10, 10), amount: 10000,
    entries: [{ sku: 'a', quantity: 1, total: 6000, category: 'Phones' }, { sku: 'b', quantity: 2, total: 4000, category: 'Home' }],
    api: { plannedDeliveryDate: Date.UTC(2026, 10, 13, 7), deliveryCostForSeller: 200 } }]; // Fri 13 Nov
  const r = payoutCalendar(o, profit, { now: Date.UTC(2026, 10, 12, 7), lagDays: 3 });
  // 10000 − (300 + 400) − 200 = 9100 on Wed 18 Nov
  assert.deepEqual(r.days, [{ date: '2026-11-18', amount: 9100, orders: 1, estimated: false }]);
  assert.equal(r.total, 9100); assert.equal(r.orders, 1);
});
t('payout: groups by day, flags missing commission/entries as estimated, skips new/cancelled/past dates', () => {
  const mk = (id, day, amount, extra = {}) => ({ id, kind: 'order', status: 'delivered', date: at(day, 10), amount, api: { plannedDeliveryDate: at(day, 10) }, ...extra });
  const o = [mk('1', 16, 1000), mk('2', 16, 2000, { entries: [{ sku: 'a', quantity: 1, total: 2000, category: 'Phones' }] }),
    mk('3', 16, 500, { status: 'new' }), mk('4', 16, 500, { status: 'cancelled' }), mk('5', 2, 700)];
  const r = payoutCalendar(o, { defaultCommission: null, byCategory: { Phones: 5 } }, { now: Date.UTC(2026, 10, 16, 7), lagDays: 1 });
  assert.deepEqual(r.days, [{ date: '2026-11-17', amount: 3000 - 100, orders: 2, estimated: true }]);
  assert.equal(r.estimatedOrders, 1);
});

console.log(`${n} passed`);
