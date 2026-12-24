# SaudaPulse transformation — MASTER INDEX

Entry point for every transformation task. Read this first; open other files only as needed. Rules: `/CLAUDE.md`.
Last updated: 2026-11-29 · Repo HEAD at indexing: `0b10b8f` (Stage 06) · Branch: `claude/saudapulse-transformation` · `kh/` = `kaspi-seller-hub/`.

## Registries (the only documentation system)
| File | Holds | ID prefix |
|---|---|---|
| `FEATURE-REGISTRY.md` | features, status, deployment state | `FEAT-` |
| `DECISION-LOG.md` | decisions | `D-` |
| `FINDINGS-REGISTRY.md` | defects, risks, blockers | `FND-` |
| `TEST-REGISTRY.md` | test records, evidence validity | `T-` |
| `DATA-FLOW-REGISTRY.md` | data flows for privacy audit | `DF-` |

## Completed stages (detailed reports; Russian, labels `[прочитано]/[запущено]/[не проверено]`)
| Stage | Report | Commit | Result (one line) |
|---|---|---|---|
| 01 | `01-repository-map.md` | `f57afb3` | Repository map (Haiku discovery); no code changed |
| 02 | `02-baseline-architecture.md` | `3fb8243` | Baseline architecture, baseline tests (SQL 663/0 at `f57afb3`), rollback/migration boundaries |
| 03 | `03-free-access.md` | `ddd1b3c` | Functional paywalls removed; migration `035`; SQL 699/0 |
| 04 | `04-supporter-subscription.md` | `1d47f10` | Supporter (ad-free) subscription; migration `036`; SQL 772/0; live payments BLOCKED |
| 05 | `05-advertising-backend.md` | `ebb39e1` | Ad backend; migration `037`; SQL 878/0; ads off by default; not deployed |
| 06 | `06-advertising-banner.md` | `0b10b8f` | Dashboard ad banner; e2e 74/74; not deployed |
| 07 | `07-advertising-analytics.md` | `5cd4dc75` | Privacy-preserving ad analytics (impressions, clicks, CTR, reach); indicative figures; not deployed |
| 08 | `08-voluntary-support.md` | `fa6d3cf` | Voluntary support UI/reminders/backend; **payments BLOCKED**; not deployed |
| 09 | `09-privacy-audit.md` | `ffd6aef` | Privacy audit: **FAIL on public claims, PASS on extension architecture, BLOCKED on production**; no fixes made |
| 10 | `10-product-financial-analytics.md` | `85d26e9` | `shared/finance.js` + analytics block; integer tiyn; unit 38 ×6 TZ, e2e 42/42; not deployed |
| 11 | `11-landing-page.md` | see git log (Stage 11) | Landing repositioned as free platform; node test 83/83 + 9 browser suites; **deploy gated on releases 035/036 + extension and on legal text (FND-080, FND-027)** |
| 14 | `14-remediation.md` | see git log (Task 14) | Remediation in repo: relay limits (FND-134), backup without `auth` (FND-054), self-service export/delete + price-list removal (migration 041, FND-055/053), Telegram opt-in (FND-056 M1), `grants.sql` in SQL runner (FND-003), exact `externally_connectable` (FND-004), Trust gate vs git history (FND-133) + claims; SQL 1160/0, 44 unit files green, tools e2e 640/0 + 662/0; **nothing deployed; 041 not applied** |
| 15 | `15-release-verification.md` | see git log (Task 15) | Release evidence verified on HEAD `44cc05fbfeef`: unit 44/44, syntax 268/0, 5 builds, SQL 1160/0, e2e 640/0 + 662/0, landing 81/0, seo-trust 17, CI green; **GO/NO-GO: (a) landing+tools+Trust NO-GO, (b) extension + 035–041 NO-GO** (owner actions listed) |
| 16 | `16-publication-order.md` | see git log (Task 16) | Owner publication order (steps 0–11): Cloudflare check before merging PR #4, extension permission decision (FND-140), legal texts, CWS, then site in two phases; nothing deployed by the assistant |
| 17 | `17-marketplace-api-research.md` | see git log | World-marketplace API research: verified (Shopify, Yandex Market, Trendyol, Mercado Libre) vs not readable (Wildberries, Ozon, eBay, Amazon); connector features and presets added (D-096); OAuth refresh is the next step |
| 13 | `13-independent-assessment.md` | see git log (Stage 13) | Internal independent architecture/security assessment: relay rules, RLS/grants, webhook CONFIRMED (synthetic); zero-knowledge relay, backups, price-list bucket, PWA isolation REFUTED (= FND-051/054/053/056); new FND-133/134; SQL 1119/0, tools e2e 640/0; Trust `out-licence` re-pointed (D-062); production not checked |
Stages 07–10 were built on local branch `claude/saudapulse-stage08` (stack 07→10) and merged here on 2026-11-29 (merge commit recorded in git log). Task **12**: no report yet; Task 15 done (`15-release-verification.md`) (Task 14 done: `14-remediation.md`); Task 13 done (`13-independent-assessment.md`). **Task 18A** (public tools shell, no numbered report; see FEAT-37, D-049, T-042/041, FND-119…117) and **18A-tools** (12 public marketplace tools RU/KZ incl. PDF merger; see FEAT-38, D-051/052, T-044/045, DF-26, FND-122/123). **Task 22** (10 public trade-operations tools: barcode, price tags, QR, NKT helper, Excel validator, duplicate remover, procurement, warehouse + expense templates, ABC; see FEAT-40, D-053…056, T-048…051, DF-27/28, FND-125…127; no numbered report — registries only). Registry **Task 10** (financial formulas/reference cases) = Stage 10 report. Numbering: report numbers equal task numbers from Stage 07 on [verified].

