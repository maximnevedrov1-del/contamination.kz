// Advertising ANALYTICS (Stage 07) in the REAL dashboard (copy of the Stage 06 harness: same stubs, same fake clock) (real extension, real CSS), with the worker's ad/entitlement
// answers stubbed in the page. Covers: placement, desktop/mobile size, 30 s rotation (fake clock), manual navigation,
// pause (button / hover / keyboard focus / hidden tab), supporter exclusion, empty / error / hang, internal promo,
// tracking calls, layout shift, keyboard + ARIA, two languages. Screenshots → docs/transformation/evidence/.
//   node tests/e2e/adanalytics.js
const { chromium } = require('playwright'); require('./offline');
const path = require('path');
const fs = require('fs');
const EXT = path.join(__dirname, '../..');
const SHOTS = process.env.SHOTS || path.join(EXT, '../docs/transformation/evidence');
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const AD = (id, o = {}) => ({ id, kind: 'sponsor', sponsor: `Sponsor ${id}`, headline: `Headline ${id}: a rather long offer title for sellers`, body: `Body text ${id} that explains the offer in one line`, image: 'https://cdn.example.kz/a.png', alt: '', url: `https://ad${id}.example.kz/promo`, ...o });
const FREE = { ok: true, entitlements: { adFree: false, showAds: true } };
const SUP = { ok: true, entitlements: { adFree: true, showAds: false } };
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok, extra }); console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : extra); };

async function open(ctx, id, stub, { hint = false, hidden: startHidden = false } = {}) {
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.clock.install({ time: Date.now() });
  await p.addInitScript(({ stub, hint, startHidden }) => {
    window.__stub = stub; window.__calls = [];
    if (hint) { try { localStorage.setItem('ksh.adHint', '1'); } catch {} } else { try { localStorage.removeItem('ksh.adHint'); } catch {} }
    const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
    const answer = (v, delay) => new Promise((res, rej) => { const f = () => (v instanceof Object && v.__throw ? rej(new Error(v.__throw)) : res(v)); delay ? setTimeout(f, delay) : f(); });
    chrome.runtime.sendMessage = (msg, ...rest) => {
      if (msg && ['ui:adsGet', 'ui:supporterGet', 'ui:adsEvent'].includes(msg.type)) {
        window.__calls.push({ type: msg.type, payload: msg.payload });
        const s = window.__stub;
        if (msg.type === 'ui:adsEvent') return Promise.resolve({ ok: true });
        if (msg.type === 'ui:supporterGet') return answer(s.sup, 0);
        if (s.hang) return new Promise(() => {});
        return answer(s.ads, s.delay || 0);
      }
      return orig(msg, ...rest);
    };
    // layout shift budget
    window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; (window.__clsLog ||= []).push({ v: e.value, t: Math.round(e.startTime), nodes: (e.sources || []).map((x) => (x.node && (x.node.id || x.node.className || x.node.nodeName)) + '') }); } }).observe({ type: 'layout-shift', buffered: true });
    // controllable tab visibility
    let hidden = !!startHidden;
    Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible'), configurable: true });
    window.__setHidden = (v) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
  }, { stub, hint, startHidden });
  await p.goto(`chrome-extension://${id}/dashboard/dashboard.html#home`);
  await p.waitForSelector('#pageTitle:not(:empty)', { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(600);
  await p.clock.pauseAt((await p.evaluate(() => Date.now())) + 500);   // from here only runFor() moves time: deterministic 30 s checks
  await p.waitForTimeout(700);
  return { p, errs };
}
const state = (p) => p.evaluate(() => document.getElementById('adSlot').dataset.adState);
const head = (p) => p.evaluate(() => document.querySelector('.ad-banner__headline')?.textContent || null);
const calls = (p, type) => p.evaluate((t) => window.__calls.filter((c) => c.type === t), type);
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, vis: getComputedStyle(e).display !== 'none' && r.height > 0 }; }, sel);
const tick = async (p, ms) => { await p.clock.runFor(ms); await p.waitForTimeout(150); };


const ev = async (p, kind) => (await calls(p, 'ui:adsEvent')).map((c) => c.payload).filter((x) => !kind || x.event === kind);
const ADS3 = { ok: true, showAds: true, ads: [AD(1), AD(2), AD(3)] };
const HEX = /^[0-9a-f]{32}$/;

