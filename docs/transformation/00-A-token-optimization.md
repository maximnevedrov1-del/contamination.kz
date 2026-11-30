# 00-A — Token optimization, task isolation and evidence reuse (configuration)

Date: 2026-11-29 · Scope: workflow configuration only. No application code, migration, test or deployment was changed or run. No new audit; registries were populated from Stage 01–06 reports.

## Status
Complete. Stopped after configuration.

## 1. Instructions installed
- **`/CLAUDE.md` (new).** No project CLAUDE.md or `PROJECT-RULES.md` existed (verified), so nothing was overwritten or merged. The user's global `~/.claude/CLAUDE.md` was not touched.
- Content: 10 rule groups (registries, task isolation, model allocation, context optimization, evidence reuse, audit ownership Tasks 09/10/12/13/14/15, defect management, regression policy, execution limits, final report format) plus 4 repo facts (WIP trap, `run.sh` divergence, safe test commands, no linter).

## 2. Registries created (none existed; no equivalents found)
All in `docs/transformation/`; no parallel documentation system created.
| File | Entries |
|---|---|
| `MASTER-INDEX.md` | stage map 01–06, task ownership, evidence index, current state, start-of-task checklist |
| `FEATURE-REGISTRY.md` | FEAT-01…11 (5 done in sandbox, 4 not done, 2 unknown WIP) |
| `DECISION-LOG.md` | D-001…D-027 |
| `FINDINGS-REGISTRY.md` | FND-001…041 (deduplicated by root cause; fixed / accepted / open / blocker / unverified) |
| `TEST-REGISTRY.md` | T-001…T-017 with command, commit, environment, date, result, evidence, validity; plus gap list |
| `DATA-FLOW-REGISTRY.md` | DF-01…14, starting index for Task 09 |

## 3. Existing evidence indexed
Stage reports 01–06 and `evidence/` (7 logs, 10 screenshots). Older root-level and `docs/reports/` documents were deliberately **not** indexed or reviewed.
Validity check (cheap `git diff`, not a rerun): no changes to `billing/` or `tests/sql/` between `ebb39e1` and HEAD `0b10b8f`, so the SQL run T-010 (878/0) is marked CONDITIONAL-VALID at HEAD; client files changed in Stage 06, so Stage 05 builds (T-014) are marked STALE. Records with fields the reports do not state (Node/Playwright versions after Stage 02, raw logs for T-011/T-012/T-015) say `not recorded`.

## 4. Detected task overlaps
1. **Repeated full regression per stage** (SQL suite and builds in 03, 04, 05; 28–29 unit files in 04–06). Justified by changing migrations, but earlier runs are cumulative, so T-007/T-009 are superseded; Task 12/15 should reuse T-010/T-017 where valid instead of repeating.
2. **Independent reviews in every stage** (Sonnet 03/05/06, Opus 04) overlap with Task 13; Task 13 should start from these findings (all registered) and verify only high-risk assumptions.
3. **Privacy controls claimed in 05 §4 and 06 §5** (ad counters, no tracking, click behaviour) overlap with Task 09; marked TESTED/CLAIMED in `DATA-FLOW-REGISTRY.md` so Task 09 verifies rather than rediscovers.
4. **Amounts/periods** (5 000 KZT Supporter; legacy handling; proration removal) overlap with Task 10; reference cases already exist in `test31.sql`.
5. **Duplicate deviation notes** ("no PROJECT-RULES.md", WIP warning) repeated in every report; now resolved by `CLAUDE.md` and `FND-040`.
6. **Evidence overlap risk:** `evidence/stage06-*.png` is overwritten by each `adbanner.js` run (06 §4); screenshots are last-run only.
7. **Numbering ambiguity:** Stages 01–06 vs Tasks 07–15; 07–08 have no records (`MASTER-INDEX.md`).

## 5. Remaining limitations
- Registries are transcriptions; claims marked UNVERIFIED/CLAIMED were not re-checked (by design).
- No release-candidate suite exists; builds at HEAD, full syntax check, other e2e, load/perf and live-Supabase/payment tests have no valid evidence (`TEST-REGISTRY.md` gaps).
- Uncommitted WIP in the main tree (`FND-040`) can silently change test results (WIP `run.sh` loads 034, committed one loads up to 037); unresolved, needs owner decision.
- Branch: transformation work is on `claude/saudapulse-transformation`; this session's designated branch is `claude/magical-maxwell-6yq76b` (`FND-041`). Files are **uncommitted**; no commit or push was made, as none was requested.
- Stage reports are in Russian; registries are English, with IDs for cross-reference.
- Model rules in `CLAUDE.md` are instructions, not enforcement; no hooks or agent definitions were added (none existed).

## Output summary
- Changed files: `CLAUDE.md` (new), `docs/transformation/{MASTER-INDEX,FEATURE-REGISTRY,DECISION-LOG,FINDINGS-REGISTRY,TEST-REGISTRY,DATA-FLOW-REGISTRY,00-A-token-optimization}.md` (new).
- New decisions: D-026, D-027. Findings: transcribed FND-001…041 (new in registry; origin in earlier reports); FND-040/041 are new observations.
- Tests executed: none (only `git diff --name-only` validity checks).
- Next-stage dependencies: owner decision on WIP (FND-040) and release branch (FND-041) before Task 12/15.
