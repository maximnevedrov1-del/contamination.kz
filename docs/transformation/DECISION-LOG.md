# DECISION LOG

Decisions extracted from stage reports. Do not re-litigate; supersede with a new entry. Format: ID · stage · decision · rationale/ref.

| ID | Stage | Decision | Rationale / reference |
|---|---|---|---|
| D-001 | 01 | No `PROJECT-RULES.md` existed; none invented. Superseded by `/CLAUDE.md` (2026-11-29) | `01` §0 |
| D-002 | 01–06 | Built-in agents used (`Explore`/`general-purpose` on Haiku; `feature-dev:code-reviewer` Sonnet; `feature-dev:code-architect` Opus) since no named agents exist | `01` §0, `02` §0 |
| D-003 | 02 | Baseline = commit `f57afb3`; verified in a clean `git worktree`; WIP excluded | `02` §1 |
| D-004 | 02 | Components to remain unchanged and migration/rollback boundaries as in `02` §7–9 | `02` |
| D-005 | 03 | All functional features free; expired/frozen accounts keep business functions | `03` §1, §7 |
| D-006 | 03 | Feed ceiling 50 (anti-abuse/storage cost); legacy customer keeps paid count | `03` §6 |
| D-007 | 03 | Old commercial test assertions deliberately rewritten (not weakened to go green) | `03` §5 |
| D-008 | 03 | Legacy customers migrated without charges or refunds; trial anti-abuse no longer blocks (accepted) | `03` §3–4 |
| D-009 | 03–06 | Migration numbering: 035 (free), 036 (supporter), 037 (ads); 034 reserved/skipped because of uncommitted WIP | `03` §0, `04` §0 |
| D-010 | 03–06 | Work in clean `git worktree`; never commit others' WIP | `03` §0 |
| D-011 | 03 | Offline-block (token older than `offlineGraceDays`) kept; review deferred | `03` §8 |
| D-012 | 04 | Supporter changes **only** ad display; `restricts_functionality=false`; safe default for unknown status = show ads | `04` §8 |
| D-013 | 04 | Price 5 000 KZT/month; payments off by default (`payments_enabled=false`) until provider/secret/QR config exist | `04` §0 |
| D-014 | 04 | Legacy customers: no auto-charges, paid period preserved, referral does not grant ad-free | `04` §3 |
| D-015 | 04 | Refund/chargeback → admin queue (`reversed`); no automatic period revocation (owner decision pending) | `04` §4 F2 |
| D-016 | 04 | Opus review used (explicit task instruction), read-only | `04` §6 |
| D-017 | 05 | Ads: max 3 active sponsors, one per category, fail-closed validation, image-host whitelist empty by default | `05` §4 |
| D-018 | 05 | Privacy: ad counters only aggregate `campaign/day`; no user/order/product data; click opens sponsor URL directly; no third-party scripts | `05` §4 |
| D-019 | 05 | Counters are indicative only (no per-user limit, by design for privacy); not for sponsor billing | `05` §6 |
| D-020 | 05 | Backend ships with RPC-only admin; admin tab deferred | `05` §0, §8 |
| D-021 | 06 | One banner slot directly under header; rotation 30 s; heights 72 px desktop / 56 px mobile | `06` §3, §7 |
| D-022 | 06 | Internal fallback ad comes from server only (no client-hardcoded ad), to respect `ads_enabled` kill switch | `06` §6.2 |
| D-023 | 06 | Slot skeleton only if previous view had ads (avoids empty frame for supporters); one layout shift accepted | `06` §6.1 |
| D-024 | 06 | Ad placed above system notices per spec; can move below `#banners` later | `06` §6.3 |
| D-025 | 06 | Impression counted when tab visible, not on viewport intersection | `06` §6.4 |
| D-026 | 00-A | `CLAUDE.md` + five registries are the single transformation documentation system; stage reports remain as detailed records | this task |
| D-027 | 00-A | Evidence is reused only if its validity condition holds (see `TEST-REGISTRY.md`); unrecorded fields are marked `not recorded` | this task |
| D-028 | 07–10 | Stages 07–10 stack on local branch `claude/saudapulse-stage08`; merged into the designated branch 2026-11-29 via a clean worktree (main tree WIP untouched) | git history |
| D-029 | 10 | Money as integer tiyn; rounding half away from zero; ratios return `null` on zero denominator, never NaN | `10` §2, `finance.test` |
| D-030 | 10 | Unknown financial input is `null`/«—», never 0; orders with unknown inputs are "incomplete" and excluded from net profit; actual vs estimate vs user-entered labelled | `10` §2, §8 |
| D-031 | 10 | Commission is always an estimate (seller percentage); Kaspi's actual commission is not in the data; net profit always labelled estimated | `10` §6.1 |
| D-032 | 10 | Order belongs to a period by creation date; duplicate order copies merged (return > cancel > sale > in-progress); same id in two stores = two orders | `10` §6.3, §8 H4 |
| D-033 | 10 | Profit comparison only when both periods fully known; tax only from an explicit rate; expenses scoped to displayed stores | `10` §8 H3, M3 |
| D-034 | 10 | Opus not used (no accounting fork requiring escalation) | `10` §0 |
| D-035 | 09 | Task 09 audit made no fixes; remediation deferred to Task 14 | `09` §10 |
| D-036 | 11 | Landing states current vs not-yet-enabled explicitly: payments, donations and ads are «пока не включён», no dates promised | `11` §3 |
| D-037 | 11 | Privacy wording restricted to the allowed phrasings of `09` §9; competitor comparison and unsupported speed/storage claims removed | `11` §3 |
| D-038 | 11 | Structured data: single free `Offer` (0 KZT) without `availability`; supporter subscription not marked up (payments off); FAQPage generated from `faq-data.js` | `11` §5 |
| D-039 | 11 | Landing deploy gated on 035/036 + extension release; `build-landing.mjs` stays untracked WIP (not committed) | `11` §0, §7 |
| D-040 | fulfil | Roles derived locally from existing `team_check` fields (`shopIds`, `canAccept`): packer / senior (canAccept ⇒ accept + batch print). No new server field or migration | `kh/shared/packing-core.js` `permissionsOf` |
| D-041 | fulfil | Packing photos stay Local-First (IndexedDB, 400 KB, 90 d, 400 pcs); NO upload to Supabase until the owner authorizes it in `DATA-FLOW-REGISTRY.md` and Task 09/14 cover it | DF-20 |
| D-042 | fulfil | Duplicate-pack lock is a local claim (`ksh.packClaims`) serialized in the service worker; a cross-device lock needs a server table → blocked on privacy decision (FND-087) | `background/packing.js` |
| D-043 | 17 | Quality alerts are local-only (Chrome notification + dashboard strip); pooled total sums counts, each store is still judged on its own; warn at 80 % of limit, min sample 20 orders; chat clock counts business hours 09–21 KZ; no new alarms (hooks after existing sync/chat poll); Telegram deferred (FND-113) | Meets Stage 09 data-flow rules (nothing sent), the exclusions (no auto-reply, no WhatsApp) and rate-safety |
| D-044 | 18C | Telegram prefs/sent-log are device-local; payloads pass an allow-list (`sanitizeStats`) so cost/profit/buyer data cannot leave even by caller error; dedupe state moved from session to `chrome.storage.local` for alerts; weekly + quality/chat Telegram deliberately not dispatched until the server accepts them (FND-113/114). No server change | `kh/shared/telegram-summary.js` |
| D-049 | 18A | Public tools live in `kh/site-tools/` and are isolated **by construction**: own pure i18n (not `shared/i18n.js`, which reads private storage), one adapter as the only importer of `shared/`, allow-list of 3 pure modules (`analytics-core`, `utils`, `finance`), build copies only those; `check-tools-isolation.mjs` blocks the build on any private import/storage/crypto/network API. Rejected: reusing `shared/i18n.js` or `storage-adapter` with a flag (one wrong import would mount private storage). Routes: RU `/tools/`, KZ `/kk/tools/` (matches existing `/kk/` landing) | `kh/site-tools/`, `kh/tools/check-tools-isolation.mjs` |
| D-050 | 18A | Tool pages carry no analytics, cookies or UTM; CTA copy limited to Stage 11 approved wording («Установить бесплатно», «бесплатная цифровая платформа…», «сейчас только Kaspi.kz»); results labelled «ориентировочный расчёт», citation footer = method + date, never invented Kaspi rates (commission is always user input) | `site-tools/locales/*.json` |
| D-051 | 18A-tools | The 12 tools **reuse** Stage 10/17 instead of re-deriving profit: `orderFinance` is the single source of revenue/cost/commission/delivery (one synthetic delivered order per calculation), `breakEven` for break-even and preorder payback; only tax/acquiring/storage/other, inverse price, discount, ads and comparison are new, in the same integer-tiyn arithmetic. Marketplace fee rates are user input only (extends D-050): no preset WB/Ozon/Kaspi tables until a source with a date is supplied (FND-122) | `site-tools/core/calc-adapter.js`, T-044 parity tests |
| D-052 | 18A-tools | PDF merger: since no «Stage 18A PDF utility» exists (only pdf.js *rendering* in `dashboard/print.js`), merging uses **pdf-lib 1.17.1 (MIT) vendored in `site-tools/vendor/`, pinned by SHA-256 and scanned for network/storage/eval APIs on every build**; the library is injected (`globalThis.PDFLib`, classic same-origin script) into the pure `pdf-merge.js`. Rejected: rasterising pages via pdf.js (lossy, huge), hand-written PDF parser (unsafe), CDN script (breaks CSP/no-third-party rule) | `site-tools/vendor/README.txt`, `check-tools-isolation.mjs` `VENDOR` |
| D-045 | ref | Referral attribution authority is the server (RPC `apply_referral_code`, migration 040): once per account (`referral_events.referee_id` unique), self-referral/replay/window refused, plus device, verified-phone, sponsor-cap (20/24 h) and wrong-guess (5/h) checks; ledger `referral_events` (attributed → rewarded) added without touching the 019–028 reward code (status moves via trigger on `accounts.referral_rewarded`) | `kh/billing/supabase/040_referral_attribution.sql`, T-040 |
| D-046 | ref | Rejections that must be logged (unknown code, device, phone, cap) are **returned** `{ok:false,error}`, not raised, because a raised error rolls back its own attempt log; deterministic rejections (self_referral, already_referred, too_late, invalid_device) still raise. One `test16` assertion rewritten for the new contract on purpose (same policy as D-007) | T-040 |
| D-047 | ref | Device signal = random per-install id (`ksh.refDeviceId`), only its domain-prefixed SHA-256 (`sp-ref:` + id; no secret salt) stored server-side; it is advisory (client-supplied, optional for compatibility). Lookup `referral_code_check` returns `{valid}` only — never owner, e-mail or id | FND-115, DF-23 |
| D-048 | ref | Reward semantics unchanged (friend +7 d trial, sponsor +14 d after friend's first paid subscription invoice, no ad-free per D-014). Whether days still motivate under the free model (D-005) is a product decision, not changed here | FND-116 |
