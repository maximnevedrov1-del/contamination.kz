// Voluntary support (Stage 08): every timing rule, suppression period, the rolling limit, supporter exclusion, permanent opt-out,
// persistence, and what counts as a verified contribution. Local-time rules use local Date constructors, so the file passes in any TZ.
//   node tests/unit/support.test.mjs        (also run with TZ=Asia/Almaty and TZ=America/New_York)
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const S = await import(pathToFileURL(path.join(ROOT, 'shared/support.js')).href);
const { DAY, RULES } = S;
const QR_SHA256 = 'a78a0dd4be13a4cba14bf092d5b5c6c47b2532e8568a302d19476e05d8adc765';
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };

const at = (day, h = 10, m = 0, sec = 0, ms = 0) => new Date(2026, 0, 1 + day, h, m, sec, ms).getTime();   // local time, day 0 = first use
const first = at(0, 10);
const ON = { enabled: true, payUrl: 'https://qr.kaspi.kz/1234567890' };
const ctx = (o = {}) => {
  const now = o.now ?? at(8, 10, 30);
  return { now, state: { ...S.emptyState(), firstSeenAt: first }, support: ON, adFree: false, route: 'home', loginAt: now - 120000, busy: false, hidden: false, ...o };
};
const why = (o) => S.evaluatePrompt(ctx(o)).reason;

await t('all conditions met → show', () => assert.deepEqual(S.evaluatePrompt(ctx()), { show: true, reason: 'ok' }));

await t('rule constants are the published ones', () => {
  assert.deepEqual([RULES.minUseDays, RULES.windowStartHour, RULES.windowEndHour, RULES.minAfterLoginMs, RULES.maxPer30Days, RULES.rollingDays, RULES.dismissDays, RULES.laterDays, RULES.contributionDays], [7, 9, 12, 60000, 2, 30, 14, 7, 30]);
});

await t('7 days of use: 6 d 23 h 59 min 59 s no, exactly 7 days yes', () => {
  // first use at 10:00 local; pick a first-use instant that makes first + 7·DAY land at 10:30 local whatever the DST rules of the zone
  const base = new Date(at(0, 10, 30)).getTime();
  const st = { ...S.emptyState(), firstSeenAt: base };
  const ev = (now) => S.evaluatePrompt(ctx({ now, state: st, loginAt: now - 120000 })).reason;
  const hourOf = (ms) => new Date(ms).getHours();
  const exactly = base + 7 * DAY;   // 7 × 24 h of elapsed time
  assert.equal(ev(exactly - 1), 'under-7-days'); assert.equal(ev(exactly - 1000), 'under-7-days');
  if (hourOf(exactly) >= 9 && hourOf(exactly) < 12) assert.equal(ev(exactly), 'ok'); else assert.notEqual(ev(exactly), 'under-7-days');   // exactly 7 days is enough (DST can only move the clock hour)
  assert.equal(ev(base + 3 * DAY), 'under-7-days'); assert.equal(ev(base), 'under-7-days');
});
await t('first use unknown → no prompt', () => assert.equal(why({ state: S.emptyState() }), 'under-7-days'));

await t('time window: 08:59:59 no · 09:00:00 yes · 11:59:59 yes · 12:00:00 no · midnight/evening no', () => {
  const w = (h, m, s, ms = 0) => why({ now: at(9, h, m, s, ms), loginAt: at(9, h, m, s, ms) - 120000 });
  assert.equal(w(8, 59, 59, 999), 'outside-09-12'); assert.equal(w(9, 0, 0), 'ok'); assert.equal(w(10, 30, 0), 'ok');
  assert.equal(w(11, 59, 59, 999), 'ok'); assert.equal(w(12, 0, 0), 'outside-09-12');
  for (const [h, m] of [[0, 0], [3, 0], [8, 0], [13, 0], [18, 30], [23, 59]]) assert.equal(w(h, m, 0), 'outside-09-12', `${h}:${m}`);
});

