/**
 * SaudaPulse — extra analytics cards (local data only, no network, nothing stored):
 *   month-end forecast · payout calendar · hourly heatmap · sales by city · break-even calculator.
 * All maths lives in shared/analytics-core.js; this file only draws.
 */
import { h, clear } from '../shared/utils.js';
import { t, formatMoney, formatNumber, formatPercent } from '../shared/i18n.js';
import { breakEven, hourlyHeatmap, salesByCity, forecastMonthEnd, payoutCalendar } from '../shared/analytics-core.js';

const card = (id, title, sub, ...body) =>
  h('section', { class: 'card', dataset: { block: id } },
    h('div', { class: 'card__header' }, h('h2', { class: 'card__title' }, title), sub ? h('p', { class: 'muted small' }, sub) : null),
    h('div', { class: 'card__body' }, ...body));

const stat = (label, value, sub) => h('div', { class: 'xa-stat' }, h('div', { class: 'muted small' }, label), h('div', { class: 'xa-stat__v' }, value), sub ? h('div', { class: 'muted small' }, sub) : null);
const table = (head, rows, numFrom = 1) =>
  h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
    h('thead', null, h('tr', null, head.map((c, i) => h('th', { scope: 'col', class: i >= numFrom && 'num' }, c)))),
    h('tbody', null, rows.map((r) => h('tr', null, r.map((c, i) => h('td', { class: i >= numFrom && 'num' }, c)))))));

function forecastCard(orders) {
  const f = forecastMonthEnd(orders);
  return card('forecast', t('analytics.fc.title'), t('analytics.fc.sub'),
    f.projected == null
      ? h('p', { class: 'muted' }, t('analytics.fc.notEnough', { days: f.elapsedDays }))
      : h('div', { class: 'xa-stats' },
        stat(t('analytics.fc.mtd'), formatMoney(f.mtd), t('analytics.fc.days', { done: f.elapsedDays, total: f.daysInMonth })),
        stat(t('analytics.fc.daily'), formatMoney(f.dailyAvg)),
        stat(t('analytics.fc.projected'), formatMoney(f.projected), t('analytics.fc.range', { low: formatMoney(f.low), high: formatMoney(f.high) }))));
}

function payoutCard(orders, profit) {
  const p = payoutCalendar(orders, profit);
  return card('payouts', t('analytics.po.title'), t('analytics.po.sub'),
    p.days.length
      ? h('div', null,
        table([t('table.date'), t('analytics.po.orders'), t('analytics.po.amount')], p.days.slice(0, 14).map((d) => [d.date, formatNumber(d.orders), `${d.estimated ? '≈ ' : ''}${formatMoney(d.amount)}`])),
        h('p', { class: 'muted small' }, t('analytics.po.total', { sum: formatMoney(p.total), n: p.orders }), p.estimatedOrders ? ` ${t('analytics.po.estimated', { n: p.estimatedOrders })}` : ''))
      : h('p', { class: 'muted' }, t('analytics.po.empty')));
}

function heatmapCard(orders) {
  const hm = hourlyHeatmap(orders);
  if (!hm.total) return card('heatmap', t('analytics.hm.title'), t('analytics.hm.sub'), h('p', { class: 'muted' }, t('analytics.noData')));
  const rows = hm.orders.map((row, d) =>
    h('tr', null, h('th', { scope: 'row' }, t(`analytics.wd.${d}`)),
      row.map((n, hr) => h('td', {
        class: 'xa-heat__cell', style: { '--heat': hm.maxOrders ? (n / hm.maxOrders).toFixed(2) : '0' },
        title: `${t(`analytics.wd.${d}`)} ${String(hr).padStart(2, '0')}:00 — ${t('analytics.hm.cell', { n, sum: formatMoney(hm.revenue[d][hr]) })}`,
      }, n || ''))));
  return card('heatmap', t('analytics.hm.title'), t('analytics.hm.sub'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'xa-heat', 'aria-label': t('analytics.hm.title') },
      h('thead', null, h('tr', null, h('td'), Array.from({ length: 24 }, (_, i) => h('th', { scope: 'col' }, i)))),
      h('tbody', null, rows))),
    hm.peak ? h('p', { class: 'muted small' }, t('analytics.hm.peak', { day: t(`analytics.wd.${hm.peak.day}`), hour: String(hm.peak.hour).padStart(2, '0'), n: hm.peak.orders })) : null);
}

function cityCard(orders) {
  const c = salesByCity(orders);
  return card('cities', t('analytics.city.title'), t('analytics.city.sub'),
    c.rows.length
      ? table([t('analytics.city.city'), t('analytics.orders'), t('analytics.revenue'), t('analytics.city.share')], c.rows.slice(0, 15).map((r) => [r.city, formatNumber(r.orders), formatMoney(r.revenue), formatPercent(r.share)]), 1)
      : h('p', { class: 'muted' }, t('analytics.city.empty')),
    c.unknown.orders && c.rows.length ? h('p', { class: 'muted small' }, t('analytics.city.unknown', { n: c.unknown.orders, sum: formatMoney(c.unknown.revenue) })) : null);
}

function breakEvenCard() {
  const fields = [['fixedCosts', 'fixed', 100000], ['price', 'price', 10000], ['unitCost', 'cost', 6000], ['commissionPct', 'commission', 10], ['deliveryPerUnit', 'delivery', 0], ['plannedUnits', 'planned', '']];
  const out = h('div', { class: 'xa-stats', 'aria-live': 'polite' });
  const inputs = {};
  const calc = () => {
    const v = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value === '' ? undefined : Number(el.value)]));
    const r = breakEven(v);
    clear(out);
    if (!r) return out.append(h('p', { class: 'muted' }, t('analytics.be.invalid')));
    if (r.units == null) return out.append(h('p', { class: 'badge badge--danger' }, t('analytics.be.never', { cm: formatMoney(r.contributionPerUnit) })));
    out.append(...[stat(t('analytics.be.cm'), formatMoney(r.contributionPerUnit), formatPercent(r.marginPct / 100)), stat(t('analytics.be.units'), formatNumber(r.units)), stat(t('analytics.be.revenue'), formatMoney(r.revenue)),
      r.safetyMarginPct != null ? stat(t('analytics.be.safety'), formatPercent(r.safetyMarginPct / 100)) : null].filter(Boolean));
  };
  const form = h('div', { class: 'xa-form' }, fields.map(([key, label, def]) => {
    const el = h('input', { type: 'number', min: '0', step: 'any', value: String(def), id: `xaBe_${key}`, oninput: calc });
    inputs[key] = el;
    return h('label', { class: 'xa-form__f', for: `xaBe_${key}` }, h('span', { class: 'muted small' }, t(`analytics.be.${label}`)), el);
  }));
  calc();
  return card('breakeven', t('analytics.be.title'), t('analytics.be.sub'), form, out);
}

/**
 * @param {{ orders:any[], rangeOrders:any[], profit:object }} p  `orders` = every loaded order (forecast, payouts),
 *   `rangeOrders` = orders inside the selected period (heatmap, cities)
 */
export function analyticsExtra({ orders, rangeOrders, profit }) {
  return h('div', { class: 'xa' }, h('div', { class: 'grid-2' }, forecastCard(orders), payoutCard(orders, profit)), heatmapCard(rangeOrders), h('div', { class: 'grid-2' }, cityCard(rangeOrders), breakEvenCard()));
}
