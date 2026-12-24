/**
 * Trust Center data: reads DATA-FLOW-REGISTRY.md and TEST-REGISTRY.md at build time and joins them with the
 * curated public wording in site-tools/trust/claims.json.
 *
 * Rule: public text is curated (never copied from registries, which hold internal names, finding IDs and table
 * details). What the registries decide is whether a claim may be shown at all:
 *   - every cited data flow (DF-nn) must exist and its Verification must start with one of the claim's allowed statuses;
 *   - every cited test (T-nnn) must exist, its Validity must start with VALID/CONDITIONAL-VALID, and its `expect`
 *     pattern must match the recorded row — only that matched text (e.g. "662 passed, 0 failed") is displayed.
 * A violation throws: the build fails instead of publishing an unverified claim.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const cells = (line) => line.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
const rows = (md, prefix) => md.split('\n').filter((l) => l.startsWith(`| ${prefix}-`)).map((l) => ({ line: l, c: cells(l) }));

export function parseDataFlows(md) {
  const out = new Map();
  for (const { c } of rows(md, 'DF')) {
    const id = c[0];
    const ver = c[c.length - 2] ?? '';
    out.set(id, { id, verification: ver, status: (ver.match(/^(TESTED|READ|CLAIMED|UNVERIFIED)/) || [''])[0] });
  }
  return out;
}

export function parseTests(md) {
  const out = new Map();
  for (const { line, c } of rows(md, 'T')) {
    const id = c[0];
    const validity = c[c.length - 1];
    const date = c.find((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) || '';
    out.set(id, { id, line, c, validity, date });
  }
  return out;
}

/**
 * FND-133: a cited test is only evidence while the code it tested is unchanged (CLAUDE.md §5).
 * `paths` of a cite are git pathspecs relative to the repository root (`:(exclude)…` allowed).
 *  - row names a clean commit (`abc1234` with nothing else): any change in `paths` between that commit and HEAD → error;
 *  - otherwise (hash `not recorded`, working copy, base + uncommitted): the newest commit touching `paths` must not be
 *    LATER THAN the row's date (day granularity: same-day edits are not detected, so new rows should carry a hash);
 *  - the history is needed: a shallow clone or a missing git is an error, not a silent pass.
 */
export function makeStalenessCheck(repoRoot) {
  const git = (...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  let ready = null;
  const init = () => {
    if (ready !== null) return ready;
    try {
      ready = git('rev-parse', '--is-shallow-repository') === 'false' ? '' : 'shallow clone (fetch the full history: git fetch --unshallow)';
    } catch (e) {
      ready = `git history not available (${String(e.message).split('\n')[0].slice(0, 80)})`;
    }
    return ready;
  };
  return (testId, row, paths) => {
    const bad = init();
    if (bad) return [`${testId}: cannot verify freshness: ${bad}`];
    const cell = row.c.find((x) => /^`[0-9a-f]{7,40}`/.test(x) && !/uncommitted|working copy|\+ |base/i.test(x));
    const hash = cell ? cell.match(/^`([0-9a-f]{7,40})`/)[1] : '';
    try {
      if (hash) {
        let known = true;
        try { git('cat-file', '-e', `${hash}^{commit}`); } catch { known = false; }
        if (known) {
          const changed = git('diff', '--name-only', hash, 'HEAD', '--', ...paths).split('\n').filter(Boolean);
          return changed.length ? [`${testId}: STALE: ${changed.length} tested file(s) changed since ${hash} (e.g. ${changed[0]})`] : [];
        }
      }
      const last = git('log', '-1', '--format=%cs', 'HEAD', '--', ...paths);
      if (last && row.date && last > row.date) return [`${testId}: STALE: tested paths last changed ${last}, the test row is dated ${row.date}`];
      return [];
    } catch (e) {
      return [`${testId}: freshness check failed: ${String(e.message).split('\n')[0].slice(0, 100)}`];
    }
  };
}

export function loadTrust({ claimsPath, dataFlowPath, testPath, repoRoot = null }) {
  const claims = JSON.parse(fs.readFileSync(claimsPath, 'utf8'));
  const df = parseDataFlows(fs.readFileSync(dataFlowPath, 'utf8'));
  const tests = parseTests(fs.readFileSync(testPath, 'utf8'));
  const counts = { TESTED: 0, READ: 0, CLAIMED: 0, UNVERIFIED: 0, other: 0 };
  for (const f of df.values()) counts[f.status || 'other']++;
  const errors = [];
  const stale = repoRoot ? makeStalenessCheck(repoRoot) : null;
  const sections = claims.sections.map((s) => ({
    ...s,
    items: s.items.map((it) => {
      const flows = (it.df || []).map((id) => {
        const f = df.get(id);
        if (!f) { errors.push(`${it.id}: ${id} not in DATA-FLOW-REGISTRY`); return { id, status: '' }; }
        if (!(it.allowed || ['TESTED']).includes(f.status)) errors.push(`${it.id}: ${id} is ${f.status || f.verification}, claim allows ${(it.allowed || ['TESTED']).join('/')}`);
        return { id, status: f.status };
      });
      const evidence = (it.tests || []).map((tc) => {
        const t = tests.get(tc.id);
        if (!t) { errors.push(`${it.id}: ${tc.id} not in TEST-REGISTRY`); return { id: tc.id }; }
        if (!/^(\*\*)?(CONDITIONAL-)?VALID/.test(t.validity)) errors.push(`${it.id}: ${tc.id} validity is "${t.validity.slice(0, 40)}"`);
        const m = t.line.replace(/\*\*/g, '').match(new RegExp(tc.expect));
        if (!m) errors.push(`${it.id}: ${tc.id} row does not match /${tc.expect}/`);
        if (stale) {
          if (!Array.isArray(tc.paths) || !tc.paths.length) errors.push(`${it.id}: ${tc.id} cite has no \`paths\` (tested code), freshness cannot be checked`);
          else errors.push(...stale(tc.id, t, tc.paths).map((e) => `${it.id}: ${e}`));
        }
        return { id: tc.id, result: m ? m[0] : '', date: t.date };
      });
      return { ...it, flows, evidence };
    }),
  }));
  if (errors.length) throw new Error('TRUST CLAIMS FAILED REGISTRY CHECK:\n' + errors.join('\n'));
  return { sections, limits: claims.limits, counts, total: df.size, ui: claims.ui };
}
