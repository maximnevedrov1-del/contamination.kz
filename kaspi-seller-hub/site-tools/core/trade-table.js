/**
 * SaudaPulse Tools — table logic for the seller's product lists (pure; rows are arrays of strings as read by trade-sheet-io.js).
 *   header → field mapping (RU / KZ / EN names), product-sheet validation, duplicate removal, ABC input preparation.
 * No DOM, no storage, no network. ABC maths is NOT here: Stage 10 `abcAnalysis` runs through calc-adapter.js (D-050).
 */
import { parseNumber } from './i18n.js';
import { validateGtin } from './trade-barcode.js';

/** letters+digits only, lower-case: «Цена, ₸» → «цена», «Кол-во» → «колво», «Штрих-код (EAN)» → «штрихкодean». */
export const normHeader = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');

export const ALIASES = Object.freeze({
  sku: ['артикул', 'sku', 'кодтовара', 'код', 'артикулпродавца', 'арт', 'өнімкоды', 'тауаркоды', 'артикулsku'],
  name: ['наименование', 'название', 'товар', 'наименованиетовара', 'name', 'title', 'атауы', 'тауар', 'тауараты', 'тауаратауы', 'өніматауы'],
  price: ['цена', 'ценапродажи', 'закупочнаяцена', 'стоимость', 'price', 'баға', 'бағасы', 'сатубағасы', 'сатыпалубағасы'],
  qty: ['количество', 'колво', 'остаток', 'qty', 'quantity', 'stock', 'саны', 'қалдық', 'қалдығы', 'сан'],
  barcode: ['штрихкод', 'штрихкодтар', 'gtin', 'ean', 'barcode', 'шк'],
  brand: ['бренд', 'brand', 'марка'],
  revenue: ['выручка', 'сумма', 'оборот', 'продажи', 'revenue', 'sales', 'amount', 'түсім', 'сатылым', 'сомасы', 'сома', 'сатылымсомасы'],
  profit: ['прибыль', 'валоваяприбыль', 'profit', 'пайда'],
});

/** @returns {Record<string, number>} field → column index (-1 when absent). Exact header match first, then "header starts with alias" (e.g. «Количество, шт»). */
export function autoMap(headers, wanted = Object.keys(ALIASES)) {
  const norm = headers.map(normHeader);
  const taken = new Set();
  const map = Object.fromEntries(wanted.map((f) => [f, -1]));
  for (const pass of ['exact', 'prefix']) {
    for (const f of wanted) {
      if (map[f] >= 0) continue;
      const i = norm.findIndex((h, k) => !taken.has(k) && h !== '' && ALIASES[f].some((a) => (pass === 'exact' ? h === a : h.startsWith(a))));
      if (i >= 0) { map[f] = i; taken.add(i); }
    }
  }
  return map;
}

/** Split a parsed table into header row + data rows with their 1-based sheet row numbers. */
export function splitTable(rows) {
  const headers = rows[0] ?? [];
  const body = rows.slice(1).map((cells, i) => ({ n: i + 2, cells }));
  return { headers, body };
}

const cellOf = (row, idx) => (idx >= 0 ? String(row.cells[idx] ?? '') : '');
const isBlankRow = (row) => row.cells.every((c) => String(c ?? '').trim() === '');
const sloppy = (s) => s !== s.trim() || /\s{2,}/.test(s);

/**
 * Product-sheet validation. Codes (RU/KZ texts live in the locale files):
 *  errors  : skuEmpty nameEmpty priceEmpty priceNotNumber priceNotPositive qtyEmpty qtyNotNumber qtyNotInteger qtyNegative barcodeBad skuDuplicate barcodeDuplicate
 *  warnings: whitespace
 * @returns {{issues:{row:number, field:string, code:string, severity:'error'|'warning', value:string, ref?:number, reason?:string, expected?:number}[], stats:{rows:number, blank:number, rowsWithErrors:number, rowsWithWarnings:number, byCode:Record<string,number>}}}
 */
