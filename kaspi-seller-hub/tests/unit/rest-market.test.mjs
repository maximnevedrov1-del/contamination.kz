// Generic REST marketplace connector (shared/rest-market.js) + provider registry.
//   node tests/unit/rest-market.test.mjs
import assert from 'node:assert/strict';
import { createRestProvider, normalizeConfig, bundleToken, tokenLabel, diagnoseItems } from '../../shared/rest-market.js';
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
  for (const id of Object.keys(PRESETS)) assert.doesNotThrow(() => normalizeConfig(presetConfig(id, { clientId: 'x', shop: 'demo', site: 'shop.example.com', campaignId: '123' })), id);
});
await t('preset Shopify: Link-header cursor paging, filters only on the first request, minimal fields, token header', async () => {
  const seen = [];
  const f = async (url, init) => {
    seen.push({ url: new URL(url), init });
    const first = seen.length === 1;
    return {
      ok: true, status: 200,
      headers: { get: (h) => (h.toLowerCase() === 'link' && first ? '<https://demo.myshopify.com/admin/api/2026-10/orders.json?limit=2&page_info=ABC>; rel="next"' : '') },
      json: async () => ({ orders: first ? [{ id: 1, created_at: '2026-12-01T10:00:00Z', financial_status: 'paid', total_price: '30.00', shipping_address: { city: 'Berlin', phone: 'SECRET' }, line_items: [{ sku: 'A', title: 'Mug', quantity: 3, price: '10.00' }] }, { id: 2 }] : [{ id: 3 }] }),
    };
  };
  const p = createRestProvider({ ...presetConfig('shopify', { shop: 'https://demo.myshopify.com/' }), pageSize: 2 }, { fetchImpl: f });
  const raw = await p.listOrders('shpat_x', 30);
  assert.equal(raw.length, 3);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].url.origin, 'https://demo.myshopify.com');
  assert.equal(seen[0].url.searchParams.get('status'), 'any');
  assert.ok(seen[0].url.searchParams.get('created_at_min'));
  assert.ok(!seen[0].url.searchParams.get('fields').includes('email'));
  assert.equal(seen[1].url.searchParams.get('page_info'), 'ABC');
  assert.equal(seen[1].url.searchParams.get('created_at_min'), null); // Shopify rejects filters together with page_info
  assert.equal(seen[0].init.headers['X-Shopify-Access-Token'], 'shpat_x');
  const it = p.toOrderItem(raw[0]);
  assert.deepEqual([it.status, it.amount, it.city, it.entries[0].total], ['accepted', 30, 'Berlin', 30]);
  assert.ok(!JSON.stringify(it).includes('SECRET'));
});
await t('preset WooCommerce: HTTP Basic from key:secret, page paging, UTC date', async () => {
  const seen = [];
  const f = async (url, init) => { seen.push({ url: new URL(url), init }); return { ok: true, status: 200, headers: { get: () => '' }, json: async () => [{ id: 5, date_created_gmt: '2026-12-02T08:00:00', status: 'completed', total: '19.90', shipping: { city: 'Lyon' }, line_items: [{ sku: 'W1', name: 'Cap', quantity: 1, price: 19.9 }] }] }; };
  const p = createRestProvider(presetConfig('woocommerce', { site: 'shop.example.com/' }), { fetchImpl: f });
  const raw = await p.listOrders('ck_1:cs_2', 30);
  assert.equal(seen[0].url.origin, 'https://shop.example.com');
  assert.equal(seen[0].url.pathname, '/wp-json/wc/v3/orders');
  assert.equal(seen[0].init.headers.Authorization, 'Basic ' + Buffer.from('ck_1:cs_2').toString('base64'));
  assert.equal(seen[0].url.searchParams.get('page'), '1');
  const it = p.toOrderItem(raw[0]);
  assert.equal(it.date, '2026-12-02T08:00:00.000Z');
  assert.deepEqual([it.status, it.amount, it.city], ['delivered', 19.9, 'Lyon']);
  assert.throws(() => createRestProvider(presetConfig('woocommerce', { site: 'http://shop.example.com' })), /marketConfig/); // https only
});
await t('preset Yandex Market: campaign id in the path, POST body dates, page_token paging, price from prices.0', async () => {
  const seen = [];
  const f = async (url, init) => {
    const u = new URL(url); seen.push({ u, init });
    const last = u.searchParams.get('page_token') === 'T2';
    return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ status: 'OK', result: { orders: [{ id: 7, creationDate: '2026-12-03', status: 'DELIVERED', deliveryRegion: { name: 'Moscow' }, items: [{ shopSku: 'Y1', offerName: 'Pot', count: 2, prices: [{ costPerItem: 500 }] }] }], paging: last ? {} : { nextPageToken: 'T2' } } }) };
  };
  const p = createRestProvider(presetConfig('yandexmarket', { campaignId: '12345' }), { fetchImpl: f });
  const raw = await p.listOrders('KEY', 7);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].u.pathname, '/v2/campaigns/12345/stats/orders');
  assert.equal(seen[0].init.method, 'POST');
  assert.equal(seen[0].init.headers['Api-Key'], 'KEY');
  assert.match(JSON.parse(seen[0].init.body).dateFrom, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(seen[0].u.searchParams.get('limit'), '200');
  assert.equal(seen[1].u.searchParams.get('page_token'), 'T2');
  const it = p.toOrderItem(raw[0]);
  assert.deepEqual([it.status, it.amount, it.entries[0].sku, it.city], ['delivered', 1000, 'Y1', 'Moscow']);
});
await t('OAuth (Mercado Libre): refresh_token grant in the form, access token reused, rotated refresh token handed to onToken', async () => {
  const calls = [];
  const saved = [];
  const f = async (url, init) => {
    calls.push({ url: new URL(url), init });
    if (String(url).includes('/oauth/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'ACC1', refresh_token: 'NEWREF', expires_in: 21600 }) };
    return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ results: [{ id: 9, date_created: '2026-12-01T10:00:00.000-00:00', status: 'paid', total_amount: 40, order_items: [{ item: { seller_sku: 'M1', title: 'Cup' }, quantity: 2, unit_price: 20 }] }], paging: { total: 1 } }) };
  };
  const bundle = bundleToken({ clientId: 'CID', clientSecret: 'SEC', refreshToken: 'OLDREF' });
  assert.equal(tokenLabel(bundle), 'LREF'.slice(0, 0) + 'DREF');
  const p = createRestProvider(presetConfig('mercadolibre', { sellerId: '777' }), { fetchImpl: f, onToken: async (nt) => saved.push(JSON.parse(nt)) });
  const raw = await p.listOrders(bundle, 7);
  await p.listOrders(bundle, 7); // second sync in the same provider: no second refresh
  assert.equal(calls.filter((c) => c.url.pathname === '/oauth/token').length, 1);
  const tok = calls[0];
  assert.equal(tok.init.method, 'POST');
  const form = new URLSearchParams(tok.init.body);
  assert.deepEqual([form.get('grant_type'), form.get('refresh_token'), form.get('client_id'), form.get('client_secret')], ['refresh_token', 'OLDREF', 'CID', 'SEC']);
  const api = calls.find((c) => c.url.pathname === '/orders/search');
  assert.equal(api.init.headers.Authorization, 'Bearer ACC1');
  assert.equal(api.url.searchParams.get('seller'), '777');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].r, 'NEWREF'); // rotated refresh token is kept
  const it = p.toOrderItem(raw[0]);
  assert.deepEqual([it.status, it.amount, it.entries[0].sku, it.entries[0].total], ['accepted', 40, 'M1', 40]);
});
await t('OAuth (eBay): client credentials as HTTP Basic, scope sent, date filter template; revoked token → apiUnauthorized', async () => {
  const calls = [];
  const f = async (url, init) => { calls.push({ url: new URL(url), init }); return { ok: true, status: 200, json: async () => ({ access_token: 'E1', expires_in: 7200 }), headers: { get: () => '' } }; };
  const p = createRestProvider(presetConfig('ebay'), { fetchImpl: async (u, i) => (String(u).includes('oauth2/token') ? f(u, i) : { ok: true, status: 200, headers: { get: () => '' }, json: async () => { calls.push({ url: new URL(u), init: i }); return { orders: [] }; } }) });
  await p.listOrders(bundleToken({ clientId: 'A', clientSecret: 'B', refreshToken: 'R' }), 3);
  assert.equal(calls[0].init.headers.Authorization, 'Basic ' + Buffer.from('A:B').toString('base64'));
  const form = new URLSearchParams(calls[0].init.body);
  assert.equal(form.get('scope'), 'https://api.ebay.com/oauth/api_scope/sell.fulfillment.readonly');
  assert.equal(form.get('client_secret'), null); // not in the body when Basic is used
  const orders = calls.find((c) => c.url.pathname === '/sell/fulfillment/v1/order');
  assert.match(orders.url.searchParams.get('filter'), /^creationdate:\[\d{4}-.*\.\.\d{4}-.*\]$/);
  const bad = createRestProvider(presetConfig('ebay'), { fetchImpl: async () => ({ ok: false, status: 400 }) });
  await assert.rejects(bad.verifyToken(bundleToken({ clientId: 'A', clientSecret: 'B', refreshToken: 'R' })), (e) => e.code === 'apiUnauthorized');
  await assert.rejects(createRestProvider(presetConfig('ebay'), {}).verifyToken('not-a-bundle'), (e) => e.code === 'oauthBundle');
});
await t('preset Amazon: region host, NextToken only on the next page, order lines by a per-order GET', async () => {
  const seen = [];
  const f = async (url, init) => {
    const u = new URL(url); seen.push({ u, init });
    if (u.pathname === '/auth/o2/token') return { ok: true, status: 200, json: async () => ({ access_token: 'LWA', expires_in: 3600 }) };
    if (u.pathname.endsWith('/orderItems')) return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ payload: { OrderItems: [{ SellerSKU: 'AZ1', Title: 'Lamp', QuantityOrdered: 2, ItemPrice: { Amount: '39.98' } }] } }) };
    const first = !u.searchParams.get('NextToken');
    return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ payload: { Orders: [{ AmazonOrderId: first ? '111-1' : '111-2', PurchaseDate: '2026-12-01T10:00:00Z', OrderStatus: 'Shipped', OrderTotal: { Amount: '39.98' }, ShippingAddress: { City: 'Berlin', Name: 'SECRET' } }], ...(first ? { NextToken: 'NT1' } : {}) } }) };
  };
  const p = createRestProvider(presetConfig('amazon', { region: 'EU', marketplaceIds: 'a1pa6795ukmfr9' }), { fetchImpl: f });
  const raw = await p.listOrders(bundleToken({ clientId: 'c', clientSecret: 's', refreshToken: 'r' }), 7);
  const orderCalls = seen.filter((c) => c.u.pathname === '/orders/v0/orders');
  assert.equal(orderCalls[0].u.origin, 'https://sellingpartnerapi-eu.amazon.com');
  assert.equal(orderCalls[0].u.searchParams.get('MarketplaceIds'), 'A1PA6795UKMFR9');
  assert.equal(orderCalls[0].init.headers['x-amz-access-token'], 'LWA');
  assert.deepEqual([...orderCalls[1].u.searchParams.keys()], ['NextToken']);
  const it = p.toOrderItem(raw[0]);
  assert.equal(it.api.entriesUrl, '/orders/v0/orders/111-1/orderItems');
  assert.ok(!JSON.stringify(it).includes('SECRET'));
  const lines = await p.getEntries(bundleToken({ clientId: 'c', clientSecret: 's', refreshToken: 'r' }), { relationships: { entries: { links: { related: it.api.entriesUrl } } } });
  assert.deepEqual(lines.map((l) => [l.sku, l.quantity, l.total]), [['AZ1', 2, 39.98]]);
});
await t('self-check: unknown statuses and missing fields are counted, no buyer data', () => {
  const p = createRestProvider({ ...cfg, itemsPath: 'items' }, {});
  const items = [
    p.toOrderItem({ ...order(1, 'DONE'), items: [{ sku: 'a', name: 'x', quantity: 1, price: 5 }] }),
    p.toOrderItem(order(2, 'WEIRD_STATE')),
    p.toOrderItem({ number: 3, state: 'CANC' }),
  ];
  const d = diagnoseItems(items);
  assert.deepEqual([d.orders, d.unknown, d.noDate, d.noAmount, d.noLines], [3, ['WEIRD_STATE'], 1, 1, 1]);
  assert.ok(!JSON.stringify(d).includes('SECRET'));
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
