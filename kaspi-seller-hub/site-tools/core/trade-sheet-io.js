/**
 * SaudaPulse Tools — spreadsheet I/O, in memory only (pure, no DOM, no storage, no network). Imports: none.
 *
 *   CSV  : parse (BOM, ; , or tab delimiter, quoted cells with line breaks) / serialise (spreadsheet-formula neutralised).
 *   XLSX : read (ZIP + inflate via the platform's DecompressionStream, shared/inline strings, first sheet by default)
 *          and write (stored ZIP, deterministic, formulas + a frozen header row) — no third-party library.
 * Every limit below exists so that a hostile or huge file fails with a clear code instead of freezing the tab (zip bombs, million-row sheets).
 */

export const LIMITS = Object.freeze({ maxFileBytes: 10 * 1048576, maxUnzippedBytes: 40 * 1048576, maxRows: 50000, maxCols: 100, maxCsvChars: 10 * 1048576 });

export class SheetError extends Error {
  constructor(code) { super(code); this.code = code; }
}

/* ------------------------------------------------------------------ CSV ------------------------------------------------------------------ */

/** Guess the delimiter from the first non-empty line, counting only characters outside quotes. */
export function detectDelimiter(text) {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const count = { ';': 0, ',': 0, '\t': 0 };
  let q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (!q && ch in count) count[ch]++; }
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ';';
}

/** CSV text → array of rows (arrays of strings). Fully empty trailing rows are dropped. */
export function parseCsv(text, delimiter) {
  let s = String(text ?? '');
  if (s.length > LIMITS.maxCsvChars) throw new SheetError('tooBig');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const d = delimiter || detectDelimiter(s);
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
      if (rows.length > LIMITS.maxRows + 1) throw new SheetError('tooManyRows');
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop();
  if (rows.length > LIMITS.maxRows + 1) throw new SheetError('tooManyRows');
  if (rows.some((r) => r.length > LIMITS.maxCols)) throw new SheetError('tooManyCols');
  return rows;
}

