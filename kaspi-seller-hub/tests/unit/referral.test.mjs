// Referral invitations, client side (migration 040): shared/referral.js helpers and background/billing.js
// referralInfo()/applyReferral() against a scripted server. The server owns the real decisions (tests/sql/test35.sql);
// here we check normalisation, the random device id, what is sent, and that a rejection is never shown as success.
//   node tests/unit/referral.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const R = await import(pathToFileURL(path.join(ROOT, 'shared/referral.js')).href);
let n = 0, store = {}, routes = {}, calls = [];
const t = async (name, fn) => { store = {}; routes = {}; calls = []; await fn(); n++; console.log('ok', name); };

// ----- pure helpers -----
await t('normalizeRefCode: case/space tolerant, anything else → empty', () => {
  assert.equal(R.normalizeRefCode('  sp-ab23cd '), 'SP-AB23CD');
  for (const bad of ['', null, undefined, 5, {}, 'SP-ABC', 'SP-ABCDEFG', 'XX-ABCDEF', 'SP-AB 3CD', '<script>', 'SP-ABCDE\n'.repeat(2)]) assert.equal(R.normalizeRefCode(bad), '', String(bad));
});
await t('refCodeFromUrl reads only ?ref=', () => {
  assert.equal(R.refCodeFromUrl('https://saudapulse.kz/?ref=sp-ab23cd'), 'SP-AB23CD');
  assert.equal(R.refCodeFromUrl('https://saudapulse.kz/?x=SP-AB23CD'), '');
  assert.equal(R.refCodeFromUrl('https://saudapulse.kz/#ref=SP-AB23CD'), '');
  assert.equal(R.refCodeFromUrl('not a url'), ''); assert.equal(R.refCodeFromUrl(undefined), '');
});
await t('newDeviceId: random, well-formed, 128 bits, not derived from anything', () => {
  const a = R.newDeviceId(), b = R.newDeviceId();
  assert.match(a, /^D-[0-9a-f]{32}$/); assert.ok(R.validDeviceId(a)); assert.notEqual(a, b);
  assert.equal(R.newDeviceId((arr) => arr.fill(0)), 'D-' + '0'.repeat(32));
  for (const bad of [null, '', 'short', 'x'.repeat(65), 'has space 1234567890', 5]) assert.equal(R.validDeviceId(bad), false);
});
await t('interpretApply: only {ok:true} is success; garbage/unknown error shapes are failures', () => {
  assert.deepEqual(R.interpretApply({ ok: true, bonus_days: 7 }), { ok: true, bonusDays: 7 });
  assert.deepEqual(R.interpretApply({ ok: false, error: 'same_device' }), { ok: false, error: 'same_device' });
  for (const r of [null, undefined, 'ok', 1, {}, { ok: 'true' }, { bonus_days: 7 }, { ok: false }, { ok: false, error: '<b>x</b>' }, { ok: false, error: 'x'.repeat(99) }]) assert.equal(R.interpretApply(r).ok, false, JSON.stringify(r));
  assert.equal(R.interpretApply({ ok: false, error: '<b>x</b>' }).error, 'unknown');
});
await t('normalizeReferralCard: safe numbers, nothing applied by default', () => {
  assert.deepEqual(R.normalizeReferralCard({ code: 'sp-ab23cd', count: 2, bonus_days: 28, pending: 1, rewarded: 2, applied: true, can_apply: false }),
    { code: 'SP-AB23CD', count: 2, bonus_days: 28, pending: 1, rewarded: 2, applied: true, can_apply: false });
  assert.deepEqual(R.normalizeReferralCard(null), { code: '', count: 0, bonus_days: 0, pending: 0, rewarded: 0, applied: false, can_apply: false });
  assert.equal(R.normalizeReferralCard({ count: -5, pending: 'x', can_apply: 'yes' }).can_apply, false);
  assert.equal(R.normalizeReferralCard({ count: -5 }).count, 0);
});

// ----- billing.js against a scripted server -----
const URL_ = 'https://test-project.supabase.co';
const dir = mkdtempSync(path.join(tmpdir(), 'ksh-ref-'));
mkdirSync(path.join(dir, 'background')); mkdirSync(path.join(dir, 'shared'));
for (const f of ['background/billing.js', 'shared/license-signature.js', 'shared/ads.js', 'shared/support.js', 'shared/referral.js']) writeFileSync(path.join(dir, f), readFileSync(path.join(ROOT, f)));
writeFileSync(path.join(dir, 'shared/payments-switch.js'), readFileSync(path.join(ROOT, 'shared/payments-switch.js'), 'utf8').replace('export const PAYMENTS_ENABLED = false', 'export const PAYMENTS_ENABLED = true'));   // test copy: exercise the payment code path; production value is asserted in payments-off.test.mjs
writeFileSync(path.join(dir, 'shared/billing-config.js'), readFileSync(path.join(ROOT, 'shared/billing-config.js'), 'utf8')
  .replace(/supabaseUrl: '[^']*'/, `supabaseUrl: '${URL_}'`).replace(/supabaseAnonKey: '[^']*'/, "supabaseAnonKey: 'anon'"));
