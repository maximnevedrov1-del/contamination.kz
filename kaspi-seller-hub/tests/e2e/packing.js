// Fulfilment in the packer panel (real Chromium + extension): claim lock shown and enforced,
// «only unprinted» filter, batch-print selection (senior only), packing photo (local IndexedDB),
// plain packer has no batch print. Uses ../billcopy (mock Supabase :8098, mock Kaspi :8099).
// The packer session is seeded into chrome.storage.session (sign-in itself is covered by team.js).
const { chromium } = require('playwright'); require('./offline');
const path = require('path');
const EXT = path.join(__dirname, '../billcopy');
let fails = 0;
const check = (n, ok, i = '') => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : i); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, 'packprof' + Date.now()), { headless: true, channel: 'chromium', viewport: { width: 1440, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const errs = [], external = [];
  const d = await ctx.newPage();
  d.on('pageerror', (e) => errs.push(e.message));
  d.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob|about):/.test(u) && !/localhost/.test(u)) external.push(u); });
  const url = `chrome-extension://${id}/dashboard/dashboard.html#account`;
  const msg = (type, payload) => d.evaluate(([t, p]) => chrome.runtime.sendMessage({ type: t, payload: p }), [type, payload]);

  await d.goto(url);
  await d.evaluate(() => { ['home', 'orders', 'settings', 'account'].forEach((r) => localStorage.setItem(`ksh.guide.${r}`, '1')); localStorage.setItem('ksh.tourDone', '1'); });
  await d.waitForSelector('input[type=email]');
  await d.fill('input[type=email]', 'shopowner@example.kz'); await d.check('label.consent input'); await d.click('button:has-text("Получить код")');
  await d.waitForSelector('input[autocomplete=one-time-code]'); await d.fill('input[autocomplete=one-time-code]', '123456'); await d.click('button:has-text("Войти")');
  await d.waitForSelector('.plan-chip:has-text("Пробный период")', { timeout: 15000 });
  await msg('ui:connectApi', { shopId: null, name: 'Магазин А', token: 'GOOD-TOKEN-1234' }); await sleep(5000);
  const A = Object.values((await msg('ui:getState')).settings.stores).find((s) => s.name === 'Магазин А').id;

  // warehouse on (owner PIN), then seed a signed-in SENIOR packer for store A
  await msg('ui:warehouseSet', { enabled: true, pin: '2468' });
  const seed = (member) => sw.evaluate(async (m) => { await chrome.storage.session.set({ 'ksh.staffActive': { email: m.email, member: m, lastOkAt: Date.now() } }); }, member);
  const senior = { id: 's1', name: 'Старший', email: 'senior@example.kz', shopIds: [A], canAccept: true };
  await seed(senior);
  await d.goto(url.replace('#account', '#orders')); await d.reload(); await sleep(2000);
  await d.waitForSelector('.pack__queue', { timeout: 15000 });
  const ids = await d.$$eval('.pack__qitem', (b) => b.map((x) => x.dataset.order));
  check('0 queue has orders to work with', ids.length >= 3, ids.join());
  const [o1, o2, o3] = ids;

  // 1. a colleague holds o1 → locked in the queue, cannot be opened, worker refuses pack
  await sw.evaluate(async ([shop, order]) => { await chrome.storage.local.set({ 'ksh.packClaims': { [`${shop}::${order}`]: { by: 'other@example.kz', name: 'Коллега', at: Date.now(), until: Date.now() + 600000 } } }); }, [A, o1]);
  await d.evaluate(() => document.querySelector('[data-action=pack-refresh]')?.click()); await sleep(5200); await d.reload(); await sleep(2500);
  const item1 = d.locator(`.pack__qitem[data-order="${o1}"]`);
  check('1 held order is marked with the colleague\'s name and disabled', (await item1.getAttribute('data-locked')) === '1' && (await item1.innerText()).includes('Коллега') && (await item1.isDisabled()));
  const r1 = await msg('ui:pack', { items: [{ shopId: A, orderId: o1, url: '' }] });
  check('1 worker refuses ui:pack on the held order (packLocked)', r1?.error === 'packLocked', JSON.stringify(r1));
  const c1 = await msg('ui:packClaim', { shopId: A, orderId: o1 });
  check('1 second claim refused with the holder\'s name', c1?.error === 'packLocked' && c1.by === 'Коллега', JSON.stringify(c1));

  // 2. free order: claim on open, then photo
  await d.locator(`.pack__qitem[data-order="${o2}"]`).click(); await sleep(800);
  check('2 free order opens and is claimed by me', (await d.locator('.pack__ohead').count()) === 1 && !!(await sw.evaluate(async (k) => ((await chrome.storage.local.get('ksh.packClaims'))['ksh.packClaims'] || {})[k], `${A}::${o2}`)));
  const jpeg = await d.evaluate(async () => { const c = document.createElement('canvas'); c.width = 2400; c.height = 1800; const x = c.getContext('2d'); x.fillStyle = '#4a90d9'; x.fillRect(0, 0, 2400, 1800); x.fillStyle = '#fff'; x.fillRect(200, 200, 900, 600); return [...new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95))).arrayBuffer())]; });
  await d.setInputFiles('#packPhotoInput', { name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg) }); await sleep(1500);
  const photo = await d.evaluate(async ([shop, order]) => {
    const db = await new Promise((ok, no) => { const r = indexedDB.open('saudapulse-packing'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const rec = await new Promise((ok) => { const q = db.transaction('photos').objectStore('photos').get(`${shop}::${order}`); q.onsuccess = () => ok(q.result); });
    return rec && { bytes: rec.bytes, mime: rec.mime, by: rec.by };
  }, [A, o2]);
  check('2 photo stored locally (≤400 KB JPEG, packer name)', photo && photo.mime === 'image/jpeg' && photo.bytes > 0 && photo.bytes <= 400 * 1024 && photo.by === 'Старший', JSON.stringify(photo));
  check('2 button now offers «retake»', (await d.locator('[data-action=pack-photo]').innerText()).includes('Переснять'));
  await d.locator('.pack__ohead button:has-text("Закрыть")').click(); await sleep(800);
  const claimsAfter = await sw.evaluate(async (k) => ((await chrome.storage.local.get('ksh.packClaims'))['ksh.packClaims'] || {})[k], `${A}::${o2}`);
  check('2 closing the order releases my claim', !claimsAfter);
  await sleep(4500); await d.reload(); await sleep(2500);
  check('2 📷 badge on the order in the queue', (await d.locator(`.pack__qitem[data-order="${o2}"] [data-badge=photo]`).count()) === 1);

  // 3. unprinted filter + batch print (senior)
  await msg('ui:markPrinted', { items: [{ shopId: A, orderId: o3 }] });
  await sleep(4500); await d.reload(); await sleep(2500);
  check('3 printed badge shown', (await d.locator(`.pack__qitem[data-order="${o3}"] [data-badge=printed]`).count()) === 1);
  await d.locator('[data-field=onlyUnprinted]').check(); await sleep(500);
  check('3 «only unprinted» hides the printed order, keeps the others', (await d.locator(`.pack__qitem[data-order="${o3}"]`).count()) === 0 && (await d.locator(`.pack__qitem[data-order="${o2}"]`).count()) === 1);
  check('3 batch-print disabled with nothing ticked', await d.locator('[data-action=batch-print]').isDisabled());
  await d.locator(`[data-select="${o2}"]`).check(); await sleep(300);
  check('3 batch-print enabled after ticking', !(await d.locator('[data-action=batch-print]').isDisabled()) && (await d.locator('[data-action=batch-print]').innerText()).includes('(1)'));
  const batch2 = await msg('ui:print', { items: [{ shopId: A, orderId: o2 }, { shopId: A, orderId: o3 }] });
  check('3 senior may print several at once', batch2?.error !== 'staffNotAllowed', JSON.stringify(batch2));

  // 4. plain packer: no tick-boxes / batch button, worker refuses batch print and accept
  await seed({ ...senior, id: 'p1', name: 'Сборщик', email: 'plain@example.kz', canAccept: false });
  await d.reload(); await sleep(2500);
  check('4 plain packer: no batch-print button and no tick-boxes', (await d.locator('[data-action=batch-print]').count()) === 0 && (await d.locator('.pack__sel').count()) === 0);
  const b4 = await msg('ui:print', { items: [{ shopId: A, orderId: o2 }, { shopId: A, orderId: o3 }] });
  const a4 = await msg('ui:accept', { items: [{ shopId: A, orderId: o2 }] });
  check('4 worker refuses batch print and accept for the plain packer', b4?.error === 'staffNotAllowed' && a4?.error === 'staffNotAllowed', JSON.stringify([b4, a4]));
  const j4 = await msg('ui:packLogGet');
  check('4 plain packer cannot read the journal', j4?.error === 'staffNotAllowed', JSON.stringify(j4));

  check('no external requests (Local-First)', external.length === 0, external.join());
  check('no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
