/**
 * SaudaPulse — analytics core (pure functions, no I/O, no network, no storage).
 *
 *   breakEven          break-even point (units / revenue) for a product
 *   hourlyHeatmap      orders and revenue per weekday × hour (local time)
 *   salesByCity        orders / revenue / share per delivery city
 *   forecastMonthEnd   end-of-month revenue forecast (run-rate)
 *   payoutCalendar     expected Kaspi payouts per calendar day
 *
 * All inputs are OrderItems already held locally (shared/utils.js `orderProfit` shape):
 *   { id, kind, status, date: ISO, amount, city?, entries?: [{sku,quantity,price,total,category}],
 *     api?: { plannedDeliveryDate, deliveryCostForSeller } }
 * Not here by design: ABC / profit ranking (Stage 10), FIFO costing, bank reconciliation.
 * Every function returns `null` for a value it cannot compute — never a guessed number.
 */
import { commissionPct } from './utils.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Kazakhstan has been on a single UTC+5 zone since 2024-03-01. */
export const DEFAULT_TZ_OFFSET_H = 5;
/** Orders that bring no revenue (same set as the dashboard's REVENUE_EXCLUDED). */
export const EXCLUDED_STATUSES = new Set(['cancelled', 'refused', 'returned']);

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round2 = (v) => Math.round(v * 100) / 100;
const countsAsSale = (o) => o && o.kind !== 'return' && o.kind !== 'refusal' && !EXCLUDED_STATUSES.has(o.status) && num(o.amount) != null;

/** Shift an instant so its UTC getters read as local wall-clock time. */
function local(ms, tz) {
  return new Date(ms + tz * HOUR);
}
const toMs = (v) => {
  if (v == null || v === '') return null;
  const ms = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
};
const ymd = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

/* ===================================================================== */
/* 1. Break-even                                                          */
/* ===================================================================== */

/**
 * Break-even for one product: units to sell so that contribution covers fixed costs.
 * contribution/unit = price − unitCost − price·commission% − deliveryPerUnit.
 * @param {{ fixedCosts:number, price:number, unitCost:number, commissionPct?:number, deliveryPerUnit?:number, plannedUnits?:number }} p
 * @returns {{ contributionPerUnit:number, marginPct:number, units:number|null, revenue:number|null, safetyMarginPct:number|null } | null}
 *   `units` is null when the contribution is ≤ 0 (can never break even). null for invalid input.
 */
export function breakEven(p) {
  const fixed = num(p?.fixedCosts);
  const price = num(p?.price);
  const cost = num(p?.unitCost);
  const pct = p?.commissionPct == null ? 0 : num(p.commissionPct);
  const delivery = p?.deliveryPerUnit == null ? 0 : num(p.deliveryPerUnit);
  if (fixed == null || fixed < 0 || price == null || price <= 0 || cost == null || cost < 0 || pct == null || pct < 0 || pct >= 100 || delivery == null || delivery < 0) return null;
  const contribution = round2(price - cost - (price * pct) / 100 - delivery);
  const marginPct = round2((contribution / price) * 100);
  if (contribution <= 0) return { contributionPerUnit: contribution, marginPct, units: null, revenue: null, safetyMarginPct: null };
  const units = Math.max(0, Math.ceil(fixed / contribution - 1e-9)) || 0; // `|| 0` drops -0
  const planned = num(p.plannedUnits);
  const safety = planned != null && planned > 0 ? round2(((planned - units) / planned) * 100) : null;
  return { contributionPerUnit: contribution, marginPct, units, revenue: round2(units * price), safetyMarginPct: safety };
}

/* ===================================================================== */
/* 2. Hourly sales heatmap                                                */
/* ===================================================================== */

/**
 * Orders and revenue per weekday (Mon=0 … Sun=6) × hour (0–23), local time.
 * @returns {{ orders:number[][], revenue:number[][], total:number, maxOrders:number, peak:{ day:number, hour:number, orders:number }|null }}
 */
export function hourlyHeatmap(orders, { tzOffsetHours = DEFAULT_TZ_OFFSET_H } = {}) {
  const grid = () => Array.from({ length: 7 }, () => Array(24).fill(0));
  const cnt = grid();
  const rev = grid();
  let total = 0;
  let maxOrders = 0;
  let peak = null;
  for (const o of orders || []) {
    const ms = toMs(o?.date);
    if (ms == null || !countsAsSale(o)) continue;
    const d = local(ms, tzOffsetHours);
    const day = (d.getUTCDay() + 6) % 7;
    const hour = d.getUTCHours();
    cnt[day][hour] += 1;
    rev[day][hour] = round2(rev[day][hour] + o.amount);
    total += 1;
    if (cnt[day][hour] > maxOrders) {
      maxOrders = cnt[day][hour];
      peak = { day, hour, orders: maxOrders };
    }
  }
  return { orders: cnt, revenue: rev, total, maxOrders, peak };
}

/* ===================================================================== */
/* 3. Sales by city                                                       */
/* ===================================================================== */

/**
 * Orders / revenue / share per city, biggest revenue first. Orders without a city go to
 * `unknown` (reported separately, never merged into a real city).
 * @returns {{ rows:Array<{city:string,orders:number,revenue:number,share:number}>, unknown:{orders:number,revenue:number}, total:{orders:number,revenue:number} }}
 */
