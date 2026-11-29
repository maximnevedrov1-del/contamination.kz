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
| FEAT-22 | Break-even calculator (units / revenue to cover fixed costs; contribution after commission + delivery) | task-analytics | DONE-SANDBOX | `kh/shared/analytics-core.js` `breakEven`; card in `kh/dashboard/analytics-extra.js` | T-018, T-019 | Manual inputs only, nothing stored. Commission/delivery are seller-entered (FND-046 still open) |
| FEAT-23 | Hourly sales heatmap (weekday × hour, UTC+5) | task-analytics | DONE-SANDBOX | `analytics-core.js` `hourlyHeatmap` | T-018, T-019 | Fixed tz offset param (KZ UTC+5 since 2024) |
| FEAT-24 | Sales by city | task-analytics | DONE-SANDBOX; **data field [unverified]** | `analytics-core.js` `salesByCity`; `city` added to `toOrderItem` (`kh/background/kaspi-api.js`) | T-018, T-019 | Kaspi field name `deliveryAddress.town` not verified against a real response (FND-049); empty state shown until orders carry a city; privacy: DF-15 |
| FEAT-25 | End-of-month revenue forecast (run-rate: MTD + daily avg × remaining days; low/high band) | task-analytics | DONE-SANDBOX | `analytics-core.js` `forecastMonthEnd` | T-018, T-019 | Linear run-rate only; no seasonality. No forecast before day 3 |
| FEAT-26 | Payout calendar (expected payout = revenue − commission − delivery, N business days after delivery) | task-analytics | DONE-SANDBOX; **payout lag [assumed]** | `analytics-core.js` `payoutCalendar` | T-018, T-019 | Lag fixed at 3 business days, no holidays, past payouts not modelled; real Kaspi schedule unknown (FND-048) |


## Platform-feature inventory (2026-11-29, read-only, code HEAD `2cc6b90`; code unchanged vs `0b10b8f` in `kh/{background,dashboard,billing}`)

Scope: the 19-item roadmap named in the task is **not in the repo** (FND-042). Source used: `KASPI-MARKET-ANALYSIS-2026-11-25.md` §6 (10 items, `R1–R10`), §4 (quality thresholds). Mapping to the task's "#1–14" is **[unverified]**. Low-priority items excluded from build scope: R7 FIFO, R8 stock forecast/reorder (= "deficit forecast"); bank reconciliation, multi-card stock, return logistics — not in any repo doc. Stages 07–15 have no reports; branches `claude/saudapulse-stage07/08` not inspected. Method: code read + grep only; **no test run**, so no row can be `IMPLEMENTED_VERIFIED` (needs a valid test record, none exists for these areas). Paths relative to `kh/`.

| ID | Roadmap item | Class | Evidence (path:line) | Gap |
|---|---|---|---|---|
| FEAT-12 | R1 Packing workflow (shared queue → assign packer → scanner check → re-pack warning → print → history) | PARTIAL | scanner check `dashboard/staff-view.js:36-39,183-215`; packed/accepted log `staff-view.js:228,235`, `background/packing.js:40-47`; history view `staff-view.js:476`; packer shop scope `background/staff.js:63-65`; print `dashboard/print.js` | UPDATED 2026-11-29: queue already spans permitted shops; duplicate-pack lock/printed filter/batch print added (FEAT-27..29, per computer only). Assignment to a packer still absent. Was: no cross-shop queue, no assignment to a packer, no duplicate-pack warning found. Journal local-only, last 500 (`packing.js:34-36`). No tests for packing |
| FEAT-13 | R2 Parcel photo tied to order | PARTIAL (FEAT-30: local capture/storage; no owner viewer) | only product photos from Kaspi `background/catalog-service.js:148-153`; `dashboard/phone-transfer.js` = encrypted backup transfer, not photos | Needs phone capture + storage + privacy decision (DF) |
| FEAT-14 | R3 Fulfilment mode (multi-client, isolation, service accounting) | MISSING | no `tenant/fulfil` hits in `billing/supabase/0[0-3]*.sql`, `background/`, `dashboard/`; only shop scope `staff.js:65` | Architecture + isolation decision needed (Opus, Task 13) |
| FEAT-15 | R4 Quality-indicator summary across shops + Telegram warnings (= **Quality Index Monitor**) | MISSING | nearest: deadline-only Telegram alerts `background/growth.js:73-90`, day risk stats `growth.js:31-48`; delay/return/cancel rates not computed anywhere | Thresholds in analysis §4 unconfirmed (FND-044); wording must not promise status retention |
| FEAT-16 | R5 Unanswered-chat reminder >2 h (= **Chat Guard**) | MISSING | only new-unread notification `background/service-worker.js:955-975`, chat poll alarm `:1069-1071`; no age-of-unanswered logic; chat needs cabinet tab (`dashboard/dashboard.js:74-75`) | API-only build has no chat; working-hours/3 h rule unconfirmed (FND-044) |
| FEAT-17 | R6 Exact profit (category commission, Kaspi delivery 2026, VAT 16%) | PARTIAL | `shared/utils.js:304-335` (revenue − COGS − commission − `deliveryCostForSeller`); settings `catalog-service.js:617` | Commission is user-entered % only; no VAT, no 2026 tariff table. No unit test for `orderProfit`. Formula audit = Task 10 |
| FEAT-18 | R9 Piece-rate report per packer | MISSING | data exists in log `packing.js:26-36` (action, order, shop); no report/aggregation code | Log is local and capped; needs per-packer attribution check |
| FEAT-19 | R10 Data transparency (what staff see, what goes to server, disable staff, export) | PARTIAL | disable staff → logout `staff.js:8-10,68-90`; "server gets only counters" claim `packing.js:5`; encrypted export `background/spbackup-service.js` | No user-facing explanation page; claim unverified until Task 09 |
| FEAT-20 | R7 Batches + FIFO | OUT OF SCOPE (low priority) | — | Not in active build scope |
| FEAT-21 | R8 Stock forecast / reorder list (= deficit forecast) | OUT OF SCOPE (low priority) | stock moves exist `catalog-service.js:123-142`, `tests/unit/stock-moves.test.mjs` | Not in active build scope |

