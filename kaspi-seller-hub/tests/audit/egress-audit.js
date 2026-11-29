/*
 * SaudaPulse — EGRESS / PRIVACY AUDIT (canary test)
 * =================================================
 * WHAT IT DOES
 *   Runs a COPY of the Chrome extension in headless Chromium against LOCAL MOCKS ONLY, drives the real UI and the
 *   real service-worker message API (ui:* messages, alarms) with synthetic "CANARY" data, and records EVERY outbound
 *   request (all hosts) in full. Afterwards it searches each request (URL, headers, body; raw, URL-encoded,
 *   JSON-\u-escaped, base64 variants) for each canary and dumps what the extension keeps on disk.
 *
 * SAFETY (no real network traffic)
 *   - synthetic data only; no real credentials.
 *   - Chromium runs with --host-resolver-rules="MAP * 127.0.0.1:<port>, EXCLUDE localhost" (+ --no-proxy-server and a
 *     cleaned environment): kaspi.kz, *.supabase.co, saudapulse.kz, t.me, qr.kaspi.kz ... all resolve to ONE local
 *     catch-all server (HTTP+HTTPS, self-signed cert, --ignore-certificate-errors) that logs method/host/path/headers/body
 *     and answers from a mock (Kaspi Shop API + cabinet page, Supabase auth/rpc/storage/edge function) or with an empty 200.
 *   - context.route('**' + '/*') additionally logs every page-level request (pw-route-log.jsonl).
 *   - a startup probe aborts the run if a request to a bogus host does not reach the catch-all.
 *   - the extension copy differs from the original ONLY in shared/billing-config.js `licenseKeys: []`
 *     (the mock cannot sign licences; signature checking has no network effect). URLs/hosts are NOT patched, so the
 *     REAL production hostnames appear in the log. The original sources are never modified.
 *
 * HOW TO RERUN
 *     cd <repo root>            # the folder with manifest.json
 *     export NODE_PATH=/opt/node22/lib/node_modules     # Playwright + Chromium preinstalled
 *     AUDIT_OUT=/some/evidence/dir node tests/audit/egress-audit.js
 *   (AUDIT_OUT defaults to ./tests/audit/out). No Postgres, no other server needed. ~3-4 minutes.
 *   Outputs in AUDIT_OUT: requests.jsonl (masked), pw-route-log.jsonl, canary-matrix.md, endpoints.md,
 *   storage-dump.md, profile-grep.md, ui-visible.md, steps.json, summary.json.
 *   Never pkill chrome; the script closes only its own browser.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.resolve(process.env.AUDIT_OUT || path.join(__dirname, 'out'));
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------------------------------------ canaries */
const SUMS = (() => { const a = [987654, 456789, 111222, 345678]; const out = new Set(); for (let m = 1; m < 16; m++) { const sub = a.filter((_, i) => m & (1 << i)); if (sub.length > 1) out.add(String(sub.reduce((x, y) => x + y, 0))); } return [...out]; })(); // every possible per-day revenue sum of the API orders (Telegram digest)
const C = {
  BUYER_NAME: ['CANARY-BUYER-ИВАНОВ', 'CANARY-BUYER-ПЕТРОВ', 'CANARY-BUYER-СИДОРОВ', 'CANARY-BUYER-'],
  BUYER_PHONE: ['7010009911', '7010009922', '+7 701 000 9911', '701 000 9911'],
  BUYER_ADDRESS: ['CANARY-ADDR улица', 'CANARY-ADDR'],
  PRODUCT_NAME: ['CANARY-PRODUCT-'],
  SKU: ['CANARY-SKU-', 'CANARYSKU'],
  ORDER_CODE: ['777000111', '777000112', '777000113', '777000114', '777000115'],
  PRICE_987654: ['987654'],
  PRICE_456789: ['456789'],
  PURCHASE_COST_123456: ['123456'],
  SUPPLIER: ['CANARY-SUPPLIER'],
  STORE_NAME: ['CANARY-STORE'],
  KASPI_TOKEN: ['CANARY-KASPI-TOKEN-0001'],
  STAFF_NAME_EMAIL: ['CANARY-STAFF', 'canary-packer@example.test'],
  OWNER_EMAIL: ['owner-canary@example.test'],
  OWNER_PHONE: ['+7 777 000 5555', '77770005555'],
  REVENUE_SUM: SUMS,
  TICKET_TEXT: ['CANARY-TICKET-TEXT'],
  CHAT_TEXT: ['CANARY-CHAT-MESSAGE', 'CANARY-CHAT-PREVIEW'],
  BACKUP_PASSPHRASE: ['CANARY-PASSPHRASE-XYZ'],
  FEEDBACK_TEXT: ['CANARY-FEEDBACK'],
  CATEGORY_DESC: ['CANARY-DESCRIPTION'],
};
const NUMERIC = new Set(['REVENUE_SUM', 'OWNER_PHONE', 'PRICE_987654', 'PRICE_456789', 'PURCHASE_COST_123456', 'ORDER_CODE', 'BUYER_PHONE']);
const TOKEN = 'CANARY-KASPI-TOKEN-0001';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// identifiers DERIVED from the Kaspi token (see shared/store-key.js)
const TOKEN_HASH = sha('ksh-api:' + TOKEN);
const DERIVED = { TOKEN_SHA256: [TOKEN_HASH], STORE_KEY_HASH: [sha('ksh:api:' + TOKEN_HASH)], STORE_ID_FROM_TOKEN: ['api-' + TOKEN_HASH.slice(0, 16)] };
Object.assign(C, DERIVED);
const u16 = (s) => [...s].map((ch) => (ch.charCodeAt(0) > 126 ? '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0') : ch)).join('');
function variants(s) {
  const v = new Set([s, encodeURIComponent(s), encodeURI(s), encodeURIComponent(s).replace(/%20/g, '+'), u16(s), u16(s).toUpperCase().replace(/\\U/g, '\\u')]);
  for (const [k, drop] of [[0, 0], [1, 2], [2, 3]]) {
    const b = Buffer.from('xyz'.slice(0, k) + s).toString('base64');
    v.add(b.slice(drop, Math.max(drop + 6, b.length - 3)));
    v.add(b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(drop, Math.max(drop + 6, b.length - 3)));
  }
  return [...v].filter((x) => x && x.length >= 3);
}
const NEEDLES = Object.entries(C).map(([type, list]) => ({ type, list: list.flatMap((s) => (NUMERIC.has(type) ? [s, encodeURIComponent(s)] : variants(s))) }));
function scanText(type, text) {
  const hits = [];
  const n = NEEDLES.find((x) => x.type === type);
  for (const needle of n.list) {
    if (NUMERIC.has(type) && /^\d+$/.test(needle)) {
      if (new RegExp(`(?<![0-9])${needle}(?![0-9])`).test(text)) hits.push(needle);
    } else if (text.includes(needle)) hits.push(needle);
  }
  return hits;
}

/* ------------------------------------------------------------------------------------------------ request log */
let FLOW = 'startup';
let seq = 0;
const LOG = []; // raw (unmasked) entries kept in memory for scanning
const PW = []; // page-level (context.route) log
const mask = (name, value) => {
  const n = name.toLowerCase();
  if (['authorization', 'apikey', 'x-auth-token', 'cookie', 'proxy-authorization'].includes(n)) return `<masked len=${String(value).length}>`;
  return value;
};

