-- 038: advertising analytics. Event validation and deduplication, viewable/click ordering and timing, rate limits, aggregate unique
-- reach (bit sketch, accuracy and no identifiers), date-range reports, zero denominators, delivery status, CSV export, authorization,
-- failure isolation, privacy boundary. Synthetic data only.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.ok(name text, cond boolean) returns text language sql as $$ select case when coalesce(cond, false) then 'PASS ' else 'FAIL ' end || name $$;
create or replace function pg_temp.raises(name text, stmt text, expected text) returns text language plpgsql as $$
begin execute stmt; return 'FAIL ' || name || ' (no error)';
exception when others then return case when sqlerrm like expected || '%' or (expected = 'denied' and sqlstate = '42501') then 'PASS ' else 'FAIL ' end || name || ' [' || sqlerrm || ']'; end $$;
create or replace function pg_temp.u(n int) returns boolean language sql as $$ select set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-' || lpad(n::text, 12, '0'), false) is not null $$;
create or replace function pg_temp.ad(over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('sponsor_name','Sponsor','category','finance','headline','Fast loans','body','b','creative_url','https://cdn.example.kz/a.png','creative_alt','a',
    'destination_url','https://a.example.kz/promo','starts_at', now() - interval '1 day', 'ends_at', now() + interval '30 days') || over $$;
grant execute on function pg_temp.u(int), pg_temp.ad(jsonb) to public;
insert into auth.users (id, email) select ('e0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'u' || n || '@example.kz' from generate_series(1, 9) n;
insert into public.admins values ('e0000000-0000-0000-0000-000000000009');
do $$ declare n int; begin for n in 1..5 loop
  perform set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-' || lpad(n::text, 12, '0'), false);
  set local role authenticated; perform accept_terms(); reset role;
end loop; end $$;
update accounts set trial_ends_at = now() - interval '90 days';
update accounts set supporter_until = now() + interval '20 days' where email = 'u2@example.kz';   -- user 2: paid supporter, no ads
update ad_config set reach_salt = 'test-salt';   -- deterministic hashing for the test run

-- ===== setup (admin) =====
set role authenticated; select pg_temp.u(9);
select admin_ad_config(true, array['cdn.example.kz'], null) is not null;
select set_config('t.a', admin_ad_save(null, pg_temp.ad('{"price_amount":31000}'::jsonb || jsonb_build_object('starts_at', (date_trunc('day', now() at time zone 'utc') at time zone 'utc') - interval '9 days', 'ends_at', (date_trunc('day', now() at time zone 'utc') at time zone 'utc') - interval '9 days' + interval '30 days 12 hours')))->>'id', false) is not null;
select set_config('t.d', admin_ad_save(null, pg_temp.ad('{"category":"travel","sponsor_name":"Trip, \"Ltd\"","price_amount":9000}'))->>'id', false) is not null;
select set_config('t.e', admin_ad_save(null, pg_temp.ad(jsonb_build_object('category','edu','sponsor_name','=HYPERLINK(1)','starts_at', now() + interval '5 days','ends_at', now() + interval '20 days')))->>'id', false) is not null;
select set_config('t.f', admin_ad_save(null, pg_temp.ad('{"category":"health"}'))->>'id', false) is not null;
select set_config('t.g', admin_ad_save(null, pg_temp.ad('{"category":"retail"}'))->>'id', false) is not null;
select set_config('t.i', admin_ad_save(null, jsonb_build_object('kind','internal','sponsor_name','SaudaPulse','headline','Tip','destination_url','https://saudapulse.kz/blog','starts_at', now() - interval '1 day'))->>'id', false) is not null;
select admin_ad_set_status(current_setting('t.a')::bigint, 'active') is not null;
select admin_ad_set_status(current_setting('t.d')::bigint, 'active') is not null;
select admin_ad_set_status(current_setting('t.e')::bigint, 'active') is not null;
select admin_ad_set_status(current_setting('t.d')::bigint, 'suspended') is not null;
select admin_ad_set_status(current_setting('t.f')::bigint, 'active') is not null;
select admin_ad_set_status(current_setting('t.f')::bigint, 'expired') is not null;
select admin_ad_set_status(current_setting('t.i')::bigint, 'active') is not null;
reset role;
select pg_temp.ok('price is stored on the campaign, not on any user', (select price_amount = 31000 from ad_campaigns where id = current_setting('t.a')::bigint));

-- ===== authorization =====
set role authenticated; select pg_temp.u(1);
select pg_temp.raises('seller cannot read the report', 'select admin_ad_report()', 'forbidden');
select pg_temp.raises('seller cannot read the daily series', 'select admin_ad_daily()', 'forbidden');
select pg_temp.raises('seller cannot export', 'select admin_ad_export()', 'forbidden');
select pg_temp.raises('seller cannot read ad_reach', 'select * from ad_reach', 'denied');
select pg_temp.raises('seller cannot read ad_event_seen', 'select * from ad_event_seen', 'denied');
select pg_temp.raises('seller cannot read ad_rate', 'select * from ad_rate', 'denied');
select pg_temp.raises('seller cannot write ad_reach', $$insert into ad_reach values (1, current_date, repeat('0',16384)::bit(16384))$$, 'denied');
select pg_temp.raises('seller cannot call the internal counter', 'select ad_count(1,1,1,1,1)', 'denied');
select pg_temp.raises('seller cannot call purge', 'select purge_ad_analytics()', 'denied');
select pg_temp.raises('seller cannot call the estimator', $$select ad_reach_estimate(repeat('0',16384)::bit(16384))$$, 'denied');
reset role;
set role anon;
select pg_temp.raises('anon cannot track', 'select ad_track(1, ''impression'', repeat(''a'',32))', 'denied');
select pg_temp.raises('anon cannot report', 'select admin_ad_report()', 'denied');
select pg_temp.raises('anon cannot export', 'select admin_ad_export()', 'denied');
reset role;
set role authenticated; select pg_temp.u(9);
select pg_temp.ok('the admin config answer never contains the hashing salt', (select admin_ad_list()::text not like '%test-salt%' and admin_ad_list()::text not like '%reach_salt%'));
select pg_temp.ok('the report never contains the hashing salt', admin_ad_report()::text not like '%test-salt%');
reset role;

-- ===== impressions: accepted once, duplicates refused =====
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('impression accepted', ad_track(current_setting('t.a')::bigint, 'impression', repeat('a', 32)));
select pg_temp.ok('same page view again: duplicate refused', not ad_track(current_setting('t.a')::bigint, 'impression', repeat('a', 32)));
select pg_temp.ok('a second page view (new token) is a new impression', ad_track(current_setting('t.a')::bigint, 'impression', repeat('b', 32)));
select pg_temp.ok('same token on another campaign is independent', ad_track(current_setting('t.i')::bigint, 'impression', repeat('a', 32)));
select pg_temp.ok('malformed tokens are refused without an exception', not ad_track(current_setting('t.a')::bigint, 'impression', 'short')
  and not ad_track(current_setting('t.a')::bigint, 'impression', repeat('A', 32)) and not ad_track(current_setting('t.a')::bigint, 'impression', null)
  and not ad_track(current_setting('t.a')::bigint, 'impression', repeat('z', 32)) and not ad_track(current_setting('t.a')::bigint, 'impression', repeat('a', 33)));
select pg_temp.raises('unknown event kind raises', format('select ad_track(%s, ''hover'', repeat(''a'',32))', current_setting('t.a')), 'invalid_event');
select pg_temp.raises('null event raises', format('select ad_track(%s, null, repeat(''a'',32))', current_setting('t.a')), 'invalid_event');
select pg_temp.ok('unknown campaign: false', not ad_track(999999, 'impression', repeat('c', 32)));
select pg_temp.ok('draft campaign: false', not ad_track(current_setting('t.g')::bigint, 'impression', repeat('c', 32)));
select pg_temp.ok('suspended campaign: false', not ad_track(current_setting('t.d')::bigint, 'impression', repeat('c', 32)));
select pg_temp.ok('expired campaign: false', not ad_track(current_setting('t.f')::bigint, 'impression', repeat('c', 32)));
select pg_temp.ok('campaign that has not started yet: false', not ad_track(current_setting('t.e')::bigint, 'impression', repeat('c', 32)));
reset role;
select pg_temp.ok('today: 2 impressions on A (the 2 duplicates and bad tokens counted nothing)', (select impressions = 2 from ad_stats where campaign_id = current_setting('t.a')::bigint and day = (now() at time zone 'utc')::date));
select pg_temp.ok('the duplicate was recorded as a rejected event', (select rejected = 1 from ad_stats where campaign_id = current_setting('t.a')::bigint and day = (now() at time zone 'utc')::date));
select pg_temp.ok('non-servable campaigns got no stats row at all', not exists (select 1 from ad_stats where campaign_id in (current_setting('t.d')::bigint, current_setting('t.e')::bigint, current_setting('t.f')::bigint, current_setting('t.g')::bigint)));

-- ===== viewable: needs the impression first, and real time between them =====
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('viewable without an impression is refused', not ad_track(current_setting('t.a')::bigint, 'viewable', repeat('f', 32)));
select pg_temp.ok('viewable at once after the impression (under 0.9 s) is refused', not ad_track(current_setting('t.a')::bigint, 'viewable', repeat('a', 32)));
select pg_sleep(1.0);
select pg_temp.ok('viewable after ≥ 1 s is accepted', ad_track(current_setting('t.a')::bigint, 'viewable', repeat('a', 32)));
select pg_temp.ok('a second viewable for the same page view is refused', not ad_track(current_setting('t.a')::bigint, 'viewable', repeat('a', 32)));
-- ===== clicks =====
select pg_temp.ok('click without an impression is refused', not ad_track(current_setting('t.a')::bigint, 'click', repeat('9', 32)));
select pg_temp.ok('a click accepted after the impression', ad_track(current_setting('t.a')::bigint, 'click', repeat('a', 32)));
select pg_temp.ok('a second click on the same page view is refused', not ad_track(current_setting('t.a')::bigint, 'click', repeat('a', 32)));
select pg_temp.ok('a click in the same instant as the impression is refused (too fast for a person)',
  ad_track(current_setting('t.a')::bigint, 'impression', repeat('7', 32)) and not ad_track(current_setting('t.a')::bigint, 'click', repeat('7', 32)));
select pg_sleep(0.4);
select pg_temp.ok('the same click a moment later is accepted (the refusal did not burn it)', ad_track(current_setting('t.a')::bigint, 'click', repeat('7', 32)));
reset role;
select pg_temp.ok('A today: 3 impressions, 1 viewable, 2 clicks', (select (impressions, viewable_impressions, clicks) = (3, 1, 2) from ad_stats where campaign_id = current_setting('t.a')::bigint and day = (now() at time zone 'utc')::date));
select pg_temp.ok('viewable never exceeds impressions and clicks never exceed impressions', (select bool_and(viewable_impressions <= impressions and clicks <= impressions) from ad_stats));

-- ===== eligibility =====
set role authenticated; select pg_temp.u(2);
select pg_temp.ok('ad-free supporter: nothing counted', not ad_track(current_setting('t.a')::bigint, 'impression', repeat('1', 32)));
reset role;
update ad_config set ads_enabled = false;
set role authenticated; select pg_temp.u(3);
select pg_temp.ok('system off: nothing counted', not ad_track(current_setting('t.a')::bigint, 'impression', repeat('2', 32)));
reset role;
update ad_config set ads_enabled = true;

-- ===== rate limits (artificial traffic) =====
set role authenticated; select pg_temp.u(4);
create temp table acc (n int);
do $$ declare i int; begin for i in 1..45 loop
  if ad_track(current_setting('t.a')::bigint, 'impression', lpad(to_hex(i), 32, '0')) then insert into acc values (i); end if;
end loop; end $$;
reset role;
select pg_temp.ok('one account: at most 40 impressions per campaign per hour', (select count(*) = 40 from acc));
select pg_temp.ok('the surplus is recorded as rejected, not as impressions', (select rejected >= 6 from ad_stats where campaign_id = current_setting('t.a')::bigint and day = (now() at time zone 'utc')::date));
select pg_temp.ok('a rate-refused impression leaves no dedup token behind (tokens 41..45 of the account)', (select count(*) = 0 from ad_event_seen where campaign_id = current_setting('t.a')::bigint and view_hash in (select sha256(convert_to('test-salt:v:' || current_setting('t.a') || ':' || lpad(to_hex(i), 32, '0'), 'utf8')) from generate_series(41, 45) i)));
select pg_temp.ok('…while accepted tokens 1..40 are stored', (select count(*) = 40 from ad_event_seen where campaign_id = current_setting('t.a')::bigint and view_hash in (select sha256(convert_to('test-salt:v:' || current_setting('t.a') || ':' || lpad(to_hex(i), 32, '0'), 'utf8')) from generate_series(1, 40) i)));
set role authenticated; select pg_temp.u(5);
create temp table clk (n int);
do $$ declare i int; begin
  for i in 1..12 loop perform ad_track(current_setting('t.a')::bigint, 'impression', lpad(to_hex(i + 100), 32, '0')); end loop;
  perform pg_sleep(0.4);
  for i in 1..12 loop if ad_track(current_setting('t.a')::bigint, 'click', lpad(to_hex(i + 100), 32, '0')) then insert into clk values (i); end if; end loop;
end $$;
reset role;
select pg_temp.ok('one account: at most 10 clicks per campaign per hour', (select count(*) = 10 from clk));
set role authenticated; select pg_temp.u(3);
select pg_temp.ok('a different account still counts normally', ad_track(current_setting('t.a')::bigint, 'impression', repeat('3', 32)));
reset role;

-- ===== aggregate unique reach =====
set role authenticated; select pg_temp.u(9);
select set_config('t.rep', admin_ad_report()::text, false) is not null;
reset role;
select pg_temp.ok('reach on A counts accounts, not events: accounts 1, 3, 4, 5 → 4 (user 1 made 3 impressions)',
  (select (x->>'reach')::int = 4 from jsonb_array_elements((current_setting('t.rep')::jsonb)->'campaigns') x where (x->>'campaign_id')::bigint = current_setting('t.a')::bigint));
select pg_temp.ok('impressions on A today are far more than the reach (events ≠ people)',
  (select (x->>'impressions')::int > 40 and (x->>'reach')::int = 4 from jsonb_array_elements((current_setting('t.rep')::jsonb)->'campaigns') x where (x->>'campaign_id')::bigint = current_setting('t.a')::bigint));
select pg_temp.ok('the internal campaign was seen by one account → reach 1', (select (x->>'reach')::int = 1 from jsonb_array_elements((current_setting('t.rep')::jsonb)->'campaigns') x where (x->>'campaign_id')::bigint = current_setting('t.i')::bigint));
select pg_temp.ok('reach estimate: empty sketch is 0', ad_reach_estimate(repeat('0', 16384)::bit(16384)) = 0);
select pg_temp.ok('reach estimate: saturated sketch is NULL, not a wrong number', ad_reach_estimate(repeat('1', 16384)::bit(16384)) is null);
select pg_temp.ok('reach estimate: a nearly full sketch (≥ 14000 bits set) is reported as saturated, not as a noisy number', ad_reach_estimate(lpad('', 14000, '1')::bit(14000) || repeat('0', 2384)::bit(2384)) is null and ad_reach_estimate(lpad('', 13999, '1')::bit(13999) || repeat('0', 2385)::bit(2385)) is not null);
select pg_temp.ok('reach estimate: NULL stays NULL', ad_reach_estimate(null) is null);
do $$ declare n int; sk bit(16384); h bytea; i int; est bigint; ok boolean := true; msg text := ''; begin
  foreach n in array array[1, 10, 100, 500, 2000, 8000] loop
    sk := repeat('0', 16384)::bit(16384);
    for i in 1..n loop h := sha256(convert_to('synthetic-' || i, 'utf8')); sk := set_bit(sk, (get_byte(h, 0) * 256 + get_byte(h, 1)) % 16384, 1)::bit(16384); end loop;
    est := ad_reach_estimate(sk);
    if abs(est - n) > greatest(1, n * 0.03) then ok := false; msg := msg || format(' n=%s est=%s', n, est); end if;
  end loop;
  raise notice '%', case when ok then 'PASS reach estimate within 3% for 1..8000 synthetic accounts' else 'FAIL reach estimate drift:' || msg end;
end $$;
select pg_temp.ok('union of daily sketches does not double-count an account seen on two days', (
  select ad_reach_estimate(bit_or(s)) = 2 from (values (set_bit(repeat('0',16384)::bit(16384), 5, 1)), (set_bit(set_bit(repeat('0',16384)::bit(16384), 5, 1), 9, 1))) v(s)));

-- ===== privacy of the stored shape =====
select pg_temp.ok('ad_reach: campaign, day, sketch only', (select array_agg(column_name::text order by column_name) = array['campaign_id','day','sketch'] from information_schema.columns where table_schema = 'public' and table_name = 'ad_reach'));
select pg_temp.ok('ad_event_seen: campaign, hash, kind, time only', (select array_agg(column_name::text order by column_name) = array['campaign_id','kind','seen_at','view_hash'] from information_schema.columns where table_schema = 'public' and table_name = 'ad_event_seen'));
select pg_temp.ok('no advertising table has an account / user / email / order / product column', (select not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('ad_stats','ad_reach','ad_event_seen','ad_rate')
  and column_name ~* '(user|account|email|phone|order|product|customer|supplier|store|ip|agent|token|fingerprint)')));
select pg_temp.ok('the stored view hash is not the raw token and not unsalted', (select count(*) > 0 and not exists (select 1 from ad_event_seen where view_hash in (sha256(convert_to(repeat('a', 32), 'utf8')), decode(repeat('aa', 16), 'hex'))) from ad_event_seen));
select pg_temp.ok('rate rows carry a salted hash, not the account id', (select count(*) > 0 and not exists (select 1 from ad_rate where key_hash = sha256(convert_to('e0000000-0000-0000-0000-000000000001', 'utf8')) or key_hash = decode(replace('e0000000-0000-0000-0000-000000000001', '-', ''), 'hex')) from ad_rate));
select pg_temp.ok('analytics function bodies never touch business data', (select not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  and p.proname in ('ad_track','ad_count','ad_report_rows','admin_ad_report','admin_ad_daily','admin_ad_export','ad_reach_estimate','ad_ratio','ad_csv','purge_ad_analytics','ad_delivery_status','ad_check_range','ad_today')
  and p.prosrc ~* '(orders|order_items|products|stock|supplier|revenue|profit|marketplace|kaspi|buyer|customer|inventory|purchase|pricelist|credential|api_key|apikey|stores|feed)')));
