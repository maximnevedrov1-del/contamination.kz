/**
 * Build-time SEO/GEO helpers for the public tool pages (not shipped to the browser).
 * Pure functions: head tags, JSON-LD, sitemap. No promises about rankings are made anywhere.
 */
export const ORIGIN = 'https://saudapulse.kz';
export const HREFLANG = Object.freeze({ ru: 'ru-KZ', kk: 'kk-KZ', en: 'en', zh: 'zh-Hans', hi: 'hi', es: 'es', fr: 'fr' });
export const OG_LOCALE = Object.freeze({ ru: 'ru_KZ', kk: 'kk_KZ', en: 'en_US', zh: 'zh_CN', hi: 'hi_IN', es: 'es_ES', fr: 'fr_FR' });
export const DEFAULT_LANG = 'ru';
/** x-default: English for the international tools pages, RU where English does not exist (Trust Center). */
export const defaultLangOf = (paths) => ('en' in paths ? 'en' : DEFAULT_LANG);
/** Language prefix of a page path ("/kk/tools/x/" → "/kk", "/en/tools/x/" → "/en", "/tools/x/" → ""). */
export const prefixOf = (p) => (/^(\/[a-z]{2})\//.exec(p) || [])[1] || '';
/** Landing root for breadcrumbs: only RU (/) and KZ (/kk/) landings exist so far. */
export const rootOf = (p) => (prefixOf(p) === '/kk' ? '/kk/' : '/');

export const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** JSON for an inline <script type="application/ld+json">: `<` escaped so the text can never close the element. */
export const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => (c === '\u2028' ? '\\u2028' : '\\u2029'));

/** Absolute URL of a path ("/tools/margin/" or "/kk/tools/margin/"). */
export const abs = (p) => `${ORIGIN}${p}`;

/** <link rel="canonical"> + hreflang pairs (ru-KZ, kk-KZ, x-default = RU). `paths` = { ru: '/tools/x/', kk: '/kk/tools/x/' }. */
export function altLinks(paths, lang) {
  return [`<link rel="canonical" href="${abs(paths[lang])}">`]
    .concat(Object.keys(paths).map((l) => `<link rel="alternate" hreflang="${HREFLANG[l]}" href="${abs(paths[l])}">`))
    .concat(`<link rel="alternate" hreflang="x-default" href="${abs(paths[defaultLangOf(paths)])}">`).join('\n');
}

export function metaTags({ lang, title, description, paths }) {
  const other = Object.keys(paths).filter((l) => l !== lang);
  return [
    `<title>${attr(title)}</title>`,
    `<meta name="description" content="${attr(description)}">`,
    '<meta name="robots" content="index,follow,max-image-preview:large">',
    altLinks(paths, lang),
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="SaudaPulse">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(description)}">`,
    `<meta property="og:url" content="${abs(paths[lang])}">`,
    `<meta property="og:locale" content="${OG_LOCALE[lang]}">`,
    ...other.map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}">`),
    '<meta name="twitter:card" content="summary">',
  ].join('\n');
}

const org = { '@type': 'Organization', name: 'SaudaPulse', url: `${ORIGIN}/` };
const crumbs = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: abs(c.path) })) });

/** JSON-LD graph for one tool page: WebApplication (free, browser-based) + BreadcrumbList. */
export function toolJsonLd({ lang, name, description, paths, dateModified, siteName, hubName }) {
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebApplication', '@id': `${abs(paths[lang])}#app`, name, description, url: abs(paths[lang]), inLanguage: HREFLANG[lang],
      applicationCategory: 'BusinessApplication', operatingSystem: 'Any (web browser)', isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'KZT' }, dateModified, publisher: org },
    crumbs([{ name: siteName, path: rootOf(paths[lang]) }, { name: hubName, path: `${prefixOf(paths[lang])}/tools/` }, { name, path: paths[lang] }]),
  ] };
}

export function hubJsonLd({ lang, name, description, paths, items, siteName }) {
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', name, description, url: abs(paths[lang]), inLanguage: HREFLANG[lang], publisher: org },
    { '@type': 'ItemList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, url: abs(it.path) })) },
    crumbs([{ name: siteName, path: rootOf(paths[lang]) }, { name, path: paths[lang] }]),
  ] };
}

export function pageJsonLd({ lang, name, description, paths, dateModified, siteName }) {
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', name, description, url: abs(paths[lang]), inLanguage: HREFLANG[lang], dateModified, publisher: org },
    crumbs([{ name: siteName, path: rootOf(paths[lang]) }, { name, path: paths[lang] }]),
  ] };
}

/** sitemap.xml text. entries = [{ paths: {ru, kk}, lastmod }]; every URL carries the full ru-KZ/kk-KZ/x-default alternate set. */
export function sitemapXml(entries) {
  const alts = (paths) => Object.keys(paths).map((l) => `    <xhtml:link rel="alternate" hreflang="${HREFLANG[l]}" href="${abs(paths[l])}"/>`)
    .concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(paths[defaultLangOf(paths)])}"/>`).join('\n');
  const urls = entries.flatMap((e) => Object.keys(e.paths).map((l) =>
    `  <url>\n    <loc>${xml(abs(e.paths[l]))}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n${alts(e.paths)}\n  </url>`));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
}