function record(req, bodyBuf, scheme) {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  const ct = String(req.headers['content-type'] || '');
  const isText = !bodyBuf.length || /json|xml|text|x-www-form|javascript|html/.test(ct) || !/[\x00-\x08]/.test(bodyBuf.slice(0, 256).toString('latin1'));
  const e = {
    id: 'R' + String(++seq).padStart(4, '0'),
    t: new Date().toISOString(),
    flow: FLOW,
    scheme,
    method: req.method,
    host,
    path: req.url,
    headers: { ...req.headers },
    body: isText ? bodyBuf.toString('utf8') : `<binary ${bodyBuf.length} bytes base64:${bodyBuf.toString('base64').slice(0, 4000)}>`,
    bodyBytes: bodyBuf.length,
    preflight: req.method === 'OPTIONS' && !!req.headers['access-control-request-method'],
  };
  LOG.push(e);
  return e;
}

/* ------------------------------------------------------------------------------------------------ mocks */
const now = Date.now();
const MIN = 60000;
const BUYERS = [
  { name: 'CANARY-BUYER-ИВАНОВ', phone: '7010009911' },
  { name: 'CANARY-BUYER-ПЕТРОВ', phone: '7010009922' },
  { name: 'CANARY-BUYER-СИДОРОВ', phone: '7010009911' },
];
const ADDR = 'CANARY-ADDR улица Абая 1, кв. 5';
const PRODUCTS = [
  { name: 'CANARY-PRODUCT-1', sku: 'CANARY-SKU-1', code: '103403291' },
  { name: 'CANARY-PRODUCT-2', sku: 'CANARY-SKU-2', code: '103403292' },
  { name: 'CANARY-PRODUCT-3', sku: 'CANARY-SKU-3', code: '103403293' },
];
const mkOrder = (n, code, over, buyer) => {
  const id = Buffer.from(String(code)).toString('base64');
  return {
    type: 'orders',
    id,
    attributes: {
      code: String(code), creationDate: now - 100 * MIN, totalPrice: 987654, deliveryCostForSeller: 0, isKaspiDelivery: true, preOrder: false,
      approvedByBankDate: now - 99 * MIN, signatureRequired: false, status: 'APPROVED_BY_BANK', state: 'KASPI_DELIVERY', paymentMode: 'PREPAID',
      deliveryMode: 'DELIVERY_PICKUP', customer: { id: 'cust' + n, name: BUYERS[buyer].name, firstName: BUYERS[buyer].name, cellPhone: BUYERS[buyer].phone },
      deliveryAddress: { formattedAddress: ADDR, town: 'CANARY-ADDR' }, assembled: false,
      kaspiDelivery: { waybill: null, waybillNumber: null, courierTransmissionDate: null, courierTransmissionPlanningDate: now + 40 * MIN }, ...over,
    },
    _n: n,
  };
};
const ORDERS = [
  mkOrder(0, 777000111, {}, 0), // NEW, 987654, deadline 'soon' -> Telegram alert path
  mkOrder(1, 777000112, { status: 'ACCEPTED_BY_MERCHANT', state: 'KASPI_DELIVERY', totalPrice: 456789, creationDate: now - 5 * 3600000 }, 1),
  mkOrder(2, 777000113, { status: 'COMPLETED', state: 'ARCHIVE', totalPrice: 345678, creationDate: now - 26 * 3600000, assembled: true }, 2),
  mkOrder(3, 777000114, { status: 'CANCELLED', state: 'ARCHIVE', totalPrice: 234567, creationDate: now - 30 * 3600000, cancellationReason: 'BUYER_CANCELLATION', approvedByBankDate: null }, 0),
  mkOrder(4, 777000115, { totalPrice: 111222, creationDate: now - 10 * MIN, kaspiDelivery: { waybill: null, courierTransmissionPlanningDate: now + 6 * 3600000 } }, 1), // accept is rejected by the mock (error probe)
];
const byId = new Map(ORDERS.map((o) => [o.id, o]));
const strip = (o) => { const { _n, ...rest } = o; return rest; };
const withLinks = (o) => ({ ...strip(o), relationships: { entries: { links: { related: `https://kaspi.kz/shop/api/v2/orders/${o.id}/entries` } }, user: { data: { id: 'x', type: 'customers' } } }, links: { self: `https://kaspi.kz/shop/api/v2/orders/${o.id}` } });
const PDF = (code) => Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF ${code}`, 'latin1');
const CAB_NAMES = ['Айгерим С.', 'Ерлан К.', 'Мария П.', 'Нурлан Б.', 'Динара А.', 'Тимур Ж.', 'Алия М.', 'Сергей В.'];
function cabinetHtml() {
  let html = require('../e2e/fixture')('A');
  CAB_NAMES.forEach((n, i) => (html = html.split(n).join(BUYERS[i % 3].name)));
  html = html.split('Электроника Плюс').join('CANARY-STORE-CABINET').split('Наушники TWS').join('CANARY-PRODUCT-C1').split('SKU-01').join('CANARY-SKU-C1');
  html = html.split('Здравствуйте, когда будет доставка?').join('CANARY-CHAT-PREVIEW +7 701 000 9911');
  return html;
}
const state = { failLicense: false, tickets: [], otpCode: '482913', countFail: 0 };

function kaspiHandler(req, res, body, u) {
  const send = (code, obj, type = 'application/vnd.api+json') => { res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' }); res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj)); };
  const P = u.pathname;
  if (P === '/mc/' || P === '/mc' || P.startsWith('/mc/')) { if (P.startsWith('/mc/invoice/')) return send(200, '<h1>invoice</h1>', 'text/html'); return send(200, cabinetHtml(), 'text/html; charset=utf-8'); }
  const pp = P.match(/^\/shop\/p\/-(\d+)\/$/);
  if (pp) return send(200, `<html><head><meta property="og:image" content="https://resources.cdn-kaspi.kz/img/m/p/canary/${pp[1]}.jpg?format=gallery-large"></head><body>CANARY product page</body></html>`, 'text/html; charset=utf-8');
  const wb = P.match(/^\/waybill\/(\d+)\.pdf$/);
  const tok = req.headers['x-auth-token'] || '';
  if (wb) return send(200, PDF(wb[1]), 'application/pdf');
  if (!P.startsWith('/shop/api/')) return send(404, {});
  if (!/^CANARY-KASPI-TOKEN/.test(tok)) return send(401, { message: 'Full authentication is required to access this resource.' });
  if (P.startsWith('/shop/api/products/')) {
    const Q = P.replace('/shop/api/products', '');
    if (Q === '/classification/categories') return send(200, [{ code: 'Master - Exercise notebooks', title: 'Тетради' }], 'application/json');
    if (Q === '/classification/attributes') return send(200, [{ code: 'Exercise notebooks*Obsie*cover', type: 'enum', multiValued: false, mandatory: false }], 'application/json');
    if (Q === '/classification/attribute/values') return send(200, [{ code: 'мягкая', name: 'мягкая' }], 'application/json');
    if (Q === '/import' && req.method === 'POST') return send(200, { code: 'imp-1', status: 'UPLOADED' }, 'application/json');
    if (Q === '/import') return send(200, { code: 'imp-1', status: 'FINISHED' }, 'application/json');
    if (Q === '/import/result') return send(200, { errors: 0, warnings: 0, skipped: 0, total: 1, result: { CANARYSKU1: { state: 'FINISHED' } } }, 'application/json');
    return send(404, {}, 'application/json');
  }
  const pc = P.match(/^\/shop\/api\/v2\/orderentries\/e-(\d)\/product$/);
  if (pc) return send(200, { data: { type: 'masterproducts', id: 'mp' + pc[1], attributes: { code: PRODUCTS[Number(pc[1])].code, name: PRODUCTS[Number(pc[1])].name, category: 'CANARY-CATEGORY' } } });
  const en = P.match(/^\/shop\/api\/v2\/orders\/([^/]+)\/entries$/);
  if (en) {
    const o = byId.get(decodeURIComponent(en[1])); if (!o) return send(404, {});
    const pr = PRODUCTS[o._n % 3];
    return send(200, { data: [{ type: 'orderentries', id: 'e', relationships: { product: { links: { related: `https://kaspi.kz/shop/api/v2/orderentries/e-${o._n % 3}/product` } } }, attributes: { quantity: 1, basePrice: o.attributes.totalPrice, totalPrice: o.attributes.totalPrice, offer: { code: pr.sku, name: pr.name }, category: { title: 'CANARY-CATEGORY' } } }] });
  }
  if (P === '/shop/api/v2/orders' && req.method === 'POST') {
    const d = JSON.parse(body).data; const o = byId.get(d.id);
    if (!o) return send(400, { message: 'not found' });
    if (o.attributes.code === '777000115') return send(400, { errors: [{ detail: `Order rejected: customer CANARY-BUYER-ИВАНОВ phone +7 701 000 9911 address ${ADDR} (code 777000115)` }] });
    const a = o.attributes, want = d.attributes.status;
    if (want === 'ACCEPTED_BY_MERCHANT' && a.status === 'APPROVED_BY_BANK') a.status = 'ACCEPTED_BY_MERCHANT';
    else if (want === 'ASSEMBLE' && a.status === 'ACCEPTED_BY_MERCHANT') { a.assembled = true; setTimeout(() => { a.kaspiDelivery.waybill = `https://kaspi.kz/waybill/${a.code}.pdf`; a.kaspiDelivery.waybillNumber = '42' + a.code; }, 800); }
    else return send(400, { message: 'bad state' });
    return send(200, { data: { type: 'orders', id: o.id, attributes: { code: a.code, status: a.status } }, included: [] });
  }
  if (P === '/shop/api/v2/orders') {
    const p = Object.fromEntries(u.searchParams);
    if (p['filter[orders][code]']) return send(200, { data: ORDERS.filter((o) => o.attributes.code === p['filter[orders][code]']).map(withLinks), meta: { pageCount: 1, totalCount: 1 } });
    const st = p['filter[orders][state]'], ge = +p['filter[orders][creationDate][$ge]'], le = +p['filter[orders][creationDate][$le]'];
    const hits = ORDERS.filter((o) => o.attributes.state === st && o.attributes.creationDate >= ge && o.attributes.creationDate <= le);
    return send(200, { data: hits.map(withLinks), included: [], meta: { pageCount: 1, totalCount: hits.length } });
  }
  return send(404, {});
}

