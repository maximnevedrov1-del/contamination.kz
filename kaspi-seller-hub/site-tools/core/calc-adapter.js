/**
 * SaudaPulse Tools — adapter between public tool pages and the shared calculation core.
 *
 * The ONLY file in site-tools that imports from shared/. Allowed targets (pure computation,
 * no storage): analytics-core.js (Stage 17 break-even), finance.js (Stage 10 integer-tiyn money,
 * `orderFinance`) and utils.js. Enforced by tools/check-tools-isolation.mjs. The build rewrites
 * '../../shared/' → '../_shared/'.
 *
 * Profit/commission/break-even are NOT re-implemented here: every profit-type tool builds one
 * synthetic delivered order and asks Stage 10 `orderFinance` for revenue, cost, commission and
 * delivery; break-even-type tools call Stage 17 `breakEven`. This file only adds what those do not
 * cover (tax, acquiring, storage, inverse price, discount, ads, comparison, preorder) — in the same
 * integer-tiyn arithmetic (`toMinor`/`applyBp`).
 *
 * A tool = { id, slug, kind?, fields[], compute(values) → { ok, rows[] | reason }, source{ updated }, fees? }.
 * Tools hold no UI text: labels are i18n keys, so RU and KZ share one definition.
 * Marketplace fee rates are NEVER embedded (D-046/D-047): the seller types them. `fees:'user'` makes the
 * citation footer say so.
 */
import { breakEven } from '../../shared/analytics-core.js';
import { orderFinance, toMinor, fromMinor, toBp, applyBp, ratio } from '../../shared/finance.js';
import { parseNumber } from './i18n.js';

/** Input fields: min/max are validated here so every tool gets the same error handling. */
const field = (name, unit, o = {}) => ({ name, unit, required: true, min: 0, ...o });
const opt = (name, unit, o = {}) => field(name, unit, { required: false, ...o });
const PCT = { max: 100 };
const UPDATED = '2026-11-29';

const r2 = (n) => Math.round(n * 100) / 100;
const pctOf = (a, b) => { const q = ratio(a, b); return q == null ? null : r2(q * 100); };
const kzt = (key, minor, extra = {}) => ({ key, unit: 'kzt', value: fromMinor(minor), ...extra });

/* ------------------------------------------------------------------ unit economics (Stage 10) ------------------------------------------------------------------ */

/**
 * Economics of selling `qty` units, in integer tiyn. Revenue, cost of goods, commission and the seller's delivery come from
 * Stage 10 `orderFinance` (one synthetic delivered order); tax / acquiring / storage / other are added with the same `applyBp`.
 * @returns {{rev,cogs,commission,delivery,tax,acq,other,profit,qty}|null}
 */
export function econ(v) {
  const qty = v.qty ?? 1;
  const delivery = v.deliveryPerUnit ?? v.logisticsPerUnit ?? 0;
  const total = v.price * qty;
  const f = orderFinance(
    { id: 'calc', kind: 'order', status: 'delivered', amount: total, entries: [{ sku: 'x', name: 'x', price: v.price, quantity: qty, total }], api: { deliveryCostForSeller: delivery * qty } },
    { costs: { x: v.unitCost }, profit: { defaultCommission: v.commissionPct ?? 0 } },
  );
  if (!f.complete) return null;
  const tax = applyBp(f.revenue, toBp(v.taxPct ?? 0));
  const acq = applyBp(f.revenue, toBp(v.acquiringPct ?? 0));
  const other = toMinor((v.storagePerUnit ?? 0) + (v.otherPerUnit ?? 0)) * qty;
  const profit = f.revenue - f.cogs - f.commission - f.delivery - tax - acq - other;
  return { rev: f.revenue, cogs: f.cogs, commission: f.commission, delivery: f.delivery, tax, acq, other, profit, qty };
}

/** Result rows shared by the profit tools. */
function profitRows(e) {
  const rows = [
    kzt('profit', e.profit, { primary: true }),
    kzt('profitPerUnit', Math.round(e.profit / e.qty)),
    kzt('revenue', e.rev),
    kzt('commission', e.commission),
  ];
  const m = pctOf(e.profit, e.rev); if (m != null) rows.push({ key: 'marginPct', unit: 'pct', value: m });
  const roi = pctOf(e.profit, e.cogs); if (roi != null) rows.push({ key: 'roiPct', unit: 'pct', value: roi });
  return rows;
}

function profitCompute(v) {
  const e = econ(v);
  return e ? { ok: true, rows: profitRows(e) } : { ok: false, reason: 'invalid' };
}

