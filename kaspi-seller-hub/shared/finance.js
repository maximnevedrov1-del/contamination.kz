/**
 * SaudaPulse — product and financial analytics (Stage 10). Pure functions: no DOM, no network, no storage. Everything here runs
 * in the browser on data that is already on the seller's device; nothing is sent anywhere.
 *
 * The formulas, the data each one needs and what is ACTUAL vs ESTIMATED are documented in docs/transformation/10-product-financial-analytics.md.
 * Short version:
 *
 *   MONEY        integer tiyn (1 KZT = 100). No floating-point sums. Percentages are basis points (1 % = 100 bp); a percentage of an amount
 *                is rounded half away from zero to a whole tiyn, per order line. One currency: KZT.
 *   DAYS         calendar days in an explicit IANA time zone (default Asia/Almaty), taken from the order's creation date. Ranges are inclusive.
 *   CLASSES      completed sale (delivered) | open (in progress, not yet a sale) | cancelled | returned. Only completed sales make revenue/profit.
 *   PER ORDER    revenue = Σ line totals (− refunded part, if the order says which units came back)
 *                cogs = Σ cost × units   (cost price entered by the seller: actual)
 *                commission = Σ round(line revenue × category rate)   (rate entered by the seller: the marketplace's real fee is NOT in the data → estimated)
 *                delivery = deliveryCostForSeller from the API (actual) or the seller's default per order (estimated); unknown ≠ 0
 *                contribution = revenue − cogs − commission − delivery
 *   GROSS PROFIT revenue − cogs                       NET PROFIT (estimated) = contribution − advertising − other expenses − tax
 *   A missing input is never zero: the order is "incomplete", it is left out of profit sums, and the result carries coverage and the list of what is missing.
 */

/* ------------------------------------------------------------------ money ------------------------------------------------------------------ */
/** KZT (number | numeric string) → integer tiyn, or null when it is not a finite number. */
export function toMinor(v) {
  if (v == null || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100 + (n < 0 ? -1e-7 : 1e-7));   // the epsilon makes 1.005-style inputs round half away from zero as written
}
/** Integer tiyn → KZT number with at most 2 decimals (for display / export only). */
export const fromMinor = (m) => (m == null ? null : Math.round(m) / 100);
/** Percentage (e.g. 12.5) → basis points (1250); null for a non-finite or out-of-range value. */
export function toBp(pct) {
  if (pct == null || pct === '' || typeof pct === 'boolean') return null;
  const n = Number(pct);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100 + 1e-7) : null;
}
/** minor × bp / 10000, rounded half away from zero, exact in integers. */
export function applyBp(minor, bp) {
  const s = minor < 0 ? -1 : 1;
  return s * Math.floor((Math.abs(minor) * bp + 5000) / 10000);
}
/** a ÷ b for the reports: null when it is undefined (no denominator), never NaN / Infinity / a fake 0. Rounded to `digits` decimals. */
export function ratio(a, b, digits = 6) {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  const f = 10 ** digits;
  return Math.round((a / b) * f) / f;
}
/** Splits `total` (integer) across `weights` (non-negative integers) so the parts sum EXACTLY to total (largest remainder, ties by position). */
export function allocate(total, weights) {
  const n = weights.length;
  if (!n) return [];
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) { const out = new Array(n).fill(0); out[0] = total; return out; }
  const s = total < 0 ? -1 : 1;
  const t = Math.abs(total);
  const base = weights.map((w) => Math.floor((t * w) / sum));
  let left = t - base.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => ({ i, r: (t * w) % sum })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k++, left--) base[order[k % n].i] += 1;
  return base.map((x) => s * x);
}

/* ------------------------------------------------------------------ days / time zone ------------------------------------------------------------------ */
export const DEFAULT_TZ = 'Asia/Almaty';
const fmtCache = new Map();
/** 'YYYY-MM-DD' of an instant in the given IANA zone; null for an unparsable value or an unknown zone. */
export function dayKey(v, tz = DEFAULT_TZ) {
  const ms = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(ms)) return null;
  try {
    let f = fmtCache.get(tz);
    if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); fmtCache.set(tz, f); }
    return f.format(new Date(ms));
  } catch { return null; }
}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const utcDay = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));
export const isDayKey = (k) => typeof k === 'string' && DAY_RE.test(k) && Number.isFinite(utcDay(k)) && new Date(utcDay(k)).toISOString().slice(0, 10) === k;
export const addDays = (k, n) => new Date(utcDay(k) + n * 86400000).toISOString().slice(0, 10);
/** Number of calendar days in [from, to], inclusive. */
export const spanDays = (from, to) => Math.round((utcDay(to) - utcDay(from)) / 86400000) + 1;
/** The period of the same length that ends the day before `from`. */
export function previousPeriod(from, to) {
  const n = spanDays(from, to);
  return { from: addDays(from, -n), to: addDays(from, -1) };
}

