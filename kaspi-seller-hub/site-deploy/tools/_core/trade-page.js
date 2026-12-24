/**
 * SaudaPulse Tools — DOM pages of the nine "app" trade tools (barcode, price tags, QR, NKT helper, Excel validator, duplicate remover,
 * warehouse + expense templates, ABC). Everything stays in this tab: files are read with File.arrayBuffer()/text(), processed by the pure
 * trade-*.js modules and handed back through blob: downloads. No fetch/XHR, no storage, no upload (checked by tools/check-tools-isolation.mjs).
 * ABC maths = Stage 10 `abcAnalysis` via calc-adapter.runAbc. UI text: i18n keys `trade.*` and `tools.<id>.ui.*`.
 */
import { esc } from './shell.js';
import { runAbc } from './calc-adapter.js';
import { makeBarcode, validateGtin, completeEan, prefixOf } from './trade-barcode.js';
import { qrMatrix, qrSvg, wifiPayload, normalizeUrl, QR_LEVELS } from './trade-qr.js';
import { LIMITS, SheetError, parseCsv, toCsv, readXlsx, writeXlsx } from './trade-sheet-io.js';
import { autoMap, splitTable, validateProducts, dedupe, abcInput } from './trade-table.js';
import { tagItems, renderTags, pageRule, TAG_PRESETS, MAX_TAGS } from './trade-tags.js';
import { warehouseSheets, expenseSheets, warehouseCsvRows, expenseCsvRows, TEMPLATE_NAMES } from './trade-templates.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CSV = 'text/csv;charset=utf-8';

/** Save bytes/text as a file through a blob: link (user-initiated click only). */
function download(name, data, mime) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.hidden = true;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const table = (head, rows, cls = 'data') => `<div class="table-wrap"><table class="${cls}"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const stamp = () => new Date().toISOString().slice(0, 10);

/**
 * File + paste input. The pasted text and a loaded file are two sources of ONE in-memory table: `rows()` returns the latest.
 * @returns {{rows:()=>string[][], say:(key:string, vars?:object, err?:boolean)=>void, fileName:()=>string}}
 */
function tableInput(root, t, onChange = () => {}) {
  root.innerHTML = `<label for="ti-file">${esc(t('trade.in.file'))}</label><input id="ti-file" type="file" accept=".xlsx,.csv,.tsv,.txt">` +
    `<label for="ti-text">${esc(t('trade.in.paste'))}</label><textarea id="ti-text" rows="6" spellcheck="false" autocomplete="off"></textarea><p id="ti-msg" class="muted" aria-live="polite"></p>`;
  const file = root.querySelector('#ti-file'), text = root.querySelector('#ti-text'), msg = root.querySelector('#ti-msg');
  let data = [], name = '';
  const say = (key, vars, err = false) => { msg.className = err ? 'error' : 'muted'; err ? msg.setAttribute('role', 'alert') : msg.removeAttribute('role'); msg.textContent = key ? t(key, vars) : ''; };
  const fromText = () => {
    try { data = text.value.trim() ? parseCsv(text.value) : []; name = ''; say(data.length ? 'trade.in.pasted' : '', { rows: data.length }); }
    catch (e) { data = []; say(`trade.err.${e instanceof SheetError ? e.code : 'badFile'}`, {}, true); }
    onChange();
  };
  text.addEventListener('input', fromText);
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    if (f.size > LIMITS.maxFileBytes) { say('trade.err.tooBig', { mb: LIMITS.maxFileBytes / 1048576 }, true); return; }
    try {
      const rows = /\.xlsx$/i.test(f.name) ? (await readXlsx(await f.arrayBuffer())).sheets[0].rows : parseCsv(await f.text());
      if (!rows.length) { say('trade.err.empty', {}, true); return; }
      data = rows; name = f.name; text.value = '';
      say('trade.in.loaded', { name: f.name, rows: rows.length });
    } catch (e) { data = []; name = ''; say(`trade.err.${e instanceof SheetError ? e.code : 'badFile'}`, {}, true); }
    onChange();
  });
  return { rows: () => data, say, fileName: () => name };
}

/** <select> per field: option = column header, value = column index, "—" = -1. */
function mappingSelects(headers, map, fields, t) {
  return `<div class="mapping">${fields.map((f) => `<label for="map-${f}">${esc(t(`trade.map.${f}`))}<select id="map-${f}" data-f="${f}"><option value="-1">—</option>${headers.map((h, i) => `<option value="${i}"${map[f] === i ? ' selected' : ''}>${esc(String(h || `#${i + 1}`).slice(0, 60))}</option>`).join('')}</select></label>`).join('')}</div>`;
}
const readMap = (root, fields) => Object.fromEntries(fields.map((f) => [f, Number(root.querySelector(`#map-${f}`)?.value ?? -1)]));