/** Smallest whole-tenge price whose Stage 10 profit per unit ≥ targetProfit AND margin ≥ targetMarginPct; null when no price can reach it. */
export function priceFor(v, { targetProfit = 0, targetMarginPct = 0 } = {}) {
  const den = 1 - ((v.commissionPct ?? 0) + (v.taxPct ?? 0) + (v.acquiringPct ?? 0) + targetMarginPct) / 100;
  if (den <= 0) return null;
  const fixed = v.unitCost + (v.deliveryPerUnit ?? v.logisticsPerUnit ?? 0) + (v.storagePerUnit ?? 0) + (v.otherPerUnit ?? 0) + targetProfit;
  // The closed form ignores Stage 10's per-line rounding to the tiyn, which can let a price a tenge or two lower qualify: start below it and climb.
  let price = Math.max(1, Math.ceil(fixed / den - 1e-9) - 3);
  const needBp = toBp(targetMarginPct) ?? 0;
  for (let i = 0; i < 400; i++, price++) {
    const e = econ({ ...v, price, qty: 1 });
    if (e && e.profit >= toMinor(targetProfit) && e.profit * 10000 >= needBp * e.rev) return { price, e };
  }
  return null;
}

/* ------------------------------------------------------------------ fields ------------------------------------------------------------------ */
const PROFIT_COMMON = [field('price', 'kzt', { min: 0.01 }), opt('qty', 'qty', { min: 1, int: true }), field('unitCost', 'kzt'), field('commissionPct', 'pct', { max: 99.99 })];
const TAIL = [opt('taxPct', 'pct', { max: 99.99 }), opt('otherPerUnit', 'kzt')];

const MPS = ['kaspi', 'wb', 'ozon'];

