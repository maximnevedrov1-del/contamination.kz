#!/bin/bash
# Runs every tests/sql/test*.sql on its own fresh database:
#   stub.sql (Supabase auth/storage stand-in) → billing/supabase/001_billing.sql → 002_team.sql → 003_support.sql → 004_insights.sql → 005_growth.sql → 006_indexes.sql → 007_bot_batch.sql → 008_bot_lock.sql → 009…033 → 035…041 (MIGS below) → the test.
#   After all test*.sql: ONE more database = stub + MIGS + billing/supabase/grants.sql (as production applies it last, FND-003) → grants_check.sql.
# Connection from the usual PG* variables. Locally: PGHOST=/tmp PGPORT=5499 PGUSER=postgres
# Exit code 1 if any check printed FAIL, a file printed no PASS at all, or the schema failed to load.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
# migrations in load order (034 is not part of the committed history; see FND-040)
MIGS="001_billing.sql 002_team.sql 003_support.sql 004_insights.sql 005_growth.sql 006_indexes.sql 007_bot_batch.sql 008_bot_lock.sql 009_billing_revoke_fix.sql 010_advisor_fixes.sql 011_security_hardening.sql 012_trial_and_rate_hardening.sql 013_account_sharing.sql 014_retention_and_deletion.sql 015_feature_flags.sql 016_system_banner.sql 017_revoke_anon_bot_ops.sql 018_trial_14_days.sql 019_referral_program.sql 020_security_hardening_fixes.sql 021_admin_referral_info.sql 022_product_funnel_events.sql 023_client_errors_and_retention.sql 024_ux_behavior_telemetry.sql 025_audit_hardening_f1_f2.sql 026_strict_invoice_and_cleanup.sql 027_ux_events_batch.sql 028_payment_autoconfirm.sql 029_client_language.sql 030_audit_fixes.sql 031_phone_verified.sql 032_support_bot.sql 033_bot_faq_chat_arg.sql 035_free_access.sql 036_supporter.sql 037_advertising.sql 038_ad_analytics.sql 039_voluntary_support.sql 040_referral_attribution.sql 041_self_service_data.sql"
load_schema() { # $1 = database; stops at the first failing migration and prints its error
  local f
  for f in $MIGS; do
    psql -q -v ON_ERROR_STOP=1 -d "$1" -f "$ROOT/billing/supabase/$f" || return 1
  done
}
pass=0; fail=0; bad=0
for t in "$HERE"/test*.sql; do
  db="ksh_sqltest_$$"
  dropdb --if-exists "$db" >/dev/null 2>&1; createdb "$db" || exit 2
  psql -q -d "$db" -f "$HERE/stub.sql" >/dev/null 2>&1
  if ! schema_err=$( { load_schema "$db"; } 2>&1 >/dev/null); then
    echo "SCHEMA FAILED before $(basename "$t"): $schema_err" | head -5; bad=$((bad + 1))
  fi
  out=$(psql -d "$db" -f "$t" 2>&1)
  p=$(grep -o 'PASS' <<<"$out" | wc -l); f=$(grep -c 'FAIL' <<<"$out")
  echo "$(basename "$t"): $p passed, $f failed"
  grep 'FAIL' <<<"$out" | sed 's/^/   /'
  [ "$p" -eq 0 ] && { echo "   no checks ran"; bad=$((bad + 1)); }
  # a broken statement prints ERROR and its check silently never runs: count that as a failure
  # (expected refusals are caught inside DO blocks and print PASS/FAIL notices, not ERROR)
  errs=$(grep -c 'ERROR:' <<<"$out")
  [ "$errs" -gt 0 ] && { echo "   $errs SQL error(s):"; grep 'ERROR:' <<<"$out" | head -3 | sed 's/^/     /'; bad=$((bad + 1)); }
  pass=$((pass + p)); fail=$((fail + f))
  dropdb "$db" >/dev/null 2>&1
done
# FND-003: grants.sql is applied last in production; check the privilege model on a database built the same way
db="ksh_sqltest_grants_$$"
dropdb --if-exists "$db" >/dev/null 2>&1; createdb "$db" || exit 2
psql -q -d "$db" -f "$HERE/stub.sql" >/dev/null 2>&1
if ! gerr=$( { load_schema "$db" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/grants.sql"; } 2>&1 >/dev/null); then
  echo "SCHEMA+GRANTS FAILED: $gerr" | head -5; bad=$((bad + 1))
fi
out=$(psql -d "$db" -f "$HERE/grants_check.sql" 2>&1)
p=$(grep -o 'PASS' <<<"$out" | wc -l); f=$(grep -c 'FAIL' <<<"$out")
echo "grants_check.sql (after grants.sql): $p passed, $f failed"
grep 'FAIL' <<<"$out" | sed 's/^/   /'
[ "$p" -eq 0 ] && { echo "   no checks ran"; bad=$((bad + 1)); }
errs=$(grep -c 'ERROR:' <<<"$out")
[ "$errs" -gt 0 ] && { echo "   $errs SQL error(s):"; grep 'ERROR:' <<<"$out" | head -3 | sed 's/^/     /'; bad=$((bad + 1)); }
pass=$((pass + p)); fail=$((fail + f))
dropdb "$db" >/dev/null 2>&1
echo "SQL: $pass passed, $fail failed"
[ "$fail" -eq 0 ] && [ "$bad" -eq 0 ]