const jwtLike = (sub) => `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.c2ln`;
const session = (email) => ({ access_token: jwtLike('user-0001'), refresh_token: 'rt-' + crypto.randomBytes(6).toString('hex'), expires_in: 3600, token_type: 'bearer', user: { id: 'user-0001', email } });
function rpcAnswer(fn, args) {
  const iso = (d) => new Date(Date.now() + d * 86400000).toISOString();
  switch (fn) {
    case 'get_license': return { status: 'trial', trial_ends_at: iso(14), paid_until: null, paid_store_limit: 0, store_limit: 3, email: 'owner-canary@example.test', phone: null, terms_required: null, terms_version: null, terms_accepted_at: null, server_time: new Date().toISOString(), pricing: { base_stores: 3, start_price: null }, payment: null, pending_invoice: null, invoices: [], features: {}, remind_days: 5, shared_stores: 0, can_boost: false };
    case 'get_entitlements': return { ad_free: false, show_ads: true };
    case 'get_ads': return { show_ads: true, ads: [] };
    case 'get_support_state': return { enabled: false };
    case 'get_service_status': return { level: 'ok' };
    case 'ensure_price_feed': return { feed_id: 'feed-canary-0001' };
    case 'tg_status': return { linked: true, alerts: true, digest: true, name: 'mock' };
    case 'tg_settings': return { linked: true, alerts: args.p_alerts ?? true, digest: args.p_digest ?? true };
    case 'tg_unlink': return { linked: false };
    case 'tg_link_create': return { url: 'https://t.me/mock_bot?start=LINK0001', code: 'LINK0001' };
    case 'ticket_create': { const t = { id: state.tickets.length + 1, topic: args.p_topic, message: args.p_message, status: 'open', created_at: new Date().toISOString(), unread: false }; state.tickets.push(t); return t; }
    case 'my_tickets': return state.tickets;
    case 'team_list': return [];
    case 'team_invite': return { id: 1, email: args.p_email, name: args.p_name, shop_ids: args.p_shop_ids, can_accept: args.p_can_accept, enabled: true };
    case 'my_referral': return { code: 'SP-AAAAAA', invited: 0 };
    case 'apply_referral_code': return { ok: true, bonus_days: 7 };
    case 'referral_register_device': return { ok: true };
    case 'feedback_due': return 'nps';
    case 'upgrade_quote': return { amount: 1000 };
    case 'create_invoice': case 'create_supporter_invoice': return { id: 1, amount: 1000 };
    case 'ad_track': return true;
    default: return fn.startsWith('track_') || /report|submit|seen|close|set_my|accept_terms|cancel|resume|start_trial/.test(fn) ? true : null;
  }
}
function supabaseHandler(req, res, bodyBuf, u) {
  const body = bodyBuf.toString('utf8');
  let b = {}; try { b = body ? JSON.parse(body) : {}; } catch { /* binary / xml */ }
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
  const P = u.pathname;
  if (P === '/auth/v1/otp') return send(200, {});
  if (P === '/auth/v1/verify') return b.token === state.otpCode ? send(200, session(b.email)) : send(403, { error_description: 'Token has expired or is invalid' });
  if (P === '/auth/v1/token') return send(200, session('owner-canary@example.test'));
  if (P === '/auth/v1/logout') return send(204);
  if (P === '/auth/v1/user') return send(200, {});
  const up = P.match(/^\/storage\/v1\/object\/([a-z]+)\/(.+)$/);
  if (up && req.method === 'POST') return send(200, { Key: `${up[1]}/${up[2]}`, Id: 'obj-1' });
  if (P.startsWith('/functions/v1/telegram-bot/')) return send(200, { sent: true });
  const m = P.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
  if (m) {
    if (m[1] === 'get_license' && state.failLicense) return send(500, { message: 'internal error (mock)' });
    return send(200, rpcAnswer(m[1], b));
  }
  return send(404, { message: 'not found (mock)' });
}

function handle(scheme) {
  return (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyBuf = Buffer.concat(chunks);
      const e = record(req, bodyBuf, scheme);
      const host = e.host;
      let u; try { u = new URL(req.url, `${scheme}://${host}`); } catch { res.writeHead(400); return res.end(); }
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS', 'Access-Control-Max-Age': '600' };
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
      try {
        if (host === 'kaspi.kz') return kaspiHandler(req, res, bodyBuf.toString('utf8'), u);
        if (host.endsWith('.supabase.co')) return supabaseHandler(req, res, bodyBuf, u);
      } catch (err) { res.writeHead(500, cors); return res.end(String(err)); }
      // everything else (saudapulse.kz, t.me, wa.me, qr.kaspi.kz, resources.cdn-kaspi.kz, fonts, ...): logged, empty 200
      res.writeHead(200, { 'Content-Type': 'text/html', ...cors });
      res.end('<!doctype html><title>mock</title>');
    });
  };
}

