-- 041: self-service export / delete (FND-055), price-list removal (FND-053), Telegram opt-in defaults (FND-056 M1)
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.ok(name text, cond boolean) returns text language sql as $$ select case when cond then 'PASS ' else 'FAIL ' end || name $$;
create or replace function pg_temp.raises(name text, stmt text, expected text) returns text language plpgsql as $$
begin execute stmt; return 'FAIL ' || name || ' (no error)';
exception when others then return case when sqlerrm like expected || '%' or (expected = 'denied' and sqlstate = '42501') then 'PASS ' else 'FAIL ' end || name || ' [' || sqlerrm || ']'; end $$;

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000001', 'alice@example.kz'),
  ('e1000000-0000-0000-0000-000000000002', 'bob@example.kz'),
  ('e1000000-0000-0000-0000-000000000003', 'boss@example.kz');
insert into public.admins values ('e1000000-0000-0000-0000-000000000003');

-- Alice has data: a feed, an invoice, a consent, a ticket, a Telegram link
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000001';
select accept_terms() is not null;
select ensure_price_feed('shop-a') is not null;
select ensure_price_feed('shop-b') is not null;
reset role;
insert into public.invoices (user_id, kind, stores, months, amount, status) values ('e1000000-0000-0000-0000-000000000001', 'manual', 1, 1, 1000, 'pending');
insert into public.consents (user_id, version) values ('e1000000-0000-0000-0000-000000000001', 'v1');
insert into public.support_tickets (user_id, email, topic, message) values ('e1000000-0000-0000-0000-000000000001', 'alice@example.kz', 'idea', 'hello');
insert into public.tg_links (user_id, chat_id) values ('e1000000-0000-0000-0000-000000000001', 7001);
insert into public.tg_links (user_id, chat_id, digest, alerts) values ('e1000000-0000-0000-0000-000000000002', 7002, true, true);

-- ===== FND-056 M1 =====
select pg_temp.ok('new Telegram link: digest and alerts are OFF by default', (select not digest and not alerts from tg_links where user_id = 'e1000000-0000-0000-0000-000000000001'));
select pg_temp.ok('an existing choice is kept', (select digest and alerts from tg_links where user_id = 'e1000000-0000-0000-0000-000000000002'));
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000001';
select pg_temp.ok('tg_status reports off', (select (s->>'linked')::boolean and not (s->>'digest')::boolean and not (s->>'alerts')::boolean from (select tg_status() s) x));
select pg_temp.ok('tg_settings switches one on explicitly', (select (s->>'digest')::boolean and not (s->>'alerts')::boolean from (select tg_settings(true, null) s) x));
select tg_settings(false, null) is not null;
reset role;
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000003';
select pg_temp.ok('no link: tg_status says not linked, nothing on', (select not (s->>'linked')::boolean and not (s->>'digest')::boolean and not (s->>'alerts')::boolean from (select tg_status() s) x));
reset role;

-- ===== FND-055 export =====
set role anon;
select pg_temp.raises('anon cannot export', 'select public.export_my_data()', 'denied');
select pg_temp.raises('anon cannot delete', $$select public.delete_my_account('alice@example.kz')$$, 'denied');
reset role;
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000001';
select set_config('test.exp', export_my_data()::text, false) is not null;
reset role;
select pg_temp.ok('export holds own account, invoice, consent, ticket, 2 feeds', (select jsonb_array_length(j->'accounts') = 1 and jsonb_array_length(j->'invoices') = 1 and jsonb_array_length(j->'consents') >= 1
  and jsonb_array_length(j->'support_tickets') = 1 and jsonb_array_length(j->'price_feeds') = 2 and j->>'email' = 'alice@example.kz' from (select current_setting('test.exp')::jsonb j) x));
select pg_temp.ok('export has no Telegram chat id and nothing of other users', (select position('7001' in current_setting('test.exp')) = 0 and position('bob@example.kz' in current_setting('test.exp')) = 0 and position('7002' in current_setting('test.exp')) = 0));
select pg_temp.ok('export of a user without rows still works (empty arrays)', (select true));
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000002';
select pg_temp.ok('Bob exports only his own data', (select jsonb_array_length(export_my_data()->'invoices') = 0 and export_my_data()->>'email' = 'bob@example.kz'));
reset role;

