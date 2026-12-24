// Stage 25/26: SEO/GEO (sitemap, hreflang, JSON-LD, internal links) and Trust Center claim audit on the BUILT site.
//   node tests/unit/seo-trust.test.mjs      (runs `node tools/build-tools.mjs` first)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TOOLS } from '../../site-tools/core/calc-adapter.js';
import { RELATED } from '../../site-tools/core/related.js';
import { loadTrust } from '../../tools/lib/trust.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist/tools-site');
execFileSync('node', ['tools/build-tools.mjs'], { cwd: ROOT, stdio: 'pipe' });
execFileSync('node', ['tools/build-app.mjs'], { cwd: ROOT, stdio: 'pipe' }); // fresh phone-app build for the mirror check
const read = (p) => fs.readFileSync(path.join(DIST, p), 'utf8');
const ORIGIN = 'https://saudapulse.kz';
const LANGS = { ru: { prefix: '', hl: 'ru-KZ', html: 'ru' }, kk: { prefix: '/kk', hl: 'kk-KZ', html: 'kk' }, en: { prefix: '/en', hl: 'en', html: 'en' }, zh: { prefix: '/zh', hl: 'zh-Hans', html: 'zh-Hans' },
  hi: { prefix: '/hi', hl: 'hi', html: 'hi' }, es: { prefix: '/es', hl: 'es', html: 'es' }, fr: { prefix: '/fr', hl: 'fr', html: 'fr' } };
const TRUST = ['ru', 'kk']; // Trust Center: legal/privacy claims reviewed in these languages only
const langOfPath = (p) => Object.keys(LANGS).find((l) => LANGS[l].prefix && p.startsWith(LANGS[l].prefix + '/')) || 'ru';
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

// ---- sitemap ------------------------------------------------------------
const sm = read('sitemap-tools.xml');
const urls = [...sm.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => {
  const b = m[1];
  return { loc: b.match(/<loc>([^<]+)<\/loc>/)[1], lastmod: b.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1],
    alts: Object.fromEntries([...b.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((a) => [a[1], a[2]])) };
});
const toPath = (u) => { assert.ok(u.startsWith(ORIGIN + '/'), u); return u.slice(ORIGIN.length); };
const fileOf = (p) => path.posix.join(p, 'index.html');

