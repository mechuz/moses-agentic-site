-- =============================================================================
-- Family Concierge 0011: tour hosts, availability, calendar connections and feeds (SPEC 3.8)
-- =============================================================================
--   1. tour_hosts (admissions people), their weekly windows (tour_availability) and date exceptions (tour_exceptions).
--   2. oauth_connections (Google / Microsoft calendar free/busy, Google Business Profile) with the refresh token kept
--      encrypted in oauth_secrets (never readable by signed-in users or anon; the key lives only in the edge function).
--   3. calendar_busy: start/end of busy blocks only, never titles; replaced per connection and window by the sync.
--   4. calendar_feeds: per-user subscription feeds (token hash only).
--   5. tours gain host_id, a stable iCalendar UID and SEQUENCE, confirmation/reminder/cancel bookkeeping.
--   6. open_tour_slots (same algorithm as concierge.js openSlots and _shared/tours.ts), book_tour_slot (new signature),
--      reschedule_tour, cancel_tour, tour_feed_events, replace_calendar_busy.
--   7. erase_org_records covers the new tables.
-- =============================================================================

-- =============================================================================
-- 1. Hosts and availability
-- =============================================================================
create table public.tour_hosts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  facility_id     uuid not null,
  user_id         uuid references auth.users (id),
  name            text not null check (length(btrim(name)) between 1 and 120),
  email           text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone           public.e164,
  active          boolean not null default true,
  tour_minutes    integer not null default 45 check (tour_minutes between 15 and 240),
  buffer_minutes  integer not null default 15 check (buffer_minutes between 0 and 120),
  tours_per_slot  integer not null default 1 check (tours_per_slot between 1 and 10),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id)
);
create index tour_hosts_facility_idx on public.tour_hosts (facility_id) where active;
create index tour_hosts_user_idx on public.tour_hosts (user_id) where user_id is not null;

create table public.tour_availability (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  facility_id  uuid not null,
  host_id      uuid not null,
  dow          smallint not null check (dow between 0 and 6),   -- 0 = Sunday (JavaScript getDay)
  start_time   time not null,
  end_time     time not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_time > start_time),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (host_id, facility_id) references public.tour_hosts (id, facility_id) on delete cascade
);
create index tour_availability_host_idx on public.tour_availability (host_id, dow);

create table public.tour_exceptions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  facility_id  uuid not null,
  host_id      uuid not null,
  on_date      date not null,
  start_time   time,
  end_time     time,
  kind         text not null check (kind in ('time_off', 'extra')),
  note         text check (note is null or length(note) <= 300),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((start_time is null) = (end_time is null)),
  check (start_time is null or end_time > start_time),
  check (kind = 'time_off' or start_time is not null),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (host_id, facility_id) references public.tour_hosts (id, facility_id) on delete cascade
);
create index tour_exceptions_host_idx on public.tour_exceptions (host_id, on_date);

