// Public trade-operations tools (Task 22, 10 tools): barcode, price tags, QR, NKT, Excel validator, duplicate remover, procurement, templates, ABC.
//   node tests/unit/site-tools-trade.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { makeT, flatKeys } from '../../site-tools/core/i18n.js';
import { TOOLS, toolBySlug, runTool, runAbc, procurementPlan } from '../../site-tools/core/calc-adapter.js';
import { renderToolPage, renderHub, labelKey, esc } from '../../site-tools/core/shell.js';
import { gtinCheckDigit, validateGtin, completeEan, eanModules, code128Modules, code128Values, makeBarcode, C128_TABLE, prefixOf } from '../../site-tools/core/trade-barcode.js';
import { qrMatrix, qrSvg, wifiPayload, normalizeUrl, QR_MAX_BYTES } from '../../site-tools/core/trade-qr.js';
import { parseCsv, toCsv, csvCell, detectDelimiter, readXlsx, writeXlsx, zipStore, zipEntries, SheetError, LIMITS } from '../../site-tools/core/trade-sheet-io.js';
import { autoMap, splitTable, validateProducts, dedupe, abcInput } from '../../site-tools/core/trade-table.js';
import { tagItems, renderTags, pageRule, MAX_TAGS, TAG_PRESETS } from '../../site-tools/core/trade-tags.js';
import { warehouseSheets, expenseSheets, warehouseCsvRows, expenseCsvRows } from '../../site-tools/core/trade-templates.js';
import { abcAnalysis, toMinor, fromMinor } from '../../shared/finance.js';
import { checkIsolation, VENDOR_MODULES } from '../../tools/check-tools-isolation.mjs';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dict = (l) => JSON.parse(fs.readFileSync(path.join(ROOT, `site-tools/locales/${l}.json`), 'utf8'));
const T = { ru: makeT('ru', dict('ru')), kk: makeT('kk', dict('kk'), dict('ru')) };
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };

/** Test helper: ZIP with DEFLATE entries (what Excel/LibreOffice write); `forged` maps name → size claimed in the headers. */
const zipDeflate = (entries, forged = {}) => {
  const enc = new TextEncoder(), parts = [], cds = []; let off = 0;
  for (const [name, raw] of entries) {
    const nb = Buffer.from(enc.encode(name)), data = zlib.deflateRawSync(raw), us = forged[name] ?? raw.length;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(us, 22); l.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(us, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    parts.push(l, nb, data); cds.push(c, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(cds), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, e]));
};
const SLUGS = ['barcode-generator', 'price-tag-generator', 'qr-generator', 'nkt-helper', 'excel-validator', 'duplicate-remover', 'procurement-calculator', 'warehouse-template', 'expense-template', 'assortment-abc'];
const NEW = TOOLS.filter((x) => SLUGS.includes(x.slug));
const val = (r, key) => r.rows.find((x) => x.key === key)?.value;
const tbl = (rows) => splitTable(rows);