export const TOOLS = Object.freeze([
  Object.freeze({
    id: 'kaspiProfit', slug: 'kaspi-profit', fees: 'user',
    fields: [...PROFIT_COMMON, opt('deliveryPerUnit', 'kzt'), ...TAIL],
    compute: profitCompute, source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'wbProfit', slug: 'wb-profit', fees: 'user',
    fields: [...PROFIT_COMMON, opt('logisticsPerUnit', 'kzt'), opt('storagePerUnit', 'kzt'), opt('acquiringPct', 'pct', { max: 99.99 }), ...TAIL],
    compute: profitCompute, source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'ozonProfit', slug: 'ozon-profit', fees: 'user',
    fields: [...PROFIT_COMMON, opt('logisticsPerUnit', 'kzt'), opt('storagePerUnit', 'kzt'), opt('acquiringPct', 'pct', { max: 99.99 }), ...TAIL],
    compute: profitCompute, source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'commission', slug: 'commission', fees: 'user',
    fields: [field('price', 'kzt', { min: 0.01 }), field('commissionPct', 'pct', PCT), opt('extraPct', 'pct', PCT), opt('fixedFee', 'kzt')],
    compute(v) {
      const price = toMinor(v.price);
      const com = applyBp(price, toBp(v.commissionPct));
      const extra = applyBp(price, toBp(v.extraPct ?? 0));
      const fixed = toMinor(v.fixedFee ?? 0);
      const total = com + extra + fixed;
      return { ok: true, rows: [
        kzt('payout', price - total, { primary: true }), kzt('commissionAmount', com), kzt('extraAmount', extra), kzt('fixedAmount', fixed), kzt('totalFees', total),
        { key: 'effectivePct', unit: 'pct', value: pctOf(total, price) },
      ] };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'delivery', slug: 'delivery', fees: 'user',
    fields: [field('baseCost', 'kzt'), opt('sellerSharePct', 'pct', PCT), opt('unitsPerShipment', 'qty', { min: 1, int: true }), opt('returnRatePct', 'pct', PCT), opt('returnCost', 'kzt'), opt('price', 'kzt', { min: 0.01 })],
    compute(v) {
      const perShipment = applyBp(toMinor(v.baseCost), toBp(v.sellerSharePct ?? 100)) + applyBp(toMinor(v.returnCost ?? 0), toBp(v.returnRatePct ?? 0));
      const units = v.unitsPerShipment ?? 1;
      const perUnit = Math.round(perShipment / units);
      const rows = [kzt('perUnit', perUnit, { primary: true }), kzt('perShipment', perShipment)];
      if (v.price != null) rows.push({ key: 'pctOfPrice', unit: 'pct', value: pctOf(perUnit, toMinor(v.price)) });
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'minPrice', slug: 'min-price', fees: 'user',
    fields: [field('unitCost', 'kzt'), field('commissionPct', 'pct', { max: 99.99 }), opt('deliveryPerUnit', 'kzt'), opt('acquiringPct', 'pct', { max: 99.99 }), ...TAIL, opt('targetMarginPct', 'pct', { max: 99.99 }), opt('targetProfit', 'kzt')],
    compute(v) {
      const target = priceFor(v, { targetProfit: v.targetProfit ?? 0, targetMarginPct: v.targetMarginPct ?? 0 });
      if (!target) return { ok: true, never: true, rows: [] };
      const zero = priceFor(v);
      const rows = [{ key: 'minPrice', unit: 'kzt', value: target.price, primary: true }];
      if (zero) rows.push({ key: 'breakEvenPrice', unit: 'kzt', value: zero.price });
      rows.push(kzt('profitPerUnit', target.e.profit), { key: 'marginPct', unit: 'pct', value: pctOf(target.e.profit, target.e.rev) });
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'discount', slug: 'discount', fees: 'user',
    fields: [field('price', 'kzt', { min: 0.01 }), field('discountPct', 'pct', { max: 99.99 }), field('unitCost', 'kzt'), field('commissionPct', 'pct', { max: 99.99 }), opt('deliveryPerUnit', 'kzt'), ...TAIL, opt('currentUnits', 'qty', { min: 1, int: true })],
    compute(v) {
      const p0 = toMinor(v.price);
      const p1 = p0 - applyBp(p0, toBp(v.discountPct));
      const newPrice = fromMinor(p1);
      const before = econ({ ...v, qty: 1 });
      const after = newPrice > 0 ? econ({ ...v, price: newPrice, qty: 1 }) : null;
      if (!before || !after) return { ok: false, reason: 'invalid' };
      const be = priceFor(v);
      const maxDisc = be && be.price < v.price ? Math.floor((1 - be.price / v.price) * 10000) / 100 : 0;
      const rows = [
        { key: 'newPrice', unit: 'kzt', value: newPrice, primary: true }, kzt('profitBefore', before.profit), kzt('profitAfter', after.profit),
        { key: 'marginAfterPct', unit: 'pct', value: pctOf(after.profit, after.rev) }, { key: 'maxDiscountPct', unit: 'pct', value: maxDisc },
      ];
      if (after.profit <= 0) return { ok: true, never: true, rows };
      if (before.profit > 0) {
        rows.push({ key: 'volumeIncreasePct', unit: 'pct', value: r2((before.profit / after.profit - 1) * 100) });
        if (v.currentUnits != null) rows.push({ key: 'unitsNeeded', unit: 'qty', value: Math.ceil((v.currentUnits * before.profit) / after.profit - 1e-9) });
      }
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'pdfMerger', slug: 'pdf-merger', kind: 'pdf', fields: [], compute: null, source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'adRoas', slug: 'ad-roas-acos',
    fields: [field('adSpend', 'kzt', { min: 0.01 }), field('adRevenue', 'kzt'), opt('adOrders', 'qty', { min: 1, int: true }), opt('marginPct', 'pct', { max: 99.99 })],
    compute(v) {
      const spend = toMinor(v.adSpend), rev = toMinor(v.adRevenue);
      const roas = r2(rev / spend);
      const rows = [{ key: 'roas', unit: 'x', value: roas, primary: true }];
      if (rev === 0) return { ok: true, never: true, rows };
      rows.push({ key: 'acos', unit: 'pct', value: pctOf(spend, rev) });
      if (v.adOrders != null) rows.push(kzt('cpo', Math.round(spend / v.adOrders)));
      if (v.marginPct != null && v.marginPct > 0) {
        rows.push({ key: 'breakEvenAcos', unit: 'pct', value: v.marginPct }, { key: 'breakEvenRoas', unit: 'x', value: r2(100 / v.marginPct) },
          kzt('profitAfterAds', applyBp(rev, toBp(v.marginPct)) - spend));
      }
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'breakEven', slug: 'break-even',
    fields: [
      field('fixedCosts', 'kzt'),
      field('price', 'kzt', { min: 0.01 }),
      field('unitCost', 'kzt'),
      field('commissionPct', 'pct', { max: 99.99, required: false }),
      field('deliveryPerUnit', 'kzt', { required: false }),
      field('plannedUnits', 'qty', { required: false }),
    ],
    compute(v) {
      const r = breakEven(v);
      if (!r) return { ok: false, reason: 'invalid' };
      if (r.units == null) return { ok: true, never: true, rows: [
        { key: 'contributionPerUnit', unit: 'kzt', value: r.contributionPerUnit },
        { key: 'marginPct', unit: 'pct', value: r.marginPct },
      ] };
      const rows = [
        { key: 'units', unit: 'qty', value: r.units, primary: true },
        { key: 'revenue', unit: 'kzt', value: r.revenue },
        { key: 'contributionPerUnit', unit: 'kzt', value: r.contributionPerUnit },
        { key: 'marginPct', unit: 'pct', value: r.marginPct },
      ];
      if (r.safetyMarginPct != null) rows.push({ key: 'safetyMarginPct', unit: 'pct', value: r.safetyMarginPct });
      return { ok: true, rows };
    },
    // Citation shown in the footer. `updated` = date the formula/reference was last checked.
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'compare', slug: 'marketplace-compare', fees: 'user',
    fields: [
      field('unitCost', 'kzt'), opt('taxPct', 'pct', { max: 99.99 }), opt('otherPerUnit', 'kzt'),
      ...MPS.flatMap((m) => [opt(`${m}Price`, 'kzt', { min: 0.01 }), opt(`${m}CommissionPct`, 'pct', { max: 99.99 }), opt(`${m}Delivery`, 'kzt')]),
    ],
    compute(v) {
      const res = [];
      for (const m of MPS) {
        if (v[`${m}Price`] == null) continue;
        const e = econ({ price: v[`${m}Price`], unitCost: v.unitCost, commissionPct: v[`${m}CommissionPct`], deliveryPerUnit: v[`${m}Delivery`], taxPct: v.taxPct, otherPerUnit: v.otherPerUnit, qty: 1 });
        if (!e) return { ok: false, reason: 'invalid' };
        res.push({ m, e });
      }
      if (res.length < 2) return { ok: false, reason: 'invalid' };
      const best = res.reduce((a, b) => (b.e.profit > a.e.profit ? b : a));
      const rows = [{ key: 'best', unit: 'mp', value: best.m, primary: true }];
      for (const { m, e } of res) rows.push(kzt(`profit_${m}`, e.profit), { key: `margin_${m}`, unit: 'pct', value: pctOf(e.profit, e.rev) });
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'preorder', slug: 'preorder', fees: 'user',
    fields: [
      field('units', 'qty', { min: 1, int: true }), field('unitCost', 'kzt'), opt('prepayPct', 'pct', PCT), opt('shippingTotal', 'kzt'), opt('otherTotal', 'kzt'),
      field('price', 'kzt', { min: 0.01 }), field('commissionPct', 'pct', { max: 99.99 }), opt('deliveryPerUnit', 'kzt'), opt('taxPct', 'pct', { max: 99.99 }), opt('sellThroughPct', 'pct', PCT),
    ],
    compute(v) {
      const cost = toMinor(v.unitCost);
      const goods = cost * v.units;
      const capital = goods + toMinor(v.shippingTotal ?? 0) + toMinor(v.otherTotal ?? 0);
      const landed = Math.round(capital / v.units);
      const e = econ({ ...v, unitCost: fromMinor(landed), qty: 1 });
      if (!e) return { ok: false, reason: 'invalid' };
      const sold = Math.floor((v.units * (v.sellThroughPct ?? 100)) / 100 + 1e-9);
      const total = sold * e.profit - (v.units - sold) * landed;
      const rows = [kzt('totalProfit', total, { primary: true }), kzt('landedCost', landed), kzt('capital', capital)];
      if (v.prepayPct != null) rows.push(kzt('prepay', applyBp(goods, toBp(v.prepayPct))));
      rows.push(kzt('profitPerUnit', e.profit), { key: 'roiPct', unit: 'pct', value: pctOf(total, capital) }, { key: 'soldUnits', unit: 'qty', value: sold });
      // Stage 17 break-even: units to sell so the whole purchase (all landed cost) is paid back; tax is a % of price like the commission.
      const be = breakEven({ fixedCosts: fromMinor(capital), price: v.price, unitCost: 0, commissionPct: v.commissionPct + (v.taxPct ?? 0), deliveryPerUnit: v.deliveryPerUnit ?? 0 });
      if (be && be.units != null) rows.push({ key: 'breakEvenUnits', unit: 'qty', value: be.units });
      else return { ok: true, never: true, rows };
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
]);

export const toolBySlug = (slug) => TOOLS.find((t) => t.slug === slug) || null;

/** Parse + validate raw form strings, then compute. Never throws. */
export function runTool(tool, raw = {}) {
  if (!tool.compute) return { ok: false, reason: 'invalid' };
  const values = {};
  for (const f of tool.fields) {
    const n = parseNumber(raw[f.name]);
    if (n == null) {
      if (f.required) return { ok: false, reason: 'invalid' };
      continue;
    }
    if (!Number.isFinite(n) || n < f.min || (f.max != null && n > f.max) || (f.int && !Number.isInteger(n))) return { ok: false, reason: 'invalid' };
    values[f.name] = n;
  }
  try {
    return tool.compute(values);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}
