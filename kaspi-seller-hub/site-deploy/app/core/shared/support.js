/**
 * Voluntary support (Stage 08): the rules for WHEN SaudaPulse may gently remind a seller that it accepts optional contributions,
 * and the per-account preferences that make those rules hold across reloads. Pure logic: no DOM, no network.
 *
 * Nothing here gates a business feature. A contribution is optional; no code path reads this state to allow or deny anything.
 *
 * Automatic-prompt rules (docs/transformation/08-voluntary-support.md):
 *   - the payment system is enabled by the server and a link exists (never ask for money we cannot receive);
 *   - at least 7 days since this account's first use of the dashboard on this browser;
 *   - main dashboard (Home) only; local time 09:00 ≤ t < 12:00; ≥ 60 s after sign-in; no critical workflow in progress;
 *   - at most 2 automatic prompts in any rolling 30 days, and not twice within 24 h;
 *   - suppressed 14 days after "close", 7 days after "remind me later", 30 days after a VERIFIED contribution (confirmed by the server);
 *   - never for an active ad-free supporter; never after the permanent opt-out.
 */
export const DAY = 86400000;
export const RULES = Object.freeze({
  minUseDays: 7,
  windowStartHour: 9,      // inclusive
  windowEndHour: 12,       // exclusive
  minAfterLoginMs: 60000,
  maxPer30Days: 2,
  rollingDays: 30,
  minGapMs: 86400000,      // never two automatic prompts within 24 h of each other (stricter than the cap, so a reminder that was ignored cannot use up both)
  dismissDays: 14,
  laterDays: 7,
  contributionDays: 30,
});
const KEY = 'ksh.support';

/** A fresh per-account record. */
// dismissedAt / laterAt / lastContributionAt are the moments those things happened; the suppression end is always at + the rule's length.
export const emptyState = () => ({ firstSeenAt: null, optOut: false, dismissedAt: 0, laterAt: 0, lastContributionAt: 0, shown: [] });

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
/** Repairs anything read back from storage: unknown shapes become defaults, never exceptions. */
export function sanitizeState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
  s.firstSeenAt = num(raw.firstSeenAt) || null;
  s.optOut = raw.optOut === true;
  s.dismissedAt = num(raw.dismissedAt);
  s.laterAt = num(raw.laterAt);
  s.lastContributionAt = num(raw.lastContributionAt);
  s.shown = Array.isArray(raw.shown) ? raw.shown.map(num).filter(Boolean).slice(-20) : [];
  return s;
}

/** The server's answer to get_support_state(), re-validated: a bad answer means "disabled". */
const PAY_RE = /^https:\/\/qr\.kaspi\.kz\/[0-9A-Za-z]{10,80}$/;
/** The owner's Kaspi QR (decodes from icons/support-kaspi-qr.png). The voluntary-support dialog always shows it (2026-11-30): a gift, never a charge. */
export const DONATION_PAY_URL = 'https://qr.kaspi.kz/15150185954171325913889509439516084265809';
export function normalizeSupport(raw) {
  const off = { enabled: false, payUrl: null, merchant: '', lastContributionAt: 0 };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return off;
  const last = typeof raw.last_contribution_at === 'string' ? Date.parse(raw.last_contribution_at) : NaN;   // only an ISO string is a time (Date.parse(5) is a valid 2001 date)
  const lastContributionAt = Number.isFinite(last) && last > 0 ? last : 0;
  const payUrl = typeof raw.pay_url === 'string' && PAY_RE.test(raw.pay_url) ? raw.pay_url : null;
  const merchant = typeof raw.merchant_name === 'string' ? raw.merchant_name.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, 80) : '';
  return { enabled: raw.enabled === true && !!payUrl, payUrl: raw.enabled === true ? payUrl : null, merchant, lastContributionAt };
}

/** Records of the last `rollingDays` days (older entries no longer count). */
export const recentShown = (s, now) => s.shown.filter((t) => t > now - RULES.rollingDays * DAY && t <= now + DAY);

/**
 * Until when are automatic prompts suppressed? Each suppression ends at (moment it began) + its fixed length, so a stored value
 * can never lock prompts for longer than the rule says. A moment more than a day in the FUTURE (clock changed, tampered storage)
 * is not trusted and suppresses nothing.
 */