export function validateProducts(table, map) {
  const issues = [];
  const add = (row, field, code, value, extra = {}) => issues.push({ row: row.n, field, code, severity: code === 'whitespace' ? 'warning' : 'error', value, ...extra });
  const seenSku = new Map(), seenBar = new Map();
  let blank = 0, rows = 0;
  for (const row of table.body) {
    if (isBlankRow(row)) { blank++; continue; }
    rows++;
    if (map.sku >= 0) {
      const v = cellOf(row, map.sku), k = v.trim().toLowerCase();
      if (k === '') add(row, 'sku', 'skuEmpty', v);
      else if (seenSku.has(k)) add(row, 'sku', 'skuDuplicate', v, { ref: seenSku.get(k) });
      else seenSku.set(k, row.n);
      if (v !== '' && sloppy(v)) add(row, 'sku', 'whitespace', v);
    }
    if (map.name >= 0) {
      const v = cellOf(row, map.name);
      if (v.trim() === '') add(row, 'name', 'nameEmpty', v);
      else if (sloppy(v)) add(row, 'name', 'whitespace', v);
    }
    if (map.price >= 0) {
      const v = cellOf(row, map.price), n = parseNumber(v);
      if (v.trim() === '') add(row, 'price', 'priceEmpty', v);
      else if (n == null || Number.isNaN(n) || !Number.isFinite(n)) add(row, 'price', 'priceNotNumber', v);
      else if (n <= 0) add(row, 'price', 'priceNotPositive', v);
    }
    if (map.qty >= 0) {
      const v = cellOf(row, map.qty), n = parseNumber(v);
      if (v.trim() === '') add(row, 'qty', 'qtyEmpty', v);
      else if (n == null || Number.isNaN(n) || !Number.isFinite(n)) add(row, 'qty', 'qtyNotNumber', v);
      else if (!Number.isInteger(n)) add(row, 'qty', 'qtyNotInteger', v);
      else if (n < 0) add(row, 'qty', 'qtyNegative', v);
    }
    if (map.barcode >= 0) {
      const v = cellOf(row, map.barcode);
      if (v.trim() !== '') {
        const g = validateGtin(v);
        if (!g.ok) add(row, 'barcode', 'barcodeBad', v, { reason: g.reason, expected: g.expected });
        else {
          if (sloppy(v)) add(row, 'barcode', 'whitespace', v);
          if (seenBar.has(g.digits)) add(row, 'barcode', 'barcodeDuplicate', v, { ref: seenBar.get(g.digits) });
          else seenBar.set(g.digits, row.n);
        }
      }
    }
  }
  const byCode = {};
  for (const i of issues) byCode[i.code] = (byCode[i.code] || 0) + 1;
  const bad = new Set(issues.filter((i) => i.severity === 'error').map((i) => i.row));
  const warn = new Set(issues.filter((i) => i.severity === 'warning').map((i) => i.row));
  return { issues, stats: { rows, blank, rowsWithErrors: bad.size, rowsWithWarnings: [...warn].filter((r) => !bad.has(r)).length, byCode } };
}

/**
 * Duplicate removal. `cols` = column indexes forming the key; a row whose key cells are ALL empty is never a duplicate.
 * @param {{ignoreCase?:boolean, collapseSpaces?:boolean, keep?:'first'|'last'}} o  defaults: true, true, 'first'
 * @returns {{kept:{n:number,cells:string[]}[], removed:{n:number, dupOf:number, key:string, cells:string[]}[], blank:number, groups:number}}
 */
export function dedupe(table, cols, { ignoreCase = true, collapseSpaces = true, keep = 'first' } = {}) {
  const keyOf = (row) => {
    const parts = cols.map((c) => {
      let s = String(row.cells[c] ?? '');
      if (collapseSpaces) s = s.replace(/\s+/g, ' ').trim();
      return ignoreCase ? s.toLowerCase() : s;
    });
    return parts.every((p) => p === '') ? null : parts.join('\u0001');
  };
  const order = keep === 'last' ? [...table.body].reverse() : table.body;
  const seen = new Map(), drop = new Map();
  let blank = 0;
  for (const row of order) {
    if (isBlankRow(row)) { blank++; continue; }
    const k = keyOf(row);
    if (k == null) continue;
    if (seen.has(k)) drop.set(row.n, { dupOf: seen.get(k), key: k.replace(/\u0001/g, ' | ') });
    else seen.set(k, row.n);
  }
  const kept = [], removed = [];
  for (const row of table.body) {
    if (isBlankRow(row)) continue;
    const d = drop.get(row.n);
    if (d) removed.push({ n: row.n, ...d, cells: row.cells }); else kept.push(row);
  }
  return { kept, removed, blank, groups: new Set(removed.map((r) => r.dupOf)).size };
}

/**
 * Rows → ABC input. Same SKU (else same name) is summed. Skipped rows are reported, never silently dropped.
 * @returns {{items:{key:string,name:string,revenue:number,profit?:number}[], skipped:{row:number, reason:'keyEmpty'|'revenueInvalid'|'revenueNotPositive'}[]}}
 */
export function abcInput(table, map) {
  const by = new Map(), skipped = [];
  for (const row of table.body) {
    if (isBlankRow(row)) continue;
    const sku = cellOf(row, map.sku).trim(), name = cellOf(row, map.name).trim();
    const key = sku || name;
    if (!key) { skipped.push({ row: row.n, reason: 'keyEmpty' }); continue; }
    const rv = parseNumber(cellOf(row, map.revenue));
    if (rv == null || Number.isNaN(rv) || !Number.isFinite(rv)) { skipped.push({ row: row.n, reason: 'revenueInvalid' }); continue; }
    if (rv <= 0) { skipped.push({ row: row.n, reason: 'revenueNotPositive' }); continue; }
    const pv = map.profit >= 0 ? parseNumber(cellOf(row, map.profit)) : null;
    const it = by.get(key) ?? { key, name: name || key, revenue: 0, profit: null };
    it.revenue = Math.round((it.revenue + rv) * 100) / 100;   // sums stay in whole tiyn (no float drift)
    if (pv != null && Number.isFinite(pv)) it.profit = Math.round(((it.profit ?? 0) + pv) * 100) / 100;
    if (!it.name || it.name === it.key) it.name = name || it.name;
    by.set(key, it);
  }
  return { items: [...by.values()].map((i) => (map.profit >= 0 ? i : { key: i.key, name: i.name, revenue: i.revenue })), skipped };
}

/** Free text (pasted lines or a CSV/TSV paste) → array of non-empty trimmed lines. */
export const textLines = (text) => String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
