// Fulfilment: claim lock, unprinted filter, batch plan, roles, photo store, and the worker
// handlers + staffGate against an in-memory chrome.storage.   node tests/unit/packing.test.mjs
import assert from 'node:assert/strict';
import { tryClaim, releaseClaim, claimAllows, pruneClaims, unprinted, planBatch, permissionsOf, orderKey, actorOf, CLAIM_TTL_MS } from '../../shared/packing-core.js';
import { createPhotoStore, createMemoryPhotoBackend, MAX_PHOTO_BYTES, MAX_PHOTOS, MAX_AGE_MS } from '../../shared/packing-photos.js';

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };
const A = { id: 'a@x.kz', name: 'Аян' }, B = { id: 'b@x.kz', name: 'Бек' };
const T0 = 1_000_000, K = orderKey('S1', '100');

/* ---- core: claim lock ---- */
await t('second packer cannot claim a live claim; holder can renew', () => {
  const r1 = tryClaim({}, K, A, T0);
  assert.ok(r1.ok);
  const r2 = tryClaim(r1.claims, K, B, T0 + 1000);
  assert.deepEqual([r2.ok, r2.error, r2.by], [false, 'packLocked', 'Аян']);
  assert.ok(tryClaim(r1.claims, K, A, T0 + 2000).ok);
});
await t('claim expires after TTL; then the other packer takes it', () => {
  const r1 = tryClaim({}, K, A, T0);
  assert.ok(tryClaim(r1.claims, K, B, T0 + CLAIM_TTL_MS + 1).ok);
  assert.deepEqual(pruneClaims(r1.claims, T0 + CLAIM_TTL_MS + 1), {});
});
await t('already packed order: refused for a packer, forced by the owner', () => {
  const packed = new Set([K]);
  assert.equal(tryClaim({}, K, A, T0, { packedKeys: packed }).error, 'packAlready');
  assert.ok(tryClaim({}, K, { id: 'owner', name: '' }, T0, { packedKeys: packed, force: true }).ok);
});
await t('release: holder and owner may, another packer may not', () => {
  const c = tryClaim({}, K, A, T0).claims;
  assert.equal(releaseClaim(c, K, B, T0).ok, false);
  assert.ok(releaseClaim(c, K, A, T0).ok);
  assert.deepEqual(releaseClaim(c, K, { id: 'owner' }, T0).claims, {});
});
await t('claimAllows: pack needs own claim; print only needs «not held by someone else»', () => {
  const c = tryClaim({}, K, A, T0).claims;
  assert.equal(claimAllows(c, K, B, T0, { requireOwn: true }), false);
  assert.equal(claimAllows(c, K, A, T0, { requireOwn: true }), true);
  assert.equal(claimAllows({}, K, A, T0, { requireOwn: true }), false);
  assert.equal(claimAllows({}, K, A, T0, { requireOwn: false }), true);
  assert.equal(claimAllows(c, K, B, T0, { requireOwn: false }), false);
});

/* ---- core: unprinted filter ---- */
await t('unprinted: printed orders drop out; withWaybillOnly keeps only stored waybills', () => {
  const orders = [{ shopId: 'S1', id: '1' }, { shopId: 'S1', id: '2' }, { shopId: 'S2', id: '1' }];
  const printed = { [orderKey('S1', '1')]: 5 };
  assert.deepEqual(unprinted(orders, printed).map((o) => o.shopId + o.id), ['S12', 'S21']);
  assert.deepEqual(unprinted(orders, printed, { invoiceKeys: new Set([orderKey('S2', '1')]), withWaybillOnly: true }).map((o) => o.shopId + o.id), ['S21']);
  assert.equal(unprinted(orders, {}).length, 3);
});

