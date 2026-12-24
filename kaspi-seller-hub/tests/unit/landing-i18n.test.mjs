// Localized entry pages (/en /zh /hi /es /fr): copy parity, head/JSON-LD, hreflang set, sitemap, llms.txt.
//   node tests/unit/landing-i18n.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDING_LANGS, loadCopy, renderLandingPage, homeAlternates, llmsBlock, landingPath } from '../../tools/lib/landing-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let failed = 0;
const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '-', e.message); } };
const shape = (o) => (Array.isArray(o) ? o.map(shape) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, shape(v)])) : typeof o);
const en = loadCopy(ROOT, 'en');

t('every language has the same copy structure as English and no Cyrillic', () => {
  for (const l of LANDING_LANGS) {
    const c = loadCopy(ROOT, l);
    assert.deepEqual(shape(c), shape(en), l);
    assert.ok(!/[\u0400-\u04ff]/.test(JSON.stringify(c)), `${l} has Cyrillic`);
    assert.ok(c.title.length <= 70 && c.description.length <= 170, `${l} title/description length`);
  }
});
t('qualified claims are kept in every language (Kaspi named, free, not affiliated)', () => {
  for (const l of LANDING_LANGS) {
    const c = loadCopy(ROOT, l);
    const all = JSON.stringify(c);
    assert.ok(all.includes('Kaspi.kz') && all.includes('5,000') || all.includes('5 000') || all.includes('5000') || all.includes('5.000'), `${l} price/brand`);
    assert.ok(c.faq.length === en.faq.length && c.sections.length === en.sections.length, l);
  }
});
t('each page: canonical = own URL, full hreflang set, one h1, no executable script, FAQPage + SoftwareApplication JSON-LD', () => {
  const alts = homeAlternates();
  assert.deepEqual(alts.map((a) => a[0]), ['ru-KZ', 'kk-KZ', 'en', 'zh-Hans', 'hi', 'es', 'fr', 'x-default']);
  for (const l of LANDING_LANGS) {
    const html = renderLandingPage(l, loadCopy(ROOT, l));
    assert.ok(html.includes(`<link rel="canonical" href="https://saudapulse.kz${landingPath(l)}">`));
    for (const [h, u] of alts) assert.ok(html.includes(`hreflang="${h}" href="${u}"`), `${l} ${h}`);
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
    for (const m of html.matchAll(/<script\b([^>]*)>/g)) assert.ok(/ld\+json/.test(m[1]), `${l} script`);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const types = ld['@graph'].map((x) => x['@type']);
    assert.deepEqual(types, ['SoftwareApplication', 'FAQPage']);
    assert.equal(ld['@graph'][1].mainEntity.length, en.faq.length);
    assert.ok(!('aggregateRating' in ld['@graph'][0]) && !('review' in ld['@graph'][0]), 'no invented ratings');
    assert.match(html, new RegExp(`<html lang="${l === 'zh' ? 'zh-Hans' : l}"`));
    assert.ok(!/\sstyle="|<style|\son\w+="/i.test(html));
  }
});
t('llms.txt block per language names the language page and its tools hub', () => {
  for (const l of LANDING_LANGS) {
    const b = llmsBlock(l, loadCopy(ROOT, l));
    assert.ok(b.includes(`https://saudapulse.kz/${l}/`) && b.includes(`https://saudapulse.kz/${l}/tools/`));
  }
});
if (fs.existsSync(path.join(ROOT, 'site-deploy/en/index.html'))) t('published folder: pages, sitemap entries and llms.txt are in place', () => {
  const sm = fs.readFileSync(path.join(ROOT, 'site-deploy/sitemap.xml'), 'utf8');
  const llms = fs.readFileSync(path.join(ROOT, 'site-deploy/llms.txt'), 'utf8');
  for (const l of LANDING_LANGS) {
    assert.ok(fs.existsSync(path.join(ROOT, 'site-deploy', l, 'index.html')), l);
    assert.ok(sm.includes(`<loc>https://saudapulse.kz/${l}/</loc>`), `sitemap ${l}`);
    assert.ok(llms.includes(`https://saudapulse.kz/${l}/tools/`), `llms ${l}`);
  }
  assert.ok(!fs.existsSync(path.join(ROOT, 'site-deploy/seo')), 'copy sources are not served');
  assert.ok(fs.readFileSync(path.join(ROOT, 'site-deploy/index.html'), 'utf8').includes('hreflang="x-default" href="https://saudapulse.kz/en/"'));
});
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
