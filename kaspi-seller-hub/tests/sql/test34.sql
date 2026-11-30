-- 039: voluntary support. Disabled by default; the payment link is validated; contributions become "verified" only through the admin
-- or service_role paths, never from the client; idempotent by payment reference; nothing about support gates business functions.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.ok(name text, cond boolean) returns text language sql as $$ select case when coalesce(cond, false) then 'PASS ' else 'FAIL ' end || name $$;
create or replace function pg_temp.raises(name text, stmt text, expected text) returns text language plpgsql as $$
begin execute stmt; return 'FAIL ' || name || ' (no error)';
exception when others then return case when sqlerrm like expected || '%' or (expected = 'denied' and sqlstate = '42501') then 'PASS ' else 'FAIL ' end || name || ' [' || sqlerrm || ']'; end $$;
create or replace function pg_temp.u(n int) returns boolean language sql as $$ select set_config('request.jwt.claim.sub', 'f0000000-0000-0000-0000-' || lpad(n::text, 12, '0'), false) is not null $$;
grant execute on function pg_temp.u(int) to public;
insert into auth.users (id, email) select ('f0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'u' || n || '@example.kz' from generate_series(1, 9) n;
insert into public.admins values ('f0000000-0000-0000-0000-000000000009');
do $$ declare n int; begin for n in 1..3 loop
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-0000-0000-' || lpad(n::text, 12, '0'), false);
  set local role authenticated; perform accept_terms(); reset role;
end loop; end $$;

-- ===== defaults =====
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('default: payments are disabled, no link is revealed', (select (s->>'enabled')::boolean = false and s->'pay_url' = 'null'::jsonb and s->'last_contribution_at' = 'null'::jsonb from (select get_support_state() s) x));
reset role;
select pg_temp.ok('default: kill switch is off in the table', (select not enabled and pay_url is null from support_config));
set role anon; select pg_temp.raises('anon cannot read the support state', 'select get_support_state()', 'denied'); reset role;

-- ===== authorization =====
set role authenticated; select pg_temp.u(1);
select pg_temp.raises('seller cannot record a contribution', $$select admin_support_record('u1@example.kz', 5000, 'ref-seller')$$, 'forbidden');
select pg_temp.raises('seller cannot change the config', 'select admin_support_config(true)', 'forbidden');
select pg_temp.raises('seller cannot read the summary', 'select admin_support_summary()', 'forbidden');
select pg_temp.raises('seller cannot call the webhook path', $$select support_contribution_confirmed('f0000000-0000-0000-0000-000000000001', 5000, 'ref-hook')$$, 'denied');
select pg_temp.raises('seller cannot call the core', $$select support_record_core('f0000000-0000-0000-0000-000000000001', 5000, 'ref-core', 'admin', null)$$, 'denied');
select pg_temp.raises('seller cannot read the contributions table', 'select * from support_contributions', 'denied');
select pg_temp.raises('seller cannot insert a contribution directly', $$insert into support_contributions (account_id, amount, reference, source) values ('f0000000-0000-0000-0000-000000000001', 1, 'ref-direct', 'admin')$$, 'denied');
select pg_temp.raises('seller cannot read the config table', 'select * from support_config', 'denied');
select pg_temp.raises('seller cannot flip the switch directly', 'update support_config set enabled = true', 'denied');
reset role;
set role anon;
select pg_temp.raises('anon cannot administer', 'select admin_support_config(true)', 'denied');
select pg_temp.raises('anon cannot record', $$select admin_support_record('u1@example.kz', 5, 'ref-anon')$$, 'denied');
reset role;

-- ===== configuration (admin) =====
set role authenticated; select pg_temp.u(9);
select pg_temp.raises('cannot switch on without a payment link', 'select admin_support_config(true)', 'payment_config_missing');
select pg_temp.raises('http link refused', $$select admin_support_config(null, 'http://qr.kaspi.kz/1234567890123')$$, 'invalid_pay_url');
select pg_temp.raises('other host refused', $$select admin_support_config(null, 'https://evil.example.kz/1234567890123')$$, 'invalid_pay_url');
select pg_temp.raises('lookalike host refused', $$select admin_support_config(null, 'https://qr.kaspi.kz.evil.kz/1234567890123')$$, 'invalid_pay_url');
select pg_temp.raises('userinfo refused', $$select admin_support_config(null, 'https://qr.kaspi.kz@evil.kz/1234567890123')$$, 'invalid_pay_url');
select pg_temp.raises('query string refused', $$select admin_support_config(null, 'https://qr.kaspi.kz/1234567890123?x=1')$$, 'invalid_pay_url');
select pg_temp.raises('fragment refused', $$select admin_support_config(null, 'https://qr.kaspi.kz/1234567890123#x')$$, 'invalid_pay_url');
select pg_temp.raises('javascript: refused', $$select admin_support_config(null, 'javascript:alert(1)')$$, 'invalid_pay_url');
select pg_temp.raises('uppercase scheme refused', $$select admin_support_config(null, 'HTTPS://qr.kaspi.kz/1234567890123')$$, 'invalid_pay_url');
select pg_temp.raises('too-short id refused', $$select admin_support_config(null, 'https://qr.kaspi.kz/123')$$, 'invalid_pay_url');
reset role;
select pg_temp.ok('refused attempts changed nothing: still disabled, no link', (select not enabled and pay_url is null from support_config));
set role authenticated; select pg_temp.u(9);
select pg_temp.ok('a valid Kaspi link is accepted (still disabled)', (admin_support_config(null, 'https://qr.kaspi.kz/15150185954171325913889509439516084265809', 'Test Merchant')->>'enabled') = 'false');
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('link set but switch off: the client still gets nothing', (select (s->>'enabled')::boolean = false and s->'pay_url' = 'null'::jsonb from (select get_support_state() s) x));
select pg_temp.u(9);
select pg_temp.ok('switch on with a valid link', (admin_support_config(true)->>'enabled') = 'true');
select pg_temp.u(1);
select pg_temp.ok('enabled: the client gets the link and the merchant name', (select (s->>'enabled')::boolean and s->>'pay_url' = 'https://qr.kaspi.kz/15150185954171325913889509439516084265809' and s->>'merchant_name' = 'Test Merchant' from (select get_support_state() s) x));
select pg_temp.u(9);
select pg_temp.ok('clearing the link switches the system off', (admin_support_config(null, '')->>'enabled') = 'false');
select pg_temp.ok('re-enable', (admin_support_config(true, 'https://qr.kaspi.kz/15150185954171325913889509439516084265809')->>'enabled') = 'true');
reset role;

-- ===== verified contributions: only admin / service_role record them; idempotent =====
select pg_temp.ok('nobody has a contribution yet', (select count(*) = 0 from support_contributions));
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('the client sees no last contribution before one is verified', (select s->'last_contribution_at' = 'null'::jsonb from (select get_support_state() s) x));
select pg_temp.u(9);
select pg_temp.ok('admin records a verified contribution (any amount)', (admin_support_record('u1@example.kz', 1234.5, 'KASPI-TEST-0001')->>'recorded') = 'true');
select pg_temp.ok('same payment reference again: duplicate, nothing added', (select (r->>'duplicate')::boolean and not (r->>'recorded')::boolean from (select admin_support_record('u1@example.kz', 1234.5, 'KASPI-TEST-0001') r) x));
select pg_temp.ok('same reference for another account is also refused (one payment = one row)', (admin_support_record('u2@example.kz', 99, 'KASPI-TEST-0001')->>'duplicate') = 'true');
select pg_temp.ok('email lookup is case-insensitive', (admin_support_record(' U2@Example.KZ ', 500, 'KASPI-TEST-0002')->>'recorded') = 'true');
select pg_temp.raises('unknown account refused', $$select admin_support_record('nobody@example.kz', 5, 'KASPI-TEST-0003')$$, 'account_not_found');
select pg_temp.raises('zero amount refused', $$select admin_support_record('u1@example.kz', 0, 'KASPI-TEST-0004')$$, 'invalid_amount');
select pg_temp.raises('negative amount refused', $$select admin_support_record('u1@example.kz', -5, 'KASPI-TEST-0004')$$, 'invalid_amount');
select pg_temp.raises('absurd amount refused', $$select admin_support_record('u1@example.kz', 1000000001, 'KASPI-TEST-0004')$$, 'invalid_amount');
select pg_temp.raises('missing reference refused', $$select admin_support_record('u1@example.kz', 5, '')$$, 'invalid_reference');
select pg_temp.raises('null reference refused', $$select admin_support_record('u1@example.kz', 5, null)$$, 'invalid_reference');
select pg_temp.u(1);
select pg_temp.ok('the contributor now sees the confirmation time', (select s->>'last_contribution_at' is not null from (select get_support_state() s) x));
select pg_temp.u(3);
select pg_temp.ok('another account is unaffected', (select s->'last_contribution_at' = 'null'::jsonb from (select get_support_state() s) x));
reset role;
select pg_temp.ok('amounts stored to 2 decimals, KZT, source admin', (select amount = 1234.50 and currency = 'KZT' and source = 'admin' and recorded_by = 'f0000000-0000-0000-0000-000000000009' from support_contributions where reference = 'KASPI-TEST-0001'));
set role service_role;
select pg_temp.ok('webhook path (service_role) records, source webhook', (support_contribution_confirmed('f0000000-0000-0000-0000-000000000003', 7000, 'HOOK-TEST-1')->>'recorded') = 'true');
select pg_temp.ok('webhook path is idempotent', (support_contribution_confirmed('f0000000-0000-0000-0000-000000000003', 7000, 'HOOK-TEST-1')->>'duplicate') = 'true');
reset role;
select pg_temp.ok('webhook row carries source webhook and no admin id', (select source = 'webhook' and recorded_by is null from support_contributions where reference = 'HOOK-TEST-1'));

-- ===== summary is aggregate-only =====
set role authenticated; select pg_temp.u(9);
select pg_temp.ok('summary: 3 contributions, 8734.50 KZT, no account in the answer', (select (s->>'contributions')::int = 3 and (s->>'amount_kzt')::numeric = 8734.5 and s::text not like '%f0000000%' and s::text not like '%@example.kz%' from (select admin_support_summary() s) x));
select pg_temp.raises('summary: bad range refused', $$select admin_support_summary('2026-02-02', '2026-02-01')$$, 'invalid_range');
reset role;

-- ===== support never gates anything =====
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('contributor: same entitlements as everyone (contribution does not remove ads, that is the supporter plan)', (get_entitlements()->>'show_ads')::boolean);
select pg_temp.ok('contributor: licence and price feed work', get_license(1) is not null and (select ensure_price_feed('shop-sup1')->>'feed_id' is not null));
select pg_temp.u(2);
select pg_temp.ok('non-contributor: same business functions', (select ensure_price_feed('shop-sup2')->>'feed_id' is not null));
reset role;
select pg_temp.ok('no business function reads the support tables', (select not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  and p.proname in ('has_access','store_cap','ensure_price_feed','get_license','get_entitlements','can_write_feed') and p.prosrc ~* 'support_(config|contributions)')));

-- ===== failure isolation =====
alter table support_contributions rename to support_contributions_x;
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('broken support store: get_support_state answers "disabled", no exception', (select (s->>'enabled')::boolean = false and s->>'error' = 'unavailable' from (select get_support_state() s) x));
select pg_temp.ok('broken support store: business functions still work', (select ensure_price_feed('shop-sup3')->>'feed_id' is not null) and get_license(1) is not null);
reset role;
alter table support_contributions_x rename to support_contributions;

-- ===== privacy of what is stored =====
select pg_temp.ok('contribution rows hold account, amount, reference, source, time only (no order / product / buyer / card data)', (select array_agg(column_name::text order by column_name) = array['account_id','amount','confirmed_at','currency','id','recorded_by','reference','source'] from information_schema.columns where table_schema = 'public' and table_name = 'support_contributions'));
select pg_temp.ok('support functions never touch business data', (select not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  and p.proname in ('get_support_state','admin_support_record','admin_support_config','admin_support_summary','support_record_core','support_contribution_confirmed','support_valid_url')
  and p.prosrc ~* '(orders|order_items|products|stock|supplier|revenue|profit|kaspi_token|api_key|credential|buyer|customer|inventory|pricelist)')));