/* ------------------------------------------------------------------ 1. barcode generator ------------------------------------------------------------------ */
function barcodePage(root, t) {
  const u = (k, v) => t(`tools.barcodeGen.ui.${k}`, v);
  root.innerHTML = `<section class="noprint"><h2>${esc(t('shell.inputs'))}</h2><div id="in"></div><label for="bc-kind">${esc(u('kind'))}</label>` +
    `<select id="bc-kind"><option value="auto">${esc(u('kindAuto'))}</option><option value="ean13">EAN-13</option><option value="ean8">EAN-8</option><option value="code128">Code 128</option></select>` +
    `<div class="actions"><button type="button" id="bc-make">${esc(t('trade.make'))}</button><button type="button" id="bc-print" class="secondary" disabled>${esc(t('trade.print'))}</button></div><p id="bc-msg" class="muted" aria-live="polite"></p></section>` +
    `<div id="bc-out" class="print-area bc-grid"></div>`;
  const input = tableInput(root.querySelector('#in'), t);
  const out = root.querySelector('#bc-out'), msg = root.querySelector('#bc-msg'), printBtn = root.querySelector('#bc-print');
  let made = [];
  root.querySelector('#bc-make').addEventListener('click', () => {
    const lines = input.rows().map((r) => String(r[0] ?? '').trim()).filter(Boolean);
    made = []; out.innerHTML = ''; printBtn.disabled = true;
    if (!lines.length) { msg.className = 'error'; msg.textContent = u('empty'); return; }
    if (lines.length > 200) { msg.className = 'error'; msg.textContent = u('tooMany', { max: 200 }); return; }
    const kind = root.querySelector('#bc-kind').value, bad = [];
    for (const line of lines) {
      const b = makeBarcode(line, { kind });
      if (b.ok) made.push(b); else bad.push(`${line}: ${t(`tools.barcodeGen.ui.err.${b.reason}`, { expected: b.expected })}`);
    }
    out.innerHTML = made.map((b, i) => `<figure class="bc-item">${b.svg}<figcaption>${esc(b.value)} · ${esc(b.kind.toUpperCase())}</figcaption><button type="button" class="secondary noprint" data-dl="${i}">SVG</button></figure>`).join('');
    msg.className = bad.length ? 'error' : 'muted';
    msg.innerHTML = `${esc(u('made', { n: made.length }))}${bad.length ? `<br>${bad.map(esc).join('<br>')}` : ''}`;
    printBtn.disabled = made.length === 0;
  });
  out.addEventListener('click', (e) => { const b = e.target.closest('button[data-dl]'); if (b) { const it = made[Number(b.dataset.dl)]; download(`barcode-${it.value.replace(/[^\w-]+/g, '_')}.svg`, it.svg, 'image/svg+xml'); } });
  printBtn.addEventListener('click', () => window.print());
}

