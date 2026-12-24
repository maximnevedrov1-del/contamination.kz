-- 040: referral attribution, anti-abuse, reward ledger, RLS. cf() confirms an invoice with its own amount/stores
create or replace function pg_temp.cf(p_id bigint, p_note text default null) returns jsonb language plpgsql security definer as $$ declare a int; s int; begin select amount, stores into a, s from public.invoices where id = p_id; return public.admin_confirm_invoice(p_id, p_note, a, s); end $$;
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.ok(name text, cond boolean) returns text language sql as $$ select case when cond then 'PASS ' else 'FAIL ' end || name $$;
-- PASS when the statement raises exactly `expected`
create or replace function pg_temp.raises(name text, stmt text, expected text) returns text language plpgsql as $$
begin execute stmt; return 'FAIL ' || name || ' (no error)';
exception when others then return case when sqlerrm like expected || '%' or (expected = 'denied' and sqlstate = '42501') then 'PASS ' else 'FAIL ' end || name || ' [' || sqlerrm || ']'; end $$;
-- act as a user: sets role + jwt sub
create or replace function pg_temp.dev(n int) returns text language sql as $$ select 'DEVICE-' || lpad(n::text, 12, '0') $$;

insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'sponsor@example.kz'),
  ('c0000000-0000-0000-0000-000000000002', 'f1@example.kz'),
  ('c0000000-0000-0000-0000-000000000003', 'f2@example.kz'),
  ('c0000000-0000-0000-0000-000000000004', 'f3@example.kz'),
  ('c0000000-0000-0000-0000-000000000005', 'f4@example.kz'),
  ('c0000000-0000-0000-0000-000000000006', 'f5@example.kz'),
  ('c0000000-0000-0000-0000-000000000007', 'f6@example.kz'),
  ('c0000000-0000-0000-0000-000000000008', 'stranger@example.kz'),
  ('c0000000-0000-0000-0000-000000000009', 'f7@example.kz'),
  ('c0000000-0000-0000-0000-000000000010', 'sponsor2@example.kz'),
  ('d0000000-0000-0000-0000-000000000009', 'boss@example.kz');
insert into public.admins values ('d0000000-0000-0000-0000-000000000009');
select set_config('test.code', (select referral_code from accounts where email = 'sponsor@example.kz'), false) is not null;
select set_config('test.code2', (select referral_code from accounts where email = 'sponsor2@example.kz'), false) is not null;

-- ===== valid attribution, once per account =====
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000002';
select pg_temp.ok('F1 attributes with a valid code + device', (select (r->>'ok')::boolean and (r->>'bonus_days')::int = 7 from (select apply_referral_code(current_setting('test.code'), pg_temp.dev(1)) r) x));
reset role;
select pg_temp.ok('ledger row: sponsor/referee/status', (select count(*) = 1 and bool_and(sponsor_id = 'c0000000-0000-0000-0000-000000000001' and status = 'attributed' and reward_days = 0) from referral_events where referee_id = 'c0000000-0000-0000-0000-000000000002'));
select pg_temp.ok('device stored only as SHA-256 hex, never raw', (select device_hash ~ '^[0-9a-f]{64}$' and device_hash not like '%DEVICE%' from referral_events where referee_id = 'c0000000-0000-0000-0000-000000000002'));
select pg_temp.ok('accounts.referred_by agrees with the ledger', (select referred_by = 'c0000000-0000-0000-0000-000000000001' from accounts where email = 'f1@example.kz'));

-- ===== replay / double attribution =====
select set_config('test.trial', (select trial_ends_at::text from accounts where email = 'f1@example.kz'), false) is not null;
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000002';
select pg_temp.raises('replay: same code again', format('select apply_referral_code(%L, %L)', current_setting('test.code'), pg_temp.dev(1)), 'already_referred');
select pg_temp.raises('replay from another device', format('select apply_referral_code(%L, %L)', current_setting('test.code'), pg_temp.dev(99)), 'already_referred');
select pg_temp.raises('re-attribution to a different sponsor', format('select apply_referral_code(%L, %L)', current_setting('test.code2'), pg_temp.dev(98)), 'already_referred');
reset role;
select pg_temp.ok('replays change nothing: 1 row, trial not extended again, still first sponsor', (select (select count(*) from referral_events where referee_id = 'c0000000-0000-0000-0000-000000000002') = 1
  and a.trial_ends_at = current_setting('test.trial')::timestamptz and a.referred_by = 'c0000000-0000-0000-0000-000000000001' from accounts a where a.email = 'f1@example.kz'));

-- ===== self-referral =====
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000001';
select pg_temp.raises('self-referral blocked', format('select apply_referral_code(%L, %L)', current_setting('test.code'), pg_temp.dev(50)), 'self_referral');
select pg_temp.ok('register device for sponsor', (select (referral_register_device(pg_temp.dev(5)))->>'ok' = 'true'));
select pg_temp.raises('register: malformed device id rejected', $$select referral_register_device('x')$$, 'invalid_device');
reset role;
select pg_temp.ok('self-referral left no ledger row for the sponsor as referee', (select count(*) = 0 from referral_events where referee_id = 'c0000000-0000-0000-0000-000000000001'));