-- =============================================================================
-- 2. Calendar and Business Profile connections
-- =============================================================================
create table public.oauth_connections (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  facility_id        uuid not null,
  host_id            uuid,
  provider           text not null check (provider in ('google_calendar', 'microsoft_calendar', 'google_business')),
  account_email      text check (account_email is null or account_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  account_kind       text check (account_kind in ('work', 'personal')),
  calendar_id        text not null default 'primary' check (length(calendar_id) between 1 and 300),
  scope              text,
  status             text not null default 'active' check (status in ('active', 'error', 'revoked')),
  access_expires_at  timestamptz,
  last_synced_at     timestamptz,
  last_error         text check (last_error is null or length(last_error) <= 500),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check ((provider = 'google_business') = (host_id is null)),
  check (account_kind is null or provider = 'microsoft_calendar'),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (host_id, facility_id) references public.tour_hosts (id, facility_id) on delete cascade
);
create unique index oauth_connections_host_provider_key on public.oauth_connections (host_id, provider) where host_id is not null;
create unique index oauth_connections_business_key on public.oauth_connections (facility_id, provider) where provider = 'google_business';

-- Encrypted refresh tokens (AES-GCM in the edge function, key CALENDAR_TOKEN_KEY). No policies: only the service role.
create table public.oauth_secrets (
  connection_id  uuid primary key references public.oauth_connections (id) on delete cascade,
  ciphertext     text not null,
  iv             text not null,
  updated_at     timestamptz not null default now()
);

create table public.calendar_busy (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  facility_id    uuid not null,
  host_id        uuid not null,
  connection_id  uuid not null references public.oauth_connections (id) on delete cascade,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  fetched_at     timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (host_id, facility_id) references public.tour_hosts (id, facility_id) on delete cascade
);
create index calendar_busy_host_idx on public.calendar_busy (host_id, starts_at);
create index calendar_busy_connection_idx on public.calendar_busy (connection_id, starts_at);

-- =============================================================================
-- 3. Subscription feeds (staff calendars)
-- =============================================================================
create table public.calendar_feeds (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.orgs (id),
  user_id          uuid not null references auth.users (id),
  scope            text not null check (scope in ('mine', 'building')),
  facility_ids     uuid[] not null check (cardinality(facility_ids) between 1 and 50),
  token_hash       text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at       timestamptz not null default now(),
  revoked_at       timestamptz,
  last_fetched_at  timestamptz
);
create index calendar_feeds_user_idx on public.calendar_feeds (user_id);

-- =============================================================================
-- 4. Tours: host, iCalendar identity and bookkeeping
-- =============================================================================
alter table public.tours
  add column host_id               uuid,
  add column ical_uid              text not null default ('tour-' || gen_random_uuid() || '@mosesagentic.com'),
  add column ical_sequence         integer not null default 0 check (ical_sequence >= 0),
  add column confirmation_sent_at  timestamptz,
  add column reminder_sent_at      timestamptz,
  add column cancelled_at          timestamptz,
  add column cancel_reason         text check (cancel_reason is null or length(cancel_reason) <= 300),
  add column rescheduled_from      timestamptz,
  add constraint tours_ical_uid_key unique (ical_uid),
  add constraint tours_host_fk foreign key (host_id, facility_id) references public.tour_hosts (id, facility_id);
create index tours_host_at_idx on public.tours (host_id, at) where host_id is not null and status in ('requested', 'scheduled');
create index tours_reminder_idx on public.tours (at) where status = 'scheduled' and reminder_sent_at is null;

-- The iCalendar UID never changes; any change to what a calendar shows (time, length, host, status) bumps SEQUENCE,
-- so subscribed calendars and the prospect's file update the same event instead of adding a second one.
create function public.tg_tours_ical()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.ical_uid := old.ical_uid;
  if (new.at, new.duration_minutes, new.host_id, new.status, new.type)
     is distinct from (old.at, old.duration_minutes, old.host_id, old.status, old.type) then
    new.ical_sequence := greatest(new.ical_sequence, old.ical_sequence + 1);
  else
    new.ical_sequence := old.ical_sequence;
  end if;
  if new.at is distinct from old.at then
    new.reminder_sent_at := null;
    if new.rescheduled_from is not distinct from old.rescheduled_from or new.rescheduled_from = new.at then
      new.rescheduled_from := old.at;
    end if;
  end if;
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    new.cancelled_at := coalesce(new.cancelled_at, now());
  elsif new.status <> 'cancelled' then
    new.cancelled_at := null;
  end if;
  return new;
end
$$;
create trigger tg_30_tours_ical before update on public.tours
  for each row execute function public.tg_tours_ical();

-- A whole-number tours setting (settings.tours.<key>: max_concurrent, slot_minutes, horizon_days, lead_minutes), or
-- null when it is missing or not a plain whole number, so a typo such as "two" or "1.5" falls back to the default
-- instead of failing every booking with "invalid input syntax for type integer". facilities_settings_r7_check (0009)
-- already refuses such values and out-of-range numbers for these four keys; this is the second line.
create function public.tours_setting_int(p_settings jsonb, p_key text)
returns integer
language sql immutable
set search_path = ''
as $$
  select case when v ~ '^\s*[0-9]{1,6}\s*$' then btrim(v)::integer end
    from (select p_settings #>> array['tours', p_key] as v) s
$$;

-- A team member who books or moves a tour by hand (directly or through reschedule_tour) cannot put a host over
-- capacity: no more than the host's tours_per_slot live tours may overlap, counting the host's buffer_minutes on each
-- side (the same window open_tour_slots uses). A tour with no host is held to the rule book_tour_slot and
-- reschedule_tour use for a building without hosts: no more than settings.tours.max_concurrent (default 1) live tours
-- with no host may overlap it, end to end with no buffer, so the line's back-to-back slots stay editable by staff.
-- The line books through book_tour_slot / reschedule_tour, which offer only open slots (service role: not checked
-- here). The count after the per-building lock is only safe when each statement sees what committed before it
-- (READ COMMITTED, what the API uses; SERIALIZABLE catches the conflict itself), so a REPEATABLE READ transaction
-- is refused with a serialization failure to retry (tours_lock).
create function public.tours_lock(p_facility uuid)
returns void
language plpgsql volatile
set search_path = ''
as $$
begin
  if current_setting('transaction_isolation') = 'repeatable read' then
    raise exception 'Tour times are checked at READ COMMITTED; retry the booking'
      using errcode = 'serialization_failure';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evenline:tours:' || p_facility::text, 0));
end
$$;

create function public.tg_tours_capacity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_max integer;
  v_buf integer;
  v_n   integer;
begin
  if auth.uid() is null or new.status not in ('requested', 'scheduled') then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.at, new.duration_minutes, new.host_id, new.status)
                           is not distinct from (old.at, old.duration_minutes, old.host_id, old.status) then
    return new;
  end if;
  perform public.tours_lock(new.facility_id);
  if new.host_id is null then
    select greatest(coalesce(public.tours_setting_int(f.settings, 'max_concurrent'), 1), 1) into v_max
      from public.facilities f where f.id = new.facility_id;
    v_buf := 0;
    select count(*) into v_n
      from public.tours t
     where t.facility_id = new.facility_id
       and t.host_id is null
       and t.id <> new.id
       and t.status in ('requested', 'scheduled')
       and t.at < new.at + make_interval(mins => new.duration_minutes + v_buf)
       and t.at + make_interval(mins => t.duration_minutes) > new.at - make_interval(mins => v_buf);
    if v_n >= coalesce(v_max, 1) then
      raise exception 'The building already has % with no host at that time', case when v_n = 1 then 'a tour' else v_n || ' tours' end
        using errcode = 'check_violation',
              hint = format('Pick another time or a tour host (at most %s tours with no host at once, settings.tours.max_concurrent).',
                            v_max);
    end if;
    return new;
  end if;
  select h.tours_per_slot, h.buffer_minutes into v_max, v_buf from public.tour_hosts h where h.id = new.host_id;
  v_buf := coalesce(v_buf, 0);
  select count(*) into v_n
    from public.tours t
   where t.host_id = new.host_id
     and t.id <> new.id
     and t.status in ('requested', 'scheduled')
     and t.at < new.at + make_interval(mins => new.duration_minutes + v_buf)
     and t.at + make_interval(mins => t.duration_minutes) > new.at - make_interval(mins => v_buf);
  if v_n >= coalesce(v_max, 1) then
    raise exception 'That host already has % at that time', case when v_n = 1 then 'a tour' else v_n || ' tours' end
      using errcode = 'check_violation',
            hint = format('Pick another time or another host (this host keeps %s minutes between tours).', v_buf);
  end if;
  return new;
end
$$;
create trigger tg_25_tours_capacity before insert or update on public.tours
  for each row execute function public.tg_tours_capacity();

-- =============================================================================
-- 5. Triggers, RLS and grants for the new tables
-- =============================================================================
do $$
declare
  t text;
begin
  foreach t in array array['tour_hosts', 'oauth_connections'] loop
    execute format('create trigger tg_10_fill_tenant before insert or update on public.%I
                    for each row execute function public.tg_fill_tenant()', t);
  end loop;
  -- Child rows take the building from their host.
  foreach t in array array['tour_availability', 'tour_exceptions', 'calendar_busy'] loop
    execute format('create trigger tg_10_fill_tenant before insert or update on public.%I
                    for each row execute function public.tg_fill_tenant(''tour_hosts'', ''host_id'')', t);
  end loop;
  foreach t in array array['tour_hosts', 'tour_availability', 'tour_exceptions', 'oauth_connections'] loop
    execute format('create trigger tg_90_updated_at before update on public.%I
                    for each row execute function public.tg_set_updated_at()', t);
  end loop;
  foreach t in array array['tour_hosts', 'tour_availability', 'tour_exceptions', 'oauth_connections', 'oauth_secrets',
                           'calendar_busy', 'calendar_feeds'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('revoke truncate on table public.%I from service_role', t);
  end loop;
end
$$;
create trigger tg_90_updated_at before update on public.oauth_secrets
  for each row execute function public.tg_set_updated_at();
create trigger tg_audit after insert or update or delete on public.tour_hosts
  for each row execute function public.tg_audit_row_change('name', 'user_id', 'active', 'tour_minutes', 'buffer_minutes', 'tours_per_slot');
create trigger tg_audit after insert or update or delete on public.oauth_connections
  for each row execute function public.tg_audit_row_change('provider', 'host_id', 'account_email', 'status');

-- The host a signed-in user is (their own tour_hosts row), for "a host edits their own rows".
create function public.is_own_tour_host(p_host uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.tour_hosts h
                  where h.id = p_host and h.user_id = (select auth.uid()) and public.is_facility_staff(h.facility_id))
$$;

-- A host may not hand their row to someone else or move it between buildings, and only a manager sets how many
-- tours a host gives at once (tours_per_slot).
create function public.tg_tour_hosts_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_facility_manager(new.facility_id) then
    if tg_op = 'INSERT' then
      raise exception 'Only an administrator or director adds tour hosts' using errcode = 'insufficient_privilege';
    end if;
    if new.tours_per_slot is distinct from old.tours_per_slot then
      raise exception 'Only an administrator or director changes how many tours a host gives at once'
        using errcode = 'insufficient_privilege';
    end if;
    new.user_id := old.user_id;
  end if;
  return new;
end
$$;
create trigger tg_20_tour_hosts_rules before insert or update on public.tour_hosts
  for each row execute function public.tg_tour_hosts_rules();

grant select, insert, update, delete on table public.tour_hosts, public.tour_availability, public.tour_exceptions to authenticated;
grant select, update, delete on table public.oauth_connections to authenticated;
grant select on table public.calendar_busy to authenticated;
grant select, insert, update, delete on table public.calendar_feeds to authenticated;
grant select, insert, update, delete on table public.tour_hosts, public.tour_availability, public.tour_exceptions,
  public.oauth_connections, public.oauth_secrets, public.calendar_busy, public.calendar_feeds to service_role;
-- The token columns are never readable outside the service role.
revoke select on table public.calendar_feeds from authenticated;
grant select (id, org_id, user_id, scope, facility_ids, created_at, revoked_at, last_fetched_at) on table public.calendar_feeds to authenticated;

create policy tour_hosts_select on public.tour_hosts for select to authenticated
  using (public.is_facility_staff(facility_id));
create policy tour_hosts_insert on public.tour_hosts for insert to authenticated
  with check (public.is_facility_manager(facility_id));
create policy tour_hosts_update on public.tour_hosts for update to authenticated
  using (public.is_facility_manager(facility_id) or (user_id = (select auth.uid()) and public.is_facility_staff(facility_id)))
  with check (public.is_facility_manager(facility_id) or (user_id = (select auth.uid()) and public.is_facility_staff(facility_id)));
create policy tour_hosts_delete on public.tour_hosts for delete to authenticated
  using (public.is_facility_manager(facility_id));

create policy tour_availability_select on public.tour_availability for select to authenticated
  using (public.is_facility_staff(facility_id));
create policy tour_availability_write on public.tour_availability for all to authenticated
  using (public.is_facility_manager(facility_id) or public.is_own_tour_host(host_id))
  with check (public.is_facility_manager(facility_id) or public.is_own_tour_host(host_id));

create policy tour_exceptions_select on public.tour_exceptions for select to authenticated
  using (public.is_facility_staff(facility_id));
create policy tour_exceptions_write on public.tour_exceptions for all to authenticated
  using (public.is_facility_manager(facility_id) or public.is_own_tour_host(host_id))
  with check (public.is_facility_manager(facility_id) or public.is_own_tour_host(host_id));

-- Connections are created by the calendar-oauth function (service role); members see them (never the secrets) and
-- a manager or the host can disconnect.
create policy oauth_connections_select on public.oauth_connections for select to authenticated
  using (public.is_facility_staff(facility_id));
create policy oauth_connections_update on public.oauth_connections for update to authenticated
  using (public.is_facility_manager(facility_id) or (host_id is not null and public.is_own_tour_host(host_id)))
  with check (public.is_facility_manager(facility_id) or (host_id is not null and public.is_own_tour_host(host_id)));
create policy oauth_connections_delete on public.oauth_connections for delete to authenticated
  using (public.is_facility_manager(facility_id) or (host_id is not null and public.is_own_tour_host(host_id)));

create policy calendar_busy_select on public.calendar_busy for select to authenticated
  using (public.is_facility_staff(facility_id));

create policy calendar_feeds_select on public.calendar_feeds for select to authenticated
  using (user_id = (select auth.uid()));
create policy calendar_feeds_insert on public.calendar_feeds for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy calendar_feeds_update on public.calendar_feeds for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy calendar_feeds_delete on public.calendar_feeds for delete to authenticated
  using (user_id = (select auth.uid()));

-- A feed covers only buildings its owner works in; 'building' (every tour) only for owner/admin/director. A signed-in
-- user can afterwards only revoke it.
create function public.tg_calendar_feeds_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_fid uuid;
begin
  new.facility_ids := coalesce(array(select distinct x from unnest(new.facility_ids) as x where x is not null), '{}');
  if tg_op = 'UPDATE' then
    if auth.uid() is not null then
      if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
        raise exception 'A revoked feed stays revoked: create a new one' using errcode = 'check_violation';
      end if;
      new.org_id := old.org_id;
      new.user_id := old.user_id;
      new.scope := old.scope;
      new.facility_ids := old.facility_ids;
      new.token_hash := old.token_hash;
      new.created_at := old.created_at;
      new.last_fetched_at := old.last_fetched_at;
    end if;
    return new;
  end if;
  if cardinality(new.facility_ids) = 0 then
    raise exception 'A feed needs at least one building' using errcode = 'check_violation';
  end if;
  foreach v_fid in array new.facility_ids loop
    if not exists (select 1 from public.facilities f where f.id = v_fid and f.org_id = new.org_id) then
      raise exception 'Building % is not in this organization', v_fid using errcode = 'check_violation';
    end if;
    if auth.uid() is not null then
      if not public.is_facility_team(v_fid) then
        raise exception 'You can only subscribe to buildings you work in' using errcode = 'insufficient_privilege';
      end if;
      if new.scope = 'building' and not public.is_facility_manager(v_fid) then
        raise exception 'Only an administrator or director can subscribe to every tour in a building'
          using errcode = 'insufficient_privilege';
      end if;
    end if;
  end loop;
  new.created_at := now();
  new.revoked_at := null;
  new.last_fetched_at := null;
  return new;
end
$$;
create trigger tg_20_calendar_feeds_rules before insert or update on public.calendar_feeds
  for each row execute function public.tg_calendar_feeds_rules();

-- =============================================================================
-- 6. Open slots and booking
-- =============================================================================
-- SPEC 3.8, identical to concierge.js openSlots: per active host, per local day from p_from's day for the horizon
-- (skipping building holidays and all-day time off), weekly windows plus 'extra' exceptions; a candidate start t
-- (stepping by tour length + buffer) is open when t >= greatest(p_from, now() + lead), no partial time off overlaps
-- [t, t + length], no busy block overlaps [t - buffer, t + length + buffer], and fewer than tours_per_slot of the
-- host's live tours overlap that padded range. Hosts are merged: one slot per start, the host with the fewest tours
-- that local day (tie: host order = created_at, id). p_ignore_tour leaves one tour out (rescheduling it).
create function public.tour_slots(p_facility uuid, p_from timestamptz, p_days integer, p_host uuid, p_ignore_tour uuid)
returns table (starts_at timestamptz, ends_at timestamptz, host_id uuid, host_name text)
language sql stable security definer
set search_path = ''
as $$
  with cfg as (
    select f.timezone as tz,
           least(greatest(coalesce(p_days, public.tours_setting_int(f.settings, 'horizon_days'), 14), 1), 60) as horizon,
           greatest(coalesce(p_from, now()), now() + make_interval(mins => coalesce(public.tours_setting_int(f.settings, 'lead_minutes'), 120))) as earliest,
           (coalesce(p_from, now()) at time zone f.timezone)::date as first_day,
           public.facility_holidays(f.settings) as holidays
      from public.facilities f
     where f.id = p_facility
  ),
  hosts as (
    select h.id, h.name, h.tour_minutes, h.buffer_minutes, h.tours_per_slot,
           row_number() over (order by h.created_at, h.id) as ord
      from public.tour_hosts h
     where h.facility_id = p_facility and h.active and (p_host is null or h.id = p_host)
  ),
  days as (
    select h.*, d.day, c.tz, c.earliest
      from hosts h
      cross join cfg c
      cross join lateral (select (c.first_day + g)::date as day from generate_series(0, c.horizon - 1) g) d
     where not (d.day = any (c.holidays))
       and not exists (select 1 from public.tour_exceptions e
                        where e.host_id = h.id and e.on_date = d.day and e.kind = 'time_off' and e.start_time is null)
  ),
  wins as (
    select x.*, a.start_time as w0, a.end_time as w1
      from days x join public.tour_availability a on a.host_id = x.id and a.dow = extract(dow from x.day)
    union all
    select x.*, e.start_time, e.end_time
      from days x join public.tour_exceptions e on e.host_id = x.id and e.on_date = x.day and e.kind = 'extra'
  ),
  cands as (
    select w.id as host_id, w.name as host_name, w.ord, w.day, w.tz, w.earliest, w.tour_minutes, w.buffer_minutes,
           w.tours_per_slot, t
      from wins w
      cross join lateral generate_series(
             (w.day + w.w0) at time zone w.tz,
             ((w.day + w.w1) at time zone w.tz) - make_interval(mins => w.tour_minutes),
             make_interval(mins => w.tour_minutes + w.buffer_minutes)) as t
  ),
  ok as (
    select c.*,
           (select count(*) from public.tours r
             where r.host_id = c.host_id and r.status in ('requested', 'scheduled') and r.id is distinct from p_ignore_tour
               and (r.at at time zone c.tz)::date = c.day) as load
      from cands c
     where c.t >= c.earliest
       and not exists (select 1 from public.tour_exceptions e
                        where e.host_id = c.host_id and e.on_date = c.day and e.kind = 'time_off' and e.start_time is not null
                          and (c.day + e.start_time) at time zone c.tz < c.t + make_interval(mins => c.tour_minutes)
                          and (c.day + e.end_time) at time zone c.tz > c.t)
       and not exists (select 1 from public.calendar_busy b
                        where b.host_id = c.host_id
                          and b.starts_at < c.t + make_interval(mins => c.tour_minutes + c.buffer_minutes)
                          and b.ends_at > c.t - make_interval(mins => c.buffer_minutes))
       and (select count(*) from public.tours r
             where r.host_id = c.host_id and r.status in ('requested', 'scheduled') and r.id is distinct from p_ignore_tour
               and r.at < c.t + make_interval(mins => c.tour_minutes + c.buffer_minutes)
               and r.at + make_interval(mins => r.duration_minutes) > c.t - make_interval(mins => c.buffer_minutes))
           < c.tours_per_slot
  ),
  merged as (
    select distinct on (o.t) o.t, o.tour_minutes, o.host_id, o.host_name
      from ok o
     order by o.t, o.load, o.ord
  )
  select m.t, m.t + make_interval(mins => m.tour_minutes), m.host_id, m.host_name
    from merged m
   order by m.t
   limit 200
$$;

create function public.open_tour_slots(p_facility uuid, p_from timestamptz default now(), p_days integer default null,
                                       p_host uuid default null)
returns table (starts_at timestamptz, ends_at timestamptz, host_id uuid, host_name text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_facility_staff(p_facility) then
    raise exception 'facility not found' using errcode = 'no_data_found';
  end if;
  return query select * from public.tour_slots(p_facility, p_from, p_days, p_host, null);
end
$$;

drop function public.book_tour_slot(uuid, uuid, timestamptz, integer, public.tour_type, integer);
-- Books a tour under a per-facility advisory lock. With tour hosts: the start must be one of open_tour_slots (for
-- p_host, or the host 3.8 picks), else check_violation "That time is no longer open". Without tour hosts: the old
-- capacity rule (settings.tours.max_concurrent overlapping tours), null when full.
create function public.book_tour_slot(p_facility uuid, p_lead uuid, p_at timestamptz, p_duration integer default null,
                                      p_type public.tour_type default 'in_person', p_host uuid default null)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_taken integer;
  v_id    uuid;
  v_max   integer;
  v_dur   integer;
  s       record;
begin
  if auth.uid() is not null then
    raise exception 'book_tour_slot is for the service role' using errcode = 'insufficient_privilege';
  end if;
  if p_duration is not null and p_duration not between 15 and 240 then
    raise exception 'duration must be 15 to 240 minutes' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.leads l where l.id = p_lead and l.facility_id = p_facility) then
    raise exception 'lead not found at this facility' using errcode = 'no_data_found';
  end if;
  perform public.tours_lock(p_facility);
  if exists (select 1 from public.tour_hosts h where h.facility_id = p_facility and h.active) then
    select x.* into s from public.tour_slots(p_facility, now(), null, p_host, null) x where x.starts_at = p_at limit 1;
    if not found then
      raise exception 'That time is no longer open' using errcode = 'check_violation';
    end if;
    insert into public.tours (lead_id, at, duration_minutes, type, status, booked_by, host_id)
    values (p_lead, s.starts_at, extract(epoch from s.ends_at - s.starts_at)::integer / 60, coalesce(p_type, 'in_person'),
            'scheduled', 'ai', s.host_id)
    returning id into v_id;
    return v_id;
  end if;
  -- facilities_settings_r7_check (0009) keeps tours.slot_minutes within 15-240 and tours.max_concurrent within 1-50;
  -- whatever is stored, the length is still read as a whole number and clamped to 15-240 (tours_duration_minutes_check)
  -- and the capacity is at least 1, so no stored value can make every booking fail.
  v_dur := coalesce(p_duration,
                    (select least(greatest(coalesce(public.tours_setting_int(f.settings, 'slot_minutes'), 60), 15), 240)
                       from public.facilities f where f.id = p_facility),
                    60);
  v_max := (select public.tours_setting_int(f.settings, 'max_concurrent') from public.facilities f where f.id = p_facility);
  select count(*) into v_taken
    from public.tours t
   where t.facility_id = p_facility
     and t.status in ('requested', 'scheduled')
     and t.at < p_at + make_interval(mins => v_dur)
     and t.at + make_interval(mins => t.duration_minutes) > p_at;
  if v_taken >= greatest(coalesce(v_max, 1), 1) then
    return null;
  end if;
  insert into public.tours (lead_id, at, duration_minutes, type, status, booked_by)
  values (p_lead, p_at, v_dur, coalesce(p_type, 'in_person'), 'scheduled', 'ai')
  returning id into v_id;
  return v_id;
end
$$;

-- Moves a live tour (same UID, SEQUENCE + 1 by tg_30_tours_ical, rescheduled_from, reminder re-armed). The line
-- (service role) or the building's admissions team.
create function public.reschedule_tour(p_tour uuid, p_at timestamptz, p_host uuid default null)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r     public.tours;
  s     record;
  v_max integer;
  v_n   integer;
begin
  select * into r from public.tours where id = p_tour;
  if not found or (auth.uid() is not null and not public.is_facility_team(r.facility_id)) then
    raise exception 'tour not found' using errcode = 'no_data_found';
  end if;
  if r.status not in ('requested', 'scheduled') then
    raise exception 'Only a booked tour can be moved (this one is %)', r.status using errcode = 'check_violation';
  end if;
  perform public.tours_lock(r.facility_id);
  if exists (select 1 from public.tour_hosts h where h.facility_id = r.facility_id and h.active) then
    select x.* into s from public.tour_slots(r.facility_id, now(), null, p_host, p_tour) x where x.starts_at = p_at limit 1;
    if not found then
      raise exception 'That time is no longer open' using errcode = 'check_violation';
    end if;
    update public.tours
       set at = s.starts_at, host_id = s.host_id, duration_minutes = extract(epoch from s.ends_at - s.starts_at)::integer / 60,
           rescheduled_from = r.at, status = 'scheduled'
     where id = p_tour;
  else
    v_max := (select public.tours_setting_int(f.settings, 'max_concurrent') from public.facilities f where f.id = r.facility_id);
    select count(*) into v_n from public.tours t
     where t.facility_id = r.facility_id and t.id <> p_tour and t.status in ('requested', 'scheduled')
       and t.at < p_at + make_interval(mins => r.duration_minutes)
       and t.at + make_interval(mins => t.duration_minutes) > p_at;
    if v_n >= greatest(coalesce(v_max, 1), 1) or p_at < now() then
      raise exception 'That time is no longer open' using errcode = 'check_violation';
    end if;
    update public.tours set at = p_at, rescheduled_from = r.at, status = 'scheduled' where id = p_tour;
  end if;
  return p_tour;
end
$$;

create function public.cancel_tour(p_tour uuid, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.tours;
begin
  select * into r from public.tours where id = p_tour;
  if not found or (auth.uid() is not null and not public.is_facility_team(r.facility_id)) then
    raise exception 'tour not found' using errcode = 'no_data_found';
  end if;
  if r.status not in ('requested', 'scheduled') then
    raise exception 'Only a booked tour can be cancelled (this one is %)', r.status using errcode = 'check_violation';
  end if;
  update public.tours
     set status = 'cancelled', cancelled_at = now(), cancel_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300)
   where id = p_tour;
end
$$;

-- Busy blocks from a free/busy sync: deletes the connection's blocks overlapping [p_from, p_to) and inserts the new
-- ones (jsonb array of {start, end}; blocks outside the window are clipped), in one statement. Service role only.
create function public.replace_calendar_busy(p_connection uuid, p_from timestamptz, p_to timestamptz, p_blocks jsonb)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c   public.oauth_connections;
  v_n integer;
begin
  if auth.uid() is not null then
    raise exception 'replace_calendar_busy is for the service role' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.oauth_connections where id = p_connection;
  if not found or c.host_id is null then
    raise exception 'calendar connection not found' using errcode = 'no_data_found';
  end if;
  if p_to <= p_from or jsonb_typeof(coalesce(p_blocks, '[]'::jsonb)) <> 'array' then
    raise exception 'bad busy window' using errcode = 'check_violation';
  end if;
  with gone as (
    delete from public.calendar_busy b
     where b.connection_id = p_connection and b.starts_at < p_to and b.ends_at > p_from
  ), fresh as (
    insert into public.calendar_busy (facility_id, host_id, connection_id, starts_at, ends_at)
    select c.facility_id, c.host_id, p_connection, greatest(x.s, p_from), least(x.e, p_to)
      from (select (b ->> 'start')::timestamptz as s, (b ->> 'end')::timestamptz as e
              from jsonb_array_elements(coalesce(p_blocks, '[]'::jsonb)) b) x
     where x.e > x.s and x.s < p_to and x.e > p_from
    returning 1
  )
  select count(*) into v_n from fresh;
  update public.oauth_connections set last_synced_at = now(), status = 'active', last_error = null where id = p_connection;
  return v_n;
end
$$;

-- Events for a subscription feed (tour-feed function, service role): live tours plus tours cancelled in the last
-- 14 days, in the feed's buildings, the owner's own (scope mine) or all (scope building), while the owner still
-- works there. Nothing for an unknown or revoked token. Lead label "Pat D." only: no phone, no health detail, no notes.
create function public.tour_feed_events(p_token_hash text)
returns table (tour_id uuid, ical_uid text, ical_sequence integer, starts_at timestamptz, ends_at timestamptz,
               status public.tour_status, tour_type public.tour_type, lead_label text, facility_id uuid,
               facility_name text, updated_at timestamptz)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  fd public.calendar_feeds;
begin
  if auth.uid() is not null then
    raise exception 'tour_feed_events is for the service role' using errcode = 'insufficient_privilege';
  end if;
  select * into fd from public.calendar_feeds x where x.token_hash = p_token_hash and x.revoked_at is null;
  if not found then
    return;
  end if;
  update public.calendar_feeds set last_fetched_at = now() where id = fd.id;
  return query
    select t.id, t.ical_uid, t.ical_sequence, t.at, t.at + make_interval(mins => t.duration_minutes), t.status, t.type,
           (select case when array_length(w, 1) > 1 then w[1] || ' ' || left(w[array_length(w, 1)], 1) || '.'
                        else coalesce(w[1], 'Prospect') end
              from (select regexp_split_to_array(btrim(l.name), '\s+') as w) n),
           f.id, f.name, t.updated_at
      from public.tours t
      join public.leads l on l.id = t.lead_id
      join public.facilities f on f.id = t.facility_id
      join public.members m on m.org_id = f.org_id and m.user_id = fd.user_id
                           and m.role in ('owner', 'admin', 'director', 'staff')
                           and (m.role in ('owner', 'admin') or f.id = any (m.facility_ids))
     where f.org_id = fd.org_id
       and t.facility_id = any (fd.facility_ids)
       and (t.status in ('requested', 'scheduled') or (t.status = 'cancelled' and t.cancelled_at > now() - interval '14 days'))
       and (fd.scope = 'building' and m.role in ('owner', 'admin', 'director')
            or fd.scope = 'mine' and exists (select 1 from public.tour_hosts h where h.id = t.host_id and h.user_id = fd.user_id))
     order by t.at;
end
$$;

-- =============================================================================
-- 7. Contract-end erasure covers the new tables (body as in 0005 otherwise)
-- =============================================================================
create or replace function public.erase_org_records(p_org uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_t      text;
  v_n      bigint;
  v_counts jsonb := '{}'::jsonb;
  v_token  text := pg_catalog.gen_random_uuid()::text;
begin
  if p_org is null or not exists (select 1 from public.orgs o where o.id = p_org) then
    raise exception 'org % not found', p_org using errcode = 'no_data_found';
  end if;
  if coalesce(current_setting('evenline.erase_org', true), '') is distinct from p_org::text then
    raise exception 'Erasing org % needs "set local evenline.erase_org = ''%''" in the same transaction first', p_org, p_org
      using errcode = 'insufficient_privilege';
  end if;
  perform set_config('evenline.erase_token', v_token, true);
  insert into public.audit_log (org_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (p_org, public.current_actor(), auth.uid(), 'erase', 'orgs', p_org,
          jsonb_build_object('step', 'start', 'token', v_token));
  -- Children before parents.
  foreach v_t in array array['messages', 'case_events', 'grievances', 'case_tasks', 'service_ratings', 'reviews',
                             'outbound_messages', 'call_off_offers', 'tours', 'calendar_busy', 'oauth_connections',
                             'tour_exceptions', 'tour_availability', 'tour_hosts', 'calendar_feeds', 'cases', 'leads',
                             'call_offs', 'referral_partners', 'broadcasts', 'knowledge', 'members', 'conversations',
                             'contacts', 'residents', 'account_deletion_requests'] loop
    execute format('delete from public.%I where org_id = $1', v_t) using p_org;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object(v_t, v_n);
  end loop;
  delete from public.chat_rate_limits r
   where r.facility_id in (select f.id from public.facilities f where f.org_id = p_org);
  get diagnostics v_n = row_count;
  v_counts := v_counts || jsonb_build_object('chat_rate_limits', v_n);
  update public.facilities set settings = '{}'::jsonb where org_id = p_org and settings <> '{}'::jsonb;
  update public.orgs set settings = '{}'::jsonb where id = p_org and settings <> '{}'::jsonb;
  insert into public.audit_log (org_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (p_org, public.current_actor(), auth.uid(), 'erase', 'orgs', p_org,
          jsonb_build_object('step', 'done', 'deleted', v_counts));
  perform set_config('evenline.erase_org', '', true);
  perform set_config('evenline.erase_token', '', true);
  return v_counts;
end
$$;

-- =============================================================================
-- 8. Privileges and comments
-- =============================================================================
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('tours_lock', 'tg_tours_ical', 'is_own_tour_host', 'tg_tour_hosts_rules', 'tg_calendar_feeds_rules', 'tour_slots',
                        'open_tour_slots', 'book_tour_slot', 'reschedule_tour', 'cancel_tour', 'replace_calendar_busy',
                        'tour_feed_events', 'erase_org_records')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$$;
revoke all on function public.erase_org_records(uuid) from service_role;
revoke all on function public.tour_slots(uuid, timestamptz, integer, uuid, uuid) from service_role;
grant execute on function public.is_own_tour_host(uuid) to authenticated, service_role;
grant execute on function
  public.open_tour_slots(uuid, timestamptz, integer, uuid),
  public.reschedule_tour(uuid, timestamptz, uuid),
  public.cancel_tour(uuid, text)
  to authenticated, service_role;
grant execute on function
  public.book_tour_slot(uuid, uuid, timestamptz, integer, public.tour_type, uuid),
  public.replace_calendar_busy(uuid, timestamptz, timestamptz, jsonb),
  public.tour_feed_events(text)
  to service_role;

comment on table public.tour_hosts is 'Admissions people who give tours, with tour length, buffer and tours per slot (SPEC 3.8).';
comment on table public.tour_availability is 'Weekly tour windows per host, local time; dow 0 = Sunday.';
comment on table public.tour_exceptions is 'Date exceptions per host: time_off (all day when both times are null) or an extra window.';
comment on table public.oauth_connections is
  'Calendar free/busy (Google calendar.freebusy, Microsoft Calendars.ReadBasic) and Google Business Profile connections. Tokens live encrypted in oauth_secrets.';
comment on table public.oauth_secrets is
  'AES-GCM ciphertext of refresh tokens; the key (CALENDAR_TOKEN_KEY) exists only in the edge functions. Service role only.';
comment on table public.calendar_busy is 'Busy blocks from connected calendars: start and end only, never titles or attendees.';
comment on table public.calendar_feeds is 'Per-user iCalendar subscription feeds; only the sha256 of the token is stored.';
comment on function public.open_tour_slots(uuid, timestamptz, integer, uuid) is
  'Open tour starts (SPEC 3.8, same algorithm as concierge.js openSlots). At most 200 rows.';
comment on function public.book_tour_slot(uuid, uuid, timestamptz, integer, public.tour_type, uuid) is
  'Service role only. Books an open slot under a per-facility lock; "That time is no longer open" otherwise. Buildings without tour hosts keep the max_concurrent rule (null when full).';
comment on function public.reschedule_tour(uuid, timestamptz, uuid) is
  'Moves a booked tour to an open slot: same iCalendar UID, SEQUENCE + 1, reminder re-armed.';
comment on function public.cancel_tour(uuid, text) is 'Cancels a booked tour (SEQUENCE + 1; the feed shows it cancelled for 14 days).';
comment on function public.tour_feed_events(text) is
  'Service role only (tour-feed). Events of a live feed token; nothing for unknown or revoked tokens.';
