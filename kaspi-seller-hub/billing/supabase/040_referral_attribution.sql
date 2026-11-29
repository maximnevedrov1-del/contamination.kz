-- 040: referral attribution hardening. Safe to run again. Apply AFTER 019/020/021/028/036 (it replaces apply_referral_code / my_referral).
-- Adds on top of 019 (code, once-per-account attribution, self-referral, 7-day window, reward on the friend's first paid invoice):
--   1. referral_events  — ledger: one row per attributed account (sponsor → referee), status attributed → rewarded.
--                         Clients may read ONLY their own rows as sponsor and ONLY non-identifying columns.
--   2. referral_devices / referral_attempts — anti-abuse state, no client access.
--      * the same browser install may not be used by both referrer and referee, nor attribute twice;
--      * verified phone equal on both sides is refused; a sponsor gets at most 20 new attributions per 24 h;
--      * wrong codes are rate-limited (5 per hour per account) so the 32^6 code space cannot be enumerated.
--   3. referral_code_check(code) — yes/no only, never returns anything about the owner of the code.
--   4. trigger: accounts.referral_rewarded false→true marks the ledger row 'rewarded' (the billing/reward code of
--      019…028 is NOT modified). The reward itself (+14 days to the sponsor) is unchanged; per D-014 it grants no ad-free.
-- The device id is a random per-install value (not a hardware fingerprint); only its SHA-256 is stored. It is a
-- client-supplied signal: it raises the cost of casual abuse, it does not stop a determined attacker (see FND-120).

-- ---------- 1. tables ----------
create table if not exists public.referral_events (
  id bigserial primary key,
  sponsor_id uuid not null references auth.users(id) on delete cascade,
  referee_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  device_hash text,
  status text not null default 'attributed' check (status in ('attributed', 'rewarded')),
  attributed_at timestamptz not null default now(),
  rewarded_at timestamptz,
  reward_days int not null default 0,
  constraint referral_events_not_self check (sponsor_id <> referee_id),
  constraint referral_events_referee_once unique (referee_id)
);
create unique index if not exists referral_events_device_once on public.referral_events (device_hash) where device_hash is not null;
create index if not exists referral_events_sponsor_idx on public.referral_events (sponsor_id, attributed_at desc);

create table if not exists public.referral_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  device_hash text not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, device_hash)
);
create index if not exists referral_devices_hash_idx on public.referral_devices (device_hash);

create table if not exists public.referral_attempts (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  outcome text not null,
  at timestamptz not null default now()
);
create index if not exists referral_attempts_user_idx on public.referral_attempts (user_id, at desc);

alter table public.referral_events enable row level security;
alter table public.referral_devices enable row level security;
alter table public.referral_attempts enable row level security;
revoke all on public.referral_events, public.referral_devices, public.referral_attempts from public, anon, authenticated;
revoke all on sequence public.referral_events_id_seq, public.referral_attempts_id_seq from public, anon, authenticated;

-- A sponsor sees only their own rows, and only columns that identify nobody (no referee_id, no device hash, no code).
drop policy if exists referral_events_sponsor_select on public.referral_events;
create policy referral_events_sponsor_select on public.referral_events for select to authenticated using (sponsor_id = auth.uid());
grant select (id, status, attributed_at, rewarded_at, reward_days) on public.referral_events to authenticated;

-- backfill: attributions made before this migration (no device known)
insert into public.referral_events (sponsor_id, referee_id, code, status, attributed_at, rewarded_at, reward_days)
select a.referred_by, a.user_id, r.referral_code,
       case when a.referral_rewarded then 'rewarded' else 'attributed' end,
       coalesce(a.referred_at, a.created_at), case when a.referral_rewarded then coalesce(a.referred_at, a.created_at) end,
       case when a.referral_rewarded then 14 else 0 end
from public.accounts a join public.accounts r on r.user_id = a.referred_by
where a.referred_by is not null
on conflict (referee_id) do nothing;

-- ---------- 2. reward tracking (does not touch the billing code) ----------
create or replace function public.referral_mark_rewarded()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.referral_rewarded and not old.referral_rewarded then
    update public.referral_events set status = 'rewarded', rewarded_at = now(), reward_days = 14
      where referee_id = new.user_id and status = 'attributed';
  end if;
  return new;
end $$;
revoke execute on function public.referral_mark_rewarded() from public, anon, authenticated;
drop trigger if exists accounts_referral_rewarded on public.accounts;
create trigger accounts_referral_rewarded after update of referral_rewarded on public.accounts
  for each row execute function public.referral_mark_rewarded();

-- ---------- 3. helpers ----------
create or replace function public.referral_device_hash(p_device text)
returns text language plpgsql immutable set search_path = public as $$
begin
  if p_device is null then return null; end if;
  if p_device !~ '^[A-Za-z0-9-]{16,64}$' then raise exception 'invalid_device' using errcode = '22023'; end if;
  return encode(sha256(convert_to('sp-ref:' || p_device, 'UTF8')), 'hex');
end $$;
revoke execute on function public.referral_device_hash(text) from public, anon, authenticated;

-- wrong guesses in the last hour (only misses are logged, so honest use never hits the limit)
create or replace function public.referral_misses(p_user uuid)
returns int language sql stable set search_path = public as $$
  select count(*)::int from public.referral_attempts where user_id = p_user and at > now() - interval '1 hour';
$$;
revoke execute on function public.referral_misses(uuid) from public, anon, authenticated;

