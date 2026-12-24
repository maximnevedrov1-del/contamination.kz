/**
 * SaudaPulse Tools — shared tool shell (pure HTML-string renderer, no DOM, no storage).
 *
 * Layout of every tool page: header (language switch) · title/lead · inputs · result card ·
 * citation footer (source + date) · CTA to the main platform. Imports: none.
 */
import { LANGS, TRUST_LANGS } from './i18n.js';
import { relatedSlugs } from './related.js';
import { TOOLS } from './calc-adapter.js';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Public URLs. RU at /tools/…, KZ at /kk/tools/…; the CTA goes to the main site in the same language. */
export const toolsHref = (lang, slug = '') => `${LANGS[lang].prefix}/tools/${slug ? `${slug}/` : ''}`;
/** Main site: only RU (/) and KZ (/kk/) exist so far; other languages link to the RU root. */
export const platformHref = (lang) => (lang === 'kk' ? '/kk/' : '/');
/** Trust Center exists in the reviewed languages only; the others link to the RU page. */
export const trustHref = (lang) => `${LANGS[TRUST_LANGS.includes(lang) ? lang : 'ru'].prefix}/trust/`;

const fmt = (t, unit, v) => (unit === 'kzt' ? t.money(v) : unit === 'pct' ? t.pct(v) : unit === 'x' ? `${t.num(v)}×` : unit === 'mp' ? t(`shell.mp.${v}`) : unit === 'i18n' ? t(v) : t.num(v));

/** i18n key for an input label / result row: the tool's own text if it has one, else the shared `fields.*` / `outputs.*` text. */
export const labelKey = (t, tool, kind, name) => {
  const own = `tools.${tool.id}.${kind}.${name}`;
  return t.has(own) ? own : `${kind === 'in' ? 'fields' : 'outputs'}.${name}`;
};

export function renderResult(tool, result, t) {
  const base = `tools.${tool.id}`;
  if (!result) return `<p class="muted">${esc(t('shell.empty'))}</p>`;
  if (!result.ok) return `<p class="error" role="alert">${esc(t('shell.invalid'))}</p>`;
  const rows = result.rows.map((r) =>
    `<div class="row${r.primary ? ' primary' : ''}"><dt>${esc(t(labelKey(t, tool, 'out', r.key)))}</dt><dd>${esc(fmt(t, r.unit, r.value))}</dd></div>`).join('');
  const never = result.never ? `<p class="error" role="alert">${esc(t(`${base}.never`))}</p>` : '';
  return `${never}<dl>${rows}</dl><p class="muted">${esc(t('shell.estimate'))}</p>`;
}

export function renderInputs(tool, t, values = {}) {
  return tool.fields.map((f) => {
    const id = `f-${f.name}`;
    return `<label for="${id}">${esc(t(labelKey(t, tool, 'in', f.name)))}</label>` +
      `<input id="${id}" name="${esc(f.name)}" type="text" inputmode="decimal" autocomplete="off"${f.required ? ' required' : ''} value="${esc(values[f.name] ?? '')}">`;
  }).join('');
}

/** Citation footer: where the method comes from, when it was last checked and — for tools that use marketplace fees — where the rates come from (the seller). */
export function renderCitation(tool, t) {
  const fees = tool.fees ? `<p><strong>${esc(t('shell.feesLabel'))}:</strong> ${esc(t('shell.feeNote'))}</p>` : '';
  return `<footer class="citation"><p><strong>${esc(t('shell.sourceLabel'))}:</strong> ${esc(t(`tools.${tool.id}.source`))}</p>${fees}` +
    `<p><strong>${esc(t('shell.updatedLabel'))}:</strong> <time datetime="${esc(tool.source.updated)}">${esc(tool.source.updated)}</time></p></footer>`;
}

/** Internal links to related tools (same HTML is pre-rendered into the static page by the build). */
export function renderRelated(tool, lang, t) {
  const items = relatedSlugs(tool.slug).map((s) => TOOLS.find((x) => x.slug === s)).filter(Boolean)
    .map((x) => `<li><a href="${toolsHref(lang, x.slug)}">${esc(t(`tools.${x.id}.title`))}</a></li>`).join('');
  return items ? `<nav class="related" aria-labelledby="related-h"><h2 id="related-h">${esc(t('shell.relatedTitle'))}</h2><ul>${items}</ul></nav>` : '';
}

