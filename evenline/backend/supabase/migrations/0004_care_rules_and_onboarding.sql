-- =============================================================================
-- Evenline 0004: shared care rules (feedback exclusions, grievance resolve gate, allegation routing and lock)
-- and onboarding keys
-- =============================================================================
-- What this migration adds or changes, by area:
--   Feedback    cases.sensitive / sensitive_reason. No satisfaction rating and no review request, ever, for a
--               grievance, an abuse/neglect/exploitation/mistreatment allegation, any P1, a crisis or
--               self-harm case, a death / possible death / end-of-life case, or a case flagged sensitive.
--               The flag is set automatically and is sticky (a P1 lowered to P2 stays excluded). Enforced on
--               the case row (satisfaction, review_requested_at), in rate_case() and on outbound_messages
--               (purpose review_request). Every other resolved case may be rated, and every family that
--               rates gets the same review request (no gating on the score): settings.reputation.ask_all
--               can no longer be false.
--   Grievances  Resolving (not only closing) a grievance or an allegation needs the written investigation
--               summary and the decision on the grievance record. A grievance cannot be created resolved.
--               Once the case is resolved or closed, that written record cannot be emptied (corrections to
--               other wording are allowed and audited), and a closed case's grievance record stays closed.
--   Records     Grievance and allegation cases, their grievance records and their timelines are never
--               deleted or truncated, by any role in normal operation (signed-in staff, the service role,
--               the database owner or a superuser). The one way out is erase_org_records() at contract end:
--               database owner only, named in a transaction setting first, and written to the audit log.
--   Allegations Every pack gets an "Administration" department; abuse_allegation routes there in all seven
--               packs (no facility override). A case filed with, or later given, an allegation category is
--               moved to the pack's allegation department, made P1 and put on the grievance log.
--               cases.is_allegation records that it has been an allegation; the server sets it and nobody
--               can clear it. From then on, open or resolved, the case cannot leave the allegation categories,
--               cannot drop below P1, cannot leave the grievance log and cannot leave the allegation
--               department: an UPDATE that tries is refused, by any role in normal operation (signed-in
--               staff, the service role, the database owner or a superuser). A session that turns triggers
--               off (session_replication_role = replica, or ALTER TABLE ... DISABLE TRIGGER) or drops a
--               constraint is outside what the database can enforce; the check constraint
--               cases_allegation_sticky still refuses most single-field changes there (section 7).
--               A wrongly filed allegation is resolved with the investigation's
--               written finding, never recategorised. Pack emergency_rules name who is paged: the
--               administrator / executive director (agency, center director) and the clinical lead (DON,
--               Health & Wellness Director, Clinical Manager, Program Director, Clinical Director). That
--               clinical lead (a director of the pack's clinical department) can see Administration cases.
--   Onboarding  orgs.slug and facilities.slug (stable keys for tools/provision.ts).
-- Conventions are the same as 0001 (SECURITY DEFINER helpers with an empty search_path, no PHI in audit).
-- =============================================================================

-- =============================================================================
-- 1. Shared rule helpers (the console and the edge functions use the same lists; see README "Shared rules")
-- =============================================================================

-- Abuse, neglect, exploitation or mistreatment allegation categories / intents.
create function public.is_allegation_category(p_category text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(lower(btrim(p_category)) in (
    'abuse_allegation', 'allegation', 'abuse', 'neglect', 'neglect_allegation', 'exploitation',
    'exploitation_allegation', 'mistreatment', 'mistreatment_allegation'), false)
$$;

-- True for null or text with nothing visible in it (spaces, tabs, line breaks, no-break and zero-width spaces).
-- Wherever a written record is required: the resolve gate, the grievance close gate, the "cannot be emptied"
-- guard (sections 4 and 9). btrim() alone strips only spaces, so a lone tab used to count as written.
-- Redefined in 0005: written = at least one letter or digit in any script, the same under any ctype.
create function public.is_blank(p_text text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select p_text is null or p_text !~ '[^[:space:]  ᠎ -​    ⁠　﻿]'
$$;

-- Why a case never gets a satisfaction rating or a review request, from its current fields
-- ('allegation' | 'grievance' | 'crisis' | 'end_of_life' | 'p1', most specific first), or null. Cases flagged
-- by hand carry sensitive_reason 'flagged' (see tg_cases_care_rules).
create function public.feedback_block_reason(p_is_grievance boolean, p_category text, p_priority public.case_priority)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
           when public.is_allegation_category(p_category) then 'allegation'
           when coalesce(p_is_grievance, false) then 'grievance'
           when lower(btrim(coalesce(p_category, ''))) in ('crisis', 'behavioral_crisis', 'self_harm', 'suicide',
                                                           'suicide_risk', 'mental_health_crisis') then 'crisis'
           when lower(btrim(coalesce(p_category, ''))) in ('death', 'death_notification', 'possible_death',
                                                           'end_of_life', 'symptom_crisis', 'bereavement') then 'end_of_life'
           when p_priority = 'P1' then 'p1'
         end
$$;

-- Plain-language reason for error messages and the console ("it is …").
create function public.feedback_block_label(p_reason text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case p_reason
           when 'grievance'   then 'a grievance'
           when 'allegation'  then 'an allegation of abuse, neglect, exploitation or mistreatment'
           when 'p1'          then 'a P1 (emergency) case'
           when 'crisis'      then 'a crisis or self-harm case'
           when 'end_of_life' then 'a death or end-of-life case'
           when 'flagged'     then 'flagged sensitive'
           else 'excluded from feedback requests'
         end
$$;

-- =============================================================================
-- 2. Columns
-- =============================================================================
alter table public.cases
  add column sensitive        boolean not null default false,
  add column sensitive_reason text check (sensitive_reason in ('grievance', 'allegation', 'p1', 'crisis', 'end_of_life', 'flagged')),
  add column is_allegation    boolean not null default false;
comment on column public.cases.sensitive is
  'No satisfaction rating and no review request, ever. Set automatically for grievances, allegations, P1, crisis '
  'and death / end-of-life cases, or by staff; once set it cannot be cleared.';
comment on column public.cases.sensitive_reason is
  'grievance | allegation | p1 | crisis | end_of_life | flagged (set by staff). Server-maintained.';
comment on column public.cases.is_allegation is
  'True once the case has had an abuse / neglect / exploitation / mistreatment category. Server-maintained and '
  'sticky (tg_12_cases_allegation): the case then stays an allegation, P1, on the grievance log and in the '
  'pack''s allegation department, open or resolved, for any role in normal operation. Check constraint: '
  'cases_allegation_sticky (section 7).';

alter table public.orgs add column slug text check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 64);
create unique index orgs_slug_uidx on public.orgs (slug) where slug is not null;
alter table public.facilities add column slug text check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 64);
create unique index facilities_org_slug_uidx on public.facilities (org_id, slug) where slug is not null;
comment on column public.orgs.slug is 'Stable onboarding key (tools/provision.ts derives row ids from it).';
comment on column public.facilities.slug is 'Stable onboarding key, unique within the org.';

-- No review gating: every family that rates gets the same review request.
alter table public.facilities add constraint facilities_reputation_no_gating
  check (coalesce(settings #>> '{reputation,ask_all}', 'true') <> 'false');

-- =============================================================================
-- 3. Care packs: Administration department, allegation routing and who is paged
-- =============================================================================
update public.care_packs p
   set departments = case when p.departments ? 'Administration' then p.departments
                          else p.departments || '["Administration"]'::jsonb end,
       intents = p.intents || '{"abuse_allegation": "Administration"}'::jsonb,
       emergency_rules = p.emergency_rules || jsonb_build_object(
         'allegation_department', 'Administration',
         'allegation_page_roles', jsonb_build_array('administrator', 'clinical_lead'),
         'administrator_title', v.administrator_title,
         'clinical_lead_role', v.clinical_lead_role,
         'clinical_lead_title', v.clinical_lead_title)
  from (values
          ('snf',     'Administrator',      'don',               'Director of Nursing'),
          ('alf',     'Executive Director', 'wellness_director', 'Health & Wellness Director'),
          ('mc',      'Executive Director', 'wellness_director', 'Health & Wellness Director'),
          ('ccrc',    'Executive Director', 'don',               'Director of Nursing (Health Center)'),
          ('home',    'Agency Director',    'clinical_manager',  'Clinical Manager'),
          ('hospice', 'Administrator',      'clinical_director', 'Clinical Director'),
          ('adc',     'Center Director',    'program_director',  'Program Director')
       ) as v(care_type, administrator_title, clinical_lead_role, clinical_lead_title)
 where p.care_type = v.care_type::public.care_type;

alter table public.care_packs add constraint care_packs_allegation_route check (
  departments ? (emergency_rules ->> 'allegation_department')
  and intents ->> 'abuse_allegation' = emergency_rules ->> 'allegation_department'
  and lower(emergency_rules ->> 'allegation_department') not in ('business office', 'billing')
  and emergency_rules ? 'administrator_title'
  and emergency_rules ? 'clinical_lead_role'
  and emergency_rules ? 'clinical_lead_title');

-- Departments of a facility (0003, tenant-scoped) plus the pack's allegation department, which a facility's
-- settings.departments override can never drop.
create or replace function public.facility_departments(p_facility uuid)
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select d.deps || case when a.dep is null or a.dep = any (d.deps) then '{}'::text[] else array[a.dep] end
    from public.facilities f
    join public.care_packs p on p.care_type = f.care_type
    cross join lateral (
      select array(
        select jsonb_array_elements_text(
          case when jsonb_typeof(f.settings -> 'departments') = 'array'
                    and jsonb_array_length(f.settings -> 'departments') > 0
               then f.settings -> 'departments'
               else p.departments end)) as deps) d
    cross join lateral (select p.emergency_rules ->> 'allegation_department' as dep) a
    where f.id = p_facility
      and ((select auth.uid()) is null
           or exists (select 1 from public.members m where m.org_id = f.org_id and m.user_id = (select auth.uid())))), '{}')
$$;

-- Intent -> department. Allegations always go to the pack's allegation department (no facility override).
create or replace function public.route_intent(p_facility uuid, p_intent text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case when public.is_allegation_category(p_intent)
              then coalesce(p.emergency_rules ->> 'allegation_department', 'Administration')
              else coalesce(f.settings -> 'routing' ->> p_intent, p.intents ->> p_intent, p.intents ->> 'other') end
  from public.facilities f
  join public.care_packs p on p.care_type = f.care_type
  where f.id = p_facility
    and ((select auth.uid()) is null
         or exists (select 1 from public.members m where m.org_id = f.org_id and m.user_id = (select auth.uid())))
$$;

-- Case visibility (0001) plus: a director of the pack's clinical department (DON, Health & Wellness Director,
-- Clinical Manager, Program Director, Clinical Director) sees the allegation department's cases, because
-- allegations page them alongside the administrator.
create or replace function public.can_view_case(p_facility uuid, p_department text, p_status public.case_status,
                                                p_assignee uuid, p_contact uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select case m.role
             when 'owner'    then true
             when 'admin'    then true
             when 'director' then p_department = any (m.departments) or p_assignee is not distinct from m.user_id
                                  or (p_department = (p.emergency_rules ->> 'allegation_department')
                                      and (p.emergency_rules ->> 'clinical_department') = any (m.departments))
             when 'staff'    then p_department = any (m.departments) or p_assignee is not distinct from m.user_id
             when 'oncall'   then p_status not in ('resolved', 'closed') or p_assignee is not distinct from m.user_id
             when 'family'   then p_contact is not null and p_contact = m.contact_id
             else false
           end
    from public.facilities f
    join public.care_packs p on p.care_type = f.care_type
    join public.members m on m.org_id = f.org_id and m.user_id = (select auth.uid())
    where f.id = p_facility
      and (m.role in ('owner', 'admin') or p_facility = any (m.facility_ids))
    limit 1
  ), false)
$$;

-- =============================================================================
-- 4. Case triggers
-- =============================================================================

-- Runs before tg_15_cases_department and tg_20_cases_rules (name order), so the P1 clock is computed for it.
-- Allegations are P1, on the grievance log in every pack, and always sit in the pack's allegation department
-- (Administration): the administrator (abuse coordinator) owns them.
--   * A new allegation, or a case recategorised as one, is moved there, made P1 and put on the grievance log
--     (whatever priority or department the writer sent), and cases.is_allegation is set.
--   * is_allegation is sticky: any value a writer sends is replaced, and once true it stays true.
--   * Once it is set (or the old row had an allegation category), the case stays one, open or resolved. An
--     UPDATE that changes the category to a non-allegation category, the priority below P1, the department
--     away from the allegation department, or takes it off the grievance log is refused, alone or combined,
--     by any role in normal operation (staff, the clinical lead, the service role, the database owner, a
--     superuser). Moving between allegation categories (abuse -> neglect) is allowed. Resolving and closing
--     still need the written record (tg_25_cases_care_rules; closing also the closed grievance record, 0001).
--     Deleting the case is refused too (section 9).
create function public.tg_cases_allegation()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_was boolean := tg_op = 'UPDATE' and (old.is_allegation or public.is_allegation_category(old.category));
  v_dep text;
begin
  new.is_allegation := v_was or public.is_allegation_category(new.category);
  if not new.is_allegation then
    return new;
  end if;
  if v_was and not public.is_allegation_category(new.category) then
    raise exception 'Case #% is an allegation of abuse, neglect, exploitation or mistreatment: it stays one', old.number
      using errcode = 'check_violation',
            hint = 'Write what the investigation found (for example "not substantiated") on the grievance record and '
                   'resolve the case; an allegation is never recategorised.';
  end if;
  -- An explicit priority change away from P1 is refused; an unchanged non-P1 (a row from before 0004) is raised.
  if v_was and new.priority is distinct from 'P1' and new.priority is distinct from old.priority then
    raise exception 'Case #% is an allegation of abuse, neglect, exploitation or mistreatment: it stays P1', old.number
      using errcode = 'check_violation';
  end if;
  if v_was and old.is_grievance and not new.is_grievance then
    raise exception 'Case #% is in the grievance log and cannot be un-marked', old.number
      using errcode = 'check_violation';
  end if;
  new.priority := 'P1';
  new.is_grievance := true;
  select coalesce(p.emergency_rules ->> 'allegation_department', 'Administration') into v_dep
    from public.facilities f
    join public.care_packs p on p.care_type = f.care_type
   where f.id = new.facility_id;
  v_dep := coalesce(v_dep, 'Administration');
  if lower(btrim(coalesce(new.department, ''))) is distinct from lower(v_dep) then
    if v_was and new.department is distinct from old.department then
      raise exception 'Case #%: allegations of abuse, neglect, exploitation or mistreatment never route to %', old.number, new.department
        using errcode = 'check_violation',
              hint = 'Allegations stay with ' || v_dep || ': the administrator and the clinical lead are paged for them.';
    end if;
    new.department := v_dep;
  end if;
  return new;
end
$$;

-- Runs after tg_20_cases_rules:
--   1. sensitive / sensitive_reason (automatic, sticky);
--   2. no satisfaction rating and no review request on a sensitive case, whoever writes the row;
--   3. a grievance or allegation needs the written investigation summary and decision before it is resolved
--      or closed (closing also needs the closed grievance record, tg_20_cases_rules).
create function public.tg_cases_care_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_reason  text := case when new.is_allegation then 'allegation'
                         else public.feedback_block_reason(new.is_grievance, new.category, new.priority) end;
  v_missing text[];
  v_found   boolean := false;
  v_inv     text;
  v_dec     text;
begin
  if v_reason is not null then
    new.sensitive := true;
    new.sensitive_reason := v_reason;
  elsif tg_op = 'UPDATE' and old.sensitive then
    new.sensitive := true;
    new.sensitive_reason := coalesce(old.sensitive_reason, 'flagged');
  elsif new.sensitive then
    new.sensitive_reason := 'flagged';
  else
    new.sensitive_reason := null;
  end if;

  if new.sensitive then
    if new.satisfaction is not null and (tg_op = 'INSERT' or new.satisfaction is distinct from old.satisfaction) then
      raise exception 'Case #% takes no satisfaction rating or review request: it is %', new.number,
                      public.feedback_block_label(new.sensitive_reason)
        using errcode = 'check_violation',
              hint = 'Evenline never asks for a rating or a review on grievances, allegations, P1 emergencies, crisis, death or end-of-life cases, or cases flagged sensitive.';
    end if;
    if new.review_requested_at is not null and (tg_op = 'INSERT' or old.review_requested_at is null) then
      raise exception 'Review request refused for case #%: it is %', new.number, public.feedback_block_label(new.sensitive_reason)
        using errcode = 'check_violation';
    end if;
  end if;

  if new.status in ('resolved', 'closed')
     and (tg_op = 'INSERT' or old.status not in ('resolved', 'closed'))
     and (new.is_grievance or new.is_allegation or public.is_allegation_category(new.category)) then
    select true, case when not public.is_blank(g.investigation) then g.investigation end,
                 case when not public.is_blank(g.decision) then g.decision end
      into v_found, v_inv, v_dec
      from public.grievances g
     where g.case_id = new.id;
    if not coalesce(v_found, false) or v_inv is null or v_dec is null then
      v_missing := array_remove(array[
        case when v_inv is null then 'investigation (written summary)' end,
        case when v_dec is null then 'decision (written decision)' end], null);
      raise exception 'Case #% is %: write the investigation summary and the decision on the grievance record before %',
                      new.number,
                      case when new.is_allegation or public.is_allegation_category(new.category)
                           then 'an allegation' else 'a grievance' end,
                      case when new.status = 'closed' then 'closing it' else 'resolving it' end
        using errcode = 'check_violation',
              hint = 'Missing: ' || array_to_string(v_missing, ', ') || '.';
    end if;
  end if;
  return new;
end
$$;

create trigger tg_12_cases_allegation before insert or update on public.cases
  for each row execute function public.tg_cases_allegation();
create trigger tg_25_cases_care_rules before insert or update on public.cases
  for each row execute function public.tg_cases_care_rules();

-- The 0001 close gate for grievance records, with the same idea of "written" as the resolve gate (is_blank:
-- a tab or a no-break space alone is not a written decision). Same messages as 0001.
create or replace function public.tg_grievances_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_missing text[];
begin
  if new.closed_at is not null then
    v_missing := array_remove(array[
      case when public.is_blank(new.complainant)   then 'complainant' end,
      case when public.is_blank(new.issue)         then 'issue' end,
      case when public.is_blank(new.investigation) then 'investigation' end,
      case when public.is_blank(new.findings)      then 'findings' end,
      case when public.is_blank(new.decision)      then 'decision (written decision)' end,
      case when new.decision_sent_at is null       then 'decision_sent_at' end
    ], null);
    if cardinality(v_missing) > 0 then
      raise exception 'Grievance cannot be closed; missing: %', array_to_string(v_missing, ', ')
        using errcode = 'check_violation';
    end if;
    if new.closed_at < new.received_at or new.decision_sent_at < new.received_at then
      raise exception 'Grievance dates must not precede received_at' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;

-- Review requests are logged in outbound_messages before they are sent (notify-core). The log row is the
-- last gate: it must name a resolved, rated case that is not sensitive. It runs on insert and on any update
-- that changes what the row is or what it sends (purpose, the case it names, facility, channel, recipient,
-- text), so a logged broadcast cannot be turned into a review request afterwards. Delivery bookkeeping
-- (status, provider_id, error) does not re-run it.
create function public.tg_outbound_review_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  c      record;
  v_why  text;
begin
  if new.purpose is distinct from 'review_request' then
    return new;
  end if;
  if new.related_entity is distinct from 'cases' or new.related_id is null then
    raise exception 'A review request must name the rated case (related_entity cases, related_id)' using errcode = 'check_violation';
  end if;
  select x.number, x.facility_id, x.status, x.satisfaction, x.sensitive, x.sensitive_reason, x.is_grievance, x.category, x.priority,
         x.is_allegation
    into c
    from public.cases x
   where x.id = new.related_id;
  if not found or c.facility_id is distinct from new.facility_id then
    raise exception 'Review request refused: case not found in this facility' using errcode = 'check_violation';
  end if;
  v_why := coalesce(case when c.is_allegation then 'allegation' end,
                    public.feedback_block_reason(c.is_grievance, c.category, c.priority),
                    case when c.sensitive then coalesce(c.sensitive_reason, 'flagged') end);
  if v_why is not null then
    raise exception 'Review request refused for case #%: it is %', c.number, public.feedback_block_label(v_why)
      using errcode = 'check_violation';
  end if;
  if c.status not in ('resolved', 'closed') or c.satisfaction is null then
    raise exception 'Review request refused for case #%: only a resolved case the family has rated gets one', c.number
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger tg_20_outbound_review_guard
  before insert or update of purpose, related_entity, related_id, facility_id, channel, to_address, contact_id, body
  on public.outbound_messages
  for each row execute function public.tg_outbound_review_guard();

-- =============================================================================
-- 5. Ratings
-- =============================================================================
-- Satisfaction is written only through this RPC (0003). Sensitive cases are refused with the reason.
create or replace function public.rate_case(p_case uuid, p_rating integer)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c     public.cases;
  v_why text;
begin
  select * into c from public.cases where id = p_case;
  if not found or not public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id) then
    raise exception 'case not found' using errcode = 'no_data_found';
  end if;
  v_why := coalesce(case when c.is_allegation then 'allegation' end,
                    public.feedback_block_reason(c.is_grievance, c.category, c.priority),
                    case when c.sensitive then coalesce(c.sensitive_reason, 'flagged') end);
  if v_why is not null then
    raise exception 'Case #% takes no satisfaction rating or review request: it is %', c.number, public.feedback_block_label(v_why)
      using errcode = 'check_violation',
            hint = 'Evenline never asks for a rating or a review on grievances, allegations, P1 emergencies, crisis, death or end-of-life cases, or cases flagged sensitive.';
  end if;
  if c.status not in ('resolved', 'closed') then
    raise exception 'case #% is not resolved yet', c.number using errcode = 'check_violation';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'rating must be 1 to 5' using errcode = 'check_violation';
  end if;
  perform set_config('evenline.rate_case', 'on', true);
  update public.cases set satisfaction = p_rating where id = p_case;
  perform set_config('evenline.rate_case', '', true);