globalThis.chrome = { storage: { local: {
  async get(k) { const keys = Array.isArray(k) ? k : [k]; return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, structuredClone(store[x])])); },
  async set(o) { Object.assign(store, structuredClone(o)); },
  async remove(k) { (Array.isArray(k) ? k : [k]).forEach((x) => delete store[x]); } }, session: { async remove() {} } }, runtime: { getURL: (p) => p } };
globalThis.fetch = async (url, opts) => {
  const route = Object.keys(routes).find((r) => String(url).includes(r));
  calls.push({ route, body: opts?.body ? JSON.parse(opts.body) : null });
  const next = route && routes[route].shift();
  if (!next) throw new Error(`unexpected request ${url}`);
  if (next === 'offline') throw new TypeError('Failed to fetch');
  const [status, body] = next;
  return { ok: status >= 200 && status < 300, status, text: async () => (body == null ? '' : JSON.stringify(body)) };
};
const B = await import(pathToFileURL(path.join(dir, 'background/billing.js')).href);
const APPLY = '/rest/v1/rpc/apply_referral_code', REG = '/rest/v1/rpc/referral_register_device', CARD = '/rest/v1/rpc/my_referral';
const signIn = () => { store['ksh.session'] = { access_token: 'tok', refresh_token: 'r', user_id: 'u1', email: 'a@b.c', expires_at: Date.now() + 3600e3 }; };

await t('apply: sends only the normalised code and a random device id (no email/user id), device id is created once and reused', async () => {
  signIn(); routes = { [APPLY]: [[200, { ok: true, bonus_days: 7 }], [200, { ok: true, bonus_days: 7 }]] };
  assert.deepEqual(await B.applyReferral(' sp-ab23cd '), { ok: true, bonusDays: 7 });
  await B.applyReferral('SP-AB23CD');
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['p_code', 'p_device']);
  assert.equal(calls[0].body.p_code, 'SP-AB23CD');
  assert.match(calls[0].body.p_device, /^D-[0-9a-f]{32}$/);
  assert.equal(calls[1].body.p_device, calls[0].body.p_device); assert.equal(store['ksh.refDeviceId'], calls[0].body.p_device);
  assert.ok(!JSON.stringify(calls).match(/a@b\.c|u1/));
});
await t('a corrupted stored device id is replaced', async () => {
  signIn(); store['ksh.refDeviceId'] = '<script>'; routes = { [APPLY]: [[200, { ok: true, bonus_days: 7 }]] };
  await B.applyReferral('SP-AB23CD'); assert.match(calls[0].body.p_device, /^D-[0-9a-f]{32}$/);
});
await t('server rejection {ok:false,error} is returned as a failure, not success', async () => {
  signIn(); routes = { [APPLY]: [[200, { ok: false, error: 'device_used' }]] };
  assert.deepEqual(await B.applyReferral('SP-AB23CD'), { ok: false, error: 'device_used' });
});
await t('hard rejections (already_referred / self_referral) still throw; signed-out never calls the network', async () => {
  signIn(); routes = { [APPLY]: [[400, { message: 'already_referred' }]] };
  await assert.rejects(() => B.applyReferral('SP-AB23CD'));
  store = {}; calls = [];
  await assert.rejects(() => B.applyReferral('SP-AB23CD')); assert.equal(calls.length, 0);
});
await t('card: registers the device first, normalises the card; a failing registration does not break the card', async () => {
  signIn(); routes = { [REG]: [[200, { ok: true }]], [CARD]: [[200, { code: 'SP-AB23CD', count: 1, bonus_days: 14, applied: false, can_apply: true, pending: 2, rewarded: 1 }]] };
  const c = await B.referralInfo();
  assert.deepEqual(calls.map((x) => x.route), [REG, CARD]); assert.deepEqual(Object.keys(calls[0].body), ['p_device']); assert.deepEqual(calls[1].body, {});
  assert.deepEqual(c, { code: 'SP-AB23CD', count: 1, bonus_days: 14, pending: 2, rewarded: 1, applied: false, can_apply: true });
  calls = []; routes = { [REG]: ['offline'], [CARD]: [[200, { code: 'SP-AB23CD', can_apply: true }]] };
  assert.equal((await B.referralInfo()).can_apply, true);
});
console.log(`\n${n} passed`);
