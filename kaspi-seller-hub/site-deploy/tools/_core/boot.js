/**
 * SaudaPulse Tools — page bootstrap. Language from <html lang>, tool from <body data-tool>.
 * Network: one same-origin GET for the dictionary JSON; no other requests, no storage.
 */
import { loadDictionary, LANGS } from './i18n.js';
import { TOOLS, toolBySlug, runTool } from './calc-adapter.js';
import { renderToolPage, renderHub, renderResult } from './shell.js';
import { mountPdfMerger } from './pdf-page.js';
import { mountTrade } from './trade-page.js';

const lang = LANGS[document.documentElement.dataset.lang] ? document.documentElement.dataset.lang : 'ru';
const slug = document.body.dataset.tool || '';
const mount = document.getElementById('app');
const fetchJson = (url) => fetch(url, { credentials: 'omit' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });

const t = await loadDictionary(lang, fetchJson, new URL('../locales/', import.meta.url).href);
const tool = slug ? toolBySlug(slug) : null;
document.title = `${t(tool ? `tools.${tool.id}.title` : 'shell.hubTitle')} — ${t('meta.siteName')}`;
mount.innerHTML = tool ? renderToolPage(tool, lang, t) : renderHub(TOOLS, lang, t);

if (tool?.kind === 'pdf') mountPdfMerger(document.getElementById('pdf-app'), t);
else if (tool?.kind === 'app') mountTrade(tool, document.getElementById('trade-app'), t, lang);
else if (tool) {
  const form = document.getElementById('tool-form');
  const out = document.getElementById('result');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    out.innerHTML = renderResult(tool, runTool(tool, Object.fromEntries(new FormData(form))), t);
  });
  form.addEventListener('reset', () => { out.innerHTML = renderResult(tool, null, t); });
}
document.documentElement.dataset.ready = '1';
