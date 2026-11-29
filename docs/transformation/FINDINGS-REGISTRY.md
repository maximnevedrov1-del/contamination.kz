# FINDINGS REGISTRY

Single registry of defects, risks and blockers. Check for the same root cause before adding. Status: OPEN · FIXED (with test) · ACCEPTED (documented trade-off) · BLOCKER (needs owner/infra) · UNVERIFIED (claimed by a report, not independently checked).
Origin refs: `NN §x` = stage report. Fix owner = task that should remediate (Task 14 unless stated). Entries were transcribed from existing reports; **no new audit was performed**.

## Security / architecture
| ID | Sev | Finding | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-001 | MED | Licence and staff PIN enforced client-side; only RPC/RLS are server-protected | 02 §10.1–2 | ACCEPTED (low commercial relevance after D-005) | T13 review |
| FND-002 | MED | No CSP `connect-src` in `site-deploy/_headers` | 02 §10.3 | UNVERIFIED | T13 |
| FND-003 | MED | `grants.sql` not applied by CI or `run.sh`; header says "001..033"; `authenticated` not revoked by default. Stages 04/05 applied it manually in final checks | 02 §10.8, 04 §7, 05 §7 | OPEN | T14/T15 |
| FND-004 | MED | `externally_connectable` includes `*.saudapulse.kz` | 02 §10.9 | UNVERIFIED | T13 |
| FND-005 | LOW | Four overlapping `APPLY-PROD-2026-11-24{,-b,-c,-d}.sql` snapshots may drift from migrations | 02 §10.10 | OPEN | T15 |
| FND-006 | LOW | CI: actions pinned to tags not SHA; Playwright 1.48.2 vs 1.63.0; `bot-greeting`, `bot-support`, `ops-daily` unit tests not in CI | 02 §10.11–12 | OPEN | T14 |
| FND-007 | LOW | Relay rate limiter in instance memory (not shared) | 02 §11 | VERIFIED (13 A3: per-instance `Map`, 300/min/`sub`, newcomers refused at 5000 active) | T14 |
| FND-008 | MED | Public Storage bucket for price lists | 02 §10.5 | UNVERIFIED (not re-read) | T09 |
| FND-038 | — | Audit coverage gaps: `selectors.js`, `content.js`, `network-tap.js` not read; `admin_*` RPC list possibly incomplete; `APPLY-PROD…-d` header only | 01 §0 | OPEN (coverage) | T09/T13 |

## Payments / subscription (Stage 03–04)
| ID | Sev | Finding | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-009 | BLOCKER | Live Supporter payments impossible: no `aipay` adapter (501), no `PAYMENT_WEBHOOK_SECRET`, no QR/payment config, webhook not deployed | 04 §0 | BLOCKER (owner/infra) | owner |
| FND-016 | HIGH | `get_license` failed for user with both legacy and supporter invoices (lost business functions) | 04 §4 F1 | FIXED (`test31`) | — |
| FND-017 | MED | Refund/chargeback: queue only, no automatic period revocation | 04 §4 F2 | ACCEPTED pending owner decision (D-015) | owner |
| FND-018 | LOW | Invoice cancelled during payment has no admin confirm RPC | 04 §4 F5 | OPEN | T14 |
| FND-019 | LOW | `legacy_paid_until` obtainable via `create_invoice` | 04 §4 F6 | OPEN | T14 |
| FND-020 | LOW | Match by `invoice_id` does not compare phone (pre-036 behaviour) | 04 §4 F7 | OPEN | T10/T14 |
| FND-021 | LOW | Re-running 028/030 after 036 restores old `confirm_invoice_core` | 04 §4 F8 | ACCEPTED (documented in 036 header) | — |
| FND-012 | LOW | Dead paywall code (`payMode`, `renewalDue`, `addon`, payment forms) hidden, not removed | 03 §8 | OPEN (separate stage) | T14 |
| FND-013 | LOW | Locale strings "subscription not active" now mean "offer not accepted" | 03 §8 | OPEN | T14 |
| FND-014 | MED | Landing marketing text/prices, admin price form, `site-deploy/app` + `dist` mirrors, `saas-core-template/` not aligned with free access | 03 §8 | OPEN | owner/T14 |
| FND-015 | LOW | Offline block retained; review deferred | 03 §8 | ACCEPTED (D-011) | — |

