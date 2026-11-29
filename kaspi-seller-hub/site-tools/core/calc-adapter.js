/**
 * SaudaPulse Tools — adapter between public tool pages and the shared calculation core.
 *
 * The ONLY file in site-tools that imports from shared/. Allowed targets (pure computation,
 * no storage): analytics-core.js (+ its imports utils.js, finance.js). Enforced by
 * tools/check-tools-isolation.mjs. The build rewrites '../../shared/' → '../_shared/'.
 *
 * A tool = { id, slug, fields[], compute(values) → { ok, rows[] | reason }, source{ key, updated } }.
 * Tools hold no UI text: labels are i18n keys, so RU and KZ share one definition.
 */
import { breakEven } from '../../shared/analytics-core.js';
import { parseNumber } from './i18n.js';

/** Input fields: min/max are validated here so every tool gets the same error handling. */
const field = (name, unit, o = {}) => ({ name, unit, required: true, min: 0, ...o });

export const TOOLS = Object.freeze([
  Object.freeze({
    id: 'breakEven',
    slug: 'break-even',
    fields: [
      field('fixedCosts', 'kzt'),
      field('price', 'kzt', { min: 0.01 }),
      field('unitCost', 'kzt'),
      field('commissionPct', 'pct', { max: 99.99, required: false }),
      field('deliveryPerUnit', 'kzt', { required: false }),
      field('plannedUnits', 'qty', { required: false }),
    ],
    compute(v) {
      const r = breakEven(v);
      if (!r) return { ok: false, reason: 'invalid' };
      if (r.units == null) return { ok: true, never: true, rows: [
        { key: 'contributionPerUnit', unit: 'kzt', value: r.contributionPerUnit },
        { key: 'marginPct', unit: 'pct', value: r.marginPct },
      ] };
      const rows = [
        { key: 'units', unit: 'qty', value: r.units, primary: true },
        { key: 'revenue', unit: 'kzt', value: r.revenue },
        { key: 'contributionPerUnit', unit: 'kzt', value: r.contributionPerUnit },
        { key: 'marginPct', unit: 'pct', value: r.marginPct },
      ];
      if (r.safetyMarginPct != null) rows.push({ key: 'safetyMarginPct', unit: 'pct', value: r.safetyMarginPct });
      return { ok: true, rows };
    },
    // Citation shown in the footer. `updated` = date the formula/reference was last checked.
    source: { updated: '2026-11-29' },
  }),
]);

export const toolBySlug = (slug) => TOOLS.find((t) => t.slug === slug) || null;

/** Parse + validate raw form strings, then compute. Never throws. */
export function runTool(tool, raw = {}) {
  const values = {};
  for (const f of tool.fields) {
    const n = parseNumber(raw[f.name]);
    if (n == null) {
      if (f.required) return { ok: false, reason: 'invalid' };
      continue;
    }
    if (!Number.isFinite(n) || n < f.min || (f.max != null && n > f.max)) return { ok: false, reason: 'invalid' };
    values[f.name] = n;
  }
  try {
    return tool.compute(values);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}
