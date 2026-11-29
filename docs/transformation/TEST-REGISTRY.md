# TEST REGISTRY

Transcribed from stage reports; nothing was re-executed for this registry (task 00-A), except the validity check by `git diff` (2026-11-29).
Paths relative to `kaspi-seller-hub/` unless stated; evidence under `docs/transformation/evidence/`.
`not recorded` = the report does not state it. Never fill from guesses.

**Common environment (recorded):** Linux container; Node v22.23.4 (recorded in Stage 02 only); Postgres 16 temporary cluster (16.15 recorded in Stage 02 only; later stages say "temporary Postgres 16"); `pg` clients `psql/createdb`; PWA build with Turnstile off. Playwright version for Stage 06 e2e: `not recorded` (CI uses 1.48.2 / 1.63.0, FND-006). Runs of Stage 03–05 were made on the stage working copy (clean worktree + stage changes) shortly **before** the stage commit.

## Validity legend
VALID = evidence matches HEAD `0b10b8f` for the stated scope (condition shown) · CONDITIONAL = valid if the stated assumption holds · SUPERSEDED = replaced by a later cumulative run · HISTORICAL = baseline/informational only · INVALID = not proof.
Validity check performed 2026-11-29: `git diff --name-only ebb39e1 HEAD -- kaspi-seller-hub/billing kaspi-seller-hub/tests/sql` → no changes; files changed after `ebb39e1` outside docs: `dashboard/{ad-banner.js,dashboard.css,dashboard.html,dashboard.js}`, `locales/{ru,kk}.json`, `tests/e2e/adbanner.js`, `tests/unit/ad-banner.test.mjs`.