select pg_temp.ok('the client endpoint takes exactly campaign, event and view token', (select pg_get_function_identity_arguments(p.oid) = 'p_campaign bigint, p_event text, p_view text' from pg_proc p where p.proname = 'ad_track'));
select pg_temp.ok('the old unvalidated counter endpoint is gone', not exists (select 1 from pg_proc where proname = 'ad_record'));

-- ===== reports by date range =====
insert into ad_stats (campaign_id, day, impressions, viewable_impressions, clicks, rejected) values
  (current_setting('t.a')::bigint, (now() at time zone 'utc')::date - 5, 1000, 600, 30, 2),
  (current_setting('t.a')::bigint, (now() at time zone 'utc')::date - 4,  500, 300, 20, 0),
  (current_setting('t.a')::bigint, (now() at time zone 'utc')::date - 3,  500, 200, 10, 0),
  (current_setting('t.a')::bigint, (now() at time zone 'utc')::date - 1,  200, 100,  0, 0),
  (current_setting('t.i')::bigint, (now() at time zone 'utc')::date - 4,  100,  50,  0, 0),
  (current_setting('t.d')::bigint, (now() at time zone 'utc')::date - 4,   10,   5,  1, 0),
  (current_setting('t.e')::bigint, (now() at time zone 'utc')::date - 4,    1,   0,  0, 0),
  (current_setting('t.f')::bigint, (now() at time zone 'utc')::date - 4,   20,  10,  2, 0),
  (current_setting('t.g')::bigint, (now() at time zone 'utc')::date - 4,    3,   1,  0, 0);
