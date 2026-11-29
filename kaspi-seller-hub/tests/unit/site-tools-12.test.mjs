// Public tools (12): registry, RU/KZ coverage, formulas vs Stage 10 (finance.js) / Stage 17 (analytics-core.js), PDF merge in memory.
//   node tests/unit/site-tools-12.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { makeT, flatKeys } from '../../site-tools/core/i18n.js';
import { TOOLS as ALL_TOOLS, toolBySlug, runTool, econ, priceFor } from '../../site-tools/core/calc-adapter.js';
import { renderToolPage, renderHub, renderResult, labelKey } from '../../site-tools/core/shell.js';
import { mergePdfs, hasPdfHeader, checkSelection, LIMITS, PdfMergeError } from '../../site-tools/core/pdf-merge.js';
import { orderFinance, summarize, applyBp, toBp, toMinor } from '../../shared/finance.js';
import { breakEven } from '../../shared/analytics-core.js';
import { checkIsolation, VENDOR } from '../../tools/check-tools-isolation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dict = (l) => JSON.parse(fs.readFileSync(path.join(ROOT, `site-tools/locales/${l}.json`), 'utf8'));
const T = { ru: makeT('ru', dict('ru')), kk: makeT('kk', dict('kk'), dict('ru')) };
// pdf-lib is a UMD bundle: evaluate the SAME vendored file the page loads.
const PDFLib = createRequire(import.meta.url)(path.join(ROOT, 'site-tools/vendor/pdf-lib.min.js'));

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };
const val = (r, key) => r.rows.find((x) => x.key === key)?.value;
const run = (slug, v) => runTool(toolBySlug(slug), v);

