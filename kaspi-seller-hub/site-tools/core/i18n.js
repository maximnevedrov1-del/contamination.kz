/**
 * SaudaPulse Tools — public i18n loader (RU / KZ).
 *
 * Deliberately NOT shared/i18n.js: that module reads the user's saved language from the
 * private extension storage. This one is pure: language comes from the URL, dictionaries from
 * same-origin static JSON (or are passed in), nothing is persisted.
 * Imports: none.
 */

export const LANGS = Object.freeze({
  ru: { intl: 'ru-RU', htmlLang: 'ru', prefix: '', label: 'RU' },
  kk: { intl: 'kk-KZ', htmlLang: 'kk', prefix: '/kk', label: 'KZ' },
});
export const DEFAULT_LANG = 'ru';

/** Language from a URL path: `/kk/tools/...` → kk, everything else → ru. */
export function langFromPath(pathname = '/') {
  return /^\/kk(\/|$)/.test(String(pathname)) ? 'kk' : DEFAULT_LANG;
}

const lookup = (dict, path) => path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), dict);

/** Load a dictionary: `fetchJson(url)` must return the parsed JSON. Falls back to RU on failure. */
export async function loadDictionary(lang, fetchJson, base = './locales/') {
  const l = LANGS[lang] ? lang : DEFAULT_LANG;
  // RU fallback is requested in parallel with the language file (one round-trip instead of two); a failed fallback is empty.
  const [main, fallback0] = await Promise.all([fetchJson(`${base}${l}.json`), l === DEFAULT_LANG ? null : fetchJson(`${base}${DEFAULT_LANG}.json`).catch(() => ({}))]);
  const fallback = l === DEFAULT_LANG ? main : fallback0;
  return makeT(l, main, fallback);
}

/** Translator bound to a language: t('shell.calculate'); RU is the fallback; a missing key returns the key. */
export function makeT(lang, dict, fallback = {}) {
  const l = LANGS[lang] ? lang : DEFAULT_LANG;
  const nf = new Intl.NumberFormat(probe(LANGS[l].intl) ? LANGS[l].intl : 'ru-RU', { maximumFractionDigits: 2 });
  const t = (key, vars) => {
    let v = lookup(dict, key);
    if (typeof v !== 'string') v = lookup(fallback, key);
    if (typeof v !== 'string') return key;
    return vars ? v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : v;
  };
  t.lang = l;
  t.htmlLang = LANGS[l].htmlLang;
  t.has = (key) => typeof lookup(dict, key) === 'string';
  t.num = (n) => (Number.isFinite(n) ? nf.format(n) : '—');
  t.money = (n) => (Number.isFinite(n) ? `${nf.format(n)} ₸` : '—');
  t.pct = (n) => (Number.isFinite(n) ? `${nf.format(n)} %` : '—');
  return t;
}

/** Same-grouping fallback when a Chromium build has no kk-KZ ICU data. */
function probe(locale) {
  try {
    return new Intl.NumberFormat(locale).format(12345.5) !== '12,345.5';
  } catch {
    return false;
  }
}

/** Parse user input in RU/KZ style: spaces/nbsp as thousands, comma or dot as decimal. '' → null. */
export function parseNumber(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/[\s  ]/g, '').replace(',', '.');
  if (s === '') return null;
  if (!/^-?\d*\.?\d+$/.test(s)) return NaN;
  return Number(s);
}

/** Flatten a dictionary into dot-path → string (used by the key-parity test). */
export function flatKeys(o, p = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === 'object') flatKeys(v, `${p}${k}.`, out);
    else out[p + k] = v;
  }
  return out;
}