export function renderCta(lang, t) {
  return `<aside class="cta" aria-labelledby="cta-h"><h2 id="cta-h">${esc(t('shell.ctaTitle'))}</h2><p>${esc(t('shell.ctaText'))}</p>` +
    `<a class="button" href="${platformHref(lang)}" data-cta>${esc(t('shell.ctaButton'))}</a>` +
    `<p><a href="${trustHref(lang)}">${esc(t('shell.trustLink'))}</a></p></aside>`;
}

function header(lang, t, slug) {
  return `<header class="top"><a class="brand" href="${platformHref(lang)}">${esc(t('meta.siteName'))}</a>` +
    `<nav><a href="${toolsHref(lang)}">${esc(t('shell.backToHub'))}</a> · ${Object.keys(LANGS).filter((l) => l !== lang).map((l) => `<a href="${toolsHref(l, slug)}" hreflang="${LANGS[l].htmlLang}" lang="${LANGS[l].htmlLang}">${esc(LANGS[l].name)}</a>`).join(' · ')}</nav></header>`;
}

/** Body of a tool page (goes inside <body>/<main mount>). */
export function renderToolPage(tool, lang, t, state = {}) {
  const head = header(lang, t, tool.slug) + `<main><h1>${esc(t(`tools.${tool.id}.title`))}</h1><p class="lead">${esc(t(`tools.${tool.id}.lead`))}</p>`;
  if (tool.kind === 'pdf') {
    const u = (k) => esc(t(`tools.pdfMerger.ui.${k}`));
    return head + `<section id="pdf-app"><h2>${esc(t('shell.inputs'))}</h2><label for="pdf-input">${u('choose')}</label>` +
      `<input id="pdf-input" type="file" accept="application/pdf,.pdf" multiple><ul id="pdf-list" class="files"></ul>` +
      `<div class="actions"><button type="button" id="pdf-merge" disabled>${u('merge')}</button><button type="button" id="pdf-clear" class="secondary" disabled>${u('clear')}</button></div>` +
      `<p id="pdf-msg" class="muted" aria-live="polite"></p><div id="pdf-out"></div></section>` +
      `<p class="muted privacy">${u('privacy')}</p>` + renderRelated(tool, lang, t) + renderCitation(tool, t) + renderCta(lang, t) + `</main>`;
  }
  if (tool.kind === 'app') {
    return head + `<section id="trade-app" data-trade="${esc(tool.id)}"></section><p class="muted privacy">${esc(t('shell.privacyFiles'))}</p>` + renderRelated(tool, lang, t) + renderCitation(tool, t) + renderCta(lang, t) + `</main>`;
  }
  return head +
    `<form id="tool-form" novalidate><h2>${esc(t('shell.inputs'))}</h2>${renderInputs(tool, t, state.values)}` +
    `<div class="actions"><button type="submit">${esc(t('shell.calculate'))}</button><button type="reset">${esc(t('shell.reset'))}</button></div></form>` +
    `<section class="result" aria-live="polite"><h2>${esc(t('shell.result'))}</h2><div id="result">${renderResult(tool, state.result, t)}</div></section>` +
    `<p class="muted privacy">${esc(t('shell.privacy'))}</p>` +
    renderRelated(tool, lang, t) + renderCitation(tool, t) + renderCta(lang, t) + `</main>`;
}

export function renderHub(tools, lang, t) {
  const items = tools.map((tool) => `<li><a href="${toolsHref(lang, tool.slug)}">${esc(t(`tools.${tool.id}.title`))}</a><span>${esc(t(`tools.${tool.id}.lead`))}</span></li>`).join('');
  return header(lang, t, '') + `<main><h1>${esc(t('shell.hubTitle'))}</h1><p class="lead">${esc(t('shell.hubLead'))}</p><ul class="tools">${items}</ul>` +
    `<p class="muted privacy">${esc(t('shell.privacy'))}</p>${renderCta(lang, t)}</main>`;
}