function startServers() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-subj', '/CN=audit-mock', '-days', '2'], { stdio: 'ignore' });
  const httpSrv = http.createServer(handle('http'));
  const httpsSrv = https.createServer({ key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) }, handle('https'));
  for (const s of [httpSrv, httpsSrv]) s.on('clientError', (e, sock) => sock.destroy());
  const front = net.createServer((sock) => {
    sock.on('error', () => {});
    sock.once('data', (buf) => {
      sock.pause(); sock.unshift(buf);
      (buf[0] === 0x16 ? httpsSrv : httpSrv).emit('connection', sock);
      process.nextTick(() => sock.resume());
    });
  });
  return new Promise((ok) => front.listen(0, '127.0.0.1', () => ok({ port: front.address().port, front })));
}

/* ------------------------------------------------------------------------------------------------ extension copy */
function makeCopy() {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-ext-'));
  execFileSync('tar', ['-C', ROOT, '--exclude=./tests', '--exclude=./dist', '--exclude=./.git', '--exclude=./docs', '--exclude=./site-deploy', '--exclude=./site-landing', '--exclude=./site-widgets', '--exclude=./tools', '--exclude=./node_modules', '-cf', path.join(dst, '..', path.basename(dst) + '.tar'), '.']);
  execFileSync('tar', ['-C', dst, '-xf', path.join(dst, '..', path.basename(dst) + '.tar')]);
  fs.rmSync(path.join(dst, '..', path.basename(dst) + '.tar'), { force: true });
  const f = path.join(dst, 'shared/billing-config.js');
  const src = fs.readFileSync(f, 'utf8');
  const out = src.replace(/^  licenseKeys: \[[\s\S]*?\n  \],/m, '  licenseKeys: [],');
  if (out === src || !/licenseKeys: \[\],/.test(out)) throw new Error('could not patch licenseKeys');
  fs.writeFileSync(f, out);
  return dst;
}

/* ------------------------------------------------------------------------------------------------ driver */
const steps = [];
async function step(name, fn) {
  FLOW = name;
  const t0 = Date.now();
  try { const r = await fn(); steps.push({ step: name, ok: true, ms: Date.now() - t0, note: r === undefined ? undefined : r }); console.log('ok  ', name); }
  catch (e) { steps.push({ step: name, ok: false, ms: Date.now() - t0, error: String(e && e.message || e).slice(0, 400) }); console.log('FAIL', name, String(e && e.message || e).slice(0, 200)); }
  await sleep(700);
}