Count (inventory above, before task-analytics): IMPLEMENTED_VERIFIED 0 · PARTIAL 3 · MISSING 5 · out of scope 2 (+ 3 low-priority items with no repo trace).
Stages/tasks 07–15: no feature records exist.

## Added 2026-11-29 (Stages 07–10, from their reports; not re-audited)
| ID | Feature | Stage | Status | Key artifacts | Tests | Notes |
|---|---|---|---|---|---|---|
| FEAT-12 | Ad analytics (impressions, visible impressions, clicks, reach, CTR, eCPM/eCPC, date-range reports, delivery status) | 07 | DONE-SANDBOX | `shared/ad-tracker.js`, SQL `test33` (see report 07) | `ad-tracker.test`, `adanalytics` e2e 24/24, `test33` | Figures indicative, not for sponsor billing |
| FEAT-13 | Voluntary support (reminder rules, donate UI, backend) | 08 | DONE-SANDBOX; **payments BLOCKED** | `shared/support.js`, `dashboard/donate.js`, `test34` | `support.test` 32, `donate` e2e 96/96 | Policy/offer silent on donations (owner) |
| FEAT-14 | Privacy audit deliverable | 09 | DONE (audit only; no fixes) | `09-privacy-audit.md`, `evidence/stage09-*` | evidence per report | FAIL on claims |
| FEAT-15 | Product & financial analytics: revenue, completed/cancelled/returned, qty, AOV, COGS, commission (estimate), delivery, ads, other expenses, tax (if rate entered), gross/net (estimated) profit, product/store/consolidated profitability, margin, period comparison, best/unprofitable products, ABC, CSV export | 10 | DONE-SANDBOX | `kh/shared/finance.js`, analytics block in `dashboard/dashboard.js`, `tests/unit/finance.test.mjs`, `tests/e2e/finance.js` | T-021…T-024 | Local-only; free. Limits in `10` §6 (FND-070…) |
| FEAT-16 | Landing repositioned: free model, privacy/data table with audit exceptions, FAQ (13), JSON-LD Offer 0 KZT + FAQPage, llms.txt, og.png, RU/KK | 11 | DONE-SANDBOX (built artifacts in repo, not deployed) | `kh/site-landing/{index.html,source/src/*}`, `site-deploy/index.html` | T-025, T-026 | Gate: FND-080; legal pages FND-027 |

## Task fulfilment (packing workflow completion) — 2026-11-29, branch `claude/magical-maxwell-6yq76b`, base `d285d1a` + uncommitted changes
Platform-inventory rows FEAT-12 (packing) and FEAT-13 (parcel photo) above are updated by the rows below; IDs here are unique (FEAT-27…).
| ID | Feature | Status | Evidence | Tests | Notes |
|---|---|---|---|---|---|
| FEAT-27 | Shared multi-store packing queue with duplicate-pack lock (claim before opening, 15 min TTL, `packLocked` / `packAlready`, gate on `ui:pack`/`ui:accept`) | DONE-SANDBOX; **per computer only** (FND-087) | `kh/shared/packing-core.js`, `background/packing.js` (`ui:packClaim/Release/Meta`), `background/staff.js` `staffGate`, `dashboard/staff-view.js` | T-030, T-031, T-034 | Queue already merged all stores a packer may see; now shows who holds an order. Not a cross-device lock |
| FEAT-28 | «Only unprinted» waybill filter (printed log `ksh.printedWaybills`, set from `print.html` `afterprint`) | DONE-SANDBOX (packer queue only) | `packing-core.js` `unprinted`, `print.js`, `staff-view.js` | T-030 | Owner orders table not changed (FND-088). `afterprint` also fires when the dialog is cancelled (FND-089) |
| FEAT-29 | Batch waybill print from the queue (tick several → one `print.html` job; A4 and thermal mixed by existing `print.js` layout) | DONE-SANDBOX; PDF merge verified on synthetic waybills (T-035) | `staff-view.js` `batchPrint`, `packing-core.js` `planBatch` | T-030, T-035 | Sheet layout/merge is pre-existing `print.js` code, re-tested in browser (FND-090 mitigated) |
| FEAT-30 | Packing photo per order (camera/file → ≤1280 px JPEG ≤400 KB → IndexedDB `saudapulse-packing`; 400 newest / 90 days) | DONE-SANDBOX; UI browser-tested (T-034) | `shared/packing-photos.js`, `staff-view.js` | T-030, T-032 | Local-First: no upload (DF-20). Not in encrypted backup. Owner viewer for photos not built (FND-091) |
| FEAT-31 | Staff role permissions (`permissionsOf`: packer vs senior; batch print needs `canAccept`; owner-only calls blocked) | DONE-SANDBOX | `packing-core.js`, `staff.js` `staffGate` | T-030 | Derived from existing server fields; no new server role (D-040) |
