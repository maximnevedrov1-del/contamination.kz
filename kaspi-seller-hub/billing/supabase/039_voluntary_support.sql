-- Seller Hub: voluntary support — Stage 08. Safe to run again. Apply AFTER 038_ad_analytics.sql, then grants.sql.
--
-- A donation is OPTIONAL and unlocks nothing: no function in this file is read by has_access(), store_cap(), ensure_price_feed(),
-- get_license() or any business table, and get_support_state() can never fail a caller (any internal error answers "disabled").
--
-- What the server knows:
--   support_config         kill switch (enabled = false by default), the payment link the owner set, the name shown next to the QR
--   support_contributions  one row per VERIFIED contribution: account, amount, a unique payment reference, how it was verified
-- A contribution becomes "verified" in exactly two ways, neither of which the browser can trigger:
--   (a) admin_support_record(): the owner saw the money arrive (bank / Kaspi statement) and records it by hand;
--   (b) support_contribution_confirmed(): service_role only — for a payment-provider webhook. NO provider adapter is connected yet
--       (see docs/transformation/04 and 08), so today this path has no caller.
-- Nothing here marks a payment as received because a user clicked something.
begin;

create table if not exists public.support_config (
  id            int primary key default 1 check (id = 1),
  enabled       boolean not null default false,
  pay_url       text,          -- the merchant link (opens the Kaspi app on a phone); the QR image shipped in the extension must encode the same address
  merchant_name text check (merchant_name is null or length(merchant_name) <= 80),
  updated_at    timestamptz not null default now()
);
insert into public.support_config (id) values (1) on conflict (id) do nothing;
alter table public.support_config enable row level security;
revoke all on public.support_config from public, anon, authenticated;

create table if not exists public.support_contributions (
  id           bigint generated always as identity primary key,
  account_id   uuid not null references public.accounts (user_id) on delete cascade,
  amount       numeric(12, 2) not null check (amount > 0 and amount <= 1000000000),
  currency     text not null default 'KZT' check (currency = 'KZT'),
  reference    text not null check (length(btrim(reference)) between 3 and 100),   -- bank / provider payment id: one row per real payment
  source       text not null check (source in ('admin', 'webhook')),
  confirmed_at timestamptz not null default now(),
  recorded_by  uuid,
  unique (reference)
);
create index if not exists support_contributions_account on public.support_contributions (account_id, confirmed_at desc);
alter table public.support_contributions enable row level security;
revoke all on public.support_contributions from public, anon, authenticated;

create or replace function public.support_valid_url(p text)
returns boolean language sql immutable set search_path = public as $$
  -- only Kaspi's own QR host over https, a plain path (no query, fragment, userinfo, port)
  select p is not null and p ~ '^https://qr\.kaspi\.kz/[0-9A-Za-z]{10,80}$' $$;