/* ---- core: batch plan ---- */
await t('planBatch: keeps order, dedupes, reports missing waybills, counts A4 vs thermal, caps', () => {
  const inv = [{ shopId: 'S1', orderId: '1', kind: 'pdf', label: 0 }, { shopId: 'S1', orderId: '2', label: 1 }, { shopId: 'S2', orderId: '9', label: 0 }];
  const paperOf = (i) => (i.label ? 'label' : 'a4');
  const sel = [{ shopId: 'S2', id: '9' }, { shopId: 'S1', id: '2' }, { shopId: 'S1', id: '2' }, { shopId: 'S1', id: '404' }, { shopId: 'S1', orderId: '1' }];
  const p = planBatch(sel, inv, { paperOf });
  assert.deepEqual(p.items.map((i) => i.shopId + i.orderId), ['S29', 'S12', 'S11']);
  assert.deepEqual(p.missing, [{ shopId: 'S1', orderId: '404' }]);
  assert.deepEqual(p.paper, { a4: 2, label: 1 });
  const capped = planBatch(sel, inv, { paperOf, max: 2 });
  assert.equal(capped.items.length, 2);
  assert.equal(capped.skipped, 2); // the 404 row and S1::1 are over the cap
});

/* ---- core: roles ---- */
await t('permissions: packer vs senior; staff never get owner rights', () => {
  const p = permissionsOf({ canAccept: false }), s = permissionsOf({ canAccept: true });
  assert.deepEqual([p.pack, p.accept, p.batchPrint, p.photo], [true, false, false, true]);
  assert.deepEqual([s.accept, s.batchPrint], [true, true]);
  for (const x of [p, s]) assert.deepEqual([x.releaseOthers, x.viewJournal, x.manageTeam], [false, false, false]);
  assert.equal(permissionsOf(null).pack, false);
  assert.deepEqual(actorOf(null), { id: 'owner', name: '' });
});

/* ---- photo store ---- */
const blob = (size, type = 'image/jpeg') => ({ size, type });
await t('photo store: saves, replaces, validates type/size/order, deletes', async () => {
  let now = T0;
  const st = createPhotoStore(createMemoryPhotoBackend(), { now: () => now });
  assert.equal((await st.put({ shopId: 'S1', orderId: '1', blob: blob(1000), by: 'Аян' })).ok, true);
  assert.equal(await st.has('S1', '1'), true);
  assert.equal((await st.put({ shopId: 'S1', orderId: '1', blob: blob(2000) })).bytes, 2000); // replaced
  assert.equal((await st.get('S1', '1')).bytes, 2000);
  assert.equal((await st.put({ shopId: 'S1', orderId: '2', blob: blob(MAX_PHOTO_BYTES + 1) })).error, 'photoTooBig');
  assert.equal((await st.put({ shopId: 'S1', orderId: '2', blob: blob(10, 'image/gif') })).error, 'photoBadType');
  assert.equal((await st.put({ shopId: '', orderId: '2', blob: blob(10) })).error, 'photoBadOrder');
  await st.delete('S1', '1');
  assert.equal(await st.has('S1', '1'), false);
});
await t('photo store: prunes by age (90 d) and keeps the newest MAX_PHOTOS', async () => {
  let now = T0;
  const st = createPhotoStore(createMemoryPhotoBackend(), { now: () => now });
  await st.put({ shopId: 'S1', orderId: 'old', blob: blob(10) });
  now += MAX_AGE_MS + 1;
  await st.put({ shopId: 'S1', orderId: 'new', blob: blob(10) });
  assert.deepEqual([...(await st.keys())], [orderKey('S1', 'new')]);
  for (let i = 0; i < MAX_PHOTOS + 5; i++) { now += 1; await st.put({ shopId: 'S1', orderId: `o${i}`, blob: blob(10) }); }
  assert.equal((await st.keys()).size, MAX_PHOTOS);
  assert.equal(await st.has('S1', `o${MAX_PHOTOS + 4}`), true);
});

