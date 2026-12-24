// Launch-day rule (2026-11-30): ALL payments are off in the client; the voluntary-support QR stays visible.
//   node tests/unit/payments-off.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAYMENTS_ENABLED, PAYMENT_RPCS, isPaymentRpc, paymentsBlocked } from '../../shared/payments-switch.js';
import { DONATION_PAY_URL, normalizeSupport } from '../../shared/support.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('master switch is OFF', () => assert.equal(PAYMENTS_ENABLED, false));
t('every payment-creating RPC is blocked while off, nothing else', () => {
  for (const fn of ['create_invoice', 'request_store_addon', 'create_supporter_invoice', 'ensure_renewal_invoice', 'resume_subscription', 'resume_supporter', 'cancel_my_invoice']) {
    assert.ok(PAYMENT_RPCS.includes(fn), fn); assert.equal(paymentsBlocked(fn), true, fn); assert.equal(paymentsBlocked(fn, true), false, `${fn} passes when explicitly on`);
  }
  for (const fn of ['get_license', 'get_entitlements', 'get_support_state', 'my_referral', 'export_my_data', 'track_funnel_event']) assert.equal(paymentsBlocked(fn), false, fn);
  assert.equal(isPaymentRpc('x'), false);
});
t('billing.js: the single RPC choke point refuses payment functions before any network call', () => {
  const b = src('background/billing.js');
  assert.match(b, /import \{ paymentsBlocked \} from '\.\.\/shared\/payments-switch\.js'/);
  const i = b.indexOf('async function rpc(fn, args = {}) {'); assert.ok(i > 0);
  const body = b.slice(i, i + 400);
  assert.ok(body.indexOf('paymentsBlocked(fn)') > 0 && body.indexOf('paymentsBlocked(fn)') < body.indexOf('accessToken()'), 'guard is the first statement');
  assert.ok(body.includes("'payments_disabled'"));
});
t('dashboard: no plan/pending-invoice card, no supporter subscribe button, no upsell window while off', () => {
  const d = src('dashboard/dashboard.js');
  assert.match(d, /import \{ PAYMENTS_ENABLED \} from '\.\.\/shared\/payments-switch\.js'/);
  assert.ok(d.includes('PAYMENTS_ENABLED ? pendingCard : null') && d.includes('PAYMENTS_ENABLED && !lic.freeAccess ? planCard : null'));
  assert.ok(d.includes('PAYMENTS_ENABLED && e.paymentsEnabled'));
  assert.ok(d.includes('!PAYMENTS_ENABLED || !needsUpsell(lic, used)'));
});
t('the owner QR link is valid and the dialog always uses it', () => {
  assert.match(DONATION_PAY_URL, /^https:\/\/qr\.kaspi\.kz\/[0-9A-Za-z]{10,80}$/);
  assert.equal(normalizeSupport({ enabled: true, pay_url: DONATION_PAY_URL }).payUrl, DONATION_PAY_URL, 'same URL passes the server-side validation too');
  const d = src('dashboard/donate.js');
  assert.ok(d.includes('cfg.payUrl || DONATION_PAY_URL') && !d.includes("dataset: { donate: 'unavailable' }"), 'no «unavailable» branch: the QR is always rendered');
  assert.ok(fs.existsSync(path.join(ROOT, 'icons/support-kaspi-qr.png')));
});
t('RU/KZ: payments_disabled error text exists; QR title is not «Оплата»', () => {
  for (const l of ['ru', 'kk']) { const j = JSON.parse(src(`locales/${l}.json`)); assert.ok(j.errors.payments_disabled.length > 5, l); assert.ok(!/^Оплата/.test(j.donate.scanTitle), l); }
});
console.log(`payments-off: ${n} checks`);
