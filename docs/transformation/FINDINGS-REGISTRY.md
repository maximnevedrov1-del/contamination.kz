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
| FND-007 | LOW | Relay rate limiter in instance memory (not shared) | 02 §11 | UNVERIFIED | T13 |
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
| FND-048 | MED | Dependencies of task-analytics missing: no Stage 10 report/formula fixtures and no Stage 16 gap report on this branch (`ls docs/transformation`); work built on `orderProfit` (`shared/utils.js`) and `DATA-FLOW-REGISTRY.md`. Payout calendar lag (3 business days after delivery, no holidays) is an assumption, not a verified Kaspi rule | task-analytics | OPEN — verify lag with Kaspi docs/real payouts; re-check formulas when Stage 10 lands | owner / T10 |
| FND-049 | LOW | `city` taken from `attributes.deliveryAddress.town` in `toOrderItem`; field name not verified against a real Kaspi API response; cities show an empty state until verified/synced. Old stored orders have no city | `kh/background/kaspi-api.js` | OPEN | T12 |