t('sitemap lists every tool and hub page in 7 languages and the Trust Center in RU and KZ (219 URLs), no duplicates', () => {
  const expected = new Set();
  for (const [k, l] of Object.entries(LANGS)) {
    expected.add(`${ORIGIN}${l.prefix}/tools/`); if (TRUST.includes(k)) expected.add(`${ORIGIN}${l.prefix}/trust/`);
    for (const x of TOOLS) expected.add(`${ORIGIN}${l.prefix}/tools/${x.slug}/`);
  }
  assert.equal(TOOLS.length, 30); assert.equal(expected.size, 7 * 31 + 2);
  assert.deepEqual(new Set(urls.map((u) => u.loc)), expected);
  assert.equal(urls.length, 219);
});
t('every sitemap URL resolves to a built page; lastmod is a valid date', () => {
  for (const u of urls) { assert.ok(fs.existsSync(path.join(DIST, fileOf(toPath(u.loc)))), u.loc); assert.match(u.lastmod, /^\d{4}-\d{2}-\d{2}$/); assert.ok(!Number.isNaN(Date.parse(u.lastmod))); }
});
t('hreflang sets: tools = 7 languages + x-default (=English); Trust = ru-KZ, kk-KZ + x-default (=RU); self-referencing and reciprocal', () => {
  const byLoc = new Map(urls.map((u) => [u.loc, u]));
  for (const u of urls) {
    const isTrust = /\/trust\/$/.test(u.loc);
    const want = isTrust ? ['kk-KZ', 'ru-KZ', 'x-default'] : [...Object.values(LANGS).map((l) => l.hl), 'x-default'].sort();
    assert.deepEqual(Object.keys(u.alts).sort(), want, u.loc);
    assert.equal(u.alts['x-default'], isTrust ? u.alts['ru-KZ'] : u.alts.en);
    assert.ok(Object.values(u.alts).includes(u.loc), `self-reference ${u.loc}`);
    for (const alt of Object.values(u.alts)) {
      const o = byLoc.get(alt); assert.ok(o, `alternate ${alt} is in sitemap`);
      assert.deepEqual(o.alts, u.alts, `reciprocal set ${u.loc} ↔ ${alt}`);
    }
    for (const [k, l] of Object.entries(LANGS)) if (u.alts[l.hl]) assert.ok(u.alts[l.hl].startsWith(`${ORIGIN}${l.prefix}/`) && (k === 'ru' ? !/^https:\/\/saudapulse\.kz\/(kk|en|zh|hi|es|fr)\//.test(u.alts[l.hl]) : true), `${k} alternate path`);
  }
});

// ---- per-page head, JSON-LD, links -------------------------------------
const pages = urls.map((u) => ({ u, p: toPath(u.loc), html: read(fileOf(toPath(u.loc))) }));
const attrOf = (html, re) => html.match(re)?.[1];
t('each page: title, description, canonical = own URL, same hreflang set as the sitemap, robots index', () => {
  const titles = new Set();
  for (const { u, html, p } of pages) {
    const title = attrOf(html, /<title>([^<]+)<\/title>/); const desc = attrOf(html, /<meta name="description" content="([^"]+)"/);
    assert.ok(title && title.length >= (langOfPath(p) === 'zh' ? 5 : 8) && title.length <= 120, `${p} title`); assert.ok(desc && desc.length >= (langOfPath(p) === 'zh' ? 10 : 20) && desc.length <= 320, `${p} description`);
    assert.ok(!titles.has(title), `unique title ${title}`); titles.add(title);
    assert.equal(attrOf(html, /<link rel="canonical" href="([^"]+)"/), u.loc);
    const hl = Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((a) => [a[1], a[2]]));
    assert.deepEqual(hl, u.alts, `${p} hreflang matches sitemap`);
    assert.match(html, /<meta name="robots" content="index,follow/);
    const lang = langOfPath(p); assert.match(html, new RegExp(`<html lang="${LANGS[lang].html}"`));
    assert.equal(attrOf(html, /property="og:url" content="([^"]+)"/), u.loc);
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1, `${p} exactly one h1`);
  }
});
t('JSON-LD parses on every page; types, URLs, breadcrumbs and language are consistent', () => {
  for (const { u, html, p } of pages) {
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(blocks.length, 1, p);
    assert.ok(!/<\/?script|<!--/i.test(blocks[0][1]), 'no tag injection inside JSON-LD');
    const ld = JSON.parse(blocks[0][1]); assert.equal(ld['@context'], 'https://schema.org');
    const g = ld['@graph']; const types = g.map((x) => x['@type']);
    assert.ok(types.includes('BreadcrumbList'), p);
    const bc = g.find((x) => x['@type'] === 'BreadcrumbList').itemListElement;
    bc.forEach((it, i) => { assert.equal(it.position, i + 1); assert.ok(it.name && it.item.startsWith(ORIGIN)); });
    assert.equal(bc.at(-1).item, u.loc, `${p} last breadcrumb is the page`);
    const main = g[0]; assert.equal(main.url, u.loc); assert.equal(main.inLanguage, LANGS[langOfPath(p)].hl);
    if (/^(\/[a-z]{2})?\/tools\/[^/]+\/$/.test(p)) {
      assert.equal(main['@type'], 'WebApplication'); assert.equal(main.isAccessibleForFree, true); assert.equal(main.offers.price, '0'); assert.equal(main.publisher.name, 'SaudaPulse');
      assert.ok(!('aggregateRating' in main) && !('review' in main), 'no ratings/reviews are invented');
    } else assert.ok(['CollectionPage', 'WebPage'].includes(main['@type']), p);
  }
});
t('no executable inline script or inline style on any page (CSP script-src/style-src self)', () => {
  for (const { html, p } of pages) {
    for (const m of html.matchAll(/<script\b([^>]*)>/g)) assert.ok(/\bsrc=|type="application\/ld\+json"/.test(m[1]), `${p} inline script`);
    assert.ok(!/\sstyle="|<style/i.test(html), `${p} inline style`); assert.ok(!/\son\w+="/i.test(html), `${p} inline handler`);
  }
});