export function salesByCity(orders) {
  const map = new Map();
  const unknown = { orders: 0, revenue: 0 };
  const total = { orders: 0, revenue: 0 };
  for (const o of orders || []) {
    if (!countsAsSale(o)) continue;
    total.orders += 1;
    total.revenue += o.amount;
    const city = typeof o.city === 'string' ? o.city.trim().replace(/\s+/g, ' ') : '';
    if (!city) {
      unknown.orders += 1;
      unknown.revenue += o.amount;
      continue;
    }
    const key = city.toLocaleLowerCase('ru');
    const cur = map.get(key) || { city, orders: 0, revenue: 0 };
    cur.orders += 1;
    cur.revenue += o.amount;
    map.set(key, cur);
  }
  const rows = [...map.values()]
    .map((r) => ({ ...r, revenue: round2(r.revenue), share: total.revenue ? r.revenue / total.revenue : 0 }))
    .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || a.city.localeCompare(b.city, 'ru'));
  return { rows, unknown: { orders: unknown.orders, revenue: round2(unknown.revenue) }, total: { orders: total.orders, revenue: round2(total.revenue) } };
}

/* ===================================================================== */
/* 4. End-of-month revenue forecast                                       */
/* ===================================================================== */

/**
 * Run-rate forecast: month-to-date revenue + average daily revenue × remaining days.
 * Average is over the days elapsed (including today, treated as a full day → conservative
 * early in the day). With < `minDays` elapsed days no forecast is given (`projected` = null).
 * @returns {{ monthStart:string, mtd:number, elapsedDays:number, remainingDays:number, daysInMonth:number, dailyAvg:number|null, projected:number|null, low:number|null, high:number|null }}
 *   low/high = projection using the weakest / strongest elapsed day instead of the average.
 */
export function forecastMonthEnd(orders, { now = Date.now(), tzOffsetHours = DEFAULT_TZ_OFFSET_H, minDays = 3 } = {}) {
  const n = local(now, tzOffsetHours);
  const y = n.getUTCFullYear();
  const m = n.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const elapsedDays = n.getUTCDate();
  const remainingDays = daysInMonth - elapsedDays;
  const byDay = new Array(elapsedDays).fill(0);
  let mtd = 0;
  for (const o of orders || []) {
    const ms = toMs(o?.date);
    if (ms == null || !countsAsSale(o)) continue;
    const d = local(ms, tzOffsetHours);
    if (d.getUTCFullYear() !== y || d.getUTCMonth() !== m || d.getUTCDate() > elapsedDays) continue;
    byDay[d.getUTCDate() - 1] += o.amount;
    mtd += o.amount;
  }
  mtd = round2(mtd);
  const base = { monthStart: ymd(new Date(Date.UTC(y, m, 1))), mtd, elapsedDays, remainingDays, daysInMonth, dailyAvg: null, projected: null, low: null, high: null };
  if (elapsedDays < minDays) return base;
  const avg = mtd / elapsedDays;
  return {
    ...base,
    dailyAvg: round2(avg),
    projected: round2(mtd + avg * remainingDays),
    low: round2(mtd + Math.min(...byDay) * remainingDays),
    high: round2(mtd + Math.max(...byDay) * remainingDays),
  };
}

/* ===================================================================== */
/* 5. Payout calendar                                                     */
/* ===================================================================== */

/** Add `n` business days (Mon–Fri) to a local-date key; holidays are not modelled. */
function addBusinessDays(ms, n, tz) {
  let d = local(ms, tz);
  d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  let left = n;
  while (left > 0) {
    d = new Date(d.getTime() + DAY);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d;
}

/**
 * Expected payout per calendar day. Payout of an order = revenue − Kaspi commission − seller's
 * delivery cost (cost of goods is NOT deducted: it is not money Kaspi withholds). It is expected
 * `lagDays` business days after the delivery date (planned delivery date, else order date).
 * The lag is a parameter — Kaspi's real schedule is not in this repo (FND-048).
 * Orders with an unknown commission % fall back to gross revenue and are flagged `estimated`.
 * Already-paid history is not modelled; only orders whose payout date is ≥ today are listed.
 * @param {any[]} orders
 * @param {{ defaultCommission:number|null, byCategory:Record<string,number> }} profitSettings
 * @returns {{ days:Array<{date:string,amount:number,orders:number,estimated:boolean}>, total:number, orders:number, estimatedOrders:number }}
 */
export function payoutCalendar(orders, profitSettings, { now = Date.now(), lagDays = 3, tzOffsetHours = DEFAULT_TZ_OFFSET_H } = {}) {
  const today = ymd(local(now, tzOffsetHours));
  const byDate = new Map();
  let total = 0;
  let count = 0;
  let estimatedOrders = 0;
  for (const o of orders || []) {
    if (!countsAsSale(o) || o.kind !== 'order') continue;
    // not yet handed to the buyer = not payable; delivered/in-flight orders only
    if (!['delivering', 'delivered', 'packed', 'accepted'].includes(o.status)) continue;
    const base = toMs(o.api?.plannedDeliveryDate) ?? toMs(o.date);
    if (base == null) continue;
    let revenue = 0;
    let commission = 0;
    let estimated = false;
    if (o.entries?.length) {
      for (const e of o.entries) {
        const line = num(e.total) ?? (num(e.price) || 0) * (num(e.quantity) || 1);
        revenue += line;
        const pct = commissionPct(e.category, profitSettings);
        if (pct == null) estimated = true;
        else commission += (line * pct) / 100;
      }
    } else {
      revenue = o.amount;
      estimated = true;
    }
    const payout = round2(revenue - commission - (num(o.api?.deliveryCostForSeller) || 0));
    const date = ymd(addBusinessDays(base, lagDays, tzOffsetHours));
    if (date < today) continue;
    const cur = byDate.get(date) || { date, amount: 0, orders: 0, estimated: false };
    cur.amount = round2(cur.amount + payout);
    cur.orders += 1;
    cur.estimated = cur.estimated || estimated;
    byDate.set(date, cur);
    total += payout;
    count += 1;
    if (estimated) estimatedOrders += 1;
  }
  return { days: [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), total: round2(total), orders: count, estimatedOrders };
}
