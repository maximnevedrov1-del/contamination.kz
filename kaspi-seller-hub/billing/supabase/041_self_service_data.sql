-- 041_self_service_data.sql  (after 040_referral_attribution.sql; then grants.sql)
-- Task 14 remediation. NOT applied to any real database (FND-029). Safe to run again.
--
--  FND-055  the seller can export and delete their own data without an admin:
--           export_my_data()            → jsonb with the caller's own rows (no tokens, no other users' data)
--           delete_my_account(email)    → same effect as admin_delete_account for the caller: pending invoices
--                                         cancelled, invoices/consents kept under account_ref (SHA-256 of the email),
--                                         everything else cascades; price-list files queued for removal. Admins are refused.
--  FND-053  the public price-list file can be removed by its owner:
--           delete_my_price_feeds(shop)  → drops the feed row (the old URL stops being the store's feed; a new
--                                         random id is issued on the next upload) and queues the Storage files for
--                                         removal (pending_storage_cleanups). The owner may also delete the file
--                                         through the Storage API at any time (policy no longer needs a live
--                                         subscription).
--  FND-056 M1  Telegram digest (revenue/order counts) and deadline alerts (order number, shop, minutes) are
--           OFF for a new link until the seller switches them on. Existing links keep their current choice.
begin;

-- ---------- FND-056 M1: opt-in defaults ----------
alter table public.tg_links alter column digest set default false;
alter table public.tg_links alter column alerts set default false;

create or replace function public.tg_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('linked', l.user_id is not null and l.blocked_at is null, 'blocked', l.blocked_at is not null,
                            'name', l.tg_name, 'digest', coalesce(l.digest, false), 'alerts', coalesce(l.alerts, false),
                            'bot', (select bot_username from public.billing_config where id = 1))
  from (select 1) x left join public.tg_links l on l.user_id = auth.uid();
$$;

-- ---------- FND-053: owner may delete the price-list file at any time ----------
create or replace function public.can_delete_feed(p_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(coalesce(p_name, ''), '/');
begin
  if array_length(parts, 1) <> 2 or parts[1] !~ '^[0-9a-f-]{36}$' then return false; end if;
  return exists (select 1 from public.price_feeds f where f.feed_id = parts[1]::uuid and f.user_id = auth.uid());
end $$;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    drop policy if exists "pricelists delete own" on storage.objects;
    create policy "pricelists delete own" on storage.objects for delete to authenticated
      using (bucket_id = 'pricelists' and public.can_delete_feed(name));
  end if;
end $$;

create or replace function public.delete_my_price_feeds(p_shop_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); gone jsonb;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_shop_key is not null and p_shop_key !~ '^shop-[a-z0-9]{1,13}$' then raise exception 'invalid_shop' using errcode = '22023'; end if;
  insert into public.pending_storage_cleanups (bucket, object_path)
    select 'pricelists', f.feed_id::text from public.price_feeds f
    where f.user_id = uid and (p_shop_key is null or f.shop_key = p_shop_key)
    on conflict (bucket, object_path) do nothing;
  with d as (delete from public.price_feeds f where f.user_id = uid and (p_shop_key is null or f.shop_key = p_shop_key) returning f.feed_id)
    select coalesce(jsonb_agg(feed_id), '[]'::jsonb) into gone from d;
  return jsonb_build_object('removed', jsonb_array_length(gone), 'feed_ids', gone);
end $$;

-- ---------- FND-055: export ----------
create or replace function public.export_my_data()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); em text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select email into em from auth.users where id = uid;
  return jsonb_build_object(
    'exported_at', now(),
    'user_id', uid,
    'email', em,
    'accounts',  (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.accounts t where t.user_id = uid),
    'invoices',  (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.invoices t where t.user_id = uid),
    'consents',  (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.consents t where t.user_id = uid),
    'price_feeds', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.price_feeds t where t.user_id = uid),
    'support_tickets', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.support_tickets t where t.user_id = uid),
    'feedback',  (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.feedback t where t.user_id = uid),
    'cancellations', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.cancellations t where t.user_id = uid),
    'usage_daily', (select coalesce(jsonb_agg(to_jsonb(t) order by t.day), '[]') from public.usage_daily t where t.user_id = uid),
    'user_progress', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.user_progress t where t.user_id = uid),
    'funnel_events', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.funnel_events t where t.user_id = uid),
    'ux_events', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.ux_events t where t.user_id = uid),
    'client_errors', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.client_errors t where t.user_id = uid),
    'telegram_link', (select coalesce(jsonb_agg(to_jsonb(t) - 'chat_id'), '[]') from public.tg_links t where t.user_id = uid),
    'team_members', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.team_members t where t.owner_id = uid),
    'referral_events', (select coalesce(jsonb_agg(jsonb_build_object('role', case when t.sponsor_id = uid then 'sponsor' else 'referee' end,
                          'status', t.status, 'attributed_at', t.attributed_at, 'rewarded_at', t.rewarded_at, 'reward_days', t.reward_days)), '[]')
                        from public.referral_events t where t.sponsor_id = uid or t.referee_id = uid),
    'support_contributions', (select coalesce(jsonb_agg(to_jsonb(t) - 'recorded_by' order by t.id), '[]') from public.support_contributions t where t.account_id = uid)
  );
end $$;

-- ---------- FND-055: delete my own account ----------
create or replace function public.delete_my_account(p_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); em text; ref text; n_inv int; n_cons int; n_feeds int;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if exists (select 1 from public.admins where user_id = uid) then raise exception 'cannot_delete_admin' using errcode = '42501'; end if;
  select email into em from auth.users where id = uid for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if em is null or lower(btrim(coalesce(p_email, ''))) is distinct from lower(btrim(em)) then
    raise exception 'email_mismatch' using errcode = '22023';
  end if;
  ref := public.account_ref(em);
  update public.invoices set status = 'cancelled', admin_note = 'account deleted by the owner' where user_id = uid and status = 'pending';
  update public.invoices set account_ref = ref where user_id = uid;
  get diagnostics n_inv = row_count;
  update public.consents set account_ref = ref where user_id = uid;
  get diagnostics n_cons = row_count;
  insert into public.pending_storage_cleanups (bucket, object_path)
    select 'pricelists', f.feed_id::text from public.price_feeds f where f.user_id = uid
    on conflict (bucket, object_path) do nothing;
  get diagnostics n_feeds = row_count;
  delete from auth.users where id = uid;   -- cascades to accounts, tickets, usage, Telegram link…
  return jsonb_build_object('deleted', true, 'invoices_kept', n_inv, 'consents_kept', n_cons, 'price_feeds_queued', n_feeds);
end $$;

-- ---------- who may call what ----------
revoke execute on function public.can_delete_feed(text), public.delete_my_price_feeds(text), public.export_my_data(), public.delete_my_account(text) from public, anon;
grant execute on function public.can_delete_feed(text), public.delete_my_price_feeds(text), public.export_my_data(), public.delete_my_account(text) to authenticated;

commit;
