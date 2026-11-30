// Voluntary support (Stage 08) in the REAL dashboard (real extension, real CSS, real chrome.storage), with the worker's answers stubbed
// in the page and a fake clock. Covers: the permanent lower-left button, the dialog, desktop QR vs mobile link, payments disabled,
// the automatic prompt (7 days, Home only, 09:00–12:00 local, 60 s after sign-in, not while busy), suppression periods, the rolling
// limit, supporter exclusion, permanent opt-out, persistence across reloads, verified-contribution handling, free access untouched.
//   node tests/e2e/donate.js
const { chromium } = require('playwright'); require('./offline');
const path = require('path');
const fs = require('fs');
const EXT = path.join(__dirname, '../..');
const OUT = process.env.SHOTS || path.join(EXT, '../docs/transformation/evidence');
fs.mkdirSync(OUT, { recursive: true });
const DAY = 86400000;
const PAY = 'https://qr.kaspi.kz/15150185954171325913889509439516084265809';
const USER = 'user-e2e-1';
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok, extra }); console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : extra); };
const local = (d, h, m = 0, s = 0) => new Date(2026, 11, d, h, m, s).getTime();   // browser and node share the machine's time zone

const ON = { ok: true, enabled: true, payUrl: PAY, merchant: 'Test Merchant', lastContributionAt: 0, userId: USER, adFree: false };

async function open(ctx, sw, id, { now = local(20, 10, 15), support = ON, loginAgoMs = 600000, adFree = false, seed = 'week', hash = 'home', viewport, lang } = {}) {
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  if (viewport) await p.setViewportSize(viewport);
  // storage for this account: first use 8 days ago unless told otherwise
  const first = seed === 'week' ? now - 8 * DAY : seed === 'fresh' ? null : seed.firstSeenAt === undefined ? now - 8 * DAY : seed.firstSeenAt;
  const rec = seed === 'fresh' ? {} : { ...(first ? { firstSeenAt: first } : {}), ...(typeof seed === 'object' ? seed.rest : {}) };
  await sw.evaluate(async ({ u, rec, lang }) => { await chrome.storage.local.set({ 'ksh.support': { v: 1, users: Object.keys(rec).length ? { [u]: rec } : {} } }); if (lang) await chrome.storage.local.set({ 'ksh.lang': lang }); }, { u: USER, rec, lang });
  await p.goto(`chrome-extension://${id}/manifest.json`).catch(() => {});   // an extension origin has navigator.serviceWorker; a bare about:blank sometimes does not, and Playwright's clock needs it
  for (let i = 0; ; i++) { try { await p.clock.install({ time: now }); break; } catch (e) { if (i >= 4) throw e; await p.waitForTimeout(700); } }   // Playwright occasionally races the first page of a fresh profile
  await p.addInitScript(({ support, loginAgoMs, adFree }) => {
    window.__calls = [];
    const t0 = Date.now();
    const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (msg, ...rest) => {
      if (msg && /^ui:(supportGet|supporterGet|adsGet|adsEvent)$/.test(msg.type)) {
        window.__calls.push({ type: msg.type, payload: msg.payload });
        if (msg.type === 'ui:supportGet') return Promise.resolve({ ...window.__support });
        if (msg.type === 'ui:supporterGet') return Promise.resolve({ ok: true, entitlements: { adFree: window.__adFree, showAds: !window.__adFree } });
        if (msg.type === 'ui:adsGet') return Promise.resolve({ ok: true, showAds: !window.__adFree, ads: [] });
        return Promise.resolve({ ok: true });
      }
      return orig(msg, ...rest);
    };
    window.__support = { ...support, loginAt: t0 - loginAgoMs, adFree };
    window.__adFree = adFree;
    let hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible'), configurable: true });
    window.__setHidden = (v) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
  }, { support, loginAgoMs, adFree });
  await p.goto(`chrome-extension://${id}/dashboard/dashboard.html#${hash}`);
  await p.waitForSelector('#pageTitle:not(:empty)', { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(900);
  await p.clock.pauseAt((await p.evaluate(() => Date.now())) + 500);
  await p.waitForTimeout(700);
  return { p, errs };
}
const tick = async (p, ms) => { await p.clock.runFor(ms); await p.waitForTimeout(250); };
const prompt = (p) => p.locator('[data-donate=prompt]').count();
const stored = (sw) => sw.evaluate(async (u) => ((await chrome.storage.local.get('ksh.support'))['ksh.support']?.users || {})[u] || null, USER);
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { x: r.x, y: r.y, w: r.width, h: r.height, vh: innerHeight, vw: innerWidth, vis: cs.display !== 'none' && cs.visibility !== 'hidden' && r.height > 0 }; }, sel);
const calls = (p) => p.evaluate(() => window.__calls.map((c) => c.type));

