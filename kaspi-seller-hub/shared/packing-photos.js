/**
 * SaudaPulse — «фото упаковки»: one small photo per order, taken at the packing desk as proof
 * of what was in the parcel (disputes with Kaspi / the buyer).
 *
 * LOCAL-FIRST: stored only in this browser's IndexedDB (database `saudapulse-packing`, store
 * `photos`). Never sent to Supabase, Telegram, the relay or any other host (DF-19). It is not part
 * of the encrypted backup either. Size and age are capped so the disk is not filled.
 *
 * Record: { key:'shop::order', shopId, orderId, blob, mime, bytes, at, by }
 * The backend is injected: createIdbPhotoBackend() in the browser, a Map in unit tests.
 */
import { orderKey } from './packing-core.js';

export const DB_NAME = 'saudapulse-packing';
export const STORE = 'photos';
export const MAX_PHOTO_BYTES = 400 * 1024; // after the page shrinks it (≤ 1280 px JPEG)
export const MAX_PHOTOS = 400; // newest kept
export const MAX_AGE_MS = 90 * 86400000; // Kaspi disputes are about recent orders
const MIME_RE = /^image\/(jpeg|png|webp)$/;

const req = (r) => new Promise((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => fail(r.error))));
const done = (tx) => new Promise((ok, fail) => ((tx.oncomplete = () => ok()), (tx.onerror = () => fail(tx.error)), (tx.onabort = () => fail(tx.error))));

/** IndexedDB backend (version 1: object store keyed by `key`, index on `at`). */
export function createIdbPhotoBackend(idb = globalThis.indexedDB) {
  let dbp = null;
  const db = () =>
    (dbp ??= new Promise((ok, fail) => {
      const open = idb.open(DB_NAME, 1);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('at', 'at');
      };
      open.onsuccess = () => ok(open.result);
      open.onerror = () => fail(open.error);
    }).catch((e) => ((dbp = null), Promise.reject(e))));
  const run = async (mode, fn) => {
    const tx = (await db()).transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    await done(tx);
    return out && typeof out === 'object' && 'result' in out ? out.result : out;
  };
  return {
    kind: 'indexeddb',
    get: (key) => run('readonly', (s) => s.get(key)),
    put: (rec) => run('readwrite', (s) => s.put(rec)),
    delete: (key) => run('readwrite', (s) => s.delete(key)),
    all: async () => {
      const tx = (await db()).transaction(STORE, 'readonly');
      return req(tx.objectStore(STORE).getAll());
    },
  };
}

export function createMemoryPhotoBackend() {
  const m = new Map();
  return { kind: 'memory', async get(k) { return m.get(k); }, async put(r) { m.set(r.key, r); }, async delete(k) { m.delete(k); }, async all() { return [...m.values()]; } };
}

export function createPhotoStore(backend, { now = Date.now } = {}) {
  return {
    /** Save (replace) the packing photo of an order. Returns { ok } or { ok:false, error }. */
    async put({ shopId, orderId, blob, by }) {
      if (!shopId || !orderId) return { ok: false, error: 'photoBadOrder' };
      if (!blob || !MIME_RE.test(blob.type || '')) return { ok: false, error: 'photoBadType' };
      if (!(blob.size > 0) || blob.size > MAX_PHOTO_BYTES) return { ok: false, error: 'photoTooBig' };
      const rec = { key: orderKey(shopId, orderId), shopId: String(shopId).slice(0, 64), orderId: String(orderId).slice(0, 64), blob, mime: blob.type, bytes: blob.size, at: now(), by: by ? String(by).slice(0, 80) : null };
      await backend.put(rec);
      await this.prune();
      return { ok: true, bytes: rec.bytes };
    },
    get: (shopId, orderId) => backend.get(orderKey(shopId, orderId)),
    async has(shopId, orderId) {
      return !!(await backend.get(orderKey(shopId, orderId)));
    },
    delete: (shopId, orderId) => backend.delete(orderKey(shopId, orderId)),
    /** Keys that have a photo (no blobs are kept in memory by callers). */
    async keys() {
      return new Set((await backend.all()).map((r) => r.key));
    },
    /** Drop photos older than 90 days and everything beyond the newest 400. */
    async prune() {
      const t = now();
      const all = (await backend.all()).sort((a, b) => b.at - a.at);
      const drop = all.filter((r, i) => i >= MAX_PHOTOS || t - r.at > MAX_AGE_MS);
      for (const r of drop) await backend.delete(r.key);
      return drop.length;
    },
  };
}

/** Shrink a camera picture to ≤ 1280 px JPEG so it fits MAX_PHOTO_BYTES (browser only). */
export async function shrinkPhoto(file, { maxSide = 1280 } = {}) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  for (const q of [0.8, 0.65, 0.5, 0.35]) {
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: q });
    if (blob.size <= MAX_PHOTO_BYTES) return blob;
  }
  throw Object.assign(new Error('photoTooBig'), { code: 'photoTooBig' });
}