(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, 'adprof' + Date.now()), { headless: true, channel: 'chromium', viewport: { width: 1440, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  await ctx.route('https://cdn.example.kz/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await ctx.route('https://ad*.example.kz/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>sponsor</title>' }));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];

  // ---------- 1. a visible banner: impression → viewable after 1 s → click; tokens ----------
  {
    const { p, errs } = await open(ctx, id, { sup: FREE, ads: ADS3 });
    await tick(p, 1100);
    check('visible ad: exactly one impression and one viewable for campaign 1', (await ev(p, 'impression')).filter((x) => x.id === 1).length === 1 && (await ev(p, 'viewable')).filter((x) => x.id === 1).length === 1, JSON.stringify(await ev(p)));
    check('viewable came after the impression', (await ev(p)).map((x) => x.event).join() === 'impression,viewable', JSON.stringify(await ev(p)));
    for (let i = 0; i < 2; i++) { await tick(p, 30000); await tick(p, 1100); }   // each rotation: let the new slide be observed, then let a second pass
    for (const k of [1, 2, 3]) check(`campaign ${k}: one impression, one viewable after a full rotation`, (await ev(p, 'impression')).filter((x) => x.id === k).length === 1 && (await ev(p, 'viewable')).filter((x) => x.id === k).length === 1, JSON.stringify(await ev(p)));
    const all = await ev(p);
    check('every call carries exactly {id, event, view}; view is 32 hex', all.every((x) => Object.keys(x).sort().join() === 'event,id,view' && HEX.test(x.view)));
    check('a campaign keeps one token across its events; campaigns have different tokens', [1, 2, 3].every((k) => new Set(all.filter((x) => x.id === k).map((x) => x.view)).size === 1) && new Set(all.map((x) => x.view)).size === 3);
    await p.evaluate(() => window.__setHidden(false));
    // click
    const n0 = (await ev(p, 'click')).length;
    const cur = await p.evaluate(() => Number(document.querySelector('.ad-banner__link').dataset.adId));
    for (let i = 0; i < 3; i++) { const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 4000 }).catch(() => null), p.click('.ad-banner__link')]); await pop?.close().catch(() => {}); }
    await p.waitForTimeout(200);
    const clicks = (await ev(p, 'click')).slice(n0);
    check('three clicks on the same ad send ONE click event', clicks.length === 1 && clicks[0].id === cur, JSON.stringify(clicks));
    check('the click carries the same token as that ad\'s impression', clicks[0].view === all.find((x) => x.id === cur && x.event === 'impression').view);
    check('no page errors', !errs.length, errs.join(';'));
    await p.close();
  }

  // ---------- 2. tab hidden when the page loads: nothing is counted until it becomes visible ----------
  {
    const { p, errs } = await open(ctx, id, { sup: FREE, ads: ADS3 }, { hidden: true });
    await tick(p, 20000);
    check('hidden tab at load: not one analytics call in 20 s (banner is rendered, nothing counted)', (await ev(p)).length === 0 && (await p.locator('.ad-banner').count()) === 1, JSON.stringify(await ev(p)));
    await p.evaluate(() => window.__setHidden(false)); await p.waitForTimeout(200);
    check('tab becomes visible: the impression is sent', (await ev(p)).map((x) => x.event).join() === 'impression' && (await ev(p))[0].id === 1, JSON.stringify(await ev(p)));
    await tick(p, 999); check('…viewable not yet at 0.999 s', (await ev(p, 'viewable')).length === 0);
    await tick(p, 5); check('…viewable after 1 s of visibility', (await ev(p, 'viewable')).length === 1);
    check('no page errors', !errs.length, errs.join(';'));
    await p.close();
  }

  // ---------- 3. hiding the tab mid-second restarts the second ----------
  {
    const { p } = await open(ctx, id, { sup: FREE, ads: ADS3 }, { hidden: true });
    await p.evaluate(() => window.__setHidden(false)); await p.waitForTimeout(200);
    await tick(p, 600); await p.evaluate(() => window.__setHidden(true)); await tick(p, 8000);
    check('hidden for 8 s after 0.6 s visible: no viewable', (await ev(p, 'viewable')).length === 0);
    await p.evaluate(() => window.__setHidden(false)); await p.waitForTimeout(150);
    await tick(p, 900); check('visible again: 0.9 s is not enough (the 0.6 s before does not count)', (await ev(p, 'viewable')).length === 0);
    await tick(p, 150); check('1.05 s of continuous visibility → viewable', (await ev(p, 'viewable')).length === 1);
    check('still exactly one impression', (await ev(p, 'impression')).length === 1);
    await p.close();
  }

  // ---------- 4. the same banner, partly outside the viewport: < 50 % never counts, ≥ 50 % does ----------
  {
    const { p } = await open(ctx, id, { sup: FREE, ads: ADS3 }, { hidden: true });
    // the slide's own rectangle decides: put the slot so that a chosen share of the SLIDE is inside the viewport
    const geo = await p.evaluate(() => { const s = document.getElementById('adSlot'); s.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:5'; const r = s.querySelector('.ad-banner__slide').getBoundingClientRect(); return { y0: r.top, h: r.height }; });
    const place = (frac) => p.evaluate(({ top }) => { document.getElementById('adSlot').style.top = top + 'px'; }, { top: -(1 - frac) * geo.h - geo.y0 });
    await place(0.35);
    await p.evaluate(() => window.__setHidden(false)); await p.waitForTimeout(400);
    await tick(p, 6000);
    check(`slide ${Math.round(geo.h)} px high, 35 % inside the viewport: impression yes, viewable never (6 s)`, (await ev(p, 'impression')).length === 1 && (await ev(p, 'viewable')).length === 0, JSON.stringify(await ev(p)));
    await place(0.65); await p.waitForTimeout(400);
    await tick(p, 900); check('65 % inside: not viewable at 0.9 s', (await ev(p, 'viewable')).length === 0);
    await tick(p, 200); check('…viewable after 1 s', (await ev(p, 'viewable')).length === 1, JSON.stringify(await ev(p)));
    await p.close();
  }

  // ---------- 5. the real IntersectionObserver adapter: ratio and threshold ----------
  {
    const { p } = await open(ctx, id, { sup: FREE, ads: ADS3 }, { hidden: true });
    const url = `chrome-extension://${id}/shared/ad-tracker.js`;
    await p.evaluate(async (u) => {
      const T = await import(u); const el = document.createElement('div');
      el.id = 'probe'; el.style.cssText = 'position:fixed;left:10px;top:-60px;width:100px;height:100px;z-index:-1'; document.body.append(el);
      window.__seen = []; window.__stop = T.observeVisibility(el, (v) => window.__seen.push(v));
    }, url);
    const last = async () => { await p.waitForTimeout(400); return p.evaluate(() => window.__seen[window.__seen.length - 1]); };
    const a = await last(); await p.evaluate(() => { document.getElementById('probe').style.top = '-40px'; }); const b = await last();
    await p.evaluate(() => { document.getElementById('probe').style.top = '0'; }); const c = await last();
    await p.evaluate(() => { document.getElementById('probe').style.top = '-100px'; }); const d = await last();
    check('IntersectionObserver ratios: 40 % → ~0.4, 60 % → ~0.6, 100 % → 1, fully outside → 0', a > 0.35 && a < 0.45 && b > 0.55 && b < 0.65 && c === 1 && d === 0, JSON.stringify([a, b, c, d]));
    await p.close();
  }

  // ---------- 6. ad-free supporter: not one call, whatever the page does ----------
  {
    const { p } = await open(ctx, id, { sup: SUP, ads: ADS3 });
    await tick(p, 70000); await p.evaluate(() => window.__setHidden(true)); await p.evaluate(() => window.__setHidden(false)); await tick(p, 5000);
    check('supporter: zero analytics calls', (await ev(p)).length === 0);
    await p.close();
  }

  await ctx.close();
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
  fs.writeFileSync(path.join(SHOTS, process.env.LOG || 'stage07-e2e.txt'), results.map((r) => `${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ' — ' + r.extra}`).join('\n') + `\n\n${results.length - bad.length}/${results.length} checks passed\n`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