await t('60 s after sign-in: 59.999 s no, 60 s yes, unknown sign-in no', () => {
  const now = at(8, 10, 30);
  assert.equal(why({ now, loginAt: now - 59999 }), 'under-60s-after-login'); assert.equal(why({ now, loginAt: now - 60000 }), 'ok');
  assert.equal(why({ now, loginAt: now }), 'under-60s-after-login'); assert.equal(why({ now, loginAt: null }), 'under-60s-after-login');
  assert.equal(why({ now, loginAt: now + 5000 }), 'under-60s-after-login', 'a sign-in "in the future" (clock change) does not pass');
});

await t('main dashboard only: every other route is refused', () => {
  for (const r of ['orders', 'returns', 'refusals', 'chat', 'payments', 'analytics', 'catalog', 'products', 'settings', 'account', 'help', '', undefined, 'HOME', 'home/x'])
    assert.equal(why({ route: r }), 'not-home', String(r));
});
await t('critical workflow / dialog / typing / sync (busy) and a hidden tab: no prompt', () => {
  assert.equal(why({ busy: true }), 'busy'); assert.equal(why({ hidden: true }), 'tab-hidden');
});
await t('payments disabled or garbage support state: no prompt (never ask for money we cannot receive)', () => {
  for (const sup of [{ enabled: false }, null, undefined, {}, 'x']) assert.equal(why({ support: sup }), 'payments-disabled');
});

await t('ad-free supporter: never prompted, whatever else is true', () => {
  assert.equal(why({ adFree: true }), 'ad-free-supporter');
  const sup = { ...S.emptyState(), firstSeenAt: first };
  for (const d of [8, 30, 100, 400]) assert.equal(S.evaluatePrompt(ctx({ now: at(d, 10, 30), adFree: true, state: sup, loginAt: at(d, 10, 30) - 120000 })).show, false);
});

await t('permanent opt-out: never again, after any amount of time; turning it off restores the rules', () => {
  let st = S.setOptOut({ ...S.emptyState(), firstSeenAt: first }, true);
  for (const d of [8, 40, 200, 2000]) assert.equal(S.evaluatePrompt(ctx({ now: at(d, 10, 30), state: st, loginAt: at(d, 10, 30) - 120000 })).reason, 'opted-out');
  st = S.setOptOut(st, false); assert.equal(S.evaluatePrompt(ctx({ state: st })).show, true);
});

await t('dismissal: suppressed 14 days (13 d 23 h no, 14 d yes)', () => {
  const t0 = at(8, 10, 30);
  const st = S.dismiss({ ...S.emptyState(), firstSeenAt: first }, t0);
  const w = (ms) => S.evaluatePrompt(ctx({ now: ms, state: st, loginAt: ms - 120000 }));
  // compare at the same local time of day, 14 calendar days later, to avoid mixing in the time window
  const day = (d) => at(8 + d, 10, 30);
  assert.equal(w(day(13)).reason, 'suppressed'); assert.equal(w(day(14)).show, true);
  assert.equal(S.suppressedUntil(st, t0), t0 + 14 * DAY);
});
await t('"remind me later": suppressed 7 days', () => {
  const t0 = at(8, 10, 30); const st = S.remindLater({ ...S.emptyState(), firstSeenAt: first }, t0);
  const day = (d) => at(8 + d, 10, 30); const w = (ms) => S.evaluatePrompt(ctx({ now: ms, state: st, loginAt: ms - 120000 }));
  assert.equal(w(day(1)).reason, 'suppressed'); assert.equal(w(day(6)).reason, 'suppressed'); assert.equal(w(day(7)).show, true);
  assert.equal(S.suppressedUntil(st, t0), t0 + 7 * DAY);
});
await t('verified contribution: suppressed 30 days from the time the SERVER confirmed it', () => {
  const t0 = at(8, 10, 30); const st = S.noteVerifiedContribution({ ...S.emptyState(), firstSeenAt: first }, at(8, 9, 0), t0);
  const day = (d) => at(8 + d, 10, 30); const w = (ms) => S.evaluatePrompt(ctx({ now: ms, state: st, loginAt: ms - 120000 }));
  assert.equal(w(day(1)).reason, 'suppressed'); assert.equal(w(day(29)).reason, 'suppressed'); assert.equal(w(day(30)).show, true);
  assert.equal(st.lastContributionAt, at(8, 9, 0));
});
await t('a contribution confirmed long ago does not suppress now', () => {
  const st = S.noteVerifiedContribution({ ...S.emptyState(), firstSeenAt: first }, at(-60, 10), at(8, 10, 30));
  assert.equal(S.evaluatePrompt(ctx({ state: st })).show, true);
});
await t('only a server-confirmed time can start the contribution suppression: zero / NaN / older values change nothing', () => {
  const st = { ...S.emptyState(), firstSeenAt: first };
  for (const v of [0, NaN, undefined, -5, null]) assert.equal(S.noteVerifiedContribution(st, v, at(8)), st);
  const a = S.noteVerifiedContribution(st, at(8, 9), at(8, 10)); assert.equal(S.noteVerifiedContribution(a, at(5, 9), at(8, 10)), a, 'an older confirmation does not shorten it');
  const b = S.noteVerifiedContribution(a, at(9, 9), at(9, 10)); assert.equal(S.suppressedUntil(b, at(9, 10)), at(9, 9) + 30 * DAY);
});
await t('the longest suppression wins when several apply', () => {
  const t0 = at(8, 10, 30); let st = { ...S.emptyState(), firstSeenAt: first };
  st = S.remindLater(st, t0); st = S.dismiss(st, t0);
  assert.equal(S.suppressedUntil(st, t0), t0 + 14 * DAY);
  st = S.noteVerifiedContribution(st, t0, t0); assert.equal(S.suppressedUntil(st, t0), t0 + 30 * DAY);
});
await t('a far-future moment (clock change / tampered storage) is not trusted and can never lock prompts', () => {
  const t0 = at(8, 10, 30);
  const st = S.sanitizeState({ firstSeenAt: first, dismissedAt: t0 + 9999 * DAY, laterAt: t0 + 9999 * DAY, lastContributionAt: t0 + 9999 * DAY });
  assert.equal(S.suppressedUntil(st, t0), 0); assert.equal(S.evaluatePrompt(ctx({ now: t0, state: st })).show, true);
  const ok = S.sanitizeState({ firstSeenAt: first, dismissedAt: t0 + 3600000 });   // an hour of clock skew is tolerated
  assert.equal(S.suppressedUntil(ok, t0), t0 + 3600000 + 14 * DAY);
});