end
$$;

-- =============================================================================
-- 6. Family reports of abuse are never rejected
-- =============================================================================
-- 0001 lets a family member open only P2-P4, non-grievance requests. An allegation is turned into a P1 grievance
-- by tg_12_cases_allegation, so allow that one shape explicitly (still their own contact, new, unassigned).
drop policy cases_insert on public.cases;
create policy cases_insert on public.cases for insert to authenticated
  with check (
    (public.is_facility_staff(facility_id) and source in ('staff', 'family'))
    or (source = 'family' and status = 'new' and assignee_id is null
        and contact_id = public.my_family_contact(facility_id)
        and ((not is_grievance and priority > 'P1') or public.is_allegation_category(category))));

-- =============================================================================
-- 7. Existing rows
-- =============================================================================
-- Allegations from 0003 that sat in Business Office (ALF, MC, CCRC) move to Administration, become P1 grievances
-- and get is_allegation; everything that is now sensitive is flagged. The triggers above do the work.
update public.cases
   set category = category
 where public.is_allegation_category(category)
    or public.feedback_block_reason(is_grievance, category, priority) is not null;

-- The check constraint behind the allegation lock, added after the backfill so rows from 0003 pass it.
-- is_allegation must match the category, and an allegation must be P1 and on the grievance log. Because a
-- check runs whoever writes the row and even with triggers off, clearing the flag, changing the category,
-- lowering the priority or taking the case off the grievance log is refused on its own even in a session
-- that skips triggers. A check sees only the new row, never what the case was, so with triggers off it
-- cannot stop one statement that clears the flag and recategorises together, a department move (that needs
-- the pack) or a delete. That is the edge of what the database can enforce; tests/sql/30_care_rules.sql pins it.
alter table public.cases add constraint cases_allegation_sticky check (
  is_allegation = public.is_allegation_category(category)
  and (not is_allegation or (priority = 'P1' and is_grievance)));

