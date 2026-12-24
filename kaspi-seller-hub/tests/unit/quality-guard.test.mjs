// Quality Index Monitor + Chat Response Guard: thresholds (delay <10 %, returns <2 %), warning before breach,
// 2-hour business-time chat rule, multi-store aggregation (8 stores), alert de-duplication, no chat text in alerts.
//   node tests/unit/quality-guard.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const Q = await import(pathToFileURL(path.join(ROOT, 'shared/quality-guard.js')).href);
const { LIMITS } = Q;
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

const NOW = Date.UTC(2026, 10, 20, 7, 0); // 12:00 KZ
const day = (i) => new Date(NOW - (i % 25) * 86400000 - 3600000).toISOString();
/** items: `total` orders in the window; first `ret` returns, `can` cancelled, `late` delivered-late */
const mk = (total, { ret = 0, can = 0, late = 0 } = {}) => {
  const items = [], lateIds = [];
  for (let i = 0; i < total; i++) {
    const id = 'o' + i;
    const it = { id, kind: 'order', status: 'delivered', date: day(i) };
    if (i < ret) { it.kind = 'return'; it.status = 'returned'; }
    else if (i < ret + can) { it.kind = 'refusal'; it.status = 'cancelled'; }
    else if (i < ret + can + late) lateIds.push(id);
    items.push(it);
  }
  return { items, lateIds };
};
const qual = (total, o) => { const { items, lateIds } = mk(total, o); return Q.qualityOf(Q.storeCounts(items, { now: NOW, lateIds })); };

t('constants are the published limits', () => assert.deepEqual([LIMITS.delay, LIMITS.returns, LIMITS.chatMaxMin], [0.1, 0.02, 120]));

t('returns: 1.6 % warns, 1.99 % warns, exactly 2 % breaches, 1.5 % ok (denominator = delivered + returned)', () => {
  assert.equal(qual(200, { ret: 3 }).returns.level, 'ok');          // 3/200 = 1.5 %
  assert.equal(qual(125, { ret: 2 }).returns.level, 'warn');        // 1.6 % (>= 80 % of limit)
  assert.equal(qual(101, { ret: 2 }).returns.level, 'warn');        // 1.98 %
  assert.equal(qual(100, { ret: 2 }).returns.level, 'breach');      // 2.0 %
});
t('delays: 7.9 % ok, 8 % warns, 9.9 % warns, 10 % breaches', () => {
  assert.equal(qual(1000, { late: 79 }).delay.level, 'ok');
  assert.equal(qual(100, { late: 8 }).delay.level, 'warn');
  assert.equal(qual(1000, { late: 99 }).delay.level, 'warn');
  assert.equal(qual(100, { late: 10 }).delay.level, 'breach');
});
t('headroom = further bad events until the limit (1 return of 100 → 2 more)', () => {
  assert.equal(Q.headroom(1, 100, 0.02), 2);
  assert.equal((1 + 2) / (100 + 2) >= 0.02 && (1 + 1) / (100 + 1) < 0.02, true);
  assert.equal(Q.headroom(2, 100, 0.02), 0);
  assert.equal(Q.headroom(9, 100, 0.1), 2); // 10/101 = 9.9 %, 11/102 = 10.8 %  → 2
});
t('fewer than 20 orders → nodata, never alerts', () => {
  const q = qual(19, { ret: 5, late: 10 });
  assert.equal(q.returns.level, 'nodata'); assert.equal(q.delay.level, 'nodata');
  assert.equal(Q.planAlerts({ quality: { stores: [{ shopId: 'a', name: 'A', ...q }] }, now: NOW }).alerts.length, 0);
});
t('cancellation is informational (no limit, never alerts)', () => {
  const q = qual(100, { can: 40 });
  assert.equal(q.cancel.level, 'info'); assert.equal(q.cancel.rate, 0.4);
  assert.equal(q.delay.den, 60); // cancelled orders are not delivery attempts
  assert.equal(Q.planAlerts({ quality: { stores: [{ shopId: 'a', name: 'A', ...q }] }, now: NOW }).alerts.length, 0);
});
t('window: orders older than 30 days and future dates are ignored', () => {
  const items = [{ id: 'old', kind: 'return', status: 'returned', date: new Date(NOW - 31 * 86400000).toISOString() }, { id: 'fut', kind: 'return', status: 'returned', date: new Date(NOW + 86400000).toISOString() }, ...mk(30).items];
  const c = Q.storeCounts(items, { now: NOW });
  assert.equal(c.returned, 0); assert.equal(c.orders, 30);
});
t('markLate keeps overdue orders seen at sync and prunes after the window', () => {
  const items = [{ id: 'a' }, { id: 'b' }];
  let m = Q.markLate({}, items, { now: NOW, isOverdue: (i) => i.id === 'a' });
  assert.deepEqual(Object.keys(m), ['a']);
  m = Q.markLate(m, [{ id: 'b' }], { now: NOW + 3600000, isOverdue: () => true });
  assert.deepEqual(Object.keys(m).sort(), ['a', 'b']);
  m = Q.markLate(m, [], { now: NOW + 31 * 86400000, isOverdue: () => true });
  assert.deepEqual(m, {});
});