## Records
| ID | Component | Command | Code version | Date | Actual result | Evidence | Validity |
|---|---|---|---|---|---|---|---|
| T-001 | JS syntax (75 CI files) + JSON (manifest, 2 locales) | `node --check <file>`; `JSON.parse` | `f57afb3` clean worktree | 2026-11-27 | 0 errors | `02` §6 | SUPERSEDED (HISTORICAL) |
| T-002 | Unit suites (20 CI + 3 extra) | `node tests/unit/<name>.test.mjs` (e.g. `TZ=America/New_York node tests/unit/robust.test.mjs` = 38 passed; locales 1208 keys) | `f57afb3` | 2026-11-27 | all exit 0 | `evidence/unit-summary.tsv` | SUPERSEDED (HISTORICAL) |
| T-003 | SQL baseline (001–033 + 29 files) | `tests/sql/run.sh` | `f57afb3` | 2026-11-27 | 663 passed, 0 failed (~59 s) | `evidence/sql-baseline.txt` | HISTORICAL (baseline reference) |
| T-004 | SQL on WIP tree (with 034) | `tests/sql/run.sh` | uncommitted WIP over `f57afb3` | 2026-11-27 | 634 passed, 28 failed | `evidence/sql-wip.txt` | INVALID as proof (WIP, FND-040) |
| T-005 | Builds | `node tools/build-app.mjs`; `node tools/build-release.mjs` | `f57afb3` | 2026-11-27 | exit 0; 33 files; `dist/kaspi-seller-hub-0.1.3.zip` | `02` §6 | SUPERSEDED |
| T-006 | Landing Python tests (non-browser) | `python3 -I tests/.../test_prompt3.py`, `test_standalone_prompt2.py` | `f57afb3` | 2026-11-27 | 4 ok; `test_standalone_prompt2` fails (FND-010) | `02` §6 | HISTORICAL |
| T-007 | SQL after Stage 03 (30 files; `test30`=41) | `tests/sql/run.sh` | Stage 03 working copy → `ddd1b3c` | 2026-11-27 | 699 passed, 0 failed | `evidence/stage03-sql.txt` | SUPERSEDED by T-010 |
| T-008 | Syntax 101 files, 25 unit suites, builds | `node --check`, `node tests/unit/*.test.mjs`, build scripts | Stage 03 working copy → `ddd1b3c` | 2026-11-27 | 0 errors; all exit 0; builds exit 0 | `evidence/stage03-unit.tsv` | SUPERSEDED |
| T-009 | SQL after Stage 04 (31 files; `test31`=73) + `grants.sql` + 036 re-run | `tests/sql/run.sh`; apply `grants.sql`; re-apply `036_supporter.sql` | Stage 04 working copy → `1d47f10` | 2026-11-28 | 772 passed, 0 failed; grants ok; re-run exit 0 | `evidence/stage04-sql.txt` | SUPERSEDED by T-010 |
| T-010 | SQL full suite (33 files; `test32`=106) | `tests/sql/run.sh` (committed `run.sh` loading up to 037) | Stage 05 working copy → `ebb39e1` | 2026-11-28 | **878 passed, 0 failed** | `evidence/stage05-sql.txt` | **CONDITIONAL-VALID at HEAD**: no billing/SQL-test changes after `ebb39e1`. Assumes committed `run.sh` (not WIP, FND-040); Node/PG patch versions `not recorded` |
| T-011 | `grants.sql` privilege checks after 037 (anon/authenticated/service_role) | apply `grants.sql`, `has_function_privilege` checks | `ebb39e1` | 2026-11-28 | no errors; anon cannot call `get_ads`/`admin_ad_*` | `05` §7 (no raw log file) | CONDITIONAL-VALID (same condition as T-010; no raw log stored) |
| T-012 | 037 idempotency and ad-limit race (two parallel sessions) | re-run `037_advertising.sql`; two concurrent `psql` activations | `ebb39e1` | 2026-11-28 | exit 0; one session got `max_active_campaigns`, exactly 3 active | `05` §7 text only; **no stored script or log** | CONDITIONAL-VALID; not reproducible from repo (gap) |
| T-013 | Unit suites after Stage 05 | `node tests/unit/*.test.mjs` | `ebb39e1` | 2026-11-28 | "29 files" all exit 0 (count inconsistent, FND-039) | `05` §7 | SUPERSEDED by T-015 |
| T-014 | Builds after Stage 05 | `build-app`, `build-release` | `ebb39e1` | 2026-11-28 | exit 0 (0.1.3) | `05` §7 | STALE for HEAD (client files changed in Stage 06; builds not re-recorded) |
| T-015 | Unit suites after Stage 06 (`locales` 1240 keys; `advertising` 14; `supporter` 14; `robust` 38) | `node tests/unit/<name>.test.mjs` for 28 files | Stage 06 working copy before `0b10b8f` | 2026-11-28 | all exit 0; 3 relevant files re-run after review fixes | `06` §3 (no raw file) | CONDITIONAL-VALID at HEAD (assumes working copy == commit; not re-verified) |
| T-016 | Ad banner unit | `node tests/unit/ad-banner.test.mjs` | Stage 06 working copy → `0b10b8f` | 2026-11-28 | 16 passed | `06` §3 | CONDITIONAL-VALID |
| T-017 | Ad banner e2e in real Chromium with extension (stubbed worker answers) | `node tests/e2e/adbanner.js` (usage from file header) | Stage 06 after review fixes (2 consecutive runs) → `0b10b8f` | 2026-11-28 | **74/74** | `evidence/stage06-e2e.txt`; screenshots `evidence/stage06-*.png` | CONDITIONAL-VALID at HEAD; stubbed backend, Chromium only, Playwright version `not recorded` |
| T-027 | Analytics core unit (5 formulas, 10 cases: break-even, heatmap, city, forecast, payout) | `node tests/unit/analytics-core.test.mjs` | HEAD `04bbd0b` + uncommitted task-analytics changes | 2026-11-29 | 10 passed | `kh/tests/unit/analytics-core.test.mjs` (deterministic fixtures, TZ-independent) | VALID for the working copy; re-run after commit (commit hash `not recorded`) |
| T-028 | Analytics extra cards in real Chromium extension, seeded local orders, request log | `node tests/e2e/analytics-extra.js` | same working copy | 2026-11-29 | 8/8 PASS (5 blocks, 168 heat cells, break-even states, 0 external requests, 0 page errors) | `evidence/task-analytics-extra.png` | VALID for the working copy; Playwright version `not recorded` |
| T-029 | Regression after task-analytics: all `tests/unit/*.test.mjs` (29 files incl. locales 1286 keys), `node --check` of 4 changed JS files, `node tools/build-app.mjs` | see commands | same working copy | 2026-11-29 | all exit 0 | this session only (no raw file) | VALID for the working copy. SQL suite not run (no SQL change); Stage 10 fixtures absent (FND-084) |
| T-018 | Ad analytics tests | `node tests/unit/ad-tracker.test.mjs`; `tests/e2e/adanalytics.js`; `test33.sql` | `5cd4dc75` | 2026-11-28 | 18 unit; e2e 24/24; SQL in cumulative run | `evidence/stage07-*` | SUPERSEDED by T-020 for SQL |
| T-019 | Voluntary-support tests | `node tests/unit/support.test.mjs`; `tests/e2e/donate.js`; `test34.sql` | `fa6d3cf` | 2026-11-28 | unit 32; e2e 96/96 | `08` §4 | CONDITIONAL-VALID |
| T-020 | SQL full suite after Stage 10 (incl. test33, test34) | `tests/sql/run.sh` (committed run.sh) | `85d26e9` working copy | 2026-11-29 | **1062 passed, 0 failed** (run by Sonnet; Haiku blocked: Postgres not running) | `10` §9 (no raw log file listed) | CONDITIONAL-VALID; supersedes T-010 |
| T-021 | `shared/finance.js` unit (synthetic datasets, 38 checks incl. loss-making sale, returns, partial refunds 1/3 & 2/7, commission change, rounding, zero denominators, date/TZ boundaries, multi-store isolation, missing costs, CSV) | `TZ=<tz> node tests/unit/finance.test.mjs` | `85d26e9` | 2026-11-29 | 38 passed in 6 TZs (report); **re-run today on merged tree: 38 passed in UTC, Asia/Almaty, America/New_York, Pacific/Kiritimati** | `10` §7; rerun = this registry (no log file) | **VALID** (re-executed at merge) |
| T-022 | Finance e2e in real Chromium + extension (synthetic state; screen=CSV=tables; no external requests) | `node tests/e2e/finance.js` | `85d26e9` | 2026-11-29 | 42/42 ×3 | `evidence/stage10-e2e.txt`, `stage10-analytics.png`, `stage10-mobile.png` | CONDITIONAL-VALID (Playwright version not recorded) |
| T-023 | Regression after Stage 10 edits to `dashboard.js` | `adbanner.js`, `adanalytics.js`, `donate.js` | `85d26e9` | 2026-11-29 | 74/74, 24/24, 96/96 | `10` §9 | CONDITIONAL-VALID; supersedes T-017 |
| T-024 | All unit files after Stage 10 (locales 1370 keys) | `node tests/unit/*.test.mjs` | `85d26e9` | 2026-11-29 | all exit 0 (29 or 31 files, FND-079) | `10` §9 | CONDITIONAL-VALID; supersedes T-015 |

