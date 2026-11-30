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
 * Trade-operations tools (Task 22): `abcAnalysis` (Stage 10, unchanged) powers the assortment ABC tool through `runAbc` below; the barcode/QR/tag/Excel tools are
 * `kind: 'app'` (no formula, their logic lives in trade-*.js and their DOM in trade-page.js) and the procurement calculator is a normal compute tool.
 *
 * A tool = { id, slug, kind?, fields[], compute(values) → { ok, rows[] | reason }, source{ updated }, fees? }.
 * Tools hold no UI text: labels are i18n keys, so RU and KZ share one definition.
 * Marketplace fee rates are NEVER embedded (D-046/D-047): the seller types them. `fees:'user'` makes the
 * citation footer say so.
 */
import { breakEven, marginMarkup, priceForMargin, priceForMarkup, roi, workingCapital, inventoryTurnover, compoundForecast, kzMsmeTax, KZ_TAX_RULES } from '../../shared/analytics-core.js';
import { orderFinance, toMinor, fromMinor, toBp, applyBp, ratio, abcAnalysis } from '../../shared/finance.js';
import { parseNumber } from './i18n.js';

/** Input fields: min/max are validated here so every tool gets the same error handling. */
const field = (name, unit, o = {}) => ({ name, unit, required: true, min: 0, ...o });
const opt = (name, unit, o = {}) => field(name, unit, { required: false, ...o });
const PCT = { max: 100 };
const UPDATED = '2026-11-29';

const r2 = (n) => Math.round(n * 100) / 100;
const pctOf = (a, b) => { const q = ratio(a, b); return q == null ? null : r2(q * 100); };
const kzt = (key, minor, extra = {}) => ({ key, unit: 'kzt', value: fromMinor(minor), ...extra });

/* ------------------------------------------------------------------ trade operations (Task 22) ------------------------------------------------------------------ */

const round6 = (n) => Math.round(n * 1e6) / 1e6;
/** Stage 10 shares are ratios rounded to 6 decimals (parts per million); show them as percent with 2 decimals, half-up on the integer, no float drift. */
const ppmToPct = (ratio6) => Math.round(Math.round(ratio6 * 1e6) / 100) / 100;

/**
 * Purchase plan. target stock = daily sales × (lead time + cover days + safety days); order = target − stock − in transit (never negative,
 * whole units, raised to the supplier's minimum order and then to a whole number of packs). Money in integer tiyn.
 * @returns {{target:number, reorderPoint:number, available:number, need:number, order:number, packs:number|null, daysOfStock:number|null, belowReorder:boolean, cost:number|null}|null}
 */
export function procurementPlan(v) {
  const daily = v.dailySales, lead = v.leadTimeDays ?? 0, cover = v.coverDays, safety = v.safetyDays ?? 0;
  if (![daily, cover].every(Number.isFinite) || daily < 0 || cover < 1) return null;
  const stock = v.stock ?? 0, transit = v.inTransit ?? 0;
  const target = round6(daily * (lead + cover + safety));
  const reorderPoint = round6(daily * (lead + safety));
  const available = stock + transit;
  const need = Math.max(0, Math.ceil(round6(target - available)));
  let order = need;
  if (order > 0 && v.moq) order = Math.max(order, v.moq);
  if (order > 0 && v.packSize > 1) order = Math.ceil(order / v.packSize) * v.packSize;
  return {
    target, reorderPoint, available, need, order,
    packs: v.packSize > 1 ? order / v.packSize : null,
    daysOfStock: daily > 0 ? r2(stock / daily) : null,
    belowReorder: available <= reorderPoint,
    cost: v.unitCost != null ? toMinor(v.unitCost) * order : null,
  };
}

/**
 * ABC analysis of a seller's own list through Stage 10 `abcAnalysis` (NOT re-implemented: sorting, cumulative share and the 80 % / 95 % class
 * boundaries are the engine's). Only the unit conversion happens here: tenge → integer tiyn in, tenge and percent out.
 * @param {{key:string,name:string,revenue:number,profit?:number}[]} items  @param {'revenue'|'contribution'} metric
 */
export function runAbc(items, metric = 'revenue') {
  const products = items.map((i) => ({ key: i.key, name: i.name, revenue: toMinor(i.revenue), contribution: i.profit == null ? null : toMinor(i.profit) }));
  const r = abcAnalysis(products, metric);
  const counts = { A: 0, B: 0, C: 0 }, sums = { A: 0, B: 0, C: 0 };
  const rows = r.rows.map((x) => {
    counts[x.class]++; sums[x.class] += x.value;
    return { key: x.key, name: x.name, value: fromMinor(x.value), sharePct: ppmToPct(x.share), cumulativePct: ppmToPct(x.cumulative), class: x.class };
  });
  return { metric, total: fromMinor(r.total), excluded: r.excluded, rows, counts, shareByClass: { A: pctOf(sums.A, r.total), B: pctOf(sums.B, r.total), C: pctOf(sums.C, r.total) } };
}

