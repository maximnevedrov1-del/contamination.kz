# SaudaPulse — project instructions for Claude Code

Repository: `contamination.kz` (app code in `kaspi-seller-hub/`, abbreviated `kh/`).
No project-level CLAUDE.md or `PROJECT-RULES.md` existed before this file (verified 2026-11-29); this file is now the single source of project rules.
The user's global `~/.claude/CLAUDE.md` is separate and is not modified.

## SaudaPulse transformation workflow rules (apply to ALL current and future transformation tasks)

### 1. Registries (single documentation system — do not create parallel ones)
All under `docs/transformation/`. Read `MASTER-INDEX.md` first; update, never duplicate.
- `MASTER-INDEX.md` — entry point, stage/task map, evidence locations, task ownership.
- `FEATURE-REGISTRY.md` — features, status, owning stage, tests, deployment state.
- `DECISION-LOG.md` — decisions (`D-nnn`), with stage and rationale.
- `FINDINGS-REGISTRY.md` — ONE registry of defects/risks/blockers (`FND-nnn`).
- `TEST-REGISTRY.md` — test records and evidence validity (`T-nnn`).
- `DATA-FLOW-REGISTRY.md` — data flows relevant to privacy (`DF-nnn`).
Per-stage reports (`NN-*.md`) stay as the detailed record; registries only index and link them.

### 2. Task isolation (before starting any task)
1. Read `MASTER-INDEX.md`. 2. Fix the exact task scope. 3. Look up relevant decisions, completed features, existing tests in the registries.
4. Inspect only the source files needed (targeted search first, then the relevant section).
- Do not implement work assigned to another stage/task. Do not recreate working components. No unrelated refactoring.
- A missing dependency is documented in `FINDINGS-REGISTRY.md` (blocker), not silently absorbed into the task.

### 3. Model allocation
- **Haiku:** targeted file discovery, repository navigation, documentation extraction, running predefined safe test commands, mechanical result collection.
- **Sonnet:** implementation, business logic, test design, bug fixing, targeted code review, release evidence verification.
- **Opus:** critical architecture decisions, complex security/privacy analysis, independent architecture audit, unresolved systemic failures.
- Never use Opus for routine discovery, formatting, basic implementation or test execution. Do not spawn a subagent when delegation costs more than doing it.

### 4. Context optimization
- No repeated full-repository scans; search before reading; read sections, not whole files, when enough.
- Do not inject all earlier reports into context; give subagents concise task-specific context.
- No duplicate analysis across agents. Keep reports short; reference existing evidence by path/ID instead of copying it.
- Stop as soon as the acceptance criteria are met.

### 5. Evidence reuse
Every test record in `TEST-REGISTRY.md` has: test ID, tested component, exact command, git commit/code version, environment and configuration, relevant dependency versions, execution date, actual result, evidence location.
- Reuse a result only if the tested code, relevant dependencies, environment, configuration and test assumptions are unchanged (check with `git diff --name-only <evidence-commit> HEAD -- <paths>`).
- If any relevant condition changed, mark the record STALE/INVALIDATED. Stale evidence is never proof of correctness. Unrecorded fields are written as `not recorded`, never guessed.

### 6. Audit ownership (no duplicate audits)
- **Task 09** — complete privacy and data-flow audit (`DATA-FLOW-REGISTRY.md`).
- **Task 10** — financial formulas and reference test cases.
- **Task 12** — functional and integration testing.
- **Task 13** — independent architecture and systemic security assessment: review earlier evidence, independently verify high-risk assumptions; do not repeat the whole functional suite without a specific reason.
- **Task 14** — remediation of verified findings.
- **Task 15** — final release evidence verification; no new full architecture audit. Escalate unresolved critical architecture issues to Opus only when necessary.

### 7. Defect management
- One registry: `FINDINGS-REGISTRY.md`; unique ID per issue; check for the same root cause before adding; never fix one issue in several stages.
- Limit speculative fixes: after **two** unsuccessful focused correction cycles, document the blocker and escalate.

### 8. Regression policy
- Implementation: run relevant targeted tests. Integration: tests for changed components and their dependencies. Remediation: tests for the corrected defects.
- Before production release: a successful mandatory release suite for the FINAL release candidate must exist; if the candidate changed, rerun the affected or full suite per risk level.
- Never skip mandatory security or release tests just to save tokens.

### 9. Execution limits
No automatic deploys. No production database changes. No real payments. Never expose secrets. Never disable security controls.
If a task exceeds its scope or budget: stop and report the blocker.

### 10. Final report format (every transformation task, nothing else)
Task status · Changed files · New decisions · New/updated findings · Tests executed · Evidence references · Remaining blockers · Next-stage dependencies. Update the registries; do not repeat what is already documented.

## Repo facts that affect every task
- Work in a clean `git worktree` or verify `git status`: the main tree may hold uncommitted WIP from interrupted sessions (`034_tariffs_v2.sql`, landing files, modified `tests/sql/{run.sh,test.sql,test10.sql}`). Do not include or "fix" it unless the task owns it. See `FND-040`.
- `tests/sql/run.sh` on committed HEAD loads migrations up to 037; the WIP copy loads 034 and gives different results.
- Safe test commands (from `kaspi-seller-hub/`): `node --check <file>`, `node tests/unit/<name>.test.mjs`, `tests/sql/run.sh` (needs temporary Postgres 16 via `PGHOST/PGPORT/PGUSER`), `node tools/build-app.mjs`, `node tools/build-release.mjs`.
- No linter/type-check exists in the project.