/* ------------------------------------------------------------------ 2. price tags ------------------------------------------------------------------ */
function priceTagPage(root, t) {
  const u = (k, v) => t(`tools.priceTag.ui.${k}`, v);
  root.innerHTML = `<section class="noprint"><h2>${esc(t('shell.inputs'))}</h2><p class="muted">${esc(u('format'))}</p><div id="in"></div>` +
    `<label for="tg-preset">${esc(u('preset'))}</label><select id="tg-preset">${Object.keys(TAG_PRESETS).map((k) => `<option value="${k}">${esc(u(`p.${k}`))}</option>`).join('')}</select>` +
    `<label class="check"><input type="checkbox" id="tg-bc" checked> ${esc(u('showBarcode'))}</label>` +
    `<div class="actions"><button type="button" id="tg-make">${esc(t('trade.make'))}</button><button type="button" id="tg-print" class="secondary" disabled>${esc(t('trade.print'))}</button></div><p id="tg-msg" class="muted" aria-live="polite"></p></section>` +
    `<div id="tg-out" class="print-area"></div>`;
  const input = tableInput(root.querySelector('#in'), t);
  const out = root.querySelector('#tg-out'), msg = root.querySelector('#tg-msg'), printBtn = root.querySelector('#tg-print');
  const money = (n) => t.money(n);
  let rule = null;
  const clearRule = () => { if (rule) { try { rule.sheet.deleteRule(rule.index); } catch { /* sheet changed */ } rule = null; } };
  root.querySelector('#tg-make').addEventListener('click', () => {
    const res = tagItems(input.rows());
    out.innerHTML = ''; printBtn.disabled = true; msg.className = 'muted';
    const errs = res.errors.map((e) => `${u('row', { n: e.row })}: ${u(`err.${e.code}`)}`);
    if (!res.items.length) { msg.className = 'error'; msg.innerHTML = esc(u('empty')) + (errs.length ? `<br>${errs.map(esc).join('<br>')}` : ''); return; }
    if (res.tooMany) { msg.className = 'error'; msg.textContent = u('tooMany', { max: MAX_TAGS, n: res.total }); return; }
    out.innerHTML = renderTags(res.items, { preset: root.querySelector('#tg-preset').value, showBarcode: root.querySelector('#tg-bc').checked, money });
    msg.className = errs.length ? 'error' : 'muted';
    msg.innerHTML = esc(u('made', { n: res.total })) + (errs.length ? `<br>${errs.map(esc).join('<br>')}` : '');
    printBtn.disabled = false;
  });
  printBtn.addEventListener('click', () => {
    clearRule();
    try { const sheet = [...document.styleSheets].find((s) => /tools\.css/.test(s.href || '')); if (sheet) rule = { sheet, index: sheet.insertRule(pageRule(root.querySelector('#tg-preset').value), sheet.cssRules.length) }; } catch { /* print with the browser's default page */ }
    window.print();
  });
  window.addEventListener('afterprint', clearRule);
}

