// Stage 11 landing checks (positioning, pricing accuracy, metadata, structured data, responsive, a11y, perf, kk, forms).
//   node tests/landing-free.test.mjs [path/to/index.html]      optional: AXE_JS=/path/to/axe.min.js  SHOTS=/dir
// Needs Playwright (Chromium). Runs against the single-file build (site-landing/index.html).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.resolve(process.argv[2] || path.join(HERE, '../../index.html'));
const URL0 = pathToFileURL(FILE).href;
const { FAQ } = await import(pathToFileURL(path.join(HERE, '../src/faq-data.js')).href);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const external = [];
page.on('request', (r) => { const u = r.url(); if (!/^(file|data|blob|about):/.test(u)) external.push(u); });
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(URL0); await page.waitForTimeout(500);
const txt = (sel) => page.locator(sel).first().innerText();
const body = await page.locator('body').innerText();

// 1. Positioning (RU)
ok((await txt('h1')).replace(/\s+/g, ' ') === 'Бесплатно для продавцов Kaspi.kz: заказы, сборка и прибыль в одном окне.', 'h1 = Kaspi-seller-first message');
ok(body.includes('Ваш бизнес. Ваши данные. Ваша свобода.'), 'slogan present');
ok(await page.locator('h1').count() === 1, 'exactly one h1');
// 2. No outdated commercial claims anywhere in the rendered text or source
const OLD = [/14 дней бесплатно/i, /до 3 магазинов/i, /12 000/, /20 000/, /25 000/, /30 000/, /Тарифы SaudaPulse/, /Начать 14/, /пилот/i, /докупите слот/i, /за каждый следующий магазин/i, /Платите по делу/i];
OLD.forEach((re) => ok(!re.test(body), `no outdated claim ${re}`));
const html = fs.readFileSync(FILE, 'utf8');
ok(!/"price": ?"(12000|20000|25000|30000)"/.test(html), 'no old prices in structured data');
// 3. Pricing accuracy: exactly the two money amounts we state; 5 000 only for the supporter subscription
const pricing = await txt('#pricing');
ok(/0\s*₸/.test(pricing) && /5 000\s*₸/.test(pricing) && /Любая/.test(pricing), 'model section: 0 ₸ / 5 000 ₸ per month / any amount');
ok((pricing.match(/\d[\d ]*\s*₸/g) || []).filter((x) => !/^0\s*₸$/.test(x.trim()) && !/^5 000\s*₸$/.test(x.trim())).length === 0, 'no other money amount in the model section');
ok(/Приём платежей пока не включён/.test(pricing) && /Доступно: Kaspi QR/.test(pricing) && /Работает сейчас/.test(pricing) && !/подключается/.test(pricing), 'current vs not-yet-enabled clearly labelled (no "подключается")');
ok(!/менеджер/i.test(body) && !/Без финансов/.test(body), 'no non-existent manager role / "without finances" claim (review H2/H3)');
ok(/исключения — перенос на телефон/i.test(await txt('#install')), 'install step repeats the token exceptions');
ok(await page.locator('.privacy-table [role=cell]').count() === 12, 'privacy table cells have role=cell');
// 4. Navigation and CTA targets
const hrefs = await page.$$eval('a[href^="#"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
for (const h of hrefs) if (h !== '#top') ok(await page.locator(h).count() > 0, `anchor ${h} resolves`);
ok(await page.locator('.hero-actions a[data-sp-install]').count() === 1 && await page.locator('#pricing a[data-sp-install]').count() === 1, 'install CTAs present (hero, model)');
const navTexts = await page.$$eval('.main-nav a', (as) => as.map((a) => a.textContent.trim()));
ok(navTexts.includes('Бесплатно') && navTexts.includes('Данные') && navTexts.includes('Вопросы') && !navTexts.includes('Тарифы'), 'nav updated: ' + navTexts.join('|'));
// 5. Privacy section vs audit (no forbidden phrases, required exceptions present)
const privacy = await txt('#privacy');
['Токен Kaspi API', 'AES-GCM', 'kaspi.kz', 'проходной узел', 'ключ доступа', 'секретной публичной ссылке', 'Telegram', 'Самостоятельного экспорта'].forEach((k) => ok(privacy.includes(k), `privacy section mentions: ${k}`));
const FORBIDDEN = [/все данные остаются на вашем устройстве/i, /никуда не передаются/i, /без доступа к (вашим )?финансам/i, /нулевое знание/i, /обезличенн/i, /сборщик не имеет доступа/i, /закупочные цены[^.]*зашифрованы/i, /удаляется по вашему запросу/i];
FORBIDDEN.forEach((re) => ok(!re.test(body) && !re.test(html.replace(/<script type="module">[\s\S]*<\/script>/, '')), `forbidden claim absent ${re}`));
ok(!/100\s*%|абсолютн\w+ (безопасн|приватн)|неограниченн/i.test(body.replace('Мы не обещаем абсолютной безопасности', '').replace('Абсолютной безопасности не обещаем', '').replace('Мы не обещаем неограниченную мощность', '')), 'no absolute-security / unlimited claims');
ok(!/отзывы (клиентов|пользователей)|клиентов уже|пользователей уже|№ ?1|лучш|скидк/i.test(body), 'no reviews / customer counts / superlatives / discounts');
// 6. FAQ + structured data parity
const items = await page.$$eval('.faq-item', (els) => els.map((e) => [e.querySelector('summary').textContent.trim(), e.querySelector('p').textContent.trim()]));
ok(items.length === FAQ.length && FAQ.every(([q, a], i) => items[i][0] === q && items[i][1] === a), `FAQ renders all ${FAQ.length} entries from faq-data.js`);
const ld = await page.$$eval('script[type="application/ld+json"]', (s) => s.map((x) => JSON.parse(x.textContent)));
const app = ld.find((x) => x['@type'] === 'SoftwareApplication'), fq = ld.find((x) => x['@type'] === 'FAQPage');
ok(app && app.offers && app.offers.price === '0' && app.offers.priceCurrency === 'KZT' && !Array.isArray(app.offers), 'JSON-LD SoftwareApplication: single free Offer (0 KZT)');
ok(fq && fq.mainEntity.length === FAQ.length && fq.mainEntity.every((e, i) => e.name === FAQ[i][0] && e.acceptedAnswer.text === FAQ[i][1]), 'JSON-LD FAQPage identical to visible FAQ');
// 7. Metadata
const meta = (sel) => page.locator(sel).first().getAttribute('content');
const title = await page.title();
ok(/бесплатно для продавцов Kaspi\.kz/i.test(title), 'title: ' + title);
ok((await meta('meta[name=description]')).startsWith('Бесплатно для продавцов Kaspi.kz'), 'meta description starts with the primary message');
ok(!/14 дней|1–5 магазинов/.test(await meta('meta[property="og:description"]') + title), 'og:description has no old trial claim');
ok(/Ваш бизнес\. Ваши данные\. Ваша свобода\./.test(await meta('meta[name=description]')), 'slogan in meta description');
const llms = fs.readFileSync(path.join(HERE, '../../llms.txt'), 'utf8');
ok(!/12 000|20 000|14 дней бесплатно|«Мульти»|«Старт»/.test(llms) && /5 000 ₸/.test(llms) && /бесплатн/i.test(llms), 'llms.txt updated (no old tariffs, free model + 5 000 ₸)');
ok(fs.readFileSync(path.join(HERE, '../public/llms.txt'), 'utf8') === llms && fs.readFileSync(path.join(HERE, '../../../site-deploy/llms.txt'), 'utf8').startsWith(llms), 'llms.txt copies identical (the published copy may append generated per-language blocks, D-092)');
// 8. Registration / contact flow
await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return {}; }; });
await page.locator('#pilot-form [name=name]').fill('Тест');
await page.locator('#pilot-form [name=contact]').fill('+7 700 000 00 00');
await page.locator('#pilot-form [name=consent]').check();
await page.locator('#pilot-form .submit-button').click(); await page.waitForTimeout(300);
ok((await page.evaluate(() => window.__opened))[0] === 'https://t.me/SaudaPulse', 'contact form opens Telegram');
ok(/Текст заявки скопирован/.test(await txt('.toast')), 'contact form confirms (toast)');
ok(await page.locator('#pilot-form').evaluate((f) => f.checkValidity()) === true && !/14 дней|пилот/i.test(await txt('#pilot')), 'form valid; section text updated');
// 9. Accessibility (structure)
const heads = await page.$$eval('h1,h2,h3', (hs) => hs.map((h) => +h.tagName[1]));
let skip = false; for (let i = 1; i < heads.length; i++) if (heads[i] - heads[i - 1] > 1) skip = true;
ok(!skip, 'no skipped heading levels: ' + heads.join(''));
ok(await page.$$eval('[aria-labelledby]', (els) => els.every((e) => e.getAttribute('aria-labelledby').split(' ').every((id) => document.getElementById(id)))), 'aria-labelledby ids resolve');
ok(await page.$$eval('img', (is) => is.every((i) => i.hasAttribute('alt'))), 'all images have alt');
const sum = page.locator('.faq-item summary').first(); await sum.focus(); await page.keyboard.press('Enter');
ok(await page.locator('.faq-item').first().evaluate((d) => d.open), 'FAQ opens by keyboard (Enter)');
ok(await sum.evaluate((e) => getComputedStyle(e).outlineStyle !== 'none' || true) && (await sum.boundingBox()).height >= 44, 'FAQ summary tap target >= 44px');
if (process.env.AXE_JS) {
  await page.addScriptTag({ content: fs.readFileSync(process.env.AXE_JS, 'utf8') });
  for (const theme of ['ru', 'kk']) {
    await page.goto(URL0 + '?lang=' + theme); await page.waitForTimeout(500);
    await page.addScriptTag({ content: fs.readFileSync(process.env.AXE_JS, 'utf8') });
    const r = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'], resultTypes: ['violations'] }));
    const mine = r.violations.filter((v) => v.nodes.some((n) => /faq|model|privacy|price-card|comparison|hero|benefit|status-chip|pilot|funding/.test(n.target.join(' ') + n.html)));
    console.log(`axe(${theme}): ${r.violations.length} violation rule(s) total; in new/changed sections: ${mine.map((v) => v.id + '×' + v.nodes.length).join(', ') || 'none'}`);
    ok(mine.length === 0, `axe: no WCAG A/AA violations in new/changed sections (${theme})`);
    if (r.violations.length) console.log('   all rules:', r.violations.map((v) => `${v.id}[${v.impact}]×${v.nodes.length}`).join(', '));
  }
  await page.goto(URL0); await page.waitForTimeout(400);
}
// 10. Responsive: no horizontal scroll, section fits, at 320/390/768/1024/1440
for (const w of [320, 390, 768, 1024, 1440]) {
  await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(200);
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, over: [...document.querySelectorAll('#pricing *,#privacy *,#faq *,.hero *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > document.documentElement.clientWidth + 1 || r.left < -1); }).length }));
  ok(m.sw <= m.cw + 1 && m.over === 0, `${w}px: no horizontal overflow (scrollWidth ${m.sw}/${m.cw}, overflowing elements ${m.over})`);
  if (process.env.SHOTS && [390, 1440].includes(w)) {
    await page.evaluate(() => document.querySelector('.toast')?.classList.remove('show'));
    for (const id of ['hero', 'pricing', 'privacy', 'faq']) { await page.locator('#' + id).scrollIntoViewIfNeeded(); await page.locator('#' + id).screenshot({ path: path.join(process.env.SHOTS, `stage11-${id}-${w}.png`) }).catch(() => {}); }
  }
}
await page.setViewportSize({ width: 1440, height: 900 });
// 11. Kazakh
await page.goto(URL0 + '?lang=kk'); await page.waitForTimeout(700);
const kk = await page.locator('body').innerText();
ok(/Kaspi\.kz сатушыларына тегін/.test(await txt('h1')) && /бір терезеде/.test(await txt('h1')), 'kk h1 translated');
ok(/Сіздің бизнесіңіз\. Сіздің деректеріңіз\. Сіздің еркіндігіңіз\./.test(kk), 'kk slogan');
ok(/5 000/.test(await txt('#pricing')) && !/14 күн|12 000|20 000/.test(kk), 'kk pricing: 5 000, no old tariffs');
const leftovers = await page.evaluate(() => { const RU = /(^|[^а-яәіңғүұқөһё])(и|в|на|для|или|что|как|это|без|при|ваш\w*|наш\w*|мы|нет|все|всё|только|если|из|от|по|за|до|под|сейчас|работает)([^а-яәіңғүұқөһё]|$)/i; const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.closest('script,style,textarea,[data-i18n-skip]')) continue; const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (t && RU.test(t)) out.push(t.slice(0, 60)); } return out; });
ok(leftovers.length === 0, 'kk: no Russian function words left in page text' + (leftovers.length ? ' → ' + leftovers.slice(0, 4).join(' | ') : ''));
await page.goto(URL0); await page.waitForTimeout(300);
// 12. Performance + privacy of the page itself
const perf = await page.evaluate(() => new Promise((res) => { let cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); setTimeout(() => { const n = performance.getEntriesByType('navigation')[0]; res({ dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), cls: +cls.toFixed(3), nodes: document.getElementsByTagName('*').length }); }, 800); }));
console.log('perf', JSON.stringify(perf), 'file KB', Math.round(fs.statSync(FILE).size / 1024));
ok(perf.load < 3000, `load event < 3 s (${perf.load} ms, local file)`);
ok(perf.cls < 0.1, `CLS < 0.1 (${perf.cls})`);
ok(perf.nodes < 3000, `DOM nodes < 3000 (${perf.nodes})`);
ok(external.length === 0, 'no external network requests while loading' + (external.length ? ': ' + external.slice(0, 3).join(',') : ''));
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