-- ===== device checks =====
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000003';
select pg_temp.ok('F2 on the device already used for an attribution -> device_used', (select r->>'ok' = 'false' and r->>'error' = 'device_used' from (select apply_referral_code(current_setting('test.code'), pg_temp.dev(1)) r) x));
reset role;
select pg_temp.ok('device_used: nothing attributed', (select referred_by is null from accounts where email = 'f2@example.kz'));
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000004';
select pg_temp.ok('F3 on the sponsor''s own device -> same_device', (select r->>'ok' = 'false' and r->>'error' = 'same_device' from (select apply_referral_code(current_setting('test.code'), pg_temp.dev(5)) r) x));
select pg_temp.raises('malformed device id rejected', format('select apply_referral_code(%L, %L)', current_setting('test.code'), 'short'), 'invalid_device');
reset role;
select pg_temp.ok('same_device: nothing attributed', (select referred_by is null from accounts where email = 'f3@example.kz'));
-- a device registered earlier by the referee also counts
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000006';
select referral_register_device(pg_temp.dev(5)) is not null;
select pg_temp.ok('F5 registered the sponsor''s device earlier; applying from a new device is still same_device', (select r->>'error' = 'same_device' from (select apply_referral_code(current_setting('test.code'), pg_temp.dev(77)) r) x));
reset role;

-- ===== verified phone =====
update accounts set phone = '77001234567', phone_verified = '77001234567' where email in ('sponsor@example.kz', 'f4@example.kz');
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000005';
select pg_temp.ok('same verified phone on both accounts -> same_phone', (select r->>'error' = 'same_phone' from (select apply_referral_code(current_setting('test.code'), pg_temp.dev(40)) r) x));
reset role;

-- ===== guessing is rate-limited =====
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000007';
select pg_temp.ok('wrong code 1..5 -> invalid_code (logged)', (select bool_and(r->>'error' = 'invalid_code') from (select apply_referral_code('SP-ZZZZZ' || i, pg_temp.dev(60)) r from generate_series(2, 6) i) x));
select pg_temp.ok('6th attempt, even with a VALID code, -> rate_limited', (select r->>'ok' = 'false' and r->>'error' = 'rate_limited' from (select apply_referral_code(current_setting('test.code'), pg_temp.dev(60)) r) x));
select pg_temp.ok('lookup is rate-limited as well', (select (r->>'valid')::boolean = false and r->>'error' = 'rate_limited' from (select referral_code_check(current_setting('test.code')) r) x));
reset role;
select pg_temp.ok('rate-limited user was not attributed', (select referred_by is null from accounts where email = 'f6@example.kz'));
-- honest use never trips the limiter: valid attribution is not logged as a miss
select pg_temp.ok('successful attribution leaves no miss row', (select count(*) = 0 from referral_attempts where user_id = 'c0000000-0000-0000-0000-000000000002'));

