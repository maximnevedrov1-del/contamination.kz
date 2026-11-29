// Public tools: i18n parity RU/KZ, shell rendering, adapter ↔ shared core, isolation (positive + negative).
//   node tests/unit/site-tools.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { langFromPath, makeT, flatKeys, parseNumber, loadDictionary } from '../../site-tools/core/i18n.js';
import { TOOLS, toolBySlug, runTool } from '../../site-tools/core/calc-adapter.js';
import { renderToolPage, renderHub, renderResult, toolsHref, platformHref } from '../../site-tools/core/shell.js';
import { breakEven } from '../../shared/analytics-core.js';
import { checkIsolation } from '../../tools/check-tools-isolation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dict = (l) => JSON.parse(fs.readFileSync(path.join(ROOT, `site-tools/locales/${l}.json`), 'utf8'));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const T = { ru: makeT('ru', dict('ru')), kk: makeT('kk', dict('kk'), dict('ru')) };

t('i18n: RU and KZ have identical keys and {placeholders}', () => {
  const a = flatKeys(dict('ru')), b = flatKeys(dict('kk'));
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  for (const k of Object.keys(a)) {
    assert.equal(typeof a[k], 'string'); assert.ok(a[k].trim() && b[k].trim(), k);
    assert.deepEqual((a[k].match(/\{\w+\}/g) || []).sort(), (b[k].match(/\{\w+\}/g) || []).sort(), k);
  }
});
t('i18n: every key the shell/tools use exists in both dictionaries', () => {
  const used = new Set();
  const src = ['shell.js', 'boot.js'].map((f) => fs.readFileSync(path.join(ROOT, 'site-tools/core', f), 'utf8')).join('\n');
  for (const m of src.matchAll(/t\('((?:shell|meta)\.[\w.]+)'\)/g)) used.add(m[1]);
  for (const tool of TOOLS) {
    if (tool.id !== 'breakEven') continue;  // the other 11 tools are covered key-by-key in site-tools-12.test.mjs
    for (const f of tool.fields) used.add(`tools.${tool.id}.in.${f.name}`);
    for (const k of ['title', 'lead', 'source']) used.add(`tools.${tool.id}.${k}`);
    if (tool.id === 'breakEven') for (const r of tool.compute({ fixedCosts: 1, price: 10, unitCost: 1, plannedUnits: 100 }).rows) used.add(`tools.${tool.id}.out.${r.key}`);
  }
  for (const l of ['ru', 'kk']) for (const k of used) assert.ok(T[l].has(k), `${l}: ${k}`);
});
t('i18n: language from URL; unknown key returns key; KZ falls back to RU', () => {
  assert.equal(langFromPath('/kk/tools/break-even/'), 'kk');
  assert.equal(langFromPath('/tools/'), 'ru'); assert.equal(langFromPath('/kkx/tools'), 'ru');
  assert.equal(T.ru('nope.key'), 'nope.key');
  assert.equal(makeT('kk', {}, dict('ru'))('shell.calculate'), dict('ru').shell.calculate);
});
{
  const urls = [];
  const tr = await loadDictionary('kk', async (u) => { urls.push(u); return dict(u.includes('kk') ? 'kk' : 'ru'); });
  t('i18n: loadDictionary requests ./locales/{kk,ru}.json only', () => { assert.deepEqual(urls.sort(), ['./locales/kk.json', './locales/ru.json']); assert.equal(tr('shell.calculate'), dict('kk').shell.calculate); });
}
t('parseNumber: RU/KZ formats', () => {
  assert.equal(parseNumber('1 234,5'), 1234.5); assert.equal(parseNumber('100 000'), 100000); assert.equal(parseNumber(''), null);
  assert.ok(Number.isNaN(parseNumber('12abc'))); assert.ok(Number.isNaN(parseNumber('1e3')));
});
t('adapter: break-even matches shared/analytics-core.js (40 units, 400 000 ₸)', () => {
  const tool = toolBySlug('break-even');
  const r = runTool(tool, { fixedCosts: '100 000', price: '10000', unitCost: '6000', commissionPct: '10', deliveryPerUnit: '500' });
  const core = breakEven({ fixedCosts: 100000, price: 10000, unitCost: 6000, commissionPct: 10, deliveryPerUnit: 500 });
  assert.equal(r.ok, true); assert.equal(r.rows.find((x) => x.key === 'units').value, core.units);
  assert.equal(core.units, 40); assert.equal(r.rows.find((x) => x.key === 'revenue').value, 400000);
});
t('adapter: invalid input never throws and is rejected (negative, ≥100 %, empty required, text)', () => {
  const tool = toolBySlug('break-even'); const ok = { fixedCosts: '1', price: '10', unitCost: '1' };
  for (const bad of [{ ...ok, price: '0' }, { ...ok, fixedCosts: '-1' }, { ...ok, commissionPct: '100' }, { ...ok, unitCost: '' }, { ...ok, price: 'abc' }, {}]) assert.equal(runTool(tool, bad).ok, false, JSON.stringify(bad));
  const never = runTool(tool, { fixedCosts: '1', price: '10', unitCost: '10' });
  assert.equal(never.ok, true); assert.equal(never.never, true);
});
for (const lang of ['ru', 'kk']) {
  t(`shell[${lang}]: tool page has inputs, result card, citation (source+date), CTA to ${platformHref(lang)}`, () => {
    const tool = toolBySlug('break-even'); const html = renderToolPage(tool, lang, T[lang]);
    for (const f of tool.fields) assert.ok(html.includes(`name="${f.name}"`));
    assert.ok(html.includes('id="result"') && html.includes(T[lang]('shell.sourceLabel')) && html.includes(T[lang]('shell.updatedLabel')));
    assert.ok(html.includes(`datetime="${tool.source.updated}"`) && html.includes(T[lang]('tools.breakEven.source')));
    assert.ok(html.includes(`href="${platformHref(lang)}" data-cta`) && html.includes(T[lang]('shell.ctaButton')));
    assert.ok(html.includes(`hreflang="${lang === 'ru' ? 'kk' : 'ru'}"`));
    assert.ok(!/undefined|\[object|tools\.breakEven\.|shell\./.test(html), 'no leaked keys');
    assert.ok(renderHub(TOOLS, lang, T[lang]).includes(toolsHref(lang, 'break-even')));
  });
}
t('shell: result escapes HTML; invalid/empty states', () => {
  const tool = toolBySlug('break-even');
  assert.ok(renderResult(tool, null, T.ru).includes(dict('ru').shell.empty));
  assert.ok(renderResult(tool, { ok: false }, T.kk).includes('role="alert"'));
  assert.ok(!renderToolPage(tool, 'ru', T.ru, { values: { price: '"><script>x</script>' } }).includes('<script>x'));
});
t('shell: public copy has no unapproved claims (no prices, no "№1", no testimonials)', () => {
  for (const l of ['ru', 'kk']) assert.ok(!/№\s*1|₸\s*\/\s*мес|отзыв|лучш/i.test(JSON.stringify(dict(l).shell)), l);
});
t('isolation: real tools tree passes; reachable shared/ = analytics-core, finance, utils only', () => {
  const r = checkIsolation(); assert.deepEqual(r.errors, []); assert.deepEqual(r.sharedModules, ['analytics-core.js', 'finance.js', 'utils.js']);
});
t('isolation: checker catches private storage import, IndexedDB, fetch, external URL (negative control)', () => {
  const f = path.join(ROOT, 'site-tools/core/__violation.js');
  try {
    fs.writeFileSync(f, "import { getSettings } from '../../shared/storage.js';\nindexedDB.open('x');\nfetch('https://api.example.com');\nlocalStorage.getItem('k');\n");
    const r = checkIsolation(); assert.equal(r.ok, false);
    const all = r.errors.join('\n');
    for (const needle of ['non-allow-listed shared/storage.js', 'IndexedDB', 'fetch() outside boot.js', 'Web Storage', 'external URL']) assert.ok(all.includes(needle), needle);
  } finally { fs.rmSync(f, { force: true }); }
  assert.equal(checkIsolation().ok, true);
});
console.log(`site-tools: ${n} checks`);