-- a logged rejection must survive, so these outcomes are RETURNED ({ok:false,error}) rather than raised
create or replace function public.referral_reject(p_user uuid, p_error text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into public.referral_attempts (user_id, outcome) values (p_user, p_error);
  delete from public.referral_attempts where user_id = p_user and at < now() - interval '2 days';
  return jsonb_build_object('ok', false, 'error', p_error);
end $$;
revoke execute on function public.referral_reject(uuid, text) from public, anon, authenticated;

-- ---------- 4. devices ----------
create or replace function public.referral_register_device(p_device text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); dh text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  dh := public.referral_device_hash(p_device);
  if dh is null then raise exception 'invalid_device' using errcode = '22023'; end if;
  insert into public.referral_devices (user_id, device_hash) values (uid, dh)
    on conflict (user_id, device_hash) do update set seen_at = now();
  -- keep it small: a person has a handful of computers
  delete from public.referral_devices where user_id = uid and device_hash in
    (select device_hash from public.referral_devices where user_id = uid order by seen_at desc offset 5);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.referral_register_device(text) from public, anon;
grant execute on function public.referral_register_device(text) to authenticated;

-- ---------- 5. yes/no lookup: nothing about the code's owner ----------
create or replace function public.referral_code_check(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); code text := upper(btrim(coalesce(p_code, ''))); found boolean;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if public.referral_misses(uid) >= 5 then return jsonb_build_object('valid', false, 'error', 'rate_limited'); end if;
  if code !~ '^SP-[A-Z0-9]{6}$' then return jsonb_build_object('valid', false); end if;
  select exists (select 1 from public.accounts where referral_code = code and user_id <> uid) into found;
  if not found then perform public.referral_reject(uid, 'lookup_miss'); end if;
  return jsonb_build_object('valid', found);
end $$;
revoke execute on function public.referral_code_check(text) from public, anon;
grant execute on function public.referral_code_check(text) to authenticated;

-- ---------- 6. apply an invitation code ----------
drop function if exists public.apply_referral_code(text);
create or replace function public.apply_referral_code(p_code text, p_device text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); acc public.accounts; ref_id uuid; code text := upper(btrim(coalesce(p_code, ''))); dh text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  perform public.ensure_account();
  select * into acc from public.accounts where user_id = uid for update;   -- serialises concurrent/replayed calls of one account
  if code !~ '^SP-[A-Z0-9]{6}$' then raise exception 'invalid_code' using errcode = '22023'; end if;
  dh := public.referral_device_hash(p_device);
  if acc.referred_by is not null then raise exception 'already_referred' using errcode = '22023'; end if;
  if now() - acc.created_at > interval '7 days' then raise exception 'too_late' using errcode = '22023'; end if;
  if public.referral_misses(uid) >= 5 then return jsonb_build_object('ok', false, 'error', 'rate_limited'); end if;

  select user_id into ref_id from public.accounts where referral_code = code;
  if ref_id is null then return public.referral_reject(uid, 'invalid_code'); end if;
  if ref_id = uid then raise exception 'self_referral' using errcode = '22023'; end if;

  -- device checks (only when the client sent a device id)
  if dh is not null then
    insert into public.referral_devices (user_id, device_hash) values (uid, dh)
      on conflict (user_id, device_hash) do update set seen_at = now();
  end if;
  if exists (select 1 from public.referral_devices m join public.referral_devices s on s.device_hash = m.device_hash
             where m.user_id = uid and s.user_id = ref_id) then
    return public.referral_reject(uid, 'same_device');
  end if;
  if dh is not null and exists (select 1 from public.referral_events where device_hash = dh) then
    return public.referral_reject(uid, 'device_used');
  end if;
  -- the same verified phone number on both accounts is the same person
  if acc.phone_verified is not null and exists (select 1 from public.accounts where user_id = ref_id and phone_verified = acc.phone_verified) then
    return public.referral_reject(uid, 'same_phone');
  end if;
  if (select count(*) from public.referral_events where sponsor_id = ref_id and attributed_at > now() - interval '24 hours') >= 20 then
    return public.referral_reject(uid, 'referrer_limit');
  end if;

  insert into public.referral_events (sponsor_id, referee_id, code, device_hash) values (ref_id, uid, code, dh);
  update public.accounts set referred_by = ref_id, referred_at = now(), trial_ends_at = trial_ends_at + interval '7 days'
    where user_id = uid returning * into acc;
  return jsonb_build_object('ok', true, 'trial_ends_at', acc.trial_ends_at, 'bonus_days', 7);
end $$;
revoke execute on function public.apply_referral_code(text, text) from public, anon;
grant execute on function public.apply_referral_code(text, text) to authenticated;

-- ---------- 7. my referral card: + ledger counters (same keys as 019) ----------
create or replace function public.my_referral()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); acc public.accounts; pend int; done int;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  acc := public.ensure_account();
  select count(*) filter (where status = 'attributed'), count(*) filter (where status = 'rewarded')
    into pend, done from public.referral_events where sponsor_id = uid;
  return jsonb_build_object('code', acc.referral_code, 'count', acc.referrals_count, 'bonus_days', acc.referral_bonus_days,
    'applied', acc.referred_by is not null,
    'can_apply', acc.referred_by is null and now() - acc.created_at <= interval '7 days',
    'pending', pend, 'rewarded', done);
end $$;
revoke execute on function public.my_referral() from public, anon;
grant execute on function public.my_referral() to authenticated;
