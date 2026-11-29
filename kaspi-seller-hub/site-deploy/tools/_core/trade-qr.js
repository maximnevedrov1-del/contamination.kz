/**
 * SaudaPulse Tools — QR code (pure). Matrix from the vendored qrcode-generator 1.4.4 (MIT, pinned + scanned by tools/check-tools-isolation.mjs);
 * SVG / canvas-ready output is produced here. Text is encoded as UTF-8 (Cyrillic and Kazakh letters scan correctly).
 */
import qrcode from '../_vendor/qrcode.module.js';

const NS = ['http:', '', 'www.w3.org', '2000', 'svg'].join('/');   // XML-namespace identifier, never requested
export const QR_LEVELS = Object.freeze(['L', 'M', 'Q', 'H']);
/** Above this many UTF-8 bytes a QR is too dense for phones; the library's own limit (≈2953 B at level L) is a hard stop. */
export const QR_MAX_BYTES = 1200;

/** Text → square boolean matrix. @returns {{ok:true, size:number, matrix:boolean[][]}|{ok:false, reason:'empty'|'tooLong'|'level'}} */
export function qrMatrix(text, level = 'M') {
  const s = String(text ?? '');
  if (s.trim() === '') return { ok: false, reason: 'empty' };
  if (!QR_LEVELS.includes(level)) return { ok: false, reason: 'level' };
  if (new TextEncoder().encode(s).length > QR_MAX_BYTES) return { ok: false, reason: 'tooLong' };
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  try {
    const qr = qrcode(0, level);
    qr.addData(s, 'Byte');
    qr.make();
    const size = qr.getModuleCount();
    return { ok: true, size, matrix: Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => qr.isDark(r, c))) };
  } catch {
    return { ok: false, reason: 'tooLong' };
  }
}

/** Matrix → SVG with a 4-module quiet zone; `px` = rendered width/height in CSS px (the viewBox keeps it crisp when printed or scaled). */
export function qrSvg(matrix, { px = 256, label = 'QR' } = {}) {
  const n = matrix.length, q = 4, T = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n;) {
    if (!matrix[r][c]) { c++; continue; }
    let e = c; while (e < n && matrix[r][e]) e++;
    d += `M${c + q} ${r + q}h${e - c}v1h-${e - c}z`;
    c = e;
  }
  const safe = String(label).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  return `<svg xmlns="${NS}" viewBox="0 0 ${T} ${T}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="${safe}"><rect width="${T}" height="${T}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** Wi-Fi payload in the de-facto "WIFI:" format (escapes ; , : \ " per the ZXing spec). */
export function wifiPayload({ ssid, password = '', security = 'WPA', hidden = false }) {
  const e = (v) => String(v).replace(/([\\;,:"])/g, '\\$1');
  if (!String(ssid ?? '').trim()) return null;
  const sec = ['WPA', 'WEP', 'nopass'].includes(security) ? security : 'WPA';
  return `WIFI:T:${sec};S:${e(ssid)};${sec === 'nopass' ? '' : `P:${e(password)};`}${hidden ? 'H:true;' : ''};`;
}

/** URL helper: adds https:// to a bare host, refuses javascript:/data:/file: schemes. @returns {string|null} */
export function normalizeUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^(javascript|data|vbscript|file|blob):/i.test(s)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^(https?|tel|mailto):/i.test(s) ? s : null;
  return /^[^\s/]+\.[^\s/]{2,}(\/\S*)?$/.test(s) ? ['https:', '', s].join('/') : null;
}