(async () => {
  const { port, front } = await startServers();
  const extDir = makeCopy();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-profile-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k)));
  env.NO_PROXY = '*';
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true, channel: 'chromium', viewport: { width: 1440, height: 900 }, env, ignoreHTTPSErrors: true, serviceWorkers: 'allow',
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server', '--ignore-certificate-errors',
      `--host-resolver-rules=MAP * 127.0.0.1:${port}, EXCLUDE localhost`, '--disable-quic', '--disable-features=NetworkTimeServiceQuerying,OptimizationHints,Translate', '--disable-background-networking', '--no-first-run'],
  });
  // page-level log (and pass through to the local catch-all; extension-page + tab requests only, SW fetches are logged server-side)
  await ctx.route('**/*', (route) => {
    const r = route.request();
    PW.push({ t: new Date().toISOString(), flow: FLOW, method: r.method(), url: r.url(), type: r.resourceType(), frame: (() => { try { return r.frame().url().slice(0, 100); } catch { return ''; } })() });
    return route.continue();
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const EXT = `chrome-extension://${id}`;

  // ---- startup probe: bogus host must land on the local catch-all, not the internet ----
  const probe = await ctx.newPage();
  await probe.goto(`${EXT}/dashboard/dashboard.html#account`).catch(() => {});
  const probeRes = await probe.evaluate(() => fetch('https://egress-probe.invalid/ping', { mode: 'no-cors' }).then(() => 'sent', (e) => 'err:' + e.message)).catch((e) => 'eval-err');
  await sleep(500);
  if (!LOG.some((e) => e.host === 'egress-probe.invalid')) { await ctx.close().catch(() => {}); throw new Error('SAFETY ABORT: probe request did not reach the local catch-all (' + probeRes + ')'); }
  console.log('safety probe OK: bogus host reached local catch-all');
  const d = probe; // the dashboard page
  const errs = [];
  d.on('pageerror', (e) => errs.push(e.message));
  const send = (type, payload) => d.evaluate(([t, p]) => chrome.runtime.sendMessage({ type: t, payload: p }), [type, payload || {}]);
  const SEND = {}; // last answer per message type (for steps.json)
  const msg = async (type, payload) => { const r = await send(type, payload).catch((e) => ({ ok: false, error: 'exc:' + e.message })); SEND[type] = r; return r; };
  const route = async (r, ms = 900) => { await d.evaluate((x) => (location.hash = x), r); await sleep(ms); };
  const visible = {};
  const snapText = async (label) => { visible[label] = await d.evaluate(() => document.body.innerText).catch(() => ''); };
  const settle = (ms = 1500) => sleep(ms);

  // 1. logged-out dashboard + sign-in through the real login UI (captcha iframe, OTP request, verify)
  await step('01 signin UI (captcha iframe, otp, verify)', async () => {
    await route('account', 1500);
    await snapText('account (logged out)');
    await d.fill('[data-fkey=acct-email]', 'owner-canary@example.test');
    const cb = d.locator('#view input[type=checkbox]').first();
    if (await cb.count()) await cb.check();
    await d.locator('#view form button[type=submit]').first().click();
    await d.waitForSelector('[data-fkey=acct-code]', { timeout: 25000 });
    await d.fill('[data-fkey=acct-code]', state.otpCode);
    await d.locator('#view form button[type=submit]').first().click();
    await d.waitForFunction(() => !document.querySelector('[data-fkey=acct-code]'), null, { timeout: 15000 });
  });
  await settle(2500);
  await step('01b ensure signed in (fallback to messages)', async () => {
    const lic = await msg('ui:billingState', { force: true });
    if (lic?.license?.status === 'loggedOut' || lic?.error) { await msg('ui:billingRequestCode', { email: 'owner-canary@example.test' }); await msg('ui:billingVerify', { email: 'owner-canary@example.test', code: state.otpCode, consent: true }); }
    return JSON.stringify({ status: (await msg('ui:billingState', { force: true }))?.license?.status });
  });

  // 2. connect the store with the API token through the settings UI
  let apiShopId = null;
  await step('02 connect store by API token (settings UI)', async () => {
    await route('settings', 1500);
    await d.fill('input[placeholder="Название магазина"]', 'CANARY-STORE');
    await d.fill('input[type=password]', TOKEN);
    await d.click('button:has-text("Проверить и подключить")');
    await d.waitForFunction(() => document.body.innerText.includes('…0001'), null, { timeout: 60000 });
    const s = await d.evaluate(() => chrome.storage.local.get('ksh.settings'));
    apiShopId = Object.keys(s['ksh.settings'].stores).find((k) => k.startsWith('api-'));
    return apiShopId;
  });
  await step('03 first sync of orders (API) + product photos + deadline alert', async () => { await msg('ui:sync'); await settle(6000); });

  // 4. browse all sections (UI opens, usage counts, UX events)
  await step('04 open every dashboard section', async () => {
    for (const r of ['home', 'orders', 'returns', 'refusals', 'payments', 'analytics', 'products', 'catalog', 'chat', 'settings', 'account', 'help']) { await route(r, 1100); await snapText(r); }
  });
  await step('05 purchase cost via products UI (ui:saveCost)', async () => {
    await route('products', 1500);
    const sel = '[data-fkey="cost-CANARY-SKU-1"]';
    await d.waitForSelector(sel, { timeout: 15000 });
    await d.fill(sel, '123456'); await d.dispatchEvent(sel, 'change'); await sleep(800);
    await msg('ui:saveCost', { sku: 'CANARY-SKU-2', cost: 123456 });
    await msg('ui:saveSettings', { patch: { profit: { defaultCommission: 12, byCategory: { 'CANARY-CATEGORY': 9 } } } });
    await snapText('products (after cost)');
  });
  await step('06 profit/analytics/payments view with costs', async () => { await route('analytics', 1500); await snapText('analytics (with costs)'); await route('payments', 1000); await msg('ui:refreshPayments', { items: [] }); });

  // 7. catalog + supplier + price-list feed + card upload
  await step('07 catalog product (supplier as brand/description) + feed settings + price-list upload', async () => {
    const product = { sku: 'CANARYSKU1', title: 'CANARY-PRODUCT-1', brand: 'CANARY-SUPPLIER', category: 'Master - Exercise notebooks', categoryTitle: 'Тетради', description: 'CANARY-DESCRIPTION supplier CANARY-SUPPLIER purchase cost 123456', images: ['https://resources.cdn-kaspi.kz/img/m/p/canary/1.jpg'], price: 987654, stock: 7, stores: { [apiShopId]: { on: true, price: 987654, stock: 7 } } };
    const a = await msg('ui:catalogSave', { product });
    const b = await msg('ui:feedSettings', { shopId: apiShopId, merchantId: 'CANARYMERCHANT', company: 'CANARY-STORE LLP', warehouses: ['PP1'], confirmed: true });
    await settle(1500);
    const c = await msg('ui:feedSync', { shopIds: [apiShopId], allowDrop: true });
    const x = await msg('ui:feedXml', { shopId: apiShopId });
    return JSON.stringify({ save: a?.ok, feed: b?.sync?.ok ?? b?.error, sync: JSON.stringify(c?.results).slice(0, 150), xmlLen: x?.xml?.length });
  });
  await step('08 catalog publish with Kaspi card creation (Content API import)', async () => { const r = await msg('ui:catalogPublish', { skus: ['CANARYSKU1'], shopIds: [apiShopId], createCard: true, on: true }); await settle(2500); await msg('ui:contentCategories', { shopId: apiShopId }); await msg('ui:contentAttributes', { shopId: apiShopId, category: 'Master - Exercise notebooks' }); await msg('ui:cardsRefresh'); return JSON.stringify(r).slice(0, 200); });
  await step('09 photo from Kaspi product link', async () => JSON.stringify(await msg('ui:photoFromLink', { link: 'https://kaspi.kz/shop/p/-103403291/' })).slice(0, 150));

  // 10. order actions (Kaspi API writes) incl. an error whose Kaspi body echoes buyer data
  await step('10 accept order (error probe: Kaspi error body echoes buyer data)', async () => { const r = await msg('ui:accept', { items: [{ shopId: apiShopId, orderId: '777000115' }] }); return JSON.stringify(r).slice(0, 200); });
  await step('11 accept + pack + waybill + print queue', async () => {
    const r1 = await msg('ui:accept', { items: [{ shopId: apiShopId, orderId: '777000111' }] });
    await msg('ui:pack', { items: [{ shopId: apiShopId, orderId: '777000111' }, { shopId: apiShopId, orderId: '777000112' }] });
    await sleep(2500);
    await msg('ui:sync');
    await msg('ui:fetchInvoices', { items: [{ shopId: apiShopId, orderId: '777000111' }] });
    await msg('ui:print', { items: [{ shopId: apiShopId, orderId: '777000111' }] });
    await sleep(2000);
    return JSON.stringify(r1).slice(0, 100);
  });

  // 13. telemetry: UX events (UI-driven + visibility flush), funnel, usage, error report, digest, health
  await step('13 UX telemetry (click + hide-page flush) and funnel events', async () => {
    await route('help', 600);
    await d.evaluate(() => { for (const el of document.querySelectorAll('[data-ux-key]')) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
    await msg('ui:trackUx', { events: [{ t: 'screen_view', k: 'orders', s: 'orders', n: 1 }, { t: 'action_click', k: 'sync_now', s: 'home', n: 2 }, { t: 'rage_click', k: 'CANARY-BUYER-IVANOV', s: 'orders', n: 1 }] });
    await d.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide')); });
    await sleep(500);
    await d.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); });
    for (const ev of ['onboarding_completed', 'first_sync_done', 'trial_expired_view', 'invoice_created', 'referral_shared']) await msg('ui:trackFunnel', { event: ev });
    for (const sct of ['orders', 'analytics', 'products', 'payments', 'settings']) await msg('ui:usage', { section: sct });
    for (const a of ['print', 'pickList', 'export']) await msg('ui:usage', { action: a });
  });
  await step('14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll', async () => {
    await d.evaluate(() => chrome.alarms.create('ksh-health', { when: Date.now() + 300 }));
    await sleep(5000);
  });
  // 12. cabinet tab with buyer names (content script reads the DOM, XHR tap) -> chat
  await step('12 Kaspi cabinet tab (content scripts) + chat read/send', async () => {
    const cab = await ctx.newPage();
    await cab.goto('https://kaspi.kz/mc/', { waitUntil: 'load' });
    await cab.evaluate(() => { const x = new XMLHttpRequest(); x.open('GET', '/mc/invoice/1'); x.send(); }).catch(() => {});
    await sleep(3000);
    await msg('ui:sync'); await sleep(3000);
    const l = await msg('ui:chatList');
    const first = l?.list?.[0] || l?.conversations?.[0];
    if (first) { await msg('ui:chatThread', { shopId: first.shopId, id: first.id, conversationId: first.conversationId || first.id }); await msg('ui:chatSend', { shopId: first.shopId, id: first.id, conversationId: first.conversationId || first.id, text: 'CANARY-CHAT-MESSAGE' }); }
    await cab.close();
    return JSON.stringify(l).slice(0, 200);
  });

  await step('14b second health/digest alarm after cabinet data exists', async () => { await d.evaluate(() => chrome.alarms.create('ksh-health', { when: Date.now() + 300 })); await sleep(4500); });
  await step('15 client error report (licence check fails w/o cache)', async () => {
    state.failLicense = true;
    await d.evaluate(() => chrome.storage.local.remove('ksh.license'));
    await msg('ui:billingState', { force: true });
    await sleep(2500);
    state.failLicense = false;
    await msg('ui:billingState', { force: true });
  });

  await step('15c page error containing buyer name is written to the error journal (synthetic probe: does journal text reach the ticket report?)', async () => { await msg('ui:logError', { where: 'dashboard', message: 'CANARY-BUYER-ИВАНОВ page error' }); await msg('ui:diagnostics'); });
  // 16. support: ticket with technical report, service status, tickets, feedback
  await step('16 support ticket with diagnostics report + tickets + service status + feedback', async () => {
    const diag = await msg('ui:diagnostics');
    visible['ui:diagnostics text (local, goes into ticket)'] = diag?.text || '';
    await msg('ui:serviceStatus', { force: true });
    const t = await msg('ui:ticketSend', { topic: 'other', message: 'CANARY-TICKET-TEXT please help', withReport: true });
    await msg('ui:tickets'); await msg('ui:ticketSeen', { id: 1 }); await msg('ui:ticketClose', { id: 1 });
    await msg('ui:feedbackDue'); await msg('ui:feedback', { kind: 'nps', score: 9, comment: 'CANARY-FEEDBACK' });
    return JSON.stringify(t).slice(0, 120);
  });

  // 17. team / staff
  await step('17 team invite + list + staff code request', async () => {
    await msg('ui:teamList');
    await msg('ui:teamInvite', { email: 'canary-packer@example.test', name: 'CANARY-STAFF', shopIds: [apiShopId], canAccept: true });
    await msg('ui:teamSetEnabled', { id: 1, enabled: false }); await msg('ui:teamRemove', { id: 1 });
    await msg('ui:staffRequestCode', { email: 'canary-packer@example.test' });
    return JSON.stringify(SEND['ui:staffRequestCode']).slice(0, 120);
  });

  // 18. growth / telegram / ads / supporter / referral / plans
  await step('18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice', async () => {
    await msg('ui:tgStatus', { force: true }); await msg('ui:tgLink'); await msg('ui:tgSettings', { digest: true, alerts: true }); await msg('ui:tgUnlink'); await msg('ui:tgStatus', { force: true });
    await msg('ui:adsGet', { force: true }); await msg('ui:adsEvent', { id: 1, event: 'impression', view: crypto.randomBytes(16).toString('hex') }); await msg('ui:adsEvent', { id: 1, event: 'click', view: crypto.randomBytes(16).toString('hex') });
    await msg('ui:supporterGet', { force: true }); await msg('ui:supportGet', { force: true }); await msg('ui:supporterCreate', { months: 1, phone: '+7 777 000 5555' });
    await msg('ui:billingReferral'); await msg('ui:billingApplyReferral', { code: 'SP-AAAAAA' });
    await msg('ui:upgradeQuote', { stores: 2 }); await msg('ui:trialBoost'); await msg('ui:cancelFlow', { reason: 'too_expensive', outcome: 'cancel', comment: 'CANARY-FEEDBACK' }); await msg('ui:resumeSubscription');
    await msg('ui:billingSetPhone', { phone: '+7 777 000 5555' }); await msg('ui:billingCreateInvoice', { stores: 1, months: 1, phone: '+7 777 000 5555' }); await msg('ui:billingAcceptTerms');
    await msg('ui:supporterCancel'); await msg('ui:supporterResume'); await msg('ui:billingCancelInvoice', { id: 1 }); await msg('ui:billingAddon', { total: 2 }); await msg('ui:teamUpdate', { id: 1, name: 'CANARY-STAFF', shopIds: [apiShopId], canAccept: false });
  });

  // 19. backup export/restore (local file), phone transfer
  let backup = null;
  await step('19 backup export + restore (catalog-service) and .spbackup export/import with passphrase + QR transfer', async () => {
    const e = await msg('ui:backupExport'); backup = e?.backup;
    visible['ui:backupExport JSON (local file the user downloads)'] = JSON.stringify(backup || {}).slice(0, 3000000);
    await msg('ui:backupImport', { backup });
    const sp = await msg('ui:spbackupExport', { scope: 'owner', passphrase: 'CANARY-PASSPHRASE-XYZ' });
    visible['ui:spbackupExport file (encrypted .spbackup)'] = sp?.file || '';
    await msg('ui:spbackupImport', { text: sp?.file, passphrase: 'CANARY-PASSPHRASE-XYZ' });
    const q = await msg('ui:qrTransfer');
    return JSON.stringify({ backup: !!backup, spbackup: sp?.ok, qrOk: q?.ok });
  });
  await step('20 settings: update store, clear cache, sync again', async () => { await msg('ui:updateStore', { shopId: apiShopId, patch: { alias: 'CANARY-STORE-ALIAS' } }); await msg('ui:sync'); await settle(3000); });
  await step('22 phone-app link + offer/privacy/WhatsApp/Telegram links in UI (hrefs only; not followed)', async () => {
    const hrefs = [];
    for (const r of ['account', 'help', 'settings', 'home', 'catalog']) { await route(r, 700); hrefs.push(...(await d.evaluate(() => [...document.querySelectorAll('a[href^="http"]')].map((a) => a.href)))); }
    return [...new Set(hrefs)].join(' | ');
  });
  await step('22b warehouse computer: owner PIN, staff verify (OTP) + team_join + team_check, packing log', async () => {
    await msg('ui:warehouseSet', { enabled: true, pin: '4321' });
    await msg('ui:ownerUnlock', { pin: '4321' });
    const v = await msg('ui:staffVerify', { email: 'canary-packer@example.test', code: state.otpCode, pin: '2468' });
    await msg('ui:staffCheck'); 
    await msg('ui:staffLogout'); await msg('ui:ownerUnlock', { pin: '4321' }); await msg('ui:warehouseSet', { enabled: false });
    return JSON.stringify(v).slice(0, 160);
  });
  await settle(2000);
  const dumpState = async (label) => {
    const pg = await ctx.newPage(); await pg.goto(`${EXT}/dashboard/dashboard.html#home`); await sleep(1500);
    const r = await pg.evaluate(async () => {
      const local = await chrome.storage.local.get(null);
      const sess = await chrome.storage.session.get(null).catch(() => ({}));
      const ls = {}; for (let i = 0; i < localStorage.length; i++) ls[localStorage.key(i)] = localStorage.getItem(localStorage.key(i));
      const idb = await (indexedDB.databases ? indexedDB.databases() : []);
      const caches_ = await caches.keys();
      let keyInfo = null;
      try {
        keyInfo = await new Promise((ok) => { const r = indexedDB.open('ksh-secrets'); r.onsuccess = () => { try { const tx = r.result.transaction('keys'); const g = tx.objectStore('keys').get('apiTokens'); g.onsuccess = () => ok({ type: Object.prototype.toString.call(g.result), extractable: g.result && g.result.extractable, algorithm: g.result && g.result.algorithm && g.result.algorithm.name }); g.onerror = () => ok('err'); } catch (e) { ok('err:' + e.message); } }; r.onerror = () => ok('open-err'); });
      } catch (e) { keyInfo = 'exc'; }
      return { local, sess, ls, idb, caches: caches_, keyInfo };
    });
    await pg.close();
    r.label = label;
    return r;
  };
  FLOW = 'dump A (signed in, end of use)';
  const dumpA = await dumpState('A: end of use, signed in');
  // copy of the profile while the browser is still running (LevelDB WAL is readable), for the on-disk grep of state A
  const profA = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-profileA-'));
  try { fs.cpSync(profile, profA, { recursive: true, filter: (src) => !/(Cache|Code Cache|GPUCache|Singleton|ShaderCache|DawnCache)/.test(src) }); } catch (e) { console.log('profile copy warn', e.message); }
  await step('23 clear cache (ui:clearCache) then sign out', async () => { await msg('ui:clearCache'); await settle(1000); await msg('ui:billingLogout'); });
  await settle(3000);
  FLOW = 'dump B (after clearCache + sign-out)';
  const dumpB = await dumpState('B: after clear cache + sign out');
  const dump = dumpA;
  await ctx.close();
  front.close();

  /* ------------------------------------------------------------------------------------------------ analysis */
  const types = Object.keys(C);
  const groupOf = (e) => {
    const p = e.path.split('?')[0];
    if (e.host === 'kaspi.kz') {
      if (p.startsWith('/shop/api/products')) return 'kaspi.kz /shop/api/products (Content API)';
      if (p.startsWith('/shop/api/')) return 'kaspi.kz /shop/api/v2 (Shop API)';
      if (p.startsWith('/shop/p/')) return 'kaspi.kz /shop/p/<code> (public product page)';
      if (p.startsWith('/waybill')) return 'kaspi.kz /waybill (PDF)';
      if (p.startsWith('/mc')) return 'kaspi.kz /mc/ (cabinet page load by the browser tab)';
      return 'kaspi.kz other';
    }
    if (e.host.endsWith('.supabase.co')) {
      if (p.startsWith('/auth/')) return 'supabase.co /auth/v1';
      if (p.startsWith('/rest/v1/rpc/')) return 'supabase.co /rest/v1/rpc';
      if (p.startsWith('/storage/')) return 'supabase.co /storage (price-list upload)';
      if (p.startsWith('/functions/')) return 'supabase.co /functions (telegram-bot)';
      return 'supabase.co other';
    }
    if (/(^|\.)(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com)$/.test(e.host)) return 'chromium-internal (browser itself, not the extension)';
    return e.host;
  };
  const endpointOf = (e) => {
    const p = e.path.split('?')[0].split('/').map((seg) => (/^[A-Za-z0-9+=_-]{16,}$/.test(seg) && /\d/.test(seg) && /[A-Za-z]/.test(seg) && seg !== 'classification' ? '<id>' : /^\d{6,}(\.pdf|\.jpg)?$/.test(seg) ? seg.replace(/^\d+/, '<n>') : /^-\d{6,}$/.test(seg) ? '-<code>' : /^e-\d$/.test(seg) ? 'e-<n>' : seg)).join('/').replace(/\/feed-[^/]+\/[^/]+\.xml$/, '/<feed>/<shop>.xml');
    return `${e.method}${e.preflight ? '(preflight)' : ''} ${e.host}${p}`;
  };
  const scanEntry = (e) => {
    const parts = {
      url: `${e.host}${e.path}`,
      headers: Object.entries(e.headers).map(([k, v]) => `${k}: ${v}`).join('\n'),
      body: e.body || '',
    };
    const res = {};
    for (const t of types) {
      const where = [];
      for (const [loc, txt] of Object.entries(parts)) { const h = scanText(t, txt); if (h.length) where.push(`${loc}`); }
      if (where.length) res[t] = where;
    }
    return res;
  };
  for (const e of LOG) { e.group = groupOf(e); e.endpoint = endpointOf(e); e.canaries = scanEntry(e); }
  const real = LOG.filter((e) => e.host !== 'egress-probe.invalid');
  const ext = real.filter((e) => e.group !== 'chromium-internal (browser itself, not the extension)');

  // requests.jsonl (masked)
  const masked = real.map((e) => ({ id: e.id, t: e.t, flow: e.flow, scheme: e.scheme, method: e.method, host: e.host, path: e.path, preflight: e.preflight, headers: Object.fromEntries(Object.entries(e.headers).map(([k, v]) => [k, mask(k, v)])), body: e.body, bodyBytes: e.bodyBytes, group: e.group, endpoint: e.endpoint, canaries_found: e.canaries }));
  fs.writeFileSync(path.join(OUT, 'requests.jsonl'), masked.map((m) => JSON.stringify(m)).join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'pw-route-log.jsonl'), PW.map((m) => JSON.stringify(m)).join('\n') + '\n');

  // canary matrix
  const groups = [...new Set(real.filter((e) => !e.preflight).map((e) => e.group))].sort((a, b) => (a.startsWith('chromium') ? 1 : 0) - (b.startsWith('chromium') ? 1 : 0) || a.localeCompare(b));
  const cell = (t, g) => {
    const rs = real.filter((e) => e.group === g && !e.preflight);
    const hit = rs.filter((e) => e.canaries[t]);
    if (!hit.length) return `no (${rs.length})`;
    const ids = hit.map((e) => e.id);
    const locs = [...new Set(hit.flatMap((e) => e.canaries[t]))].join('+');
    return `**FOUND** ${locs}: ${ids.length > 6 ? ids.slice(0, 6).join(',') + `,… (${ids.length})` : ids.join(',')}`;
  };
  let md = `# Canary matrix (rows = canary type, columns = destination group)\n\nGenerated ${new Date().toISOString()} by tests/audit/egress-audit.js. ${real.length} requests (${real.filter((e) => e.preflight).length} CORS preflights) to ${new Set(real.map((e) => e.host)).size} distinct hosts. no (N) = not found among N requests of that group. FOUND = canary (raw / URL-encoded / JSON \\u-escaped / base64) present in URL, headers or body of the listed request ids (see requests.jsonl).\n\n`;
  md += `| canary | ${groups.join(' | ')} |\n|---|${groups.map(() => '---').join('|')}|\n`;
  for (const t of types) md += `| ${t} (${C[t].slice(0, 2).join(' / ')}) | ${groups.map((g) => cell(t, g)).join(' | ')} |\n`;
  md += `\n## Per-endpoint detail (endpoint x canaries found; requests=count; preflights excluded)\n\n| endpoint | requests | canaries found (ids) |\n|---|---|---|\n`;
  const eps = new Map();
  for (const e of real.filter((x) => !x.preflight)) { const k = e.endpoint; if (!eps.has(k)) eps.set(k, { n: 0, hit: {} }); const o = eps.get(k); o.n++; for (const t of Object.keys(e.canaries)) (o.hit[t] ||= []).push(e.id); }
  for (const [k, o] of eps) md += `| ${k} | ${o.n} | ${Object.entries(o.hit).map(([t, ids]) => `${t}${Object.keys(o.hit).length ? '' : ''} [${ids.slice(0, 3).join(',')}${ids.length > 3 ? ',…' : ''}]`).join('; ') || '-'} |\n`;
  md += `\n## Server-bound telemetry bodies (verbatim, for reading what the aggregates contain)\n\n`;
  for (const fn of ['digest_report', 'health_report', 'usage_report', 'report_client_error', 'track_ux_events', 'track_funnel_event', 'get_license', 'ticket_create', 'team_invite']) {
    const rs = real.filter((e) => e.path.endsWith('/rpc/' + fn) && !e.preflight);
    md += `### ${fn} (${rs.length} requests)\n\n`;
    for (const e of rs.slice(0, 4)) md += `- ${e.id} [${e.flow}] \`${e.body.slice(0, 900).replace(/\n/g, ' ')}\`\n`;
    md += '\n';
  }
  const al = real.filter((e) => e.path.includes('/telegram-bot/alert'));
  md += `### telegram-bot/alert (${al.length} requests)\n\n` + al.slice(0, 3).map((e) => `- ${e.id} \`${e.body}\``).join('\n') + '\n';
  fs.writeFileSync(path.join(OUT, 'canary-matrix.md'), md);

  // endpoints.md
  let ep = '# Distinct egress endpoints\n\n| # | method host path | n | first flow | first id | body keys (first sample) |\n|---|---|---|---|---|---|\n';
  let i = 0;
  const seen = new Map();
  for (const e of real) { const k = e.endpoint; if (!seen.has(k)) seen.set(k, { n: 0, e }); seen.get(k).n++; }
  for (const [k, o] of seen) {
    let keys = '';
    try { const j = JSON.parse(o.e.body); keys = Object.keys(j).join(','); } catch { keys = o.e.bodyBytes ? `(non-JSON ${o.e.bodyBytes} B)` : ''; }
    ep += `| ${++i} | ${k} | ${o.n} | ${o.e.flow} | ${o.e.id} | ${keys} |\n`;
  }
  fs.writeFileSync(path.join(OUT, 'endpoints.md'), ep);

  // storage dump (A = end of use, B = after clear cache + sign out)
  const scanObj = (obj) => {
    const txt = JSON.stringify(obj);
    const hitsByType = {};
    for (const t of types) { const h = scanText(t, txt); if (h.length) hitsByType[t] = h.slice(0, 3); }
    return hitsByType;
  };
  const dumpMd = (dm) => {
    let o = `## Dump ${dm.label}\n\nchrome.storage.local keys: ${Object.keys(dm.local).length}; chrome.storage.session keys: ${Object.keys(dm.sess).length}; localStorage keys (extension origin): ${Object.keys(dm.ls).length}\nIndexedDB databases (extension origin): ${JSON.stringify(dm.idb)}\nCache Storage: ${JSON.stringify(dm.caches)}\nIDB ksh-secrets/keys/apiTokens: ${JSON.stringify(dm.keyInfo)}\n\n### chrome.storage.local (plaintext JSON scan)\n\n| key | size (chars) | canaries present |\n|---|---|---|\n`;
    for (const [k, v] of Object.entries(dm.local)) o += `| ${k} | ${JSON.stringify(v).length} | ${Object.keys(scanObj(v)).join(', ') || '-'} |\n`;
    o += `\n### chrome.storage.session\n\n| key | size | canaries |\n|---|---|---|\n`;
    for (const [k, v] of Object.entries(dm.sess)) o += `| ${k} | ${JSON.stringify(v).length} | ${Object.keys(scanObj(v)).join(', ') || '-'} |\n`;
    o += `\n### localStorage\n\n${Object.entries(dm.ls).map(([k, v]) => `- ${k} = ${String(v).slice(0, 120)}`).join('\n') || '(empty)'}\n`;
    const tok = dm.local['ksh.apiTokens'];
    o += `\n### Kaspi API token at rest\n\n\`ksh.apiTokens\` = ${JSON.stringify(tok)?.slice(0, 300)}\n\n- plaintext KASPI_TOKEN canary anywhere in chrome.storage.local: ${JSON.stringify(dm.local).includes(TOKEN) ? '**YES**' : 'no'}; in chrome.storage.session: ${JSON.stringify(dm.sess).includes(TOKEN) ? '**YES**' : 'no'}\n- value format enc1:<iv>:<ciphertext> (AES-GCM; key = non-extractable CryptoKey in IndexedDB ksh-secrets): ${tok && Object.values(tok).length && Object.values(tok).every((v) => String(v).startsWith('enc1:')) ? 'yes' : 'n/a or NO'}\n- last 4 chars in plaintext (settings store.api.last4): ${JSON.stringify(dm.local['ksh.settings'] || {}).includes('"last4":"0001"') ? 'yes' : 'no'}\n- SHA-256 token hash stored in plaintext (store.api.tokenHash): ${JSON.stringify(dm.local['ksh.settings'] || {}).includes(TOKEN_HASH) ? 'yes' : 'no'}\n- Supabase session tokens (ksh.session) in plaintext: ${dm.local['ksh.session'] ? 'PRESENT: ' + JSON.stringify(Object.keys(dm.local['ksh.session'])) : 'absent'}\n- ksh.snapshots (order/customer cache) present: ${Object.keys(dm.local).filter((k) => /snap/i.test(k)).join(', ') || 'no'}\n\n`;
    return o;
  };
  fs.writeFileSync(path.join(OUT, 'storage-dump.md'), `# Local storage dump\n\n` + dumpMd(dumpA) + dumpMd(dumpB));
  fs.writeFileSync(path.join(OUT, 'storage-local.json'), JSON.stringify({ A: dumpA, B: dumpB }, null, 1));

  // ui visible texts: canaries visible inside the dashboard DOM
  let uv = '# Canaries visible in the dashboard DOM per page (data shown to the user on this device) and in local files\n\n| page / local artefact | canaries present |\n|---|---|\n';
  for (const [k, v] of Object.entries(visible)) uv += `| ${k} | ${Object.keys(scanObj(v)).join(', ') || '-'} |\n`;
  fs.writeFileSync(path.join(OUT, 'ui-visible.md'), uv);

  // profile grep (files on disk): A = copy taken while running (signed in), B = after browser closed (post clear+sign-out)
  const probes = { KASPI_TOKEN: TOKEN, TOKEN_SHA256: TOKEN_HASH, STORE_NAME: 'CANARY-STORE', BUYER_NAME_prefix: 'CANARY-BUYER-', BUYER_NAME_cyr: 'ИВАНОВ', PRODUCT_NAME: 'CANARY-PRODUCT-', SKU: 'CANARY-SKU-', SUPPLIER: 'CANARY-SUPPLIER', PURCHASE_COST_in_costs: '"CANARY-SKU-1":123456', BUYER_PHONE: '7010009911', BUYER_ADDRESS: 'CANARY-ADDR', BACKUP_PASSPHRASE: 'CANARY-PASSPHRASE-XYZ', TICKET_TEXT: 'CANARY-TICKET-TEXT', OWNER_EMAIL: 'owner-canary@example.test', SUPABASE_SESSION_JWT_header: 'eyJhbGciOiJub25lIn0' };
  const grepDir = (dir) => {
    const files = [];
    (function walk(d0) { for (const n of fs.readdirSync(d0, { withFileTypes: true })) { const q = path.join(d0, n.name); if (n.isDirectory()) walk(q); else if (n.isFile()) files.push(q); } })(dir);
    const found = {};
    for (const f of files) {
      let buf; try { if (fs.statSync(f).size > 300e6) continue; buf = fs.readFileSync(f); } catch { continue; }
      for (const [k, sx] of Object.entries(probes)) for (const enc of ['utf8', 'utf16le']) if (buf.includes(Buffer.from(sx, enc))) (found[k] ||= new Set()).add(path.relative(dir, f) + ` [${enc}]`);
    }
    return { n: files.length, found };
  };
  const gA = grepDir(profA), gB = grepDir(profile);
  let pg = `# Profile directory grep\n\nA = copy of the profile taken while signed in (${gA.n} files); B = profile after clear cache + sign-out + browser closed (${gB.n} files). Searched as UTF-8 and UTF-16LE. LevelDB .ldb tables may be Snappy-compressed (absence there is weaker evidence); positive controls: STORE_NAME / SKU are plaintext in chrome.storage and are found in the LevelDB write-ahead .log.\n\n| probe | A: files containing it | B: files containing it |\n|---|---|---|\n`;
  for (const k of Object.keys(probes)) pg += `| ${k} (\`${probes[k].slice(0, 36)}\`) | ${gA.found[k] ? [...gA.found[k]].slice(0, 6).join('<br>') : 'not found'} | ${gB.found[k] ? [...gB.found[k]].slice(0, 6).join('<br>') : 'not found'} |\n`;
  fs.writeFileSync(path.join(OUT, 'profile-grep.md'), pg);

  fs.writeFileSync(path.join(OUT, 'steps.json'), JSON.stringify({ steps, lastAnswers: SEND, pageErrors: errs.slice(0, 30), pw_route_requests: PW.length, server_requests: real.length }, null, 1));
  const summary = { requests: real.length, preflights: real.filter((e) => e.preflight).length, hosts: [...new Set(real.map((e) => e.host))], extension_requests: ext.length, endpoints: seen.size, steps_ok: steps.filter((s) => s.ok).length, steps_failed: steps.filter((s) => !s.ok).map((s) => s.step) };
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  try { fs.rmSync(profA, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }); fs.rmSync(extDir, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(0);
})().catch((e) => { console.error('AUDIT FAILED', e); process.exit(1); });