/* ------------------------------------------------------------------ order model ------------------------------------------------------------------ */
export const CLASS = Object.freeze({ completed: 'completed', open: 'open', cancelled: 'cancelled', returned: 'returned' });
const OPEN = new Set(['new', 'accepted', 'packed', 'delivering', 'unknown']);
/** Order → class. Unknown / odd statuses count as open (never as a sale). */
export function classify(o) {
  if (!o) return null;
  if (o.kind === 'return' || o.status === 'returned') return CLASS.returned;
  if (o.kind === 'refusal' || o.status === 'cancelled' || o.status === 'refused') return CLASS.cancelled;
  if (o.status === 'delivered') return CLASS.completed;
  return CLASS.open;   // new / accepted / packed / delivering / unknown / anything else: in progress, never a sale
}
export const productKey = (e) => e.sku || e.name || '';

/**
 * Prepares ONE order for the calculations (integer tiyn). Returns the order's money and what is missing.
 * @param {object} o      OrderItem (shared/storage.js): { id, kind, status, date, amount, entries:[{sku,name,price,quantity,total,category,refundedQty?}], api?:{deliveryCostForSeller} }
 * @param {{costs:Record<string,number>, profit:{defaultCommission:number|null, byCategory:Record<string,number>, defaultDelivery?:number|null}}} ctx
 */
export function orderFinance(o, ctx) {
  const costs = ctx.costs || {};
  const prof = ctx.profit || {};
  const cls = classify(o);
  const out = { shopId: o.shopId, id: String(o.id), cls, day: null, revenue: null, cogs: null, commission: null, delivery: null, deliveryBasis: null,
    units: 0, lines: [], missing: { cost: [], rate: [], delivery: false, entries: false }, complete: false, refunded: false };
  const entries = Array.isArray(o.entries) ? o.entries : [];
  const amount = toMinor(o.amount);
  if (!entries.length) {
    out.missing.entries = true;
    out.revenue = amount;   // known total, but nothing to cost: never complete
    return out;
  }
  let revenue = 0, cogs = 0, commission = 0, costKnown = true, rateKnown = true;
  for (const e of entries) {
    const qty = Number.isFinite(Number(e.quantity)) && Number(e.quantity) > 0 ? Math.floor(Number(e.quantity)) : 1;
    const gross = toMinor(e.total) ?? (toMinor(e.price) != null ? toMinor(e.price) * qty : null);
    if (gross == null) out.missing.entries = true;   // a line without any amount is a missing input, not a confirmed 0
    const refundedQty = Math.min(qty, Math.max(0, Math.floor(Number(e.refundedQty) || 0)));
    const keptQty = qty - refundedQty;
    if (refundedQty) out.refunded = true;
    const lineRev = gross == null ? 0 : refundedQty ? (gross < 0 ? -1 : 1) * Math.floor((Math.abs(gross) * keptQty * 2 + qty) / (2 * qty)) : gross;   // exact share of the line that was not sent back, half away from zero
    const costMinor = toMinor(costs[e.sku]);
    const lineCogs = costMinor != null ? costMinor * keptQty : null;
    const bp = toBp(Number.isFinite(prof.byCategory?.[e.category]) ? prof.byCategory[e.category] : prof.defaultCommission);
    const lineCom = bp != null ? applyBp(lineRev, bp) : null;
    if (costMinor == null) { costKnown = false; out.missing.cost.push(e.sku || e.name || '?'); }
    if (bp == null) { rateKnown = false; out.missing.rate.push(e.category || ''); }
    revenue += lineRev ?? 0;
    if (lineCogs != null) cogs += lineCogs;
    if (lineCom != null) commission += lineCom;
    out.units += keptQty;
    out.lines.push({ key: productKey(e), sku: e.sku || '', name: e.name || '', category: e.category || '', units: keptQty, revenue: lineRev, cogs: lineCogs, commission: lineCom });
  }
  out.revenue = revenue;
  out.cogs = costKnown ? cogs : null;
  out.commission = rateKnown ? commission : null;
  const api = toMinor(o.api?.deliveryCostForSeller);
  const dflt = toMinor(prof.defaultDelivery);
  if (api != null) { out.delivery = api; out.deliveryBasis = 'actual'; }
  else if (dflt != null) { out.delivery = dflt; out.deliveryBasis = 'estimated'; }
  else out.missing.delivery = true;
  out.complete = costKnown && rateKnown && out.delivery != null && !out.missing.entries;
  return out;
}

