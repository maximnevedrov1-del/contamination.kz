/**
 * SaudaPulse Tools — in-memory PDF merge (pure; no DOM, no network, no storage).
 *
 * The PDF library is INJECTED (`PDFLib` = the vendored pdf-lib 1.17.1, MIT, loaded by the page as a classic
 * script from the same origin), so this module imports nothing and the isolation checker can reason about it.
 * Files never leave the browser: callers pass ArrayBuffers that live only in memory.
 * Merge = copy pages of each source into a fresh document, in the given order. Source metadata (title, author,
 * producer, dates) is NOT copied: the result carries only a generic producer.
 */

export const LIMITS = Object.freeze({ maxFiles: 30, maxBytes: 100 * 1024 * 1024 });

/** Error with a stable `code` (maps to an i18n key) and the index of the offending file. */
export class PdfMergeError extends Error {
  constructor(code, index = -1) { super(code); this.code = code; this.index = index; }
}

/** `%PDF-` must appear within the first 1024 bytes (the PDF spec's tolerance for leading junk). */
export function hasPdfHeader(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = u8.subarray(0, 1024);
  for (let i = 0; i + 4 < head.length; i++) if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true;
  return false;
}

/** Selection check before reading anything: returns an error code or null. `files` = [{ size }]. */
export function checkSelection(files, limits = LIMITS) {
  if (files.length > limits.maxFiles) return 'tooMany';
  if (files.reduce((s, f) => s + (f.size || 0), 0) > limits.maxBytes) return 'tooBig';
  return null;
}

/**
 * @param {{ PDFDocument: any }} PDFLib
 * @param {ArrayBuffer[]} buffers PDFs in the desired order (≥ 2)
 * @returns {Promise<{ bytes: Uint8Array, pages: number, pageCounts: number[] }>}
 */
export async function mergePdfs(PDFLib, buffers) {
  if (!PDFLib?.PDFDocument) throw new PdfMergeError('library');
  if (!Array.isArray(buffers) || buffers.length < 2) throw new PdfMergeError('need2');
  const out = await PDFLib.PDFDocument.create();
  const pageCounts = [];
  for (let i = 0; i < buffers.length; i++) {
    if (!hasPdfHeader(buffers[i])) throw new PdfMergeError('notPdf', i);
    let src;
    try {
      src = await PDFLib.PDFDocument.load(buffers[i], { updateMetadata: false });
    } catch (e) {
      throw new PdfMergeError(/encrypt/i.test(`${e?.name} ${e?.message}`) ? 'encrypted' : 'broken', i);
    }
    const pages = await out.copyPages(src, src.getPageIndices());
    for (const p of pages) out.addPage(p);
    pageCounts.push(pages.length);
  }
  out.setTitle(''); out.setAuthor(''); out.setSubject(''); out.setKeywords([]);
  out.setProducer('SaudaPulse'); out.setCreator('SaudaPulse');
  const bytes = await out.save();
  return { bytes, pages: pageCounts.reduce((a, b) => a + b, 0), pageCounts };
}

/** 1536 → "1,5 KB" style size for the file list. */
export const formatSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
