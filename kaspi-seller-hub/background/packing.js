/**
 * SaudaPulse — packing journal and product barcodes (used by the packer panel).
 *
 * Journal (local, this computer): who packed which order and when, how each line was checked
 * (scanner or by hand), wrong scans, problems. Order numbers stay on this computer; the server
 * only knows who is in the owner's team.
 * Barcodes: product SKU → the barcodes scanned on its packaging (EAN etc.).
 */
import { activeStaff, setClaimCheck } from './staff.js';
import { actorOf, orderKey, tryClaim, releaseClaim, claimAllows, pruneClaims } from '../shared/packing-core.js';

const LOG_KEY = 'ksh.packLog';
const BARCODES_KEY = 'ksh.barcodes';
const MAX_LOG = 3000;
const CLAIMS_KEY = 'ksh.packClaims'; // { 'shop::order': { by, name, at, until } } — who is packing what right now
const PRINTED_KEY = 'ksh.printedWaybills'; // { 'shop::order': at } — waybills sent to the printer
const MAX_PRINTED = 5000;
const CODE_RE = /^[0-9A-Za-z\-./]{3,64}$/;
const local = chrome.storage.local;
const get = async (k, def) => (await local.get(k))[k] ?? def;

export const getBarcodes = () => get(BARCODES_KEY, {});

async function addLog(entry) {
  const act = await activeStaff();
  const who = act ? { staff: act.member.name, staffEmail: act.email } : { staff: null };
  const row = {
    at: Date.now(),
    ...who,
    action: String(entry.action || '').slice(0, 20), // packed | accepted | problem | barcode
    shopId: String(entry.shopId || '').slice(0, 64),
    orderId: String(entry.orderId || '').slice(0, 64),
    checked: entry.checked === 'manual' ? 'manual' : entry.checked === 'scan' ? 'scan' : undefined,
    wrongScans: Number.isInteger(entry.wrongScans) ? Math.min(entry.wrongScans, 999) : undefined,
    seconds: Number.isFinite(entry.seconds) ? Math.round(Math.min(entry.seconds, 86400)) : undefined,
    note: entry.note ? String(entry.note).slice(0, 200) : undefined,
  };
  const log = await get(LOG_KEY, []);
  log.push(row);
  await local.set({ [LOG_KEY]: log.slice(-MAX_LOG) });
  return row;
}

/* One worker, one queue: claim/release run strictly one after another, so two packers pressing
 * «take» in the same instant cannot both win (read-modify-write on ksh.packClaims). */
let chain = Promise.resolve();
const serial = (fn) => {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
};
const actor = async () => actorOf(await activeStaff());
const packedKeys = async () => new Set((await get(LOG_KEY, [])).filter((r) => r.action === 'packed').map((r) => orderKey(r.shopId, r.orderId)));

// staffGate asks this before every ui:pack / ui:accept / ui:print of a signed-in packer
setClaimCheck(async (items, act, requireOwn) => {
  const claims = await get(CLAIMS_KEY, {});
  const who = actorOf(act);
  return items.every((i) => claimAllows(claims, orderKey(i.shopId, i.orderId), who, Date.now(), { requireOwn }));
});

export function packingHandlers() {
  return {
    /** A packer (or the owner) finished / accepted an order. */
    'ui:packLogAdd': async ({ entry }) => ({ ok: true, row: await addLog(entry || {}) }),
    /** «Проблема с заказом»: no stock, damaged… → the owner sees it on Home. */
    'ui:packProblem': async ({ shopId, orderId, note }) => ({ ok: true, row: await addLog({ action: 'problem', shopId, orderId, note }) }),
    /** The owner reads the journal (locked for packers by staffGate). */
    'ui:packLogGet': async () => ({ ok: true, log: (await get(LOG_KEY, [])).slice(-500).reverse() }),
    /**
     * Take an order before opening it. Refused when another packer holds it ('packLocked', with the
     * name) or it is already packed ('packAlready'; only the owner may force a re-pack).
     */
    'ui:packClaim': ({ shopId, orderId, force }) => serial(async () => {
      const who = await actor();
      const key = orderKey(shopId, orderId);
      if (!shopId || !orderId) return { ok: false, error: 'badOrder' };
      const r = tryClaim(await get(CLAIMS_KEY, {}), key, who, Date.now(), { packedKeys: await packedKeys(), force: !!force && who.id === 'owner' });
      await local.set({ [CLAIMS_KEY]: r.claims });
      return r.ok ? { ok: true } : { ok: false, error: r.error, by: r.by, at: r.at };
    }),
    /** Give an order back (closed, problem, done). Only the holder — or the owner — can. */
    'ui:packRelease': ({ shopId, orderId }) => serial(async () => {
      const r = releaseClaim(await get(CLAIMS_KEY, {}), orderKey(shopId, orderId), await actor(), Date.now());
      await local.set({ [CLAIMS_KEY]: r.claims });
      return r.ok ? { ok: true } : { ok: false, error: r.error, by: r.by };
    }),
    /** Live claims and printed waybills for the queue (names of colleagues, no order contents). */
    'ui:packMeta': async () => {
      const claims = pruneClaims(await get(CLAIMS_KEY, {}), Date.now());
      return { ok: true, claims, printed: await get(PRINTED_KEY, {}) };
    },
    /** print.html reports what went to the printer: those waybills leave the «unprinted» filter. */
    'ui:markPrinted': ({ items }) => serial(async () => {
      const m = await get(PRINTED_KEY, {});
      const at = Date.now();
      for (const i of (Array.isArray(items) ? items : []).slice(0, 500)) if (i?.shopId && i?.orderId) m[orderKey(i.shopId, i.orderId)] = at;
      const keep = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, MAX_PRINTED);
      await local.set({ [PRINTED_KEY]: Object.fromEntries(keep) });
      return { ok: true };
    }),
    /** Remember a barcode for a product (scanned once, known for every next order). */
    'ui:setBarcode': async ({ sku, code }) => {
      sku = String(sku || '').trim();
      code = String(code || '').trim();
      if (!sku || sku.length > 200 || !CODE_RE.test(code)) return { ok: false, error: 'badBarcode' };
      const map = await getBarcodes();
      const list = new Set(map[sku] || []);
      list.add(code);
      map[sku] = [...list].slice(-10);
      await local.set({ [BARCODES_KEY]: map });
      await addLog({ action: 'barcode', note: `${sku}: ${code}` });
      return { ok: true, barcodes: map[sku] };
    },
  };
}
