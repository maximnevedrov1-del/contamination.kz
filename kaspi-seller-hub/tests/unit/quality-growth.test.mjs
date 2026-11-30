// Worker-side wiring of the Quality Index Monitor / Chat Response Guard (background/growth.js checkQuality) on a fake chrome.storage:
// 8 stores, a store crossing 1.6 % returns, an unanswered chat past 2 business hours, de-duplication, no chat text in alerts.
//   node tests/unit/quality-growth.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const mem = (o = {}) => ({ get: async (k) => { const ks = typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k || {}); return Object.fromEntries(ks.filter((x) => x in o).map((x) => [x, structuredClone(o[x])])); }, set: async (v) => { Object.assign(o, structuredClone(v)); }, remove: async (k) => { delete o[k]; }, _: o });
const local = mem(), session = mem();
globalThis.chrome = { storage: { local, session, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p, lastError: null } };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const G = await import(pathToFileURL(path.join(ROOT, 'background/growth.js')).href);
const NOW = Date.UTC(2026, 10, 20, 7, 0); // 12:00 KZ, Friday
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };

const order = (i, extra = {}) => ({ id: `o${i}`, kind: 'order', status: 'delivered', date: new Date(NOW - (i % 20) * 86400000 - 3600000).toISOString(), ...extra });
const stores = {}, snaps = {};
for (let s = 0; s < 8; s++) {
  stores['s' + s] = { enabled: true, name: 'Shop ' + s, alias: s === 3 ? 'Main' : undefined };
  const items = Array.from({ length: 100 }, (_, i) => order(i));
  if (s === 4) for (let i = 0; i < 2; i++) Object.assign(items[i], { kind: 'return', status: 'returned' }); // 2/100 returns → breach
  if (s === 6) for (let i = 0; i < 9; i++) Object.assign(items[i], { status: 'packed', api: { isKaspiDelivery: true, courierPlanDate: NOW - 3600000 } }); // 9 handovers overdue → 9 % delay → warn
  snaps['s' + s] = { sections: { orders: { items } } };
}
const mins = (m) => new Date(NOW - m * 60000).toISOString();
local._['ksh.settings'] = { stores, notifications: {}, deadlines: { acceptHours: 2, warnHours: 2 } };
local._['ksh.snapshots'] = snaps;
local._['ksh.chat'] = { s1: { conversations: [{ id: 'c1', time: mins(130), unread: 2, preview: 'SECRET', customer: 'SECRET' }, { id: 'c2', time: mins(10), unread: 1, preview: 'SECRET' }, { id: 'c3', time: mins(500), unread: 0 }] }, s2: { conversations: [{ id: 'c9', time: mins(95), unread: 1 }] } };

await t('8 stores: breach (returns 2 %), early warning (delays 9 %), chat past 2 h, chat at 95 min', async () => {
  const r = await G.checkQuality(NOW);
  const q = r.alerts.filter((a) => a.type === 'quality').map((a) => `${a.shopId}:${a.metric}:${a.level}`).sort();
  assert.deepEqual(q, ['s4:returns:breach', 's6:delay:warn']);
  const c = r.alerts.filter((a) => a.type === 'chat').map((a) => `${a.shopId}:${a.level}:${a.count}`).sort();
  assert.deepEqual(c, ['s1:overdue:1', 's2:warn:1']);
  assert.equal(r.snapshot.quality.stores.length, 8);
  assert.equal(r.snapshot.quality.total.counts.orders, 800);
  assert.equal(JSON.stringify(r).includes('SECRET'), false);
  assert.equal(r.alerts.find((a) => a.shopId === 's4').store, 'Shop 4');
});
await t('second check in the same day: nothing repeats; widget snapshot still complete', async () => {
  const r = await G.checkQuality(NOW + 600000);
  assert.equal(r.alerts.length, 0);
  assert.equal(r.snapshot.quality.stores.length, 8);
});
await t('late-order memory persists: an order shipped after its deadline still counts as a delay', async () => {
  const s6 = local._['ksh.snapshots'].s6.sections.orders.items;
  for (const it of s6.slice(0, 9)) { it.status = 'delivered'; it.api = { isKaspiDelivery: true, courierPlanDate: NOW - 3600000 }; }
  const r = await G.checkQuality(NOW + 3600000);
  assert.equal(r.snapshot.quality.stores.find((s) => s.shopId === 's6').delay.bad, 9);
});
await t('disabled store is ignored', async () => {
  local._['ksh.settings'].stores.s4.enabled = false;
  const r = await G.qualitySnapshot(NOW + 7200000);
  assert.equal(r.quality.stores.length, 7);
});
console.log(`\n${n} tests passed`);