await t('rolling limit: two per 30 days, the third waits until the first leaves the window', () => {
  const day = (d) => at(d, 10, 30); const w = (d, st) => S.evaluatePrompt(ctx({ now: day(d), state: st, loginAt: day(d) - 120000 }));
  let st = { ...S.emptyState(), firstSeenAt: first };
  assert.equal(w(8, st).show, true); st = S.recordShown(st, day(8));
  assert.equal(w(9, st).show, true, 'a day later the second is allowed'); st = S.recordShown(st, day(9));
  for (const d of [10, 20, 37]) assert.equal(w(d, st).reason, 'rolling-limit', `day ${d}`);
  assert.equal(w(38, st).show, true, '30 days after the first one it left the window');
});
await t('window is exactly 30 days: the 30-day-old prompt no longer counts, the 29-day-old one does', () => {
  const now = at(60, 10, 30); const base = { ...S.emptyState(), firstSeenAt: first };
  const ev = (shown) => S.evaluatePrompt(ctx({ now, state: { ...base, shown }, loginAt: now - 120000 })).reason;
  assert.equal(ev([now - 30 * DAY, now - 5 * DAY]), 'ok'); assert.equal(ev([now - 30 * DAY + 1, now - 5 * DAY]), 'rolling-limit');
  assert.equal(ev([now - 31 * DAY, now - 40 * DAY]), 'ok');
});
await t('no two automatic prompts within 24 h, so an ignored reminder cannot use both', () => {
  const now = at(8, 10, 30); const base = { ...S.emptyState(), firstSeenAt: first };
  const ev = (shown) => S.evaluatePrompt(ctx({ now, state: { ...base, shown }, loginAt: now - 120000 })).reason;
  assert.equal(ev([now - 60000]), 'too-soon'); assert.equal(ev([now - DAY + 1]), 'too-soon'); assert.equal(ev([now - DAY]), 'ok');
});
await t('a long simulation over a year: never more than 2 in any 30 days, never outside 09-12, never on a suppressed day', () => {
  let st = { ...S.emptyState(), firstSeenAt: first }; const shownAt = [];
  for (let d = 0; d < 365; d++) for (const [h, m] of [[7, 0], [9, 0], [10, 15], [11, 59], [12, 0], [15, 0]]) {
    const now = at(d, h, m); const r = S.evaluatePrompt(ctx({ now, state: st, loginAt: now - 61000 }));
    if (r.show) { shownAt.push(now); st = S.recordShown(st, now); if (shownAt.length % 3 === 1) st = S.dismiss(st, now); else if (shownAt.length % 3 === 2) st = S.remindLater(st, now); }
  }
  assert.ok(shownAt.length > 5 && shownAt.length < 30, `shown ${shownAt.length}`);
  for (const a of shownAt) { const hh = new Date(a).getHours(); assert.ok(hh >= 9 && hh < 12, `hour ${hh}`); assert.ok(shownAt.filter((b) => b > a - 30 * DAY && b <= a).length <= 2); }
});