/* ------------------------------------------------------------------ 3. QR ------------------------------------------------------------------ */
function qrPage(root, t) {
  const u = (k, v) => t(`tools.qrGen.ui.${k}`, v);
  root.innerHTML = `<section class="noprint"><h2>${esc(t('shell.inputs'))}</h2><label for="qr-mode">${esc(u('mode'))}</label><select id="qr-mode"><option value="text">${esc(u('text'))}</option><option value="url">${esc(u('url'))}</option><option value="wifi">Wi-Fi</option></select>` +
    `<div id="qr-fields"></div><label for="qr-level">${esc(u('level'))}</label><select id="qr-level">${QR_LEVELS.map((l) => `<option value="${l}"${l === 'M' ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
    `<div class="actions"><button type="button" id="qr-svg" class="secondary" disabled>SVG</button><button type="button" id="qr-png" class="secondary" disabled>PNG</button><button type="button" id="qr-print" class="secondary" disabled>${esc(t('trade.print'))}</button></div></section>` +
    `<div id="qr-out" class="print-area qr-out" aria-live="polite"></div><p id="qr-msg" class="error noprint" role="alert"></p>`;
  const mode = root.querySelector('#qr-mode'), fields = root.querySelector('#qr-fields'), out = root.querySelector('#qr-out'), msg = root.querySelector('#qr-msg');
  const btn = { svg: root.querySelector('#qr-svg'), png: root.querySelector('#qr-png'), print: root.querySelector('#qr-print') };
  let current = null;
  const FIELDS = { text: [['qr-text', 'text', 'area']], url: [['qr-url', 'url', 'input']], wifi: [['qr-ssid', 'ssid', 'input'], ['qr-pass', 'password', 'input']] };
  const buildFields = () => {
    fields.innerHTML = FIELDS[mode.value].map(([id, k, kind]) => `<label for="${id}">${esc(u(k))}</label>${kind === 'area' ? `<textarea id="${id}" rows="4" spellcheck="false"></textarea>` : `<input id="${id}" type="text" autocomplete="off">`}`).join('') +
      (mode.value === 'wifi' ? `<label for="qr-sec">${esc(u('security'))}</label><select id="qr-sec"><option value="WPA">WPA/WPA2/WPA3</option><option value="WEP">WEP</option><option value="nopass">${esc(u('open'))}</option></select>` : '');
    fields.querySelectorAll('input,textarea,select').forEach((el) => el.addEventListener('input', draw));
    draw();
  };
  const payload = () => {
    const v = (id) => root.querySelector(`#${id}`)?.value ?? '';
    if (mode.value === 'text') return v('qr-text');
    if (mode.value === 'url') { const n = normalizeUrl(v('qr-url')); return n ?? (v('qr-url').trim() ? '' : null); }
    return wifiPayload({ ssid: v('qr-ssid'), password: v('qr-pass'), security: v('qr-sec') || 'WPA' });
  };
  function draw() {
    current = null; out.innerHTML = ''; msg.textContent = '';
    Object.values(btn).forEach((b) => { b.disabled = true; });
    const p = payload();
    if (p == null || String(p).trim() === '') { if (p === '') msg.textContent = u('badUrl'); return; }
    const r = qrMatrix(p, root.querySelector('#qr-level').value);
    if (!r.ok) { msg.textContent = u(`err.${r.reason}`); return; }
    current = r;
    out.innerHTML = qrSvg(r.matrix, { px: 256, label: u('alt') });
    Object.values(btn).forEach((b) => { b.disabled = false; });
  }
  mode.addEventListener('change', buildFields);
  root.querySelector('#qr-level').addEventListener('change', draw);
  btn.svg.addEventListener('click', () => current && download('qr.svg', qrSvg(current.matrix, { px: 1024, label: 'QR' }), 'image/svg+xml'));
  btn.png.addEventListener('click', () => {
    if (!current) return;
    const n = current.size, q = 4, scale = Math.max(4, Math.floor(1024 / (n + q * 2))), size = (n + q * 2) * scale;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
    current.matrix.forEach((row, r) => row.forEach((on, k) => { if (on) g.fillRect((k + q) * scale, (r + q) * scale, scale, scale); }));
    c.toBlob((b) => b && download('qr.png', b, 'image/png'), 'image/png');
  });
  btn.print.addEventListener('click', () => window.print());
  buildFields();
}

/* ------------------------------------------------------------------ 4. NKT helper ------------------------------------------------------------------ */
const NKT_ITEMS = ['name', 'brand', 'gtin', 'category', 'origin', 'photo', 'description', 'package'];
function nktPage(root, t) {
  const u = (k, v) => t(`tools.nktHelper.ui.${k}`, v);
  root.innerHTML = `<section><h2>${esc(u('checkH'))}</h2><p class="muted">${esc(u('notice'))}</p><div id="in"></div>` +
    `<div class="actions"><button type="button" id="nk-run">${esc(u('run'))}</button></div><div id="nk-out" aria-live="polite"></div></section>` +
    `<section class="result"><h2>${esc(u('listH'))}</h2><ul class="checklist">${NKT_ITEMS.map((k) => `<li><label class="check"><input type="checkbox" data-nk="${k}"> ${esc(u(`item.${k}`))}</label></li>`).join('')}</ul><p id="nk-prog" class="muted" aria-live="polite"></p></section>`;
  const input = tableInput(root.querySelector('#in'), t);
  const out = root.querySelector('#nk-out'), prog = root.querySelector('#nk-prog');
  const boxes = [...root.querySelectorAll('input[data-nk]')];
  const upd = () => { prog.textContent = u('progress', { done: boxes.filter((b) => b.checked).length, total: boxes.length }); };
  boxes.forEach((b) => b.addEventListener('change', upd)); upd();
  root.querySelector('#nk-run').addEventListener('click', () => {
    const codes = input.rows().map((r) => String(r[0] ?? '').trim()).filter(Boolean).slice(0, 2000);
    if (!codes.length) { out.innerHTML = `<p class="error" role="alert">${esc(u('empty'))}</p>`; return; }
    let okN = 0;
    const rows = codes.map((raw) => {
      const v = validateGtin(raw);
      if (v.ok) { okN++; return [raw, '✓', v.type, v.digits.length !== 13 ? '—' : prefixOf(v.digits) === 'KZ' ? u('prefixKz') : u('prefixOther'), '']; }
      const full = v.reason === 'length' ? completeEan(raw) : null;
      const body12 = v.reason === 'check' && v.digits.length === 12 ? completeEan(raw) : null;   // 12 digits that fail as GTIN-12 may be an EAN-13 without its check digit
      return [raw, '✗', '', '', v.reason === 'check' ? u('err.check', { expected: v.expected }) + (body12 ? `; ${u('err.addCheck', { code: body12 })}` : '') : full && full !== raw.replace(/[\s-]/g, '') ? u('err.addCheck', { code: full }) : u(`err.${v.reason}`)];
    });
    out.innerHTML = `<p>${esc(u('summary', { ok: okN, bad: codes.length - okN }))}</p>` + table([u('col.code'), u('col.ok'), u('col.type'), u('col.prefix'), u('col.problem')], rows.slice(0, 500));
  });
}

/* ------------------------------------------------------------------ 5. Excel validator ------------------------------------------------------------------ */
const VAL_FIELDS = ['sku', 'name', 'price', 'qty', 'barcode'];
function excelPage(root, t) {
  const u = (k, v) => t(`tools.excelCheck.ui.${k}`, v);
  root.innerHTML = `<section><h2>${esc(t('shell.inputs'))}</h2><p class="muted">${esc(u('hint'))}</p><div id="in"></div><div id="map"></div><div class="actions"><button type="button" id="ev-run">${esc(u('run'))}</button><button type="button" id="ev-csv" class="secondary" disabled>${esc(u('report'))}</button></div></section><section class="result" id="ev-out" aria-live="polite"></section>`;
  const out = root.querySelector('#ev-out'), mapBox = root.querySelector('#map'), csvBtn = root.querySelector('#ev-csv');
  let report = null, shownFor = null;
  const input = tableInput(root.querySelector('#in'), t, () => { shownFor = null; report = null; csvBtn.disabled = true; mapBox.innerHTML = ''; out.innerHTML = ''; showMap(); });
  function showMap() {
    const rows = input.rows();
    if (!rows.length) return;
    mapBox.innerHTML = `<h3>${esc(u('mapH'))}</h3>${mappingSelects(rows[0], autoMap(rows[0], VAL_FIELDS), VAL_FIELDS, t)}`;
    shownFor = rows;
  }
  root.querySelector('#ev-run').addEventListener('click', () => {
    const rows = input.rows();
    csvBtn.disabled = true; report = null;
    if (rows.length < 2) { out.innerHTML = `<p class="error" role="alert">${esc(u('empty'))}</p>`; return; }
    if (shownFor !== rows) showMap();
    const map = readMap(mapBox, VAL_FIELDS);
    if (Object.values(map).every((i) => i < 0)) { out.innerHTML = `<p class="error" role="alert">${esc(u('noColumns'))}</p>`; return; }
    const res = validateProducts(splitTable(rows), map);
    report = { res, rows };
    const { stats } = res;
    const codeRows = Object.entries(stats.byCode).sort((a, b) => b[1] - a[1]).map(([c, n]) => [t(`trade.issue.${c}`), n]);
    const show = res.issues.slice(0, 300).map((i) => [i.row, t(`trade.map.${i.field}`), t(`trade.issue.${i.code}`) + (i.code === 'barcodeBad' && i.reason === 'check' ? ` (${u('expected', { d: i.expected })})` : '') + (i.ref ? ` (${u('sameAs', { n: i.ref })})` : ''), i.value]);
    out.innerHTML = `<h2>${esc(t('shell.result'))}</h2><p class="${stats.rowsWithErrors ? 'error' : 'muted'}"><strong>${esc(stats.rowsWithErrors === 0 ? u('allOk', { rows: stats.rows }) : u('summary', { rows: stats.rows, bad: stats.rowsWithErrors, warn: stats.rowsWithWarnings }))}</strong></p>` +
      (codeRows.length ? table([u('colIssue'), u('colCount')], codeRows) + table([u('colRow'), u('colField'), u('colIssue'), u('colValue')], show) + (res.issues.length > 300 ? `<p class="muted">${esc(u('more', { n: res.issues.length - 300 }))}</p>` : '') : '');
    csvBtn.disabled = res.issues.length === 0;
  });
  csvBtn.addEventListener('click', () => {
    if (!report) return;
    download(`excel-check-${stamp()}.csv`, toCsv([[u('colRow'), u('colField'), u('colIssue'), u('colValue'), u('colSeverity')], ...report.res.issues.map((i) => [i.row, t(`trade.map.${i.field}`), t(`trade.issue.${i.code}`), i.value, i.severity])]), CSV);
  });
}

/* ------------------------------------------------------------------ 6. duplicate remover ------------------------------------------------------------------ */
function dedupePage(root, t) {
  const u = (k, v) => t(`tools.dedupe.ui.${k}`, v);
  root.innerHTML = `<section><h2>${esc(t('shell.inputs'))}</h2><div id="in"></div><div id="cols"></div>` +
    `<label class="check"><input type="checkbox" id="dd-case" checked> ${esc(u('ignoreCase'))}</label><label class="check"><input type="checkbox" id="dd-space" checked> ${esc(u('collapse'))}</label>` +
    `<label for="dd-keep">${esc(u('keep'))}</label><select id="dd-keep"><option value="first">${esc(u('first'))}</option><option value="last">${esc(u('last'))}</option></select>` +
    `<div class="actions"><button type="button" id="dd-run">${esc(u('run'))}</button></div></section><section class="result" id="dd-out" aria-live="polite"></section>`;
  const out = root.querySelector('#dd-out'), colsBox = root.querySelector('#cols');
  let result = null, base = null;
  const input = tableInput(root.querySelector('#in'), t, () => {
    result = null; out.innerHTML = ''; colsBox.innerHTML = '';
    const rows = input.rows();
    if (!rows.length) return;
    const m = autoMap(rows[0], ['barcode', 'sku', 'name']);
    const pick = m.barcode >= 0 ? m.barcode : m.sku >= 0 ? m.sku : 0;
    colsBox.innerHTML = `<h3>${esc(u('keyH'))}</h3><div class="mapping">${rows[0].map((h, i) => `<label class="check"><input type="checkbox" data-col="${i}"${i === pick ? ' checked' : ''}> ${esc(String(h || `#${i + 1}`).slice(0, 60))}</label>`).join('')}</div>`;
  });
  root.querySelector('#dd-run').addEventListener('click', () => {
    const rows = input.rows();
    result = null;
    if (rows.length < 2) { out.innerHTML = `<p class="error" role="alert">${esc(u('empty'))}</p>`; return; }
    const cols = [...colsBox.querySelectorAll('input[data-col]:checked')].map((c) => Number(c.dataset.col));
    if (!cols.length) { out.innerHTML = `<p class="error" role="alert">${esc(u('noKey'))}</p>`; return; }
    base = splitTable(rows);
    const r = dedupe(base, cols, { ignoreCase: root.querySelector('#dd-case').checked, collapseSpaces: root.querySelector('#dd-space').checked, keep: root.querySelector('#dd-keep').value });
    result = r;
    out.innerHTML = `<h2>${esc(t('shell.result'))}</h2><dl><div class="row primary"><dt>${esc(u('removed'))}</dt><dd>${r.removed.length}</dd></div><div class="row"><dt>${esc(u('kept'))}</dt><dd>${r.kept.length}</dd></div><div class="row"><dt>${esc(u('groups'))}</dt><dd>${r.groups}</dd></div></dl>` +
      `<div class="actions"><button type="button" id="dd-xlsx">${esc(u('dlClean'))} (XLSX)</button><button type="button" id="dd-csv" class="secondary">${esc(u('dlClean'))} (CSV)</button><button type="button" id="dd-rem" class="secondary"${r.removed.length ? '' : ' disabled'}>${esc(u('dlRemoved'))}</button></div>` +
      (r.removed.length ? table([u('colRow'), u('colSameAs'), u('colKey')], r.removed.slice(0, 200).map((x) => [x.n, x.dupOf, x.key])) + (r.removed.length > 200 ? `<p class="muted">${esc(u('more', { n: r.removed.length - 200 }))}</p>` : '') : `<p class="muted">${esc(u('none'))}</p>`);
    const cleanRows = () => [rows[0], ...r.kept.map((x) => x.cells)];
    out.querySelector('#dd-xlsx').addEventListener('click', () => download(`clean-${stamp()}.xlsx`, writeXlsx([{ name: 'Sheet1', rows: cleanRows().map((row, i) => row.map((c) => (i === 0 ? { v: c, s: 'header' } : c))), freezeHeader: true }]), XLSX));
    out.querySelector('#dd-csv').addEventListener('click', () => download(`clean-${stamp()}.csv`, toCsv(cleanRows()), CSV));
    out.querySelector('#dd-rem').addEventListener('click', () => download(`removed-${stamp()}.csv`, toCsv([[u('colRow'), u('colSameAs'), ...rows[0]], ...r.removed.map((x) => [x.n, x.dupOf, ...x.cells])]), CSV));
  });
}

/* ------------------------------------------------------------------ 7/8. templates ------------------------------------------------------------------ */
function templatePage(kind) {
  return (root, t, lang) => {
    const id = kind === 'warehouse' ? 'warehouseTpl' : 'expenseTpl';
    const u = (k, v) => t(`tools.${id}.ui.${k}`, v);
    const heads = (kind === 'warehouse' ? warehouseCsvRows : expenseCsvRows)(lang)[0];
    const base = TEMPLATE_NAMES[kind][lang] ?? TEMPLATE_NAMES[kind].en;
    root.innerHTML = `<section><h2>${esc(u('colsH'))}</h2><ol class="cols">${heads.map((h) => `<li>${esc(h)}</li>`).join('')}</ol><p class="muted">${esc(u('note'))}</p>` +
      `<div class="actions"><button type="button" id="tp-xlsx">${esc(u('dlXlsx'))}</button><button type="button" id="tp-csv" class="secondary">${esc(u('dlCsv'))}</button></div></section>`;
    root.querySelector('#tp-xlsx').addEventListener('click', () => download(`${base}.xlsx`, writeXlsx((kind === 'warehouse' ? warehouseSheets : expenseSheets)(lang)), XLSX));
    root.querySelector('#tp-csv').addEventListener('click', () => download(`${base}.csv`, toCsv((kind === 'warehouse' ? warehouseCsvRows : expenseCsvRows)(lang)), CSV));
  };
}

/* ------------------------------------------------------------------ 10. ABC ------------------------------------------------------------------ */
const ABC_FIELDS = ['sku', 'name', 'revenue', 'profit'];
function abcPage(root, t) {
  const u = (k, v) => t(`tools.abcTool.ui.${k}`, v);
  root.innerHTML = `<section><h2>${esc(t('shell.inputs'))}</h2><p class="muted">${esc(u('hint'))}</p><div id="in"></div><div id="map"></div>` +
    `<div class="actions"><button type="button" id="abc-run">${esc(u('run'))}</button></div></section><section class="result" id="abc-out" aria-live="polite"></section>`;
  const out = root.querySelector('#abc-out'), mapBox = root.querySelector('#map');
  const input = tableInput(root.querySelector('#in'), t, () => {
    out.innerHTML = ''; mapBox.innerHTML = '';
    const rows = input.rows();
    if (rows.length) mapBox.innerHTML = `<h3>${esc(u('mapH'))}</h3>${mappingSelects(rows[0], autoMap(rows[0], ABC_FIELDS), ABC_FIELDS, t)}<label for="abc-metric">${esc(u('metric'))}</label><select id="abc-metric"><option value="revenue">${esc(u('byRevenue'))}</option><option value="contribution">${esc(u('byProfit'))}</option></select>`;
  });
  root.querySelector('#abc-run').addEventListener('click', () => {
    const rows = input.rows();
    if (rows.length < 2) { out.innerHTML = `<p class="error" role="alert">${esc(u('empty'))}</p>`; return; }
    const map = readMap(mapBox, ABC_FIELDS);
    if (map.revenue < 0 || (map.sku < 0 && map.name < 0)) { out.innerHTML = `<p class="error" role="alert">${esc(u('noColumns'))}</p>`; return; }
    const metric = mapBox.querySelector('#abc-metric')?.value === 'contribution' && map.profit >= 0 ? 'contribution' : 'revenue';
    const inp = abcInput(splitTable(rows), map);
    const abc = runAbc(inp.items, metric);
    if (!abc.rows.length) { out.innerHTML = `<p class="error" role="alert">${esc(u('nothing'))}</p>`; return; }
    const cls = ['A', 'B', 'C'];
    const csvRows = [[u('colClass'), u('colKey'), u('colName'), u('colValue'), u('colShare'), u('colCum')], ...abc.rows.map((r) => [r.class, r.key, r.name, r.value, r.sharePct, r.cumulativePct])];
    out.innerHTML = `<h2>${esc(t('shell.result'))}</h2>` + table([u('colClass'), u('colCount'), u('colShareOfTotal')], cls.map((c) => [c, abc.counts[c], t.pct(abc.shareByClass[c] ?? 0)])) +
      `<p class="muted">${esc(u('total', { total: t.money(abc.total), n: abc.rows.length }))}${inp.skipped.length || abc.excluded ? ` ${esc(u('skipped', { n: inp.skipped.length + abc.excluded }))}` : ''}</p>` +
      `<div class="actions"><button type="button" id="abc-xlsx">XLSX</button><button type="button" id="abc-csv" class="secondary">CSV</button></div>` +
      table(csvRows[0], abc.rows.slice(0, 300).map((r) => [r.class, r.key, r.name, t.num(r.value), t.pct(r.sharePct), t.pct(r.cumulativePct)])) + (abc.rows.length > 300 ? `<p class="muted">${esc(u('more', { n: abc.rows.length - 300 }))}</p>` : '');
    out.querySelector('#abc-xlsx').addEventListener('click', () => download(`abc-${stamp()}.xlsx`, writeXlsx([{ name: 'ABC', rows: csvRows.map((row, i) => row.map((c, k) => (i === 0 ? { v: c, s: 'header' } : k === 3 ? { v: c, s: 'money' } : c))), widths: [8, 18, 40, 16, 12, 14], freezeHeader: true }]), XLSX));
    out.querySelector('#abc-csv').addEventListener('click', () => download(`abc-${stamp()}.csv`, toCsv(csvRows), CSV));
  });
}

const PAGES = { barcodeGen: barcodePage, priceTag: priceTagPage, qrGen: qrPage, nktHelper: nktPage, excelCheck: excelPage, dedupe: dedupePage, warehouseTpl: templatePage('warehouse'), expenseTpl: templatePage('expense'), abcTool: abcPage };

export function mountTrade(tool, root, t, lang) {
  document.body.classList.add('wide');
  (PAGES[tool.id] ?? (() => {}))(root, t, lang);
}
