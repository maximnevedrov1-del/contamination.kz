# FEATURE REGISTRY

Source: stage reports 01–06 (no new audit). Status: DONE-SANDBOX = implemented and tested in sandbox, **not deployed**. `kh/` = `kaspi-seller-hub/`.

| ID | Feature | Stage | Status | Key artifacts | Tests (see TEST-REGISTRY) | Notes |
|---|---|---|---|---|---|---|
| FEAT-01 | Baseline product: Kaspi seller extension, billing, team, support, insights, bot (migrations 001–033), relay, landing | 01–02 | BASELINE (existing) | `kh/` | T-001…T-006 | Must stay unchanged except via owning stage (`02` §7) |
| FEAT-02 | Free access: functional paywalls removed, store/feed ceiling 50, legacy customers keep paid state, no auto-charges | 03 | DONE-SANDBOX | `kh/billing/supabase/035_free_access.sql`, client license code | T-007, T-008 → superseded by T-010 | 035 never applied to a real DB. Dead paywall code left (FND-012) |
| FEAT-03 | Supporter subscription (ad-free; 5 000 KZT/month), entitlements from server | 04 | DONE-SANDBOX; **live payments BLOCKED** | `036_supporter.sql`, `payment-webhook`, `shared/ads.js` | T-009 → T-010 | `payments_enabled=false`; FND-009 |
| FEAT-04 | Advertising backend: ≤3 active sponsors, category exclusivity, expiry, internal fallback, aggregate counters, fail-closed URL validation | 05 | DONE-SANDBOX | `037_advertising.sql`, `grants.sql` update, `ui:adsGet/adsEvent` | T-010, T-011, T-012 | `ads_enabled=false`, whitelist empty |
| FEAT-05 | Dashboard ad banner (one slot under header, 30 s rotation, pauses, supporter hidden, loading/empty/error) | 06 | DONE-SANDBOX | `kh/dashboard/ad-banner.js`, `dashboard.{html,css,js}`, `locales/{ru,kk}.json` | T-016, T-017 | Invisible until server enables ads |
| FEAT-06 | Tariffs v2 (`034_tariffs_v2.sql`) | pre-01 WIP | UNKNOWN — uncommitted WIP from interrupted sessions, not part of Stages 03–06 | untracked file | — | Number 034 intentionally skipped (D-009); FND-040 |
| FEAT-07 | Landing updates (kk locale parts, `build-landing.mjs`, `landing-extra.css`) | pre-01 WIP | UNKNOWN — uncommitted WIP | `kh/site-landing/**` | — | Marketing text/prices not aligned with free access (FND-014) |
| FEAT-08 | Admin UI tab for ad campaigns | — | NOT DONE | RPC `admin_ad_*` exist only | — | FND-025 |
| FEAT-09 | Creative hosting / upload / content validation | — | NOT DONE | — | — | FND-023, FND-024 |
| FEAT-10 | `aipay` (AiPay.kz / Kaspi Pay) provider adapter | — | NOT DONE | handler returns 501 | — | FND-009 |
| FEAT-11 | Privacy policy / offer update for ads and sponsor image hosts | — | NOT DONE (owner/legal) | — | — | FND-027 |

Stages/tasks 07–15: no feature records exist.

## Added 2026-11-29 (Stages 07–10, from their reports; not re-audited)
| ID | Feature | Stage | Status | Key artifacts | Tests | Notes |
|---|---|---|---|---|---|---|
| FEAT-12 | Ad analytics (impressions, visible impressions, clicks, reach, CTR, eCPM/eCPC, date-range reports, delivery status) | 07 | DONE-SANDBOX | `shared/ad-tracker.js`, SQL `test33` (see report 07) | `ad-tracker.test`, `adanalytics` e2e 24/24, `test33` | Figures indicative, not for sponsor billing |
| FEAT-13 | Voluntary support (reminder rules, donate UI, backend) | 08 | DONE-SANDBOX; **payments BLOCKED** | `shared/support.js`, `dashboard/donate.js`, `test34` | `support.test` 32, `donate` e2e 96/96 | Policy/offer silent on donations (owner) |
| FEAT-14 | Privacy audit deliverable | 09 | DONE (audit only; no fixes) | `09-privacy-audit.md`, `evidence/stage09-*` | evidence per report | FAIL on claims |
| FEAT-15 | Product & financial analytics: revenue, completed/cancelled/returned, qty, AOV, COGS, commission (estimate), delivery, ads, other expenses, tax (if rate entered), gross/net (estimated) profit, product/store/consolidated profitability, margin, period comparison, best/unprofitable products, ABC, CSV export | 10 | DONE-SANDBOX | `kh/shared/finance.js`, analytics block in `dashboard/dashboard.js`, `tests/unit/finance.test.mjs`, `tests/e2e/finance.js` | T-021…T-024 | Local-only; free. Limits in `10` §6 (FND-070…) |
| FEAT-16 | Landing repositioned: free model, privacy/data table with audit exceptions, FAQ (13), JSON-LD Offer 0 KZT + FAQPage, llms.txt, og.png, RU/KK | 11 | DONE-SANDBOX (built artifacts in repo, not deployed) | `kh/site-landing/{index.html,source/src/*}`, `site-deploy/index.html` | T-025, T-026 | Gate: FND-080; legal pages FND-027 |