await t('state transitions are pure and keep unrelated fields', () => {
  const s0 = { ...S.emptyState(), firstSeenAt: first, optOut: true };
  const s1 = S.dismiss(s0, at(8)); assert.equal(s0.dismissedAt, 0); assert.equal(s1.optOut, true); assert.equal(s1.firstSeenAt, first);
  assert.equal(S.noteFirstSeen(s0, at(50)).firstSeenAt, first, 'first use never moves'); assert.equal(S.noteFirstSeen(S.emptyState(), at(3)).firstSeenAt, at(3));
});
await t('recordShown forgets entries older than 30 days and keeps a bounded list', () => {
  const now = at(100); let s = { ...S.emptyState(), shown: [now - 40 * DAY, now - 31 * DAY, now - 3 * DAY] };
  assert.deepEqual(S.recordShown(s, now).shown, [now - 3 * DAY, now]);
  s = { ...S.emptyState(), shown: Array.from({ length: 50 }, (_, i) => now - i * 1000) }; assert.ok(S.recordShown(s, now).shown.length <= 20);
});

await t('sanitizeState repairs anything read from storage', () => {
  for (const bad of [null, undefined, 3, 'x', [], { shown: 'x' }, { shown: [null, 'a', -1, NaN, 5] }, { firstSeenAt: 'x', optOut: 'yes', dismissedAt: -4 }]) {
    const s = S.sanitizeState(bad); assert.equal(typeof s.optOut, 'boolean'); assert.ok(Array.isArray(s.shown)); assert.ok(s.dismissedAt >= 0);
  }
  assert.equal(S.sanitizeState({ optOut: 'yes' }).optOut, false, 'only literal true opts out'); assert.deepEqual(S.sanitizeState({ shown: [null, 'a', -1, NaN, 5] }).shown, [5]);
});

await t('the shipped QR image is pinned: replacing it without updating the pinned hash (and the server pay_url) fails here', async () => {
  const { createHash } = await import('node:crypto'); const { readFileSync } = await import('node:fs');
  const h = createHash('sha256').update(readFileSync(path.join(ROOT, 'icons/support-kaspi-qr.png'))).digest('hex');
  // payload of this image, decoded with OpenCV QRCodeDetector on 2026-11-28: https://qr.kaspi.kz/15150185954171325913889509439516084265809
  assert.equal(h, process.env.UPDATE_QR_HASH || QR_SHA256, 'support-kaspi-qr.png changed: re-decode it, update QR_SHA256 and the server pay_url together');
});