/** One CSV cell: a text starting with = + - @ (or tab/CR) would run as a formula when opened in a spreadsheet → prefixed with an apostrophe (plain numbers excepted). */
export function csvCell(v, sep = ';') {
  if (v == null) return '';
  let s = String(v);
  if (/^[=+@\t\r-]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return s.includes('"') || s.includes(sep) || /[\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows → CSV text; default `;` + BOM so Russian/Kazakh Excel opens it with the right columns and encoding. */
export function toCsv(rows, { sep = ';', bom = true } = {}) {
  return (bom ? '﻿' : '') + rows.map((r) => r.map((c) => csvCell(c, sep)).join(sep)).join('\r\n') + '\r\n';
}

/* ------------------------------------------------------------------ ZIP read ------------------------------------------------------------------ */
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const dec = new TextDecoder('utf-8');

/** Inflate raw deflate data; aborts as soon as the output passes `limit` bytes (a header can lie about the unzipped size). */
async function inflateRaw(data, limit) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { await reader.cancel(); throw new SheetError('tooBig'); }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** @returns {Map<string,{method:number, csize:number, usize:number, local:number}>} */
export function zipEntries(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 22 || u32(b, 0) !== 0x04034b50) throw new SheetError('notZip');
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new SheetError('notZip');
  const count = u16(b, e + 10), cdOff = u32(b, e + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw new SheetError('zip64');
  const map = new Map();
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw new SheetError('notZip');
    const flags = u16(b, p + 8), method = u16(b, p + 10), csize = u32(b, p + 20), usize = u32(b, p + 24);
    const nl = u16(b, p + 28), el = u16(b, p + 30), cl = u16(b, p + 32), local = u32(b, p + 42);
    if (flags & 1) throw new SheetError('encrypted');
    map.set(dec.decode(b.subarray(p + 46, p + 46 + nl)), { method, csize, usize, local });
    p += 46 + nl + el + cl;
  }
  return map;
}

export async function zipRead(bytes, entries, name, budget) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const en = entries.get(name);
  if (!en) return null;
  if (u32(b, en.local) !== 0x04034b50) throw new SheetError('notZip');
  const start = en.local + 30 + u16(b, en.local + 26) + u16(b, en.local + 28);
  const raw = b.subarray(start, start + en.csize);
  if (en.method === 0) { budget.left -= raw.length; if (budget.left < 0) throw new SheetError('tooBig'); return raw; }
  if (en.method !== 8) throw new SheetError('badXlsx');
  const out = await inflateRaw(raw, budget.left);
  budget.left -= out.length;
  return out;
}

/* ------------------------------------------------------------------ XLSX read ------------------------------------------------------------------ */
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, g) => {
  if (g[0] === '#') { const n = g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : Number(g.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }
  return ENT[g.toLowerCase()];
}).replace(/_x([0-9a-f]{4})_/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
const attr = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? unxml(m[1]) : null; };
const colIndex = (ref) => { let n = 0; for (const ch of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

/** Excel writes big numbers as 4.87E+12 and floats with 17 digits; show what the cell shows. */
function cleanNumber(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return n.toLocaleString('fullwide', { useGrouping: false });
  return String(+n.toPrecision(15));
}

function sharedStrings(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) =>
    [...m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join(''));
}

function sheetRows(xml, shared) {
  const grid = [];
  let seq = 0;
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const a = m[1], body = m[2] ?? '';
    const ref = attr(a, 'r');
    const type = attr(a, 't');
    const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    let text = '';
    if (type === 's') text = v == null ? '' : (shared[Number(v)] ?? '');
    else if (type === 'inlineStr') text = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join('');
    else if (type === 'str' || type === 'd') text = v == null ? '' : unxml(v);
    else if (type === 'b') text = v === '1' ? 'TRUE' : 'FALSE';
    else if (type === 'e') text = '';
    else text = v == null || v.trim() === '' ? '' : cleanNumber(unxml(v));   // a formula that was never calculated has an empty <v>: blank, not 0
    if (text === '') { seq++; continue; }
    let r, c;
    if (ref && /^[A-Z]+\d+$/.test(ref)) { r = Number(/\d+$/.exec(ref)[0]) - 1; c = colIndex(ref); } else { r = Math.floor(seq / LIMITS.maxCols); c = seq % LIMITS.maxCols; }
    seq++;
    if (r >= LIMITS.maxRows + 1) throw new SheetError('tooManyRows');
    if (c >= LIMITS.maxCols) throw new SheetError('tooManyCols');
    (grid[r] ||= [])[c] = text;
  }
  const width = grid.reduce((w, row) => Math.max(w, row ? row.length : 0), 0);
  const rows = Array.from(grid, (row) => Array.from({ length: width }, (_, i) => (row && row[i]) || ''));
  while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  return rows;
}

/**
 * Read an .xlsx. @returns {Promise<{sheets:{name:string, rows:string[][]}[]}>} — rows hold displayed text; dates stay as Excel serial numbers (documented limit).
 * @param {ArrayBuffer|Uint8Array} buf  @param {{allSheets?:boolean}} o  by default only the first sheet is parsed (what a seller's product list is).
 */
export async function readXlsx(buf, { allSheets = false } = {}) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length > LIMITS.maxFileBytes) throw new SheetError('tooBig');
  const entries = zipEntries(bytes);
  if (!entries.has('xl/workbook.xml')) throw new SheetError('badXlsx');
  const budget = { left: LIMITS.maxUnzippedBytes };
  const text = async (n) => { const x = await zipRead(bytes, entries, n, budget); return x ? dec.decode(x) : null; };
  const wb = await text('xl/workbook.xml');
  const rels = (await text('xl/_rels/workbook.xml.rels')) ?? '';
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  let sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const t = target.get(attr(m[0], 'r:id'));
    return { name: attr(m[0], 'name') ?? '', path: t ? (t.startsWith('/') ? t.slice(1) : `xl/${t}`) : null, hidden: attr(m[0], 'state') && attr(m[0], 'state') !== 'visible' };
  }).filter((s) => s.path);
  if (!sheets.length && entries.has('xl/worksheets/sheet1.xml')) sheets = [{ name: 'Sheet1', path: 'xl/worksheets/sheet1.xml' }];
  if (!sheets.length) throw new SheetError('noSheet');
  const visible = sheets.filter((s) => !s.hidden);
  const wanted = (allSheets ? sheets : [visible[0] || sheets[0]]);
  const shared = sharedStrings(await text('xl/sharedStrings.xml'));
  const out = [];
  for (const s of wanted) {
    const xml = await text(s.path);
    if (xml == null) throw new SheetError('badXlsx');
    out.push({ name: s.name, rows: sheetRows(xml, shared) });
  }
  return { sheets: out };
}

