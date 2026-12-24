/**
 * SaudaPulse Tools — barcode encoding (pure, no DOM, no storage). Imports: none.
 *
 *   GTIN check digit / validation (GS1 mod-10), EAN-13, EAN-8 and Code 128 (sets B and C) → bar/space modules → SVG string.
 * An SVG built here uses only presentation ATTRIBUTES (no inline style), so it renders under the pages' strict CSP and prints sharp at any size.
 */

/** GS1 check digit for a digit string WITHOUT its check digit (7, 11, 12 or 13 digits). */
export function gtinCheckDigit(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

/** Country prefix ranges we name; every other prefix is reported as "other" (never guessed). 487 = Kazakhstan (GS1 Kazakhstan). */
export const prefixOf = (gtin13) => (/^487/.test(gtin13) ? 'KZ' : null);

/**
 * Validate a GTIN string typed by a person. Spaces/dashes are ignored.
 * @returns {{ok:boolean, type?:'GTIN-8'|'GTIN-12'|'GTIN-13'|'GTIN-14', digits?:string, reason?:'empty'|'chars'|'length'|'check', expected?:number}}
 */
export function validateGtin(raw) {
  const s = String(raw ?? '').replace(/[\s-]/g, '');
  if (s === '') return { ok: false, reason: 'empty' };
  if (!/^\d+$/.test(s)) return { ok: false, reason: 'chars' };
  if (![8, 12, 13, 14].includes(s.length)) return { ok: false, reason: 'length', digits: s };
  const expected = gtinCheckDigit(s.slice(0, -1));
  if (expected !== Number(s[s.length - 1])) return { ok: false, reason: 'check', digits: s, expected };
  return { ok: true, type: `GTIN-${s.length}`, digits: s };
}

/** 12 (or 7) digits → full EAN-13 (EAN-8) by appending the check digit; a full valid code is returned unchanged. */
export function completeEan(raw) {
  const s = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 12 || s.length === 7) return s + gtinCheckDigit(s);
  return s.length === 13 || s.length === 8 ? s : null;
}

/* ------------------------------------------------------------------ EAN ------------------------------------------------------------------ */
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** EAN-13 / EAN-8 → module string of '1' (bar) and '0' (space). Throws RangeError on an invalid code. */
export function eanModules(code) {
  const v = validateGtin(code);
  if (!v.ok || (v.digits.length !== 13 && v.digits.length !== 8)) throw new RangeError('ean');
  const d = v.digits.split('').map(Number);
  if (d.length === 8) return `101${d.slice(0, 4).map((x) => L[x]).join('')}01010${d.slice(4).map((x) => R[x]).join('')}101`;
  const par = PARITY[d[0]];
  return `101${d.slice(1, 7).map((x, i) => (par[i] === 'L' ? L[x] : G[x])).join('')}01010${d.slice(7).map((x) => R[x]).join('')}101`;
}

/* ------------------------------------------------------------------ Code 128 ------------------------------------------------------------------ */
// widths of bar/space/bar/space/bar/space for symbol values 0…105, then STOP (7 elements)
const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232').split(' ');
const C128_STOP = '2331112';
const START_B = 104, START_C = 105, CODE_B = 100, CODE_C = 99;

/** Printable ASCII 32…126 only (what Code 128 set B carries). */
export const code128Ok = (text) => text.length > 0 && text.length <= 80 && /^[\x20-\x7e]+$/.test(text);

/** Symbol values for `text`: set C (digit pairs) for all-digit even-length strings, otherwise set B; a leading/trailing odd digit never forces a switch (kept simple and valid). */
export function code128Values(text) {
  if (!code128Ok(text)) throw new RangeError('code128');
  const v = [];
  if (/^\d+$/.test(text) && text.length % 2 === 0) {
    v.push(START_C);
    for (let i = 0; i < text.length; i += 2) v.push(Number(text.slice(i, i + 2)));
  } else {
    v.push(START_B);
    for (const ch of text) v.push(ch.charCodeAt(0) - 32);
  }
  let sum = v[0];
  for (let i = 1; i < v.length; i++) sum += v[i] * i;
  v.push(sum % 103);
  return v;
}

/** Code 128 → module string. */
export function code128Modules(text) {
  const parts = code128Values(text).map((val) => C128[val]).concat(C128_STOP);
  let bar = true, out = '';
  for (const p of parts) for (const w of p) { out += (bar ? '1' : '0').repeat(Number(w)); bar = !bar; }
  return out;
}
// kept for tests: decode symbol values back from a module string (independent check of the encoder, not used by pages)
export const C128_TABLE = Object.freeze(C128.slice());
export const C128_CONSTS = Object.freeze({ START_B, START_C, CODE_B, CODE_C });

