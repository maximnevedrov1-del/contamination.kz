/**
 * SaudaPulse — the "Finance" block of the Analytics screen (Stage 10). Draws what shared/finance.js computed; computes nothing itself.
 * Everything runs and stays on this device. Estimated numbers are labelled as such, and a number that cannot be known is shown
 * as «—» with the reason, never as 0.
 */
import { h } from '../shared/utils.js';
import { fromMinor, ratio } from '../shared/finance.js';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param {object} o
 * @param {(k:string, v?:object)=>string} o.t
 * @param {object} o.sum        summarize() of the period
 * @param {object|null} o.prev  summarize() of the previous period (or null)
 * @param {object} o.cmp        comparePeriods(sum, prev) (or null)
 * @param {object} o.abcRev     abcAnalysis(products, 'revenue')
 * @param {object} o.abcProfit  abcAnalysis(products, 'contribution')
 * @param {object} o.rank       rankProducts(products)
 * @param {object} o.fin        { expenses, taxPct, tz }  (shared/finance-store.js)
 * @param {{defaultDelivery:number|null}} o.profitSettings
 * @param {{formatMoney:Function, formatPercent:Function, formatNumber:Function, storeName:(id:string)=>string, stores:Array<{id:string,name:string}>}} o.fmt
 * @param {{saveFinance:(v:object)=>void, saveProfit:(patch:object)=>void, exportCsv:()=>void, today:string}} o.actions
 */
