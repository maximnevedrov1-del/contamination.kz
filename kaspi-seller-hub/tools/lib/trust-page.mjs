/** Static HTML of the Trust Center (RU/KZ). Pure string renderer; no script is shipped with the page. */
import { esc, toolsHref, trustHref, platformHref } from '../../site-tools/core/shell.js';

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

export function renderTrust(trust, lang, t) {
  const ui = (k) => trust.ui[k][lang];
  const other = lang === 'kk' ? 'ru' : 'kk';
  const header = `<header class="top"><a class="brand" href="${platformHref(lang)}">${esc(t('meta.siteName'))}</a>` +
    `<nav><a href="${toolsHref(lang)}">${esc(ui('back'))}</a> · <a href="${trustHref(other)}" hreflang="${other}" lang="${other}">${esc(t('shell.langSwitch'))}</a></nav></header>`;
  const status = (s) => (s === 'TESTED' ? ui('tested') : s === 'READ' ? ui('read') : '');
  const item = (it) => {
    const ev = [
      ...it.flows.map((f) => `<li>${esc(ui('flow'))} ${esc(f.id)} — ${esc(status(f.status))}</li>`),
      ...it.evidence.map((e) => `<li>${esc(ui('test'))} ${esc(e.id)}: ${esc(e.result)} (${esc(ui('date'))} <time datetime="${esc(e.date)}">${esc(e.date)}</time>)</li>`),
    ].join('');
    return `<li id="${esc(it.id)}"><p>${esc(it.text[lang])}</p><details><summary>${esc(ui('evidence'))}</summary><ul>${ev}</ul></details></li>`;
  };
  const sections = trust.sections.map((s) => `<section id="${esc(s.id)}"><h2>${esc(s.title[lang])}</h2><p class="muted">${esc(s.intro[lang])}</p><ul class="trust">${s.items.map(item).join('')}</ul></section>`).join('');
  const reg = `<section id="registry"><h2>${esc(ui('registryTitle'))}</h2><p>${esc(fill(ui('registryText'), { total: trust.total, ...trust.counts }))}</p></section>`;
  const limits = `<section id="limits"><h2>${esc(ui('limitsTitle'))}</h2><ul>${trust.limits.map((l) => `<li>${esc(l[lang])}</li>`).join('')}</ul></section>`;
  return header + `<main><h1>${esc(ui('title'))}</h1><p class="lead">${esc(ui('lead'))}</p>${sections}${reg}${limits}` +
    `<p class="muted"><a href="${toolsHref(lang)}">${esc(ui('back'))}</a></p></main>`;
}