// ---- internal cross-linking --------------------------------------------
t('related map: exactly the 30 registered tools, 4 unique non-self targets each, no orphans', () => {
  const slugs = TOOLS.map((x) => x.slug).sort();
  assert.deepEqual(Object.keys(RELATED).sort(), slugs);
  const inbound = new Map(slugs.map((s) => [s, 0]));
  for (const [s, list] of Object.entries(RELATED)) {
    assert.equal(list.length, 4, s); assert.equal(new Set(list).size, 4, s);
    for (const r of list) { assert.ok(r !== s && inbound.has(r), `${s} → ${r}`); inbound.set(r, inbound.get(r) + 1); }
  }
  for (const [s, c] of inbound) assert.ok(c >= 2, `${s} has ${c} inbound links`);
});
t('static HTML of all 210 tool pages carries the 4 related links, same language, existing targets; trust link present', () => {
  let toolPages = 0;
  for (const { html, p } of pages) {
    const m = p.match(/^(\/[a-z]{2})?\/tools\/([^/]+)\/$/); if (!m) continue; toolPages++;
    const nav = html.match(/<nav class="related"[\s\S]*?<\/nav>/); assert.ok(nav, `${p} related nav`);
    const hrefs = [...nav[0].matchAll(/href="([^"]+)"/g)].map((x) => x[1]);
    assert.deepEqual(hrefs, RELATED[m[2]].map((s) => `${m[1] || ''}/tools/${s}/`), p);
    for (const h of hrefs) assert.ok(fs.existsSync(path.join(DIST, fileOf(h))), h);
    assert.ok(html.includes(`href="${TRUST.includes(langOfPath(p)) ? m[1] || '' : ''}/trust/"`), `${p} links to trust`);
  }
  assert.equal(toolPages, 210);
});

// ---- Trust Center ------------------------------------------------------
const CLAIMS = path.join(ROOT, 'site-tools/trust/claims.json');
const DF = path.join(ROOT, '../docs/transformation/DATA-FLOW-REGISTRY.md');
const TR = path.join(ROOT, '../docs/transformation/TEST-REGISTRY.md');
const textOf = (html) => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
// Patterns that must never appear on a public page. `secret` = credentials / internal identifiers; `claim` = unverified or absolute claims.
export const SECRET = [/eyJ[A-Za-z0-9_-]{10,}\./, /\bsk_(live|test)_\w+/, /service_role|SUPABASE_|TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID|BACKUP_PASSPHRASE|PASSPHRASE|\bapikey\b|api[_-]?key/i,
  /\bksh\.\w+|chrome\.storage|\bRLS\b|\bRPC\b|referral_\w+|ad_stats|bot_jobs|digest_report|usage_report|report_client_error|public\.\w+/i, /\bFND-\d+|\bD-\d{3}\b|Task \d\d|Stage \d\d|[Ээ]тап\p{L}* ?\d+|\d+-кезең/iu, /[A-Za-z0-9+/_-]{40,}/];
export const CLAIM = [/никогда не (покида|уход|отправля)|ешқашан (шықпайды|жіберілмейді)|never leave|zero errors|no errors/iu, /без ошибок|қатесіз|100\s?%\s*(безопас|надёж|гарант)/iu,
  /абсолютн\p{L}* (безопасн|защит)|гарантир\p{L}* (безопасн|сохранн)|полностью (безопасн|анонимн)/iu, /топ-?\s?\d|1-?е место|первы\p{L} (мест|позици)|гарантир\p{L}* (позици|трафик|рейтинг)|гарант\p{L}* (топ|позиц)/iu,
  /военн\p{L}* уровн|military[- ]grade|ISO ?27001|SOC ?2|сертифицирован/iu];
const scan = (text, list) => list.filter((re) => re.test(text)).map(String);

