-- =============================================================================
-- Family Concierge 0010: ratings 1-10, "was it taken care of?", reopen and service recovery
-- =============================================================================
--   1. cases.satisfaction is 1-10 (10 best); existing 1-5 values are doubled. cases gain taken_care_of,
--      reopened_at, reopen_count and follow_up_of. cases.reputation_processed_at now means "the rating ask for this
--      resolution was handled" (sla-sweeper); it is cleared when a case reopens or closes.
--   2. service_ratings: every rating asked (case or session), its answers and whether it needs an alert
--      (score <= low_rating_max() = 6, or "No"). Read by the console; written only through the RPCs below.
--   3. feedback_block_now(case): a grievance may be rated once it is CLOSED with its written decision; allegations,
--      crisis, end of life, P1 and flagged cases never.
--   4. rating_ask_allowed / open_rating_ask / record_rating / rate_case(3 args) / reopen_case.
--   5. The outbound review guard also accepts an answered service rating; review_url(settings) (3.4 link format).
--   6. feedback_block_label says "a severity 5 (Emergency) case" (staff never see a P-number).
--   7. A case is flagged sensitive by hand only by an owner, admin or director of the building, with a written reason
--      (sensitive_note, at least 10 visible characters; sensitive_flagged_by / sensitive_flagged_at), so the flag
--      cannot quietly take a case out of the rating ask and the review invitation. A signed-in user's change that first
--      makes a case sensitive for an automatic reason (category, severity 5, grievance, allegation) is stamped with who
--      and when and noted on the staff timeline. The note, who and when are not readable by signed-in users (column
--      privileges). never_asked_cases() lists the resolved cases kept out of the rating ask that were never asked, why,
--      who made them sensitive and, for a hand flag, their reason; directors see only cases they can see.
-- The invitation is the same for every score (the database cannot gate it: facilities_reputation_no_gating stays).
-- =============================================================================