/* ---------------- multi-store ---------------- */
t('8 stores: pooled counts are summed (not averaged); one breaching store is still flagged', () => {
  const snaps = {}, stores = {}, lateByShop = {};
  for (let s = 0; s < 8; s++) {
    const bad = s === 5 ? { ret: 4 } : { ret: 0 };              // store 5: 4/100 = 4 % returns
    const { items, lateIds } = mk(100, { ...bad, late: s === 2 ? 8 : 0 }); // store 2: 8 % delay → warn
    snaps['s' + s] = { sections: { orders: { items } } };
    stores['s' + s] = { enabled: s !== 7, name: 'Shop ' + s };      // store 7 disabled → excluded
    lateByShop['s' + s] = lateIds;
  }
  const a = Q.aggregateQuality(snaps, stores, { now: NOW, lateByShop });
  assert.equal(a.stores.length, 7);
  assert.equal(a.total.counts.orders, 700);
  assert.equal(a.total.counts.returned, 4);
  assert.equal(a.total.counts.late, 8);
  assert.equal(a.total.returns.level, 'ok');                      // pooled 4/700 = 0.57 % hides store 5 …
  const byId = Object.fromEntries(a.stores.map((s) => [s.shopId, s]));
  assert.equal(byId.s5.returns.level, 'breach');                  // … so each store is judged on its own
  assert.equal(byId.s2.delay.level, 'warn');
  assert.deepEqual(a.stores.slice(0, 2).map((s) => s.shopId), ['s5', 's2']); // worst first
  const p = Q.planAlerts({ quality: a, now: NOW });
  assert.deepEqual(p.alerts.map((x) => [x.shopId, x.metric, x.level]).sort(), [['s2', 'delay', 'warn'], ['s5', 'returns', 'breach']]);
});
t('alerts de-duplicate within a day and repeat the next day', () => {
  const { items } = mk(100, { ret: 2 });
  const a = Q.aggregateQuality({ x: { sections: { orders: { items } } } }, { x: { enabled: true, name: 'X' } }, { now: NOW });
  const p1 = Q.planAlerts({ quality: a, now: NOW });
  assert.equal(p1.alerts.length, 1);
  assert.equal(Q.planAlerts({ quality: a, now: NOW + 3600000, sent: p1.sent }).alerts.length, 0);
  assert.equal(Q.planAlerts({ quality: a, now: NOW + 86400000, sent: p1.sent, dayKey: (v) => String(Math.floor(v / 86400000)) }).alerts.length, 1);
});

/* ---------------- chat guard ---------------- */
const kz = (d, h, m = 0) => Date.UTC(2026, 10, d, h - 5, m); // KZ wall-clock → UTC ms
t('business minutes: inside a day, across the night, across a weekend-length gap', () => {
  assert.equal(Q.businessMinutes(kz(10, 10), kz(10, 12)), 120);
  assert.equal(Q.businessMinutes(kz(10, 19), kz(11, 10)), 180);   // 19–21 + 9–10
  assert.equal(Q.businessMinutes(kz(10, 22), kz(11, 8)), 0);      // all outside hours
  assert.equal(Q.businessMinutes(kz(10, 21), kz(13, 9)), 1440);  // two full 12-hour business days (11th, 12th)
  assert.equal(Q.businessMinutes(kz(10, 12), kz(10, 11)), 0);
});
const conv = (time, unread = 1, id = 'c1') => ({ id, time: new Date(time).toISOString(), unread, preview: 'SECRET TEXT', customer: 'SECRET NAME' });
t('chat: 89 min ok, 90 warn, 119 warn, 120 overdue (business time)', () => {
  const g = (m) => Q.chatGuard({ a: [conv(kz(10, 10))] }, { now: kz(10, 10) + m * 60000 });
  assert.equal(g(89).length, 0);
  assert.equal(g(90)[0].level, 'warn');
  assert.equal(g(119)[0].level, 'warn');
  assert.deepEqual([g(120)[0].level, g(120)[0].minutes], ['overdue', 120]);
});
t('chat: night does not count; answered (unread 0) chats are ignored; evening message overdue next morning', () => {
  assert.equal(Q.chatGuard({ a: [conv(kz(10, 22))] }, { now: kz(11, 9, 30) }).length, 0);          // 30 business min
  assert.equal(Q.chatGuard({ a: [conv(kz(10, 10), 0)] }, { now: kz(10, 20) }).length, 0);
  assert.equal(Q.chatGuard({ a: [conv(kz(10, 19))] }, { now: kz(11, 10) })[0].level, 'overdue');   // 180 min
  assert.equal(Q.chatGuard({ a: [conv(kz(10, 20, 30))] }, { now: kz(11, 9, 30) }).length, 0);        // 30 + 30 = 60 min → still fine
  assert.equal(Q.chatGuard({ a: [conv(kz(10, 20, 30))] }, { now: kz(11, 10, 30) })[0].level, 'overdue'); // 30 + 90 = 120 → overdue
  assert.equal(Q.chatGuard({ a: [conv(kz(10, 20, 30))] }, { now: kz(11, 10, 0) })[0].level, 'warn');  // 30 + 60 = 90 → warn
});
t('chat: multi-store, worst first, alert never contains chat text', () => {
  const convs = {};
  for (let s = 0; s < 7; s++) convs['s' + s] = [conv(kz(10, 9), 1, 'x' + s)];
  const g = Q.chatGuard(convs, { now: kz(10, 9) + (100 + 0) * 60000 });
  assert.equal(g.length, 7);
  const p = Q.planAlerts({ quality: { stores: [] }, chat: g, now: NOW });
  assert.equal(p.alerts.length, 7);
  assert.equal(JSON.stringify(p).includes('SECRET'), false);
  assert.equal(Q.planAlerts({ quality: { stores: [] }, chat: g, now: NOW + 1, sent: p.sent }).alerts.length, 0); // once per chat/level
  const later = Q.chatGuard(convs, { now: kz(10, 9) + 125 * 60000 });
  assert.equal(Q.planAlerts({ quality: { stores: [] }, chat: later, now: NOW + 2, sent: p.sent }).alerts.length, 7); // escalates warn → overdue
});

console.log(`\n${n} tests passed`);