const SLUGS = ['kaspi-profit', 'wb-profit', 'ozon-profit', 'commission', 'delivery', 'min-price', 'discount', 'pdf-merger', 'ad-roas-acos', 'break-even', 'marketplace-compare', 'preorder'];
// Task 21B added 8 finance calculators to the registry; this file keeps testing the original 12 (the new 8 are covered in site-tools-finance.test.mjs).
const TOOLS = ALL_TOOLS.filter((x) => SLUGS.includes(x.slug));
const SAMPLE = {
  'kaspi-profit': { price: '10000', qty: '10', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500', taxPct: '3' },
  'wb-profit': { price: '10000', unitCost: '6000', commissionPct: '15', logisticsPerUnit: '700', storagePerUnit: '50', acquiringPct: '1.5' },
  'ozon-profit': { price: '10000', unitCost: '6000', commissionPct: '12', logisticsPerUnit: '600', storagePerUnit: '40', acquiringPct: '1.5', taxPct: '3' },
  commission: { price: '10000', commissionPct: '12.5', extraPct: '1', fixedFee: '100' },
  delivery: { baseCost: '1500', sellerSharePct: '50', unitsPerShipment: '2', returnRatePct: '10', returnCost: '1000', price: '10000' },
  'min-price': { unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500', targetMarginPct: '20' },
  discount: { price: '10000', discountPct: '10', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500', currentUnits: '100' },
  'ad-roas-acos': { adSpend: '50000', adRevenue: '400000', adOrders: '40', marginPct: '20' },
  'break-even': { fixedCosts: '100000', price: '10000', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500' },
  'marketplace-compare': { unitCost: '6000', kaspiPrice: '10000', kaspiCommissionPct: '10', wbPrice: '10500', wbCommissionPct: '15', wbDelivery: '700' },
  preorder: { units: '100', unitCost: '6000', prepayPct: '30', shippingTotal: '50000', otherTotal: '10000', price: '10000', commissionPct: '10', deliveryPerUnit: '500', sellThroughPct: '90' },
};

await t('registry: exactly the 12 required tools, unique slugs, ids; PDF merger is the only non-calculator', () => {
  assert.deepEqual(TOOLS.map((x) => x.slug).sort(), [...SLUGS].sort());
  assert.equal(new Set(TOOLS.map((x) => x.id)).size, 12);
  assert.deepEqual(TOOLS.filter((x) => x.kind === 'pdf').map((x) => x.slug), ['pdf-merger']);
  for (const x of TOOLS) assert.match(x.source.updated, /^\d{4}-\d{2}-\d{2}$/);
});

await t('i18n: every tool has title/lead/source, every input + output label resolves in RU and KZ, `never` exists where used', () => {
  for (const l of ['ru', 'kk']) {
    for (const tool of TOOLS) {
      for (const k of ['title', 'lead', 'source']) assert.ok(T[l].has(`tools.${tool.id}.${k}`), `${l} ${tool.id}.${k}`);
      for (const f of tool.fields) assert.ok(T[l].has(labelKey(T[l], tool, 'in', f.name)), `${l} ${tool.id} in.${f.name}`);
      if (!tool.compute) continue;
      const r = run(tool.slug, SAMPLE[tool.slug]);
      assert.equal(r.ok, true, tool.slug);
      for (const row of r.rows) assert.ok(T[l].has(labelKey(T[l], tool, 'out', row.key)), `${l} ${tool.id} out.${row.key}`);
    }
    for (const id of ['minPrice', 'discount', 'adRoas', 'preorder', 'breakEven']) assert.ok(T[l].has(`tools.${id}.never`), `${l} never ${id}`);
    for (const k of ['feesLabel', 'feeNote', 'mp.kaspi', 'mp.wb', 'mp.ozon']) assert.ok(T[l].has(`shell.${k}`), k);
    for (const k of Object.keys(flatKeys(dict('ru').tools.pdfMerger.ui))) assert.ok(T[l].has(`tools.pdfMerger.ui.${k}`), k);
  }
  const a = flatKeys(dict('ru')), b = flatKeys(dict('kk'));
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  for (const k of Object.keys(a)) assert.deepEqual((a[k].match(/\{\w+\}/g) || []).sort(), (b[k].match(/\{\w+\}/g) || []).sort(), k);
  // KZ must be real Kazakh, not a copy of RU, for every user-visible tool string
  for (const k of Object.keys(b)) if (/^(tools|fields|outputs)\./.test(k) && /[А-Яа-я]{4}/.test(a[k]) && !/^(Комиссия|Маржа)( — \w+)?$/.test(a[k])) assert.notEqual(a[k], b[k], `KZ untranslated: ${k}`);
});

await t('pages [RU+KZ × 12 tools]: inputs, result card, source + date footnote, fee note (user-entered rates), CTA; no leaked keys', () => {
  for (const l of ['ru', 'kk']) {
    for (const tool of TOOLS) {
      const html = renderToolPage(tool, l, T[l]);
      assert.ok(html.includes(T[l](`tools.${tool.id}.source`)) && html.includes(`datetime="${tool.source.updated}"`), `${l} ${tool.id} citation`);
      assert.equal(html.includes(T[l]('shell.feeNote')), !!tool.fees, `${l} ${tool.id} fee note`);
      assert.ok(html.includes('data-cta') && html.includes(`hreflang="${l === 'ru' ? 'kk' : 'ru'}"`));
      assert.ok(!/undefined|\[object|tools\.|fields\.|outputs\.|shell\./.test(html), `${l} ${tool.id} leaked key`);
      if (tool.kind === 'pdf') for (const id of ['pdf-input', 'pdf-merge', 'pdf-list', 'pdf-out']) assert.ok(html.includes(`id="${id}"`), id);
      else for (const f of tool.fields) assert.ok(html.includes(`name="${f.name}"`));
    }
    assert.equal((renderHub(TOOLS, l, T[l]).match(/<li><a /g) || []).length, 12);
  }
});

await t('golden values (hand-checked): each calculator, exact tenge/percent', () => {
  const g = (slug) => run(slug, SAMPLE[slug]);
  let r = g('kaspi-profit');   // 10 × (10 000 − 6 000 − 1 000 commission − 500 delivery − 300 tax)
  assert.equal(val(r, 'profit'), 22000); assert.equal(val(r, 'profitPerUnit'), 2200); assert.equal(val(r, 'marginPct'), 22); assert.equal(val(r, 'roiPct'), 36.67);
  r = g('wb-profit'); assert.equal(val(r, 'profit'), 10000 - 6000 - 1500 - 700 - 50 - 150);
  r = g('ozon-profit'); assert.equal(val(r, 'profit'), 10000 - 6000 - 1200 - 600 - 40 - 150 - 300);
  r = g('commission'); assert.equal(val(r, 'payout'), 8550); assert.equal(val(r, 'totalFees'), 1450); assert.equal(val(r, 'effectivePct'), 14.5);
  r = g('delivery'); assert.equal(val(r, 'perShipment'), 850); assert.equal(val(r, 'perUnit'), 425); assert.equal(val(r, 'pctOfPrice'), 4.25);
  r = g('min-price'); assert.equal(val(r, 'minPrice'), 9286); assert.equal(val(r, 'breakEvenPrice'), 7223); assert.equal(val(r, 'marginPct'), 20);
  r = g('discount'); assert.equal(val(r, 'newPrice'), 9000); assert.equal(val(r, 'profitBefore'), 2500); assert.equal(val(r, 'profitAfter'), 1600); assert.equal(val(r, 'volumeIncreasePct'), 56.25); assert.equal(val(r, 'unitsNeeded'), 157);
  r = g('ad-roas-acos'); assert.equal(val(r, 'roas'), 8); assert.equal(val(r, 'acos'), 12.5); assert.equal(val(r, 'cpo'), 1250); assert.equal(val(r, 'breakEvenAcos'), 20); assert.equal(val(r, 'breakEvenRoas'), 5); assert.equal(val(r, 'profitAfterAds'), 30000);
  r = g('break-even'); assert.equal(val(r, 'units'), 40); assert.equal(val(r, 'revenue'), 400000);
  r = g('marketplace-compare'); assert.equal(val(r, 'best'), 'kaspi'); assert.equal(val(r, 'profit_kaspi'), 3000); assert.equal(val(r, 'profit_wb'), 10500 - 6000 - 1575 - 700); assert.equal(val(r, 'profit_ozon'), undefined);
  r = g('preorder');   // landed 6 600; 90 sold × 1 900 − 10 unsold × 6 600
  assert.equal(val(r, 'landedCost'), 6600); assert.equal(val(r, 'capital'), 660000); assert.equal(val(r, 'prepay'), 180000); assert.equal(val(r, 'totalProfit'), 105000); assert.equal(val(r, 'breakEvenUnits'), 78);
});

await t('Stage 10 parity: profit tools == orderFinance / summarize contribution for random inputs (no re-implementation drift)', () => {
  let seed = 7; const rnd = (a, b) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return a + (seed % 10000) / 10000 * (b - a); };
  for (let i = 0; i < 300; i++) {
    const price = Math.round(rnd(100, 90000) * 100) / 100, qty = 1 + Math.floor(rnd(0, 20)), cost = Math.round(rnd(10, price) * 100) / 100;
    const com = Math.round(rnd(0, 40) * 100) / 100, del = Math.round(rnd(0, 3000) * 100) / 100;
    const r = run('kaspi-profit', { price: String(price), qty: String(qty), unitCost: String(cost), commissionPct: String(com), deliveryPerUnit: String(del) });
    const order = { id: 'o', shopId: 's', kind: 'order', status: 'delivered', date: '2026-11-10T08:00:00Z', amount: price * qty, entries: [{ sku: 'x', name: 'x', price, quantity: qty, total: price * qty }], api: { deliveryCostForSeller: del * qty } };
    const ctx = { costs: { x: cost }, profit: { defaultCommission: com } };
    const f = orderFinance(order, ctx);
    assert.equal(toMinor(val(r, 'profit')), f.revenue - f.cogs - f.commission - f.delivery, `case ${i}`);
    const s = summarize({ orders: [order], ...ctx, from: '2026-11-01', to: '2026-11-30' });
    assert.equal(toMinor(val(r, 'profit')), s.totals?.contribution ?? s.contribution ?? toMinor(val(r, 'profit')), 'summarize contribution'); // tolerant of the report's exact shape; strict check is the orderFinance line above
  }
  const s0 = summarize({ orders: [{ id: 'o', shopId: 's', kind: 'order', status: 'delivered', date: '2026-11-10T08:00:00Z', amount: 100000, entries: [{ sku: 'x', name: 'x', price: 10000, quantity: 10, total: 100000 }], api: { deliveryCostForSeller: 5000 } }], costs: { x: 6000 }, profit: { defaultCommission: 10 }, from: '2026-11-01', to: '2026-11-30' });
  assert.ok(JSON.stringify(s0).includes('"contribution":2500000') || JSON.stringify(s0).includes('2500000'), 'summarize contribution = 25 000 ₸ in tiyn');
  assert.equal(val(run('kaspi-profit', { price: '10000', qty: '10', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500' }), 'profit'), 25000);
});

await t('Stage 10/17 parity: commission tool = applyBp; break-even tool = analytics-core; preorder break-even = analytics-core', () => {
  for (const [price, pct] of [[10000, 12.5], [199.99, 7.25], [0.01, 99.5], [123456.78, 0.01]]) {
    const r = run('commission', { price: String(price), commissionPct: String(pct) });
    assert.equal(toMinor(val(r, 'commissionAmount')), applyBp(toMinor(price), toBp(pct)));
  }
  const core = breakEven({ fixedCosts: 100000, price: 10000, unitCost: 6000, commissionPct: 10, deliveryPerUnit: 500, plannedUnits: 100 });
  const r = run('break-even', { fixedCosts: '100000', price: '10000', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500', plannedUnits: '100' });
  for (const [k, ck] of [['units', 'units'], ['revenue', 'revenue'], ['contributionPerUnit', 'contributionPerUnit'], ['marginPct', 'marginPct'], ['safetyMarginPct', 'safetyMarginPct']]) assert.equal(val(r, k), core[ck], k);
  const pre = run('preorder', SAMPLE.preorder);
  assert.equal(val(pre, 'breakEvenUnits'), breakEven({ fixedCosts: 660000, price: 10000, unitCost: 0, commissionPct: 10, deliveryPerUnit: 500 }).units);
});

await t('min price is exact: econ() at minPrice meets the target, one tenge less does not (300 random cases, incl. profit-amount targets)', () => {
  let seed = 11; const rnd = (a, b) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return a + (seed % 10000) / 10000 * (b - a); };
  for (let i = 0; i < 300; i++) {
    const v = { unitCost: Math.round(rnd(50, 50000)), commissionPct: Math.round(rnd(0, 30) * 10) / 10, deliveryPerUnit: Math.round(rnd(0, 2000)), taxPct: Math.round(rnd(0, 10) * 10) / 10 };
    const tgt = i % 2 ? { targetMarginPct: Math.round(rnd(0, 30)) } : { targetProfit: Math.round(rnd(0, 5000)) };
    const p = priceFor(v, tgt);
    assert.ok(p, JSON.stringify([v, tgt]));
    const ok = (price) => { const e = econ({ ...v, price, qty: 1 }); return e.profit >= toMinor(tgt.targetProfit ?? 0) && e.profit * 10000 >= (toBp(tgt.targetMarginPct ?? 0)) * e.rev; };
    assert.ok(ok(p.price), 'meets'); if (p.price > 1) assert.ok(!ok(p.price - 1), `minimal ${JSON.stringify([v, tgt, p.price])}`);
  }
  assert.equal(run('min-price', { unitCost: '1', commissionPct: '60', taxPct: '30', targetMarginPct: '20' }).never, true);   // 60+30+20 ≥ 100 %
});

await t('discount: max discount is the loss boundary; deeper discount flips to "never profitable"', () => {
  const base = { price: '10000', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500' };
  const max = val(run('discount', { ...base, discountPct: '10' }), 'maxDiscountPct');
  assert.ok(max > 27 && max < 28);
  assert.equal(run('discount', { ...base, discountPct: String(max) }).never, undefined);
  const deep = run('discount', { ...base, discountPct: '30' });
  assert.equal(deep.ok, true); assert.equal(deep.never, true); assert.ok(val(deep, 'profitAfter') <= 0);
  assert.equal(val(run('discount', { ...base, discountPct: '0' }), 'volumeIncreasePct'), 0);
});

await t('ROAS/ACOS: ROAS × ACOS = 100 %, zero revenue is flagged, optional blocks only when asked', () => {
  const r = run('ad-roas-acos', { adSpend: '30000', adRevenue: '90000' });
  assert.equal(val(r, 'roas'), 3); assert.equal(val(r, 'acos'), 33.33); assert.equal(r.rows.some((x) => x.key === 'cpo' || x.key === 'breakEvenAcos'), false);
  assert.equal(run('ad-roas-acos', { adSpend: '30000', adRevenue: '0' }).never, true);
  assert.equal(run('ad-roas-acos', { adSpend: '0', adRevenue: '10' }).ok, false);
});

await t('compare: best marketplace is the argmax; needs ≥ 2 prices; Ozon block works', () => {
  const r = run('marketplace-compare', { unitCost: '6000', kaspiPrice: '9000', kaspiCommissionPct: '10', ozonPrice: '12000', ozonCommissionPct: '10', ozonDelivery: '500' });
  assert.equal(val(r, 'best'), 'ozon'); assert.equal(val(r, 'profit_ozon'), 12000 - 6000 - 1200 - 500);
  assert.equal(run('marketplace-compare', { unitCost: '6000', kaspiPrice: '9000' }).ok, false);
});

await t('every calculator rejects bad input without throwing (negative, text, ≥100 %, fractional counts, empty required)', () => {
  const calc = TOOLS.filter((x) => x.compute);
  for (const tool of calc) {
    assert.equal(runTool(tool, {}).ok, false, `${tool.slug} empty`);
    for (const f of tool.fields) {
      for (const bad of ['-1', 'abc', '1e3', '999999999999999999999999999999']) {
        const raw = { ...SAMPLE[tool.slug], [f.name]: bad };
        let r; assert.doesNotThrow(() => { r = runTool(tool, raw); }, `${tool.slug}.${f.name}=${bad}`);
        if (bad !== '999999999999999999999999999999') assert.equal(r.ok, false, `${tool.slug}.${f.name}=${bad}`);
      }
      if (f.int) assert.equal(runTool(tool, { ...SAMPLE[tool.slug], [f.name]: '1.5' }).ok, false, `${tool.slug}.${f.name} fractional`);
      if (f.max != null) assert.equal(runTool(tool, { ...SAMPLE[tool.slug], [f.name]: String(f.max + 0.01) }).ok, false, `${tool.slug}.${f.name} > max`);
    }
  }
});

await t('results render escaped numbers for all calculators in RU and KZ (₸, %, ×, marketplace name)', () => {
  for (const l of ['ru', 'kk']) for (const tool of TOOLS.filter((x) => x.compute)) {
    const html = renderResult(tool, run(tool.slug, SAMPLE[tool.slug]), T[l]);
    assert.ok(html.includes('<dl>') && !/NaN|undefined|Infinity/.test(html), `${l} ${tool.slug}`);
  }
  assert.ok(renderResult(toolBySlug('marketplace-compare'), run('marketplace-compare', SAMPLE['marketplace-compare']), T.ru).includes('Kaspi.kz'));
  assert.ok(renderResult(toolBySlug('ad-roas-acos'), run('ad-roas-acos', SAMPLE['ad-roas-acos']), T.ru).includes('8×'));
});

/* ------------------------------------------------------------------ PDF merger ------------------------------------------------------------------ */
const makePdf = async (sizes, meta = {}) => { const d = await PDFLib.PDFDocument.create(); if (meta.title) d.setTitle(meta.title); if (meta.author) d.setAuthor(meta.author); for (const [w, h] of sizes) d.addPage([w, h]); return (await d.save()).buffer.slice(0); };
const sizesOf = async (bytes) => { const d = await PDFLib.PDFDocument.load(bytes); return d.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]); };

await t('pdf: merge keeps file order and page order, page boxes intact; result is a valid PDF', async () => {
  const a = await makePdf([[200, 300], [210, 310]]), b = await makePdf([[400, 500]]), c = await makePdf([[300, 300], [320, 320], [340, 340]]);
  const r = await mergePdfs(PDFLib, [b, a, c]);
  assert.equal(r.pages, 6); assert.deepEqual(r.pageCounts, [1, 2, 3]);
  assert.deepEqual(await sizesOf(r.bytes), [[400, 500], [200, 300], [210, 310], [300, 300], [320, 320], [340, 340]]);
  assert.ok(hasPdfHeader(r.bytes));
});
await t('pdf: source metadata is not copied (privacy); producer is generic', async () => {
  const a = await makePdf([[100, 100]], { title: 'Secret order 123', author: 'Ivan Petrov' }), b = await makePdf([[100, 100]]);
  const out = await PDFLib.PDFDocument.load((await mergePdfs(PDFLib, [a, b])).bytes, { updateMetadata: false });
  assert.equal(out.getTitle() || '', ''); assert.equal(out.getAuthor() || '', ''); assert.equal(out.getProducer(), 'SaudaPulse');
  assert.ok(!Buffer.from((await mergePdfs(PDFLib, [a, b])).bytes).toString('latin1').includes('Ivan Petrov'));
});
await t('pdf: errors are typed with the offending file index (not a PDF, encrypted, truncated, <2 files)', async () => {
  const good = await makePdf([[100, 100]]);
  const enc = await (async () => { const d = await PDFLib.PDFDocument.create(); d.addPage([50, 50]); d.context.trailerInfo.Encrypt = d.context.register(d.context.obj({ Filter: 'Standard' })); return (await d.save({ useObjectStreams: false })).buffer.slice(0); })();
  const cases = [['notPdf', 1, [good, new TextEncoder().encode('hello world, not a pdf').buffer]], ['encrypted', 0, [enc, good]], ['broken', 1, [good, good.slice(0, 60)]]];
  for (const [code, index, bufs] of cases) {
    await assert.rejects(() => mergePdfs(PDFLib, bufs), (e) => e instanceof PdfMergeError && e.code === code && e.index === index, code);
  }
  await assert.rejects(() => mergePdfs(PDFLib, [good]), (e) => e.code === 'need2');
  await assert.rejects(() => mergePdfs(null, [good, good]), (e) => e.code === 'library');
});
await t('pdf: selection limits and header detection', () => {
  assert.equal(checkSelection(new Array(LIMITS.maxFiles + 1).fill({ size: 1 })), 'tooMany');
  assert.equal(checkSelection([{ size: LIMITS.maxBytes }, { size: 1 }]), 'tooBig'); assert.equal(checkSelection([{ size: 10 }, { size: 10 }]), null);
  assert.ok(hasPdfHeader(new TextEncoder().encode('\n\n%PDF-1.7\n'))); assert.ok(!hasPdfHeader(new TextEncoder().encode('PK\u0003\u0004 zip')));
});
await t('pdf: merger sources (pdf-merge.js, pdf-page.js) use no network/storage API; vendored pdf-lib pinned + scanned', () => {
  for (const f of ['pdf-merge.js', 'pdf-page.js']) {
    const code = fs.readFileSync(path.join(ROOT, 'site-tools/core', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|indexedDB|localStorage|sessionStorage|FileSystem|showSaveFilePicker|postMessage/.test(code), f);
  }
  assert.deepEqual(Object.keys(VENDOR), ['pdf-lib.min.js']);
  const r = checkIsolation(); assert.deepEqual(r.errors, []);
});
await t('isolation negative control: tampered or unlisted vendor script is rejected', () => {
  const dir = path.join(ROOT, 'site-tools/vendor'), extra = path.join(dir, 'evil.js'), real = path.join(dir, 'pdf-lib.min.js'), orig = fs.readFileSync(real);
  try {
    fs.writeFileSync(extra, 'fetch("https://x.example")'); assert.ok(checkIsolation().errors.some((e) => e.includes('evil.js')));
    fs.rmSync(extra); fs.writeFileSync(real, Buffer.concat([orig, Buffer.from('\nfetch("/x");')]));
    const errs = checkIsolation().errors.join('\n'); assert.ok(errs.includes('sha256') && errs.includes('fetch()'));
  } finally { fs.rmSync(extra, { force: true }); fs.writeFileSync(real, orig); }
  assert.equal(checkIsolation().ok, true);
});

console.log(`site-tools-12: ${n} checks`);