-- Plain-language reason for error messages and the console ("it is …"), in the severity words staff see.
create or replace function public.feedback_block_label(p_reason text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case p_reason
           when 'grievance'   then 'a grievance'
           when 'allegation'  then 'an allegation of abuse, neglect, exploitation or mistreatment'
           when 'p1'          then 'a severity 5 (Emergency) case'
           when 'crisis'      then 'a crisis or self-harm case'
           when 'end_of_life' then 'a death or end-of-life case'
           when 'flagged'     then 'flagged sensitive'
           else 'excluded from feedback requests'
         end
$$;

-- =============================================================================
-- 1. Cases: 1-10 ratings and reopen state
-- =============================================================================
alter table public.cases drop constraint if exists cases_satisfaction_check;
select set_config('evenline.rate_case', 'on', false);
update public.cases set satisfaction = satisfaction * 2 where satisfaction is not null;
select set_config('evenline.rate_case', '', false);
alter table public.cases add constraint cases_satisfaction_check check (satisfaction between 1 and 10);

alter table public.cases
  add column taken_care_of boolean,
  add column reopened_at   timestamptz,
  add column reopen_count  integer not null default 0 check (reopen_count >= 0),
  add column follow_up_of  uuid,
  add constraint cases_follow_up_fk foreign key (follow_up_of, facility_id) references public.cases (id, facility_id);

alter table public.case_events drop constraint if exists case_events_kind_check;
alter table public.case_events add constraint case_events_kind_check
  check (kind in ('created', 'status', 'assigned', 'priority', 'note', 'escalation', 'notification', 'grievance',
                  'ai_action', 'family_update', 'reopened', 'rating'));

-- Ratings (satisfaction, taken_care_of) are written only by record_rating / rate_case (evenline.rate_case), and the
-- reopen bookkeeping only by reopen_case (evenline.reopen, which may also restart the SLA clock). The family rules on
-- insert now apply to every signed-in user who is not staff of the building (0003 tested facility_role() = 'family',
-- which is null, so skipped, for a user with no role there). Body as in 0003 otherwise.
create or replace function public.tg_cases_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_contact  uuid;
  v_resident uuid;
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.created_at := now();
      new.satisfaction := null;
      new.review_requested_at := null;
      new.recovery_alerted_at := null;
      new.reputation_processed_at := null;
      if coalesce(current_setting('evenline.rate_case', true), '') <> 'on' then
        -- Ratings, reopen counts and follow-up links are written only by record_rating / reopen_case.
        new.taken_care_of := null;
        new.reopened_at := null;
        new.reopen_count := 0;
        new.follow_up_of := null;
      end if;
      -- Fails closed: anyone signed in who does not work in this building (family, or no role here at all, where
      -- facility_role() is null) gets the family rules, not a free pass.
      if not public.is_facility_staff(new.facility_id) then
        v_contact := public.my_family_contact(new.facility_id);
        select c.resident_id into v_resident from public.contacts c where c.id = v_contact;
        if new.conversation_id is not null and not exists (
             select 1 from public.conversations v where v.id = new.conversation_id and v.contact_id = v_contact) then
          new.conversation_id := null;
        end if;
        if new.resident_id is not null and new.resident_id is distinct from v_resident then
          raise exception 'You can only open requests about your own family member' using errcode = 'insufficient_privilege';
        end if;
        new.resident_id := coalesce(new.resident_id, v_resident);
        new.assignee_id := null;
        new.corrective_action_ref := null;
        if (select count(*) from public.cases c
             where c.contact_id = v_contact and c.source = 'family' and c.created_at > now() - interval '24 hours') >= 5 then
          raise exception 'Too many requests today. Please call the front desk.' using errcode = 'check_violation';
        end if;
      end if;
    else
      -- Backdating only ever makes the SLA stricter; future dates are clamped.
      new.created_at := least(coalesce(new.created_at, now()), now());
    end if;
    new.sla_due_at := public.compute_sla_due_at(new.priority, new.created_at);
    new.next_escalation_at := new.sla_due_at;
    new.escalation_level := 0;
    new.last_escalated_at := null;
    new.sla_breached_at := null;
    if new.assignee_id is not null and new.status = 'new' then
      new.status := 'assigned';
    end if;
    if new.status in ('resolved', 'closed') then
      new.resolved_at := coalesce(new.resolved_at, now());
    end if;
    if new.status = 'closed' then
      new.closed_at := coalesce(new.closed_at, now());
    end if;
    if new.status = 'closed' and new.is_grievance then
      raise exception 'A grievance case cannot be created closed' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  -- UPDATE
  new.created_at := old.created_at;
  if v_uid is not null then
    -- Server-owned bookkeeping (sla-sweeper, notify, rate_case): signed-in users cannot write it. reopen_case
    -- (evenline.reopen) restarts the ladder.
    if coalesce(current_setting('evenline.reopen', true), '') <> 'on' then
      new.escalation_level := old.escalation_level;
      new.last_escalated_at := old.last_escalated_at;
      new.next_escalation_at := old.next_escalation_at;
      new.sla_breached_at := old.sla_breached_at;
    end if;
    new.review_requested_at := old.review_requested_at;
    new.recovery_alerted_at := old.recovery_alerted_at;
    new.reputation_processed_at := old.reputation_processed_at;
    if coalesce(current_setting('evenline.rate_case', true), '') <> 'on' then
      new.satisfaction := old.satisfaction;
      new.taken_care_of := old.taken_care_of;
    end if;
    if coalesce(current_setting('evenline.reopen', true), '') <> 'on' then
      new.reopened_at := old.reopened_at;
      new.reopen_count := old.reopen_count;
    end if;
    new.follow_up_of := old.follow_up_of;
  end if;
  if new.priority is distinct from old.priority then
    -- A re-prioritised case gets a fresh clock for its new priority and restarts the ladder.
    new.sla_due_at := public.compute_sla_due_at(new.priority, now());
    new.next_escalation_at := new.sla_due_at;
    new.escalation_level := 0;
    new.last_escalated_at := null;
    new.sla_breached_at := null;
  elsif new.sla_due_at is distinct from old.sla_due_at and v_uid is not null
        and coalesce(current_setting('evenline.reopen', true), '') <> 'on' then
    -- Signed-in users cannot move the SLA clock directly; they change the priority instead.
    new.sla_due_at := old.sla_due_at;
  end if;
  if old.status in ('resolved', 'closed') and new.status not in ('resolved', 'closed')
     and new.priority is not distinct from old.priority then
    -- Reopened: the ladder picks it up again (immediately if the SLA has passed).
    new.next_escalation_at := greatest(new.sla_due_at, now());
  end if;
  if new.assignee_id is not null and old.assignee_id is null and new.status = 'new' then
    new.status := 'assigned';
  end if;
  if new.status in ('resolved', 'closed') and old.status not in ('resolved', 'closed') then
    new.resolved_at := coalesce(new.resolved_at, now());
  end if;
  if new.status not in ('resolved', 'closed') then
    new.resolved_at := null;
    new.closed_at := null;
    new.reputation_processed_at := null; -- the next resolution gets its own rating ask (sla-sweeper)
  end if;
  if new.status = 'closed' and old.status <> 'closed' then
    new.closed_at := now();
    new.reputation_processed_at := null; -- a grievance is asked when it is closed
  end if;
  if old.is_grievance and not new.is_grievance then
    raise exception 'Case #% is in the grievance log and cannot be un-marked', old.number
      using errcode = 'check_violation';
  end if;
  if new.status = 'closed' and new.is_grievance
     and not exists (select 1 from public.grievances g where g.case_id = new.id and g.closed_at is not null) then
    raise exception 'Case #% is a grievance: complete and close the grievance record before closing the case', new.number
      using errcode = 'check_violation',
            hint = 'Fill complainant, issue, investigation, findings, decision and decision_sent_at, then set grievances.closed_at.';
  end if;
  return new;
end
$$;

create function public.low_rating_max()
returns integer
language sql immutable parallel safe
set search_path = ''
as $$
  select 6
$$;

-- =============================================================================
-- 2. Service ratings
-- =============================================================================
create table public.service_ratings (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  facility_id        uuid not null,
  contact_id         uuid,
  conversation_id    uuid,
  case_id            uuid,
  kind               text not null check (kind in ('case', 'session')),
  channel            public.channel,
  score              smallint check (score between 1 and 10),
  taken_care_of      boolean,
  department         text,
  assignee_id        uuid references auth.users (id),
  asked_at           timestamptz not null default now(),
  answered_at        timestamptz,
  needs_alert        boolean generated always as ((score is not null and score <= 6) or taken_care_of is false) stored,
  alerted_at         timestamptz,
  reopened_case_id   uuid,
  review_invited_at  timestamptz,
  entered_by         uuid references auth.users (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (kind = 'session' or case_id is not null),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (contact_id, facility_id) references public.contacts (id, facility_id),
  foreign key (conversation_id, facility_id) references public.conversations (id, facility_id),
  foreign key (case_id, facility_id) references public.cases (id, facility_id),
  foreign key (reopened_case_id, facility_id) references public.cases (id, facility_id)
);
create index service_ratings_facility_idx on public.service_ratings (facility_id, asked_at desc);
create index service_ratings_contact_idx on public.service_ratings (contact_id, asked_at desc);
create index service_ratings_case_idx on public.service_ratings (case_id) where case_id is not null;
create index service_ratings_alert_idx on public.service_ratings (answered_at) where needs_alert and alerted_at is null;

create trigger tg_10_fill_tenant before insert or update on public.service_ratings
  for each row execute function public.tg_fill_tenant();
create trigger tg_90_updated_at before update on public.service_ratings
  for each row execute function public.tg_set_updated_at();
create trigger tg_audit after insert or update or delete on public.service_ratings
  for each row execute function public.tg_audit_row_change('kind', 'case_id', 'score', 'taken_care_of', 'answered_at',
                                                            'alerted_at', 'reopened_case_id', 'review_invited_at',
                                                            'entered_by');

alter table public.service_ratings enable row level security;
revoke all on table public.service_ratings from public, anon, authenticated;
grant select on table public.service_ratings to authenticated;
grant select, insert, update, delete on table public.service_ratings to service_role;
revoke truncate on table public.service_ratings from public, anon, authenticated, service_role;

-- Org owners/admins and the building's directors see every rating; other staff only ratings of cases they can
-- see; a family member only their own.
create policy service_ratings_select on public.service_ratings for select to authenticated
  using (public.is_facility_manager(facility_id)
         or (case_id is not null and public.has_facility_role(facility_id, array['staff', 'oncall']::public.member_role[])
             and exists (select 1 from public.cases c where c.id = service_ratings.case_id
                          and public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id)))
         or (public.facility_role(facility_id) = 'family' and contact_id is not null
             and contact_id = public.my_family_contact(facility_id)));

-- =============================================================================
-- 3. Which cases may be rated now
-- =============================================================================
-- The reason a case takes no rating or review request now, or null. Same as before, except that a grievance is
-- asked once it is closed with its written decision (CMS F585 / state rules: the family has the decision).
create function public.feedback_block_now(c public.cases)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
           when x.why = 'grievance' and c.status = 'closed'
                and exists (select 1 from public.grievances g
                             where g.case_id = c.id and g.closed_at is not null and not public.is_blank(g.decision))
             then null
           else x.why
         end
  from (select coalesce(case when c.is_allegation then 'allegation' end,
                        public.feedback_block_reason(c.is_grievance, c.category, c.priority),
                        case when c.sensitive then coalesce(c.sensitive_reason, 'flagged') end) as why) x
$$;

-- -----------------------------------------------------------------------------
-- Flagging a case sensitive by hand (sensitive_reason 'flagged')
-- -----------------------------------------------------------------------------
-- A hand flag takes a case out of the rating ask and the review invitation for good, so it is a manager's decision
-- with a written reason, kept with the case (selectively soliciting reviews by flagging the unhappy families is what
-- the rule prevents). sensitive_reason stays a code (feedback_block_reason / feedback_block_label / care-rules.ts);
-- the written reason, who flagged and when are their own columns. The automatic reasons are unchanged.
alter table public.cases
  add column sensitive_note        text check (sensitive_note is null or char_length(sensitive_note) <= 1000),
  add column sensitive_flagged_by  uuid references auth.users (id),
  add column sensitive_flagged_at  timestamptz;

-- How many characters a reader sees: the length once spaces, line breaks and invisible characters are left out:
-- no-break and zero-width spaces, bidi marks, embeddings and isolates, the Arabic letter mark, the soft hyphen,
-- format and joiner controls, the Hangul and halfwidth fillers, the Khmer and Mongolian invisible vowels and
-- selectors, variation selectors, combining marks (so "a" + nine accents counts as 1), interlinear annotation and
-- shorthand format controls, tag characters, the Braille blank and the byte-order mark. Code points only, so the
-- same under any collation.
create function public.visible_length(p_text text)
returns integer
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(char_length(regexp_replace(p_text,
           E'[\u0009-\u000D \u0085 ­̀-ͯ؜ᅟᅠ ឴឵'
            '᠋-᠏᪰-᫿᷀-᷿ -‏ -  -⁯⃐-⃿⠀　'
            'ㅤ︀-️︠-︯﻿ﾠ￹-￻\U0001BCA0-\U0001BCA3\U000E0000-\U000E007F'
            '\U000E0100-\U000E01EF]', '', 'g')), 0)
$$;

-- Runs after tg_20_cases_rules and tg_22_cases_clock:
--   1. sensitive / sensitive_reason (automatic, sticky). A hand flag (no automatic reason) needs, from a signed-in
--      user, an owner, admin or director of the building, and from anyone a written reason in sensitive_note
--      (written: a letter or digit, and at least 10 visible characters). sensitive_flagged_by is the signed-in user
--      (the service role must name the owner, admin or director of the building it acts for), sensitive_flagged_at is
--      now. When a signed-in user's update first makes the case sensitive for an automatic reason (a category, a
--      severity 5, a grievance or allegation mark), who and when are stamped the same way (no note). The note, who and
--      when are kept as written afterwards, like the flag itself;
--   2. no satisfaction rating and no review request on a sensitive case, whoever writes the row;
--   3. a grievance or allegation needs the written investigation summary and decision before it is resolved or closed.
create or replace function public.tg_cases_care_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_reason  text := case when new.is_allegation then 'allegation'
                         else public.feedback_block_reason(new.is_grievance, new.category, new.priority) end;
  v_hand    boolean := false;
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
    v_hand := true;
    new.sensitive_reason := 'flagged';
  else
    new.sensitive_reason := null;
  end if;

  if v_hand then
    if v_uid is not null and not public.is_facility_manager(new.facility_id) then
      raise exception 'Only an owner, administrator or director can flag case #% sensitive', new.number
        using errcode = 'insufficient_privilege',
              hint = 'A case flagged sensitive is never asked for a rating or a review. Ask your administrator or director to flag it and write why.';
    end if;
    if public.is_blank(new.sensitive_note) or public.visible_length(new.sensitive_note) < 10 then
      raise exception 'Write why case #% is sensitive (at least 10 characters) to flag it', new.number
        using errcode = 'check_violation',
              hint = 'The reason is kept with the case and shown, with who flagged it, wherever ratings are reported.';
    end if;
    new.sensitive_note := btrim(new.sensitive_note, E' \t\r\n');
    if v_uid is null and not exists (
         select 1 from public.members m join public.facilities f on f.org_id = m.org_id
          where f.id = new.facility_id and m.user_id = new.sensitive_flagged_by
            and (m.role in ('owner', 'admin') or (m.role = 'director' and new.facility_id = any (m.facility_ids)))) then
      raise exception 'Name the owner, administrator or director of this building who flagged case #% sensitive', new.number
        using errcode = 'check_violation',
              hint = 'sensitive_flagged_by must be an owner or administrator of the organisation or a director of the building.';
    end if;
    new.sensitive_flagged_by := case when v_uid is not null then v_uid else new.sensitive_flagged_by end;
    new.sensitive_flagged_at := now();
  elsif tg_op = 'INSERT' then
    new.sensitive_note := null;
    new.sensitive_flagged_by := null;
    new.sensitive_flagged_at := null;
  elsif v_uid is not null and v_reason is not null and not old.sensitive then
    -- A signed-in user's change (category, severity, grievance or allegation) first made the case sensitive for an
    -- automatic reason. The reason is sticky like any other, so who did it and when are kept and the timeline says so
    -- (tg_cases_flag_event); never_asked_cases shows them. Setting a category and setting it back cannot quietly take
    -- a family out of the rating ask.
    new.sensitive_note := null;
    new.sensitive_flagged_by := v_uid;
    new.sensitive_flagged_at := now();
  else
    new.sensitive_note := old.sensitive_note;
    new.sensitive_flagged_by := old.sensitive_flagged_by;
    new.sensitive_flagged_at := old.sensitive_flagged_at;
  end if;

  -- A closed grievance with its written decision may be rated (feedback_block_now); everything else sensitive may not.
  if new.sensitive and public.feedback_block_now(new) is not null then
    if new.satisfaction is not null and (tg_op = 'INSERT' or new.satisfaction is distinct from old.satisfaction) then
      raise exception 'Case #% takes no satisfaction rating or review request: it is %', new.number,
                      public.feedback_block_label(new.sensitive_reason)
        using errcode = 'check_violation',
              hint = 'Family Concierge never asks for a rating or a review on grievances, allegations, severity 5 emergencies, crisis, death or end-of-life cases, or cases flagged sensitive.';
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