export function suppressedUntil(s, now) {
  const end = (at, days) => (at > 0 && at <= now + DAY ? at + days * DAY : 0);
  return Math.max(end(s.dismissedAt, RULES.dismissDays), end(s.laterAt, RULES.laterDays), end(s.lastContributionAt, RULES.contributionDays));
}

/**
 * May an automatic prompt be shown right now?
 * @param {object} c
 * @param {number} c.now                 Date.now()
 * @param {ReturnType<typeof emptyState>} c.state
 * @param {{enabled:boolean}} c.support  normalizeSupport() result
 * @param {boolean} c.adFree             active ad-free supporter
 * @param {string} c.route               current dashboard route
 * @param {number|null} c.loginAt        when the user signed in (ms), null = unknown
 * @param {boolean} c.busy               a critical workflow / dialog / typing / sync is in progress
 * @param {boolean} c.hidden             document.hidden
 * @returns {{show:boolean, reason:string}}
 */
export function evaluatePrompt({ now, state, support, adFree, route, loginAt, busy, hidden }) {
  const no = (reason) => ({ show: false, reason });
  if (!support?.enabled) return no('payments-disabled');
  if (state.optOut) return no('opted-out');
  if (adFree) return no('ad-free-supporter');
  if (route !== 'home') return no('not-home');
  if (hidden) return no('tab-hidden');
  if (!state.firstSeenAt || now - state.firstSeenAt < RULES.minUseDays * DAY) return no('under-7-days');
  const hour = new Date(now).getHours();
  if (hour < RULES.windowStartHour || hour >= RULES.windowEndHour) return no('outside-09-12');
  if (!loginAt || now - loginAt < RULES.minAfterLoginMs) return no('under-60s-after-login');
  if (busy) return no('busy');
  if (now < suppressedUntil(state, now)) return no('suppressed');
  const recent = recentShown(state, now);
  if (recent.length >= RULES.maxPer30Days) return no('rolling-limit');
  if (recent.length && now - Math.max(...recent) < RULES.minGapMs) return no('too-soon');
  return { show: true, reason: 'ok' };
}

/* ---- state transitions (pure: return a new state) ---- */
export const noteFirstSeen = (s, now) => (s.firstSeenAt ? s : { ...s, firstSeenAt: now });
export const recordShown = (s, now) => ({ ...s, shown: [...recentShown(s, now), now].slice(-20) });
export const dismiss = (s, now) => ({ ...s, dismissedAt: now });
export const remindLater = (s, now) => ({ ...s, laterAt: now });
export const setOptOut = (s, on) => ({ ...s, optOut: !!on });
/** A contribution the SERVER has verified (last_contribution_at). Never called from a click on "I paid". */
export function noteVerifiedContribution(s, lastAtMs, now) {
  if (!lastAtMs || lastAtMs <= s.lastContributionAt) return s;
  return { ...s, lastContributionAt: lastAtMs };
}

/**
 * Persistence: one chrome.storage.local record, a state per account id, so another account on the same browser starts fresh.
 * Reads never throw; writes are serialised so two quick changes cannot overwrite each other.
 */
export function createSupportStore(area = globalThis.chrome?.storage?.local) {
  let chain = Promise.resolve();
  const readAll = async () => {
    try { const r = await area.get(KEY); const v = r?.[KEY]; return v && typeof v === 'object' && !Array.isArray(v) && v.users && typeof v.users === 'object' ? v : { v: 1, users: {} }; } catch { return { v: 1, users: {} }; }
  };
  return {
    async get(user) { return sanitizeState((await readAll()).users[String(user)]); },
    /** @param {(s:object)=>object} fn */
    update(user, fn) {
      const run = async () => {
        const all = await readAll();
        const next = sanitizeState(fn(sanitizeState(all.users[String(user)])));
        all.users[String(user)] = next;
        try { await area.set({ [KEY]: all }); } catch { /* storage unavailable: the prompt may repeat, nothing breaks */ }
        return next;
      };
      const p = chain.then(run, run);
      chain = p.catch(() => {});
      return p;
    },
  };
}
