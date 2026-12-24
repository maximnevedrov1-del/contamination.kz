/**
 * SaudaPulse — packing core (pure functions, no chrome.* / DOM): the claim lock that stops two
 * packers from packing the same order, the «not printed yet» filter, the batch-print plan and
 * the role permissions of a packer. Used by background/packing.js, background/staff.js and
 * dashboard/staff-view.js. Everything stays on this computer (Local-First, DF-19).
 */

export const CLAIM_TTL_MS = 15 * 60000; // a packer who walked away frees the order after 15 min
export const MAX_BATCH = 100; // same cap as print.html's unqueued fallback

export const orderKey = (shopId, orderId) => `${String(shopId || '')}::${String(orderId || '')}`;

/** Who is acting: a signed-in packer, or the owner (staff = null). */
export const actorOf = (act) => (act ? { id: String(act.email || act.member?.email || ''), name: String(act.member?.name || act.email || '') } : { id: 'owner', name: '' });

export function pruneClaims(claims, now) {
  const out = {};
  for (const [k, c] of Object.entries(claims || {})) if (c && c.until > now) out[k] = c;
  return out;
}

/**
 * Take (or renew) the claim on an order.
 * Refused when someone else holds a live claim, or when the order is already in the packed set
 * (re-pack warning) — unless `force` (owner only).
 * @returns {{ ok:boolean, claims:object, error?:string, by?:string, at?:number }}
 */
export function tryClaim(claims, key, who, now, { packedKeys = new Set(), force = false, ttl = CLAIM_TTL_MS } = {}) {
  const live = pruneClaims(claims, now);
  const cur = live[key];
  if (cur && cur.by !== who.id) return { ok: false, claims: live, error: 'packLocked', by: cur.name || cur.by, at: cur.at };
  if (!force && packedKeys.has(key)) return { ok: false, claims: live, error: 'packAlready' };
  live[key] = { by: who.id, name: who.name, at: cur?.at || now, until: now + ttl };
  return { ok: true, claims: live };
}

/** Release a claim: the holder may; the owner may release anybody's. */
export function releaseClaim(claims, key, who, now) {
  const live = pruneClaims(claims, now);
  const cur = live[key];
  if (!cur) return { ok: true, claims: live };
  if (cur.by !== who.id && who.id !== 'owner') return { ok: false, claims: live, error: 'packLocked', by: cur.name || cur.by };
  delete live[key];
  return { ok: true, claims: live };
}

/** May this actor pack/accept/print the order right now? (the gate calls it on every ui:pack) */
export function claimAllows(claims, key, who, now, { requireOwn = false } = {}) {
  const cur = pruneClaims(claims, now)[key];
  if (!cur) return !requireOwn;
  return cur.by === who.id;
}

/* ---------- unprinted-waybill filter ---------- */

/**
 * Orders whose waybill has not been printed yet. `printed` = { [key]: at }.
 * With `invoiceKeys` (Set) only orders that already have a stored waybill are kept when
 * `withWaybillOnly`; without it every order that was never printed qualifies.
 */
export function unprinted(orders, printed, { invoiceKeys = null, withWaybillOnly = false } = {}) {
  return orders.filter((o) => {
    const k = orderKey(o.shopId, o.id);
    if (printed?.[k]) return false;
    return !(withWaybillOnly && invoiceKeys && !invoiceKeys.has(k));
  });
}

/* ---------- batch print ---------- */

/**
 * Turn the selected queue rows into a print plan against the stored waybills.
 * Keeps the selection's order, drops duplicates, reports waybills that are not stored yet and
 * how many pages go to A4 vs thermal. `paperOf(inv)` returns 'a4' | 'label' (default: 'a4').
 */
export function planBatch(selection, invoices, { paperOf = () => 'a4', max = MAX_BATCH } = {}) {
  const byKey = new Map(invoices.map((i) => [orderKey(i.shopId, i.orderId), i]));
  const seen = new Set();
  const items = [];
  const missing = [];
  const paper = { a4: 0, label: 0 };
  let skipped = 0;
  for (const s of selection) {
    const k = orderKey(s.shopId, s.orderId ?? s.id);
    if (seen.has(k)) continue;
    seen.add(k);
    if (items.length >= max) { skipped++; continue; }
    const inv = byKey.get(k);
    if (!inv) { missing.push({ shopId: s.shopId, orderId: s.orderId ?? s.id }); continue; }
    items.push({ shopId: inv.shopId, orderId: inv.orderId });
    paper[paperOf(inv) === 'label' ? 'label' : 'a4']++;
  }
  return { items, missing, paper, skipped };
}

/* ---------- roles ---------- */

/**
 * Permissions of a signed-in packer. The server only knows shop scope and «can accept»
 * (team_check); the rest is derived here so nothing needs a new server field.
 *  - packer (default): pack in own shops, photo, single print, problems, barcodes.
 *  - packer + canAccept («старший»): also accept new orders and print batches.
 * Owner-only (never granted to staff): journal, team, warehouse settings, release others' claims.
 */
export function permissionsOf(member) {
  if (!member) return { pack: false, accept: false, print: false, batchPrint: false, photo: false, releaseOthers: false, viewJournal: false, manageTeam: false };
  const senior = !!member.canAccept;
  return { pack: true, accept: senior, print: true, batchPrint: senior, photo: true, releaseOthers: false, viewJournal: false, manageTeam: false };
}