/* ---- worker: handlers + staffGate over an in-memory chrome.storage ---- */
const mem = () => { const d = {}; return { async get(k) { if (typeof k === 'string') return k in d ? { [k]: structuredClone(d[k]) } : {}; return Object.fromEntries(Object.keys(k).map((x) => [x, structuredClone(d[x] ?? k[x])])); }, async set(o) { Object.assign(d, structuredClone(o)); }, async remove(k) { [].concat(k).forEach((x) => delete d[x]); }, _d: d }; };
const local = mem(), session = mem();
globalThis.chrome = { storage: { local, session }, runtime: { sendMessage: async () => {} }, alarms: {} };
local._d['ksh.settings'] = { warehouse: { enabled: true } };
// staff.js imports billing.js / storage.js, which need a fuller chrome; load defensively
let packing, staff;
try {
  staff = await import('../../background/staff.js');
  packing = await import('../../background/packing.js');
} catch (e) { console.log('SKIP worker-level tests: cannot load background modules in node:', e.message.split('\n')[0]); }
if (packing) {
  const H = packing.packingHandlers();
  const as = (email, name, canAccept = false, shopIds = []) => session.set({ 'ksh.staffActive': { email, member: { name, email, canAccept, shopIds }, lastOkAt: Date.now() } });
  await t('worker: two packers claim the same order at once → exactly one wins', async () => {
    await as('a@x.kz', 'Аян');
    // concurrent calls share one session value, so interleave by switching identity between awaits
    const r = [];
    r.push(await H['ui:packClaim']({ shopId: 'S1', orderId: '100' }));
    await as('b@x.kz', 'Бек');
    r.push(await H['ui:packClaim']({ shopId: 'S1', orderId: '100' }));
    assert.deepEqual(r.map((x) => x.ok), [true, false]);
    assert.equal(r[1].error, 'packLocked');
    assert.equal(r[1].by, 'Аян');
  });
  await t('worker: staffGate blocks pack/accept/print on a held order; allows the holder', async () => {
    await as('b@x.kz', 'Бек');
    const it = [{ shopId: 'S1', orderId: '100' }];
    assert.equal((await staff.staffGate('ui:pack', { items: it })).error, 'packLocked');
    assert.equal((await staff.staffGate('ui:print', { items: it })).error, 'packLocked');
    await as('a@x.kz', 'Аян');
    assert.equal(await staff.staffGate('ui:pack', { items: it }), null);
  });
  await t('worker: unclaimed order cannot be packed by a packer (must claim first), but can be printed', async () => {
    await as('a@x.kz', 'Аян');
    const it = [{ shopId: 'S1', orderId: '777' }];
    assert.equal((await staff.staffGate('ui:pack', { items: it })).error, 'packLocked');
    assert.equal(await staff.staffGate('ui:print', { items: it }), null);
  });
  await t('worker: release by a non-holder is refused; holder releases; then the other can claim', async () => {
    await as('b@x.kz', 'Бек');
    assert.equal((await H['ui:packRelease']({ shopId: 'S1', orderId: '100' })).ok, false);
    await as('a@x.kz', 'Аян');
    assert.equal((await H['ui:packRelease']({ shopId: 'S1', orderId: '100' })).ok, true);
    await as('b@x.kz', 'Бек');
    assert.equal((await H['ui:packClaim']({ shopId: 'S1', orderId: '100' })).ok, true);
  });
  await t('worker: roles — plain packer cannot accept or batch-print; senior can; shop scope enforced; owner-only calls blocked', async () => {
    await as('p@x.kz', 'Пак', false, ['S1']);
    assert.equal((await staff.staffGate('ui:accept', { items: [{ shopId: 'S1', orderId: '1' }] })).error, 'staffNotAllowed');
    assert.equal((await staff.staffGate('ui:print', { items: [{ shopId: 'S1', orderId: '1' }, { shopId: 'S1', orderId: '2' }] })).error, 'staffNotAllowed');
    assert.equal((await staff.staffGate('ui:print', { items: [{ shopId: 'S2', orderId: '1' }] })).error, 'staffNotAllowed'); // other shop
    for (const type of ['ui:packLogGet', 'ui:teamInvite', 'ui:warehouseSet', 'ui:ownerLock', 'ui:catalogPublish']) assert.equal((await staff.staffGate(type, {})).error, 'staffNotAllowed', type);
    await as('s@x.kz', 'Старший', true, ['S1']);
    assert.equal(await staff.staffGate('ui:print', { items: [{ shopId: 'S1', orderId: '1' }, { shopId: 'S1', orderId: '2' }] }), null);
    assert.equal((await H['ui:packClaim']({ shopId: 'S1', orderId: '5' })).ok, true);
    assert.equal(await staff.staffGate('ui:accept', { items: [{ shopId: 'S1', orderId: '5' }] }), null);
  });
  await t('worker: markPrinted/packMeta; packed order → packAlready for packers', async () => {
    await H['ui:markPrinted']({ items: [{ shopId: 'S1', orderId: '5' }, { shopId: '', orderId: 'x' }] });
    const m = await H['ui:packMeta']();
    assert.deepEqual(Object.keys(m.printed), [orderKey('S1', '5')]);
    await as('a@x.kz', 'Аян');
    await H['ui:packLogAdd']({ entry: { action: 'packed', shopId: 'S1', orderId: '900' } });
    assert.equal((await H['ui:packClaim']({ shopId: 'S1', orderId: '900' })).error, 'packAlready');
  });
  // FND-045: journal rows, barcode memory, commission lookup
  await t('worker: journal row is sanitised (lengths, enums, numbers), owner rows carry no staff, log is capped', async () => {
    await session.remove('ksh.staffActive');
    const r = await H['ui:packLogAdd']({ entry: { action: 'x'.repeat(50), shopId: 'S'.repeat(99), orderId: 'o1', checked: 'weird', wrongScans: 5000, seconds: 1e9, note: 'n'.repeat(500) } });
    const row = r.row || (await H['ui:packLogGet']?.({}))?.log?.at?.(-1) || (local._d['ksh.packLog'] || []).at(-1);
    assert.equal(row.action.length, 20); assert.equal(row.shopId.length, 64); assert.equal(row.checked, undefined);
    assert.equal(row.wrongScans, 999); assert.equal(row.seconds, 86400); assert.equal(row.note.length, 200); assert.equal(row.staff, null);
    const key = Object.keys(local._d).find((k) => /packLog/i.test(k));
    local._d[key] = Array.from({ length: 3000 }, (_, i) => ({ action: 'packed', shopId: 'S', orderId: String(i), at: i }));
    await H['ui:packLogAdd']({ entry: { action: 'packed', shopId: 'S', orderId: 'new' } });
    assert.equal(local._d[key].length, 3000); assert.equal(local._d[key].at(-1).orderId, 'new'); assert.equal(local._d[key][0].orderId, '1');
  });
  await t('worker: barcode scanned once is remembered per SKU (validated, deduplicated, last 10 kept)', async () => {
    assert.equal((await H['ui:setBarcode']({ sku: 'A1', code: 'bad code!' })).error, 'badBarcode');
    assert.equal((await H['ui:setBarcode']({ sku: '', code: '4006381333931' })).error, 'badBarcode');
    assert.equal((await H['ui:setBarcode']({ sku: 'A1', code: '4006381333931' })).ok, true);
    assert.deepEqual((await H['ui:setBarcode']({ sku: 'A1', code: '4006381333931' })).barcodes, ['4006381333931']);
    for (let i = 0; i < 12; i++) await H['ui:setBarcode']({ sku: 'A1', code: `CODE-${i}0` });
    const b = (await packing.getBarcodes()).A1;
    assert.equal(b.length, 10); assert.equal(b.at(-1), 'CODE-110');
  });
}
console.log(`\n${n} passed`);