-- =============================================================================
-- 8. Function privileges (same pattern as 0001-0003)
-- =============================================================================
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('is_allegation_category', 'is_blank', 'feedback_block_reason', 'feedback_block_label',
                        'tg_cases_allegation', 'tg_cases_care_rules', 'tg_outbound_review_guard')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$$;
grant execute on function
  public.is_allegation_category(text),
  public.is_blank(text),
  public.feedback_block_reason(boolean, text, public.case_priority),
  public.feedback_block_label(text)
  to authenticated, service_role;

comment on function public.feedback_block_reason(boolean, text, public.case_priority) is
  'allegation | grievance | crisis | end_of_life | p1, or null when the case may be rated. Mirrors _shared/care-rules.ts.';
comment on function public.rate_case(uuid, integer) is
  'Family or staff rating (1-5) of a resolved case. Refused for sensitive cases (grievance, allegation, P1, crisis, end of life, flagged).';

-- =============================================================================
-- 9. Records are kept: grievance and allegation cases, their grievance records and timelines
-- =============================================================================
-- Signed-in users have no delete policy on cases, case_events or grievances (0001). These triggers also stop
-- the roles that bypass RLS: the service role (edge functions), the database owner and a superuser, in
-- normal operation (a session that turns triggers off is outside this, see the header).
--   * cases       a grievance or an allegation is never deleted. An ordinary case can still be deleted by
--                 the service role or the database owner, timeline first (no app path does it).
--   * case_events the timeline of a grievance or an allegation is never deleted.
--   * grievances  a grievance record is never deleted (cases.is_grievance is sticky, so its case would
--                 otherwise stay "on the log" with no record).
--   * TRUNCATE of any of the three is refused.
--   * While the case is resolved or closed, the grievance record's investigation summary and decision cannot
--     be emptied (null or blank); while it is closed, the record stays closed; a record never moves to
--     another case. Rewording is allowed: the audit log records which fields changed.
-- The only way to delete these records is erase_org_records() at contract end (below).
-- 0005 tightens this: once written, the record is never emptied whatever the status; timelines are append-only
-- and their entries never move to another case; the erasure needs its per-call token and the whole org.