/* ------------------------------------------------------------------ XLSX write ------------------------------------------------------------------ */
const X = ['http:', '', 'schemas.openxmlformats.org', ''].join('/');   // OOXML namespace identifiers — IDs inside the file, never requested
const NS_MAIN = `${X}spreadsheetml/2006/main`, NS_R = `${X}officeDocument/2006/relationships`;
const enc = new TextEncoder();
const xmlText = (s) => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const xmlAttr = (s) => xmlText(s).replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

let CRC;
const crc32 = (b) => {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Stored (uncompressed) ZIP of `files` = [[name, Uint8Array]] with fixed timestamps → byte-identical output for identical input. */
export function zipStore(files) {
  const parts = [], central = [];
  let off = 0;
  const w16 = (n) => Uint8Array.of(n & 255, (n >> 8) & 255);
  const w32 = (n) => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
  const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const [name, data] of files) {
    const nb = enc.encode(name), crc = crc32(data);
    const local = cat(w32(0x04034b50), w16(20), w16(0x0800), w16(0), w16(DOS_TIME), w16(DOS_DATE), w32(crc), w32(data.length), w32(data.length), w16(nb.length), w16(0), nb);
    parts.push(local, data);
    central.push(cat(w32(0x02014b50), w16(20), w16(20), w16(0x0800), w16(0), w16(DOS_TIME), w16(DOS_DATE), w32(crc), w32(data.length), w32(data.length), w16(nb.length), w16(0), w16(0), w16(0), w16(0), w32(0), w32(off), nb));
    off += local.length + data.length;
  }
  const cd = cat(...central);
  return cat(...parts, cd, w32(0x06054b50), w16(0), w16(0), w16(files.length), w16(files.length), w32(cd.length), w32(off), w16(0));
}

const STYLE = { header: 1, money: 2, date: 3, bold: 4 };
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${NS_MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3F1EB"/></patternFill></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>` +
  `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Cell spec: string | number | null | { v?:string|number, f?:string (formula, no "="), s?:'header'|'money'|'date'|'bold' }. */
function cellXml(spec, r, c) {
  if (spec == null || spec === '') return '';
  const o = typeof spec === 'object' ? spec : { v: spec };
  const ref = `${colName(c)}${r + 1}`, s = o.s ? ` s="${STYLE[o.s]}"` : '';
  if (o.f != null) return `<c r="${ref}"${s}${typeof o.v === 'string' ? ' t="str"' : ''}><f>${xmlText(o.f)}</f>${o.v != null ? `<v>${xmlText(o.v)}</v>` : ''}</c>`;
  if (typeof o.v === 'number' && Number.isFinite(o.v)) return `<c r="${ref}"${s}><v>${o.v}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlText(o.v)}</t></is></c>`;
}

/**
 * Build an .xlsx. @param {{name:string, rows:any[][], widths?:number[], freezeHeader?:boolean}[]} sheets  (header cells: use s:'header')
 * @returns {Uint8Array}  Formulas carry cached values when given; fullCalcOnLoad makes Excel/LibreOffice recompute on open.
 */
export function writeXlsx(sheets) {
  const files = [];
  const add = (n, s) => files.push([n, enc.encode(s)]);
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  add('[Content_Types].xml', `${head}<Types xmlns="${X}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  add('_rels/.rels', `${head}<Relationships xmlns="${X}package/2006/relationships"><Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  add('xl/workbook.xml', `${head}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_R}"><sheets>${sheets.map((s, i) => `<sheet name="${xmlAttr(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`);
  add('xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${X}package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${NS_R}/styles" Target="styles.xml"/></Relationships>`);
  add('xl/styles.xml', STYLES_XML);
  sheets.forEach((s, i) => {
    const cols = s.widths ? `<cols>${s.widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const pane = s.freezeHeader ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
    const data = s.rows.map((row, r) => `<row r="${r + 1}">${row.map((c, k) => cellXml(c, r, k)).join('')}</row>`).join('');
    add(`xl/worksheets/sheet${i + 1}.xml`, `${head}<worksheet xmlns="${NS_MAIN}">${pane}${cols}<sheetData>${data}</sheetData></worksheet>`);
  });
  return zipStore(files);
}
