/**
 * SaudaPulse Tools — price-tag sheets (pure HTML-string renderer, no DOM, no storage). The page prints the result with window.print();
 * all geometry lives in tools.css (classes, no inline style — the pages' CSP forbids it) and in the @page rule the page adds from `pageRule()`.
 */
import { autoMap, normHeader } from './trade-table.js';
import { parseNumber } from './i18n.js';
import { makeBarcode, validateGtin } from './trade-barcode.js';

/** Label formats. 58×40 and 60×40 are the usual thermal rolls, 100×70 a large shelf label, a4-3x8 = 24 labels of 70×37 mm on an A4 sheet. mw = barcode module width, mm. */
export const TAG_PRESETS = Object.freeze({
  '58x40': { w: 58, h: 40, cols: 1, mw: 0.375, bh: 11, a4: false },   // 0.375 mm = 3 dots of a 203-dpi thermal head → bars stay sharp
  '60x40': { w: 60, h: 40, cols: 1, mw: 0.375, bh: 11, a4: false },
  '100x70': { w: 100, h: 70, cols: 1, mw: 0.5, bh: 20, a4: false },   // 4 dots
  'a4-3x8': { w: 70, h: 37, cols: 3, mw: 0.33, bh: 10, a4: true },    // EAN nominal module
});
export const MAX_TAGS = 500, MAX_COPIES = 100;

/** `@page` rule text for the chosen preset (inserted via CSSOM, not an inline <style>). */
export const pageRule = (preset) => {
  const p = TAG_PRESETS[preset];
  return p.a4 ? '@page{size:A4;margin:0}' : `@page{size:${p.w}mm ${p.h}mm;margin:0}`;
};

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Rows (header optional) → tag items. With a recognised header (name + price) the columns are mapped by name, otherwise by position:
 * name ; price ; barcode ; copies.
 * @returns {{items:{name:string, price:number, barcode:string, copies:number, row:number}[], errors:{row:number, code:'nameEmpty'|'priceBad'|'copiesBad'|'barcodeBad'}[], total:number, tooMany:boolean}}
 */
export function tagItems(rows) {
  const first = rows[0] ?? [];
  const m = autoMap(first, ['name', 'price', 'barcode', 'qty']);
  const hasHeader = m.name >= 0 && m.price >= 0;
  const col = hasHeader ? { name: m.name, price: m.price, barcode: m.barcode, copies: m.qty } : { name: 0, price: 1, barcode: 2, copies: 3 };
  const items = [], errors = [];
  let total = 0;
  rows.forEach((cells, i) => {
    if (hasHeader && i === 0) return;
    if (cells.every((c) => String(c ?? '').trim() === '')) return;
    const row = i + 1, get = (k) => (col[k] >= 0 ? String(cells[col[k]] ?? '').trim() : '');
    const name = get('name'), price = parseNumber(get('price')), cRaw = get('copies'), barcode = get('barcode').replace(/[\s-]/g, '');
    const copies = cRaw === '' ? 1 : parseNumber(cRaw);
    let bad = false;
    if (!name) { errors.push({ row, code: 'nameEmpty' }); bad = true; }
    if (price == null || Number.isNaN(price) || price < 0) { errors.push({ row, code: 'priceBad' }); bad = true; }
    if (copies == null || Number.isNaN(copies) || !Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) { errors.push({ row, code: 'copiesBad' }); bad = true; }
    if (barcode && !makeBarcode(barcode).ok) { errors.push({ row, code: 'barcodeBad' }); bad = true; }
    if (bad) return;
    items.push({ name, price, barcode, copies, row });
    total += copies;
  });
  return { items, errors, total, tooMany: total > MAX_TAGS };
}

/** Items → printable markup. `money(n)` formats a price (the page passes its i18n formatter). One <article class="tag"> per copy. */
export function renderTags(items, { preset = '58x40', showBarcode = true, money = (n) => String(n) } = {}) {
  const p = TAG_PRESETS[preset];
  if (!p) throw new RangeError('preset');
  const tags = [];
  for (const it of items) {
    let bc = '';
    if (showBarcode && it.barcode) {
      const b = makeBarcode(it.barcode, { moduleWidth: p.mw, height: p.bh });
      if (b.ok) bc = `<div class="tag-bc">${b.svg}</div>`;
    }
    const html = `<article class="tag"><div class="tag-name">${escHtml(it.name)}</div><div class="tag-price">${escHtml(money(it.price))}</div>${bc}</article>`;
    for (let i = 0; i < it.copies; i++) tags.push(html);
  }
  return `<div class="tags tags--p${preset.replace(/[^a-z0-9]/gi, '_')}" data-preset="${preset}" data-count="${tags.length}">${tags.join('')}</div>`;
}

export { validateGtin, normHeader };
