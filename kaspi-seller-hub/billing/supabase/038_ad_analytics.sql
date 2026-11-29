-- Seller Hub: privacy-preserving advertising analytics — Stage 07. Safe to run again. Apply AFTER 037_advertising.sql, then grants.sql.
--
-- What this adds on top of 037's bare daily counters:
--   * three event kinds — impression (ad rendered while the tab is visible), viewable (≥ 50 % of the ad visible for ≥ 1 continuous
--     second, tab visible; measured in the browser), click — each validated and DEDUPLICATED on the server;
--   * aggregate UNIQUE REACH without storing who saw what: a fixed-size bit sketch (linear counting) per campaign per day;
--   * per-account rate limits and ordering/timing rules against artificial traffic;
--   * campaign reporting by date range (CTR, effective CPM / CPC, delivery status) and a CSV export, admin only.
--
-- Privacy: nothing about sellers' stores, orders, products, prices, suppliers, revenue or marketplace credentials is read or stored here.
-- No row says "user X saw campaign Y" and no list of accounts exists. LIMIT (be honest): a party who can read this database AND knows an
-- account id can recompute that account's bit with the salt and test it in a sketch (a set bit is only probable evidence: other accounts
-- share bits). That is the same trust level as the accounts table itself. What exists (see docs/transformation/07-advertising-analytics.md, data inventory):
--   ad_stats        campaign × day counters (permanent, aggregate)
--   ad_reach        campaign × day bit sketch (permanent; no identifiers; a salted hash of the account sets ONE bit among 16384)
--   ad_event_seen   hash of a random per-page-view token, ≤ 48 h (deduplication only; the token is random, not derived from the account)
--   ad_rate         salted per-campaign account hash × hour, ≤ 3 h (rate limit only)
-- The salt (ad_config.reach_salt) is server-side only and never returned by any function.
begin;

-- ---------- schema additions ----------
alter table public.ad_config add column if not exists reach_salt text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
alter table public.ad_campaigns add column if not exists price_amount numeric(12, 2);   -- fixed fee for the whole flight, KZT; NULL = unknown (internal campaigns)
do $$ begin
  alter table public.ad_campaigns add constraint ad_campaigns_price_chk check (price_amount is null or (price_amount >= 0 and price_amount <= 1000000000));
exception when duplicate_object then null; end $$;
alter table public.ad_stats add column if not exists viewable_impressions bigint not null default 0 check (viewable_impressions >= 0);
alter table public.ad_stats add column if not exists rejected bigint not null default 0 check (rejected >= 0);   -- events refused: duplicate / out of order / too fast / over the rate limit

create table if not exists public.ad_reach (
  campaign_id bigint not null references public.ad_campaigns (id) on delete cascade,
  day         date   not null,
  sketch      bit(16384) not null,
  primary key (campaign_id, day)
);
create table if not exists public.ad_event_seen (
  campaign_id bigint      not null references public.ad_campaigns (id) on delete cascade,
  view_hash   bytea       not null,
  kind        text        not null check (kind in ('impression', 'viewable', 'click')),
  seen_at     timestamptz not null default now(),
  primary key (campaign_id, view_hash, kind)
);
create index if not exists ad_event_seen_at on public.ad_event_seen (seen_at);
create table if not exists public.ad_rate (
  campaign_id bigint      not null references public.ad_campaigns (id) on delete cascade,
  bucket      timestamptz not null,
  key_hash    bytea       not null,
  impressions int not null default 0,
  viewables   int not null default 0,
  clicks      int not null default 0,
  primary key (campaign_id, bucket, key_hash)
);
create index if not exists ad_rate_bucket on public.ad_rate (bucket);
alter table public.ad_reach enable row level security;
alter table public.ad_event_seen enable row level security;
alter table public.ad_rate enable row level security;
revoke all on public.ad_reach, public.ad_event_seen, public.ad_rate from public, anon, authenticated;

-- ---------- helpers (pure or internal; not callable by API roles) ----------
create or replace function public.ad_today() returns date language sql stable set search_path = public as $$ select (now() at time zone 'utc')::date $$;

