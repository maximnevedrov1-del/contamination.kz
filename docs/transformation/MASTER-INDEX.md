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
Stages/tasks **07, 08, 09–15**: no reports on this branch (`ls docs/transformation`, 2026-11-29). Local branches `claude/saudapulse-stage07` (`5cd4dc75`) and `claude/saudapulse-stage08` (`85d26e9`) exist and were **not inspected** — index them before starting Task 09+. Task IDs 09–15 below are audit/test/release tasks defined in `CLAUDE.md` §6; their exact numbering relative to Stages 01–06 is **[unverified]** (Stages 01–06 were numbered as build-up stages).

## Task ownership (deduplication)
| Task | Owns | Must reuse (do not redo) |
|---|---|---|
| 09 | full privacy + data-flow audit → `DATA-FLOW-REGISTRY.md` | privacy controls claimed in 05 §4 / 06 §5 (verify, don't re-derive from scratch) |
| 10 | financial formulas + reference cases | amounts/period logic in `test31.sql`, `03` §4 legacy |
| 12 | functional + integration testing | `T-010`, `T-017` if still VALID |
| 13 | independent architecture + systemic security | Opus review in `04` §4; Sonnet reviews in `03/05/06` |
| 14 | remediation of verified findings | `FINDINGS-REGISTRY.md` OPEN items |
| 15 | final release evidence verification | `TEST-REGISTRY.md` validity column |

## Evidence index
- Reports: `docs/transformation/NN-*.md`. Raw logs/screenshots: `docs/transformation/evidence/` (`sql-baseline.txt`, `sql-wip.txt`, `unit-summary.tsv`, `stage03-sql.txt`, `stage03-unit.tsv`, `stage04-sql.txt`, `stage05-sql.txt`, `stage06-e2e.txt`, 10 `stage06-*.png`).
- Older, pre-transformation reports (repo root and `docs/reports/`): **not indexed, not reviewed** here; treat as unverified history.

## Current state (as of 2026-11-29)
- Nothing from Stages 03–06 is deployed; migrations 035–037 not applied to any real database (`FND-029`).
- Ads: `ad_config.ads_enabled=false`, image-host whitelist empty. Supporter payments: `payments_enabled=false` (`FND-009`).
- Main working tree holds uncommitted WIP unrelated to Stages 03–06 (`FND-040`).
- No release-candidate test suite recorded (`TEST-REGISTRY.md`, "Release suite").

## Starting a task (checklist)
1. This file → exact scope. 2. `DECISION-LOG.md` and `FEATURE-REGISTRY.md` entries for the area. 3. `TEST-REGISTRY.md` for reusable evidence (check validity). 4. `FINDINGS-REGISTRY.md` for same-root-cause items. 5. Only then open source files, targeted.
