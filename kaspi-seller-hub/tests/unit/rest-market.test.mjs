// Generic REST marketplace connector (shared/rest-market.js) + provider registry.
//   node tests/unit/rest-market.test.mjs
import assert from 'node:assert/strict';
import { createRestProvider, normalizeConfig } from '../../shared/rest-market.js';
import { providerFor } from '../../shared/marketplaces.js';
import { presetConfig, PRESETS } from '../../shared/market-presets.js';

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
await t('order lines embedded in the order: mapped, PII dropped, total computed', () => {
  const p = createRestProvider({ ...cfg, itemsPath: 'items', itemFields: { sku: 'article', name: 'title', quantity: 'qty', price: 'unit_price' } }, {});
  const it = p.toOrderItem({ ...order(9, 'DONE'), items: [{ article: 'A1', title: 'Cup', qty: 3, unit_price: 100, buyer_note: 'SECRET' }, { article: 'B2', title: 'Pot', qty: 1, unit_price: 50.5 }] });
  assert.deepEqual(it.entries.map((e) => [e.sku, e.name, e.quantity, e.price, e.total]), [['A1', 'Cup', 3, 100, 300], ['B2', 'Pot', 1, 50.5, 50.5]]);
  assert.ok(!JSON.stringify(it).includes('SECRET'));
  assert.equal(it.api.entriesUrl, undefined);
});
await t('order lines by a per-order endpoint: entriesUrl + getEntries (same origin, GET)', async () => {
  const seen = [];
  const f = async (url, init) => { seen.push({ url: new URL(url), init }); return { ok: true, status: 200, json: async () => ({ rows: [{ sku: 'Z9', name: 'Lamp', quantity: 2, price: 10 }] }) }; };
  const p = createRestProvider({ ...cfg, itemsPath: 'rows', entriesPath: '/orders/{id}/lines' }, { fetchImpl: f });
  const it = p.toOrderItem(order(11, 'DONE'));
  assert.equal(it.api.entriesUrl, '/orders/11/lines');
  assert.equal(it.entries, undefined);
  const got = await p.getEntries('tok', { relationships: { entries: { links: { related: it.api.entriesUrl } } } });
  assert.deepEqual(got.map((e) => [e.sku, e.quantity, e.total]), [['Z9', 2, 20]]);
  assert.equal(seen[0].init.method, 'GET');
  assert.equal(seen[0].url.origin, 'https://api.shopx.test');
  assert.throws(() => normalizeConfig({ ...cfg, entriesPath: '/orders/lines' }), /marketConfig/); // {id} required
});
await t('preset Ozon (POST read query): body filled, offset paging, Client-Id header, lines, amount = sum of lines', async () => {
  const seen = [];
  const posting = (n) => ({ posting_number: 'P' + n, status: 'delivered', in_process_at: '2026-12-01T10:00:00Z', analytics_data: { city: 'Moscow', phone: 'SECRET' }, products: [{ offer_id: 'S' + n, name: 'Item', quantity: 2, price: '150.5000' }] });
  const f = async (url, init) => {
    const body = JSON.parse(init.body); seen.push({ url, init, body });
    const rows = body.offset === 0 ? [posting(1), posting(2)] : [posting(3)];
    return { ok: true, status: 200, json: async () => ({ result: { postings: rows, has_next: false } }) };
  };
  const p = createRestProvider({ ...presetConfig('ozon', { clientId: '123' }), pageSize: 2 }, { fetchImpl: f });
  const raw = await p.listOrders('KEY', 7);
  assert.equal(raw.length, 3);
  assert.deepEqual(seen.map((c) => c.body.offset), [0, 2]);
  assert.equal(seen[0].init.method, 'POST');
  assert.equal(seen[0].init.headers['Client-Id'], '123');
  assert.equal(seen[0].init.headers['Api-Key'], 'KEY');
  assert.equal(seen[0].body.limit, 2);
  assert.match(seen[0].body.filter.since, /^\d{4}-\d{2}-\d{2}T/);
  const it = p.toOrderItem(raw[0]);
  assert.deepEqual([it.id, it.status, it.amount, it.city, it.entries[0].sku, it.entries[0].total], ['P1', 'delivered', 301, 'Moscow', 'S1', 301]);
  assert.ok(!JSON.stringify(it).includes('SECRET'));
});
await t('preset Wildberries (GET, one row = one line)', () => {
  const p = createRestProvider(presetConfig('wildberries'), {});
  const it = p.toOrderItem({ srid: 'r1', date: '2026-12-02T08:00:00', isCancel: false, priceWithDisc: 999.5, regionName: 'Moscow', supplierArticle: 'ART', subject: 'Cup', phone: 'SECRET' });
  assert.deepEqual([it.id, it.status, it.amount, it.entries[0].sku, it.entries[0].quantity, it.entries[0].total], ['r1', 'new', 999.5, 'ART', 1, 999.5]);
  assert.equal(p.toOrderItem({ srid: 'r2', isCancel: true, priceWithDisc: 1 }).kind, 'refusal');
  for (const id of Object.keys(PRESETS)) assert.doesNotThrow(() => normalizeConfig(presetConfig(id, { clientId: 'x' })), id);
});
await t('extra headers cannot override the host or cookies; POST needs a body template', () => {
  assert.throws(() => normalizeConfig({ ...cfg, extraHeaders: { Cookie: 'a=b' } }), /marketConfig/);
  assert.throws(() => normalizeConfig({ ...cfg, method: 'POST' }), /marketConfig/);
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