-- A hand flag goes on the case timeline with who flagged it and why (staff only, never shown to the family); so does a
-- signed-in user's change that first made the case sensitive for an automatic reason, with what they changed.
create function public.tg_cases_flag_event()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_what text;
begin
  if new.sensitive_flagged_at is not null
     and (tg_op = 'INSERT' or new.sensitive_flagged_at is distinct from old.sensitive_flagged_at) then
    if new.sensitive_reason = 'flagged' or tg_op = 'INSERT' then
      insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, body, detail)
      values (new.id, new.facility_id, new.org_id, public.current_actor(), auth.uid(), 'note',
              'Flagged sensitive: no rating or review request. Reason: ' || coalesce(new.sensitive_note, '-'),
              jsonb_build_object('sensitive_reason', new.sensitive_reason, 'flagged_by', new.sensitive_flagged_by));
    else
      v_what := concat_ws('; ',
        case when new.category is distinct from old.category
             then 'category ' || coalesce(old.category, 'none') || ' to ' || coalesce(new.category, 'none') end,
        case when new.priority is distinct from old.priority
             then 'severity ' || public.case_severity(old.priority) || ' to ' || public.case_severity(new.priority) end,
        case when new.is_grievance and not old.is_grievance then 'marked a grievance' end,
        case when new.is_allegation and not old.is_allegation then 'marked an allegation' end);
      insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, body, detail)
      values (new.id, new.facility_id, new.org_id, public.current_actor(), auth.uid(), 'note',
              'Now sensitive: ' || public.feedback_block_label(new.sensitive_reason) || '. No rating or review request. '
              || 'Changed: ' || coalesce(nullif(v_what, ''), 'the case') || '.',
              jsonb_build_object('sensitive_reason', new.sensitive_reason, 'flagged_by', new.sensitive_flagged_by,
                                 'old_category', old.category, 'new_category', new.category,
                                 'old_priority', old.priority, 'new_priority', new.priority));
    end if;
  end if;
  return null;