const appTool = (id, slug) => Object.freeze({ id, slug, kind: 'app', fields: [], compute: null, source: { updated: UPDATED } });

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
  /* ------------------------------------------------------------------ Task 21B: finance calculators ------------------------------------------------------------------ */
  Object.freeze({
    id: 'marginCalc', slug: 'margin',
    fields: [field('price', 'kzt', { min: 0.01 }), field('unitCost', 'kzt'), opt('targetMarginPct', 'pct', { max: 99.99 })],
    compute(v) {
      const m = marginMarkup(toMinor(v.price), toMinor(v.unitCost));
      if (!m) return { ok: false, reason: 'invalid' };
      const rows = [{ key: 'marginPct', unit: 'pct', value: m.marginPct, primary: true }, kzt('profit', m.profit)];
      if (m.markupPct != null) rows.push({ key: 'markupPct', unit: 'pct', value: m.markupPct });
      if (v.targetMarginPct != null) { const p = priceForMargin(toMinor(v.unitCost), v.targetMarginPct); if (p != null) rows.push(kzt('targetPrice', p)); }
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'markupCalc', slug: 'markup',
    fields: [field('unitCost', 'kzt', { min: 0.01 }), field('markupPct', 'pct', { max: 100000 })],
    compute(v) {
      const price = priceForMarkup(toMinor(v.unitCost), v.markupPct);
      const m = price == null ? null : marginMarkup(price, toMinor(v.unitCost));
      if (!m) return { ok: false, reason: 'invalid' };
      return { ok: true, rows: [kzt('price', price, { primary: true }), kzt('profit', m.profit), { key: 'marginPct', unit: 'pct', value: m.marginPct }] };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'roiCalc', slug: 'roi',
    fields: [field('investment', 'kzt', { min: 0.01 }), field('income', 'kzt'), opt('months', 'qty', { min: 1, int: true })],
    compute(v) {
      const r = roi(toMinor(v.investment), toMinor(v.income), v.months ?? null);
      if (!r) return { ok: false, reason: 'invalid' };
      const rows = [{ key: 'roiPct', unit: 'pct', value: r.roiPct, primary: true }, kzt('netGain', r.netGain), { key: 'multiple', unit: 'x', value: r.multiple }];
      if (r.annualizedPct != null) rows.push({ key: 'annualizedPct', unit: 'pct', value: r.annualizedPct });
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'kzTax', slug: 'kz-tax-load',
    fields: [field('annualRevenue', 'kzt', { min: 0.01 }), opt('expenses', 'kzt'), opt('simplifiedRatePct', 'pct', { min: 2, max: 6 }), opt('generalRatePct', 'pct', PCT)],
    compute(v) {
      const r = kzMsmeTax({ revenue: toMinor(v.annualRevenue), expenses: toMinor(v.expenses ?? 0), simplifiedRatePct: v.simplifiedRatePct ?? KZ_TAX_RULES.simplifiedRatePct, generalRatePct: v.generalRatePct ?? KZ_TAX_RULES.generalRatePct });
      if (!r) return { ok: false, reason: 'invalid' };
      const rows = [
        { key: 'cheaper', unit: 'i18n', value: `shell.regime.${r.cheaper}`, primary: true },
        kzt('simplifiedTax', r.simplifiedTax), { key: 'simplifiedLoadPct', unit: 'pct', value: r.simplifiedLoadPct },
        kzt('generalTax', r.generalTax), { key: 'generalLoadPct', unit: 'pct', value: r.generalLoadPct },
        kzt('vatThreshold', r.vatThreshold), { key: 'vatRequired', unit: 'i18n', value: r.vatRequired ? 'shell.yes' : 'shell.no' },
      ];
      return r.simplifiedAllowed ? { ok: true, rows } : { ok: true, never: true, rows };
    },
    source: { updated: UPDATED, rules: KZ_TAX_RULES.effective },
  }),
  Object.freeze({
    id: 'workingCapital', slug: 'working-capital',
    fields: [opt('cash', 'kzt'), opt('receivables', 'kzt'), opt('inventory', 'kzt'), opt('payables', 'kzt'), opt('shortDebt', 'kzt')],
    compute(v) {
      const w = workingCapital({ cash: toMinor(v.cash ?? 0), receivables: toMinor(v.receivables ?? 0), inventory: toMinor(v.inventory ?? 0), payables: toMinor(v.payables ?? 0), shortDebt: toMinor(v.shortDebt ?? 0) });
      if (!w) return { ok: false, reason: 'invalid' };
      const rows = [kzt('workingCapital', w.workingCapital, { primary: true }), kzt('assets', w.assets), kzt('liabilities', w.liabilities)];
      if (w.currentRatio != null) rows.push({ key: 'currentRatio', unit: 'x', value: w.currentRatio }, { key: 'quickRatio', unit: 'x', value: w.quickRatio });
      return w.workingCapital < 0 ? { ok: true, never: true, rows } : { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'inventoryTurnover', slug: 'inventory-turnover',
    fields: [field('cogs', 'kzt'), field('openingInventory', 'kzt'), field('closingInventory', 'kzt'), opt('periodDays', 'qty', { min: 1, max: 3660, int: true })],
    compute(v) {
      const r = inventoryTurnover({ cogs: toMinor(v.cogs), openingInventory: toMinor(v.openingInventory), closingInventory: toMinor(v.closingInventory), periodDays: v.periodDays ?? 365 });
      if (!r) return { ok: false, reason: 'invalid' };
      const rows = [];
      if (r.turnover != null) rows.push({ key: 'turnover', unit: 'x', value: r.turnover, primary: true });
      if (r.days != null) rows.push({ key: 'days', unit: 'qty', value: r.days });
      rows.push(kzt('avgInventory', r.avgInventory));
      return r.turnover == null || r.days == null ? { ok: true, never: true, rows } : { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'revenueForecast', slug: 'revenue-forecast',
    fields: [field('baseRevenue', 'kzt', { min: 0.01 }), field('growthPct', 'pct', { min: -99.99, max: 1000 }), field('periods', 'qty', { min: 1, max: 120, int: true })],
    compute(v) {
      const f = compoundForecast(toMinor(v.baseRevenue), v.growthPct, v.periods);
      if (!f) return { ok: false, reason: 'invalid' };
      return { ok: true, rows: [kzt('finalRevenue', f.final, { primary: true }), kzt('totalRevenue', f.total), { key: 'totalGrowthPct', unit: 'pct', value: f.growthPct }] };
    },
    source: { updated: UPDATED },
  }),
  Object.freeze({
    id: 'profitPlan', slug: 'profit-planning',
    fields: [field('targetProfit', 'kzt'), field('fixedCosts', 'kzt'), field('price', 'kzt', { min: 0.01 }), field('unitCost', 'kzt'), opt('commissionPct', 'pct', { max: 99.99 }), opt('deliveryPerUnit', 'kzt'), opt('taxPct', 'pct', { max: 99.99 })],
    compute(v) {
      // Stage 17 `breakEven` is the only formula: target profit is just extra fixed cost to cover; tax is a % of price like the commission.
      const base = { price: v.price, unitCost: v.unitCost, commissionPct: (v.commissionPct ?? 0) + (v.taxPct ?? 0), deliveryPerUnit: v.deliveryPerUnit ?? 0 };
      const plan = breakEven({ ...base, fixedCosts: fromMinor(toMinor(v.fixedCosts) + toMinor(v.targetProfit)) });
      const be = breakEven({ ...base, fixedCosts: v.fixedCosts });
      if (!plan || !be) return { ok: false, reason: 'invalid' };
      if (plan.units == null) return { ok: true, never: true, rows: [{ key: 'contribution', unit: 'kzt', value: plan.contributionPerUnit }, { key: 'marginPct', unit: 'pct', value: plan.marginPct }] };
      return { ok: true, rows: [
        { key: 'unitsForTarget', unit: 'qty', value: plan.units, primary: true }, { key: 'revenueForTarget', unit: 'kzt', value: plan.revenue },
        { key: 'breakEvenUnits', unit: 'qty', value: be.units }, { key: 'contribution', unit: 'kzt', value: plan.contributionPerUnit }, { key: 'marginPct', unit: 'pct', value: plan.marginPct },
      ] };
    },
    source: { updated: UPDATED },
  }),
  // ---- Task 22: trade operations ----
  appTool('barcodeGen', 'barcode-generator'),
  appTool('priceTag', 'price-tag-generator'),
  appTool('qrGen', 'qr-generator'),
  appTool('nktHelper', 'nkt-helper'),
  appTool('excelCheck', 'excel-validator'),
  appTool('dedupe', 'duplicate-remover'),
  Object.freeze({
    id: 'procurement', slug: 'procurement-calculator',
    fields: [field('dailySales', 'qty'), opt('leadTimeDays', 'qty', { max: 365, int: true }), field('coverDays', 'qty', { min: 1, max: 365, int: true }), opt('safetyDays', 'qty', { max: 365, int: true }), opt('stock', 'qty', { int: true }), opt('inTransit', 'qty', { int: true }), opt('packSize', 'qty', { min: 1, max: 100000, int: true }), opt('moq', 'qty', { min: 1, max: 1000000, int: true }), opt('unitCost', 'kzt')],
    compute(v) {
      const p = procurementPlan(v);
      if (!p) return { ok: false, reason: 'invalid' };
      const rows = [{ key: 'order', unit: 'qty', value: p.order, primary: true }];
      if (p.packs != null) rows.push({ key: 'packs', unit: 'qty', value: p.packs });
      if (p.cost != null) rows.push(kzt('orderCost', p.cost));
      rows.push({ key: 'target', unit: 'qty', value: p.target }, { key: 'reorderPoint', unit: 'qty', value: p.reorderPoint }, { key: 'available', unit: 'qty', value: p.available });
      if (p.daysOfStock != null) rows.push({ key: 'daysOfStock', unit: 'qty', value: p.daysOfStock });
      rows.push({ key: 'belowReorder', unit: 'i18n', value: p.belowReorder ? 'shell.yes' : 'shell.no' });
      return { ok: true, rows };
    },
    source: { updated: UPDATED },
  }),
  appTool('warehouseTpl', 'warehouse-template'),
  appTool('expenseTpl', 'expense-template'),
  appTool('abcTool', 'assortment-abc'),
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
