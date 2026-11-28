// Advertising measurement in the browser (Stage 07): impression / viewable (≥ 50 % for 1 CONTINUOUS second, tab visible) / click,
// hidden-tab exclusion, once-per-page-view rules, what leaves the page, failure isolation.
//   node tests/unit/ad-tracker.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const T = await import(pathToFileURL(path.join(ROOT, 'shared/ad-tracker.js')).href);
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };

/** a manual clock: setTimeout/clearTimeout driven by advance(ms) */
function clock() {
  let now = 0, id = 0; const q = new Map();
  return {
    setTimeout: (f, ms) => { q.set(++id, { f, at: now + ms }); return id; },
    clearTimeout: (i) => { q.delete(i); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...q.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        now = next[1].at; q.delete(next[0]); next[1].f();
      }
      now = end;
    },
    get pending() { return q.size; },
  };
}
/** a harness: tracker + manual clock + controllable tab + a fake observer whose ratio the test drives */
function rig({ hidden = false, makeId, observe } = {}) {
  const c = clock(); const events = []; let tabHidden = hidden; let push = null; let disconnected = 0;
  let k = 0;
  const tr = T.createAdTracker({
    emit: (event, ad, view) => events.push({ event, id: ad.id, view }),
    tabVisible: () => !tabHidden,
    observe: observe ?? ((el, cb) => { push = cb; return () => { disconnected++; push = null; }; }),
    makeId: makeId ?? (() => (++k).toString(16).padStart(32, '0')),
    timers: c,
  });
  return { tr, c, events, ratio: (r) => push?.(r), setVisible(v) { tabHidden = !v; tr.tab(); }, get disconnected() { return disconnected; } };
}
const AD = (id) => ({ id });
const kinds = (r, e) => r.events.filter((x) => x.event === e).length;