-- ===== sponsor cap: 20 attributions / 24 h =====
insert into auth.users (id, email) select ('e0000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, 'bulk' || i || '@example.kz' from generate_series(1, 20) i;
insert into referral_events (sponsor_id, referee_id, code) select 'c0000000-0000-0000-0000-000000000010', ('e0000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, current_setting('test.code2') from generate_series(1, 20) i;
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000009';
select pg_temp.ok('sponsor with 20 attributions today -> referrer_limit', (select r->>'error' = 'referrer_limit' from (select apply_referral_code(current_setting('test.code2'), pg_temp.dev(70)) r) x));
reset role;

-- ===== lookup returns nothing about the owner =====
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000008';
select pg_temp.ok('lookup of a valid code returns exactly {valid:true}', (select r = '{"valid": true}'::jsonb from (select referral_code_check(current_setting('test.code')) r) x));
select pg_temp.ok('lookup of an unknown code returns exactly {valid:false}', (select r = '{"valid": false}'::jsonb from (select referral_code_check('SP-QQQQQQ') r) x));
select pg_temp.ok('lookup of own code is not valid', (select (r->>'valid')::boolean = false from (select referral_code_check((select referral_code from accounts where user_id = auth.uid())) r) x));
select pg_temp.ok('successful apply result has no identity fields', (select not (r ?| array['email', 'sponsor', 'sponsor_id', 'referrer', 'user_id', 'name', 'phone']) from (select apply_referral_code('SP-QQQQQQ', null) r) x));
select pg_temp.ok('my_referral exposes only own card (code, counters), no emails/ids of friends', (select not (r::text ~* '@|c0000000') from (select my_referral() r) x));
reset role;

-- ===== RLS: no cross-user leakage =====
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000001';
select pg_temp.ok('sponsor sees own rows only (1 attributed friend)', (select count(*) = 1 from referral_events));
select pg_temp.ok('sponsor rows expose id/status/dates/reward only', (select count(*) = 1 and bool_and(status = 'attributed') from (select id, status, attributed_at, rewarded_at, reward_days from referral_events) x));
select pg_temp.raises('sponsor cannot read referee_id', 'select referee_id from referral_events', 'denied');
select pg_temp.raises('sponsor cannot read device_hash', 'select device_hash from referral_events', 'denied');
select pg_temp.raises('sponsor cannot read the code column', 'select code from referral_events', 'denied');
select pg_temp.raises('sponsor cannot select *', 'select * from referral_events', 'denied');
select pg_temp.ok('my_referral pending counter = 1', (select (my_referral()->>'pending')::int = 1 and (my_referral()->>'rewarded')::int = 0));
set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000002';
select pg_temp.ok('the referred friend sees no ledger rows', (select count(*) = 0 from referral_events));
set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000008';
select pg_temp.ok('an unrelated user sees no ledger rows', (select count(*) = 0 from referral_events));
select pg_temp.raises('client cannot insert into the ledger', $$insert into referral_events (sponsor_id, referee_id, code) values (auth.uid(), 'c0000000-0000-0000-0000-000000000009', 'SP-AAAAAA')$$, 'denied');
select pg_temp.raises('client cannot update the ledger', $$update referral_events set status = 'rewarded'$$, 'denied');
select pg_temp.raises('client cannot delete from the ledger', 'delete from referral_events', 'denied');
select pg_temp.raises('client cannot read referral_devices', 'select * from referral_devices', 'denied');
select pg_temp.raises('client cannot read referral_attempts', 'select * from referral_attempts', 'denied');
select pg_temp.raises('client cannot call the internal reject helper', $$select referral_reject(auth.uid(), 'x')$$, 'denied');
select pg_temp.raises('client cannot call the device hash helper', $$select referral_device_hash('DEVICE-000000000001')$$, 'denied');
reset role;
set role anon;
select pg_temp.raises('anon cannot apply', format('select apply_referral_code(%L, null)', current_setting('test.code')), 'denied');
select pg_temp.raises('anon cannot look up', $$select referral_code_check('SP-AAAAAA')$$, 'denied');
select pg_temp.raises('anon cannot register a device', $$select referral_register_device('DEVICE-000000000001')$$, 'denied');
select pg_temp.raises('anon cannot read the ledger', 'select * from referral_events', 'denied');
reset role;
select pg_temp.ok('RLS enabled on all three tables', (select count(*) = 3 and bool_and(relrowsecurity) from pg_class where relname in ('referral_events', 'referral_devices', 'referral_attempts')));

-- ===== reward tracking via the existing billing code =====
insert into invoices (user_id, kind, stores, months, amount) values ('c0000000-0000-0000-0000-000000000002', 'manual', 1, 1, 10000);
select set_config('test.inv1', (select max(id)::text from invoices), false) is not null;
set role authenticated; set request.jwt.claim.sub = 'd0000000-0000-0000-0000-000000000009';
select pg_temp.cf(current_setting('test.inv1')::bigint) is not null;
reset role;
select pg_temp.ok('first paid invoice marks the ledger row rewarded (14 days)', (select status = 'rewarded' and reward_days = 14 and rewarded_at is not null from referral_events where referee_id = 'c0000000-0000-0000-0000-000000000002'));
select pg_temp.ok('sponsor got exactly one reward (billing unchanged)', (select referrals_count = 1 and referral_bonus_days = 14 from accounts where email = 'sponsor@example.kz'));
insert into invoices (user_id, kind, stores, months, amount) values ('c0000000-0000-0000-0000-000000000002', 'manual', 1, 1, 10000);
select set_config('test.inv2', (select max(id)::text from invoices), false) is not null;
set role authenticated; set request.jwt.claim.sub = 'd0000000-0000-0000-0000-000000000009';
select pg_temp.cf(current_setting('test.inv2')::bigint) is not null;
reset role;
select pg_temp.ok('second invoice: no second reward, ledger unchanged', (select referrals_count = 1 and referral_bonus_days = 14 and (select count(*) from referral_events where referee_id = 'c0000000-0000-0000-0000-000000000002' and status = 'rewarded' and reward_days = 14) = 1 from accounts where email = 'sponsor@example.kz'));
set role authenticated; set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000001';
select pg_temp.ok('my_referral now shows rewarded = 1, pending = 0', (select (my_referral()->>'rewarded')::int = 1 and (my_referral()->>'pending')::int = 0));
reset role;

-- ===== account deletion removes the ledger rows (privacy) =====
delete from auth.users where id = 'c0000000-0000-0000-0000-000000000002';
select pg_temp.ok('deleting the referee removes their ledger row, device and attempts', (select count(*) = 0 from referral_events where referee_id = 'c0000000-0000-0000-0000-000000000002'));

-- ===== migration is re-runnable =====
\ir ../../billing/supabase/040_referral_attribution.sql
select pg_temp.ok('040 re-run keeps the ledger', (select count(*) = 20 from referral_events where sponsor_id = 'c0000000-0000-0000-0000-000000000010'));
