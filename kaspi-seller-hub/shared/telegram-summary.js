/**
 * SaudaPulse — Telegram summary formatter, per-store toggles, dedupe/rate-limit guard.
 * Pure functions (no chrome.*, no network). Numbers come from the existing `dayStats` passed in
 * (background/growth.js) — nothing is recalculated here (Stage 10/17 logic is not duplicated).
 *
 * Data boundary (DATA-FLOW-REGISTRY DF-17/DF-22): the ONLY fields that may reach Telegram/server are
 *   orders, sum, shipped, at_risk[{code, shop, minutes}], shops[]  (the `digest_report` contract).
 * Purchase prices, costs, profit, margins, buyer data, chat text and product names are dropped by
 * `sanitizeStats` even if a caller passes them.
 */

/** Alert kinds the bot function accepts today (FND-113: quality/chat are NOT dispatchable). */
export const DISPATCHABLE_ALERTS = Object.freeze(['deadline']);
/** Weekly digest needs a server change (digest_report takes one day within today-2…today+1): FND-114. */
export const WEEKLY_DISPATCH = false;

export const ALLOWED_STATS_KEYS = Object.freeze(['orders', 'sum', 'shipped', 'at_risk', 'shops']);
const CODE_RE = /[^0-9A-Za-z-]/g;

export const DEFAULT_PREFS = Object.freeze({ daily: true, weekly: false, stores: {} });

/** Normalize stored prefs: unknown keys dropped, booleans coerced. A store missing from prefs = everything on. */
export function normalizePrefs(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const stores = {};
  for (const [id, s] of Object.entries(r.stores && typeof r.stores === 'object' ? r.stores : {})) {
    stores[String(id).slice(0, 80)] = { summary: s?.summary !== false, deadline: s?.deadline !== false };
  }
  return { daily: r.daily !== false, weekly: r.weekly === true, stores };
}

export const storeOn = (prefs, shopId, kind) => normalizePrefs(prefs).stores[shopId]?.[kind] !== false;

/** Settings copy whose `stores` keep only enabled stores that opted in for `kind` ('summary' | 'deadline'). */
export function scopeSettings(settings, prefs, kind) {
  const p = normalizePrefs(prefs);
  const stores = {};
  for (const [id, s] of Object.entries(settings?.stores || {})) if (p.stores[id]?.[kind] !== false) stores[id] = s;
  return { ...settings, stores };
}

/** Allow-list copy of a stats object (server contract). Anything else is dropped. */
export function sanitizeStats(stats) {
  const s = stats || {};
  const int = (v, max) => Math.min(Math.max(Math.round(Number(v)) || 0, 0), max);
  return {
    orders: int(s.orders, 100000),
    sum: int(s.sum, 1e11),
    shipped: int(s.shipped, 100000),
    at_risk: (Array.isArray(s.at_risk) ? s.at_risk : []).slice(0, 20).map((r) => ({
      code: String(r?.code ?? '').replace(CODE_RE, '').slice(0, 20),
      shop: String(r?.shop ?? '').slice(0, 60),
      minutes: Math.min(Math.max(Math.round(Number(r?.minutes)) || 0, -100000), 100000),
    })),
    shops: (Array.isArray(s.shops) ? s.shops : []).slice(0, 50).map((x) => String(x).slice(0, 60)),
  };
}

/** Daily payloads [{day, stats}] for the days given, honouring per-store opt-in. Empty when daily is off or no store opted in. */
export function buildDailyPayloads({ snapshots, settings, prefs, days, dayStats, now = Date.now() }) {
  if (!normalizePrefs(prefs).daily) return [];
  const scoped = scopeSettings(settings, prefs, 'summary');
  if (!Object.values(scoped.stores).some((s) => s?.enabled)) return [];
  return days.map((day) => ({ day, stats: sanitizeStats(dayStats(snapshots, scoped, day, now)) }));
}

/** Weekly summary from the 7 daily stats (already computed by dayStats). Local only until WEEKLY_DISPATCH. */
export function buildWeeklyPayload({ snapshots, settings, prefs, days, dayStats, now = Date.now() }) {
  if (!normalizePrefs(prefs).weekly || days.length !== 14) return null;
  const scoped = scopeSettings(settings, prefs, 'summary');
  if (!Object.values(scoped.stores).some((s) => s?.enabled)) return null;
  const per = days.map((d) => sanitizeStats(dayStats(snapshots, scoped, d, now)));
  const agg = (a) => ({ orders: a.reduce((x, s) => x + s.orders, 0), sum: a.reduce((x, s) => x + s.sum, 0), shipped: a.reduce((x, s) => x + s.shipped, 0) });
  const prev = agg(per.slice(0, 7)), cur = agg(per.slice(7));
  const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
  return { period: { from: days[7], to: days[13] }, ...cur, shops: per[13].shops, vs_prev: { orders_pct: pct(cur.orders, prev.orders), sum_pct: pct(cur.sum, prev.sum) } };
}

/** Which deadline alert items may go out: store opted in, kind dispatchable, not already sent. Pure; `sent` = {key: ts}. */
export function planTelegramAlerts(fresh, { prefs, sent = {}, now = Date.now(), perHour = 30, ttlMs = 36 * 3600000 }) {
  const live = Object.fromEntries(Object.entries(sent).filter(([, ts]) => now - ts < ttlMs));
  const lastHour = Object.values(live).filter((ts) => now - ts < 3600000).length;
  let room = Math.max(perHour - lastHour, 0);
  const out = [];
  for (const f of fresh || []) {
    if (room <= 0 || out.length >= 10) break;
    const code = String(f?.it?.api?.code || f?.it?.id || '').replace(CODE_RE, '').slice(0, 20);
    if (!code) continue;
    if (f.shopId && !storeOn(prefs, f.shopId, 'deadline')) continue;
    const key = `deadline:${f.shopId || f.store}:${code}`;
    if (live[key]) continue;
    live[key] = now;
    room--;
    out.push({ key, code, shop: String(f.store || '').slice(0, 60), minutes: Math.round(((f.dl?.at ?? now) - now) / 60000), kind: 'deadline' });
  }
  return { send: out, sent: live };
}

/** Digest dedupe: a (day, content-hash) pair is uploaded once per `minGapMs` unless numbers changed. */
export function planDigestSend(entries, { sent = {}, now = Date.now(), minGapMs = 3600000 }) {
  const live = Object.fromEntries(Object.entries(sent).filter(([, v]) => now - v.at < 8 * 86400000));
  const send = [];
  for (const e of entries) {
    const hash = JSON.stringify(e.stats);
    const prev = live[`digest:${e.day}`];
    if (prev && prev.hash === hash) continue;               // unchanged → nothing to say
    if (prev && now - prev.at < minGapMs) continue;         // rate limit
    live[`digest:${e.day}`] = { hash, at: now };
    send.push(e);
  }
  return { send, sent: live };
}