await t('viewable: 50 % for exactly 1 s fires; 49.9 % never does', () => {
  let r = rig(); r.tr.show(AD(1), {}); r.ratio(0.499); r.c.advance(60000); assert.equal(kinds(r, 'viewable'), 0);
  r = rig(); r.tr.show(AD(1), {}); r.ratio(0.5); r.c.advance(999); assert.equal(kinds(r, 'viewable'), 0); r.c.advance(1); assert.equal(kinds(r, 'viewable'), 1);
});
await t('viewable must be CONTINUOUS: a dip below 50 % restarts the second', () => {
  const r = rig(); r.tr.show(AD(1), {});
  r.ratio(0.9); r.c.advance(700); r.ratio(0.2); r.c.advance(5000); assert.equal(kinds(r, 'viewable'), 0);
  r.ratio(0.9); r.c.advance(700); r.ratio(0.49); r.c.advance(700); r.ratio(0.9); r.c.advance(999); assert.equal(kinds(r, 'viewable'), 0);
  r.c.advance(1); assert.equal(kinds(r, 'viewable'), 1);
});
await t('viewable: ratio 0 / scrolled away / non-finite never counts', () => {
  const r = rig(); r.tr.show(AD(1), {});
  for (const v of [0, NaN, undefined, -1, null]) { r.ratio(v); r.c.advance(5000); }
  assert.equal(kinds(r, 'viewable'), 0);
  r.ratio(7); r.c.advance(1000); assert.equal(kinds(r, 'viewable'), 1);   // >1 is clamped to 1, still visible
});
await t('hidden tab: no impression, no viewable, however long and however visible the element is', () => {
  const r = rig({ hidden: true }); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(60000);
  assert.deepEqual(r.events, []);
  r.setVisible(false); r.c.advance(60000); assert.deepEqual(r.events, []);
});
await t('hidden tab → visible: the impression follows, and the viewable second starts only then', () => {
  const r = rig({ hidden: true }); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(30000);
  r.setVisible(true); assert.equal(kinds(r, 'impression'), 1); assert.equal(kinds(r, 'viewable'), 0);
  r.c.advance(999); assert.equal(kinds(r, 'viewable'), 0); r.c.advance(1); assert.equal(kinds(r, 'viewable'), 1);
});
await t('the tab hiding mid-second cancels it; showing again needs a full new second', () => {
  const r = rig(); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(800);
  r.setVisible(false); r.c.advance(10000); assert.equal(kinds(r, 'viewable'), 0);
  r.setVisible(true); r.c.advance(999); assert.equal(kinds(r, 'viewable'), 0); r.c.advance(1); assert.equal(kinds(r, 'viewable'), 1);
});
await t('order: impression is always sent first; viewable and click never come before it', () => {
  const r = rig(); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(1000); r.tr.click(AD(1));
  assert.deepEqual(r.events.map((e) => e.event), ['impression', 'viewable', 'click']);
  const h = rig({ hidden: true }); h.tr.show(AD(2), {}); h.tr.click(AD(2)); assert.deepEqual(h.events, [], 'click before any impression is dropped');
});
await t('once per campaign per page load: re-showing, rotating back and repeated clicks add nothing', () => {
  const r = rig(); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(1000);
  r.tr.show(AD(2), {}); r.ratio(1); r.c.advance(1000);
  r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(5000);   // rotated back; element rebuilt
  r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(5000);
  r.tr.click(AD(1)); r.tr.click(AD(1)); r.tr.click(AD(1));
  assert.equal(kinds(r, 'impression'), 2); assert.equal(kinds(r, 'viewable'), 2); assert.equal(kinds(r, 'click'), 1);
});
await t('rotating away before a second has passed: that ad is not viewable, the next one starts its own second', () => {
  const r = rig(); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(600);
  r.tr.show(AD(2), {}); r.ratio(1); r.c.advance(600);
  assert.equal(kinds(r, 'viewable'), 0);
  r.c.advance(400); assert.deepEqual(r.events.filter((e) => e.event === 'viewable').map((e) => e.id), [2]);
});
await t('hide() (slot hidden / supporter / packer mode): the second stops and the element is released', () => {
  const r = rig(); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(900); r.tr.hide(); r.c.advance(5000);
  assert.equal(kinds(r, 'viewable'), 0); assert.equal(r.disconnected, 1); assert.equal(r.c.pending, 0);
});
await t('what leaves the page: id + kind + one 32-hex token per campaign, same token for all of a campaign\'s events, different per campaign', () => {
  const r = rig(); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(1000); r.tr.click(AD(1)); r.tr.show(AD(2), {});
  for (const e of r.events) { assert.deepEqual(Object.keys(e).sort(), ['event', 'id', 'view']); assert.ok(T.isViewId(e.view)); }
  const a = r.events.filter((e) => e.id === 1); assert.equal(new Set(a.map((e) => e.view)).size, 1);
  assert.notEqual(a[0].view, r.events.find((e) => e.id === 2).view);
});
await t('a new page load (new tracker) makes new tokens: nothing links page loads together', () => {
  const real = (c) => rig({ makeId: () => T.newViewId(c) });
  const crypto = globalThis.crypto;
  const a = real(crypto), b = real(crypto); a.tr.show(AD(1), {}); b.tr.show(AD(1), {});
  assert.ok(T.isViewId(a.events[0].view) && T.isViewId(b.events[0].view)); assert.notEqual(a.events[0].view, b.events[0].view);
});
await t('newViewId: 32 hex chars from the CSPRNG; no CSPRNG → null', () => {
  assert.match(T.newViewId(globalThis.crypto), /^[0-9a-f]{32}$/); assert.equal(T.newViewId(null), null); assert.equal(T.newViewId({}), null);
  assert.equal(T.newViewId({ getRandomValues: () => { throw new Error('x'); } }), null);
});
await t('no CSPRNG: nothing is measured, nothing throws', () => {
  const r = rig({ makeId: () => null }); r.tr.show(AD(1), {}); r.ratio(1); r.c.advance(5000); r.tr.click(AD(1));
  assert.deepEqual(r.events, []);
});
await t('a browser that cannot observe visibility: impressions and clicks work, viewable never fires', () => {
  const r = rig({ observe: () => null }); r.tr.show(AD(1), {}); r.c.advance(60000); r.tr.click(AD(1));
  assert.deepEqual(r.events.map((e) => e.event), ['impression', 'click']);
});
await t('an emit that throws, bad ads and bad elements never break the caller', () => {
  const c = clock(); const tr = T.createAdTracker({ emit: () => { throw new Error('boom'); }, timers: c, observe: () => { throw new Error('io'); }, makeId: () => 'a'.repeat(32) });
  tr.show({ id: 1 }, {}); tr.show(null, null); tr.show({ id: 'x' }, {}); tr.show({ id: 1.5 }, {}); tr.click(null); tr.click({ id: 9 }); tr.tab(); tr.hide(); tr.destroy(); c.advance(5000);
});
await t('observeVisibility: reports the ratio, 0 when not intersecting; unsupported → null; disconnect works', () => {
  let cb, disc = 0, opts;
  class IO { constructor(f, o) { cb = f; opts = o; } observe() {} disconnect() { disc++; } }
  const got = []; const stop = T.observeVisibility({}, (v) => got.push(v), IO);
  cb([{ isIntersecting: true, intersectionRatio: 0.62 }]); cb([{ isIntersecting: false, intersectionRatio: 0.3 }]); cb([]);
  assert.deepEqual(got, [0.62, 0]); assert.ok(opts.threshold.includes(0.5)); stop(); assert.equal(disc, 1);
  assert.equal(T.observeVisibility({}, () => {}, undefined), null); assert.equal(T.observeVisibility(null, () => {}, IO), null);
  assert.equal(T.observeVisibility({}, () => {}, class { constructor() { throw new Error('x'); } }), null);
});
await t('constants match the published definition (50 %, 1000 ms)', () => { assert.equal(T.VIEWABLE_RATIO, 0.5); assert.equal(T.VIEWABLE_MS, 1000); });

console.log(`\n${n} passed`);