-- a ratio that is NULL (not 0, not an error) whenever it is undefined
create or replace function public.ad_ratio(num numeric, den numeric, digits int default 6)
returns numeric language sql immutable set search_path = public as $$
  select case when num is null or den is null or den = 0 then null else round(num / den, digits) end $$;

-- linear-counting estimate from a sketch: NULL when saturated (every bit set), 0 when empty
create or replace function public.ad_reach_estimate(s bit varying)
returns bigint language sql immutable set search_path = public as $$
  select case when s is null then null
              when bit_count(s) = 0 then 0
              when bit_count(s) >= 14000 then null   -- load factor > ~1.9: the estimate is too noisy to show, report 'saturated'
              else round(-16384.0 * ln((16384 - bit_count(s))::numeric / 16384.0))::bigint end $$;

create or replace function public.ad_csv(v text)
returns text language sql immutable set search_path = public as $$
  -- always quoted; a leading = + - @ tab or CR would be a spreadsheet formula, so it is defused with an apostrophe
  select case when v is null then '' else '"' || replace(case when v ~ '^[=+@\t\r-]' then '''' || v else v end, '"', '""') || '"' end $$;

create or replace function public.ad_count(p_campaign bigint, p_impr int, p_viewable int, p_click int, p_rejected int)
returns void language sql security definer set search_path = public as $$
  insert into public.ad_stats (campaign_id, day, impressions, viewable_impressions, clicks, rejected)
  values (p_campaign, public.ad_today(), p_impr, p_viewable, p_click, p_rejected)
  on conflict (campaign_id, day) do update set
    impressions = ad_stats.impressions + excluded.impressions,
    viewable_impressions = ad_stats.viewable_impressions + excluded.viewable_impressions,
    clicks = ad_stats.clicks + excluded.clicks,
    rejected = ad_stats.rejected + excluded.rejected $$;

create or replace function public.purge_ad_analytics()
returns int language plpgsql security definer set search_path = public as $$
declare a int; b int;
begin
  delete from public.ad_event_seen where seen_at < now() - interval '48 hours'; get diagnostics a = row_count;
  delete from public.ad_rate where bucket < now() - interval '3 hours'; get diagnostics b = row_count;
  return a + b;
end $$;

-- ---------- the one client endpoint ----------
-- p_view: random 32-hex token the browser makes for one campaign in one page load (never stored in the browser, never derived from the
-- account). 037's ad_record(bigint, text) accepted anything from anyone; it is removed.
-- Returns true only when the event was ACCEPTED and counted. Everything else (unknown/inactive campaign, ad-free account, system off,
-- duplicate, out of order, too fast, rate limited, any internal error) is false and never an exception — except unauthenticated / unknown kind.
drop function if exists public.ad_record(bigint, text);
create or replace function public.ad_track(p_campaign bigint, p_event text, p_view text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); cfg public.ad_config; vh bytea; kh bytea; t0 timestamptz; n int; pos int; bkt timestamptz;
  imp_limit constant int := 40; view_limit constant int := 40; click_limit constant int := 10;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_event is null or p_event not in ('impression', 'viewable', 'click') then raise exception 'invalid_event' using errcode = '22023'; end if;
  begin
    if random() < 0.02 then perform public.purge_ad_analytics(); end if;   -- retention is enforced here, in the admin report and by the hourly ops job
    if p_view is null or p_view !~ '^[0-9a-f]{32}$' then return false; end if;
    select * into cfg from public.ad_config where id = 1;
    if not coalesce(cfg.ads_enabled, false) then return false; end if;
    if not coalesce((public.get_entitlements()->>'show_ads')::boolean, true) then return false; end if;
    if not exists (select 1 from public.ad_campaigns c where c.id = p_campaign and c.status = 'active' and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())) then return false; end if;
    vh := sha256(convert_to(cfg.reach_salt || ':v:' || p_campaign || ':' || p_view, 'utf8'));
    kh := sha256(convert_to(cfg.reach_salt || ':u:' || p_campaign || ':' || uid::text, 'utf8'));

    -- order and timing (a sanity floor, not a measurement: the browser measured the full second; the two calls can reach the server out of step
    -- by a few hundred ms through the service worker): viewable ≥ 0.5 s after the impression, click ≥ 0.2 s
    if p_event <> 'impression' then
      select seen_at into t0 from public.ad_event_seen where campaign_id = p_campaign and view_hash = vh and kind = 'impression';
      if not found
         or (p_event = 'viewable' and clock_timestamp() - t0 < interval '500 milliseconds')
         or (p_event = 'click' and clock_timestamp() - t0 < interval '200 milliseconds') then
        perform public.ad_count(p_campaign, 0, 0, 0, 1); return false;
      end if;
    end if;
    -- deduplication: one impression, one viewable, one click per page view of a campaign
    insert into public.ad_event_seen (campaign_id, view_hash, kind, seen_at) values (p_campaign, vh, p_event, clock_timestamp()) on conflict do nothing;
    get diagnostics n = row_count;
    if n = 0 then perform public.ad_count(p_campaign, 0, 0, 0, 1); return false; end if;
    -- per-account, per-campaign, per-hour ceiling (a person reloading a dashboard stays far below it)
    bkt := date_trunc('hour', now());
    insert into public.ad_rate (campaign_id, bucket, key_hash) values (p_campaign, bkt, kh) on conflict do nothing;
    update public.ad_rate set
      impressions = impressions + (p_event = 'impression')::int,
      viewables = viewables + (p_event = 'viewable')::int,
      clicks = clicks + (p_event = 'click')::int
    where campaign_id = p_campaign and bucket = bkt and key_hash = kh
      and case p_event when 'impression' then impressions < imp_limit when 'viewable' then viewables < view_limit else clicks < click_limit end;
    get diagnostics n = row_count;
    if n = 0 then
      delete from public.ad_event_seen where campaign_id = p_campaign and view_hash = vh and kind = p_event;   -- a refused event must not leave a token that later events could lean on
      perform public.ad_count(p_campaign, 0, 0, 0, 1); return false;
    end if;

    perform public.ad_count(p_campaign, (p_event = 'impression')::int, (p_event = 'viewable')::int, (p_event = 'click')::int, 0);
    if p_event = 'impression' then
      pos := (get_byte(kh, 0) * 256 + get_byte(kh, 1)) % 16384;   -- 0..16383
      insert into public.ad_reach (campaign_id, day, sketch) values (p_campaign, public.ad_today(), set_bit(repeat('0', 16384)::bit(16384), pos, 1)::bit(16384))
      on conflict (campaign_id, day) do update set sketch = set_bit(ad_reach.sketch, pos, 1)::bit(16384);
    end if;
    return true;
  exception when others then
    return false;   -- measurement must never break the caller
  end;
end $$;

-- ---------- reporting (admin only) ----------
create or replace function public.ad_delivery_status(p_status text, p_starts timestamptz, p_ends timestamptz, p_enabled boolean)
returns text language sql stable set search_path = public as $$
  select case
    when p_status = 'draft' then 'draft'
    when p_status = 'expired' or (p_ends is not null and p_ends <= now()) then 'completed'
    when p_status = 'suspended' then 'suspended'
    when p_starts > now() then 'scheduled'
    when not coalesce(p_enabled, false) then 'system_off'
    else 'delivering' end $$;

create or replace function public.ad_check_range(p_from date, p_to date, out d_from date, out d_to date)
language plpgsql stable set search_path = public as $$
begin
  d_to := coalesce(p_to, public.ad_today());
  d_from := coalesce(p_from, d_to - 29);
  if d_from > d_to or d_to - d_from > 365 then raise exception 'invalid_range' using errcode = '22023'; end if;
end $$;

-- one JSON row per campaign for [p_from, p_to] (UTC days, inclusive)
create or replace function public.ad_report_rows(p_from date, p_to date, p_campaign bigint)
returns table (r jsonb) language plpgsql security definer set search_path = public as $$
declare en boolean;
begin
  select ads_enabled into en from public.ad_config where id = 1;
  return query
  with s as (
    select campaign_id, sum(impressions) i, sum(viewable_impressions) v, sum(clicks) k, sum(rejected) x
      from public.ad_stats where day between p_from and p_to group by campaign_id),
  rc as (
    select campaign_id, bit_or(sketch) sk from public.ad_reach where day between p_from and p_to group by campaign_id),
  base as (
    select c.*, coalesce(s.i, 0) i, coalesce(s.v, 0) v, coalesce(s.k, 0) k, coalesce(s.x, 0) x, rc.sk,
           -- the fixed fee is spread evenly over the flight's calendar days; the range gets the share of days that fall inside it
           case when c.price_amount is null or c.ends_at is null then null
                else round(c.price_amount * greatest(0, least(p_to, (c.ends_at at time zone 'utc')::date) - greatest(p_from, (c.starts_at at time zone 'utc')::date) + 1)
                           / ((c.ends_at at time zone 'utc')::date - (c.starts_at at time zone 'utc')::date + 1)::numeric, 2) end as cost
      from public.ad_campaigns c left join s on s.campaign_id = c.id left join rc on rc.campaign_id = c.id
     where (p_campaign is null or c.id = p_campaign)
       and (s.campaign_id is not null or (c.status <> 'draft' and (c.starts_at at time zone 'utc')::date <= p_to and (c.ends_at is null or (c.ends_at at time zone 'utc')::date >= p_from))))
  select jsonb_build_object(
      'campaign_id', b.id, 'kind', b.kind, 'sponsor_name', b.sponsor_name, 'headline', b.headline, 'category', b.category,
      'status', b.status, 'delivery_status', public.ad_delivery_status(b.status, b.starts_at, b.ends_at, en), 'starts_at', b.starts_at, 'ends_at', b.ends_at,
      'price_amount', b.price_amount, 'allocated_cost', b.cost,
      'impressions', b.i, 'viewable_impressions', b.v, 'clicks', b.k, 'rejected_events', b.x,
      'reach', public.ad_reach_estimate(b.sk), 'reach_saturated', coalesce(bit_count(b.sk) >= 14000, false),
      'ctr', public.ad_ratio(b.k, b.i), 'viewable_rate', public.ad_ratio(b.v, b.i), 'viewable_ctr', public.ad_ratio(b.k, b.v),
      'ecpm', public.ad_ratio(b.cost * 1000, b.i, 2), 'vcpm', public.ad_ratio(b.cost * 1000, b.v, 2), 'ecpc', public.ad_ratio(b.cost, b.k, 2))
    from base b order by b.id;
end $$;

create or replace function public.admin_ad_report(p_from date default null, p_to date default null, p_campaign bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f date; t date; rws jsonb; tot jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select d_from, d_to into f, t from public.ad_check_range(p_from, p_to);
  perform public.expire_ad_campaigns();
  perform public.purge_ad_analytics();
  select coalesce(jsonb_agg(r), '[]'::jsonb) into rws from public.ad_report_rows(f, t, p_campaign);
  select jsonb_build_object(
      'impressions', coalesce(sum((x->>'impressions')::bigint), 0), 'viewable_impressions', coalesce(sum((x->>'viewable_impressions')::bigint), 0),
      'clicks', coalesce(sum((x->>'clicks')::bigint), 0), 'rejected_events', coalesce(sum((x->>'rejected_events')::bigint), 0),
      'allocated_cost', sum((x->>'allocated_cost')::numeric),
      -- cost ratios use only the campaigns that HAVE a cost, otherwise unpriced traffic would dilute them
      'priced_impressions', coalesce(sum((x->>'impressions')::bigint) filter (where x->>'allocated_cost' is not null), 0),
      'priced_viewable_impressions', coalesce(sum((x->>'viewable_impressions')::bigint) filter (where x->>'allocated_cost' is not null), 0),
      'priced_clicks', coalesce(sum((x->>'clicks')::bigint) filter (where x->>'allocated_cost' is not null), 0),
      'reach_sum_incomplete', coalesce(bool_or(x->>'reach' is null), false),
      'reach', null,   -- accounts are hashed per campaign, so reach cannot be de-duplicated across campaigns
      'reach_sum_of_campaigns', sum((x->>'reach')::bigint)) into tot from jsonb_array_elements(rws) x;
  tot := tot || jsonb_build_object(
      'ctr', public.ad_ratio((tot->>'clicks')::numeric, (tot->>'impressions')::numeric),
      'viewable_rate', public.ad_ratio((tot->>'viewable_impressions')::numeric, (tot->>'impressions')::numeric),
      'viewable_ctr', public.ad_ratio((tot->>'clicks')::numeric, (tot->>'viewable_impressions')::numeric),
      'ecpm', public.ad_ratio((tot->>'allocated_cost')::numeric * 1000, (tot->>'priced_impressions')::numeric, 2),
      'vcpm', public.ad_ratio((tot->>'allocated_cost')::numeric * 1000, (tot->>'priced_viewable_impressions')::numeric, 2),
      'ecpc', public.ad_ratio((tot->>'allocated_cost')::numeric, (tot->>'priced_clicks')::numeric, 2));
  return jsonb_build_object('from', f, 'to', t, 'timezone', 'UTC', 'generated_at', now(), 'campaigns', rws, 'totals', tot);
end $$;

-- per-day series (one campaign or all): what the CSV "daily" export is made of
create or replace function public.admin_ad_daily(p_from date default null, p_to date default null, p_campaign bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f date; t date;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select d_from, d_to into f, t from public.ad_check_range(p_from, p_to);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'day', s.day, 'campaign_id', s.campaign_id, 'sponsor_name', c.sponsor_name,
      'impressions', s.impressions, 'viewable_impressions', s.viewable_impressions, 'clicks', s.clicks, 'rejected_events', s.rejected,
      'reach', public.ad_reach_estimate(rc.sketch),
      'ctr', public.ad_ratio(s.clicks, s.impressions), 'viewable_rate', public.ad_ratio(s.viewable_impressions, s.impressions)) order by s.day, s.campaign_id)
    from public.ad_stats s join public.ad_campaigns c on c.id = s.campaign_id left join public.ad_reach rc on rc.campaign_id = s.campaign_id and rc.day = s.day
   where s.day between f and t and (p_campaign is null or s.campaign_id = p_campaign)), '[]'::jsonb);
end $$;

-- CSV text. p_kind: 'summary' (one row per campaign) or 'daily'. An empty cell = undefined (zero denominator / unknown), never 0.
create or replace function public.admin_ad_export(p_from date default null, p_to date default null, p_campaign bigint default null, p_kind text default 'summary')
returns text language plpgsql security definer set search_path = public as $$
declare f date; t date; res text; j jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('summary', 'daily') then raise exception 'invalid_kind' using errcode = '22023'; end if;
  select d_from, d_to into f, t from public.ad_check_range(p_from, p_to);
  if p_kind = 'summary' then
    j := public.admin_ad_report(f, t, p_campaign)->'campaigns';
    res := 'campaign_id,sponsor,headline,kind,status,delivery_status,from_utc,to_utc,impressions,viewable_impressions,clicks,reach_estimate,ctr,viewable_rate,viewable_ctr,fee_kzt,allocated_cost_kzt,ecpm_kzt,vcpm_kzt,ecpc_kzt,rejected_events' || E'\r\n'
      || coalesce((select string_agg(concat_ws(',',
           x->>'campaign_id', public.ad_csv(x->>'sponsor_name'), public.ad_csv(x->>'headline'), public.ad_csv(x->>'kind'), public.ad_csv(x->>'status'), public.ad_csv(x->>'delivery_status'),
           f::text, t::text, x->>'impressions', x->>'viewable_impressions', x->>'clicks', coalesce(x->>'reach', ''),
           coalesce(x->>'ctr', ''), coalesce(x->>'viewable_rate', ''), coalesce(x->>'viewable_ctr', ''), coalesce(x->>'price_amount', ''), coalesce(x->>'allocated_cost', ''),
           coalesce(x->>'ecpm', ''), coalesce(x->>'vcpm', ''), coalesce(x->>'ecpc', ''), x->>'rejected_events'), E'\r\n')
         from jsonb_array_elements(j) x), '');
  else
    j := public.admin_ad_daily(f, t, p_campaign);
    res := 'day_utc,campaign_id,sponsor,impressions,viewable_impressions,clicks,daily_reach_estimate,ctr,viewable_rate,rejected_events' || E'\r\n'
      || coalesce((select string_agg(concat_ws(',',
           x->>'day', x->>'campaign_id', public.ad_csv(x->>'sponsor_name'), x->>'impressions', x->>'viewable_impressions', x->>'clicks',
           coalesce(x->>'reach', ''), coalesce(x->>'ctr', ''), coalesce(x->>'viewable_rate', ''), x->>'rejected_events'), E'\r\n')
         from jsonb_array_elements(j) x), '');
  end if;
  return res;
end $$;

-- 037's admin_ad_stats keeps its shape (campaign_id, impressions, clicks) and gains viewable_impressions
create or replace function public.admin_ad_stats(p_id bigint default null, p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('campaign_id', campaign_id, 'impressions', i, 'viewable_impressions', v, 'clicks', k) order by campaign_id)
    from (select campaign_id, sum(impressions) i, sum(viewable_impressions) v, sum(clicks) k from public.ad_stats
           where (p_id is null or campaign_id = p_id) and day >= public.ad_today() - least(greatest(coalesce(p_days, 30), 1), 366)
           group by campaign_id) x), '[]'::jsonb);
end $$;

-- 037's admin_ad_save + the campaign fee (price_amount). Same rules; status is still not settable here.
create or replace function public.admin_ad_save(p_id bigint, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.ad_campaigns;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'invalid_payload' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('ad_campaigns_active'));
  perform public.expire_ad_campaigns();
  if p_id is null then
    insert into public.ad_campaigns (kind, sponsor_name, category, headline, body, creative_url, creative_alt, destination_url, starts_at, ends_at, price_amount, created_by, updated_by)
    values (coalesce(p->>'kind', 'sponsor'), p->>'sponsor_name', p->>'category', p->>'headline', p->>'body', nullif(p->>'creative_url', ''), p->>'creative_alt',
            p->>'destination_url', (p->>'starts_at')::timestamptz, nullif(p->>'ends_at', '')::timestamptz, nullif(p->>'price_amount', '')::numeric, auth.uid(), auth.uid())
    returning * into r;
  else
    select * into r from public.ad_campaigns where id = p_id for update;
    if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
    if r.status = 'expired' then raise exception 'campaign_expired' using errcode = '22023'; end if;
    update public.ad_campaigns set
      kind = coalesce(p->>'kind', kind),
      sponsor_name = coalesce(p->>'sponsor_name', sponsor_name),
      category = case when p ? 'category' then p->>'category' else category end,
      headline = coalesce(p->>'headline', headline),
      body = case when p ? 'body' then p->>'body' else body end,
      creative_url = case when p ? 'creative_url' then nullif(p->>'creative_url', '') else creative_url end,
      creative_alt = case when p ? 'creative_alt' then p->>'creative_alt' else creative_alt end,
      destination_url = coalesce(p->>'destination_url', destination_url),
      starts_at = coalesce((p->>'starts_at')::timestamptz, starts_at),
      ends_at = case when p ? 'ends_at' then nullif(p->>'ends_at', '')::timestamptz else ends_at end,
      price_amount = case when p ? 'price_amount' then nullif(p->>'price_amount', '')::numeric else price_amount end,
      updated_by = auth.uid()
    where id = p_id returning * into r;
  end if;
  return public.ad_row_json(r);
end $$;

-- ---------- privileges ----------
revoke execute on function public.ad_today(), public.ad_ratio(numeric, numeric, int), public.ad_reach_estimate(bit varying), public.ad_csv(text),
  public.ad_count(bigint, int, int, int, int), public.purge_ad_analytics(), public.ad_delivery_status(text, timestamptz, timestamptz, boolean),
  public.ad_report_rows(date, date, bigint), public.ad_check_range(date, date) from public, anon, authenticated;
grant execute on function public.purge_ad_analytics() to service_role;
revoke execute on function public.ad_track(bigint, text, text), public.admin_ad_report(date, date, bigint), public.admin_ad_daily(date, date, bigint),
  public.admin_ad_export(date, date, bigint, text), public.admin_ad_stats(bigint, int), public.admin_ad_save(bigint, jsonb) from public, anon;
grant execute on function public.ad_track(bigint, text, text), public.admin_ad_report(date, date, bigint), public.admin_ad_daily(date, date, bigint),
  public.admin_ad_export(date, date, bigint, text), public.admin_ad_stats(bigint, int), public.admin_ad_save(bigint, jsonb) to authenticated;   -- admin_*: is_admin() inside

commit;