const trustHtml = { ru: read('trust/index.html'), kk: read('kk/trust/index.html') };
t('trust: no secrets / internal identifiers on any public page (all 64); scanner has negative controls', () => {
  for (const { html, p } of pages) assert.deepEqual(scan(textOf(html), SECRET), [], p);
  for (const bad of ['key eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc', 'SUPABASE_URL', 'table referral_devices', 'see FND-050', 'формула (Этап 10)', 'Этапа 17', '10-кезең', 'ksh.refDeviceId', 'chrome.storage.local', 'a'.repeat(45)])
    assert.ok(scan(bad, SECRET).length > 0, `control: ${bad.slice(0, 20)}`);
});
t('trust: no prohibited claims on any public page (limits section may negate them); scanner has negative controls', () => {
  for (const { html, p } of pages) {
    const text = textOf(html).replace(/<section id="limits">[\s\S]*$/, '');
    const body = p.endsWith('/trust/') ? textOf(html.replace(/<section id="limits">[\s\S]*?<\/section>/, '')) : text;
    assert.deepEqual(scan(body, CLAIM), [], p);
  }
  for (const bad of ['Данные никогда не покидают устройство', 'Zero errors', 'работает без ошибок', 'абсолютная безопасность', 'гарантируем топ-1 в Google', 'сертифицирован ISO 27001', 'деректер ешқашан шықпайды'])
    assert.ok(scan(bad, CLAIM).length > 0, `control: ${bad}`);
});
t('trust: every claim is backed by a registry row (flow status, valid test, matched result); output shows them', () => {
  const trust = loadTrust({ claimsPath: CLAIMS, dataFlowPath: DF, testPath: TR, repoRoot: path.join(ROOT, '..') }); // FND-133: also checks freshness against git history
  let items = 0;
  for (const [lang, html] of Object.entries(trustHtml)) {
    for (const s of trust.sections) for (const it of s.items) {
      items++;
      assert.ok(html.includes(`id="${it.id}"`), it.id);
      for (const f of it.flows) assert.ok(html.includes(`${f.id} —`), f.id);
      for (const e of it.evidence) { assert.ok(e.result && e.date); assert.ok(html.includes(`${e.id}: ${e.result}`), e.id); }
      assert.ok(it.text[lang] && (lang === 'ru' || it.text.kk !== it.text.ru), `${it.id} KZ text differs from RU`);
    }
    assert.ok(textOf(html).includes(`${trust.total}`)); assert.ok(html.includes('id="limits"'));
  }
  assert.ok(items >= 20);
  assert.ok(trust.counts.TESTED + trust.counts.READ + trust.counts.CLAIMED + trust.counts.UNVERIFIED === trust.total);
});
t('trust: build gate rejects unverified flows, unknown/stale tests and non-matching results (negative controls)', () => {
  const tmp = path.join(ROOT, 'dist', '_trust-neg.json');
  const base = JSON.parse(fs.readFileSync(CLAIMS, 'utf8'));
  const probe = (item) => { fs.writeFileSync(tmp, JSON.stringify({ ...base, sections: [{ ...base.sections[0], items: [{ id: 'x', text: { ru: 'x', kk: 'x' }, ...item }] }] })); try { return loadTrust({ claimsPath: tmp, dataFlowPath: DF, testPath: TR }); } finally { fs.rmSync(tmp, { force: true }); } };
  assert.throws(() => probe({ df: ['DF-09'], allowed: ['TESTED'] }), /DF-09/);          // UNVERIFIED flow
  assert.throws(() => probe({ df: ['DF-10'], allowed: ['TESTED'] }), /DF-10/);          // CLAIMED flow
  assert.throws(() => probe({ df: ['DF-15'], allowed: ['TESTED'] }), /DF-15/);          // READ flow where TESTED is required
  assert.throws(() => probe({ df: ['DF-999'] }), /not in DATA-FLOW-REGISTRY/);
  assert.throws(() => probe({ tests: [{ id: 'T-999', expect: 'x' }] }), /not in TEST-REGISTRY/);
  assert.throws(() => probe({ tests: [{ id: 'T-051', expect: '640 passed' }] }), /T-051 validity/); // superseded record
  assert.throws(() => probe({ tests: [{ id: 'T-047', expect: '640 passed' }] }), /T-047 validity/); // STALE record
  assert.throws(() => probe({ tests: [{ id: 'T-053', expect: '9999 passed' }] }), /does not match/);
  assert.doesNotThrow(() => probe({ df: ['DF-24'], tests: [{ id: 'T-053', expect: 'passed, 0 failed' }] }));
});
t('trust: FND-133 freshness gate: a cited test older than a change of its tested paths fails the build (negative controls)', () => {
  const repo = path.join(ROOT, '..');
  const first = execFileSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim().split('\n')[0].slice(0, 12);
  const head = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  const today = new Date().toISOString().slice(0, 10);
  const tmpTr = path.join(ROOT, 'dist', '_trust-neg-tests.md'); const tmpCl = path.join(ROOT, 'dist', '_trust-neg-claims.json');
  const base = JSON.parse(fs.readFileSync(CLAIMS, 'utf8'));
  const rows = [
    `| T-901 | old hash | cmd | \`${first}\` | 2020-01-01 | 5 passed | e | VALID |`,
    `| T-902 | head hash | cmd | \`${head}\` (clean tree) | ${today} | 5 passed | e | VALID |`,
    `| T-903 | no hash, old date | cmd | \`not recorded\` | 2020-01-01 | 5 passed | e | VALID |`,
    `| T-904 | no hash, today | cmd | working copy | ${today} | 5 passed | e | VALID |`,
    `| T-905 | base + uncommitted | cmd | base \`${first}\` + uncommitted changes | 2020-01-01 | 5 passed | e | VALID |`,
  ].join('\n');
  fs.writeFileSync(tmpTr, fs.readFileSync(TR, 'utf8') + '\n' + rows + '\n');
  const probe = (tc) => { fs.writeFileSync(tmpCl, JSON.stringify({ ...base, sections: [{ ...base.sections[0], items: [{ id: 'x', text: { ru: 'x', kk: 'x' }, tests: [{ expect: '5 passed', ...tc }] }] }] })); return loadTrust({ claimsPath: tmpCl, dataFlowPath: DF, testPath: tmpTr, repoRoot: repo }); };
  const P = ['kaspi-seller-hub/shared/finance.js'];
  try {
    assert.throws(() => probe({ id: 'T-901', paths: P }), /T-901: STALE: \d+ tested file\(s\) changed since/);  // hash older than a later change
    assert.doesNotThrow(() => probe({ id: 'T-902', paths: P }));                                                  // hash = HEAD: nothing changed
    assert.throws(() => probe({ id: 'T-903', paths: P }), /T-903: STALE: tested paths last changed .* dated 2020-01-01/); // no hash → date fallback
    assert.doesNotThrow(() => probe({ id: 'T-904', paths: P }));
    assert.throws(() => probe({ id: 'T-905', paths: P }), /T-905: STALE/);                                        // «base + uncommitted» is not trusted as a hash
    assert.throws(() => probe({ id: 'T-902' }), /no `paths`/);                                                    // freshness cannot be checked without tested paths
  } finally { fs.rmSync(tmpTr, { force: true }); fs.rmSync(tmpCl, { force: true }); }
  // a path that never changed cannot be stale, even for an old row
  fs.writeFileSync(tmpTr, fs.readFileSync(TR, 'utf8') + `\n| T-901 | old | c | \`${first}\` | 2020-01-01 | 5 passed | e | VALID |\n`);
  try { assert.doesNotThrow(() => { fs.writeFileSync(tmpCl, JSON.stringify({ ...base, sections: [{ ...base.sections[0], items: [{ id: 'x', text: { ru: 'x', kk: 'x' }, tests: [{ id: 'T-901', expect: '5 passed', paths: ['kaspi-seller-hub/does-not-exist-anywhere'] }] }] }] })); loadTrust({ claimsPath: tmpCl, dataFlowPath: DF, testPath: tmpTr, repoRoot: repo }); }); } finally { fs.rmSync(tmpTr, { force: true }); fs.rmSync(tmpCl, { force: true }); }
});
t('robots.txt files point at the tools sitemap and do not block the tools or trust pages', () => {
  for (const f of ['site-deploy/robots.txt', 'site-landing/robots.txt']) {
    const r = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(r.includes(`Sitemap: ${ORIGIN}/sitemap-tools.xml`), f); assert.ok(!/Disallow:\s*\/(tools|kk|trust)/.test(r), f);
  }
});
t('headers: security headers kept, short caching on unversioned tool files, day-long on pinned vendor libs', () => {
  const h = read('_headers');
  for (const p of ['/tools/*', '/kk/tools/*', '/en/tools/*', '/zh/tools/*', '/hi/tools/*', '/es/tools/*', '/fr/tools/*', '/trust/*', '/kk/trust/*']) assert.match(h, new RegExp(`${p.replace(/[*/]/g, '\\$&')}\\n  X-Content-Type-Options: nosniff`));
  assert.match(h, /\/tools\/_core\/\*\n  Cache-Control: public, max-age=600/); assert.match(h, /\/tools\/_vendor\/\*\n  Cache-Control: public, max-age=86400/);
  assert.ok(!/immutable/.test(h), 'no immutable on unversioned files');
});
t('landing (site-landing and published site-deploy): light single file, woff2 fonts as cacheable files, hreflang, links to tools and Trust Center', () => {
  for (const dir of ['site-landing', 'site-deploy']) {
    const html = fs.readFileSync(path.join(ROOT, dir, 'index.html'), 'utf8');
    assert.ok(html.length < 400 * 1024, `${dir}/index.html is ${html.length} bytes (was ~1 MB with inlined TTF)`);
    assert.ok(!/data:font\//.test(html), 'no base64 fonts in the HTML');
    const fonts = [...html.matchAll(/url\(\.\/landing-fonts\/([^)]+\.woff2)\)/g)].map((m) => m[1]);
    assert.equal(new Set(fonts).size, 5, 'five Manrope weights');
    for (const f of fonts) assert.ok(fs.existsSync(path.join(ROOT, dir, 'landing-fonts', f)), `${dir}/landing-fonts/${f}`);
    assert.equal((html.match(/rel="preload"[^>]*as="font"/g) || []).length, 2);
    for (const h of ['ru-KZ', 'kk-KZ', 'x-default']) assert.ok(html.includes(`hreflang="${h}"`), h);
    assert.ok(html.includes('href="/tools/" data-lang-path="/tools/"') && html.includes('href="/trust/" data-lang-path="/trust/"'));
  }
  const hdr = fs.readFileSync(path.join(ROOT, 'site-deploy/_headers'), 'utf8');
  assert.match(hdr, /\/landing-fonts\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
});
t('published folder site-deploy contains tools, Trust Center and every sitemap-tools URL; phone-app mirror equals a fresh build', () => {
  const sm2 = fs.readFileSync(path.join(ROOT, 'site-deploy/sitemap-tools.xml'), 'utf8');
  const locs = [...sm2.matchAll(/<loc>https:\/\/saudapulse\.kz([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs.length, 219);
  for (const l of locs) assert.ok(fs.existsSync(path.join(ROOT, 'site-deploy', l, 'index.html')), `site-deploy${l}`);
  assert.equal(fs.readFileSync(path.join(ROOT, 'site-deploy/sitemap-tools.xml'), 'utf8'), read('sitemap-tools.xml'));
  assert.match(fs.readFileSync(path.join(ROOT, 'site-deploy/_headers'), 'utf8'), /\/trust\/\*\n  X-Content-Type-Options: nosniff/);
  for (const f of ['js/main.js', 'sw.js', 'core/shared/storage.js']) assert.equal(fs.readFileSync(path.join(ROOT, 'site-deploy/app', f), 'utf8'), fs.readFileSync(path.join(ROOT, 'dist/app-site/app', f), 'utf8'), `site-deploy/app/${f} is stale: run build-app + build-site-package and copy`);
});
console.log(`seo-trust: ${n} checks`);
