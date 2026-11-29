#!/bin/bash
# Runs every tests/sql/test*.sql on its own fresh database:
#   stub.sql (Supabase auth/storage stand-in) → billing/supabase/001_billing.sql → 002_team.sql → 003_support.sql → 004_insights.sql → 005_growth.sql → 006_indexes.sql → 007_bot_batch.sql → 008_bot_lock.sql → 009…033 → 035_free_access → 036_supporter → 037_advertising → the test.
# Connection from the usual PG* variables. Locally: PGHOST=/tmp PGPORT=5499 PGUSER=postgres
# Exit code 1 if any check printed FAIL, a file printed no PASS at all, or the schema failed to load.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
pass=0; fail=0; bad=0
for t in "$HERE"/test*.sql; do
  db="ksh_sqltest_$$"
  dropdb --if-exists "$db" >/dev/null 2>&1; createdb "$db" || exit 2
  psql -q -d "$db" -f "$HERE/stub.sql" >/dev/null 2>&1
  if ! schema_err=$( { psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/001_billing.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/002_team.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/003_support.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/004_insights.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/005_growth.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/006_indexes.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/007_bot_batch.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/008_bot_lock.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/009_billing_revoke_fix.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/010_advisor_fixes.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/011_security_hardening.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/012_trial_and_rate_hardening.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/013_account_sharing.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/014_retention_and_deletion.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/015_feature_flags.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/016_system_banner.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/017_revoke_anon_bot_ops.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/018_trial_14_days.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/019_referral_program.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/020_security_hardening_fixes.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/021_admin_referral_info.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/022_product_funnel_events.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/023_client_errors_and_retention.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/024_ux_behavior_telemetry.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/025_audit_hardening_f1_f2.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/026_strict_invoice_and_cleanup.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/027_ux_events_batch.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/028_payment_autoconfirm.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/029_client_language.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/030_audit_fixes.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/031_phone_verified.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/032_support_bot.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/033_bot_faq_chat_arg.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/035_free_access.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/036_supporter.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/037_advertising.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/038_ad_analytics.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/039_voluntary_support.sql" && psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$ROOT/billing/supabase/040_referral_attribution.sql"; } 2>&1 >/dev/null); then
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
echo "SQL: $pass passed, $fail failed"
[ "$fail" -eq 0 ] && [ "$bad" -eq 0 ]