## Advertising (Stage 05–06)
| ID | Sev | Finding | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-030 | HIGH | Uppercase `HTTPS://` bypassed host whitelist check | 05 §6 HIGH-1 | FIXED (`test32`, `advertising.test`) | — |
| FND-031 | LOW | Deadlock risk in admin calls; `.localhost`/`.internal` accepted; no host length limit | 05 §6 | FIXED | — |
| FND-022 | — | No ad slot rendered in UI (Stage 05 blocker #1) | 05 §8.1 | FIXED in Stage 06 (sandbox) | — |
| FND-023 | BLOCKER | No creative hosting; whitelist empty → no sponsor campaign can activate | 05 §8.2 | BLOCKER (owner/infra) | owner |
| FND-024 | BLOCKER | Image content (type/size/dimensions/malware) not validated | 05 §8.3 | BLOCKER | T14/owner |
| FND-025 | BLOCKER | No admin UI tab for campaigns (RPC only) | 05 §8.4 | BLOCKER | owner/T14 |
| FND-026 | MED | Impression/click counters indicative only (inflatable; visibility ≠ viewport). Same root cause: 05 MEDIUM-1, 06 §6.4 | 05 §6, 06 §6.4 | ACCEPTED (D-019, D-025) | — |
| FND-027 | BLOCKER | Privacy policy/offer do not mention ads or sponsor-host image loading | 05 §8.6 | BLOCKER (legal/owner) | owner |
| FND-028 | LOW | Sponsor image host sees IP/User-Agent/time | 05 §8.2, 06 #14 | ACCEPTED limitation | T09 to re-assess |
| FND-032 | LOW | Layout shift on first ad display; `ksh.adHint` per browser not per user | 06 §6.1 | ACCEPTED (D-023) | — |
| FND-033 | LOW | Ad sits above system notices (spec) | 06 §6.3 | ACCEPTED (D-024) | owner |
| FND-034 | LOW | Extra `ui:supporterGet` request per dashboard load (10-min worker cache) | 06 §6.10 | ACCEPTED | — |
| FND-035 | LOW | Banner verified only in Chromium; no real screen reader/Firefox/Safari | 06 §6.7 | OPEN | T12 |
| FND-037 | LOW | `aria-pressed` not set on pause button | 06 §5 #10 | OPEN (low) | T14 |

## Process / evidence
| ID | Sev | Finding | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-010 | LOW | `test_standalone_prompt2.py` fails on clean clone (needs untracked `saudapulse-full.html`) | 02 §6 | OPEN (pre-existing) | T12 |
| FND-011 | MED | `test29.sql` failed once in a full run, passed alone and later; cause unknown | 03 §8 | OPEN (possible flake) | T12 |
| FND-029 | BLOCKER | Nothing deployed: 035–037 never applied to a real DB; UI untested against live Supabase/real creatives | 03 §8, 04 §7, 05 §8.8, 06 §6.5 | BLOCKER (release) | T15/owner |
| FND-036 | MED | Existing e2e suites (`devices.js`, `uishots.js`, …) and Kaspi-flow e2e not re-run after Stages 03–06; Stage 03 criterion "Kaspi workflows intact" only partly confirmed | 06 §6.8, 03 §7 | OPEN | T12 |
| FND-039 | LOW | Unit-suite counts differ between reports (29 in 05, 28 in 06; 28 `tests/unit/*.test.mjs` exist at HEAD 2026-11-29) | 05 §7, 06 §3 | OPEN (clarify at next run) | T12 |
| FND-040 | MED | Uncommitted WIP in main tree (`034_tariffs_v2.sql`, landing files, modified `tests/sql/{run.sh,test.sql,test10.sql}`). WIP `run.sh` loads 034 and differs from committed `run.sh`; running SQL suite in this tree gives non-HEAD results | 02 §1, 03–06 §0, `git status` 2026-11-29 | OPEN | owner decision, then T15 |
| FND-041 | LOW | Branch naming: transformation commits are on `claude/saudapulse-transformation`; session instructions designate `claude/magical-maxwell-6yq76b`. Release branch not confirmed | `git branch`, session config | OPEN | owner |

## Inventory gaps (2026-11-29, feature inventory; code read only, no tests run)
| ID | Sev | Finding | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-042 | MED | The 19-item roadmap (#1–19) is not in the repo or registries; only the 10-item list in `KASPI-MARKET-ANALYSIS-2026-11-25.md` §6 exists. Items #11–14 and low-priority bank reconciliation, multi-card stock, return logistics have no source. Inventory mapped only R1–R10 | FEATURE-REGISTRY inventory | BLOCKER (owner must supply the roadmap) | owner |
| FND-043 | MED | Stages 07–15 have no reports; branches `claude/saudapulse-stage07/08` not inspected; Tasks 09–15 numbering unverified. Inventory cannot confirm whether Quality Index/Chat Guard were started there | MASTER-INDEX | OPEN | owner |
| FND-044 | MED | Quality Index Monitor and Chat Guard have no code; same root cause: Kaspi thresholds (returns <2%, delays <10%, chat reply within 3 h in working hours, cancellations unknown) unconfirmed against Kaspi data; chat only exists in the cabinet tab, absent in API-only build | analysis §4; `dashboard.js:74-75` | OPEN (prerequisite for FEAT-15/16) | owner/T10 |
| FND-045 | MED | No tests cover packing journal, scanner matching, `orderProfit`/commission, chat unread alerts. Zero feature rows can reach IMPLEMENTED_VERIFIED | `tests/unit` listing | OPEN | T12 |
| FND-046 | LOW | Profit lacks VAT 16% and Kaspi Delivery 2026 tariff; commission is user-typed only | `shared/utils.js:304-335` | OPEN | T10 |
| FND-047 | LOW | Packing log is local-only and capped at 500 rows, which blocks packer piece-rate reports and parcel-photo evidence | `background/packing.js:34-36` | OPEN (design input for FEAT-13/18) | T13 |
| FND-084 | MED | Dependencies of task-analytics missing: Stage 16 gap report absent; Stage 10 (`shared/finance.js`, `10-product-financial-analytics.md`) landed on the remote only at merge time, so the new formulas were built on `orderProfit` (`shared/utils.js`) and NOT cross-checked against Stage 10 fixtures. Payout calendar lag (3 business days after delivery, no holidays) is an assumption, not a verified Kaspi rule | task-analytics | OPEN — verify lag with Kaspi docs/real payouts; re-check formulas when Stage 10 lands | owner / T10 |
| FND-085 | LOW | `city` taken from `attributes.deliveryAddress.town` in `toOrderItem`; field name not verified against a real Kaspi API response; cities show an empty state until verified/synced. Old stored orders have no city | `kh/background/kaspi-api.js` | OPEN | T12 |
## Added 2026-11-29 — Task 09 (privacy audit; full text `09-privacy-audit.md` §5, claims D1–D14 §4). Severity as stated there.
| ID | Sev | Finding (short) | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-050 | HIGH | Public privacy claims inaccurate (D1–D14: "orders/token never leave device", CWS questionnaire, policy, llms.txt, landing). Overlaps FND-014 and FND-027 (same document set) | 09 §4, §10 | OPEN — **blocks any claim publication** | T14 + owner |
| FND-051 | HIGH | Phone-app relay passes Kaspi token and buyer data through our server; undisclosed (H1). Refines FND-007 | 09 H1 | OPEN | T14/owner |
| FND-052 | HIGH | Packer file contains owner's full token; no revocation on dismissal (H2) | 09 H2 | OPEN | T14 |
| FND-053 | HIGH | Public, indefinite price list (assortment/prices/stock), no delete (H3). Confirms FND-008 | 09 H3 | OPEN (FND-008 now VERIFIED) | T14 |
| FND-054 | HIGH | Public GitHub repo + daily DB dump artifacts (H4). Confirms DF-14 concern | 09 H4 | OPEN — confirmed by 13 A10; dump includes `auth` (sessions/refresh tokens in the standard Supabase schema → passphrase leak = account takeover; not checked on a real DB) | owner/T14 |
| FND-055 | HIGH | No self-service export/delete of data; deletion relies on admin (H5) | 09 H5 | OPEN | T14 |
| FND-056 | MED | M1–M9: Telegram summary/alerts default-on with revenue/order numbers; free text in telemetry; ticket diagnostics default-on; retention depends on external job; QR transfer shows token unencrypted; PWA shares origin with landing; cost/buyer data stored in clear locally; CWS form inaccurate; LevelDB residue | 09 §5 M1–M9 | OPEN — M6 confirmed by 13 A12: landing pages have no CSP (no external scripts or DOM-XSS sinks found); `/tools/` + `/trust/` 64/64 strict meta-CSP; same-origin hosting of tools (FND-121) adds code to the origin | T14 |
| FND-057 | LOW | L1–L7 (refresh token plaintext, packing log retention, pre-migration backup, store-key hash reversibility, CORS `*`, ad images third-party host (=FND-028), account_ref unsalted hash) | 09 §5 L1–L7 | OPEN | T14 |
| FND-058 | — | Production Supabase, CWS package, Cloudflare/GitHub logs, deployed relay version not inspected | 09 §10 | BLOCKED (access) | owner |

## Added 2026-11-29 — Stages 07, 08, 10 (open items only)
| ID | Sev | Finding | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-060 | LOW | Ad-analytics numbers indicative; not a basis for sponsor settlement (same root cause as FND-026) | 07 §8 | ACCEPTED | — |
| FND-061 | BLOCKER | Voluntary-support payments: no automatic payment confirmation; QR not verified as owner's merchant (relates to FND-009) | 08 §3, §7 | BLOCKER | owner |
| FND-062 | LOW | Donations: no amount choice, no admin tab (RPC only), static QR, policy/offer silent (extends FND-027), "days of use" local | 08 §7 | OPEN | owner/T14 |
| FND-070 | MED | Commission is an estimate; "net profit" can only be estimated | 10 §6.1 | ACCEPTED (D-031) | — |
| FND-071 | MED | Partial refunds not in Kaspi API data (field `refundedQty` optional, absent in real data) | 10 §6.2 | ACCEPTED limitation | — |
| FND-072 | LOW | Period by creation date → not sensitive to order maturity | 10 §6.3 | ACCEPTED (D-032) | — |
| FND-073 | MED | Cost per SKU shared across stores; no per-store purchase price | 10 §6.4 | OPEN (data-model change) | owner |
| FND-074 | LOW | Tax = rate × revenue only; KZ tax regimes not modelled | 10 §6.5 | ACCEPTED | — |
| FND-075 | MED | Top KPIs (revenue/orders/AOV) still use old code with fixed UTC+5; finance block uses configurable timezone → two bases on one screen; pre-2024-03-01 Almaty offset differs | 10 §6.7, §8 M5 | OPEN | T14 |
| FND-076 | LOW | Tax/expenses excluded from `.spbackup`; restore drops `profit.defaultDelivery` | 10 §6.8 | OPEN | T14 |
| FND-077 | LOW | Per-product profit sum can differ from per-order profit when order lines partly unknown; ABC by product revenue | 10 §6.9 | ACCEPTED (documented) | — |
| FND-078 | MED | Not verified: real Kaspi data with partial returns/discounts, load at tens of thousands of orders, Firefox/Safari, screen reader | 10 §6.10 | OPEN | T12 |
| FND-079 | LOW | Stage 10 test counts: 29 files (report §9) vs 31 files (report §7); inconsistency inside the report; extends FND-039 | 10 §7, §9 | OPEN | T12 |

## Added 2026-11-29 — Stage 11 (landing)
| ID | Sev | Finding | Origin | Status | Owner |
|---|---|---|---|---|---|
| FND-080 | HIGH | Landing says free/«Работает сейчас» but 035/036 and the extension release are not deployed; old extension on expired account stays blocked | 11 §5 H1, 03 §4 | BLOCKER (release gate) | T15/owner |
| FND-081 | LOW | Demo blocks still say «сборщик видит только свои задания» (interface-level; packer file holds the token, 09 H2) | 11 §5 H3 | OPEN | T14 |
| FND-082 | LOW | 4 pre-existing axe colour-contrast violations inside animated demos (`express-step`, `picker-clock`, `window-bar` ×2) | 11 §6 | OPEN | T14 |
| FND-083 | LOW | `kh/tools/build-landing.mjs` is not tracked in git; landing builds not reproducible from repo (extends FND-040) | 11 §0 | OPEN | owner |
Updates: FND-014 (landing text/prices) — landing part FIXED in Stage 11 (admin price form, mirrors, `saas-core-template/` still open). FND-027/FND-050 — landing now follows 09 §9, but offer/terms/privacy still contradict it (BLOCKER, owner/legal). FND-075/ 07-ads: none.
| FND-086 | LOW | Merge left duplicate IDs FEAT-12..16 in `FEATURE-REGISTRY.md` (platform inventory rows vs Stage 07–11 rows); not renumbered to keep cross-references intact | merge of task-analytics with remote | OPEN | owner |
| FND-087 | HIGH | Duplicate-pack lock only works on ONE computer/browser profile (claims in `chrome.storage.local`). Two packers on different computers/phones can still claim the same order. A cross-device lock needs a server claim table (order key hash + packer + TTL) = new data flow to Supabase | task fulfilment | OPEN — blocker: owner decision on a server-side claim table (privacy), then migration + RLS tests; Task 14 | owner / Opus (arch) |
| FND-088 | LOW | «Unprinted» filter exists only in the packer queue; owner Orders table has no such filter | task fulfilment | OPEN | next fulfilment task |
| FND-089 | LOW | Printed state is set on `afterprint`; a cancelled print dialog also marks waybills printed (browser gives no result) | task fulfilment | OPEN — accepted limitation; owner can reprint from `print.html` | — |
| FND-090 | LOW | Mixed A4/thermal batch merge now covered by `photoprint.js` 4a–4f (T-035) with synthetic PDFs; still not run against real Kaspi waybills or a physical printer; `afterprint` fires on a cancelled dialog too (FND-089) | task fulfilment | MITIGATED (T-035) | Task 12 (real waybill sample) |
| FND-091 | LOW | No owner viewer/export for packing photos (they can be taken, stored and flagged 📷). Panel UI itself now browser-tested (T-033, T-034) | task fulfilment | OPEN (viewer only) | next fulfilment task |
| FND-110 | MEDIUM | Quality Index is an **estimate**: Kaspi's «Excellent seller» formula is not public and the order API has no delivered-at stamp. «Delay» = order seen past its Kaspi courier-handover time (`courierTransmissionPlanningDate`, Kaspi-delivery orders only) at a sync (remembered in `ksh.quality`); «return rate» = returns / (delivered + returns) over 30 days. Pickup/seller-delivery delays and Kaspi's own windows are not modelled. Needs owner comparison with the Kaspi cabinet figure before wording is used in marketing | Stage 17 | OPEN — shown as «оценка» in the UI | owner calibration |
| FND-111 | LOW | Chat guard reads «unread» + last-message time from the chat list: opening a thread without replying clears unread (false negative); a seller reply in another tool/phone is seen only on the next poll | Stage 17 | OPEN — accepted limitation | — |
| FND-112 | MEDIUM | Chat list comes from the cabinet-tab poll (`pollChat`, `FEATURES.cabinet`); `tools/build-release.mjs` sets `cabinet=false` unless `--with-cabinet`, so the **2-hour guard is inactive in release builds** and the chat part of the strip is empty. Quality metrics (API orders) work everywhere | Stage 17 | OPEN — release decision (Task 15) | Task 15 |
| FND-113 | MEDIUM | Telegram quality/chat alerts need server change: `alert_create` accepts only kinds `deadline`/`cancelled` and a numeric order code (`billing/supabase/005_growth.sql:221`, `telegram-bot/bot.js:489`). Out of this task's scope (no migration/deploy); alerts are Chrome notifications only | Stage 17 | OPEN — blocker for Telegram delivery | follow-up migration + edge function |
| FND-114 | MEDIUM | Weekly Telegram summary cannot be delivered: `digest_report` accepts one day within today−2…today+1 and the bot sends only a daily message (`005_growth.sql:195`). Weekly builder exists (`buildWeeklyPayload`) and UI checkbox is disabled; `WEEKLY_DISPATCH=false`. Needs migration + bot change (no deploy here). Same server follow-up as FND-113 | 18C | OPEN — blocker for weekly + quality/chat Telegram | follow-up migration + edge function |
| FND-119 | MEDIUM | Task 18A dependency «Stage 17 shared calculation modules» does not exist: only `analytics-core.js` (break-even etc.) and `finance.js` (Stage 10) are in the repo (Stage 17 = quality monitor, no public calc core). The shell is built against `analytics-core` only; new calculators must be added to `calc-adapter.js` and, if they need new `shared/` files, to the isolation allow-list | 18A | OPEN — **partly resolved by FEAT-38**: the 12 tools need only `breakEven` + `orderFinance`, no new shared module; other planned calculators remain unbuilt |
| FND-120 | MEDIUM | KZ dictionary (`site-tools/locales/kk.json`) was drafted by the model (**also the 10 Task 22 trade tools: `tools.*` + `trade.*` strings, KZ template headers and sample rows in `trade-templates.js`**); Stage 11 KZ positioning copy sits in the conflicted/untracked landing WIP (FND-040) so it could not be reused verbatim. Needs native-speaker review and alignment with the landing KZ text. **Extended by FEAT-38: ~300 more model-drafted KZ strings** | 18A | OPEN (owner) |
| FND-121 | LOW | Tools are **not deployed**: hosting must serve `dist/tools-site` under `/tools/` and `/kk/tools/`, merge its `_headers` with `site-deploy/_headers`, add sitemap/robots entries; none done (no deploys by rule). Same release gate as FND-080/FND-050 (public claims) | 18A | BLOCKER (release, T15/owner) |
| FND-122 | MEDIUM | **No verifiable fee-table data**: the repo has no Kaspi / Wildberries / Ozon commission, logistics or storage tables with an official source and an effective date (only user-entered rates, D-050); the sandbox could not be used to verify marketplace tariff pages. So the 12 tools ship **without pre-filled rates**; the «source + date» footnote states the formula-check date and that rates are user input. Pre-filling categories/tariffs needs: official tariff document per marketplace, its effective date, and an owner decision on update cadence | 18A-tools | BLOCKER for pre-filled rates only (tools fully usable) — owner/data |
| FND-123 | LOW | Dependency «Stage 18A client-side PDF utility» **does not exist** (only pdf.js rendering for printing). New `pdf-merge.js` + vendored pdf-lib added (D-052). If another PDF utility is planned, merge the two to avoid duplicates. Tested only on **synthetic** PDFs (T-044/T-045), not real waybills from Kaspi/WB/Ozon; password-protected files are rejected with a message; very large/complex files are limited by tab memory (cap 30 files / 100 MB) | 18A-tools | OPEN (acceptable; real-waybill sample needs owner) |
| FND-124 | MEDIUM | **KZ tax rules not verified against the primary source.** `KZ_TAX_RULES` (Tax Code RK in force 2026-01-01: MRP 4 325 ₸, simplified 4 % [maslikhat 2–6 %], limit 600 000 MRP, VAT threshold 10 000 MRP, VAT 16 %, ИПН 10 % flat) was checked 2026-11-29 only against secondary sites (finance.kz, mybuh.kz, kapital.kz); `adilet.zan.kz` text not read (no access/time). One source phrased the maslikhat range differently. General regime ignores the progressive ИПН scale, deductions, contributions and social tax. Flag `verified:false` is in code and the tool footnote says so | 21B | OPEN · human check of the code text before publishing `/tools/kz-tax-load/`; update `KZ_TAX_RULES` + `checked` date (Task 14) |
| FND-125 | MEDIUM | **NKT helper content is not verified against the official National Catalogue of Goods rules** (no primary-source access in the sandbox). The tool only checks GTIN format/check digit (GS1 mod-10) and the 487 prefix (Kazakhstan) and offers a card checklist worded as a «памятка / жадынама», with the notice «не является официальным требованием». It does **not** claim registration, mandatory fields or deadlines. Before promoting it: owner/legal to confirm wording and add the official source + date to the footnote | 22 | OPEN · owner/legal (release gate with FND-80/FND-50) |
| FND-126 | LOW | **Printing verified in Chromium only** (PDF page count/size 58×40, 60×40, 100×70 mm and A4 24-up; every tag shows name + price + barcode inside its label; all barcodes decode from the 300-dpi raster, T-050). Not tested on a real thermal printer or other browsers; driver margins/scaling can still shift output — the tool tells the seller to print a test sheet at 100 % scale. Playwright quirk recorded: `page.pdf()` honours `@page` size only on the first call per print state | 22 | ACCEPTED (needs a physical printer test by the owner) |
| FND-127 | LOW | **Spreadsheet limits (by design, documented in the tool footnotes):** `.xlsx` and CSV/TSV only (no `.xls`/`.ods`), first visible sheet, dates are shown as Excel serial numbers, formulas without a cached value read as empty, shared strings with rich text are flattened, numbers keep up to 15 significant digits; barcodes typed as numbers in Excel lose leading zeros (hint shown). Written XLSX is uncompressed (large files). Tested with files from openpyxl, LibreOffice 24.2 and our own writer; **Excel desktop and real seller files not tested** | 22 | ACCEPTED |
| FND-128 | HIGH | **Publication gate for SEO pages and Trust Center**: `dist/tools-site` (tools, hubs, `/trust/`, `sitemap-tools.xml`) is not deployed, not submitted to search consoles; hosting must also merge `_headers` (now covers `/trust/*`, `/kk/trust/*`). The privacy policy/offer/landing still contradict the Trust Center (FND-050, FND-027), so publishing `/trust` before the owner/legal align them would create two inconsistent public statements | 25–26 | BLOCKER (release, owner/T14/T15) |
| FND-129 | MEDIUM | **No Task 13 artifact exists** (independent architecture/systemic security assessment): the Trust Center therefore makes no independent-audit claim and says so (limits section). When Task 13 completes, the page may cite it; until then it must not | 26 | **Artifact exists**: `13-independent-assessment.md` (2026-11-29). Trust `limits[1]` («оценка не завершена») is now outdated → reword per D-063 (RU + KZ, FND-120) | OPEN (T14 text edit) |
| FND-130 | MEDIUM | Trust Center scope gaps by design (D-060): DF-09 (public price-list bucket, FND-053), DF-14 (backup artifacts, FND-054), the catalog/auto-pricing sync and telemetry content (09 report, no DF row), DF-01/DF-16 are **not itemised**; the page says the list is incomplete. Owner decision needed on disclosing open weaknesses vs fixing first (Task 14), then add DF rows + claims | 26 | OPEN (owner/T14). +13 §3: claim `out-telegram` omits deadline alerts (order code, shop, minutes; default-on, `background/growth.js:82-104`) |
| FND-131 | LOW | Public ABC tool page text contained the internal label «Stage 10» (found by the Trust leak scan). Removed from both dictionaries; scan now covers all 64 public pages for `Stage nn`, `Task nn`, `FND-`, `D-nnn`, storage keys, table names, credentials | 25–26 | FIXED (T-052). Second pass 2026-11-29: the first scan was ASCII-only and missed Russian/Kazakh labels («Этап 10/17», «10-кезең») in the source/lead texts of ~12 tools in both dictionaries (seen on a screenshot); removed, scan extended to `Этап…`/`N-кезең` with controls |
| FND-132 | LOW | SEO limits: JSON-LD and hreflang validated structurally by our own test, **not** with Google Rich Results/Search Console (no network tool); no `og:image` on tool pages (asset is not part of `dist/tools-site`); KZ descriptions reuse the tool lead; canonical host `saudapulse.kz` assumed; the landing `sitemap.xml` is separate (D-059); no rankings or traffic are promised or measured | 25 | OPEN (info) |
| FND-133 | MEDIUM | Trust Center build gate (`tools/lib/trust.mjs`) accepts a cited test when its **text** Validity starts with VALID/CONDITIONAL-VALID; it does not re-check the record's commit with `git diff`. T-010 (cited by `out-licence`) said «no billing/SQL changes after `ebb39e1`» while 038–040, `grants.sql`, `run.sh` had changed → a public claim cited stale evidence | 13 A13 | PARTLY FIXED: claim re-pointed to T-054, T-010/T-011 marked STALE (D-062); gate still label-based | T15 (T14) |
| FND-134 | LOW | Relay authorises **any** signed-in account (self-service sign-up), so anyone can send arbitrary allow-listed Kaspi Shop API calls with any Kaspi token from our egress IP (e.g. testing stolen tokens); only the per-instance limiter applies (FND-007). Risk: Kaspi blocking the relay IP for all users, abuse attributed to us. Different root cause from FND-007 (authorisation scope, not limiter storage) | 13 A4 | OPEN | T14 / owner |
Updates: FND-040 — main tree currently shows **unresolved merge conflicts** (`UU` in `site-landing/*`, `llms.txt`, `tests/sql/run.sh`); 18A did not touch them.
| FND-115 | MEDIUM | Referral device check is a client-supplied signal: a fresh browser profile, cleared storage or omitting `p_device` (optional for compatibility) bypasses `same_device`/`device_used`. Mitigations in place: one attribution per account, 7-day window, verified-phone match, 20 attributions/24 h per sponsor, 5 wrong guesses/h, reward only after a real paid invoice. Not fixable client-side; Task 13/14 decide whether to require the device id or add a stronger server signal | ref | OPEN (residual, accepted for now) | Task 13/14 |
| FND-116 | LOW | Under the free model (D-005) +7 days trial / +14 paid days have no functional value; the referral incentive may need redesign (product decision). No change made | ref | OPEN | owner |
| FND-117 | LOW | Migration 040 and client changes not deployed: not applied to any real DB (FND-029); committed build copies (`site-deploy/app/core/*`, `saas-core-template/`) not regenerated; `tests/audit/egress-audit.js` mock updated but the e2e/egress suite was **not run** (needs browser); landing `?ref=` → `OPEN_DASHBOARD` path unchanged and untested here | ref | OPEN | Task 12/14/15 |
| FND-118 | MED | Main working tree is mid-merge (`UU` conflicts in `tests/sql/run.sh`, landing files; conflict markers in `run.sh`). Extends FND-040. The referral task worked in a clean detached worktree off `adc6a3c` and did not touch it | ref | OPEN | owner |