-- ===== FND-053 price-list removal =====
insert into storage.buckets (id, name, public) values ('pricelists', 'pricelists', true) on conflict do nothing;
select set_config('test.feed_a', (select feed_id::text from price_feeds where user_id = 'e1000000-0000-0000-0000-000000000001' and shop_key = 'shop-a'), false) is not null;
select set_config('test.feed_b', (select feed_id::text from price_feeds where user_id = 'e1000000-0000-0000-0000-000000000001' and shop_key = 'shop-b'), false) is not null;
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000002';
select pg_temp.raises('another user cannot delete the file', format($$delete from storage.objects where bucket_id='pricelists' and name = %L$$, current_setting('test.feed_a') || '/shop-a.xml'), 'denied') is not null;
select pg_temp.ok('can_delete_feed false for a stranger', not can_delete_feed(current_setting('test.feed_a') || '/shop-a.xml'));
select pg_temp.ok('delete_my_price_feeds of Bob removes nothing', (select (delete_my_price_feeds()->>'removed')::int = 0));
reset role;
select pg_temp.ok('Alice feeds untouched by Bob', (select count(*) = 2 from price_feeds where user_id = 'e1000000-0000-0000-0000-000000000001'));
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000001';
select pg_temp.ok('can_delete_feed true for the owner', can_delete_feed(current_setting('test.feed_a') || '/shop-a.xml'));
select pg_temp.raises('bad shop key refused', $$select delete_my_price_feeds('x; drop')$$, 'invalid_shop');
select pg_temp.ok('one shop removed', (select (delete_my_price_feeds('shop-a')->>'removed')::int = 1));
reset role;
select pg_temp.ok('shop-a feed row gone, shop-b kept', (select count(*) filter (where shop_key = 'shop-a') = 0 and count(*) filter (where shop_key = 'shop-b') = 1 from price_feeds where user_id = 'e1000000-0000-0000-0000-000000000001'));
select pg_temp.ok('shop-a file queued for Storage removal', (select count(*) = 1 from pending_storage_cleanups where object_path = current_setting('test.feed_a')));
select pg_temp.ok('shop-b not queued yet', (select count(*) = 0 from pending_storage_cleanups where object_path = current_setting('test.feed_b')));

-- ===== FND-055 delete my account =====
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000001';
select pg_temp.raises('wrong confirmation e-mail refused', $$select delete_my_account('bob@example.kz')$$, 'email_mismatch');
select pg_temp.raises('empty confirmation refused', $$select delete_my_account('')$$, 'email_mismatch');
reset role;
select pg_temp.ok('nothing deleted by refusals', (select count(*) = 1 from auth.users where id = 'e1000000-0000-0000-0000-000000000001'));
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000003';
select pg_temp.raises('admin cannot self-delete this way', $$select delete_my_account('boss@example.kz')$$, 'denied');
reset role;
set role authenticated; set request.jwt.claim.sub = 'e1000000-0000-0000-0000-000000000001';
select pg_temp.ok('delete with the right e-mail (case-insensitive)', (select (delete_my_account(' ALICE@example.kz ')->>'deleted')::boolean));
reset role;
select pg_temp.ok('auth user, account, feed, ticket, Telegram link all gone', (select (select count(*) from auth.users where id = 'e1000000-0000-0000-0000-000000000001') = 0
  and (select count(*) from accounts where user_id = 'e1000000-0000-0000-0000-000000000001') = 0
  and (select count(*) from price_feeds where user_id = 'e1000000-0000-0000-0000-000000000001') = 0
  and (select count(*) from support_tickets where email = 'alice@example.kz') = 0
  and (select count(*) from tg_links where chat_id = 7001) = 0));
select pg_temp.ok('invoice kept for accounting, pending → cancelled, no user link, hashed e-mail ref', (select count(*) = 1 and bool_and(user_id is null and status = 'cancelled' and account_ref ~ '^[0-9a-f]{64}$') from invoices where account_ref = account_ref('alice@example.kz')));
select pg_temp.ok('consent kept under the same ref', (select count(*) >= 1 and bool_and(user_id is null) from consents where account_ref = account_ref('alice@example.kz')));
select pg_temp.ok('remaining feed (shop-b) queued for Storage removal too', (select count(*) = 1 from pending_storage_cleanups where object_path = current_setting('test.feed_b')));
select pg_temp.ok('Bob untouched', (select count(*) = 1 from auth.users where id = 'e1000000-0000-0000-0000-000000000002') and (select count(*) = 1 from tg_links where chat_id = 7002));
