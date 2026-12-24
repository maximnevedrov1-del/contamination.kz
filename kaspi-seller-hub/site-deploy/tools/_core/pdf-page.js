/**
 * SaudaPulse Tools — PDF merger page logic (DOM). Everything stays in this tab's memory:
 * files are read with File.arrayBuffer(), merged by pdf-lib (global `PDFLib`, vendored same-origin script),
 * and handed back through a blob: download link. No fetch/XHR, no storage, nothing is uploaded.
 */
import { mergePdfs, checkSelection, hasPdfHeader, formatSize, LIMITS, PdfMergeError } from './pdf-merge.js';
import { esc } from './shell.js';

export function mountPdfMerger(root, t) {
  const $ = (sel) => root.querySelector(sel);
  const input = $('#pdf-input'), list = $('#pdf-list'), msg = $('#pdf-msg'), mergeBtn = $('#pdf-merge'), clearBtn = $('#pdf-clear'), out = $('#pdf-out');
  const items = []; // { name, size, buf }
  let url = null;

  const say = (key, vars, isErr = true) => { msg.className = isErr ? 'error' : 'muted'; msg.textContent = key ? t(`tools.pdfMerger.ui.${key}`, vars) : ''; if (isErr) msg.setAttribute('role', 'alert'); else msg.removeAttribute('role'); };
  const dropResult = () => { if (url) { URL.revokeObjectURL(url); url = null; } out.innerHTML = ''; };
  function render() {
    list.innerHTML = items.length ? items.map((it, i) =>
      `<li><span class="name">${esc(it.name)} <small class="muted">${esc(formatSize(it.size))}</small></span>` +
      `<span class="ops"><button type="button" data-op="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('tools.pdfMerger.ui.up'))}">↑</button>` +
      `<button type="button" data-op="down" data-i="${i}" ${i === items.length - 1 ? 'disabled' : ''} aria-label="${esc(t('tools.pdfMerger.ui.down'))}">↓</button>` +
      `<button type="button" data-op="del" data-i="${i}" aria-label="${esc(t('tools.pdfMerger.ui.remove'))}">✕</button></span></li>`).join('') : `<li class="muted">${esc(t('tools.pdfMerger.ui.empty'))}</li>`;
    mergeBtn.disabled = items.length < 2;
    clearBtn.disabled = items.length === 0;
  }

  input.addEventListener('change', async () => {
    dropResult(); say('');
    const files = [...input.files];
    input.value = '';
    const bad = checkSelection([...items, ...files]);
    if (bad) { say(bad, { max: LIMITS.maxFiles, mb: LIMITS.maxBytes / 1048576 }); return; }
    for (const f of files) {
      const buf = await f.arrayBuffer();
      if (!hasPdfHeader(buf)) { say('notPdf', { name: f.name }); continue; }
      items.push({ name: f.name, size: f.size, buf });
    }
    render();
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-op]'); if (!b) return;
    const i = Number(b.dataset.i); dropResult(); say('');
    if (b.dataset.op === 'del') items.splice(i, 1);
    else { const j = b.dataset.op === 'up' ? i - 1 : i + 1; [items[i], items[j]] = [items[j], items[i]]; }
    render();
  });
  clearBtn.addEventListener('click', () => { items.length = 0; dropResult(); say(''); render(); });
  mergeBtn.addEventListener('click', async () => {
    dropResult(); say('working', {}, false); mergeBtn.disabled = true;
    try {
      const r = await mergePdfs(globalThis.PDFLib, items.map((i) => i.buf));
      url = URL.createObjectURL(new Blob([r.bytes], { type: 'application/pdf' }));
      say('done', { files: items.length, pages: r.pages, size: formatSize(r.bytes.length) }, false);
      out.innerHTML = `<a class="button" id="pdf-download" href="${url}" download="merged.pdf">${esc(t('tools.pdfMerger.ui.download'))}</a>`;
    } catch (e) {
      const code = e instanceof PdfMergeError ? e.code : 'broken';
      say(code, { name: items[e?.index]?.name ?? '' });
    } finally { mergeBtn.disabled = items.length < 2; }
  });
  render();
}
