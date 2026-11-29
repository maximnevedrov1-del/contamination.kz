-- FND-003: privilege model of a database built like production (migrations, then grants.sql last)
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.ok(name text, cond boolean) returns text language sql as $$ select case when cond then 'PASS ' else 'FAIL ' end || name $$;

select pg_temp.ok('every public table has RLS', (select count(*) = 0 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity));
select pg_temp.ok('every SECURITY DEFINER function pins search_path', (select count(*) = 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) x where x like 'search_path=%'))));
select pg_temp.ok('anon may execute exactly get_service_status and health', (select array_agg(p.proname::text order by p.proname) = array['get_service_status','health'] from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')));
select pg_temp.ok('authenticated has no table privilege except SELECT on accounts (+ column grants)', (select count(*) = 0 from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC') and not (grantee = 'authenticated' and table_name = 'accounts' and privilege_type = 'SELECT')));
select pg_temp.ok('anon has no column privilege', (select count(*) = 0 from information_schema.column_privileges where table_schema = 'public' and grantee = 'anon'));
select pg_temp.ok('authenticated column SELECT only on accounts, invoices, referral_events', (select count(*) = 0 from information_schema.column_privileges
  where table_schema = 'public' and grantee = 'authenticated' and privilege_type <> 'SELECT') and (select count(distinct table_name) from information_schema.column_privileges where table_schema = 'public' and grantee = 'authenticated' and table_name not in ('accounts','invoices','referral_events')) = 0);
select pg_temp.ok('payment_received / payment_failed / bot_* are not callable by clients', (select count(*) = 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and (p.proname in ('payment_received','payment_failed','ops_digest','purge_expired') or p.proname like 'bot\_%')
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))));
select pg_temp.ok('self-service functions (041) callable by authenticated only', (select count(*) = 4 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('export_my_data','delete_my_account','delete_my_price_feeds','can_delete_feed')
  and has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')));
select pg_temp.ok('price-list delete policy uses can_delete_feed', (select count(*) = 1 from pg_policies where schemaname = 'storage' and policyname = 'pricelists delete own' and qual like '%can_delete_feed%'));
select pg_temp.ok('price-list bucket is the only public bucket', (select array_agg(id::text) = array['pricelists'] from storage.buckets where public));
