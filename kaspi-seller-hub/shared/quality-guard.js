/**
 * SaudaPulse — Quality Index Monitor + Chat Response Guard (pure functions, no chrome.* / network).
 *
 * Goal: warn the seller BEFORE a store leaves Kaspi's «Excellent seller» band
 *   - delivery delays  < 10 %   (LIMITS.delay)
 *   - quality returns  <  2 %   (LIMITS.returns)
 *   - customer chat answered within 2 hours of business time
 * Cancellation rate is shown (no published limit → informational, never alerts).
 *
 * Everything here is an ESTIMATE from the data the extension already holds (order snapshots, chat
 * conversation list). Kaspi's own formula is not public and the API has no delivered-at stamp,
 * so "late" = the handover deadline passed while the order was still waiting (seen at a sync).
 * See FND-110…112 in FINDINGS-REGISTRY.md. No chat text, customer name or order contents are used:
 * only ids, timestamps, unread counters and statuses (Stage 09 rules; nothing here goes to a server).
 */
import { KZ_OFFSET } from './utils.js';

const DAY = 86400000;
const MIN = 60000;

export const LIMITS = Object.freeze({
  delay: 0.1,          // delivery delay rate must stay below
  returns: 0.02,       // quality return rate must stay below
  warnRatio: 0.8,      // warn at 80 % of the limit (8 % / 1.6 %)
  minSample: 20,       // fewer orders in the window → "not enough data", no alerts
  windowDays: 30,
  chatMaxMin: 120,     // 2 hours of business time
  chatWarnMin: 90,     // early warning
  hours: Object.freeze({ start: 9, end: 21 }), // business hours, Kazakhstan time (UTC+5)
});

const EPS = 1e-9;
const DONE_BAD = new Set(['cancelled', 'refused']);

/** Level of a rate against its limit. `den` below minSample → 'nodata'. */
export function levelOf(bad, den, limit, o = {}) {
  const minSample = o.minSample ?? LIMITS.minSample;
  if (limit == null) return 'info';
  if (!(den >= minSample)) return 'nodata';
  const rate = bad / den;
  if (rate >= limit - EPS) return 'breach';                       // EPS: 0.02*0.8 is 0.016000000000000004 in floating point
  if (rate >= limit * (o.warnRatio ?? LIMITS.warnRatio) - EPS) return 'warn';
  return 'ok';
}

/**
 * How many more bad events (each also adding one to the denominator) until the rate reaches the limit.
 * 0 = already at/over. Used for «одна задержка до порога».
 */
export function headroom(bad, den, limit) {
  if (limit == null || !(den > 0) || bad / den >= limit - EPS) return 0;
  // (bad+n)/(den+n) >= limit  ⇔  n >= (limit*den - bad)/(1-limit)
  return Math.max(1, Math.ceil((limit * den - bad) / (1 - limit) - EPS));
}

/**
 * Counts of one store over the rolling window.
 * @param items snapshot order items ({id, kind, status, date, api})
 * @param lateIds Set/array of order ids seen past their handover deadline (see markLate)
 */
export function storeCounts(items, { now = Date.now(), lateIds = [], windowDays = LIMITS.windowDays, isOverdue = () => false } = {}) {
  const from = now - windowDays * DAY;
  const late = lateIds instanceof Set ? lateIds : new Set(lateIds);
  let orders = 0, cancelled = 0, returned = 0, delivered = 0, lateN = 0;
  for (const it of items || []) {
    const ts = it?.date ? new Date(it.date).getTime() : NaN;
    if (!(ts >= from && ts <= now)) continue;
    orders++;
    if (it.kind === 'refusal' || DONE_BAD.has(it.status)) { cancelled++; continue; }
    if (it.kind === 'return' || it.status === 'returned') { returned++; continue; }
    if (it.status === 'delivered') delivered++;
    if (late.has(it.id) || isOverdue(it)) lateN++;
  }
  const shippable = orders - cancelled; // cancelled orders are not delivery attempts
  return { orders, shippable, cancelled, returned, delivered, late: lateN, returnBase: delivered + returned };
}

/** Rates + levels from counts (also used for the multi-store total). */
export function qualityOf(c, o = {}) {
  const rate = (a, b) => (b > 0 ? a / b : null);
  const delay = { bad: c.late, den: c.shippable, rate: rate(c.late, c.shippable), limit: LIMITS.delay, level: levelOf(c.late, c.shippable, LIMITS.delay, o), headroom: headroom(c.late, c.shippable, LIMITS.delay) };
  const returns = { bad: c.returned, den: c.returnBase, rate: rate(c.returned, c.returnBase), limit: LIMITS.returns, level: levelOf(c.returned, c.returnBase, LIMITS.returns, o), headroom: headroom(c.returned, c.returnBase, LIMITS.returns) };
  const cancel = { bad: c.cancelled, den: c.orders, rate: rate(c.cancelled, c.orders), limit: null, level: 'info', headroom: null };
  const order = ['breach', 'warn', 'ok', 'nodata', 'info'];
  const worst = [delay.level, returns.level].sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
  return { delay, returns, cancel, worst, counts: c };
}