end
$$;
create trigger tg_cases_flag_event after insert or update on public.cases
  for each row execute function public.tg_cases_flag_event();

-- The case audit (0001) also records the flag, its reason code and who flagged by hand (never the free text, which
-- is on the case and its timeline).
drop trigger tg_audit on public.cases;
create trigger tg_audit after insert or update or delete on public.cases
  for each row execute function public.tg_audit_row_change(
    'status', 'priority', 'department', 'category', 'assignee_id', 'is_grievance', 'sla_due_at',
    'escalation_level', 'satisfaction', 'source', 'conversation_id', 'contact_id', 'resident_id',
    'sensitive', 'sensitive_reason', 'sensitive_flagged_by');

-- "Never asked" (SPEC 3.3 reporting): every case of the building resolved in the last p_days (default 30, 1-366) that
-- is kept out of the rating ask now and was not asked before it was (a case already asked, answered or not, is not
-- listed), with the reason and who made it sensitive, when and, for a hand flag, their written reason (null for a case
-- flagged before reasons were required). A resolved case that was simply never asked (no contact, opted out) is not a
-- sensitivity exclusion and is not listed here. Owners, admins and the service role see the whole building; a director
-- sees the cases they can see (can_view_case), so other departments' crisis cases and flag reasons stay with them.
create function public.never_asked_cases(p_facility uuid, p_days integer default 30)
returns table (case_id uuid, case_number bigint, department text, status public.case_status, resolved_at timestamptz,
               reason text, reason_label text, flagged_by uuid, flagged_by_name text, flagged_at timestamptz,
               flag_reason text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_facility_manager(p_facility) then
    raise exception 'Only an owner, administrator or director sees which cases were never asked'
      using errcode = 'insufficient_privilege';
  end if;
  return query
    select c.id, c.number, c.department, c.status, c.resolved_at, x.why, public.feedback_block_label(x.why),
           c.sensitive_flagged_by, coalesce(m.display_name, u.email), c.sensitive_flagged_at, c.sensitive_note
      from public.cases c
      cross join lateral (select public.feedback_block_now(c) as why) x
      left join public.members m on m.user_id = c.sensitive_flagged_by and m.org_id = c.org_id
      left join auth.users u on u.id = c.sensitive_flagged_by
     where c.facility_id = p_facility
       and c.resolved_at > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 366))
       and x.why is not null
       and not exists (select 1 from public.service_ratings r where r.case_id = c.id)
       and (auth.uid() is null or public.is_facility_admin(p_facility)
            or public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id))
     order by c.resolved_at desc, c.number desc;