-- internal: one verified contribution; a repeated reference changes nothing (idempotent)
create or replace function public.support_record_core(p_account uuid, p_amount numeric, p_reference text, p_source text, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000 then raise exception 'invalid_amount' using errcode = '22023'; end if;
  if p_reference is null or length(btrim(p_reference)) < 3 or length(p_reference) > 100 then raise exception 'invalid_reference' using errcode = '22023'; end if;
  if not exists (select 1 from public.accounts where user_id = p_account) then raise exception 'account_not_found' using errcode = 'P0002'; end if;
  insert into public.support_contributions (account_id, amount, reference, source, recorded_by)
  values (p_account, round(p_amount, 2), btrim(p_reference), p_source, p_by) on conflict (reference) do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('recorded', n = 1, 'duplicate', n = 0);
end $$;

create or replace function public.admin_support_record(p_email text, p_amount numeric, p_reference text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select user_id into uid from public.accounts where lower(email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if uid is null then raise exception 'account_not_found' using errcode = 'P0002'; end if;
  return public.support_record_core(uid, p_amount, p_reference, 'admin', auth.uid());
end $$;

-- for a payment provider's webhook (service_role only). Not connected to any provider yet.
create or replace function public.support_contribution_confirmed(p_account uuid, p_amount numeric, p_reference text)
returns jsonb language sql security definer set search_path = public as $$
  select public.support_record_core(p_account, p_amount, p_reference, 'webhook', null) $$;

create or replace function public.admin_support_config(p_enabled boolean default null, p_pay_url text default null, p_merchant_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.support_config;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_pay_url is not null and p_pay_url <> '' and not public.support_valid_url(p_pay_url) then raise exception 'invalid_pay_url' using errcode = '22023'; end if;
  update public.support_config set
    pay_url = case when p_pay_url is null then pay_url else nullif(p_pay_url, '') end,
    merchant_name = case when p_merchant_name is null then merchant_name else nullif(btrim(p_merchant_name), '') end,
    updated_at = now()
  where id = 1;
  if p_enabled is true and not public.support_valid_url((select pay_url from public.support_config where id = 1)) then
    raise exception 'payment_config_missing' using errcode = '22023';   -- never switch it on without a payment link
  end if;
  update public.support_config set enabled = coalesce(p_enabled, enabled) where id = 1 returning * into c;
  if not public.support_valid_url(c.pay_url) then update public.support_config set enabled = false where id = 1 returning * into c; end if;   -- clearing the link switches it off
  return jsonb_build_object('enabled', c.enabled, 'pay_url', c.pay_url, 'merchant_name', c.merchant_name);
end $$;

-- aggregate only: no account in the answer
create or replace function public.admin_support_summary(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f date := coalesce(p_from, current_date - 29); t date := coalesce(p_to, current_date);
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if f > t or t - f > 365 then raise exception 'invalid_range' using errcode = '22023'; end if;
  return jsonb_build_object('from', f, 'to', t,
    'config', (select jsonb_build_object('enabled', enabled, 'pay_url', pay_url, 'merchant_name', merchant_name) from public.support_config where id = 1),
    'contributions', (select count(*) from public.support_contributions where (confirmed_at at time zone 'utc')::date between f and t),
    'amount_kzt', coalesce((select sum(amount) from public.support_contributions where (confirmed_at at time zone 'utc')::date between f and t), 0));
end $$;

-- What THIS user's client needs. Never raises for a signed-in caller; any problem = "disabled".
create or replace function public.get_support_state()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.support_config; last_at timestamptz;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  begin
    select * into c from public.support_config where id = 1;
    select max(confirmed_at) into last_at from public.support_contributions where account_id = uid;
    return jsonb_build_object(
      'enabled', coalesce(c.enabled, false) and public.support_valid_url(c.pay_url),
      'pay_url', case when coalesce(c.enabled, false) and public.support_valid_url(c.pay_url) then c.pay_url end,
      'merchant_name', case when coalesce(c.enabled, false) then c.merchant_name end,
      'last_contribution_at', last_at);
  exception when others then
    return jsonb_build_object('enabled', false, 'pay_url', null, 'merchant_name', null, 'last_contribution_at', null, 'error', 'unavailable');
  end;
end $$;

revoke execute on function public.support_valid_url(text), public.support_record_core(uuid, numeric, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.admin_support_record(text, numeric, text), public.admin_support_config(boolean, text, text), public.admin_support_summary(date, date),
  public.get_support_state(), public.support_contribution_confirmed(uuid, numeric, text) from public, anon;
revoke execute on function public.support_contribution_confirmed(uuid, numeric, text) from authenticated;
grant execute on function public.support_contribution_confirmed(uuid, numeric, text) to service_role;
grant execute on function public.admin_support_record(text, numeric, text), public.admin_support_config(boolean, text, text), public.admin_support_summary(date, date),
  public.get_support_state() to authenticated;   -- admin_*: is_admin() inside

commit;