/**
 * All enabled stores: per-store quality and a pooled total (sum of counts, NOT an average of rates).
 * @param snapshots {shopId: snapshot}  @param stores {shopId: {enabled, alias, name}}
 * @param lateByShop {shopId: Set|array}  @param isOverdue (item)=>bool
 */
export function aggregateQuality(snapshots, stores, { now = Date.now(), lateByShop = {}, isOverdue } = {}) {
  const per = [];
  const sum = { orders: 0, shippable: 0, cancelled: 0, returned: 0, delivered: 0, late: 0, returnBase: 0 };
  for (const [shopId, snap] of Object.entries(snapshots || {})) {
    const st = stores?.[shopId];
    if (!st?.enabled) continue;
    const c = storeCounts(snap?.sections?.orders?.items, { now, lateIds: lateByShop[shopId] || [], isOverdue });
    for (const k of Object.keys(sum)) sum[k] += c[k];
    per.push({ shopId, name: st.alias || st.name || shopId, ...qualityOf(c) });
  }
  per.sort((a, b) => ['breach', 'warn', 'ok', 'nodata', 'info'].indexOf(a.worst) - ['breach', 'warn', 'ok', 'nodata', 'info'].indexOf(b.worst) || a.name.localeCompare(b.name));
  return { stores: per, total: qualityOf(sum), now };
}

/** Remember orders that were past their handover deadline when a sync saw them; drop entries older than the window. */
export function markLate(prev, items, { now = Date.now(), isOverdue, windowDays = LIMITS.windowDays } = {}) {
  const out = {};
  for (const [id, ts] of Object.entries(prev || {})) if (now - ts < windowDays * DAY) out[id] = ts;
  for (const it of items || []) if (it?.id && !out[it.id] && isOverdue(it)) out[it.id] = now;
  return out;
}

/* ------------------------------ chat guard ------------------------------ */

/** Minutes of business time (Kazakhstan hours) between two moments. Walks per day, ≤ 400 steps. */
export function businessMinutes(from, to, hours = LIMITS.hours) {
  if (!(to > from)) return 0;
  const startMs = hours.start * 3600000, endMs = hours.end * 3600000;
  if (!(endMs > startMs)) return 0;
  let total = 0;
  let day = Math.floor((from + KZ_OFFSET) / DAY) * DAY - KZ_OFFSET; // start of the KZ day containing `from`
  for (let i = 0; i < 400 && day < to; i++, day += DAY) {
    const a = Math.max(from, day + startMs), b = Math.min(to, day + endMs);
    if (b > a) total += b - a;
  }
  return Math.round(total / MIN);
}

/**
 * Unanswered chats: unread by the seller (the customer wrote last) and older than the limit in business time.
 * Only ids, times and counters are read — never the preview or customer name.
 * @param convs {shopId: [{id, time, unread}]}
 * @returns [{shopId, id, minutes, level:'warn'|'overdue'}] sorted worst first
 */
export function chatGuard(convs, { now = Date.now(), hours = LIMITS.hours, firstSeen = {}, maxMin = LIMITS.chatMaxMin, warnMin = LIMITS.chatWarnMin } = {}) {
  const out = [];
  for (const [shopId, list] of Object.entries(convs || {})) {
    for (const c of list || []) {
      if (!(c?.unread > 0)) continue;
      const t = c.time ? new Date(c.time).getTime() : firstSeen[`${shopId}:${c.id}`];
      if (!(t > 0) || t > now) continue;
      const minutes = businessMinutes(t, now, hours);
      if (minutes >= warnMin) out.push({ shopId, id: String(c.id), minutes, level: minutes >= maxMin ? 'overdue' : 'warn' });
    }
  }
  return out.sort((a, b) => b.minutes - a.minutes);
}

/**
 * Alerts not yet sent. `sent` is {key: ts}; returns {alerts, sent} (sent pruned to 3 days).
 * Quality alerts repeat at most once per KZ day per store/metric/level; chat alerts once per conversation/level.
 */
export function planAlerts({ quality, chat = [], sent = {}, now = Date.now(), dayKey }) {
  const next = {};
  for (const [k, ts] of Object.entries(sent)) if (now - ts < 3 * DAY) next[k] = ts;
  const alerts = [];
  const day = dayKey ? dayKey(now) : String(Math.floor(now / DAY));
  for (const s of quality?.stores || []) {
    for (const m of ['delay', 'returns']) {
      const q = s[m];
      if (q.level !== 'warn' && q.level !== 'breach') continue;
      const key = `q:${s.shopId}:${m}:${q.level}:${day}`;
      if (next[key]) continue;
      next[key] = now;
      alerts.push({ type: 'quality', metric: m, level: q.level, shopId: s.shopId, store: s.name, ratePct: Math.round(q.rate * 1000) / 10, limitPct: q.limit * 100, headroom: q.headroom });
    }
  }
  const byShop = new Map();
  for (const c of chat) {
    const key = `c:${c.shopId}:${c.id}:${c.level}`;
    if (next[key]) continue;
    next[key] = now;
    const g = byShop.get(c.shopId + c.level) || { type: 'chat', level: c.level, shopId: c.shopId, count: 0, maxMinutes: 0 };
    g.count++; g.maxMinutes = Math.max(g.maxMinutes, c.minutes);
    byShop.set(c.shopId + c.level, g);
  }
  alerts.push(...byShop.values());
  return { alerts, sent: next };
}
