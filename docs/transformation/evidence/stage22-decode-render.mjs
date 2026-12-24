import fs from 'node:fs';
import { createRequire } from 'node:module';
const WT = '/tmp/claude-0/-home-user-contamination-kz/c5a3f72b-6756-4e08-a1d9-73b030fd18f3/scratchpad/wt/kaspi-seller-hub';
const { chromium } = createRequire(WT + '/tests/e2e/site-tools.mjs')('playwright');
const { makeBarcode, gtinCheckDigit } = await import(WT + '/site-tools/core/trade-barcode.js');
const { qrMatrix, qrSvg } = await import(WT + '/site-tools/core/trade-qr.js');
let seed = 99; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const items = [];   // {kind, text, svg}
for (let i = 0; i < 150; i++) { const b = Array.from({ length: 12 }, () => Math.floor(rnd() * 10)).join(''); const v = makeBarcode(b); items.push({ kind: 'EAN13', text: b + gtinCheckDigit(b), svg: v.svg }); }
for (let i = 0; i < 40; i++) { const b = Array.from({ length: 7 }, () => Math.floor(rnd() * 10)).join(''); const v = makeBarcode(b); items.push({ kind: 'EAN8', text: b + gtinCheckDigit(b), svg: v.svg }); }
const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
for (let i = 0; i + 12 <= all.length; i += 4) { const s = all.slice(i, i + 12).trim() || 'x'; if (s !== s.trim() || !s) continue; items.push({ kind: 'Code128', text: s, svg: makeBarcode(s, { kind: 'code128' }).svg }); }
for (const s of ['SKU-0001', 'ABC123', 'Тест'.length ? 'Test-ß'.replace('ß', 's') : '', 'a', 'Zz~}|{', '"quote"', '12345', '1234567890123456', '00', '99', '0102030405']) items.push({ kind: 'Code128', text: s, svg: makeBarcode(s, { kind: 'code128' }).svg });
for (const s of ['https://saudapulse.kz', 'Привет, Қазақстан! ә ғ қ ң ө ұ ү һ і', 'WIFI:T:WPA;S:a\;b;P:c;;', 'x'.repeat(500), '1', 'Line1\nLine2']) for (const lv of ['L', 'M', 'Q', 'H']) { const m = qrMatrix(s, lv); items.push({ kind: 'QR' + lv, text: s, svg: qrSvg(m.matrix, { px: 300 }) }); }
const browser = await chromium.launch(); const page = await browser.newPage({ deviceScaleFactor: 3 });
fs.mkdirSync('/tmp/claude-0/dec', { recursive: true });
const manifest = [];
for (let b = 0; b * 12 < items.length; b++) {
  const chunk = items.slice(b * 12, b * 12 + 12);
  await page.setContent(`<body style="margin:0;background:#fff">${chunk.map((c) => `<div style="padding:30px;display:inline-block;vertical-align:top">${c.svg.replace(/width="([\d.]+)mm" height="([\d.]+)mm"/, (m, w, h) => `width="${w * 4}" height="${h * 4}"`)}</div>`).join('')}</body>`);
  const f = `/tmp/claude-0/dec/b${b}.png`; await page.screenshot({ path: f, fullPage: true });
  manifest.push({ file: f, expected: chunk.map((c) => ({ kind: c.kind, text: c.text })) });
}
fs.writeFileSync('/tmp/claude-0/dec/manifest.json', JSON.stringify(manifest)); await browser.close(); console.log('rendered', items.length, 'symbols in', manifest.length, 'images');