| T-025 | Landing node test (positioning, no outdated/forbidden claims, pricing accuracy, anchors/CTA, form flow, metadata, JSON-LD parity, a11y + axe A/AA, responsive 320–1440, kk, perf, no external requests) | `AXE_JS=<axe.min.js> node kaspi-seller-hub/site-landing/source/tests/landing-free.test.mjs` | Stage 11 working copy → Stage 11 commit | 2026-11-29 | 83 passed, 0 failed; Playwright 1.63.0, Chromium, Node v22.23.4, axe-core 4.10.2 | `evidence/stage11-landing-test.txt` | **VALID** for landing files; STALE if `site-landing/` changes |
| T-026 | Existing landing browser suites vs Vite dev server :3000 (`test_landing_refactor` 10, `test_i18n` 8, `test_prompt3` 4, `test_connection_demo` 6, `test_live_demo` 6, `test_express_demo` 6, `test_picker_demo` 4, `test_account_scope` 2, `test_display` 6) | `python3 tests/<name>.py` in `site-landing/source` | Stage 11 | 2026-11-29 | all OK (`test_display` before review fixes only) | report `11` §6 (no raw log) | CONDITIONAL-VALID |

## Gaps (no valid evidence at HEAD)
- Builds (`build-app`, `build-release`) at HEAD `0b10b8f`: not recorded → rerun required before release (Task 15).
- Syntax check at HEAD: only 4–9 changed files checked per stage; full `node --check` not re-recorded.
- Other e2e suites (`devices.js`, `uishots.js`, Kaspi flows), `tests/load`, `tests/perf`, landing browser tests: not run since baseline, or never (FND-036).
- Live-Supabase / real-creative / real-payment-provider tests: never run (FND-029, FND-009).
- **Release suite for the final release candidate: none** (Task 15 dependency).

## Reuse procedure
Before citing a record: (1) `git diff --name-only <record commit> HEAD -- <component paths>`; (2) compare environment/dependency versions; (3) confirm configuration (`run.sh` version, migration set). Any change → set Validity to STALE with date and reason; add a new record after rerun.