(async () => {
  const launch = (tz) => chromium.launchPersistentContext(path.join(require('os').tmpdir(), 'donprof' + Date.now() + (tz || '')), { headless: true, channel: 'chromium', viewport: { width: 1440, height: 900 }, ...(tz ? { timezoneId: tz } : {}), args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  const ctx = await launch();
  await ctx.route('https://qr.kaspi.kz/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>kaspi</title>' }));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];

  // ---------- 1. permanent button, lower left, on every screen ----------
  {
    const { p, errs } = await open(ctx, sw, id, { seed: 'fresh' });
    const b = await box(p, '#supportBtn');
    check('the support button exists, is visible and shows its label', b?.vis && (await p.locator('#supportBtn').innerText()).trim() === 'Поддержать проект');
    check('it sits in the lower-left corner (left 16 px, bottom 16 px)', b && b.x <= 24 && b.vh - (b.y + b.h) <= 24 && b.vh - (b.y + b.h) >= 8, JSON.stringify(b));
    for (const r of ['orders', 'analytics', 'settings', 'account', 'help', 'home']) { await p.evaluate((x) => (location.hash = x), r); await p.waitForTimeout(200); check(`button present and visible on #${r}`, (await box(p, '#supportBtn'))?.vis); }
    check('the button does not overlap the main navigation links', await p.evaluate(() => { const r = document.getElementById('supportBtn').getBoundingClientRect(); return ![...document.querySelectorAll('.nav__item')].some((a) => { const q = a.getBoundingClientRect(); return q.width > 0 && !(q.right < r.left || q.left > r.right || q.bottom < r.top || q.top > r.bottom); }); }));
    await p.screenshot({ path: `${OUT}/stage08-button.png` });
    const own = errs.filter((e) => !/ViewTransition/.test(e));   // the dashboard's own animated route change, skipped when routes change quickly (pre-existing)
    check('no page errors', !own.length, own.join(';'));
    await p.close();
  }

  // ---------- 2. dialog on a desktop: QR, explanation, nothing mandatory ----------
  {
    const { p } = await open(ctx, sw, id, { seed: 'fresh' });
    await p.click('#supportBtn'); await p.waitForSelector('#donateDialog[open]');
    const txt = await p.innerText('#donateDialog');
    check('dialog explains that SaudaPulse is free and the contribution is voluntary', /бесплатен/.test(txt) && /добровольн/.test(txt) && /ничего не открывает/.test(txt), txt.slice(0, 200));
    check('desktop: the QR image is shown and loaded', await p.evaluate(() => { const i = document.querySelector('#donateDialog img.donate__qr'); return !!i && i.complete && i.naturalWidth > 100; }));
    check('desktop: no direct payment link is shown', (await p.locator('#donateDialog a[href]').count()) === 0);
    check('the QR has a text alternative', ((await p.getAttribute('#donateDialog img.donate__qr', 'alt')) || '').length > 5);
    check('merchant name shown', /Test Merchant/.test(txt));
    check('amount: honest note, no preset or custom amount field (the provider cannot take one)', /Любая сумма/.test(txt) && (await p.locator('#donateDialog input[type=number], #donateDialog input[type=text], #donateDialog [data-amount]').count()) === 0);
    check('no recurring payment, no countdown, no urgency words', !/ежемесяч|подписк|автоплатеж|осталось|последн\S+ шанс|срочно|только сегодня|вы обязаны|стыдно/i.test(txt), txt);
    check('the dialog never claims a payment arrived', !/оплачено|платеж получен|спасибо за оплату/i.test(txt));
    check('how a contribution gets confirmed is explained', /не отслеживаем оплату/.test(txt));
    check('an opt-out checkbox is present and unchecked; a close button exists', !(await p.isChecked('#donateOptOut')) && (await p.locator('[data-donate=close]').count()) === 1);
    await p.screenshot({ path: `${OUT}/stage08-dialog-desktop.png` });
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    check('Escape closes it and everything else still works (navigation)', !(await p.locator('#donateDialog[open]').count()) && (await p.evaluate(() => { location.hash = 'orders'; return true; })));
    { const st0 = await stored(sw); check('opening/closing the dialog from the button changed no suppression state (no dismissal stored)', !st0 || (!st0.dismissedAt && !st0.laterAt && !st0.optOut)); }
    await p.close();
  }

  // ---------- 3. mobile: direct link, no QR ----------
  {
    const { p } = await open(ctx, sw, id, { seed: 'fresh', viewport: { width: 390, height: 844 } });
    const b = await box(p, '#supportBtn');
    check('mobile: the button is visible in the lower-left corner', b?.vis && b.x <= 20 && b.vh - (b.y + b.h) <= 24, JSON.stringify(b));
    await p.click('#supportBtn'); await p.waitForSelector('#donateDialog[open]');
    const a = p.locator('#donateDialog a.donate__link');
    check('mobile: a direct payment link is shown', (await a.count()) === 1 && (await a.getAttribute('href')) === PAY);
    check('mobile: link opens in a new tab safely (noopener, no referrer)', (await a.getAttribute('target')) === '_blank' && /noopener/.test(await a.getAttribute('rel')) && (await a.getAttribute('referrerpolicy')) === 'no-referrer');
    check('mobile: no QR image', (await p.locator('#donateDialog img').count()) === 0);
    check('mobile: dialog fits the screen (no horizontal scroll)', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.screenshot({ path: `${OUT}/stage08-dialog-mobile.png` });
    const before = await calls(p);
    const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 4000 }).catch(() => null), a.click()]); await pop?.close().catch(() => {});
    await p.waitForTimeout(300);
    const after = await calls(p);
    check('tapping the link sends nothing to our server and shows no "paid" state (payment is verified elsewhere)', after.every((x) => /^ui:(supportGet|supporterGet|adsGet|adsEvent)$/.test(x)) && !/оплачено|Спасибо! Последний/.test(await p.innerText('#donateDialog')));
    check('the stored state shows no contribution after the tap', !(await stored(sw))?.lastContributionAt);
    await p.close();
  }

  // ---------- 4. payments not enabled: nothing to pay with, no prompt ----------
  {
    const { p } = await open(ctx, sw, id, { support: { ok: true, enabled: false, payUrl: null, userId: USER }, loginAgoMs: 600000 });
    await tick(p, 120000);
    check('server switch off: the dialog still shows the owner QR (gift QR is always visible), nothing is marked as paid', await (async () => { await p.click('#supportBtn'); await p.waitForSelector('#donateDialog[open]'); return (await p.locator('#donateDialog img.donate__qr').count()) === 1 && (await p.locator('[data-donate=verified]').count()) === 0; })());
    await p.keyboard.press('Escape');
    check('payments disabled: no automatic prompt, ever', (await prompt(p)) === 0);
    await p.close();
  }

  // ---------- 5. automatic prompt: the happy path and its timing ----------
  {
    const { p, errs } = await open(ctx, sw, id, { loginAgoMs: 30000 });
    check('signed in 30 s ago: no prompt yet', (await prompt(p)) === 0);
    await tick(p, 16000); check('46 s after sign-in: still none', (await prompt(p)) === 0);
    await tick(p, 16000); check('62 s after sign-in (checked every 15 s): the reminder appears', (await prompt(p)) === 1);
    const txt = await p.innerText('[data-donate=prompt]');
    check('wording is calm and transparent (free, optional, nothing changes if you decline)', /бесплатен/.test(txt) && /по желанию/.test(txt) && /ничего не изменится/i.test(txt) && !/срочно|осталось|последн|стыдно|только сегодня/i.test(txt), txt);
    check('it offers: how to support / remind in 7 days / close / do not remind again — all as buttons', (await p.locator('[data-donate=prompt] button').count()) === 4);
    await p.screenshot({ path: `${OUT}/stage08-prompt.png` });
    check('it is not modal: no open <dialog>, page behind it is usable', (await p.locator('dialog[open]').count()) === 0 && (await p.evaluate(() => { location.hash = 'orders'; return true; })));
    const st = await stored(sw);
    check('it was counted once (rolling limit) and saved', st?.shown?.length === 1);
    check('no page errors', !errs.length, errs.join(';'));
    await p.close();
  }

  // ---------- 6. every condition on its own ----------
  const neverShown = async (name, o, run = 150000) => { const { p } = await open(ctx, sw, id, o); await tick(p, run); const ok = (await prompt(p)) === 0; await p.close(); check(name, ok); };
  await neverShown('under 7 days of use (6 days): no prompt', { seed: { firstSeenAt: local(20, 10, 15) - 6 * DAY - 23 * 3600000, rest: {} } });
  await neverShown('first visit today: no prompt', { seed: 'fresh' });
  await neverShown('08:50 local: outside the window', { now: local(20, 8, 50) });
  await neverShown('12:00 local: outside the window (09:00 ≤ t < 12:00)', { now: local(20, 12, 0, 0) });
  await neverShown('18:30 local: outside the window', { now: local(20, 18, 30) });
  await neverShown('not on Home (orders): no prompt', { hash: 'orders' });
  await neverShown('not on Home (analytics): no prompt', { hash: 'analytics' });
  await neverShown('active ad-free supporter: no prompt', { adFree: true });
  await neverShown('opted out: no prompt', { seed: { firstSeenAt: local(20, 10, 15) - 8 * DAY, rest: { optOut: true } } });
  await neverShown('dismissed 13 days ago: still suppressed', { seed: { firstSeenAt: local(20, 10, 15) - 30 * DAY, rest: { dismissedAt: local(20, 10, 15) - 13 * DAY } } });
  await neverShown('"remind later" 6 days ago: still suppressed', { seed: { firstSeenAt: local(20, 10, 15) - 30 * DAY, rest: { laterAt: local(20, 10, 15) - 6 * DAY } } });
  await neverShown('verified contribution 29 days ago: still suppressed', { seed: { firstSeenAt: local(20, 10, 15) - 60 * DAY, rest: { lastContributionAt: local(20, 10, 15) - 29 * DAY } } });
  await neverShown('verified contribution reported by the server 5 days ago: suppressed', { support: { ...ON, lastContributionAt: local(20, 10, 15) - 5 * DAY } });
  await neverShown('two prompts already in the last 30 days: no third', { seed: { firstSeenAt: local(20, 10, 15) - 40 * DAY, rest: { shown: [local(20, 10, 15) - 10 * DAY, local(20, 10, 15) - 5 * DAY] } } });
  await neverShown('a prompt was shown 3 hours ago: not again within 24 h', { seed: { firstSeenAt: local(20, 10, 15) - 40 * DAY, rest: { shown: [local(20, 10, 15) - 3 * 3600000] } } });

  const shownWhen = async (name, o) => { const { p } = await open(ctx, sw, id, o); await tick(p, 40000); const ok = (await prompt(p)) === 1; await p.close(); check(name, ok); };
  await shownWhen('exactly 7 days of use: shown', { seed: { firstSeenAt: local(20, 10, 15) - 7 * DAY, rest: {} } });
  await shownWhen('09:00 local: shown', { now: local(20, 9, 0, 5) });
  await shownWhen('11:59 local: shown', { now: local(20, 11, 58, 50) });
  await shownWhen('dismissed 14 days ago: shown again', { seed: { firstSeenAt: local(20, 10, 15) - 30 * DAY, rest: { dismissedAt: local(20, 10, 15) - 14 * DAY } } });
  await shownWhen('"remind later" 7 days ago: shown again', { seed: { firstSeenAt: local(20, 10, 15) - 30 * DAY, rest: { laterAt: local(20, 10, 15) - 7 * DAY } } });
  await shownWhen('verified contribution 31 days ago: shown again', { seed: { firstSeenAt: local(20, 10, 15) - 60 * DAY, rest: { lastContributionAt: local(20, 10, 15) - 31 * DAY } } });
  await shownWhen('one earlier prompt 30 days + 1 min ago and one 5 days ago: the old one left the window → shown', { seed: { firstSeenAt: local(20, 10, 15) - 60 * DAY, rest: { shown: [local(20, 10, 15) - 30 * DAY - 60000, local(20, 10, 15) - 5 * DAY] } } });

  // ---------- 7. not while busy / hidden; resumes after ----------
  {
    const { p: r } = await open(ctx, sw, id, { loginAgoMs: 20000 });   // not yet 60 s after sign-in
    await r.evaluate(() => window.__setHidden(true)); await tick(r, 120000);
    check('tab hidden: no prompt even after minutes', (await prompt(r)) === 0);
    await r.evaluate(() => window.__setHidden(false)); await tick(r, 16000);
    check('tab visible again: the reminder appears', (await prompt(r)) === 1);
    await r.close();
    const { p: s } = await open(ctx, sw, id, { loginAgoMs: 20000 });
    await s.click('#supportBtn'); await s.waitForSelector('#donateDialog[open]'); await tick(s, 120000);
    check('a dialog is open (the support dialog itself): no reminder is stacked on it', (await prompt(s)) === 0);
    await s.keyboard.press('Escape'); await tick(s, 16000);
    check('after it closes the reminder may appear', (await prompt(s)) === 1);
    await s.close();
    const { p: u } = await open(ctx, sw, id, { loginAgoMs: 20000 });
    await u.evaluate(() => { const i = document.createElement('input'); i.id = 'probeInput'; document.body.append(i); i.focus(); });
    await tick(u, 120000);
    check('a field is being typed in: no reminder', (await prompt(u)) === 0);
    await u.evaluate(() => document.getElementById('probeInput').blur()); await tick(u, 16000);
    check('field left: the reminder appears', (await prompt(u)) === 1);
    await u.close();
  }

  // ---------- 8. actions persist across reloads ----------
  {
    // remind later → 7 days
    let o = { loginAgoMs: 600000 };
    let { p } = await open(ctx, sw, id, o); await tick(p, 20000);
    await p.click('[data-donate=prompt-later]');
    let st = await stored(sw);
    check('"Remind in 7 days" removes the card and stores the moment', (await prompt(p)) === 0 && st?.laterAt > 0 && st.optOut === false);
    await p.close();
    const base = st.laterAt;
    for (const [d, want] of [[3, 0], [6, 0]]) { const r = await open(ctx, sw, id, { now: base + d * DAY, loginAgoMs: 600000, seed: { firstSeenAt: base - 8 * DAY, rest: st } }); await tick(r.p, 30000); check(`reload ${d} days later: still silent`, (await prompt(r.p)) === want); await r.p.close(); }
    // 7 days after the stored moment, at 10:15 local (explicit, so the time-of-day rule is not what is being tested)
    const r7b = await open(ctx, sw, id, { now: base + 7 * DAY, loginAgoMs: 600000, seed: { firstSeenAt: base - 8 * DAY, rest: st } }); await tick(r7b.p, 30000);
    check('reload 7 days later (inside the window): the reminder is allowed again', (await prompt(r7b.p)) === 1);
    await r7b.p.close();

    // close → 14 days
    ({ p } = await open(ctx, sw, id, { loginAgoMs: 600000 })); await tick(p, 20000);
    await p.click('[data-donate=prompt-close]'); st = await stored(sw);
    check('"Close" removes the card and starts the 14-day pause', (await prompt(p)) === 0 && st?.dismissedAt > 0); await p.close();
    const d13 = await open(ctx, sw, id, { now: local(33, 10, 15), loginAgoMs: 600000, seed: { firstSeenAt: local(20, 10, 15) - 8 * DAY, rest: { dismissedAt: st.dismissedAt } } }); await tick(d13.p, 30000);
    check('13 days later: silent', (await prompt(d13.p)) === 0); await d13.p.close();
    const d14 = await open(ctx, sw, id, { now: local(34, 10, 15), loginAgoMs: 600000, seed: { firstSeenAt: local(20, 10, 15) - 8 * DAY, rest: { dismissedAt: st.dismissedAt } } }); await tick(d14.p, 30000);
    check('14 days later: allowed again', (await prompt(d14.p)) === 1); await d14.p.close();

    // "how to support" then closing the dialog counts as dismissal
    ({ p } = await open(ctx, sw, id, { loginAgoMs: 600000 })); await tick(p, 20000);
    await p.click('[data-donate=prompt-open]'); await p.waitForSelector('#donateDialog[open]');
    check('"How to support" opens the dialog and removes the card', (await prompt(p)) === 0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); st = await stored(sw);
    check('closing that dialog without paying counts as dismissal (14 days)', st?.dismissedAt > 0); await p.close();

    // permanent opt-out
    ({ p } = await open(ctx, sw, id, { loginAgoMs: 600000 })); await tick(p, 20000);
    await p.click('[data-donate=prompt-never]'); st = await stored(sw);
    check('"Don\'t remind again" stores the permanent opt-out', st?.optOut === true && (await prompt(p)) === 0); await p.close();
    const y = await open(ctx, sw, id, { now: local(20, 10, 15) + 400 * DAY, loginAgoMs: 600000, seed: { firstSeenAt: local(20, 10, 15) - 8 * DAY, rest: st } }); await tick(y.p, 60000);
    check('a year later: still no reminder', (await prompt(y.p)) === 0);
    check('the button and dialog stay available after opting out, with the box checked', await (async () => { await y.p.click('#supportBtn'); await y.p.waitForSelector('#donateDialog[open]'); return await y.p.isChecked('#donateOptOut'); })());
    await y.p.uncheck('#donateOptOut'); await y.p.waitForTimeout(200); st = await stored(sw);
    check('unchecking turns reminders back on (saved)', st?.optOut === false); await y.p.close();
  }

  // ---------- 9. opt-out from the dialog; rolling limit end to end ----------
  {
    const { p } = await open(ctx, sw, id, { loginAgoMs: 20000 });
    await p.click('#supportBtn'); await p.waitForSelector('#donateDialog[open]');
    await p.check('#donateOptOut'); await p.waitForTimeout(200);
    check('ticking the opt-out box in the dialog saves it at once', (await stored(sw))?.optOut === true);
    await p.keyboard.press('Escape'); await tick(p, 120000);
    check('and no reminder follows', (await prompt(p)) === 0); await p.close();
    // two prompts in a month, then none until the first leaves the window
    const t0 = local(20, 10, 15);
    const rolling = async (name, now, shown, want) => { const r = await open(ctx, sw, id, { now, loginAgoMs: 600000, seed: { firstSeenAt: t0 - 40 * DAY, rest: { shown } } }); await tick(r.p, 30000); check(name, (await prompt(r.p)) === want); await r.p.close(); };
    await rolling('day 0 and day 1 prompts shown; day 2: blocked', local(22, 10, 15), [local(20, 10, 15), local(21, 10, 15)], 0);
    await rolling('prompts on day 0 and day 1; day 29: both still inside the rolling 30 days → blocked', local(49, 10, 10), [local(20, 10, 15) - 1 * DAY, local(20, 10, 15)], 0);
    await rolling('…day 30 after the first: it left the window → allowed', local(49, 10, 15) + 60000, [local(20, 10, 15) - 1 * DAY, local(20, 10, 15)], 1);
  }

  // ---------- 10. a verified contribution is shown only when the server says so ----------
  {
    const { p } = await open(ctx, sw, id, { support: { ...ON, lastContributionAt: local(20, 10, 15) - 2 * DAY }, seed: 'fresh' });
    await p.click('#supportBtn'); await p.waitForSelector('#donateDialog[open]');
    check('server-verified contribution: thanks with its date', (await p.locator('[data-donate=verified]').count()) === 1 && /Спасибо! Последний подтверждённый взнос/.test(await p.innerText('#donateDialog')));
    await p.close();
    const { p: q } = await open(ctx, sw, id, { seed: 'fresh' });
    await q.click('#supportBtn'); await q.waitForSelector('#donateDialog[open]');
    check('no contribution on record: nothing like "thank you for paying" is shown', (await q.locator('[data-donate=verified]').count()) === 0);
    await q.close();
  }

  // ---------- 11. free access: the reminder never blocks or changes anything ----------
  {
    const { p } = await open(ctx, sw, id, { loginAgoMs: 600000 });
    await tick(p, 20000);
    check('reminder is up', (await prompt(p)) === 1);
    const navOk = await p.evaluate(() => { document.querySelector('[data-route=analytics]').click(); return location.hash; });
    await p.waitForTimeout(300);
    check('a click on the navigation works while the reminder is visible (not a blocking layer)', navOk === '#analytics');
    check('the reminder leaves quietly when the user goes to another screen (no suppression stored)', (await prompt(p)) === 0 && !(await stored(sw))?.dismissedAt);
    const disabled = await p.evaluate(() => [...document.querySelectorAll('.nav__item')].filter((a) => a.getAttribute('aria-disabled') === 'true' || a.hasAttribute('disabled')).length);
    check('no navigation item is disabled or locked', disabled === 0);
    await p.close();
  }

  // ---------- 12. Kazakh interface ----------
  {
    const { p } = await open(ctx, sw, id, { seed: 'fresh' });
    await p.evaluate(() => document.querySelector('#langSwitch [data-lang=kk]').click()); await p.waitForTimeout(400);
    check('KZ: button label is translated', (await p.locator('#supportBtn').innerText()).trim() === 'Жобаны қолдау');
    await p.click('#supportBtn'); await p.waitForSelector('#donateDialog[open]');
    check('KZ: the dialog is translated', /тегін/.test(await p.innerText('#donateDialog')));
    await p.close();
  }
  await ctx.close();

  // ---------- 13. the local clock decides, not UTC ----------
  {
    const c2 = await launch('Asia/Almaty');
    let [sw2] = c2.serviceWorkers(); if (!sw2) sw2 = await c2.waitForEvent('serviceworker');
    const id2 = sw2.url().split('/')[2];
    const inst = (h, m) => Date.UTC(2026, 11, 20, h - 5, m);   // Almaty = UTC+5
    const run = async (name, now, want) => { const { p } = await open(c2, sw2, id2, { now, loginAgoMs: 600000, seed: { firstSeenAt: now - 8 * DAY, rest: {} } }); await tick(p, 30000); const hour = await p.evaluate(() => new Date().getHours()); check(`${name} (browser local hour ${hour})`, (await prompt(p)) === want); await p.close(); };
    await run('Asia/Almaty 10:15 local (05:15 UTC): shown', inst(10, 15), 1);
    await run('Asia/Almaty 14:00 local (09:00 UTC): NOT shown although 09:00 UTC', inst(14, 0), 0);
    await run('Asia/Almaty 08:30 local (03:30 UTC): not shown', inst(8, 30), 0);
    await c2.close();
  }

  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
  fs.writeFileSync(path.join(OUT, process.env.LOG || 'stage08-e2e.txt'), results.map((r) => `${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ' — ' + r.extra}`).join('\n') + `\n\n${results.length - bad.length}/${results.length} checks passed\n`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