export function financeSection({ t, sum, prev, cmp, abcRev, abcProfit, rank, fin, profitSettings, fmt, actions }) {
  const money = (m) => (m == null ? '—' : fmt.formatMoney(fromMinor(m)));
  const pct = (r, d = 1) => (r == null ? '—' : fmt.formatPercent(r, d));
  const badge = (kind) => h('span', { class: ['badge', kind === 'estimated' ? 'badge--warn' : 'badge--info', 'fin__basis'] }, t(`finance.basis.${kind}`));
  const delta = (p, isMoney = true) => {
    if (!cmp || !p || p.delta == null) return null;
    const up = p.delta > 0, same = p.delta === 0;
    const abs = isMoney ? money(Math.abs(p.delta)) : fmt.formatNumber(Math.abs(p.delta));
    const rel = p.deltaPct != null ? ` (${p.delta > 0 ? '+' : p.delta < 0 ? '−' : ''}${fmt.formatPercent(Math.abs(p.deltaPct), 1)})` : '';
    return h('div', { class: ['fin__delta', same ? '' : up ? 'pos' : 'neg'], title: t('finance.vsPrev', { from: cmp.previous.from, to: cmp.previous.to }) }, `${same ? '=' : up ? '▲' : '▼'} ${abs}${rel}`);
  };
  const kpi = (id, label, value, { sub, basis, p, isMoney = true, warn } = {}) =>
    h('div', { class: ['card', 'kpi', warn && 'kpi--warn'], dataset: { fin: id } },
      h('div', { class: 'kpi__label' }, label, ' ', basis ? badge(basis) : null),
      h('div', { class: 'kpi__value' }, value),
      sub ? h('div', { class: 'kpi__sub' }, sub) : null,
      delta(p, isMoney));

  const cov = sum.coverage;
  const ns = sum.netProfit;
  const partial = cov.total > cov.complete;
  const covText = cov.total ? t('finance.coverage', { complete: cov.complete, total: cov.total }) : t('finance.noSales');

  /* ---- what is missing ---- */
  const miss = [];
  if (sum.missing.costSkus.length) miss.push(h('li', null, t('finance.missing.cost', { count: sum.missing.orders.cost }), ' ', h('b', null, sum.missing.costSkus.slice(0, 8).join(', ') + (sum.missing.costSkus.length > 8 ? '…' : '')), ' ', h('a', { href: '#products' }, t('finance.missing.enter'))));
  if (sum.missing.categoriesWithoutRate.length) miss.push(h('li', null, t('finance.missing.rate', { count: sum.missing.orders.rate }), ' ', h('a', { href: '#products' }, t('finance.missing.setRate'))));
  if (sum.missing.orders.delivery) miss.push(h('li', null, t('finance.missing.delivery', { count: sum.missing.orders.delivery })));
  if (sum.missing.orders.entries) miss.push(h('li', null, t('finance.missing.entries', { count: sum.missing.orders.entries })));
  if (!sum.expenses.adsRecorded) miss.push(h('li', null, t('finance.missing.ads')));
  const missing = miss.length ? h('div', { class: 'fin__missing', role: 'note', dataset: { fin: 'missing' } }, h('p', null, h('b', null, t('finance.missing.title')), ' ', t('finance.missing.lead')), h('ul', null, ...miss)) : null;

  /* ---- KPIs ---- */
  const cmpNote = cmp && !cmp.comparable ? h('p', { class: 'muted small', dataset: { fin: 'cmp-note' } }, t('finance.cmpNote')) : null;
  const unassigned = sum.expenses.unassignedHidden ? h('p', { class: 'muted small', dataset: { fin: 'unassigned-note' } }, t('finance.unassignedHidden', { amount: money(sum.expenses.unassignedHidden) })) : null;
  const kpis = h('div', { class: 'kpis fin__kpis' },
    kpi('completed', t('finance.completed'), fmt.formatNumber(sum.counts.completed), { sub: t('finance.units', { count: sum.counts.unitsSold }), p: cmp?.completed, isMoney: false }),
    kpi('revenue', t('finance.revenue'), money(sum.revenue.completed), { basis: 'actual', sub: sum.revenue.open ? t('finance.openRevenue', { amount: money(sum.revenue.open), count: sum.counts.open }) : null, p: cmp?.revenue }),
    kpi('aov', t('finance.aov'), money(sum.aov), { basis: 'actual', p: cmp?.aov }),
    kpi('cancelled', t('finance.cancelled'), fmt.formatNumber(sum.counts.cancelled), { sub: sum.revenue.cancelled ? money(sum.revenue.cancelled) : null, p: cmp?.cancelled, isMoney: false }),
    kpi('returned', t('finance.returned'), fmt.formatNumber(sum.counts.returned), { sub: sum.revenue.returned ? money(sum.revenue.returned) : null, p: cmp?.returned, isMoney: false }),
    kpi('cogs', t('finance.cogs'), cov.complete ? money(sum.totals.cogs) : '—', { basis: 'actual', sub: covText, warn: partial }),
    kpi('commission', t('finance.commission'), cov.complete ? money(sum.totals.commission) : '—', { basis: 'estimated', sub: t('finance.commissionNote') }),
    kpi('delivery', t('finance.delivery'), cov.complete ? money(sum.totals.delivery) : '—', { basis: sum.basis.delivery === 'mixed' ? 'estimated' : 'actual' }),
    kpi('ads', t('finance.ads'), sum.expenses.adsRecorded ? money(sum.expenses.ads) : '—', { basis: 'recorded', sub: sum.expenses.adsRecorded ? null : t('finance.adsNone') }),
    kpi('other', t('finance.other'), sum.expenses.other ? money(sum.expenses.other) : '—', { basis: 'recorded', sub: sum.expenses.other ? null : t('finance.otherNone') }),
    kpi('tax', t('finance.tax'), sum.tax.value == null ? '—' : money(sum.tax.value), { basis: sum.tax.value == null ? null : 'estimated', sub: sum.tax.pct == null ? t('finance.taxNone') : t('finance.taxRate', { pct: sum.tax.pct }) }),
    kpi('gross', t('finance.gross'), cov.complete ? money(sum.totals.grossProfit) : '—', { basis: 'actual', sub: cov.complete ? t('finance.grossMargin', { pct: pct(sum.totals.grossMargin) }) : covText, p: cmp?.grossProfit, warn: partial }),
    kpi('net', t('finance.net'), ns.value == null ? '—' : money(ns.value), { basis: 'estimated', sub: ns.value != null ? [t('finance.netMargin', { pct: pct(ns.margin) }), ns.excludesAds ? t('finance.status.noAds') : ''].filter(Boolean).join(' · ') : ns.subset != null ? `${t('finance.netSubset', { amount: money(ns.subset), complete: cov.complete, total: cov.total })}${ns.excludesAds ? ` · ${t('finance.status.noAds')}` : ''}` : covText, p: cmp?.netProfit, warn: ns.value == null || ns.excludesAds }),
  );

  /* ---- stores ---- */
  const th = (labels) => h('thead', null, h('tr', null, labels.map((l, i) => h('th', { scope: 'col', class: i ? 'num' : null }, l))));
  const storeTable = sum.stores.length
    ? h('div', { class: 'table-wrap' }, h('table', { class: 'data', dataset: { fin: 'stores' } },
        th([t('table.store'), t('finance.completed'), t('finance.revenue'), t('finance.gross'), t('finance.contribution'), t('finance.margin'), t('finance.costed')]),
        h('tbody', null,
          ...sum.stores.map((s) => h('tr', null,
            h('td', null, fmt.storeName(s.shopId)), h('td', { class: 'num' }, fmt.formatNumber(s.count.completed)), h('td', { class: 'num' }, money(s.revenue)),
            h('td', { class: 'num' }, s.coverage.complete ? money(s.grossProfit) : '—'), h('td', { class: ['num', s.contribution < 0 && 'neg'] }, s.coverage.complete ? money(s.contribution) : '—'),
            h('td', { class: 'num' }, pct(s.margin)), h('td', { class: 'num muted' }, `${s.coverage.complete}/${s.coverage.total}`))),
          sum.stores.length > 1 ? h('tr', { class: 'fin__total' }, h('td', null, h('b', null, t('finance.allStores'))), h('td', { class: 'num' }, fmt.formatNumber(sum.counts.completed)), h('td', { class: 'num' }, money(sum.revenue.completed)),
            h('td', { class: 'num' }, cov.complete ? money(sum.totals.grossProfit) : '—'), h('td', { class: 'num' }, cov.complete ? money(sum.totals.contribution) : '—'), h('td', { class: 'num' }, pct(sum.totals.contributionMargin)), h('td', { class: 'num muted' }, `${cov.complete}/${cov.total}`)) : null)))
    : h('p', { class: 'muted' }, t('finance.noSales'));

  /* ---- products ---- */
  const nameOf = (p) => h('td', { class: 'wrap' }, p.name || p.key, p.sku && p.name ? h('div', { class: 'muted mono' }, p.sku) : null);
  const profitTable = (title, list, empty, id) =>
    h('section', { class: 'card', dataset: { fin: id } }, h('div', { class: 'card__header' }, h('h3', { class: 'card__title' }, title)),
      list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, th([t('analytics.product'), t('analytics.units'), t('finance.revenue'), t('finance.contribution'), t('finance.margin')]),
        h('tbody', null, ...list.map((p) => h('tr', null, nameOf(p), h('td', { class: 'num' }, fmt.formatNumber(p.units)), h('td', { class: 'num' }, money(p.revenue)), h('td', { class: ['num', p.contribution < 0 && 'neg'] }, money(p.contribution)), h('td', { class: 'num' }, pct(p.margin)))))))
        : h('div', { class: 'card__body muted' }, empty));
  const classOf = new Map(abcProfit.rows.map((r) => [r.key, r.class]));
  const abcTable = h('section', { class: 'card', dataset: { fin: 'abc' } },
    h('div', { class: 'card__header' }, h('div', null, h('h3', { class: 'card__title' }, t('finance.abc.title')), h('div', { class: 'card__sub' }, t('finance.abc.sub')))),
    abcRev.rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, th([t('analytics.product'), t('finance.revenue'), t('finance.abc.share'), t('finance.abc.cum'), t('finance.abc.byRevenue'), t('finance.abc.byProfit')]),
      h('tbody', null, ...abcRev.rows.slice(0, 50).map((r) => h('tr', null, h('td', { class: 'wrap' }, r.name || r.key), h('td', { class: 'num' }, money(r.value)), h('td', { class: 'num' }, pct(r.share)), h('td', { class: 'num' }, pct(r.cumulative)),
        h('td', { class: 'num' }, h('span', { class: ['badge', `abc--${r.class}`] }, r.class)), h('td', { class: 'num' }, classOf.has(r.key) ? h('span', { class: ['badge', `abc--${classOf.get(r.key)}`] }, classOf.get(r.key)) : h('span', { class: 'muted', title: t('finance.abc.noProfit') }, '—')))))))
      : h('div', { class: 'card__body muted' }, t('finance.noSales')),
    abcRev.rows.length > 50 ? h('div', { class: 'card__body muted' }, t('finance.abc.more', { count: abcRev.rows.length - 50 })) : null);

  /* ---- inputs: expenses, tax, default delivery, time zone ---- */
  const inPeriod = fin.expenses.filter((e) => e.date >= sum.period.from && e.date <= sum.period.to).sort((a, b) => (a.date < b.date ? 1 : -1));
  const f = { date: h('input', { type: 'date', class: 'input', value: actions.today, 'aria-label': t('finance.in.date') }),
    kind: h('select', { class: 'select', 'aria-label': t('finance.in.kind') }, h('option', { value: 'ads' }, t('finance.kind.ads')), h('option', { value: 'other' }, t('finance.kind.other'))),
    amount: h('input', { type: 'number', class: 'input', min: '0', step: '0.01', placeholder: t('finance.in.amount'), 'aria-label': t('finance.in.amount') }),
    shop: h('select', { class: 'select', 'aria-label': t('finance.in.shop') }, h('option', { value: '' }, t('finance.in.allShops')), ...fmt.stores.map((s) => h('option', { value: s.id }, s.name))),
    note: h('input', { type: 'text', class: 'input', maxlength: '60', placeholder: t('finance.in.note'), 'aria-label': t('finance.in.note') }) };
  const add = () => {
    const amount = Number(f.amount.value);
    if (!DAY_RE.test(f.date.value) || !Number.isFinite(amount) || amount <= 0) { f.amount.setAttribute('aria-invalid', 'true'); f.amount.focus(); return; }
    actions.saveFinance({ ...fin, expenses: [...fin.expenses, { id: `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, date: f.date.value, kind: f.kind.value, amount, shopId: f.shop.value || null, note: f.note.value }] });
  };
  const taxIn = h('input', { type: 'number', class: 'input', min: '0', max: '100', step: '0.01', value: fin.taxPct ?? '', placeholder: t('finance.in.taxPlaceholder'), 'aria-label': t('finance.in.tax'), style: { width: '110px' } });
  const delIn = h('input', { type: 'number', class: 'input', min: '0', step: '1', value: profitSettings.defaultDelivery ?? '', placeholder: t('finance.in.deliveryPlaceholder'), 'aria-label': t('finance.in.delivery'), style: { width: '140px' } });
  const tzIn = h('select', { class: 'select', 'aria-label': t('finance.in.tz') }, ...['Asia/Almaty', 'Asia/Aqtobe', 'Asia/Aqtau', 'UTC'].map((z) => h('option', { value: z, selected: z === fin.tz }, z)));
  const inputs = h('section', { class: 'card', dataset: { fin: 'inputs' } },
    h('div', { class: 'card__header' }, h('div', null, h('h3', { class: 'card__title' }, t('finance.in.title')), h('div', { class: 'card__sub' }, t('finance.in.sub')))),
    h('div', { class: 'card__body' },
      h('div', { class: 'row fin__row' }, f.date, f.kind, f.amount, f.shop, f.note, h('button', { type: 'button', class: 'btn btn--primary', dataset: { fin: 'add-expense' }, onclick: add }, t('finance.in.add'))),
      inPeriod.length ? h('ul', { class: 'fin__expenses', dataset: { fin: 'expenses' } }, ...inPeriod.slice(0, 30).map((e) => h('li', null,
        h('span', { class: 'mono' }, e.date), ' · ', t(`finance.kind.${e.kind}`), ' · ', h('b', null, fmt.formatMoney(e.amount)), e.shopId ? ` · ${fmt.storeName(e.shopId)}` : '', e.note ? ` · ${e.note}` : '', ' ',
        h('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'aria-label': t('finance.in.remove'), onclick: () => actions.saveFinance({ ...fin, expenses: fin.expenses.filter((x) => x.id !== e.id) }) }, '✕'))))
        : h('p', { class: 'muted' }, t('finance.in.none')),
      h('div', { class: 'row fin__row' },
        h('label', null, t('finance.in.tax'), ' ', taxIn, ' %'),
        h('label', null, t('finance.in.delivery'), ' ', delIn, ' ₸'),
        h('label', null, t('finance.in.tz'), ' ', tzIn),
        h('button', { type: 'button', class: 'btn', dataset: { fin: 'save-settings' }, onclick: () => {
          const tp = taxIn.value === '' ? null : Number(taxIn.value);
          const dd = delIn.value === '' ? null : Number(delIn.value);
          actions.saveFinance({ ...fin, taxPct: Number.isFinite(tp) && tp >= 0 && tp <= 100 ? tp : null, tz: tzIn.value });
          actions.saveProfit({ defaultDelivery: Number.isFinite(dd) && dd >= 0 ? dd : null });
        } }, t('finance.in.save'))),
      h('p', { class: 'muted small' }, t('finance.in.privacy'))));

  /* ---- formulas ---- */
  const formulas = h('details', { class: 'card fin__formulas', dataset: { fin: 'formulas' } }, h('summary', null, t('finance.formulas.title')),
    h('ul', null, ...['revenue', 'cogs', 'commission', 'delivery', 'gross', 'net', 'margin', 'aov', 'abc', 'days'].map((k) => h('li', null, h('b', null, t(`finance.formulas.${k}.name`)), ': ', t(`finance.formulas.${k}.text`)))));

  return h('section', { class: 'fin', dataset: { block: 'finance' }, 'aria-label': t('finance.title') },
    h('div', { class: 'card__header' }, h('div', null, h('h2', { class: 'card__title' }, t('finance.title')),
      h('div', { class: 'card__sub' }, t('finance.sub', { from: sum.period.from, to: sum.period.to, tz: sum.tz, prevFrom: prev?.period.from || '', prevTo: prev?.period.to || '' }))),
      h('button', { type: 'button', class: 'btn', dataset: { fin: 'export' }, onclick: actions.exportCsv }, t('finance.export'))),
    missing, kpis, cmpNote, unassigned,
    h('h3', { class: 'fin__h' }, t('finance.byStore')), storeTable,
    h('div', { class: 'grid-2' }, profitTable(t('finance.topTitle'), rank.top, t('finance.topNone'), 'top'), profitTable(t('finance.lossTitle'), rank.unprofitable, t('finance.lossNone'), 'loss')),
    rank.unknown ? h('p', { class: 'muted small' }, t('finance.unknownProducts', { count: rank.unknown })) : null,
    abcTable, inputs, formulas);
}
void ratio;