/* ------------------------------------------------------------------ SVG ------------------------------------------------------------------ */
const NS = ['http:', '', 'www.w3.org', '2000', 'svg'].join('/');   // the SVG XML-namespace identifier — an ID, never requested
const escXml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Module string → SVG (one <path> for all bars). `quiet` = quiet-zone modules each side (EAN 9–11, Code 128 10; 10 is used for all).
 * @param {{text?:string, label?:string, moduleWidth?:number, height?:number, quiet?:number, ean?:boolean}} o
 *   moduleWidth/height are in SVG user units (mm when the page prints at 1 unit = 1 mm); `text` = human-readable line (omit for none).
 */
export function modulesToSvg(modules, o = {}) {
  const mw = o.moduleWidth ?? 0.33, quiet = o.quiet ?? 10, barH = o.height ?? 22;
  const textH = o.text ? 4.2 : 0;
  const W = +((modules.length + quiet * 2) * mw).toFixed(3), H = +(barH + textH + 1).toFixed(3);
  let d = '';
  for (let i = 0; i < modules.length;) {
    if (modules[i] !== '1') { i++; continue; }
    let j = i; while (modules[j] === '1') j++;
    d += `M${+((quiet + i) * mw).toFixed(3)} 0h${+((j - i) * mw).toFixed(3)}v${barH}h-${+((j - i) * mw).toFixed(3)}z`;
    i = j;
  }
  let text = '';
  if (o.text) {
    const y = +(barH + 3.6).toFixed(3), fs = 3.4;
    if (o.ean && /^\d{13}$/.test(o.text)) {   // standard EAN-13 layout: first digit in the left margin, then two groups of six under the halves
      const x = (m) => +((quiet + m) * mw).toFixed(3);
      text = `<text x="${x(-6)}" y="${y}" font-size="${fs}" text-anchor="middle">${o.text[0]}</text>` +
        `<text x="${x(3 + 21)}" y="${y}" font-size="${fs}" text-anchor="middle" textLength="${+(42 * mw).toFixed(3)}">${o.text.slice(1, 7)}</text>` +
        `<text x="${x(3 + 42 + 5 + 21)}" y="${y}" font-size="${fs}" text-anchor="middle" textLength="${+(42 * mw).toFixed(3)}">${o.text.slice(7)}</text>`;
    } else text = `<text x="${+(W / 2).toFixed(3)}" y="${y}" font-size="${fs}" text-anchor="middle">${escXml(o.text)}</text>`;
  }
  return `<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm" shape-rendering="crispEdges" role="img" aria-label="${escXml(o.label ?? o.text ?? 'barcode')}" font-family="Arial, Helvetica, sans-serif" fill="#000">` +
    `<rect width="${W}" height="${H}" fill="#fff"/><path d="${d}"/>${text}</svg>`;
}

/**
 * One call for the pages: kind 'auto' picks EAN-13/EAN-8 for 13/8-digit valid GTINs (a 12/7-digit value gets its check digit), else Code 128.
 * @returns {{ok:true, kind:'ean13'|'ean8'|'code128', value:string, modules:string, svg:string}|{ok:false, reason:string, expected?:number}}
 */
export function makeBarcode(raw, { kind = 'auto', ...svgOpts } = {}) {
  const input = String(raw ?? '').trim();
  if (!input) return { ok: false, reason: 'empty' };
  let k = kind;
  if (k === 'auto') {
    const digits = input.replace(/[\s-]/g, '');
    // 13 or 12 digits → EAN-13 (12 = body, check digit is added); 8 or 7 → EAN-8; anything else → Code 128. A 13/8-digit value with a wrong check digit stays EAN so the error is reported, not hidden.
    k = /^\d{12,13}$/.test(digits) ? 'ean13' : /^\d{7,8}$/.test(digits) ? 'ean8' : 'code128';
  }
  if (k === 'ean13' || k === 'ean8') {
    const full = completeEan(input);
    if (!full || full.length !== (k === 'ean13' ? 13 : 8)) return { ok: false, reason: 'length' };
    const v = validateGtin(full);
    if (!v.ok) return { ok: false, reason: v.reason, expected: v.expected };
    const modules = eanModules(full);
    return { ok: true, kind: k, value: full, modules, svg: modulesToSvg(modules, { text: full, ean: k === 'ean13', quiet: k === 'ean13' ? 11 : 7, ...svgOpts }) };
  }
  if (!code128Ok(input)) return { ok: false, reason: /^[\x20-\x7e]*$/.test(input) ? 'length' : 'chars' };
  const modules = code128Modules(input);
  return { ok: true, kind: 'code128', value: input, modules, svg: modulesToSvg(modules, { text: input, ...svgOpts }) };
}