/* ------------------------------------------------------------------ registry / i18n / pages ------------------------------------------------------------------ */
await t('registry: exactly the 10 trade tools, unique ids/slugs, dated; 9 are app tools, procurement is a calculator; 30 tools in total', () => {
  assert.deepEqual(NEW.map((x) => x.slug).sort(), [...SLUGS].sort());
  assert.equal(TOOLS.length, 30);
  assert.deepEqual(NEW.filter((x) => x.kind === 'app').length, 9);
  assert.equal(toolBySlug('procurement-calculator').kind, undefined);
  for (const x of NEW) assert.match(x.source.updated, /^\d{4}-\d{2}-\d{2}$/);
});
await t('i18n RU/KZ: identical keys + placeholders; every new tool has title/lead/source; labels resolve; KZ differs from RU', () => {
  const a = flatKeys(dict('ru')), b = flatKeys(dict('kk'));
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  for (const k of Object.keys(a)) assert.deepEqual((a[k].match(/\{\w+\}/g) || []).sort(), (b[k].match(/\{\w+\}/g) || []).sort(), k);
  for (const l of ['ru', 'kk']) for (const tool of NEW) {
    for (const k of ['title', 'lead', 'source']) assert.ok(T[l].has(`tools.${tool.id}.${k}`), `${l} ${tool.id}.${k}`);
    for (const f of tool.fields) assert.ok(T[l].has(labelKey(T[l], tool, 'in', f.name)), `${l} ${tool.id} in.${f.name}`);
  }
  for (const k of Object.keys(b)) if (/^(tools\.(barcodeGen|priceTag|qrGen|nktHelper|excelCheck|dedupe|procurement|warehouseTpl|expenseTpl|abcTool)|trade)\./.test(k) && /[А-Яа-я]{4}/.test(a[k]) && !/^(Артикул|Штрихкод|Код|Wi-Fi|Excel)$/.test(a[k])) assert.notEqual(a[k], b[k], `KZ untranslated: ${k}`);
  const used = new Set(), src = fs.readFileSync(path.join(ROOT, 'site-tools/core/trade-page.js'), 'utf8');   // every literal key the page code asks for exists
  for (const m of src.matchAll(/\bt\('((?:trade|shell)\.[\w.]+)'/g)) used.add(m[1]);
  for (const l of ['ru', 'kk']) for (const k of used) assert.ok(T[l].has(k), `${l}: ${k}`);
});
await t('i18n: every ui key of the page code exists for its tool (u(...) calls + dynamic keys)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'site-tools/core/trade-page.js'), 'utf8');
  const fnToId = { barcodePage: 'barcodeGen', priceTagPage: 'priceTag', qrPage: 'qrGen', nktPage: 'nktHelper', excelPage: 'excelCheck', dedupePage: 'dedupe', abcPage: 'abcTool' };
  const ru = flatKeys(dict('ru'));
  for (const [fn, id] of Object.entries(fnToId)) {
    const from = src.indexOf(`function ${fn}(`), to = src.indexOf('/* ----', from), body = src.slice(from, to > 0 ? to : undefined);
    for (const m of body.matchAll(/\bu\('([\w.]+)'/g)) assert.ok(`tools.${id}.ui.${m[1]}` in ru, `${fn}: ui.${m[1]}`);
    for (const m of body.matchAll(/\bu\(`([\w.]+)\.\$\{/g)) assert.ok(Object.keys(ru).some((k) => k.startsWith(`tools.${id}.ui.${m[1]}.`)), `${fn}: ui.${m[1]}.*`);
  }
  for (const id of ['warehouseTpl', 'expenseTpl']) for (const k of ['colsH', 'note', 'dlXlsx', 'dlCsv']) assert.ok(`tools.${id}.ui.${k}` in ru, `${id}.${k}`);
  for (const c of ['skuEmpty', 'nameEmpty', 'priceEmpty', 'priceNotNumber', 'priceNotPositive', 'qtyEmpty', 'qtyNotNumber', 'qtyNotInteger', 'qtyNegative', 'barcodeBad', 'skuDuplicate', 'barcodeDuplicate', 'whitespace']) assert.ok(`trade.issue.${c}` in ru, c);
  for (const f of ['sku', 'name', 'price', 'qty', 'barcode', 'revenue', 'profit']) assert.ok(`trade.map.${f}` in ru, f);
  for (const c of ['tooBig', 'notZip', 'zip64', 'encrypted', 'badXlsx', 'noSheet', 'tooManyRows', 'tooManyCols', 'empty', 'badFile']) assert.ok(`trade.err.${c}` in ru, c);
  for (const p of Object.keys(TAG_PRESETS)) assert.ok(`tools.priceTag.ui.p.${p}` in ru, p);
});
await t('pages [RU+KZ × 10 tools]: title, source + date footnote, privacy line, CTA, language switch, mount point, no leaked keys; hub lists 30', () => {
  for (const l of ['ru', 'kk']) {
    for (const tool of NEW) {
      const html = renderToolPage(tool, l, T[l]);
      assert.ok(html.includes(esc(T[l](`tools.${tool.id}.title`))) && html.includes(esc(T[l](`tools.${tool.id}.source`))) && html.includes(`datetime="${tool.source.updated}"`), `${l} ${tool.id} citation`);
      assert.ok(html.includes('data-cta') && html.includes(`hreflang="${l === 'ru' ? 'kk' : 'ru'}"`));
      assert.ok(!/undefined|\[object|tools\.|fields\.|outputs\.|shell\.|trade\./.test(html), `${l} ${tool.id} leaked key`);
      if (tool.kind === 'app') assert.ok(html.includes(`id="trade-app" data-trade="${tool.id}"`) && html.includes(esc(T[l]('shell.privacyFiles'))), `${l} ${tool.id} mount`);
      else for (const f of tool.fields) assert.ok(html.includes(`name="${f.name}"`));
      assert.equal(html.includes(T[l]('shell.feeNote')), false, 'no marketplace-fee note on trade tools');
    }
    assert.equal((renderHub(TOOLS, l, T[l]).match(/<li><a /g) || []).length, 30);
  }
});

/* ------------------------------------------------------------------ 1. barcode ------------------------------------------------------------------ */
// independent reader of the module string (uses only the Code 128 symbol table + the published EAN digit patterns, written out here again)
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const decode128 = (mods) => {
  const widths = []; for (let i = 0; i < mods.length;) { let j = i; while (mods[j] === mods[i]) j++; widths.push(j - i); i = j; }
  const syms = []; for (let i = 0; i + 6 <= widths.length - 7; i += 6) syms.push(C128_TABLE.indexOf(widths.slice(i, i + 6).join('')));
  assert.equal(widths.slice(-7).join(''), '2331112', 'stop pattern');
  assert.ok(syms.every((s) => s >= 0), 'unknown symbol');
  const start = syms[0], data = syms.slice(1, -1), chk = syms.at(-1);
  assert.equal(chk, (start + data.reduce((s, v, i) => s + v * (i + 1), 0)) % 103, 'checksum');
  return start === 105 ? data.map((v) => String(v).padStart(2, '0')).join('') : data.map((v) => String.fromCharCode(v + 32)).join('');
};
await t('barcode: GTIN check digits (published examples) and validation reasons', () => {
  for (const g of ['4006381333931', '96385074', '5901234123457', '4870000000012', '00012345678905']) assert.equal(validateGtin(g).ok, true, g);
  assert.equal(gtinCheckDigit('400638133393'), 1); assert.equal(gtinCheckDigit('9638507'), 4);
  assert.equal(validateGtin('4006381333932').reason, 'check'); assert.equal(validateGtin('4006381333932').expected, 1);
  assert.equal(validateGtin('12345').reason, 'length'); assert.equal(validateGtin('40063813339A1').reason, 'chars'); assert.equal(validateGtin('  ').reason, 'empty');
  assert.equal(validateGtin('4006 3813-33931').ok, true);
  assert.equal(validateGtin('4870000000012').type, 'GTIN-13'); assert.equal(validateGtin('96385074').type, 'GTIN-8'); assert.equal(validateGtin('012345678905').type, 'GTIN-12');
  assert.equal(completeEan('400638133393'), '4006381333931'); assert.equal(completeEan('9638507'), '96385074'); assert.equal(completeEan('123'), null);
  assert.equal(prefixOf('4870000000012'), 'KZ'); assert.equal(prefixOf('4006381333931'), null);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;   // 500 random bodies: appended digit always validates, any single-digit change fails
  for (let i = 0; i < 500; i++) { const body = Array.from({ length: 12 }, () => Math.floor(rnd() * 10)).join(''); const full = body + gtinCheckDigit(body); assert.equal(validateGtin(full).ok, true); const k = Math.floor(rnd() * 13); const bad = full.slice(0, k) + ((Number(full[k]) + 1) % 10) + full.slice(k + 1); assert.equal(validateGtin(bad).ok, false); }
});
await t('barcode: EAN-13 / EAN-8 structure (95 / 67 modules, guards, digits decode back through an independent reader)', () => {
  const m13 = eanModules('4006381333931');
  assert.equal(m13.length, 95); assert.ok(m13.startsWith('101') && m13.endsWith('101') && m13.slice(45, 50) === '01010');
  assert.equal(eanModules('96385074').length, 67);
  // independent decoder: L table above; R = complement of L; G = mirror image of R; first digit from the L/G parity of the left half
  const comp = (w) => [...w].map((c) => (c === '1' ? '0' : '1')).join(''), rev = (w) => [...w].reverse().join('');
  const EAN_PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const decodeEan13 = (m) => { let par = '', digits = ''; for (let i = 0; i < 6; i++) { const w = m.slice(3 + i * 7, 10 + i * 7); const l = EAN_L.indexOf(w), g = EAN_L.findIndex((x) => rev(comp(x)) === w); assert.ok(l >= 0 || g >= 0, 'left symbol'); par += l >= 0 ? 'L' : 'G'; digits += l >= 0 ? l : g; } for (let i = 0; i < 6; i++) { const r = EAN_L.findIndex((x) => comp(x) === m.slice(50 + i * 7, 57 + i * 7)); assert.ok(r >= 0, 'right symbol'); digits += r; } return `${EAN_PAR.indexOf(par)}${digits}`; };
  const decodeEan8 = (m) => Array.from({ length: 8 }, (_, i) => (i < 4 ? EAN_L.indexOf(m.slice(3 + i * 7, 10 + i * 7)) : EAN_L.findIndex((x) => comp(x) === m.slice(36 + (i - 4) * 7, 43 + (i - 4) * 7)))).join('');
  for (const g of ['4006381333931', '5901234123457', '4870000000012', '0012345678905']) assert.equal(decodeEan13(eanModules(g)), g);
  assert.equal(decodeEan8(eanModules('96385074')), '96385074'); assert.ok(eanModules('96385074').slice(31, 36) === '01010');
  assert.throws(() => eanModules('4006381333932'), RangeError); assert.throws(() => eanModules('12345'), RangeError);
  for (const v of ['4870000000012', '5901234123457', '96385074']) assert.equal(makeBarcode(v).ok, true);
});
await t('barcode: Code 128 (sets B / C) round-trips for every printable ASCII char, digit pairs, checksum known answer, limits', () => {
  assert.equal(code128Values('PJJ123C').at(-1), 55);   // Wikipedia example is 54 with start A; start B adds 1
  for (let c = 32; c <= 126; c++) { const s = `A${String.fromCharCode(c)}z`; assert.equal(decode128(code128Modules(s)), s); }
  const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
  assert.equal(decode128(code128Modules(all.slice(0, 80))), all.slice(0, 80));
  assert.equal(decode128(code128Modules('1234567890')), '1234567890'); assert.equal(code128Values('1234567890')[0], 105);   // set C for even digit strings
  assert.equal(code128Values('123456789')[0], 104);                                                                  // odd → set B
  assert.equal(code128Modules('SKU-1').length, (code128Values('SKU-1').length) * 11 + 13);
  assert.equal(makeBarcode('x'.repeat(81)).ok, false); assert.equal(makeBarcode('Қазақ').reason, 'chars'); assert.equal(makeBarcode('').reason, 'empty');
  assert.ok(C128_TABLE.every((p) => [...p].reduce((a, x) => a + Number(x), 0) === 11) && new Set(C128_TABLE).size === 106);
});
await t('barcode: auto kind, error reasons, SVG is style-free and escapes text', () => {
  assert.equal(makeBarcode('4006381333931').kind, 'ean13'); assert.equal(makeBarcode('400638133393').value, '4006381333931'); assert.equal(makeBarcode('96385074').kind, 'ean8'); assert.equal(makeBarcode('9638507').value, '96385074');
  assert.equal(makeBarcode('SKU-77').kind, 'code128'); assert.equal(makeBarcode('4006381333932').reason, 'check'); assert.equal(makeBarcode('4006381333932').expected, 1);
  assert.equal(makeBarcode('123', { kind: 'ean13' }).reason, 'length'); assert.equal(makeBarcode('ABC', { kind: 'ean13' }).ok, false);
  const x = makeBarcode('<img src=x onerror=alert(1)>"&');
  assert.ok(x.ok && x.svg.includes('&lt;img') && [...x.svg.matchAll(/<\/?(\w+)/g)].every((m) => ['svg', 'rect', 'path', 'text'].includes(m[1])) && !/ style=| on\w+=| href=/.test(x.svg.replace(/>[^<]*</g, '><').replace(/aria-label="[^"]*"/, '')));   // only our own elements; the hostile text survives as inert, escaped text
  const e = makeBarcode('4870000000012'); assert.ok(e.svg.startsWith('<svg') && e.svg.includes('<path') && !/style=|<script|href=/.test(e.svg) && e.svg.includes('viewBox'));
});

/* ------------------------------------------------------------------ 3. QR ------------------------------------------------------------------ */
await t('qr: matrix is square with 3 finder patterns; UTF-8 text; limits; SVG style-free; payload helpers', () => {
  const r = qrMatrix('https://saudapulse.kz/app/'); assert.equal(r.ok, true); assert.equal(r.matrix.length, r.size); assert.ok(r.matrix.every((row) => row.length === r.size));
  assert.equal((r.size - 17) % 4, 0);
  const finder = (r0, c0) => { for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) { const edge = i === 0 || i === 6 || j === 0 || j === 6, core = i >= 2 && i <= 4 && j >= 2 && j <= 4; assert.equal(r.matrix[r0 + i][c0 + j], edge || core, `finder ${r0},${c0} ${i},${j}`); } };
  finder(0, 0); finder(0, r.size - 7); finder(r.size - 7, 0);
  assert.equal(qrMatrix('Привет, Қазақстан').ok, true); assert.equal(qrMatrix('').reason, 'empty'); assert.equal(qrMatrix('   ').reason, 'empty'); assert.equal(qrMatrix('x', 'Z').reason, 'level');
  assert.equal(qrMatrix('a'.repeat(QR_MAX_BYTES)).ok, true); assert.equal(qrMatrix('a'.repeat(QR_MAX_BYTES + 1)).reason, 'tooLong');
  assert.ok(qrMatrix('a'.repeat(300), 'H').size > qrMatrix('a'.repeat(300), 'L').size);
  const svg = qrSvg(r.matrix, { px: 200, label: '<x>' }); assert.ok(svg.startsWith('<svg') && !/style=|<script|href=|<x>/.test(svg) && svg.includes('&lt;x&gt;') && svg.includes('width="200"'));
  assert.equal(wifiPayload({ ssid: 'My;Net', password: 'p:a,s"s\\', security: 'WPA' }), String.raw`WIFI:T:WPA;S:My\;Net;P:p\:a\,s\"s\\;;`);
  assert.equal(wifiPayload({ ssid: 'Open', security: 'nopass' }), 'WIFI:T:nopass;S:Open;;'); assert.equal(wifiPayload({ ssid: ' ' }), null);
  assert.equal(normalizeUrl('saudapulse.kz/app'), 'https://saudapulse.kz/app'); assert.equal(normalizeUrl('http://a.kz'), 'http://a.kz'); assert.equal(normalizeUrl('tel:+77010000000'), 'tel:+77010000000');
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:1', 'data:text/html,x', 'file:///etc/passwd', 'not a url', 'ftp://x.kz', '']) assert.equal(normalizeUrl(bad), null, bad);
});

/* ------------------------------------------------------------------ CSV / XLSX I/O ------------------------------------------------------------------ */
await t('csv: BOM, delimiter detection, quotes, line breaks in cells, CRLF, trailing blanks, limits; export neutralises formulas', () => {
  assert.deepEqual(parseCsv('﻿a;b\r\n"x;1";"q""z"\n3;4\n\n\n'), [['a', 'b'], ['x;1', 'q"z'], ['3', '4']]);
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]); assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a;b\n"line1\nline2";2'), [['a', 'b'], ['line1\nline2', '2']]); assert.deepEqual(parseCsv('a;b\r1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv(''), []); assert.deepEqual(parseCsv('a;;c\n;;'), [['a', '', 'c']]);
  assert.equal(detectDelimiter('"a,b";c'), ';'); assert.equal(detectDelimiter('single'), ';');
  assert.throws(() => parseCsv(Array.from({ length: LIMITS.maxRows + 5 }, () => 'x').join('\n')), (e) => e.code === 'tooManyRows');
  assert.throws(() => parseCsv(Array.from({ length: 101 }, (_, i) => i).join(';')), (e) => e.code === 'tooManyCols');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)"); assert.equal(csvCell('@x'), "'@x"); assert.equal(csvCell('-5'), '-5'); assert.equal(csvCell('-abc'), "'-abc"); assert.equal(csvCell('+7701'), "'+7701"); assert.equal(csvCell('a;b'), '"a;b"'); assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(toCsv([['a', 'b'], [1, null]], { bom: false }), 'a;b\r\n1;\r\n'); assert.ok(toCsv([['x']]).startsWith('﻿'));
  assert.deepEqual(parseCsv(toCsv([['Кол-во', '=cmd|x'], ['a;b', 'c"d']])), [['Кол-во', "'=cmd|x"], ['a;b', 'c"d']]);
});
await t('xlsx: write → read round trip (Cyrillic/Kazakh, XML specials, numbers, formulas keep cached text), deterministic bytes, frozen header', async () => {
  const sheets = [{ name: 'Прайс & <1>', rows: [[{ v: 'Артикул', s: 'header' }, { v: 'Сома', s: 'header' }], ['A&B<1>"\'', 1234.5], ['Қазақша: ә ғ қ ң ө ұ ү һ і', { v: 10, f: 'B2*2' }], ['с\nпереносом', 0], ['', 5]], widths: [20, 12], freezeHeader: true }];
  const a = writeXlsx(sheets), b = writeXlsx(sheets);
  assert.deepEqual(a, b);
  const r = await readXlsx(a);
  assert.equal(r.sheets[0].name, 'Прайс & <1>');
  assert.deepEqual(r.sheets[0].rows, [['Артикул', 'Сома'], ['A&B<1>"\'', '1234.5'], ['Қазақша: ә ғ қ ң ө ұ ү һ і', '10'], ['с\nпереносом', '0'], ['', '5']]);
  assert.ok(zipEntries(a).has('xl/worksheets/sheet1.xml'));
  assert.deepEqual((await readXlsx(writeXlsx([{ name: 'a', rows: [['x']] }, { name: 'b', rows: [['y']] }]), { allSheets: true })).sheets.map((s) => s.rows[0][0]), ['x', 'y']);
});
await t('xlsx: reads a file produced by another writer (openpyxl): shared strings, numeric barcode, entities, empty row, first visible sheet only', async () => {
  const r = await readXlsx(fs.readFileSync(path.join(ROOT, 'tests/fixtures/trade/products-openpyxl.xlsx')));
  assert.equal(r.sheets.length, 1); assert.equal(r.sheets[0].name, 'Прайс');
  const rows = r.sheets[0].rows;
  assert.deepEqual(rows[0], ['Артикул', 'Наименование', 'Цена, ₸', 'Остаток', 'Штрихкод']);
  assert.deepEqual(rows[1], ['A-001', 'Футболка "Basic" <белая> & M', '4500.5', '10', '4870000000012']);
  assert.deepEqual(rows[2], ['A-002', 'Чехол  для телефона ', '1200', '0', '4006381333931']);   // numeric cell stays a full 13-digit string
  assert.deepEqual(rows[4], ['', 'Без артикула', '-5', '2.5', '']);
  assert.equal(rows[6][2], '99999999999.99'); assert.equal(rows[6][4], '96385074'); assert.equal(rows.length, 7);   // formula =1+1 (A8) written by openpyxl without a cached value → blank → trailing empty row trimmed, never a fake 0
});
await t('xlsx: handcrafted variants — rich-text shared strings, 4.87E+12, booleans, errors, inlineStr, no cell refs, hidden first sheet, sheet found without rels', async () => {
  const head = '<?xml version="1.0"?>';
  const mk = (extra = {}, sheetXml, wb) => zipStore(Object.entries({
    'xl/workbook.xml': wb ?? `${head}<workbook xmlns:r="x"><sheets><sheet name="Hidden" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Main" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
    'xl/sharedStrings.xml': `${head}<sst><si><t>Plain</t></si><si><r><t>Rich </t></r><r><t>text</t></r></si><si><t>Ph</t><rPh sb="0" eb="1"><t>IGNORED</t></rPh></si></sst>`,
    'xl/worksheets/sheet1.xml': `${head}<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>hidden</t></is></c></row></sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': sheetXml, ...extra,
  }).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  const sheet = `${head}<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2"><v>4.87E+12</v></c><c r="B2" t="b"><v>1</v></c><c r="C2" t="e"><v>#DIV/0!</v></c><c r="D2" t="inlineStr"><is><t>a&amp;b&#10;&lt;&#x41;</t></is></c><c r="E2"><v>0.30000000000000004</v></c></row><row r="4"><c r="B4" t="str"><v>fx</v></c></row></sheetData></worksheet>`;
  const r = await readXlsx(mk({}, sheet));
  assert.equal(r.sheets[0].name, 'Main');
  assert.deepEqual(r.sheets[0].rows, [['Plain', 'Rich text', 'Ph', '', ''], ['4870000000000', 'TRUE', '', 'a&b\n<A', '0.3'], ['', '', '', '', ''], ['', 'fx', '', '', '']]);
  const noRef = `${head}<worksheet><sheetData><row><c t="inlineStr"><is><t>p</t></is></c><c t="inlineStr"><is><t>q</t></is></c></row></sheetData></worksheet>`;
  assert.deepEqual((await readXlsx(mk({}, noRef))).sheets[0].rows[0].slice(0, 2), ['p', 'q']);
  const bare = zipStore([['xl/workbook.xml', new TextEncoder().encode(`${head}<workbook><sheets/></workbook>`)], ['xl/worksheets/sheet1.xml', new TextEncoder().encode(noRef)]]);
  assert.deepEqual((await readXlsx(bare)).sheets[0].rows[0].slice(0, 2), ['p', 'q']);
});
await t('xlsx: hostile / broken input fails with a code, never hangs (zip bomb, not a zip, truncated, encrypted, zip64, no workbook, oversized, huge sheet)', async () => {
  const code = async (p) => { try { await p; return null; } catch (e) { assert.ok(e instanceof SheetError, String(e)); return e.code; } };
  const enc = (s) => new TextEncoder().encode(s);
  const bomb = zipDeflate([['xl/workbook.xml', Buffer.alloc(LIMITS.maxUnzippedBytes + 10 * 1048576, 0x20)]], { 'xl/workbook.xml': 100 });   // header LIES (100 bytes), real output 50 MB of spaces
  const t0 = Date.now(); assert.equal(await code(readXlsx(bomb)), 'tooBig'); assert.ok(Date.now() - t0 < 5000, 'bomb aborted quickly');
  assert.equal(await code(readXlsx(enc('this is not a zip file at all, just text'))), 'notZip');
  const good = writeXlsx([{ name: 'a', rows: [['x']] }]);
  assert.equal(await code(readXlsx(good.slice(0, good.length - 30))), 'notZip');
  assert.equal(await code(readXlsx(zipStore([['hello.txt', enc('hi')]]))), 'badXlsx');
  const flagged = Uint8Array.from(good); const cdOff = new DataView(flagged.buffer).getUint32(flagged.length - 6, true); flagged[cdOff + 8] |= 1;
  assert.equal(await code(readXlsx(flagged)), 'encrypted');
  const z64 = Uint8Array.from(good); new DataView(z64.buffer).setUint32(z64.length - 6, 0xffffffff, true); assert.equal(await code(readXlsx(z64)), 'zip64');
  assert.equal(await code(readXlsx(new Uint8Array(LIMITS.maxFileBytes + 1))), 'tooBig');
  const many = `<worksheet><sheetData>${Array.from({ length: 3 }, (_, i) => `<row r="${LIMITS.maxRows + 5 + i}"><c r="A${LIMITS.maxRows + 5 + i}" t="inlineStr"><is><t>x</t></is></c></row>`).join('')}</sheetData></worksheet>`;
  assert.equal(await code(readXlsx(zipStore([['xl/workbook.xml', enc('<workbook><sheets><sheet name="s" r:id="rId1"/></sheets></workbook>')], ['xl/_rels/workbook.xml.rels', enc('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')], ['xl/worksheets/sheet1.xml', enc(many)]]))), 'tooManyRows');
});

/* ------------------------------------------------------------------ table logic ------------------------------------------------------------------ */
await t('mapping: RU / KZ / EN header names, punctuation, prefix match, no double use of a column', () => {
  assert.deepEqual(autoMap(['Артикул', 'Наименование', 'Цена, ₸', 'Количество, шт', 'Штрих-код (EAN)']), { sku: 0, name: 1, price: 2, qty: 3, barcode: 4, brand: -1, revenue: -1, profit: -1 });
  assert.deepEqual(autoMap(['SKU', 'Name', 'Price', 'Qty', 'Barcode', 'Brand']), { sku: 0, name: 1, price: 2, qty: 3, barcode: 4, brand: 5, revenue: -1, profit: -1 });
  const kk = autoMap(['Артикул', 'Атауы', 'Бағасы', 'Қалдық', 'Штрихкод']); assert.deepEqual([kk.sku, kk.name, kk.price, kk.qty, kk.barcode], [0, 1, 2, 3, 4]);
  const wh = autoMap(warehouseCsvRows('ru')[0]); assert.deepEqual([wh.sku, wh.name, wh.barcode, wh.qty, wh.price], [0, 1, 2, 5, 7]);   // «Стоимость остатка» must NOT steal price
  const whk = autoMap(warehouseCsvRows('kk')[0]); assert.deepEqual([whk.sku, whk.name, whk.barcode, whk.qty, whk.price], [0, 1, 2, 5, 7]);
  const rev = autoMap(['Артикул', 'Выручка', 'Прибыль'], ['sku', 'revenue', 'profit']); assert.deepEqual(rev, { sku: 0, revenue: 1, profit: 2 });
  assert.equal(autoMap(['Цена', 'Цена']).price, 0);
  assert.deepEqual(Object.values(autoMap(['ёё', '', 'x'])), [-1, -1, -1, -1, -1, -1, -1, -1]);
});
await t('validator: every issue code with row numbers, duplicates (case/space-insensitive sku, barcode by digits), blank rows skipped, clean file passes', () => {
  const rows = [['Артикул', 'Наименование', 'Цена', 'Остаток', 'Штрихкод'],
    ['A-1', 'Good', '1 500,50', '3', '4006381333931'],      // 2 ok (RU decimal comma + nbsp-free space)
    ['', '', '', '', ''],                                    // 3 blank → skipped
    ['a-1 ', ' Double  space', '0', '-1', '4006381333932'],  // 4 dup sku (case/space), whitespace, price 0, qty negative, bad check digit
    ['A-3', '', 'abc', '2.5', '4006381333931'],              // 5 name empty, price NaN, qty not integer, barcode duplicate
    ['', 'No sku', '', 'x', '123'],                          // 6 sku empty, price empty, qty NaN, barcode bad length
    ['A-6', 'Fine', '10', '', ''],                           // 7 qty empty
  ];
  const r = validateProducts(tbl(rows), autoMap(rows[0]));
  const at = (row, code) => r.issues.some((i) => i.row === row && i.code === code);
  for (const [row, code] of [[4, 'skuDuplicate'], [4, 'whitespace'], [4, 'priceNotPositive'], [4, 'qtyNegative'], [4, 'barcodeBad'], [5, 'nameEmpty'], [5, 'priceNotNumber'], [5, 'qtyNotInteger'], [5, 'barcodeDuplicate'], [6, 'skuEmpty'], [6, 'priceEmpty'], [6, 'qtyNotNumber'], [6, 'barcodeBad'], [7, 'qtyEmpty']]) assert.ok(at(row, code), `${row} ${code}`);
  assert.equal(r.issues.find((i) => i.code === 'skuDuplicate').ref, 2); assert.equal(r.issues.find((i) => i.code === 'barcodeDuplicate').ref, 2);
  assert.equal(r.issues.find((i) => i.row === 4 && i.code === 'barcodeBad').reason, 'check'); assert.equal(r.issues.find((i) => i.row === 4 && i.code === 'barcodeBad').expected, 1);
  assert.ok(!r.issues.some((i) => i.row === 2 || i.row === 3), 'row 2 clean, row 3 blank'); assert.equal(r.stats.rows, 5); assert.equal(r.stats.blank, 1); assert.equal(r.stats.rowsWithErrors, 4);
  assert.equal(r.issues.find((i) => i.code === 'whitespace').severity, 'warning');
  const warnOnly = validateProducts(tbl([['Артикул', 'Наименование'], ['A', ' x ']]), { sku: 0, name: 1, price: -1, qty: -1, barcode: -1 }); assert.equal(warnOnly.stats.rowsWithErrors, 0); assert.equal(warnOnly.stats.rowsWithWarnings, 1);
  const clean = validateProducts(tbl([['Артикул', 'Наименование', 'Цена', 'Остаток', 'Штрихкод'], ['A', 'N', '10', '1', ''], ['B', 'M', '20,5', '0', '96385074']]), { sku: 0, name: 1, price: 2, qty: 3, barcode: 4 }); assert.deepEqual(clean.issues, []);
});
await t('dedupe: first/last, case + space folding, multi-column key, empty key never duplicate, blank rows, order and cells preserved', () => {
  const rows = [['sku', 'name'], ['A-1', 'x'], ['a-1', 'y'], [' A-1  ', 'z'], ['', 'e1'], ['', 'e2'], ['B', 'x'], ['', ''], ['b', 'w']];
  let r = dedupe(tbl(rows), [0]);
  assert.deepEqual(r.kept.map((x) => x.n), [2, 5, 6, 7]); assert.deepEqual(r.removed.map((x) => [x.n, x.dupOf]), [[3, 2], [4, 2], [9, 7]]); assert.equal(r.groups, 2); assert.equal(r.blank, 1);
  r = dedupe(tbl(rows), [0], { keep: 'last' }); assert.deepEqual(r.kept.map((x) => x.n), [4, 5, 6, 9]); assert.deepEqual(r.removed.map((x) => [x.n, x.dupOf]), [[2, 4], [3, 4], [7, 9]]);
  r = dedupe(tbl(rows), [0], { ignoreCase: false, collapseSpaces: false }); assert.deepEqual(r.removed, []);
  r = dedupe(tbl(rows), [0, 1]); assert.equal(r.removed.length, 0);
  r = dedupe(tbl([['a', 'b'], ['1', 'x'], ['1', 'x'], ['1', 'y']]), [0, 1]); assert.deepEqual(r.removed.map((x) => x.n), [3]);
  assert.deepEqual(dedupe(tbl([['a']]), [0]).kept, []);
  assert.equal(dedupe(tbl([['a'], ['ё'], ['Ё']]), [0]).removed.length, 1);   // case folding works for Cyrillic
});
await t('abcInput: same sku summed in tiyn, name fallback, skipped rows reported by reason, profit column optional', () => {
  const rows = [['Артикул', 'Наименование', 'Выручка', 'Прибыль'], ['A', 'Alpha', '0,1', '0.05'], ['A', '', '0,2', '0.05'], ['', 'NoSku', '50', ''], ['', '', '5', ''], ['B', 'Beta', 'abc', ''], ['C', 'Gamma', '-3', ''], ['D', 'Delta', '0', '']];
  const m = autoMap(rows[0], ['sku', 'name', 'revenue', 'profit']);
  const r = abcInput(tbl(rows), m);
  assert.deepEqual(r.items, [{ key: 'A', name: 'Alpha', revenue: 0.3, profit: 0.1 }, { key: 'NoSku', name: 'NoSku', revenue: 50, profit: null }]);
  assert.deepEqual(r.skipped.map((x) => [x.row, x.reason]), [[5, 'keyEmpty'], [6, 'revenueInvalid'], [7, 'revenueNotPositive'], [8, 'revenueNotPositive']]);
  assert.deepEqual(abcInput(tbl(rows), { ...m, profit: -1 }).items[0], { key: 'A', name: 'Alpha', revenue: 0.3 });
});

/* ------------------------------------------------------------------ ABC = Stage 10 engine ------------------------------------------------------------------ */
await t('ABC: runAbc == Stage 10 abcAnalysis (300 random lists, both metrics): same order, classes, shares; money in tiyn → tenge only', () => {
  let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 300; k++) {
    const items = Array.from({ length: 1 + Math.floor(rnd() * 40) }, (_, i) => ({ key: `K${i}`, name: `N${i}`, revenue: Math.round(rnd() * 1e7) / 100 + 0.01, profit: rnd() < 0.2 ? null : Math.round((rnd() - 0.3) * 1e6) / 100 }));
    for (const metric of ['revenue', 'contribution']) {
      const direct = abcAnalysis(items.map((i) => ({ key: i.key, name: i.name, revenue: toMinor(i.revenue), contribution: i.profit == null ? null : toMinor(i.profit) })), metric);
      const mine = runAbc(items, metric);
      assert.deepEqual(mine.rows.map((r) => [r.key, r.class]), direct.rows.map((r) => [r.key, r.class]));
      assert.deepEqual(mine.rows.map((r) => r.value), direct.rows.map((r) => fromMinor(r.value)));
      mine.rows.forEach((r, i) => { assert.ok(Math.abs(r.sharePct - direct.rows[i].share * 100) <= 0.0051, 'share'); assert.ok(Math.abs(r.cumulativePct - direct.rows[i].cumulative * 100) <= 0.0051, 'cumulative'); });
      assert.equal(mine.total, fromMinor(direct.total)); assert.equal(mine.excluded, direct.excluded);
      assert.equal(mine.counts.A + mine.counts.B + mine.counts.C, mine.rows.length);
    }
  }
});
await t('ABC: hand-checked example + boundaries (class by cumulative share BEFORE the item: <80 A, <95 B, else C), ties by key, empty list', () => {
  const r = runAbc([{ key: 'a', name: 'A', revenue: 700 }, { key: 'b', name: 'B', revenue: 200 }, { key: 'c', name: 'C', revenue: 60 }, { key: 'd', name: 'D', revenue: 40 }]);
  assert.deepEqual(r.rows.map((x) => x.class), ['A', 'A', 'B', 'C']); assert.deepEqual(r.rows.map((x) => x.cumulativePct), [70, 90, 96, 100]); assert.deepEqual(r.shareByClass, { A: 90, B: 6, C: 4 }); assert.equal(r.total, 1000);
  const ten = runAbc(Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, name: `n${i}`, revenue: 100 })));   // equal shares, ties by key: share BEFORE the item 0,10…70 → A (8), 80 and 90 → B
  assert.equal(ten.rows.map((x) => x.class).join(''), 'AAAAAAAABB'); assert.equal(ten.rows[0].key, 'k0'); assert.equal(ten.rows[9].key, 'k9');
  const twenty = runAbc(Array.from({ length: 20 }, (_, i) => ({ key: `k${String(i).padStart(2, '0')}`, name: 'n', revenue: 50 })));   // 5 % each: before 0…75 → A (16), 80/85/90 → B, 95 → C (exactly on the boundary)
  assert.equal(twenty.rows.map((x) => x.class).join(''), 'A'.repeat(16) + 'BBB' + 'C');
  const empty = runAbc([]); assert.deepEqual(empty.rows, []); assert.equal(empty.total, 0);
  assert.deepEqual(runAbc([{ key: 'x', name: 'x', revenue: 5 }]).rows.map((x) => x.class), ['A']);
});
await t('ABC: not re-implemented — trade modules hold no class thresholds and only calc-adapter imports shared/', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'site-tools/core')).filter((x) => /^trade-.*\.js$/.test(x))) {
    const src = fs.readFileSync(path.join(ROOT, 'site-tools/core', f), 'utf8');
    assert.ok(!/from\s+['"][^'"]*shared\//.test(src), `${f} must not import shared/`);
  }
  for (const f of ['trade-table.js', 'trade-page.js', 'trade-templates.js']) {   // the files that handle ABC data must not classify
    const code = fs.readFileSync(path.join(ROOT, 'site-tools/core', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.ok(!/[<>]=?\s*(?:80|95)\b|\?\s*'A'|class\s*[:=]\s*['"][ABC]['"]|limits\.[ab]\b/.test(code), `${f} must not carry ABC thresholds/classes`);
  }
  assert.ok(/abcAnalysis/.test(fs.readFileSync(path.join(ROOT, 'site-tools/core/calc-adapter.js'), 'utf8')));
});

/* ------------------------------------------------------------------ procurement ------------------------------------------------------------------ */
await t('procurement: golden values, rounding order (MOQ then packs), fractional sales without float drift, zero stock, enough stock, cost in whole tiyn, validation', () => {
  const run = (v) => runTool(toolBySlug('procurement-calculator'), v);
  let r = run({ dailySales: '3,5', leadTimeDays: '7', coverDays: '30', safetyDays: '3', stock: '20', inTransit: '10', packSize: '12', moq: '24', unitCost: '1500' });
  assert.equal(val(r, 'order'), 120); assert.equal(val(r, 'packs'), 10); assert.equal(val(r, 'orderCost'), 180000); assert.equal(val(r, 'target'), 140); assert.equal(val(r, 'reorderPoint'), 35); assert.equal(val(r, 'available'), 30); assert.equal(val(r, 'daysOfStock'), 5.71); assert.equal(val(r, 'belowReorder'), 'shell.yes');
  r = run({ dailySales: '0.1', coverDays: '30' }); assert.equal(val(r, 'order'), 3);                       // 0.1 × 30 = 3.0000000000000004 in floats → still 3
  r = run({ dailySales: '2', coverDays: '10', stock: '20' }); assert.equal(val(r, 'order'), 0); assert.equal(val(r, 'belowReorder'), 'shell.no'); assert.ok(!r.rows.some((x) => x.key === 'orderCost' || x.key === 'packs'));
  r = run({ dailySales: '2', coverDays: '10', stock: '25', moq: '50' }); assert.equal(val(r, 'order'), 0);   // nothing needed → MOQ does not force an order
  r = run({ dailySales: '2', coverDays: '10', moq: '50' }); assert.equal(val(r, 'order'), 50);
  r = run({ dailySales: '2', coverDays: '10', packSize: '15', moq: '16' }); assert.equal(val(r, 'order'), 30);   // need 20 → MOQ 20 stays → 2 packs of 15
  r = run({ dailySales: '0', coverDays: '10' }); assert.equal(val(r, 'order'), 0); assert.ok(!r.rows.some((x) => x.key === 'daysOfStock'));
  r = run({ dailySales: '1.5', coverDays: '10', unitCost: '0.01' }); assert.equal(val(r, 'order'), 15); assert.equal(val(r, 'orderCost'), 0.15);
  for (const bad of [{ dailySales: '-1', coverDays: '5' }, { dailySales: '1', coverDays: '0' }, { dailySales: '1' }, { dailySales: '1', coverDays: '5.5' }, { dailySales: '1', coverDays: '5', packSize: '0' }, { dailySales: '1', coverDays: '5', stock: '-2' }, { dailySales: 'x', coverDays: '5' }]) assert.equal(run(bad).ok, false, JSON.stringify(bad));
  assert.equal(procurementPlan({ dailySales: 1, coverDays: 0 }), null);
  let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;   // invariants over 1000 random plans
  for (let i = 0; i < 1000; i++) {
    const v = { dailySales: Math.round(rnd() * 500) / 10, leadTimeDays: Math.floor(rnd() * 40), coverDays: 1 + Math.floor(rnd() * 60), safetyDays: Math.floor(rnd() * 10), stock: Math.floor(rnd() * 300), inTransit: Math.floor(rnd() * 100), packSize: rnd() < 0.5 ? 1 + Math.floor(rnd() * 24) : undefined, moq: rnd() < 0.5 ? 1 + Math.floor(rnd() * 100) : undefined };
    const p = procurementPlan(v);
    assert.ok(Number.isInteger(p.order) && p.order >= 0);
    if (p.need === 0) assert.equal(p.order, 0); else { assert.ok(p.order >= p.need); assert.ok(p.order >= (v.moq ?? 0)); if (v.packSize > 1) assert.equal(p.order % v.packSize, 0); assert.ok(p.order < Math.max(p.need, v.moq ?? 0) + (v.packSize ?? 1)); }
    assert.ok(p.available + p.order >= p.target - 1e-6);
  }
});

/* ------------------------------------------------------------------ price tags ------------------------------------------------------------------ */
await t('tags: header-mapped and positional input, copies, error codes with row numbers, limits, XSS-safe markup, presets + @page rules', () => {
  let r = tagItems([['Наименование', 'Цена', 'Штрихкод', 'Количество'], ['Футболка', '4 500,50', '4006381333931', '3'], ['Чехол', '1200', '', ''], ['', '5', '', ''], ['Bad', 'x', '', ''], ['Copies', '1', '', '0'], ['BC', '1', '4006381333932', ''], ['', '', '', '']]);
  assert.deepEqual(r.items.map((i) => [i.name, i.price, i.barcode, i.copies]), [['Футболка', 4500.5, '4006381333931', 3], ['Чехол', 1200, '', 1]]); assert.equal(r.total, 4);
  assert.deepEqual(r.errors.map((e) => [e.row, e.code]), [[4, 'nameEmpty'], [5, 'priceBad'], [6, 'copiesBad'], [7, 'barcodeBad']]);
  r = tagItems([['A', '10', '96385074', '2'], ['B', '0']]); assert.equal(r.items.length, 2); assert.equal(r.total, 3);
  assert.equal(tagItems([['A', '1', '', '101']]).errors[0].code, 'copiesBad'); assert.equal(tagItems([['A', '-1']]).errors[0].code, 'priceBad');
  assert.equal(tagItems([['A', '1', '', '100'], ['B', '1', '', '100'], ['C', '1', '', '100'], ['D', '1', '', '100'], ['E', '1', '', '100'], ['F', '1', '', '1']]).tooMany, MAX_TAGS < 501 ? true : false);
  const html = renderTags([{ name: '<img src=x onerror=alert(1)>', price: 99.9, barcode: '4006381333931', copies: 2 }, { name: 'Z', price: 1, barcode: '', copies: 1 }], { preset: '58x40', money: (n) => `${n} ₸` });
  assert.equal((html.match(/<article class="tag">/g) || []).length, 3); assert.ok(!/<img/.test(html) && html.includes('&lt;img') && !/style=|<script|onerror=alert/.test(html.replaceAll('&lt;img src=x onerror=alert(1)&gt;', '')));
  assert.equal((html.match(/<svg/g) || []).length, 2); assert.ok(html.includes('99.9 ₸') && html.includes('data-preset="58x40"') && html.includes('tags--p58x40'));
  assert.ok(!renderTags([{ name: 'x', price: 1, barcode: '4006381333931', copies: 1 }], { showBarcode: false }).includes('<svg'));
  assert.ok(renderTags([{ name: 'x', price: 1, barcode: '', copies: 1 }], { preset: 'a4-3x8' }).includes('tags--pa4_3x8')); assert.throws(() => renderTags([], { preset: 'nope' }), RangeError);
  assert.equal(pageRule('58x40'), '@page{size:58mm 40mm;margin:0}'); assert.equal(pageRule('100x70'), '@page{size:100mm 70mm;margin:0}'); assert.equal(pageRule('a4-3x8'), '@page{size:A4;margin:0}');
  const css = fs.readFileSync(path.join(ROOT, 'site-tools/core/tools.css'), 'utf8');
  for (const [k, p] of Object.entries(TAG_PRESETS)) assert.ok(css.includes(`.tags--p${k.replace(/[^a-z0-9]/gi, '_')} .tag{width:${p.w}mm;height:${p.h}mm}`), `css geometry ${k}`);
  assert.equal(TAG_PRESETS['a4-3x8'].w * 3, 210); assert.ok(TAG_PRESETS['a4-3x8'].h * 8 <= 297);
});

/* ------------------------------------------------------------------ templates ------------------------------------------------------------------ */
await t('templates: RU + KZ workbooks open with our reader, headers map to the validator fields, sample rows pass the validator, formulas present, CSV matches', async () => {
  for (const lang of ['ru', 'kk']) {
    const wb = writeXlsx(warehouseSheets(lang)), ex = writeXlsx(expenseSheets(lang));
    const w = (await readXlsx(wb, { allSheets: true })).sheets, e = (await readXlsx(ex, { allSheets: true })).sheets;
    assert.equal(w.length, 3); assert.equal(e.length, 3);
    const data = w[0].rows.filter((r) => r.some(Boolean));
    assert.equal(data.length, 3); assert.deepEqual(data[0], warehouseCsvRows(lang)[0]);
    const m = autoMap(data[0]); assert.ok(m.sku >= 0 && m.name >= 0 && m.barcode >= 0 && m.qty >= 0 && m.price >= 0);
    assert.deepEqual(validateProducts(tbl(data), m).issues.filter((i) => i.severity === 'error'), [], `${lang} sample rows are valid`);
    assert.deepEqual(data.slice(1).map((r) => r[8]), ['87500', '2400']);                                  // cached formula values = stock × price
    const sheetXml = new TextDecoder().decode(await (async () => { const { zipRead } = await import('../../site-tools/core/trade-sheet-io.js'); const en = zipEntries(wb); return zipRead(wb, en, 'xl/worksheets/sheet1.xml', { left: 1e9 }); })());
    assert.ok(sheetXml.includes('<f>IF(F2=&quot;&quot;') === false && sheetXml.includes('<f>IF(F2="","",F2*H2)</f>'), 'row formula'); assert.ok(sheetXml.includes('<pane ySplit="1"'));
    assert.equal(e[0].rows[0].length, 8); assert.deepEqual(e[0].rows[0], expenseCsvRows(lang)[0]);
    assert.deepEqual(e[1].rows.at(-1).slice(1, 2), ['495000']); assert.equal(e[1].rows.length, 10);
    assert.deepEqual(expenseCsvRows(lang)[1][0], '2026-01-15'); assert.equal(warehouseCsvRows(lang)[1][8], 87500);
    assert.deepEqual(writeXlsx(warehouseSheets(lang)), wb);
  }
  assert.notDeepEqual(warehouseCsvRows('ru')[0], warehouseCsvRows('kk')[0]); assert.notDeepEqual(expenseCsvRows('ru')[0], expenseCsvRows('kk')[0]);
});

/* ------------------------------------------------------------------ performance / isolation ------------------------------------------------------------------ */
await t('performance: a 50 000-row Excel file (deflate, as Excel writes it) is read, validated, de-duplicated and ABC-ed in a few seconds; our own writer handles 15 000 rows', async () => {
  const N = 50000, t0 = Date.now(), enc = new TextEncoder();
  const cell = (c, r, v) => (typeof v === 'number' ? `<c r="${c}${r}"><v>${v}</v></c>` : `<c r="${c}${r}" t="inlineStr"><is><t>${v}</t></is></c>`);
  const sheet = `<worksheet><sheetData>${Array.from({ length: N }, (_, i) => { const r = i + 1; return `<row r="${r}">${i === 0 ? ['Артикул', 'Наименование', 'Цена', 'Остаток', 'Штрихкод', 'Выручка'].map((h, k) => cell('ABCDEF'[k], r, h)).join('') : [cell('A', r, `S${i % 40000}`), cell('B', r, `Товар ${i}`), cell('C', r, 100 + (i % 900)), cell('D', r, i % 50), cell('E', r, '4006381333931'), cell('F', r, 1 + ((i * 37) % 10000))].join('')}</row>`; }).join('')}</sheetData></worksheet>`;
  const big = zipDeflate([['xl/workbook.xml', enc.encode('<workbook><sheets><sheet name="p" r:id="rId1"/></sheets></workbook>')], ['xl/_rels/workbook.xml.rels', enc.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')], ['xl/worksheets/sheet1.xml', enc.encode(sheet)]]);
  assert.ok(big.length < LIMITS.maxFileBytes, `fixture ${big.length} B`);
  const back = (await readXlsx(big)).sheets[0].rows; assert.equal(back.length, N);
  const tb = tbl(back); const m = autoMap(back[0], ['sku', 'name', 'price', 'qty', 'barcode', 'revenue']);
  assert.ok(validateProducts(tb, m).issues.length > 0);
  assert.equal(dedupe(tb, [m.sku]).removed.length, N - 1 - 40000);
  const abc = runAbc(abcInput(tb, m).items); assert.ok(abc.rows.length > 30000);
  const mine = writeXlsx([{ name: 'p', rows: back.slice(0, 15000) }]); assert.equal((await readXlsx(mine)).sheets[0].rows.length, 15000);
  const ms = Date.now() - t0; console.log(`   (${ms} ms, file ${Math.round(big.length / 1024)} KiB zipped)`); assert.ok(ms < 8000, `${ms} ms`);
});
await t('isolation: allow-list passes with the new modules; the vendored QR module is hash-pinned; no network/storage API in any new file', () => {
  const iso = checkIsolation(); assert.deepEqual(iso.errors, []); assert.ok(iso.files.some((f) => f.endsWith('trade-page.js')) && iso.files.some((f) => f.endsWith('trade-qr.js')));
  assert.deepEqual(Object.keys(VENDOR_MODULES), ['qrcode.module.js']);
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'site-tools/vendor/qrcode.module.js'))).digest('hex'), VENDOR_MODULES['qrcode.module.js']);
  assert.equal(fs.readFileSync(path.join(ROOT, 'site-tools/vendor/qrcode.module.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'vendor/qrcode/qrcode.mjs'), 'utf8'), 'same file as the extension uses');
  for (const f of fs.readdirSync(path.join(ROOT, 'site-tools/core')).filter((x) => /^trade-/.test(x))) {
    const code = fs.readFileSync(path.join(ROOT, 'site-tools/core', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/.*$/gm, '$1');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|document\.cookie|\.style\.|setAttribute\(\s*['"]style|innerHTML\s*=\s*[^`'"]*\bhttp/.test(code), `${f}: forbidden API`);
  }
  const page = fs.readFileSync(path.join(ROOT, 'site-tools/core/trade-page.js'), 'utf8');
  assert.ok(!/\bstyle=/.test(page.replace(/aria-label/g, '')) && !/\.style\b/.test(page), 'no inline style (CSP style-src self)');
  assert.ok(/\.arrayBuffer\(\)|\.text\(\)/.test(page) && !/FormData|\.upload|navigator\.sendBeacon/.test(page));
});

console.log(`site-tools-trade: ${n} checks`);
