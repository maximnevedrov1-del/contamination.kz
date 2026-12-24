/**
 * Static localized entry pages of the public site (/en/, /zh/, /hi/, /es/, /fr/) — pure renderers.
 * Copy comes from site-landing/seo/<lang>.json and repeats only the claims already stated in llms.txt.
 * The interactive landing at / stays RU/KZ; these pages are crawlable HTML (no script) that link to
 * the localized tools and carry hreflang, JSON-LD (SoftwareApplication + FAQPage) and Open Graph.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LANGS } from '../../site-tools/core/i18n.js';
import { ORIGIN, HREFLANG, OG_LOCALE, abs, attr, ldJson } from './seo.mjs';

export const LANDING_LANGS = Object.freeze(['en', 'zh', 'hi', 'es', 'fr']);
export const landingPath = (l) => `/${l}/`;
export const loadCopy = (root, l) => JSON.parse(fs.readFileSync(path.join(root, 'site-landing/seo', `${l}.json`), 'utf8'));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** All alternates of the home page: RU / (x-default stays English for the world), KZ ?lang=kk, then the five static pages. */
export const homeAlternates = () => [
  ['ru-KZ', `${ORIGIN}/`], ['kk-KZ', `${ORIGIN}/?lang=kk`],
  ...LANDING_LANGS.map((l) => [HREFLANG[l], abs(landingPath(l))]),
  ['x-default', abs(landingPath('en'))],
];

export function renderLandingPage(l, c) {
  const url = abs(landingPath(l));
  const alts = homeAlternates().map(([h, u]) => `<link rel="alternate" hreflang="${h}" href="${u}">`).join('\n');
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'SoftwareApplication', name: 'SaudaPulse', description: c.description, url, inLanguage: HREFLANG[l], applicationCategory: 'BusinessApplication', operatingSystem: 'Chrome',
        isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'KZT' }, publisher: { '@type': 'Organization', name: 'SaudaPulse', url: `${ORIGIN}/` } },
      { '@type': 'FAQPage', inLanguage: HREFLANG[l], mainEntity: c.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    ],
  };
  const sections = c.sections.map((s) => `<section><h2>${esc(s.h)}</h2>${s.p ? `<p>${esc(s.p)}</p>` : ''}${s.list ? `<ul>${s.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</section>`).join('');
  const faq = `<section id="faq"><h2>${esc(c.ui.faq)}</h2>${c.faq.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}</section>`;
  const nav = LANDING_LANGS.filter((x) => x !== l).map((x) => `<a href="${landingPath(x)}" hreflang="${LANGS[x].htmlLang}" lang="${LANGS[x].htmlLang}">${esc(LANGS[x].name)}</a>`)
    .concat(`<a href="/" hreflang="ru" lang="ru">Русский</a>`, `<a href="/?lang=kk" hreflang="kk" lang="kk">Қазақша</a>`).join(' · ');
  return `<!doctype html>
<html lang="${LANGS[l].htmlLang}" data-lang="${l}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.title)}</title>
<meta name="description" content="${attr(c.description)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${url}">
${alts}
<meta property="og:type" content="website"><meta property="og:site_name" content="SaudaPulse">
<meta property="og:title" content="${attr(c.title)}"><meta property="og:description" content="${attr(c.description)}">
<meta property="og:url" content="${url}"><meta property="og:locale" content="${OG_LOCALE[l]}">
<meta property="og:image" content="${ORIGIN}/og.png"><meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${ldJson(graph)}</script>
<link rel="stylesheet" href="/tools/_core/tools.css"></head>
<body><header class="top"><a class="brand" href="${landingPath(l)}">SaudaPulse</a><nav><a href="/${l}/tools/">${esc(c.ui.tools)}</a> · ${nav}</nav></header>
<main><h1>${esc(c.h1)}</h1><p class="lead">${esc(c.lead)}</p>${sections}${faq}
<aside class="cta"><p><a class="button" href="/${l}/tools/">${esc(c.ui.tools)}</a></p></aside>
<footer class="citation"><p><a href="/offer">${esc(c.ui.offer)}</a> · <a href="/privacy">${esc(c.ui.privacy)}</a> · <a href="/trust/">Trust Center (RU/KZ)</a></p><p>${esc(c.ui.contact)}</p></footer></main>
</body>
</html>
`;
}

/** llms.txt block for one language (same claims as the page). */
export function llmsBlock(l, c) {
  const body = c.sections.map((s) => `### ${s.h}\n\n${s.p ? s.p + '\n' : ''}${s.list ? s.list.map((x) => `- ${x}`).join('\n') + '\n' : ''}`).join('\n');
  return `## SaudaPulse (${LANGS[l].name})\n\n> ${c.lead}\n\n${body}\n- [${c.ui.tools}](${abs(`/${l}/tools/`)})\n- [${LANGS[l].name}](${abs(landingPath(l))})\n`;
}