set role authenticated; select pg_temp.u(9);
select set_config('t.r', admin_ad_report((now() at time zone 'utc')::date - 5, (now() at time zone 'utc')::date - 3, current_setting('t.a')::bigint)::text, false) is not null;
reset role;
create or replace function pg_temp.rw(j jsonb, id bigint) returns jsonb language sql as $$ select x from jsonb_array_elements(j->'campaigns') x where (x->>'campaign_id')::bigint = id $$;
select pg_temp.ok('range filter: only the 3 selected days are summed (2000 impressions, 1100 viewable, 60 clicks)',
  (select (r->>'impressions')::int = 2000 and (r->>'viewable_impressions')::int = 1100 and (r->>'clicks')::int = 60 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('CTR = clicks / impressions = 0.03', (select (r->>'ctr')::numeric = 0.03 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('viewable rate = 1100 / 2000 = 0.55', (select (r->>'viewable_rate')::numeric = 0.55 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('viewable CTR = 60 / 1100 = 0.054545', (select (r->>'viewable_ctr')::numeric = 0.054545 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('fee 31000 over 31 flight days, 3 days in range → allocated cost 3000.00', (select (r->>'allocated_cost')::numeric = 3000 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('effective CPM = 3000 / 2000 × 1000 = 1500.00', (select (r->>'ecpm')::numeric = 1500 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('viewable CPM = 3000 × 1000 / 1100 = 2727.27', (select (r->>'vcpm')::numeric = 2727.27 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('effective CPC = 3000 / 60 = 50.00', (select (r->>'ecpc')::numeric = 50 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('rejected events are reported separately', (select (r->>'rejected_events')::int = 2 from (select pg_temp.rw(current_setting('t.r')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('report echoes the range and the UTC day rule', (select (current_setting('t.r')::jsonb->>'timezone') = 'UTC' and (current_setting('t.r')::jsonb->>'from')::date = (now() at time zone 'utc')::date - 5 from (select 1) x));
set role authenticated; select pg_temp.u(9);
select set_config('t.r2', admin_ad_report((now() at time zone 'utc')::date - 8, (now() at time zone 'utc')::date - 1)::text, false) is not null;
select set_config('t.r3', admin_ad_report((now() at time zone 'utc')::date - 5, (now() at time zone 'utc')::date - 5, current_setting('t.a')::bigint)::text, false) is not null;
reset role;
select pg_temp.ok('a wider range includes the other days (1000+500+500+200 = 2200)', (select (r->>'impressions')::int = 2200 from (select pg_temp.rw(current_setting('t.r2')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('a one-day range works (day -5: 1000 impressions, CTR 0.03)', (select (r->>'impressions')::int = 1000 and (r->>'ctr')::numeric = 0.03 from (select pg_temp.rw(current_setting('t.r3')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('one-day cost = 1000.00', (select (r->>'allocated_cost')::numeric = 1000 from (select pg_temp.rw(current_setting('t.r3')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('the campaign filter returns one campaign only', (select jsonb_array_length(current_setting('t.r')::jsonb->'campaigns') = 1 from (select 1) x));
select pg_temp.ok('totals are the sums over campaigns', (select (current_setting('t.r2')::jsonb->'totals'->>'impressions')::bigint = (select sum((x->>'impressions')::bigint) from jsonb_array_elements(current_setting('t.r2')::jsonb->'campaigns') x)));
select pg_temp.ok('totals: reach is not claimed (cannot be de-duplicated across campaigns)', (select (current_setting('t.r2')::jsonb->'totals') ? 'reach' and (current_setting('t.r2')::jsonb->'totals'->'reach') = 'null'::jsonb from (select 1) x));
select pg_temp.ok('totals: cost ratios use only priced campaigns (unpriced traffic does not dilute eCPM)', (select (t->>'ecpm')::numeric = round((t->>'allocated_cost')::numeric * 1000 / (t->>'priced_impressions')::numeric, 2) and (t->>'priced_impressions')::bigint < (t->>'impressions')::bigint from (select current_setting('t.r2')::jsonb->'totals' t) x));
select pg_temp.ok('totals CTR is computed from the totals, not averaged', (select (t->>'ctr')::numeric = round((t->>'clicks')::numeric / (t->>'impressions')::numeric, 6) from (select current_setting('t.r2')::jsonb->'totals' t) x));

-- zero denominators: undefined is NULL, never 0, never an error
set role authenticated; select pg_temp.u(9);
select set_config('t.z', admin_ad_report((now() at time zone 'utc')::date - 8, (now() at time zone 'utc')::date - 6, current_setting('t.a')::bigint)::text, false) is not null;
select set_config('t.zi', admin_ad_report((now() at time zone 'utc')::date - 4, (now() at time zone 'utc')::date - 4, current_setting('t.i')::bigint)::text, false) is not null;
select set_config('t.zc', admin_ad_report((now() at time zone 'utc')::date - 1, (now() at time zone 'utc')::date - 1, current_setting('t.a')::bigint)::text, false) is not null;
reset role;
select pg_temp.ok('no events in range: counters are 0 and every ratio is NULL', (select (r->>'impressions')::int = 0 and r->'ctr' = 'null'::jsonb and r->'viewable_rate' = 'null'::jsonb and r->'viewable_ctr' = 'null'::jsonb and r->'ecpm' = 'null'::jsonb and r->'vcpm' = 'null'::jsonb and r->'ecpc' = 'null'::jsonb from (select pg_temp.rw(current_setting('t.z')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('no events in range: the allocated cost is still known (fee is for the flight)', (select (r->>'allocated_cost')::numeric = 3000 from (select pg_temp.rw(current_setting('t.z')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('impressions but no clicks: CTR is 0, CPC is NULL', (select (r->>'ctr')::numeric = 0 and r->'ecpc' = 'null'::jsonb and (r->>'ecpm')::numeric = 5000 from (select pg_temp.rw(current_setting('t.zc')::jsonb, current_setting('t.a')::bigint) r) x));
select pg_temp.ok('no fee on a campaign: CPM, vCPM and CPC are NULL, CTR is not', (select r->'ecpm' = 'null'::jsonb and r->'ecpc' = 'null'::jsonb and r->'allocated_cost' = 'null'::jsonb and (r->>'ctr')::numeric = 0 from (select pg_temp.rw(current_setting('t.zi')::jsonb, current_setting('t.i')::bigint) r) x));
set role authenticated; select pg_temp.u(9);
select pg_temp.ok('empty report is valid: no campaigns, totals 0, ratios NULL', (select jsonb_array_length(t->'campaigns') = 0 and (t->'totals'->>'impressions')::int = 0 and t->'totals'->'ctr' = 'null'::jsonb and t->'totals'->'ecpm' = 'null'::jsonb
  from (select admin_ad_report('2001-01-01', '2001-01-02') t) x));
reset role;
select pg_temp.ok('ad_ratio: zero or NULL denominator → NULL', ad_ratio(5, 0) is null and ad_ratio(5, null) is null and ad_ratio(null, 5) is null and ad_ratio(0, 5) = 0 and ad_ratio(1, 3) = 0.333333 and ad_ratio(1, 3, 2) = 0.33);

-- invalid ranges
set role authenticated; select pg_temp.u(9);
select pg_temp.raises('report: from after to is refused', $$select admin_ad_report('2026-02-02', '2026-02-01')$$, 'invalid_range');
select pg_temp.raises('report: more than 366 days is refused', $$select admin_ad_report('2025-01-01', '2026-06-01')$$, 'invalid_range');
select pg_temp.ok('report: default range is the last 30 days', (select (admin_ad_report()->>'to')::date - (admin_ad_report()->>'from')::date = 29));
select pg_temp.ok('report: exactly 366 days is allowed', admin_ad_report('2025-12-31', '2026-12-31') is not null);
select pg_temp.raises('daily: bad range refused', $$select admin_ad_daily('2026-02-02', '2026-02-01')$$, 'invalid_range');
reset role;

-- ===== delivery status =====
set role authenticated; select pg_temp.u(9);
select set_config('t.s', admin_ad_report((now() at time zone 'utc')::date - 8, (now() at time zone 'utc')::date)::text, false) is not null;
reset role;
select pg_temp.ok('delivery: active and in window → delivering', (select pg_temp.rw(current_setting('t.s')::jsonb, current_setting('t.a')::bigint)->>'delivery_status' = 'delivering'));
select pg_temp.ok('delivery: suspended', (select pg_temp.rw(current_setting('t.s')::jsonb, current_setting('t.d')::bigint)->>'delivery_status' = 'suspended'));
select pg_temp.ok('delivery: active but starts later → scheduled', (select pg_temp.rw(current_setting('t.s')::jsonb, current_setting('t.e')::bigint)->>'delivery_status' = 'scheduled'));
select pg_temp.ok('delivery: ended early → completed', (select pg_temp.rw(current_setting('t.s')::jsonb, current_setting('t.f')::bigint)->>'delivery_status' = 'completed'));
select pg_temp.ok('delivery: never activated → draft', (select pg_temp.rw(current_setting('t.s')::jsonb, current_setting('t.g')::bigint)->>'delivery_status' = 'draft'));
update ad_config set ads_enabled = false;
set role authenticated; select pg_temp.u(9);
select pg_temp.ok('delivery: kill switch off → system_off (an active campaign is not delivering)', (select (x->>'delivery_status') = 'system_off' from jsonb_array_elements(admin_ad_report(null, null, current_setting('t.a')::bigint)->'campaigns') x));
reset role;
update ad_config set ads_enabled = true;
alter table ad_campaigns disable trigger ad_campaigns_guard;
update ad_campaigns set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 days' where id = current_setting('t.a')::bigint;
alter table ad_campaigns enable trigger ad_campaigns_guard;
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('events for a campaign past its end are not counted', not ad_track(current_setting('t.a')::bigint, 'impression', repeat('5', 32)));
select pg_temp.u(9);
select pg_temp.ok('delivery: past its end date → completed', (select (x->>'delivery_status') = 'completed' from jsonb_array_elements(admin_ad_report(null, null, current_setting('t.a')::bigint)->'campaigns') x));
reset role;
alter table ad_campaigns disable trigger ad_campaigns_guard;
update ad_campaigns set status = 'active', ends_at = now() + interval '10 days' where id = current_setting('t.a')::bigint;
alter table ad_campaigns enable trigger ad_campaigns_guard;

-- ===== CSV export =====
set role authenticated; select pg_temp.u(9);
select set_config('t.csv', admin_ad_export((now() at time zone 'utc')::date - 8, (now() at time zone 'utc')::date, null, 'summary'), false) is not null;
select set_config('t.csvd', admin_ad_export((now() at time zone 'utc')::date - 8, (now() at time zone 'utc')::date, current_setting('t.a')::bigint, 'daily'), false) is not null;
reset role;
select pg_temp.ok('summary CSV: header + one line per campaign', (select array_length(regexp_split_to_array(current_setting('t.csv'), E'\r\n'), 1) = 1 + (select count(*) from jsonb_array_elements(current_setting('t.s')::jsonb->'campaigns'))));
select pg_temp.ok('summary CSV: header lists the metric columns', (select split_part(current_setting('t.csv'), E'\r\n', 1) like 'campaign_id,sponsor,%,impressions,viewable_impressions,clicks,reach_estimate,ctr,viewable_rate,viewable_ctr,fee_kzt,allocated_cost_kzt,ecpm_kzt,vcpm_kzt,ecpc_kzt,rejected_events'));
select pg_temp.ok('summary CSV: a quote and comma in a sponsor name is escaped', current_setting('t.csv') like '%"Trip, ""Ltd"""%');
select pg_temp.ok('summary CSV: a spreadsheet formula in a sponsor name is defused', current_setting('t.csv') like '%"''=HYPERLINK(1)"%' and current_setting('t.csv') not like '%,"=HYPERLINK%');
select pg_temp.ok('summary CSV: undefined ratios are empty cells, not 0', (select bool_or(l ~ ',,') from unnest(regexp_split_to_array(current_setting('t.csv'), E'\r\n')) l));
select pg_temp.ok('summary CSV: every line has the same number of columns (21), quoted commas excluded', (select count(distinct length(regexp_replace(regexp_replace(l, '"([^"]|"")*"', 'x', 'g'), '[^,]', '', 'g'))) = 1 and min(length(regexp_replace(regexp_replace(l, '"([^"]|"")*"', 'x', 'g'), '[^,]', '', 'g'))) = 20 from unnest(regexp_split_to_array(current_setting('t.csv'), E'\r\n')) l where l <> ''));
select pg_temp.ok('daily CSV: header and day rows for campaign A only', (select split_part(current_setting('t.csvd'), E'\r\n', 1) = 'day_utc,campaign_id,sponsor,impressions,viewable_impressions,clicks,daily_reach_estimate,ctr,viewable_rate,rejected_events'
  and array_length(regexp_split_to_array(current_setting('t.csvd'), E'\r\n'), 1) = 1 + (select count(*) from ad_stats where campaign_id = current_setting('t.a')::bigint and day between (now() at time zone 'utc')::date - 8 and (now() at time zone 'utc')::date)));
select pg_temp.ok('daily CSV: today''s row carries the day reach (4 accounts)', (select bool_or(l like (now() at time zone 'utc')::date || ',' || current_setting('t.a') || ',%' and split_part(l, ',', 7) = '4') from unnest(regexp_split_to_array(current_setting('t.csvd'), E'\r\n')) l));
select pg_temp.ok('csv helper: NULL → empty, quotes doubled, leading = + - @ defused', ad_csv(null) = '' and ad_csv('a"b') = '"a""b"' and ad_csv('=1+1') = '"''=1+1"' and ad_csv('+1') = '"''+1"' and ad_csv('-1') = '"''-1"' and ad_csv('@x') = '"''@x"' and ad_csv('ok') = '"ok"');
set role authenticated; select pg_temp.u(9);
select pg_temp.raises('export: unknown kind refused', $$select admin_ad_export(null, null, null, 'raw')$$, 'invalid_kind');
select pg_temp.raises('export: bad range refused', $$select admin_ad_export('2026-02-02', '2026-02-01')$$, 'invalid_range');
reset role;

-- ===== retention =====
insert into ad_event_seen (campaign_id, view_hash, kind, seen_at) values (current_setting('t.a')::bigint, decode('00', 'hex'), 'impression', now() - interval '49 hours'), (current_setting('t.a')::bigint, decode('01', 'hex'), 'impression', now() - interval '47 hours');
insert into ad_rate (campaign_id, bucket, key_hash) values (current_setting('t.a')::bigint, now() - interval '4 hours', decode('00', 'hex')), (current_setting('t.a')::bigint, date_trunc('hour', now()) + interval '1 second', decode('01', 'hex'));
create temp table purged as select purge_ad_analytics() n;
select pg_temp.ok('purge removes dedup rows older than 48 h and rate rows older than 3 h only', (select n >= 2 from purged)
  and not exists (select 1 from ad_event_seen where view_hash = decode('00', 'hex')) and exists (select 1 from ad_event_seen where view_hash = decode('01', 'hex'))
  and not exists (select 1 from ad_rate where key_hash = decode('00', 'hex')) and exists (select 1 from ad_rate where key_hash = decode('01', 'hex')));
set role service_role; select pg_temp.ok('service_role may run the purge', purge_ad_analytics() >= 0); reset role;
select pg_temp.ok('permanent aggregates survive the purge', (select count(*) > 0 from ad_stats) and (select count(*) > 0 from ad_reach));

-- ===== failure isolation =====
alter table ad_event_seen rename to ad_event_seen_x;
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('broken analytics store: ad_track answers false, no exception', not ad_track(current_setting('t.a')::bigint, 'impression', repeat('8', 32)));
select pg_temp.ok('broken analytics store: ads are still served', (select jsonb_array_length(get_ads()->'ads') >= 1));
select pg_temp.ok('broken analytics store: price-list feed (business function) still works', (select ensure_price_feed('shop-an1')->>'feed_id' is not null));
select pg_temp.ok('broken analytics store: licence and entitlements still work', get_license(1) is not null and get_entitlements()->>'status' = 'free');
reset role;
alter table ad_event_seen_x rename to ad_event_seen;
alter table ad_reach rename to ad_reach_x;
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('broken reach store: the event is refused as a whole (no half-counted impression), no exception', not ad_track(current_setting('t.a')::bigint, 'impression', repeat('9', 32)));
reset role;
alter table ad_reach_x rename to ad_reach;
select pg_temp.ok('the half-counted attempt left no impression behind', not exists (select 1 from ad_event_seen where kind = 'impression' and seen_at > now() - interval '1 minute' and view_hash = sha256(convert_to('test-salt:v:' || current_setting('t.a') || ':' || repeat('9', 32), 'utf8'))));
set role authenticated; select pg_temp.u(1);
select pg_temp.ok('analytics works again after the repair', ad_track(current_setting('t.a')::bigint, 'impression', repeat('9', 32)));
reset role;

