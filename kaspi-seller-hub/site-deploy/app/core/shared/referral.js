/**
 * Referral invitations, client side (server: billing/supabase/019 + 040). Pure helpers, no chrome.* and no network.
 *
 * The server decides everything (attribution once per account, self-referral, device/phone/rate checks, reward).
 * This file only (1) normalises what the user or a link gives us, (2) creates the random per-install device id the
 * server hashes for its anti-abuse check, (3) turns the server's answer into something the UI can show.
 * The device id is random, not derived from the computer, and is never shown or sent anywhere except the billing RPC.
 */
export const REF_CODE_RE = /^SP-[A-Z0-9]{6}$/;
export const DEVICE_ID_RE = /^[A-Za-z0-9-]{16,64}$/;

/** «  sp-ab12cd » → «SP-AB12CD»; anything that is not a valid code → '' */
export function normalizeRefCode(raw) {
  const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return REF_CODE_RE.test(code) ? code : '';
}

/** Code from a landing URL (`https://saudapulse.kz/?ref=SP-XXXXXX`), or ''. Only the `ref` query parameter is read. */
export function refCodeFromUrl(raw) {
  try { return normalizeRefCode(new URL(String(raw)).searchParams.get('ref') || ''); } catch { return ''; }
}

/** Random install id: 'D-' + 32 hex. `getRandomValues` is injectable for tests. */
export function newDeviceId(getRandomValues = (a) => crypto.getRandomValues(a)) {
  const bytes = getRandomValues(new Uint8Array(16));
  return 'D-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A stored device id is reused only if it still has the expected shape. */
export const validDeviceId = (v) => typeof v === 'string' && DEVICE_ID_RE.test(v);

/**
 * apply_referral_code answers `{ok:true,bonus_days}` or — for rejections that are logged server-side —
 * `{ok:false,error}`; other rejections arrive as thrown errors and never reach here.
 */
export function interpretApply(r) {
  if (r && r.ok === true) return { ok: true, bonusDays: Number.isFinite(r.bonus_days) ? r.bonus_days : 7 };
  const error = r && typeof r.error === 'string' && /^[a-z_]{3,32}$/.test(r.error) ? r.error : 'unknown';
  return { ok: false, error };
}

/** my_referral() card with safe numbers (unknown/garbled server data → zeros, nothing applied). */
export function normalizeReferralCard(raw) {
  const n = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    code: normalizeRefCode(o.code),
    count: n(o.count),
    bonus_days: n(o.bonus_days),
    pending: n(o.pending),
    rewarded: n(o.rewarded),
    applied: o.applied === true,
    can_apply: o.can_apply === true,
  };
}