**Stages 25–26** (SEO/GEO for the 60 tool pages + Trust Center `/trust`; no numbered report, registries only): FEAT-41/42, D-057…061, FND-128…132, T-052/053; **not deployed**; publication gated on FND-050/FND-128; Task 13 artifact now exists; Trust `limits[1]` must be reworded (FND-129, D-063).

Referral attribution/anti-abuse (migration `040`, FEAT-35/36, D-045…048, FND-115…118, T-040/041, DF-23): built on branch `claude/magical-maxwell-6yq76b` after the Stage 04/05 base; no stage report (registries only); **not deployed**.

## Task ownership (deduplication)
| Task | Owns | Must reuse (do not redo) |
|---|---|---|
| 09 | full privacy + data-flow audit (**DONE**: `09-privacy-audit.md`) → `DATA-FLOW-REGISTRY.md` | its findings H1–H5, M1–M9, L1–L7 (see `FND-050…`); remediation belongs to Task 14 |
| 10 | financial formulas + reference cases (**DONE**: `10-product-financial-analytics.md`, `shared/finance.js`) | do not re-implement; Supporter amounts in `test31.sql` stay with Stage 04 |
| 12 | functional + integration testing | `T-010`, `T-017` if still VALID |
| 13 | independent architecture + systemic security | Opus review in `04` §4; Sonnet reviews in `03/05/06` |
| 14 | remediation of verified findings | `FINDINGS-REGISTRY.md` OPEN items |
| 15 | final release evidence verification | `TEST-REGISTRY.md` validity column |

## Evidence index
- Reports: `docs/transformation/NN-*.md`. Raw logs/screenshots: `docs/transformation/evidence/` (`sql-baseline.txt`, `sql-wip.txt`, `unit-summary.tsv`, `stage03-sql.txt`, `stage03-unit.tsv`, `stage04-sql.txt`, `stage05-sql.txt`, `stage06-e2e.txt`, 10 `stage06-*.png`).
- Older, pre-transformation reports (repo root, now `docs/archive/`; the old `docs/reports/` was deleted 2026-11-29, see git history): **not indexed, not reviewed** here; treat as unverified history.

## Current state (as of 2026-11-29)
- Nothing from Stages 03–06 is deployed; migrations 035–037 not applied to any real database (`FND-029`).
- Ads: `ad_config.ads_enabled=false`, image-host whitelist empty. Supporter payments: `payments_enabled=false` (`FND-009`).
- Public privacy claims are inaccurate (Task 09 FAIL): do not publish listing/landing/policy text until Task 14 corrects it (`FND-050`).
- Main working tree holds uncommitted WIP unrelated to Stages 03–06 (`FND-040`).
- Release suite for HEAD `44cc05fbfeef` recorded: T-069…T-074 (Task 15); verdict NO-GO for publication and deployment, see `15-release-verification.md`.

## Starting a task (checklist)
1. This file → exact scope. 2. `DECISION-LOG.md` and `FEATURE-REGISTRY.md` entries for the area. 3. `TEST-REGISTRY.md` for reusable evidence (check validity). 4. `FINDINGS-REGISTRY.md` for same-root-cause items. 5. Only then open source files, targeted.
