// Generic REST marketplace connector (shared/rest-market.js) + provider registry.
//   node tests/unit/rest-market.test.mjs
import assert from 'node:assert/strict';
import { createRestProvider, normalizeConfig } from '../../shared/rest-market.js';
import { providerFor } from '../../shared/marketplaces.js';

let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '-', e.message); } };

const cfg = {
  name: 'Shop X', baseUrl: 'https://api.shopx.test/v2/', authHeader: 'X-Api-Key', authPrefix: '', ordersPath: '/orders', listPath: 'data.orders',
  fromParam: 'from', toParam: 'to', dateFormat: 'unix', pageParam: 'page', pageSizeParam: 'limit', firstPage: 1, pageSize: 2,
  fields: { id: 'number', date: 'created', status: 'state', amount: 'sum.total', city: 'ship.city' },
  statusMap: { PAID: 'new', DONE: 'delivered', CANC: 'cancelled', RET: 'returned' }, orderUrl: 'https://shopx.test/o/{id}',
};
const order = (n, state) => ({ number: n, created: 1_700_000_000, state, sum: { total: 1500 }, ship: { city: 'Almaty', street: 'SECRET', phone: '777' }, buyer: { name: 'SECRET' } });
const calls = [];
const mk = (pages) => async (url, init) => {
  calls.push({ url: new URL(url), init });
  const page = Number(new URL(url).searchParams.get('page'));
  return { ok: true, status: 200, json: async () => ({ data: { orders: pages[page - 1] || [] } }) };
};

await t('config validation', () => {
  assert.throws(() => normalizeConfig({ ...cfg, baseUrl: 'http://evil.test' }), /marketConfig/);
  assert.throws(() => normalizeConfig({ ...cfg, ordersPath: 'orders' }), /marketConfig/);
  assert.throws(() => normalizeConfig({ ...cfg, statusMap: { A: 'weird' } }), /marketConfig/);
  assert.throws(() => normalizeConfig({ ...cfg, authHeader: 'Bad Header\r\nX: y' }), /marketConfig/);
  assert.equal(normalizeConfig(cfg).baseUrl, 'https://api.shopx.test/v2');
  assert.throws(() => normalizeConfig({ ...cfg, baseUrl: 'http://api.shopx.test' }), /marketConfig/);
});
await t('lists all pages, sends token header, GET only, no cookies', async () => {
  calls.length = 0;
  const p = createRestProvider(cfg, { fetchImpl: mk([[order(1, 'PAID'), order(2, 'DONE')], [order(3, 'CANC')]]) });
  const raw = await p.listOrders('TOK', 7);
  assert.equal(raw.length, 3);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers['X-Api-Key'], 'TOK');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].url.origin, 'https://api.shopx.test');
  assert.equal(calls[0].url.pathname, '/v2/orders');
  assert.equal(calls[0].url.searchParams.get('page'), '1');
});
await t('toOrderItem normalizes and drops buyer PII', () => {
  const p = createRestProvider(cfg, {});
  const it = p.toOrderItem(order(7, 'CANC'));
  assert.deepEqual([it.id, it.status, it.kind, it.amount, it.city], ['7', 'cancelled', 'refusal', 1500, 'Almaty']);
  assert.equal(it.date, new Date(1_700_000_000_000).toISOString());
  assert.equal(it.url, 'https://shopx.test/o/7');
  assert.ok(!JSON.stringify(it).includes('SECRET'));
  assert.equal(p.toOrderItem(order(8, 'WEIRD')).status, 'unknown');
});
await t('error mapping: 401, format', async () => {
  const p = createRestProvider(cfg, { fetchImpl: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(p.verifyToken('x'), (e) => e.code === 'apiUnauthorized');
  const q = createRestProvider(cfg, { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ nope: 1 }) }) });
  await assert.rejects(q.verifyToken('x'), (e) => e.code === 'apiFormat');
});
await t('registry: kaspi stays on K, custom stores get a REST provider', () => {
  const K = { id: 'kaspi' };
  assert.equal(providerFor(K, { api: {} }, false), K);
  const prov = providerFor(K, { api: { marketplace: 'custom', market: normalizeConfig(cfg) } }, true);
  assert.notEqual(prov, K);
  assert.equal(typeof prov.listOrders, 'function');
});

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
