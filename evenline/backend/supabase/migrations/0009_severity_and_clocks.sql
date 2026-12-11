-- =============================================================================
-- Family Concierge 0009: severity words, the Minor SLA, records-request clocks and case tasks
-- =============================================================================
--   1. case_severity / severity_word; sla_interval gains P5 (5 days; the building's sla.minor_days applies).
--   2. Facility settings for round 7 are checked (sla.minor_days, ratings.cooldown_hours, holidays, records,
--      compliance.certified_snf, tours.horizon_days / lead_minutes / slot_minutes / max_concurrent).
--   3. Time arithmetic shared with concierge.js and _shared/records.ts: add_excluded_hours (weekends and holidays
--      do not count), add_business_hours (office hours only), records_clock (42 CFR 483.10(g)(2), 484.110(e),
--      45 CFR 164.524, state rules).
--   4. cases gain the regulatory clock columns; tg_22_cases_clock fills them and the Minor SLA. A regulatory due
--      time overrides the SLA (the earlier wins). Signed-in users cannot write the clock columns.
--   5. case_tasks: the records callback ("find out exactly what they're looking for") and service-recovery calls.
--   6. care_packs: medical_records routes to Medical Records (SNF) or Administration (every other pack).
--   7. outbound_messages: purposes for ratings, tours, review alerts and records reminders.
-- =============================================================================

-- =============================================================================
-- 1. Severity
-- =============================================================================
create function public.case_severity(p public.case_priority)
returns smallint
language sql immutable parallel safe
set search_path = ''
as $$
  select (6 - substr(p::text, 2)::integer)::smallint
$$;

create function public.severity_word(p public.case_priority)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case p when 'P1' then 'Emergency' when 'P2' then 'Urgent' when 'P3' then 'Routine' when 'P4' then 'Low' else 'Minor' end
$$;

-- SLA targets: severity 5 (P1) 15 min, 4 (P2) 2 h, 3 (P3) 24 h, 2 (P4) 72 h, 1 (P5) 5 days (the building's
-- sla.minor_days, 1-14, is applied by tg_22_cases_clock).
create or replace function public.sla_interval(p_priority public.case_priority)
returns interval
language sql immutable parallel safe
set search_path = ''
as $$
  select case p_priority
           when 'P1' then interval '15 minutes'
           when 'P2' then interval '2 hours'
           when 'P3' then interval '24 hours'
           when 'P4' then interval '72 hours'
           else           interval '5 days'
         end
$$;

-- =============================================================================
-- 2. Facility settings (shape documented in README "Facility settings")
-- =============================================================================
create function public.jsonb_int_between(p jsonb, p_lo integer, p_hi integer)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select p is null or jsonb_typeof(p) = 'null'
      or (jsonb_typeof(p) = 'number' and (p #>> '{}') ~ '^[0-9]+$' and (p #>> '{}')::numeric between p_lo and p_hi)
$$;

create function public.facility_settings_r7_ok(s jsonb)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select public.jsonb_int_between(s #> '{sla,minor_days}', 1, 14)
     and public.jsonb_int_between(s #> '{ratings,cooldown_hours}', 0, 168)
     and public.jsonb_int_between(s #> '{tours,horizon_days}', 1, 60)
     and public.jsonb_int_between(s #> '{tours,lead_minutes}', 0, 2880)
     and public.jsonb_int_between(s #> '{tours,slot_minutes}', 15, 240)
     and public.jsonb_int_between(s #> '{tours,max_concurrent}', 1, 50)
     and public.jsonb_int_between(s #> '{records,access_hours}', 1, 720)
     and public.jsonb_int_between(s #> '{records,copies_days}', 1, 30)
     and coalesce(s #>> '{records,access_basis}', 'excluded') in ('excluded', 'calendar')
     and coalesce(s #>> '{records,copies_basis}', 'excluded') in ('excluded', 'calendar')
     and (s #> '{compliance,certified_snf}' is null or jsonb_typeof(s #> '{compliance,certified_snf}') in ('boolean', 'null'))
     and (s -> 'holidays' is null or jsonb_typeof(s -> 'holidays') = 'null'
          or (jsonb_typeof(s -> 'holidays') = 'array'
              and not exists (select 1 from jsonb_array_elements(s -> 'holidays') h
                               where jsonb_typeof(h) <> 'string'
                                  or (h #>> '{}') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$')))
     and (s #> '{records,office_hours}' is null or jsonb_typeof(s #> '{records,office_hours}') = 'null'
          or (jsonb_typeof(s #> '{records,office_hours}') = 'object'
              and coalesce(s #>> '{records,office_hours,start}', '08:00') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              and coalesce(s #>> '{records,office_hours,end}', '17:00') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              and coalesce(s #>> '{records,office_hours,start}', '08:00') < coalesce(s #>> '{records,office_hours,end}', '17:00')
              and (s #> '{records,office_hours,days}' is null
                   or (jsonb_typeof(s #> '{records,office_hours,days}') = 'array'
                       and not exists (select 1 from jsonb_array_elements(s #> '{records,office_hours,days}') d
                                        where jsonb_typeof(d) <> 'number' or (d #>> '{}') !~ '^[1-7]$')))))
$$;

-- tours.slot_minutes and tours.max_concurrent date from 0003, when the database never read them (the line clamped
-- them itself), so a building may already hold one the check refuses (300, 0, "45", "two"). Before the check is
-- added, such a value is rewritten the way bookings read it (0011: tours_setting_int): a whole number or a digit
-- string becomes that number, clamped into range (15-240, 1-50); anything else is removed, so the default applies
-- (60, 1). The migration cannot fail on these values.
create function public.facility_settings_r7_fix(s jsonb)
returns jsonb
language sql immutable parallel safe
set search_path = ''
as $$
  with k (key, lo, hi) as (values ('slot_minutes', 15, 240), ('max_concurrent', 1, 50)),
  bad as (
    select k.key,
           case when (s #>> array['tours', k.key]) ~ '^\s*[0-9]{1,6}\s*$'
                then to_jsonb(least(greatest(btrim(s #>> array['tours', k.key])::integer, k.lo), k.hi)) end as val
      from k
     where jsonb_typeof(s -> 'tours') = 'object'
       and not public.jsonb_int_between(s #> array['tours', k.key], k.lo, k.hi)
  )
  select case when not exists (select 1 from bad) then s
              else jsonb_set(s, '{tours}', ((s -> 'tours') - array(select b.key from bad b))
                                           || coalesce((select jsonb_object_agg(b.key, b.val) from bad b where b.val is not null), '{}'))
         end
$$;

update public.facilities set settings = public.facility_settings_r7_fix(settings) where not public.facility_settings_r7_ok(settings);

alter table public.facilities add constraint facilities_settings_r7_check check (public.facility_settings_r7_ok(settings));

-- The building's holidays (records clocks, tours): the `holidays` setting, else the US federal holidays (observed).
create function public.facility_holidays(p_settings jsonb)
returns date[]
language sql immutable parallel safe
set search_path = ''
as $$
  select case
           when jsonb_typeof(p_settings -> 'holidays') = 'array'
             then coalesce((select array_agg((h #>> '{}')::date order by 1) from jsonb_array_elements(p_settings -> 'holidays') h), '{}')
           else array['2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07',
                      '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15',
                      '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-10-11', '2027-11-11', '2027-11-25',
                      '2027-12-24', '2027-12-31']::date[]
         end
$$;

-- =============================================================================
-- 3. Time arithmetic (identical to concierge.js and _shared/records.ts; local time of the facility)
-- =============================================================================
-- Walk forward in local time; Saturdays, Sundays and holiday dates do not count. A request made on an excluded
-- day starts counting at 00:00 of the next counted day. (US DST changes fall on Sundays, which are excluded.)
create function public.add_excluded_hours(p_start timestamptz, p_hours numeric, p_tz text, p_holidays date[])
returns timestamptz
language plpgsql stable
set search_path = ''
as $$
declare
  v_t     timestamp;
  v_next  timestamp;
  v_left  numeric := p_hours * 3600;
  v_avail numeric;
  v_hol   date[] := coalesce(p_holidays, '{}');
begin
  if p_start is null or p_hours is null then
    return null;
  end if;
  v_t := p_start at time zone p_tz;
  for i in 1 .. 4000 loop
    v_next := date_trunc('day', v_t) + interval '1 day';
    if extract(isodow from v_t) in (6, 7) or v_t::date = any (v_hol) then
      v_t := v_next;
      continue;
    end if;
    v_avail := extract(epoch from v_next - v_t);
    if v_left <= v_avail then
      return (v_t + make_interval(secs => v_left)) at time zone p_tz;
    end if;
    v_left := v_left - v_avail;
    v_t := v_next;
  end loop;
  return v_t at time zone p_tz;
end
$$;

-- Count only time inside office hours (p_open..p_close) on office days (ISO 1 = Monday .. 7 = Sunday) that are not
-- holidays.
create function public.add_business_hours(p_start timestamptz, p_hours numeric, p_tz text, p_holidays date[],
                                          p_days integer[], p_open time, p_close time)
returns timestamptz
language plpgsql stable
set search_path = ''
as $$
declare
  v_t     timestamp;
  v_day   timestamp;
  v_open  timestamp;
  v_close timestamp;
  v_left  numeric := p_hours * 3600;
  v_avail numeric;
  v_hol   date[] := coalesce(p_holidays, '{}');
  v_days  integer[] := coalesce(p_days, array[1, 2, 3, 4, 5]);
begin
  if p_start is null or p_hours is null then
    return null;
  end if;
  v_t := p_start at time zone p_tz;
  for i in 1 .. 4000 loop
    v_day := date_trunc('day', v_t);
    if not (extract(isodow from v_day)::integer = any (v_days)) or v_day::date = any (v_hol) then
      v_t := v_day + interval '1 day';
      continue;
    end if;
    v_open := v_day + coalesce(p_open, time '08:00');
    v_close := v_day + coalesce(p_close, time '17:00');
    if v_t < v_open then
      v_t := v_open;
    end if;
    if v_t >= v_close then
      v_t := v_day + interval '1 day';
      continue;
    end if;
    v_avail := extract(epoch from v_close - v_t);
    if v_left <= v_avail then
      return (v_t + make_interval(secs => v_left)) at time zone p_tz;
    end if;
    v_left := v_left - v_avail;
    v_t := v_day + interval '1 day';
  end loop;
  return v_t at time zone p_tz;
end
$$;

-- The regulatory clock for a records request (SPEC "Records requests"). callback = the earlier of 4 office hours
-- and two hours before access is due, but never sooner than 15 minutes after the request.
create function public.records_clock(p_care public.care_type, p_received timestamptz, p_settings jsonb, p_tz text)
returns table (rule_key text, rule_label text, access_due_at timestamptz, copies_due_at timestamptz, callback_due_at timestamptz)
language plpgsql stable
set search_path = ''
as $$
declare
  s          jsonb := coalesce(p_settings, '{}'::jsonb);
  v_hol      date[] := public.facility_holidays(s);
  v_cert     boolean := coalesce((s #>> '{compliance,certified_snf}')::boolean, true);
  v_access   numeric;
  v_copies   numeric;
  v_days     integer[];
  v_snf      constant text := 'Federal nursing-home rule: access within 24 hours (excluding weekends and holidays); copies within 2 working days.';
begin
  if p_received is null then
    return;
  end if;
  if p_care = 'snf' or (p_care = 'ccrc' and v_cert) then
    rule_key := 'cfr483_10g2';
    rule_label := v_snf || case when p_care = 'ccrc' then ' (health center)' else '' end;
    access_due_at := public.add_excluded_hours(p_received, 24, p_tz, v_hol);
    copies_due_at := public.add_excluded_hours(p_received, 48, p_tz, v_hol);
  elsif p_care = 'home' then
    rule_key := 'cfr484_110e';
    rule_label := 'Home health rule: free of charge at the next home visit or within 4 business days, whichever comes first.';
    access_due_at := public.add_excluded_hours(p_received, 96, p_tz, v_hol);
    copies_due_at := access_due_at;
  elsif p_care = 'hospice' then
    rule_key := 'hipaa_164_524';
    rule_label := 'HIPAA right of access: as soon as practicable, no later than 15 calendar days (the 2026 rule; until July 19, 2027 the legal limit is 30 days).';
    access_due_at := ((p_received at time zone p_tz) + interval '15 days') at time zone p_tz;
    copies_due_at := access_due_at;
  elsif (s #>> '{records,access_hours}') is not null then
    rule_key := 'state_custom';
    rule_label := coalesce(nullif(btrim(s #>> '{records,label}'), ''), 'State rule');
    v_access := (s #>> '{records,access_hours}')::numeric;
    v_copies := coalesce((s #>> '{records,copies_days}')::numeric, 2) * 24;
    access_due_at := case when s #>> '{records,access_basis}' = 'calendar'
                          then ((p_received at time zone p_tz) + make_interval(secs => v_access * 3600)) at time zone p_tz
                          else public.add_excluded_hours(p_received, v_access, p_tz, v_hol) end;
    copies_due_at := case when s #>> '{records,copies_basis}' = 'calendar'
                          then ((p_received at time zone p_tz) + make_interval(secs => v_copies * 3600)) at time zone p_tz
                          else public.add_excluded_hours(p_received, v_copies, p_tz, v_hol) end;
  else
    rule_key := 'state_default';
    rule_label := 'Your state''s rule applies. Default: the nursing-home clock (24 hours excluding weekends and holidays; copies in 2 working days). Check your state''s rule in Settings.';
    access_due_at := public.add_excluded_hours(p_received, 24, p_tz, v_hol);
    copies_due_at := public.add_excluded_hours(p_received, 48, p_tz, v_hol);
  end if;
  select coalesce(array_agg((d #>> '{}')::integer), array[1, 2, 3, 4, 5])
    into v_days
    from jsonb_array_elements(case when jsonb_typeof(s #> '{records,office_hours,days}') = 'array'
                                   then s #> '{records,office_hours,days}' else '[]'::jsonb end) d;
  callback_due_at := greatest(p_received + interval '15 minutes',
                              least(public.add_business_hours(p_received, 4, p_tz, v_hol, v_days,
                                                              coalesce((s #>> '{records,office_hours,start}')::time, time '08:00'),
                                                              coalesce((s #>> '{records,office_hours,end}')::time, time '17:00')),
                                    access_due_at - interval '2 hours'));
  return next;
end
$$;

-- =============================================================================
-- 4. Case clocks
-- =============================================================================
alter table public.cases
  add column regulatory_rule        text,
  add column regulatory_label       text,
  add column regulatory_due_at      timestamptz,
  add column copies_due_at          timestamptz,
  add column callback_due_at        timestamptz,
  add column regulatory_reminded_at timestamptz;
create index cases_regulatory_due_idx on public.cases (regulatory_due_at)
  where regulatory_due_at is not null and status in ('new', 'assigned', 'in_progress');

create function public.is_records_category(p_category text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select lower(btrim(coalesce(p_category, ''))) in ('medical_records', 'records', 'records_request')
$$;

-- Runs after tg_20_cases_rules (which sets the priority's SLA) and before tg_25_cases_care_rules:
--   * severity 1 (P5): due = created (or re-prioritised) + the building's sla.minor_days (default 5, 1-14);
--   * a records request gets its regulatory clock (records_clock in the facility's time zone, from created_at);
--   * a regulatory due time overrides the SLA: sla_due_at = the earlier of the two;
--   * signed-in users cannot write the clock columns (as with sla_due_at): they are restored / recomputed.
create function public.tg_cases_clock()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  f       record;
  k       record;
  v_fresh boolean := tg_op = 'INSERT' or new.priority is distinct from old.priority;
begin
  if v_uid is not null then
    if tg_op = 'INSERT' then
      new.regulatory_rule := null; new.regulatory_label := null; new.regulatory_due_at := null;
      new.copies_due_at := null; new.callback_due_at := null; new.regulatory_reminded_at := null;
    else
      new.regulatory_rule := old.regulatory_rule; new.regulatory_label := old.regulatory_label;
      new.regulatory_due_at := old.regulatory_due_at; new.copies_due_at := old.copies_due_at;
      new.callback_due_at := old.callback_due_at; new.regulatory_reminded_at := old.regulatory_reminded_at;
    end if;
  end if;
  if not v_fresh and not (public.is_records_category(new.category) and new.regulatory_due_at is null) then
    return new;
  end if;
  select x.care_type, x.settings, x.timezone into f from public.facilities x where x.id = new.facility_id;
  if new.priority = 'P5' and v_fresh then
    new.sla_due_at := (case when tg_op = 'INSERT' then new.created_at else now() end)
                      + make_interval(days => least(greatest(coalesce((f.settings #>> '{sla,minor_days}')::integer, 5), 1), 14));
    new.next_escalation_at := new.sla_due_at;
  end if;
  if public.is_records_category(new.category) and new.regulatory_due_at is null then
    select * into k from public.records_clock(f.care_type, new.created_at, f.settings, f.timezone);
    new.regulatory_rule := k.rule_key;
    new.regulatory_label := k.rule_label;
    new.regulatory_due_at := k.access_due_at;
    new.copies_due_at := k.copies_due_at;
    new.callback_due_at := k.callback_due_at;
  end if;
  if new.regulatory_due_at is not null and new.sla_due_at > new.regulatory_due_at then
    new.sla_due_at := new.regulatory_due_at;
    new.next_escalation_at := least(coalesce(new.next_escalation_at, new.sla_due_at), new.sla_due_at);
  end if;
  return new;
end
$$;

create trigger tg_22_cases_clock before insert or update on public.cases
  for each row execute function public.tg_cases_clock();

-- =============================================================================
-- 5. Case tasks
-- =============================================================================
create table public.case_tasks (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  facility_id  uuid not null,
  case_id      uuid not null,
  kind         text not null check (kind in ('records_callback', 'service_recovery_call', 'other')),
  title        text not null check (length(btrim(title)) between 1 and 300),
  due_at       timestamptz,
  done_at      timestamptz,
  done_by      uuid references auth.users (id),
  reminded_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (case_id, facility_id) references public.cases (id, facility_id) on delete cascade
);
create index case_tasks_case_idx on public.case_tasks (case_id);
create index case_tasks_due_idx on public.case_tasks (due_at) where done_at is null and reminded_at is null;

create trigger tg_10_fill_tenant before insert or update on public.case_tasks
  for each row execute function public.tg_fill_tenant('cases', 'case_id');
create trigger tg_90_updated_at before update on public.case_tasks
  for each row execute function public.tg_set_updated_at();
create trigger tg_audit after insert or update or delete on public.case_tasks
  for each row execute function public.tg_audit_row_change();
create trigger tg_05_keep_records before delete on public.case_tasks
  for each row execute function public.tg_case_records_keep();

-- Signed-in users mark tasks done (done_by is themselves) and may not move the due time or reminder state.
create function public.tg_case_tasks_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.case_id := old.case_id; new.kind := old.kind; new.due_at := old.due_at; new.reminded_at := old.reminded_at;
    new.created_at := old.created_at;
  else
    new.reminded_at := null; new.created_at := now();
  end if;
  if new.done_at is not null and (tg_op = 'INSERT' or old.done_at is null) then
    new.done_by := v_uid;
  elsif new.done_at is null then
    new.done_by := null;
  end if;
  return new;
end
$$;
create trigger tg_20_case_tasks_rules before insert or update on public.case_tasks
  for each row execute function public.tg_case_tasks_rules();

-- A records request gets its callback task when its clock is set (never pauses the clock).
create function public.tg_cases_records_task()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.callback_due_at is not null
     and not exists (select 1 from public.case_tasks t where t.case_id = new.id and t.kind = 'records_callback') then
    insert into public.case_tasks (case_id, facility_id, kind, title, due_at)
    values (new.id, new.facility_id, 'records_callback', 'Call back: find out exactly what they''re looking for', new.callback_due_at);
  end if;
  return null;
end
$$;
create trigger tg_cases_records_task after insert or update of callback_due_at on public.cases
  for each row execute function public.tg_cases_records_task();

alter table public.case_tasks enable row level security;
revoke all on table public.case_tasks from public, anon, authenticated;
grant select, insert, update on table public.case_tasks to authenticated;
grant select, insert, update, delete on table public.case_tasks to service_role;
revoke truncate on table public.case_tasks from public, anon, authenticated, service_role;

create policy case_tasks_select on public.case_tasks for select to authenticated
  using (exists (select 1 from public.cases c where c.id = case_tasks.case_id
                  and public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id)
                  and public.facility_role(c.facility_id) <> 'family'));
create policy case_tasks_insert on public.case_tasks for insert to authenticated
  with check (exists (select 1 from public.cases c where c.id = case_tasks.case_id
                       and public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id)
                       and public.facility_role(c.facility_id) <> 'family'));
create policy case_tasks_update on public.case_tasks for update to authenticated
  using (exists (select 1 from public.cases c where c.id = case_tasks.case_id
                  and public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id)
                  and public.facility_role(c.facility_id) <> 'family'))
  with check (exists (select 1 from public.cases c where c.id = case_tasks.case_id
                       and public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id)
                       and public.facility_role(c.facility_id) <> 'family'));

-- =============================================================================
-- 6. Care packs: records requests
-- =============================================================================
update public.care_packs
   set intents = intents || jsonb_build_object('medical_records',
         case when care_type = 'snf' then 'Medical Records' else emergency_rules ->> 'allegation_department' end);

-- =============================================================================
-- 7. Outbound purposes (every 0003 value plus round 7)
-- =============================================================================
alter table public.outbound_messages drop constraint if exists outbound_messages_purpose_check;
alter table public.outbound_messages add constraint outbound_messages_purpose_check
  check (purpose in ('reply', 'emergency_page', 'escalation', 'case_alert', 'handoff', 'call_off_offer', 'call_off_update',
                     'scheduler_alert', 'review_request', 'service_recovery', 'lead_alert', 'broadcast',
                     'allegation_page', 'call_off_confirm', 'security_alert',
                     'rating_request', 'tour_confirmation', 'tour_reminder', 'review_alert', 'records_reminder', 'rating_alert'));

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
      and p.proname in ('case_severity', 'severity_word', 'jsonb_int_between', 'facility_settings_r7_ok', 'facility_holidays',
                        'facility_settings_r7_fix', 'add_excluded_hours', 'add_business_hours', 'records_clock', 'is_records_category',
                        'tg_cases_clock', 'tg_case_tasks_rules', 'tg_cases_records_task')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$$;
grant execute on function
  public.case_severity(public.case_priority),
  public.severity_word(public.case_priority),
  public.facility_holidays(jsonb),
  public.add_excluded_hours(timestamptz, numeric, text, date[]),
  public.add_business_hours(timestamptz, numeric, text, date[], integer[], time, time),
  public.records_clock(public.care_type, timestamptz, jsonb, text),
  public.is_records_category(text),
  public.jsonb_int_between(jsonb, integer, integer),
  public.facility_settings_r7_ok(jsonb)
  to authenticated, service_role;

comment on function public.case_severity(public.case_priority) is 'Severity shown to users: 6 - the P-number (P1 = 5 Emergency ... P5 = 1 Minor).';
comment on function public.records_clock(public.care_type, timestamptz, jsonb, text) is
  'Records-request clock (42 CFR 483.10(g)(2) / 484.110(e) / 45 CFR 164.524 / state). Mirrors concierge.js recordsClock and _shared/records.ts.';
comment on table public.case_tasks is
  'Follow-up tasks on a case: the records callback (never pauses the regulatory clock) and service-recovery calls.';
