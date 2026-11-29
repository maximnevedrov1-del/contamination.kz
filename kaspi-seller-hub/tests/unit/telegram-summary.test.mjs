// Telegram summary formatter, per-store toggles, dedupe/rate-limit, privacy allow-list, worker restart.
//   node tests/unit/telegram-summary.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const T = await import(pathToFileURL(path.join(ROOT, 'shared/telegram-summary.js')).href);
const mem = (o) => ({ get: async (k) => { const ks = typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k || {}); return Object.fromEntries(ks.filter((x) => x in o).map((x) => [x, structuredClone(o[x])])); }, set: async (v) => { Object.assign(o, structuredClone(v)); }, remove: async (k) => { delete o[k]; } });
const local = {};
globalThis.chrome = { storage: { local: mem(local), session: mem({}), onChanged: { addListener() {} } }, runtime: { getURL: (p) => p, lastError: null } };
const G = await import(pathToFileURL(path.join(ROOT, 'background/growth.js')).href);
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };

const NOW = Date.UTC(2026, 10, 20, 7, 0);
const settings = { stores: { a: { enabled: true, name: 'A' }, b: { enabled: true, name: 'B' }, c: { enabled: false, name: 'C' } }, deadlines: { acceptHours: 2, warnHours: 2 } };
const o = (i, amount, extra = {}) => ({ id: `o${i}`, status: 'delivered', date: new Date(NOW - 3600000).toISOString(), amount, purchasePrice: 777, cost: 555, profit: 99, buyer: 'Ivan', phone: '+7700', ...extra });
const snaps = { a: { sections: { orders: { items: [o(1, 1000), o(2, 2000)] } } }, b: { sections: { orders: { items: [o(3, 5000)] } } } };
const day = G.dayStats; const today = '2026-11-20';

await t('formatter output uses existing dayStats and only allowed keys', () => {
  const [p] = T.buildDailyPayloads({ snapshots: snaps, settings, prefs: {}, days: [today], dayStats: day, now: NOW });
  assert.deepEqual(Object.keys(p.stats).sort(), [...T.ALLOWED_STATS_KEYS].sort());
  assert.equal(p.stats.orders, 3); assert.equal(p.stats.sum, 8000);
  const s = JSON.stringify(p);
  for (const bad of ['777', '555', 'Ivan', '+7700', 'purchase', 'profit']) assert.equal(s.includes(bad), false, bad);
});
await t('sanitizeStats drops injected sensitive fields and clamps', () => {
  const s = T.sanitizeStats({ orders: 2, sum: 5, purchasePrice: 9, profit: 1, buyer: 'x', at_risk: [{ code: 'A-1<script>', shop: 'S', minutes: 5, phone: '1' }], shops: ['S'], extra: {} });
  assert.deepEqual(Object.keys(s).sort(), [...T.ALLOWED_STATS_KEYS].sort());
  assert.deepEqual(s.at_risk, [{ code: 'A-1script', shop: 'S', minutes: 5 }]);
  assert.equal(T.sanitizeStats({ sum: -5 }).sum, 0);
});
await t('per-store summary toggle excludes the store; all off → nothing; daily off → nothing', () => {
  const prefs = { stores: { b: { summary: false } } };
  const [p] = T.buildDailyPayloads({ snapshots: snaps, settings, prefs, days: [today], dayStats: day, now: NOW });
  assert.equal(p.stats.orders, 2); assert.deepEqual(p.stats.shops, ['A']);
  assert.deepEqual(T.buildDailyPayloads({ snapshots: snaps, settings, prefs: { stores: { a: { summary: false }, b: { summary: false } } }, days: [today], dayStats: day, now: NOW }), []);
  assert.deepEqual(T.buildDailyPayloads({ snapshots: snaps, settings, prefs: { daily: false }, days: [today], dayStats: day, now: NOW }), []);
});
await t('weekly payload: sums 7 days, week-over-week %, opt-in only, not dispatched', () => {
  const days = Array.from({ length: 14 }, (_, i) => new Date(NOW - (13 - i) * 86400000).toISOString().slice(0, 10));
  const stub = (_s, _st, d) => ({ orders: 1, sum: days.indexOf(d) >= 7 ? 200 : 100, shipped: 1, at_risk: [], shops: ['A'] });
  assert.equal(T.buildWeeklyPayload({ snapshots: {}, settings, prefs: {}, days, dayStats: stub }), null);
  const w = T.buildWeeklyPayload({ snapshots: {}, settings, prefs: { weekly: true }, days, dayStats: stub });
  assert.equal(w.sum, 1400); assert.equal(w.vs_prev.sum_pct, 100); assert.equal(w.orders, 7);
  assert.equal(T.WEEKLY_DISPATCH, false);
});
await t('alert plan: deadline toggle per store, dedupe, rate limit, code sanitising', () => {
  const f = (shopId, id) => ({ shopId, store: shopId.toUpperCase(), it: { id, api: { code: id } }, dl: { at: NOW + 30 * 60000 } });
  const fresh = [f('a', '1'), f('b', '2'), f('a', '3<x>')];
  const p1 = T.planTelegramAlerts(fresh, { prefs: { stores: { b: { deadline: false } } }, now: NOW });
  assert.deepEqual(p1.send.map((x) => x.code), ['1', '3x']);
  assert.equal(p1.send[0].minutes, 30);
  const p2 = T.planTelegramAlerts(fresh, { prefs: {}, sent: p1.sent, now: NOW + 60000 });
  assert.deepEqual(p2.send.map((x) => x.code), ['2']);        // 1 and 3x already sent
  const many = Array.from({ length: 40 }, (_, i) => f('a', 'X' + i));
  assert.equal(T.planTelegramAlerts(many, { prefs: {}, now: NOW }).send.length, 10);
  const busy = Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['k' + i, NOW - 1000]));
  assert.equal(T.planTelegramAlerts([f('a', '9')], { prefs: {}, sent: busy, now: NOW }).send.length, 0);
});
await t('digest plan: unchanged numbers and <1h repeats are skipped', () => {
  const e = [{ day: today, stats: { orders: 1 } }];
  const p1 = T.planDigestSend(e, { now: NOW });
  assert.equal(p1.send.length, 1);
  assert.equal(T.planDigestSend(e, { sent: p1.sent, now: NOW + 7200000 }).send.length, 0);
  assert.equal(T.planDigestSend([{ day: today, stats: { orders: 2 } }], { sent: p1.sent, now: NOW + 60000 }).send.length, 0);
  assert.equal(T.planDigestSend([{ day: today, stats: { orders: 2 } }], { sent: p1.sent, now: NOW + 7200000 }).send.length, 1);
});
await t('service-worker restart: dedupe state lives in chrome.storage.local, no duplicate alert', async () => {
  const p1 = T.planTelegramAlerts([{ shopId: 'a', store: 'A', it: { id: '5' }, dl: { at: NOW } }], { prefs: {}, now: NOW });
  await chrome.storage.local.set({ 'ksh.tgSent': { alerts: p1.sent } });              // worker killed here
  const back = (await chrome.storage.local.get('ksh.tgSent'))['ksh.tgSent'];            // new worker instance
  assert.equal(T.planTelegramAlerts([{ shopId: 'a', store: 'A', it: { id: '5' }, dl: { at: NOW } }], { prefs: {}, sent: back.alerts, now: NOW + 1000 }).send.length, 0);
});
console.log(`${n} passed`);