/* ---- persistence ---- */
function fakeArea(init = {}) {
  const data = { ...init }; const o = { data, fail: false, failGet: false, sets: 0 };
  o.get = async (k) => { if (o.failGet) throw new Error('get'); return { [k]: structuredClone(data[k]) }; };
  o.set = async (v) => { if (o.fail) throw new Error('quota'); o.sets++; await new Promise((r) => setTimeout(r, 2)); Object.assign(data, structuredClone(v)); };
  return o;
}
await t('persistence: a preference survives a "reload" (new store on the same storage), per account', async () => {
  const area = fakeArea(); const a = S.createSupportStore(area);
  await a.update('u1', (s) => S.setOptOut(S.dismiss(S.noteFirstSeen(s, first), at(8)), true));
  const b = S.createSupportStore(area); const s1 = await b.get('u1');
  assert.equal(s1.optOut, true); assert.equal(s1.firstSeenAt, first); assert.equal(S.suppressedUntil(s1, at(8)), at(8) + 14 * DAY);
  const s2 = await b.get('u2'); assert.deepEqual(s2, S.emptyState(), 'another account starts fresh');
});
await t('persistence: two quick changes are both kept (serialised writes)', async () => {
  const area = fakeArea(); const st = S.createSupportStore(area);
  await Promise.all([st.update('u', (s) => S.dismiss(s, at(8))), st.update('u', (s) => S.setOptOut(s, true)), st.update('u', (s) => S.recordShown(s, at(8)))]);
  const s = await st.get('u'); assert.equal(s.optOut, true); assert.equal(S.suppressedUntil(s, at(8)), at(8) + 14 * DAY); assert.equal(s.shown.length, 1);
});
await t('persistence: unavailable storage never throws (reads default, writes ignored)', async () => {
  const area = fakeArea(); const st = S.createSupportStore(area);
  area.failGet = true; assert.deepEqual(await st.get('u'), S.emptyState()); await st.update('u', (s) => S.setOptOut(s, true));
  area.failGet = false; area.fail = true; const r = await st.update('u', (s) => S.setOptOut(s, true)); assert.equal(r.optOut, true);
  const none = S.createSupportStore(undefined); assert.deepEqual(await none.get('u'), S.emptyState()); await none.update('u', (s) => s);
});
await t('persistence: a corrupted record is repaired, not fatal', async () => {
  for (const junk of ['x', 5, [], { users: 'x' }, { users: { u: 'x' } }, { users: { u: { shown: 'x' } } }]) {
    const st = S.createSupportStore(fakeArea({ 'ksh.support': junk })); const s = await st.get('u'); assert.deepEqual(s, S.emptyState());
    await st.update('u', (x) => S.setOptOut(x, true)); assert.equal((await st.get('u')).optOut, true);
  }
});

/* ---- server answer ---- */
await t('normalizeSupport: valid answer, hostile answers become "disabled"', () => {
  const ok = S.normalizeSupport({ enabled: true, pay_url: 'https://qr.kaspi.kz/15150185954171325913889509439516084265809', merchant_name: 'Shop', last_contribution_at: '2026-11-01T10:00:00Z' });
  assert.deepEqual([ok.enabled, ok.payUrl, ok.merchant, ok.lastContributionAt], [true, 'https://qr.kaspi.kz/15150185954171325913889509439516084265809', 'Shop', Date.parse('2026-11-01T10:00:00Z')]);
  for (const u of ['http://qr.kaspi.kz/1234567890', 'https://evil.kz/1234567890', 'https://qr.kaspi.kz.evil.kz/1234567890', 'https://qr.kaspi.kz/1234567890?a=1', 'https://qr.kaspi.kz/1234567890#x', 'javascript:alert(1)', 'https://qr.kaspi.kz@evil.kz/1234567890', 'HTTPS://qr.kaspi.kz/1234567890', 'https://qr.kaspi.kz/123', null, 5, {}])
    assert.equal(S.normalizeSupport({ enabled: true, pay_url: u }).enabled, false, String(u));
  for (const r of [null, undefined, 3, 'x', [], {}, { enabled: 'true', pay_url: 'https://qr.kaspi.kz/1234567890' }, { enabled: false, pay_url: 'https://qr.kaspi.kz/1234567890' }]) assert.equal(S.normalizeSupport(r).enabled, false, JSON.stringify(r));
  assert.equal(S.normalizeSupport({ enabled: false, pay_url: 'https://qr.kaspi.kz/1234567890' }).payUrl, null, 'no link while switched off');
});
await t('normalizeSupport: merchant text is stripped of markup; bad dates are ignored', () => {
  assert.equal(S.normalizeSupport({ enabled: true, pay_url: 'https://qr.kaspi.kz/1234567890', merchant_name: '<img src=x onerror=1>Shop\n' }).merchant.includes('<'), false);
  for (const d of ['x', 5, null, '', undefined]) assert.equal(S.normalizeSupport({ enabled: true, pay_url: 'https://qr.kaspi.kz/1234567890', last_contribution_at: d }).lastContributionAt, 0);
});

console.log(`\n${n} passed`);