-- True only inside a contract-end erasure of p_org: the role really doing the delete is the database owner
-- (or a superuser), the transaction named the org in evenline.erase_org, and the 'erase' audit row for the
-- org was written in this transaction (erase_org_records does both). SECURITY INVOKER on purpose, so that
-- current_user is that role: the service role and signed-in users never pass, whatever they set.
create function public.erasing_org(p_org uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select p_org is not null
     and coalesce(current_setting('evenline.erase_org', true), '') = p_org::text
     and pg_catalog.pg_has_role(current_user,
           (select c.relowner from pg_catalog.pg_class c where c.oid = 'public.cases'::regclass), 'MEMBER')
     and exists (select 1 from public.audit_log a
                  where a.entity = 'orgs' and a.entity_id = p_org and a.action = 'erase' and a.at = now())
$$;

-- Case number, and whether its records are kept (a grievance or an allegation). For the delete guards.
create function public.case_record_kept(p_case uuid, out case_number bigint, out kept boolean)
language sql stable security definer
set search_path = ''
as $$
  select c.number, (c.is_grievance or c.is_allegation or public.is_allegation_category(c.category))
    from public.cases c
   where c.id = p_case
$$;

-- BEFORE DELETE (row) and BEFORE TRUNCATE (statement) on cases, case_events and grievances.
-- SECURITY INVOKER so public.erasing_org() sees the role really doing the delete.
create function public.tg_case_records_keep()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_number bigint;
  v_kept   boolean;
  v_hint   constant text := 'Grievance and allegation records are kept. Resolve the case with the written investigation '
                            'summary and decision instead; records are erased only at contract end (erase_org_records).';
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'public.% cannot be truncated: it holds grievance and allegation records', tg_table_name
      using errcode = 'restrict_violation', hint = v_hint;
  end if;
  if public.erasing_org(old.org_id) then
    return old;
  end if;
  if tg_table_name = 'cases' then
    if old.is_allegation or public.is_allegation_category(old.category) then
      raise exception 'Case #% is an allegation of abuse, neglect, exploitation or mistreatment: it is kept and cannot be deleted', old.number
        using errcode = 'restrict_violation', hint = v_hint;
    elsif old.is_grievance then
      raise exception 'Case #% is a grievance: it is kept and cannot be deleted', old.number
        using errcode = 'restrict_violation', hint = v_hint;
    end if;
    return old;
  end if;
  select k.case_number, k.kept into v_number, v_kept from public.case_record_kept(old.case_id) k;
  if tg_table_name = 'grievances' then
    raise exception 'The grievance record of case #% is kept and cannot be deleted', v_number
      using errcode = 'restrict_violation', hint = v_hint;
  end if;
  if coalesce(v_kept, false) then
    raise exception 'Case #% is a grievance or an allegation: its timeline is kept and cannot be deleted', v_number
      using errcode = 'restrict_violation', hint = v_hint;
  end if;
  return old;
end
$$;

create trigger tg_05_keep_records before delete on public.cases
  for each row execute function public.tg_case_records_keep();
create trigger tg_05_keep_records before delete on public.case_events
  for each row execute function public.tg_case_records_keep();
create trigger tg_05_keep_records before delete on public.grievances
  for each row execute function public.tg_case_records_keep();
create trigger tg_05_keep_records_truncate before truncate on public.cases
  for each statement execute function public.tg_case_records_keep();
create trigger tg_05_keep_records_truncate before truncate on public.case_events
  for each statement execute function public.tg_case_records_keep();
create trigger tg_05_keep_records_truncate before truncate on public.grievances
  for each statement execute function public.tg_case_records_keep();

-- TRUNCATE skips RLS and row triggers. Supabase's default privileges hand it to anon, authenticated and the
-- service role on every new table, and nothing in Evenline truncates, so take it back on Evenline's tables
-- (named, so other code in the schema is untouched; audit_log already lost it in 0001).
do $$
declare
  t text;
begin
  foreach t in array array['orgs', 'facilities', 'care_packs', 'residents', 'contacts', 'members', 'conversations',
                           'messages', 'cases', 'case_events', 'grievances', 'referral_partners', 'leads', 'tours',
                           'call_offs', 'call_off_offers', 'reviews', 'broadcasts', 'knowledge', 'outbound_messages',
                           'device_tokens', 'account_deletion_requests', 'chat_rate_limits', 'audit_log'] loop
    execute format('revoke truncate on table public.%I from public, anon, authenticated, service_role', t);
  end loop;
end
$$;

-- The written record of a resolved or closed grievance / allegation stays written (see the list above).
create function public.tg_grievances_keep_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_number bigint;
  v_status public.case_status;
begin
  if new.case_id is distinct from old.case_id then
    raise exception 'A grievance record stays with its case' using errcode = 'check_violation';
  end if;
  select c.number, c.status into v_number, v_status from public.cases c where c.id = old.case_id;
  if v_status in ('resolved', 'closed')
     and ((not public.is_blank(old.investigation) and public.is_blank(new.investigation))
          or (not public.is_blank(old.decision) and public.is_blank(new.decision))) then
    raise exception 'Case #% is %: the written investigation summary and decision cannot be emptied', v_number, v_status
      using errcode = 'check_violation',
            hint = 'You can correct the wording; the audit log records each change.';
  end if;
  if v_status = 'closed' and old.closed_at is not null and new.closed_at is null then
    raise exception 'Case #% is closed: its grievance record stays closed', v_number
      using errcode = 'check_violation',
            hint = 'Reopen the case first if the grievance needs more work.';
  end if;
  return new;
end
$$;

create trigger tg_15_grievances_keep_record before update on public.grievances
  for each row execute function public.tg_grievances_keep_record();

-- Contract end. SPEC section 6: deletion from production within 30 days of contract end, after the customer
-- has its export. This is the only way to delete a grievance, an allegation, its grievance record or its
-- timeline. Database owner only (no grant to the service role or to signed-in users), and the org must be
-- named in a transaction setting first, so a stray call does nothing:
--   begin;
--   set local evenline.erase_org = '<org id>';
--   select public.erase_org_records('<org id>');
--   commit;
-- Deletes every row of the org that can hold resident, family, caller or staff details: transcripts,
-- cases with their timelines, grievance records and reviews, the outbound log, call-offs and offers, leads,
-- tours, referral partners, broadcasts, the knowledge base, memberships, contacts, residents, account
-- deletion requests and chat rate limits; and empties the org and facility settings (on-call ladders, staff
-- numbers). Keeps the org and facility rows (name, address, main number) and the append-only audit log,
-- which refers to them and holds no PHI. Writes an 'erase' audit row first (the guards above look for it)
-- and a second one with the row counts, which it also returns.
create function public.erase_org_records(p_org uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_t      text;
  v_n      bigint;
  v_counts jsonb := '{}'::jsonb;
begin
  if p_org is null or not exists (select 1 from public.orgs o where o.id = p_org) then
    raise exception 'org % not found', p_org using errcode = 'no_data_found';
  end if;
  if coalesce(current_setting('evenline.erase_org', true), '') is distinct from p_org::text then
    raise exception 'Erasing org % needs "set local evenline.erase_org = ''%''" in the same transaction first', p_org, p_org
      using errcode = 'insufficient_privilege';
  end if;
  insert into public.audit_log (org_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (p_org, public.current_actor(), auth.uid(), 'erase', 'orgs', p_org, '{"step": "start"}');
  -- Children before parents (no foreign key cascades).
  foreach v_t in array array['messages', 'case_events', 'grievances', 'reviews', 'outbound_messages', 'call_off_offers',
                             'tours', 'cases', 'leads', 'call_offs', 'referral_partners', 'broadcasts', 'knowledge',
                             'members', 'conversations', 'contacts', 'residents', 'account_deletion_requests'] loop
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
  return v_counts;
end
$$;

revoke all on function public.erase_org_records(uuid) from public, anon, authenticated, service_role;
revoke all on function public.case_record_kept(uuid) from public, anon, authenticated;
grant execute on function public.case_record_kept(uuid) to service_role;
revoke all on function public.erasing_org(uuid) from public, anon;
grant execute on function public.erasing_org(uuid) to authenticated, service_role;
revoke all on function public.tg_case_records_keep() from public, anon, authenticated;
revoke all on function public.tg_grievances_keep_record() from public, anon, authenticated;

comment on function public.erase_org_records(uuid) is
  'Contract-end erasure of one org''s records (SPEC section 6). Database owner only; needs set local evenline.erase_org = <org id> '
  'in the same transaction. The only way to delete grievance and allegation records. Audited (audit_log action erase).';
comment on function public.erasing_org(uuid) is
  'True only inside erase_org_records() for this org (owner role, evenline.erase_org set, erase audit row in this transaction).';