/** Legacy shape for tables and exports of ONE order (tenge numbers), computed with the same integer arithmetic. null for non-sale rows. */
export function orderProfitLegacy(item, costs, profitSettings) {
  if (!item?.entries?.length || item.kind !== 'order' || ['cancelled', 'returned', 'refused'].includes(item.status)) return null;
  const f = orderFinance(item, { costs, profit: profitSettings });
  const known = f.cogs != null && f.commission != null && f.delivery != null;
  const profit = known ? f.revenue - f.cogs - f.commission - f.delivery : null;
  return { revenue: fromMinor(f.revenue), cogs: fromMinor(f.cogs ?? 0), commission: fromMinor(f.commission ?? 0), delivery: fromMinor(f.delivery ?? 0),
    // profit stays null while any input is unknown: an incomplete order has no profit figure (it must not sort or sum as one)
    profit: fromMinor(profit), margin: known && f.revenue ? ratio(profit, f.revenue) : null, complete: f.complete };
}

/* ------------------------------------------------------------------ summary ------------------------------------------------------------------ */
const zeroAgg = () => ({ revenue: 0, cogs: 0, commission: 0, delivery: 0, contribution: 0, orders: 0, units: 0 });
const RANK = { returned: 4, cancelled: 3, completed: 2, open: 1 };
/** Two copies of the SAME order (e.g. from the orders page and the returns page): the copy with the strongest outcome wins (returned > cancelled > completed > open), the contents come from the richest copy. */
function mergeCopies(a, b) {
  const [win, other] = (RANK[classify(b)] || 0) > (RANK[classify(a)] || 0) ? [b, a] : [a, b];
  const rich = (b.entries?.length || 0) > (a.entries?.length || 0) ? b : a;
  return { ...win, entries: win.entries?.length ? win.entries : rich.entries, api: win.api || other.api, date: win.date || other.date, amount: win.amount ?? other.amount };
}
const SORT_ORDERS = (a, b) => (a.shopId < b.shopId ? -1 : a.shopId > b.shopId ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * @param {object} p
 * @param {object[]} p.orders      OrderItems, each with `shopId` (orders without one are excluded, never guessed)
 * @param {Record<string,number>} p.costs   sku → cost price (KZT)
 * @param {object} p.profit        { defaultCommission, byCategory, defaultDelivery? }
 * @param {object[]} [p.expenses]  [{ id, date:'YYYY-MM-DD', kind:'ads'|'other', amount:KZT, shopId?:string }]
 * @param {number|null} [p.taxPct] estimated tax as % of completed-sale revenue; null = no tax estimate
 * @param {string} p.from          'YYYY-MM-DD' (inclusive, in `tz`)
 * @param {string} p.to
 * @param {string} [p.tz]
 * @param {string[]} [p.shopIds]   limit to these stores
 */
export function summarize({ orders = [], costs = {}, profit = {}, expenses = [], taxPct = null, from, to, tz = DEFAULT_TZ, shopIds = null, includeUnassigned = true }) {
  if (!isDayKey(from) || !isDayKey(to) || from > to) throw new RangeError('invalid_period');
  const scope = shopIds ? new Set(shopIds.map(String)) : null;
  const excluded = { noStore: 0, noId: 0, noDate: 0, duplicates: 0, outOfRange: 0, otherStore: 0 };
  const seen = new Map();
  for (const o of orders) {
    if (!o || o.id == null || o.id === '') { excluded.noId++; continue; }
    if (!o.shopId) { excluded.noStore++; continue; }
    if (scope && !scope.has(String(o.shopId))) { excluded.otherStore++; continue; }
    const k = `${o.shopId}\u0000${o.id}`;
    const prev = seen.get(k);
    if (prev) { excluded.duplicates++; seen.set(k, mergeCopies(prev, o)); continue; }   // one order, one outcome: the strongest status wins, the richest contents are kept
    seen.set(k, o);
  }
  const rows = [];
  for (const o of [...seen.values()].sort(SORT_ORDERS)) {
    const day = dayKey(o.date, tz);
    if (!day) { excluded.noDate++; continue; }
    if (day < from || day > to) { excluded.outOfRange++; continue; }
    const f = orderFinance(o, { costs, profit });
    f.day = day;
    rows.push(f);
  }

  const count = { completed: 0, open: 0, cancelled: 0, returned: 0 };
  const money = { completed: 0, open: 0, cancelled: 0, returned: 0 };
  const sums = zeroAgg();            // over COMPLETE completed orders: profit inputs are all known
  const incomplete = { orders: 0, revenue: 0 };
  const missing = { cost: new Set(), rate: new Set(), orders: { cost: 0, rate: 0, delivery: 0, entries: 0 } };
  let completedUnits = 0, estimatedDelivery = 0;
  const stores = new Map();
  const products = new Map();
  const storeOf = (id) => { let s = stores.get(id); if (!s) { s = { shopId: id, count: { completed: 0, open: 0, cancelled: 0, returned: 0 }, revenue: 0, units: 0, agg: zeroAgg(), complete: 0, incomplete: 0 }; stores.set(id, s); } return s; };

  for (const f of rows) {
    count[f.cls]++;
    const st = storeOf(f.shopId);
    st.count[f.cls]++;
    const rev = f.revenue ?? 0;
    money[f.cls] += rev;
    if (f.cls !== CLASS.completed) continue;
    st.revenue += rev;
    completedUnits += f.units;
    st.units += f.units;
    if (f.missing.cost.length) { missing.orders.cost++; f.missing.cost.forEach((x) => missing.cost.add(x)); }
    if (f.missing.rate.length) { missing.orders.rate++; f.missing.rate.forEach((x) => missing.rate.add(x)); }
    if (f.missing.delivery) missing.orders.delivery++;
    if (f.missing.entries) missing.orders.entries++;
    // products: every sold line counts for units/revenue; its profit only when its own inputs are known
    const delivShare = f.delivery != null && f.lines.length ? allocate(f.delivery, f.lines.map((l) => Math.max(0, l.revenue))) : null;
    f.lines.forEach((l, i) => {
      const pk = l.key || '?';
      let p = products.get(pk);
      if (!p) { p = { key: pk, sku: l.sku, name: l.name, category: l.category, units: 0, revenue: 0, known: { units: 0, revenue: 0, cogs: 0, commission: 0, delivery: 0 }, knownLines: 0, lines: 0, shops: new Set() }; products.set(pk, p); }
      p.units += l.units; p.revenue += l.revenue; p.lines++; p.shops.add(f.shopId);
      if (!p.name && l.name) p.name = l.name;
      if (l.cogs != null && l.commission != null && delivShare) {
        p.knownLines++; p.known.units += l.units; p.known.revenue += l.revenue; p.known.cogs += l.cogs; p.known.commission += l.commission; p.known.delivery += delivShare[i];
      }
    });
    if (f.deliveryBasis === 'estimated') estimatedDelivery++;
    if (f.complete) {
      sums.revenue += rev; sums.cogs += f.cogs; sums.commission += f.commission; sums.delivery += f.delivery; sums.orders++; sums.units += f.units;
      const c = f.revenue - f.cogs - f.commission - f.delivery;
      sums.contribution += c;
      st.complete++; st.agg.revenue += rev; st.agg.cogs += f.cogs; st.agg.commission += f.commission; st.agg.delivery += f.delivery; st.agg.contribution += c; st.agg.orders++; st.agg.units += f.units;
    } else { incomplete.orders++; incomplete.revenue += rev; st.incomplete++; }
  }

  // expenses of the period (advertising and others the seller recorded); duplicates by id are ignored
  const exp = { ads: 0, other: 0, ids: new Set(), count: 0, duplicates: 0, invalid: 0, byShop: new Map(), unassigned: 0, unassignedHidden: 0 };
  for (const e of expenses) {
    const amt = toMinor(e?.amount);
    if (!e || amt == null || amt < 0 || !isDayKey(e.date)) { exp.invalid++; continue; }
    if (e.id != null) { if (exp.ids.has(e.id)) { exp.duplicates++; continue; } exp.ids.add(e.id); }
    if (e.date < from || e.date > to) continue;
    if (e.shopId && scope && !scope.has(String(e.shopId))) continue;
    if (!e.shopId && !includeUnassigned) { exp.unassignedHidden += amt; continue; }   // a single-store view does not take a share of expenses that belong to no store
    const kind = e.kind === 'ads' ? 'ads' : 'other';
    exp[kind] += amt; exp.count++;
    if (e.shopId) exp.byShop.set(e.shopId, (exp.byShop.get(e.shopId) || 0) + amt); else exp.unassigned += amt;
  }
  const tpBp = toBp(taxPct);
  const completedRevenue = money.completed;
  const coverage = { complete: sums.orders, total: count.completed, ratio: ratio(sums.orders, count.completed, 4) };
  const has = sums.orders > 0;                 // at least one order whose every input is known; otherwise profit figures are UNKNOWN (null), never 0
  const grossProfit = has ? sums.revenue - sums.cogs : null;
  const tax = tpBp != null ? applyBp(completedRevenue, tpBp) : null;                       // the tax estimate is on ALL completed-sale revenue
  const taxSubset = tpBp != null ? applyBp(sums.revenue, tpBp) : null;                     // …and on the costed subset, for the subset figure below
  const netStatus = !count.completed ? 'none' : !has ? 'unknown' : sums.orders < count.completed ? 'partial' : 'complete';
  const full = netStatus === 'complete';
  const netBeforeTax = has ? sums.contribution - exp.ads - exp.other : null;
  const netProfit = full ? netBeforeTax - (tax ?? 0) : null;                               // a net profit exists only when EVERY completed order is fully known
  const netSubset = has ? netBeforeTax - (taxSubset ?? 0) : null;                          // otherwise: the figure for the costed orders only, labelled as such

  const prodList = [...products.values()].map((p) => {
    const known = p.knownLines === p.lines && p.lines > 0;
    const contribution = known ? p.known.revenue - p.known.cogs - p.known.commission - p.known.delivery : null;
    return { key: p.key, sku: p.sku, name: p.name, category: p.category, units: p.units, revenue: p.revenue, shops: [...p.shops].sort(),
      cogs: known ? p.known.cogs : null, commission: known ? p.known.commission : null, delivery: known ? p.known.delivery : null,
      grossProfit: known ? p.known.revenue - p.known.cogs : null, contribution, margin: known ? ratio(contribution, p.revenue) : null,
      known, coverage: ratio(p.knownLines, p.lines, 4) };
  }).sort((a, b) => b.revenue - a.revenue || (a.key < b.key ? -1 : 1));

  const storeList = [...stores.values()].sort((a, b) => (a.shopId < b.shopId ? -1 : 1)).map((s) => {
    const sExp = exp.byShop.get(s.shopId) || 0;
    return { shopId: s.shopId, count: s.count, revenue: s.revenue, units: s.units, coverage: { complete: s.complete, total: s.count.completed, ratio: ratio(s.complete, s.count.completed, 4) },
      cogs: s.complete ? s.agg.cogs : null, commission: s.complete ? s.agg.commission : null, delivery: s.complete ? s.agg.delivery : null, contribution: s.complete ? s.agg.contribution : null,
      grossProfit: s.complete ? s.agg.revenue - s.agg.cogs : null, margin: s.complete ? ratio(s.agg.contribution, s.agg.revenue) : null, expensesAssigned: sExp };
  });

  return {
    currency: 'KZT', tz, period: { from, to, days: spanDays(from, to) },
    counts: { ...count, total: count.completed + count.open + count.cancelled + count.returned, unitsSold: completedUnits },
    excluded,
    revenue: { completed: money.completed, open: money.open, cancelled: money.cancelled, returned: money.returned },
    aov: count.completed ? Math.floor((completedRevenue * 2 + count.completed) / (2 * count.completed)) : null,   // tiyn, half up
    coverage,
    incomplete,
    totals: { revenue: has ? sums.revenue : null, cogs: has ? sums.cogs : null, commission: has ? sums.commission : null, delivery: has ? sums.delivery : null, grossProfit, contribution: has ? sums.contribution : null,
      grossMargin: ratio(grossProfit, sums.revenue), contributionMargin: ratio(has ? sums.contribution : null, sums.revenue) },
    expenses: { ads: exp.ads, other: exp.other, total: exp.ads + exp.other, count: exp.count, unassigned: exp.unassigned, unassignedHidden: exp.unassignedHidden, duplicates: exp.duplicates, invalid: exp.invalid,
      adsRecorded: exp.ads > 0 },
    tax: { pct: tpBp != null ? tpBp / 100 : null, value: tax, onCostedRevenue: taxSubset, basis: tax == null ? 'none' : 'estimated' },
    netProfit: { value: netProfit, beforeTax: full ? netBeforeTax : null, margin: full ? ratio(netProfit, completedRevenue) : null, status: netStatus, basis: 'estimated',
      subset: has && !full ? netSubset : null, excludesAds: has && exp.ads === 0 },   // excludesAds: no advertising was recorded, so it is NOT in the figure
    basis: { revenue: 'actual', cogs: 'actual', commission: 'estimated', delivery: estimatedDelivery ? 'mixed' : 'actual', grossProfit: 'actual', contribution: 'estimated', netProfit: 'estimated' },
    missing: { costSkus: [...missing.cost].sort(), categoriesWithoutRate: [...missing.rate].sort(), orders: missing.orders, estimatedDeliveryOrders: estimatedDelivery },
    products: prodList, stores: storeList,
  };
}

/* ------------------------------------------------------------------ comparison / ABC / rankings ------------------------------------------------------------------ */
const pair = (cur, prev) => ({ cur, prev, delta: cur == null || prev == null ? null : cur - prev, deltaPct: ratio(cur == null || prev == null ? null : cur - prev, prev == null ? null : Math.abs(prev), 4) });
/** Current vs previous period (same length, directly before): absolute and relative change; relative is null when the previous value is 0 or unknown. */
export function comparePeriods(cur, prev) {
  const profitOk = cur.coverage.total > 0 && prev.coverage.total > 0 && cur.coverage.complete === cur.coverage.total && prev.coverage.complete === prev.coverage.total;
  return {
    current: cur.period, previous: prev.period,
    completed: pair(cur.counts.completed, prev.counts.completed),
    revenue: pair(cur.revenue.completed, prev.revenue.completed),
    aov: pair(cur.aov, prev.aov),
    cancelled: pair(cur.counts.cancelled, prev.counts.cancelled),
    returned: pair(cur.counts.returned, prev.counts.returned),
    // profit is compared only when BOTH periods are fully costed (a partly-known profit against a complete one says nothing)
    grossProfit: profitOk ? pair(cur.totals.grossProfit, prev.totals.grossProfit) : pair(null, null),
    contribution: profitOk ? pair(cur.totals.contribution, prev.totals.contribution) : pair(null, null),
    netProfit: profitOk ? pair(cur.netProfit.value, prev.netProfit.value) : pair(null, null),
    coverage: { cur: cur.coverage.ratio, prev: prev.coverage.ratio },
    comparable: profitOk,
  };
}

/**
 * ABC analysis. metric 'revenue' (every product) or 'contribution' (products with known profit and profit > 0).
 * Sorted by the metric descending (ties by key); class by the cumulative share BEFORE the item: < 80 % → A, < 95 % → B, else C.
 */
export function abcAnalysis(products, metric = 'revenue', limits = { a: 80, b: 95 }) {
  const val = (p) => (metric === 'revenue' ? p.revenue : p.contribution);
  const items = products.filter((p) => val(p) != null && val(p) > 0).sort((a, b) => val(b) - val(a) || (a.key < b.key ? -1 : 1));
  const total = items.reduce((s, p) => s + val(p), 0);
  let cum = 0;
  const rows = items.map((p) => {
    const before = total ? (cum * 100) / total : 0;
    cum += val(p);
    return { key: p.key, name: p.name, value: val(p), share: ratio(val(p), total, 6), cumulative: ratio(cum, total, 6), class: before < limits.a ? 'A' : before < limits.b ? 'B' : 'C' };
  });
  return { metric, total, rows, excluded: products.length - items.length };
}
/** Products ranked by contribution (known ones only). */
export function rankProducts(products, n = 10) {
  const known = products.filter((p) => p.contribution != null);
  const byProfit = [...known].sort((a, b) => b.contribution - a.contribution || (a.key < b.key ? -1 : 1));
  return { top: byProfit.filter((p) => p.contribution > 0).slice(0, n), unprofitable: [...known].filter((p) => p.contribution < 0).sort((a, b) => a.contribution - b.contribution || (a.key < b.key ? -1 : 1)), unknown: products.filter((p) => !p.known).length };
}

/* ------------------------------------------------------------------ export ------------------------------------------------------------------ */
const csvCell = (v, sep = ',') => {
  if (v == null) return '';
  let s = String(v);
  if (/^[=+@\t\r-]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;   // a text starting with = + - @ would be a spreadsheet formula
  return s.includes('"') || s.includes(sep) || /[\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;   // quote only when the cell contains the separator, a quote or a line break
};

/** CSV of the same numbers the screen shows: one summary block, per-store rows and per-product rows. Empty cell = unknown / not defined. */
export function financeCsv(s, { sep = ',' } = {}) {
  const dec = (x) => (sep === ';' ? x.replace('.', ',') : x);   // RU/KK spreadsheets read 4500,00 as a number and 4500.00 as text
  const kzt = (m) => (m == null ? '' : dec((m / 100).toFixed(2)));
  const pctCell = (r) => (r == null ? '' : dec((r * 100).toFixed(2)));
  const row = (...c) => c.map((x) => csvCell(x, sep)).join(sep);
  const L = [];
  L.push(row('section', 'key', 'value', 'basis'));
  const kv = (k, v, b = '') => L.push(row('summary', k, v, b));
  kv('period_from', s.period.from); kv('period_to', s.period.to); kv('timezone', s.tz); kv('currency', s.currency);
  kv('orders_completed', s.counts.completed); kv('orders_open', s.counts.open); kv('orders_cancelled', s.counts.cancelled); kv('orders_returned', s.counts.returned);
  kv('units_sold', s.counts.unitsSold);
  kv('revenue_completed', kzt(s.revenue.completed), 'actual'); kv('revenue_open', kzt(s.revenue.open), 'expected'); kv('cancelled_value', kzt(s.revenue.cancelled)); kv('returned_value', kzt(s.revenue.returned));
  kv('aov', kzt(s.aov), 'actual');
  kv('coverage_complete_orders', s.coverage.complete); kv('coverage_completed_orders', s.coverage.total);
  kv('revenue_costed', kzt(s.totals.revenue), 'actual'); kv('cogs', kzt(s.totals.cogs), s.basis.cogs); kv('gross_profit', kzt(s.totals.grossProfit), s.basis.grossProfit);
  kv('commission', kzt(s.totals.commission), 'estimated'); kv('delivery', kzt(s.totals.delivery), s.basis.delivery); kv('contribution', kzt(s.totals.contribution), 'estimated');
  kv('advertising', s.expenses.adsRecorded ? kzt(s.expenses.ads) : '', 'recorded'); kv('other_expenses', s.expenses.other ? kzt(s.expenses.other) : '', 'recorded'); kv('tax', kzt(s.tax.value), s.tax.basis);
  kv('net_profit', kzt(s.netProfit.value), `estimated:${s.netProfit.status}`); kv('net_profit_costed_orders_only', kzt(s.netProfit.subset), 'estimated:subset'); kv('net_excludes_advertising', s.netProfit.excludesAds ? 'yes' : 'no'); kv('gross_margin_pct', pctCell(s.totals.grossMargin)); kv('net_margin_pct', pctCell(s.netProfit.margin));
  L.push(row('store', 'shop_id', 'completed', 'revenue', 'units', 'gross_profit', 'contribution', 'margin_pct', 'costed_orders', 'expenses_assigned'));
  for (const t of s.stores) L.push(row('store', t.shopId, t.count.completed, kzt(t.revenue), t.units, kzt(t.grossProfit), kzt(t.contribution), pctCell(t.margin), `${t.coverage.complete}/${t.coverage.total}`, kzt(t.expensesAssigned)));
  L.push(row('product', 'sku_or_name', 'name', 'units', 'revenue', 'cogs', 'commission', 'delivery', 'contribution', 'margin_pct', 'profit_known'));
  for (const p of s.products) L.push(row('product', p.key, p.name, p.units, kzt(p.revenue), kzt(p.cogs), kzt(p.commission), kzt(p.delivery), kzt(p.contribution), pctCell(p.margin), p.known ? 'yes' : 'no'));
  return L.join('\r\n') + '\r\n';
}
