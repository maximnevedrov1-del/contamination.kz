// FND-045: commission lookup and the order-profit wrapper used by tables and exports (shared/utils.js).
//   node tests/unit/profit-commission.test.mjs
import assert from 'node:assert/strict';
import { commissionPct, orderProfit } from '../../shared/utils.js';
import { orderProfitLegacy } from '../../shared/finance.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('commissionPct: category rate wins, else the default, else null (never 0 by guess)', () => {
  const p = { defaultCommission: 12, byCategory: { Phones: 8.5, Zero: 0 } };
  assert.equal(commissionPct('Phones', p), 8.5);
  assert.equal(commissionPct('Zero', p), 0, 'an explicit 0 % is a real rate');
  assert.equal(commissionPct('Other', p), 12);
  assert.equal(commissionPct('Other', { byCategory: {} }), null);
  assert.equal(commissionPct('Other', undefined), null);
  assert.equal(commissionPct('Phones', { defaultCommission: 'x', byCategory: { Phones: NaN } }), null);
});
const order = (o) => ({ kind: 'order', status: 'delivered', api: { deliveryCostForSeller: 100 }, entries: [{ sku: 'A', category: 'Phones', quantity: 2, total: 2000 }], ...o });
t('orderProfit equals the finance module result (same integer rules) and keeps the tenge shape', () => {
  const costs = { A: 300.5 }; const profit = { defaultCommission: 10, byCategory: { Phones: 5 } };
  const a = orderProfit(order(), costs, profit);
  assert.deepEqual(a, orderProfitLegacy(order(), costs, profit));
  assert.equal(a.revenue, 2000); assert.equal(a.cogs, 601); assert.equal(a.commission, 100); assert.equal(a.delivery, 100); assert.equal(a.profit, 1199); assert.equal(a.complete, true);
});
t('orderProfit: missing cost / rate / delivery → incomplete, no profit figure; non-sales → null', () => {
  const profit = { defaultCommission: 10 };
  assert.equal(orderProfit(order(), {}, profit).profit, null);
  assert.equal(orderProfit(order(), {}, profit).complete, false);
  assert.equal(orderProfit(order(), { A: 1 }, {}).complete, false);
  assert.equal(orderProfit(order({ api: {} }), { A: 1 }, profit).complete, false);
  for (const status of ['cancelled', 'returned', 'refused']) assert.equal(orderProfit(order({ status }), { A: 1 }, profit), null);
  assert.equal(orderProfit(order({ kind: 'return' }), { A: 1 }, profit), null);
});
console.log(`\n${n} passed`);
