# DATA-FLOW REGISTRY

Index of data flows known from stage reports. **Task 09 owns the complete privacy/data-flow audit**; this file is its starting index, built without a new audit. Verification: TESTED (automated test cited) · READ (code read by a report author) · CLAIMED (stated in report, not verified) · UNVERIFIED (mentioned only).

| ID | Flow | Data | Destination / party | Controls (as reported) | Verification | Refs |
|---|---|---|---|---|---|---|
| DF-01 | Seller extension → Kaspi API via relay | Kaspi API token/requests, orders, products | Kaspi; relay (`kaspi-relay`) | 60 concurrent, breaker; relay limit 300/min/user in memory (FND-007) | READ (Haiku), not privacy-audited | 02 §11 |
| DF-02 | Licence / entitlements | user id, licence/subscription state | Supabase (`get_license`, `get_entitlements`); offline cache in extension | signed claims; per-user cache; offline grace | TESTED (`license-signature`, `supporter.test`, `test31`) | 02, 03, 04 |
| DF-03 | Supporter payment | invoice id, amount, phone, provider payload | Edge Function `payment-webhook` ← provider; RPC `payment_received/failed` | HMAC-SHA256, 5-min window, constant-time compare, fail-closed without secret; client cannot write status | TESTED (`test31`, `payment-webhook.test`); live path never run | 04 §4–5 |
| DF-04 | Ad fetch | none from the user beyond auth; returns campaign display fields | worker `ui:adsGet` → RPC `get_ads` | `get_ads` writes/logs nothing; supporter excluded; ≤3 campaigns | TESTED (`test32`, `advertising.test`, e2e) | 05 §4 |
| DF-05 | Ad event | campaign id + event type (impression/click) | RPC `ad_record` → `ad_stats(campaign_id, day, impressions, clicks)` | no user/order/product columns (schema test); `ads_enabled` kill switch; counters indicative (FND-026) | TESTED (`test32`) | 05 §4 |
| DF-06 | Ad image load | browser IP, User-Agent, time | sponsor image host (whitelist, empty by default) | https-only, host whitelist; no third-party scripts | CLAIMED limitation (FND-028) | 05 §8.2, 06 #14 |
| DF-07 | Ad click | none sent to us | sponsor URL opened directly in new tab | `noopener`, `sponsored`, `no-referrer`; no redirect through us | TESTED (e2e T-017) | 06 §3 |
| DF-08 | Browser-local state | `localStorage ksh.adHint` (per browser), ad `seen` list, supporter cache (per user), IndexedDB invoice cache (30 d/500/50 MB), `chrome.storage` | local device | cleared on logout (supporter cache) | TESTED partly (`supporter.test`); IndexedDB/PIN storage not re-read | 01 §9, 02, 06 §6.1 |
| DF-09 | Price-list bucket | price-list XML | public Supabase Storage bucket `pricelists` | none reported | UNVERIFIED (FND-008) | 02 §10.5 |
| DF-10 | Own telemetry | funnel events, UX behaviour, client errors (migrations 022–024, 027) | Supabase tables | no third-party trackers/error services | CLAIMED; fields not audited | 02 §10.6 |
| DF-11 | Support/retention bot | chat/support messages, nudges | Telegram (CI secrets `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`), `bot_jobs` | payment-style nudges removed in Stage 03 | TESTED (`test20`, `test30`) for nudges only | 03 §5–6 |
| DF-12 | Captcha | token | Cloudflare Turnstile (off in builds) | disabled in default build | CLAIMED | 02 §6 |
| DF-13 | Admin RPCs (`admin_*`) | user phones, invoices, ad campaigns | admin UI `billing/admin` | `is_admin()`; tables RLS-closed | TESTED for ad RPCs (`test32`); full list may be incomplete (FND-038) | 05 §4 |
| DF-14 | DB backup workflow | database dump | CI artifact/storage (`seller-hub-db-backup`) | `BACKUP_PASSPHRASE` secret | UNVERIFIED | 02 §10.11 |
| DF-19 | Delivery city on order records | delivery town name only (no street, name, phone) | local extension storage (existing order snapshots); analytics computed in the dashboard page | no network call, no server storage; `analytics-extra.js` e2e records 0 external requests | TESTED (e2e T-028); city granularity classification is a Task 09 decision | task-analytics |

## Added 2026-11-29 (from Task 09 audit `09-privacy-audit.md`; not re-verified here)
| ID | Flow | Data | Destination | Finding | Verification | Refs |
|---|---|---|---|---|---|---|
| DF-15 | Phone-app relay | Kaspi token, orders, buyer data | our relay (`kaspi-relay`) → Kaspi | undisclosed (FND-051) | READ | 09 H1 |
| DF-16 | Packer file | owner's full token, amounts, buyer data | file given to staff | FND-052 | READ + manual check | 09 H2 |
| DF-17 | Telegram summary/alerts | revenue, order numbers, store names | Telegram | default-on (FND-056 M1) | READ | 09 M1 |
| DF-18 | Local financial analytics (Stage 10) | orders, costs, expenses, tax rate | **none — computed and stored on device**; CSV export is a local file | e2e asserts zero external requests | TESTED (T-022) | 10 §5 |
| DF-20 | Packing photos (Task fulfilment) | photo of the parcel contents (may show goods, labels, possibly buyer data on the waybill) | **none — IndexedDB `saudapulse-packing` on this computer only**; not uploaded to Supabase/relay/Telegram, not in encrypted backup | upload NOT authorized (D-041); `tests/e2e/packing-photos-idb.js` asserts zero external requests | TESTED (T-032) | task fulfilment |
| DF-21 | Packing claims + printed-waybill log | order numbers, shop ids, packer name/e-mail, timestamps | `chrome.storage.local` keys `ksh.packClaims`, `ksh.printedWaybills` (same class as existing `ksh.packLog`); no network | local only | TESTED (T-030) | task fulfilment |
| DF-22 | Telegram summary/alert preferences + sent-log | per-store on/off flags; alert keys `deadline:<shop>:<code>`, digest hashes + timestamps | `chrome.storage.local` `ksh.tgPrefs`, `ksh.tgSent` — **device only, never uploaded**. Outbound to Telegram/server stays DF-17 and is narrowed: allow-list `sanitizeStats` (no purchase price, cost, profit, buyer, phone, chat text, product names); stores without opt-in are excluded | opt-out per store added (FND-056 M1 partially mitigated; default still on after linking) | TESTED (T-039: injected `purchasePrice/profit/buyer/phone` never in payload) | task 18C |
| DF-23 | Referral device id + attribution ledger | random per-install id (client) → SHA-256 (server `referral_devices`, `referral_events.device_hash`); sponsor/referee user ids, status, dates; failed-attempt log (`referral_attempts`, purged after 2 days) | client `chrome.storage.local` `ksh.refDeviceId` → Supabase RPC `referral_register_device`/`apply_referral_code` (billing host only); tables RLS-on, no client access except sponsor's own non-identifying ledger columns | not hardware-derived, no PII; deleted with the account (FK cascade) | TESTED (T-040); not deployed | referral task |
Updates: DF-09 → VERIFIED public and indefinite (FND-053); DF-14 → VERIFIED public repo + daily dump artifacts (FND-054); DF-10 telemetry → free-text risk (FND-056 M2).