end
$$;

-- =============================================================================
-- 4. Asking and recording
-- =============================================================================
-- Case asks: always (after every resolved, non-sensitive case). Session asks: not if this contact was asked
-- anything in this building within ratings.cooldown_hours (default 24, 0-168).
create function public.rating_ask_allowed(p_facility uuid, p_contact uuid, p_kind text, p_at timestamptz default now())
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
           when p_kind = 'case' then true
           when p_kind <> 'session' or p_contact is null then false
           else not exists (
             select 1 from public.service_ratings r
              where r.facility_id = p_facility and r.contact_id = p_contact
                and r.asked_at > p_at - make_interval(hours => (
                      select coalesce((f.settings #>> '{ratings,cooldown_hours}')::integer, 24)
                        from public.facilities f where f.id = p_facility))
                and r.asked_at <= p_at)
         end
$$;

create function public.open_rating_ask(p_facility uuid, p_contact uuid, p_kind text, p_case uuid, p_conversation uuid,
                                       p_channel public.channel)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c     public.cases;
  v_why text;
  v_id  uuid;
begin
  if auth.uid() is not null then
    raise exception 'open_rating_ask is for the service role' using errcode = 'insufficient_privilege';
  end if;
  if p_kind = 'case' then
    select * into c from public.cases where id = p_case and facility_id = p_facility;
    if not found then
      raise exception 'case not found in this facility' using errcode = 'no_data_found';
    end if;
    v_why := public.feedback_block_now(c);
    if v_why is not null then
      raise exception 'Case #% takes no rating: it is %', c.number, public.feedback_block_label(v_why) using errcode = 'check_violation';
    end if;
    if c.status not in ('resolved', 'closed') then
      raise exception 'case #% is not resolved yet', c.number using errcode = 'check_violation';
    end if;
    select r.id into v_id from public.service_ratings r where r.case_id = p_case and r.answered_at is null
     order by r.asked_at desc limit 1;
    if v_id is not null then
      return v_id;
    end if;
    insert into public.service_ratings (facility_id, contact_id, conversation_id, case_id, kind, channel, department, assignee_id)
    values (p_facility, coalesce(p_contact, c.contact_id), coalesce(p_conversation, c.conversation_id), p_case, 'case', p_channel,
            c.department, c.assignee_id)
    returning id into v_id;
  elsif p_kind = 'session' then
    if not public.rating_ask_allowed(p_facility, p_contact, 'session') then
      raise exception 'No session rating ask: this contact was asked within the cool-down' using errcode = 'check_violation';
    end if;
    insert into public.service_ratings (facility_id, contact_id, conversation_id, kind, channel)
    values (p_facility, p_contact, p_conversation, 'session', p_channel)
    returning id into v_id;
  else
    raise exception 'kind must be case or session' using errcode = 'check_violation';
  end if;
  return v_id;
end
$$;

-- Back to in progress after the family said it was not taken care of: fresh SLA, reopen count, a service-recovery
-- call within 4 hours. Only from resolved (a closed case gets a follow-up case instead, see record_rating).
create function public.reopen_case(p_case uuid, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c public.cases;
begin
  select * into c from public.cases where id = p_case;
  if not found or (auth.uid() is not null
                   and (coalesce(current_setting('evenline.rate_case', true), '') <> 'on'
                        and (not public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id)
                             or not public.is_facility_staff(c.facility_id)))) then
    raise exception 'case not found' using errcode = 'no_data_found';
  end if;
  if c.status <> 'resolved' then
    raise exception 'Only a resolved case can be reopened (case #% is %)', c.number, c.status using errcode = 'check_violation';
  end if;
  perform set_config('evenline.reopen', 'on', true);
  update public.cases
     set status = 'in_progress', resolved_at = null, reopened_at = now(), reopen_count = reopen_count + 1,
         sla_due_at = least(case when c.priority = 'P5' then now() + make_interval(days => least(greatest(coalesce(
                                   (select (f.settings #>> '{sla,minor_days}')::integer from public.facilities f where f.id = c.facility_id), 5), 1), 14))
                                 else public.compute_sla_due_at(c.priority, now()) end,
                            coalesce(c.regulatory_due_at, 'infinity'::timestamptz)),
         next_escalation_at = now(), escalation_level = 0, sla_breached_at = null
   where id = p_case;
  perform set_config('evenline.reopen', '', true);
  insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, body, detail, visible_to_family)
  values (c.id, c.facility_id, c.org_id, public.current_actor(), auth.uid(), 'reopened',
          'Family said it was not taken care of', jsonb_build_object('reason', coalesce(p_reason, 'not_taken_care_of')), true);
  insert into public.case_tasks (case_id, facility_id, kind, title, due_at)
  values (c.id, c.facility_id, 'service_recovery_call', 'Service recovery: call the family today', now() + interval '4 hours');
end
$$;

-- Applies an answer (partial answers allowed: a score, a Yes/No, or both). Internal: callers check who may answer.
create function public.apply_rating(p_rating uuid, p_score integer, p_taken boolean)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r       public.service_ratings;
  c       public.cases;
  f       record;
  v_score integer;
  v_taken boolean;
  v_new   uuid;
  v_why   text;
  v_done  boolean;
begin
  select * into r from public.service_ratings where id = p_rating for update;
  if not found then
    raise exception 'rating not found' using errcode = 'no_data_found';
  end if;
  if p_score is not null and p_score not between 1 and 10 then
    raise exception 'rating must be 1 to 10' using errcode = 'check_violation';
  end if;
  select x.settings, x.timezone into f from public.facilities x where x.id = r.facility_id;
  v_score := coalesce(p_score, r.score);
  v_taken := coalesce(p_taken, r.taken_care_of);
  v_done := v_score is not null and v_taken is not null;
  if r.kind = 'case' then
    select * into c from public.cases where id = r.case_id;
    v_why := public.feedback_block_now(c);
    if v_why is not null then
      raise exception 'Case #% takes no satisfaction rating or review request: it is %', c.number, public.feedback_block_label(v_why)
        using errcode = 'check_violation',
              hint = 'Family Concierge never asks for a rating or a review on open grievances, allegations, severity 5 emergencies, crisis, death or end-of-life cases, or cases flagged sensitive.';
    end if;
  end if;
  update public.service_ratings
     set score = v_score, taken_care_of = v_taken,
         answered_at = case when v_done then coalesce(answered_at, now()) else answered_at end
   where id = p_rating;
  if r.kind = 'case' then
    perform set_config('evenline.rate_case', 'on', true);
    update public.cases set satisfaction = coalesce(v_score, satisfaction), taken_care_of = coalesce(v_taken, taken_care_of)
     where id = c.id;
    if v_taken is false and r.taken_care_of is distinct from false then
      if c.status = 'resolved' then
        perform public.reopen_case(c.id, 'not_taken_care_of');
        v_new := c.id;
      elsif c.status = 'closed' then
        insert into public.cases (facility_id, contact_id, conversation_id, resident_id, title, description, category, department,
                                  priority, source, follow_up_of)
        values (c.facility_id, c.contact_id, c.conversation_id, c.resident_id, 'Not taken care of: case #' || c.number,
                'The family said case #' || c.number || ' was not taken care of.', 'service_recovery',
                (select p.emergency_rules ->> 'allegation_department' from public.facilities x
                   join public.care_packs p on p.care_type = x.care_type where x.id = c.facility_id),
                'P3', 'system', c.id)
        returning id into v_new;
      end if;
    end if;
    perform set_config('evenline.rate_case', '', true);
  elsif v_taken is false and r.taken_care_of is distinct from false then
    perform set_config('evenline.rate_case', 'on', true);
    insert into public.cases (facility_id, contact_id, conversation_id, title, description, category, department, priority, source)
    values (r.facility_id, r.contact_id, r.conversation_id,
            'Not taken care of: conversation on ' || to_char(r.asked_at at time zone f.timezone, 'Mon FMDD'),
            'The family said the conversation was not taken care of.', 'service_recovery',
            (select p.emergency_rules ->> 'allegation_department' from public.facilities x
               join public.care_packs p on p.care_type = x.care_type where x.id = r.facility_id),
            'P3', 'system')
    returning id into v_new;
    perform set_config('evenline.rate_case', '', true);
  end if;
  if v_new is not null then
    update public.service_ratings set reopened_case_id = v_new where id = p_rating;
  end if;
  return jsonb_build_object('complete', v_done,
                            'needs_alert', (v_score is not null and v_score <= public.low_rating_max()) or v_taken is false,
                            'reopened_case_id', v_new,
                            'invite_url', case when v_done then public.review_url(f.settings) end);
end
$$;

-- The line (service role) or the family member whose contact was asked. The check fails closed: facility_role() and
-- my_family_contact() are null for someone with no role in that building (an outsider, a family member of another
-- building), and a null must refuse, never fall through to apply_rating ("is not true", not "not (...)").
create function public.record_rating(p_rating uuid, p_score integer, p_taken boolean)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.service_ratings;
begin
  select * into r from public.service_ratings where id = p_rating;
  if not found or (auth.uid() is not null
                   and (public.facility_role(r.facility_id) = 'family' and r.contact_id is not null
                        and r.contact_id = public.my_family_contact(r.facility_id)) is not true) then
    raise exception 'rating not found' using errcode = 'no_data_found';
  end if;
  return public.apply_rating(p_rating, p_score, p_taken);
end
$$;

-- Family app (and staff entering a rating the family gave by phone): checks as before, 1-10 now, recorded as a
-- case rating (an ask row is created when none was open). A rating a team member enters is marked with who entered
-- it (entered_by) and, when no ask was open, recorded as given by phone, so it is never mistaken for one the family
-- gave in the app.
drop function public.rate_case(uuid, integer);
create function public.rate_case(p_case uuid, p_rating integer, p_taken_care_of boolean default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c       public.cases;
  v_why   text;
  v_id    uuid;
  v_staff boolean;
begin
  select * into c from public.cases where id = p_case;
  if not found or not public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id) then
    raise exception 'case not found' using errcode = 'no_data_found';
  end if;
  v_why := public.feedback_block_now(c);
  if v_why is not null then
    raise exception 'Case #% takes no satisfaction rating or review request: it is %', c.number, public.feedback_block_label(v_why)
      using errcode = 'check_violation',
            hint = 'Family Concierge never asks for a rating or a review on open grievances, allegations, severity 5 emergencies, crisis, death or end-of-life cases, or cases flagged sensitive.';
  end if;
  if c.status not in ('resolved', 'closed') then
    raise exception 'case #% is not resolved yet', c.number using errcode = 'check_violation';
  end if;
  if p_rating is null or p_rating not between 1 and 10 then
    raise exception 'rating must be 1 to 10' using errcode = 'check_violation';
  end if;
  v_staff := auth.uid() is not null and public.facility_role(c.facility_id) is distinct from 'family';
  select r.id into v_id from public.service_ratings r where r.case_id = p_case and r.answered_at is null
   order by r.asked_at desc limit 1;
  if v_id is null then
    insert into public.service_ratings (facility_id, contact_id, conversation_id, case_id, kind, channel, department, assignee_id,
                                        entered_by)
    values (c.facility_id, c.contact_id, c.conversation_id, c.id, 'case',
            case when v_staff then 'voice' else 'app' end::public.channel, c.department, c.assignee_id,
            case when v_staff then auth.uid() end)
    returning id into v_id;
  elsif v_staff then
    update public.service_ratings set entered_by = auth.uid() where id = v_id;
  end if;
  return public.apply_rating(v_id, p_rating, p_taken_care_of);
end
$$;

-- =============================================================================
-- 5. Review requests and the review link
-- =============================================================================
-- No score-based setting for the review invitation either: a key such as min_score or threshold would be stored and
-- ignored, which reads as gating that is not there. Only the legacy min_rating (ignored, SPEC 3.4) is left for older
-- rows; tools/provision.ts already refuses it on new ones.
alter table public.facilities add constraint facilities_reputation_no_score_keys
  check (not coalesce(settings -> 'reputation', '{}'::jsonb) ?| array['min_score', 'min_stars', 'min_rate', 'max_score',
         'score_min', 'score_threshold', 'threshold', 'gate', 'gating', 'positive_only', 'only_positive', 'only_happy',
         'happy_only', 'filter', 'ask_if', 'ask_when']);
-- The Google review link (SPEC 3.4): reputation.review_url when it is https, else the write-review link for a valid
-- Place ID, else null (no invitation is sent to anyone).
create function public.review_url(p_settings jsonb)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
           when coalesce(p_settings #>> '{reputation,review_url}', '') ~ '^https://[^\s]+$' then p_settings #>> '{reputation,review_url}'
           when coalesce(p_settings #>> '{reputation,place_id}', '') ~ '^[A-Za-z0-9_-]{10,}$'
             then 'https://search.google.com/local/writereview?placeid=' || (p_settings #>> '{reputation,place_id}')
         end
$$;

create or replace function public.tg_outbound_review_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  c      public.cases;
  r      public.service_ratings;
  v_why  text;
begin
  if new.purpose is distinct from 'review_request' then
    return new;
  end if;
  if new.related_entity = 'service_ratings' and new.related_id is not null then
    select * into r from public.service_ratings x where x.id = new.related_id;
    if not found or r.facility_id is distinct from new.facility_id then
      raise exception 'Review request refused: rating not found in this facility' using errcode = 'check_violation';
    end if;
    if r.score is null or r.taken_care_of is null then
      raise exception 'Review request refused: the rating has not been answered' using errcode = 'check_violation';
    end if;
    if r.case_id is null then
      return new;
    end if;
    select * into c from public.cases x where x.id = r.case_id;
    v_why := public.feedback_block_now(c);
    if v_why is not null then
      raise exception 'Review request refused for case #%: it is %', c.number, public.feedback_block_label(v_why)
        using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.related_entity is distinct from 'cases' or new.related_id is null then
    raise exception 'A review request must name the rated case (related_entity cases) or the answered rating (service_ratings)'
      using errcode = 'check_violation';
  end if;
  select * into c from public.cases x where x.id = new.related_id;
  if not found or c.facility_id is distinct from new.facility_id then
    raise exception 'Review request refused: case not found in this facility' using errcode = 'check_violation';
  end if;
  v_why := public.feedback_block_now(c);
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

-- =============================================================================
-- 6. Privileges and comments
-- =============================================================================
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('low_rating_max', 'feedback_block_now', 'rating_ask_allowed', 'open_rating_ask', 'reopen_case',
                        'apply_rating', 'record_rating', 'rate_case', 'review_url', 'tg_cases_rules', 'tg_cases_care_rules',
                        'tg_outbound_review_guard', 'visible_length', 'tg_cases_flag_event', 'never_asked_cases')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$$;
revoke all on function public.apply_rating(uuid, integer, boolean) from service_role;
revoke all on function public.open_rating_ask(uuid, uuid, text, uuid, uuid, public.channel) from authenticated;
grant execute on function public.open_rating_ask(uuid, uuid, text, uuid, uuid, public.channel) to service_role;
grant execute on function
  public.low_rating_max(),
  public.rating_ask_allowed(uuid, uuid, text, timestamptz),
  public.record_rating(uuid, integer, boolean),
  public.rate_case(uuid, integer, boolean),
  public.reopen_case(uuid, text),
  public.review_url(jsonb),
  public.visible_length(text),
  public.never_asked_cases(uuid, integer)
  to authenticated, service_role;
grant execute on function public.feedback_block_now(public.cases) to service_role;

-- The hand-flag note, who flagged and when are for managers (never_asked_cases) and the staff timeline, never for the
-- family app: signed-in users read every other column of cases (RLS still decides which rows). A later migration that
-- adds a column to cases must grant select on it to authenticated.
revoke select on table public.cases from authenticated;
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_catalog.pg_attribute a
   where a.attrelid = 'public.cases'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('sensitive_note', 'sensitive_flagged_by', 'sensitive_flagged_at');
  execute format('grant select (%s) on table public.cases to authenticated', v_cols);
end
$$;

comment on function public.rate_case(uuid, integer, boolean) is
  'Family or staff rating (1-10, 10 best) of a resolved case, with the optional "was it taken care of?" answer. Refused for allegations, open grievances, P1, crisis, end of life and flagged cases.';
comment on function public.record_rating(uuid, integer, boolean) is
  'Answer to a rating ask (partial answers allowed). Service role or the family member who was asked. A "No" reopens a resolved case, opens a follow-up for a closed case or a session.';
comment on function public.open_rating_ask(uuid, uuid, text, uuid, uuid, public.channel) is
  'Service role only. Records a case or session rating ask; refuses blocked cases and session asks inside the cool-down.';
comment on table public.service_ratings is
  'Every rating asked (case or session, 1-10) and its answers. needs_alert: score <= 6 or "No" (one alert per rating).';
comment on column public.service_ratings.entered_by is
  'The team member who entered a rating the family gave by phone (rate_case); null when the family or the line recorded it.';
comment on column public.cases.sensitive is
  'No satisfaction rating and no review request, ever. Set automatically for grievances, allegations, P1, crisis and '
  'death / end-of-life cases, or by hand by an owner, admin or director with a written reason (sensitive_note); once '
  'set it cannot be cleared.';
comment on column public.cases.sensitive_reason is
  'grievance | allegation | p1 | crisis | end_of_life | flagged (by hand: see sensitive_note). Server-maintained.';
comment on column public.cases.sensitive_note is
  'Why the case was flagged sensitive by hand (at least 10 visible characters). Written only with the hand flag, then kept.';
comment on column public.cases.sensitive_flagged_by is
  'The owner, admin or director who flagged the case sensitive by hand, or the signed-in user whose change first made it '
  'sensitive for an automatic reason (null when the line or the case itself set it). Not readable by signed-in users.';
comment on function public.never_asked_cases(uuid, integer) is
  'Owner/admin (whole building), director (cases they can see) or service role. Resolved cases of the last p_days kept out of the rating ask and never asked: reason, who made them sensitive, when and, for a hand flag, why.';
