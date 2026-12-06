-- =============================================================================
-- Evenline 0003: new channels (web chat, family app, push, broadcasts) and hardening
-- =============================================================================
-- What this migration adds or changes, by area:
--   Channels    device_tokens (push), account_deletion_requests, chat rate limits (chat_take_turn),
--               members.notification_prefs, broadcasts.channels / urgent / send_started_at,
--               outbound_messages: channel 'push' and the new purposes.
--   SLA         cases.next_escalation_at drives the sweeper (no more 200-row window of exhausted ladders);
--               cases.reputation_processed_at (each rated case is followed up once).
--   Voice       conversations.transfer_accepted_at (call screening: voicemail is not "answered").
--   Staffing    call_offs.confirmed_at (an AI-logged call-off waits for an SMS confirmation from the
--               staff member's phone before replacement texts go out; staff-entered ones are confirmed).
--   TCPA        contacts.timezone (quiet hours in the recipient's time zone).
--   Tours       book_tour_slot(): capacity enforced under a per-facility advisory lock.
--   Integrity   tg_cases_rules (family inserts, server-owned bookkeeping), tg_reviews_approval (approval
--               tied to the approved text; rating is a source fact), passcodes (cumulative lockout,
--               manager-only reset, family notified), tenant checks in the routing helpers.
--   Access      transcripts, residents and contacts follow case access (minimum necessary).
--   Audit       row-change audit on orgs, facilities, members, contacts, residents, knowledge, broadcasts,
--               device_tokens and account_deletion_requests.
--   Care packs  SNF and ALF run the elopement protocol; every pack routes 'abuse_allegation'.
-- Conventions are the same as 0001 (SECURITY DEFINER helpers with an empty search_path, no PHI in audit).
-- =============================================================================

-- =============================================================================
-- 1. Columns on existing tables
-- =============================================================================

-- cases ------------------------------------------------------------------------
alter table public.cases
  add column next_escalation_at      timestamptz,
  add column reputation_processed_at timestamptz;
comment on column public.cases.next_escalation_at is
  'When the sla-sweeper next looks at this case. Starts at sla_due_at; each rung schedules the next; null once the ladder is used up.';
comment on column public.cases.reputation_processed_at is
  'Set once the satisfaction follow-up (review request and/or service-recovery alert) is done, so the sweeper never selects the case again.';

update public.cases
   set next_escalation_at = case when escalation_level = 0 then sla_due_at else coalesce(last_escalated_at, sla_due_at) end
 where status in ('new', 'assigned', 'in_progress');
update public.cases
   set reputation_processed_at = coalesce(greatest(review_requested_at, recovery_alerted_at), now())
 where satisfaction is not null and (review_requested_at is not null or recovery_alerted_at is not null);

drop index if exists public.cases_followup_idx;
create index cases_next_escalation_idx on public.cases (next_escalation_at)
  where status in ('new', 'assigned', 'in_progress') and next_escalation_at is not null;
create index cases_reputation_todo_idx on public.cases (resolved_at)
  where satisfaction is not null and reputation_processed_at is null;
create index cases_family_recent_idx on public.cases (contact_id, created_at) where source = 'family';

-- conversations ----------------------------------------------------------------
alter table public.conversations add column transfer_accepted_at timestamptz;
comment on column public.conversations.transfer_accepted_at is
  'Set when the person a call is transferred to presses 1 on the screening whisper. A bridged call without it went to voicemail.';

-- call_offs --------------------------------------------------------------------
-- Default now(): a call-off entered by staff in the console is confirmed. The concierge inserts null and asks
-- the staff member to confirm by SMS (caller ID can be spoofed); replacement texts wait for the confirmation.
alter table public.call_offs add column confirmed_at timestamptz default now();
update public.call_offs set confirmed_at = received_at;
comment on column public.call_offs.confirmed_at is
  'Null while an AI-logged call-off waits for the staff member to reply YES from the phone on file.';

-- contacts ---------------------------------------------------------------------
alter table public.contacts
  add column timezone                  text check (timezone is null or public.is_valid_timezone(timezone)),
  add column passcode_lockouts         integer not null default 0 check (passcode_lockouts >= 0),
  add column passcode_last_lockout_at  timestamptz,
  add column passcode_notice_pending   boolean not null default false;
comment on column public.contacts.timezone is 'Recipient time zone for TCPA quiet hours. Null = the facility''s.';
comment on column public.contacts.passcode_lockouts is
  'Lockouts in the current 24-hour run. The third locks the passcode until staff reset it (passcode_locked_until = infinity).';
comment on column public.contacts.passcode_notice_pending is
  'A team member changed the passcode; the sla-sweeper texts or emails the contact once (consent and quiet hours apply).';
create index contacts_passcode_notice_idx on public.contacts (id) where passcode_notice_pending;

-- members ----------------------------------------------------------------------
alter table public.members
  add column notification_prefs jsonb not null default '{}'::jsonb check (jsonb_typeof(notification_prefs) = 'object');
comment on column public.members.notification_prefs is
  'Per category {"new_cases": {"push": false}, ...}. Categories: p1, new_cases, sla_breaches, leads, call_offs, '
  'family_messages, broadcasts. P1 pages cannot be turned off. Set with set_my_notification_prefs().';

-- broadcasts -------------------------------------------------------------------
alter table public.broadcasts
  add column channels         text[] not null default '{}' check (channels <@ array['sms', 'email', 'push']::text[]),
  add column urgent           boolean not null default false,
  add column send_started_at  timestamptz;
comment on column public.broadcasts.channels is 'sms / email / push. Empty = the single legacy channel column (app = push).';
comment on column public.broadcasts.urgent is 'Urgent notices (e.g. a weather closure) may text during quiet hours; everything else waits until 8 am local.';
comment on column public.broadcasts.send_started_at is 'Claim taken by broadcast-send / the sweeper so a broadcast is sent once.';
create index broadcasts_scheduled_idx on public.broadcasts (scheduled_for)
  where sent_at is null and send_started_at is null and scheduled_for is not null;

-- outbound_messages: push channel + new purposes --------------------------------
alter table public.outbound_messages drop constraint if exists outbound_messages_channel_check;
alter table public.outbound_messages add constraint outbound_messages_channel_check
  check (channel in ('sms', 'voice', 'email', 'push'));
alter table public.outbound_messages drop constraint if exists outbound_messages_purpose_check;
alter table public.outbound_messages add constraint outbound_messages_purpose_check
  check (purpose in ('reply', 'emergency_page', 'escalation', 'case_alert', 'handoff', 'call_off_offer', 'call_off_update',
                     'scheduler_alert', 'review_request', 'service_recovery', 'lead_alert', 'broadcast',
                     'allegation_page', 'call_off_confirm', 'security_alert'));
create index outbound_messages_deferred_idx on public.outbound_messages (created_at)
  where status = 'queued' and purpose = 'broadcast';

-- =============================================================================
-- 2. New tables
-- =============================================================================

-- Push tokens: one row per device. A token belongs to one user at a time (unique); signing in as someone
-- else on the same device moves it (register_device_token).
create table public.device_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  platform      text not null check (platform in ('ios', 'android', 'web')),
  token         text not null unique check (length(token) between 16 and 4096 and token !~ '\s'),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index device_tokens_user_idx on public.device_tokens (user_id);
comment on table public.device_tokens is
  'Push tokens (FCM for android/web, APNs device token for ios). Read by the service role to send; '
  'users see and manage only their own rows. Invalid tokens are deleted when a send reports them.';

-- App-store account deletion (Apple 5.1.1(v), Google Play): the user asks, an owner/admin completes it.
-- user_id has no FK so the request survives as evidence after the auth user is deleted.
create table public.account_deletion_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  org_id        uuid not null references public.orgs (id),
  requested_at  timestamptz not null default now(),
  status        text not null default 'pending' check (status in ('pending', 'completed', 'rejected')),
  handled_by    uuid references auth.users (id) on delete set null,
  handled_at    timestamptz,
  note          text check (note is null or length(note) <= 2000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((status = 'pending') = (handled_at is null))
);
create unique index account_deletion_one_pending_uidx on public.account_deletion_requests (user_id, org_id)
  where status = 'pending';
create index account_deletion_org_idx on public.account_deletion_requests (org_id, status, requested_at);

-- Web-chat / family-app rate limits. Keys are hashes or ids (never a raw IP or session token).
create table public.chat_rate_limits (
  key           text primary key check (length(key) between 3 and 200),
  facility_id   uuid not null references public.facilities (id),
  window_start  timestamptz not null default now(),
  count         integer not null default 0,
  total         integer not null default 0,
  updated_at    timestamptz not null default now()
);
create index chat_rate_limits_updated_idx on public.chat_rate_limits (updated_at);

-- =============================================================================
-- 3. Functions
-- =============================================================================

-- Audit: TG_ARGV entries are
--   'col'   record old/new values of col (enums, ids, timestamps, booleans; never free text),
--   '~col'  for a jsonb object column, record only WHICH top-level keys changed (settings),
--   '-col'  ignore col entirely (bookkeeping that has its own audit rows, e.g. passcode counters).
-- entity_id is the row's id, else case_id (child tables), else user_id (members). orgs audit to themselves.
create or replace function public.tg_audit_row_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_new     jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old     jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row     jsonb := coalesce(v_new, v_old);
  v_changed text[];
  v_ignored text[] := array['updated_at'];
  v_values  jsonb := '{}'::jsonb;
  v_arg     text;
  v_col     text;
  v_keys    text[];
begin
  if tg_nargs > 0 then
    foreach v_arg in array tg_argv loop
      if left(v_arg, 1) = '-' then
        v_ignored := array_append(v_ignored, substr(v_arg, 2));
      end if;
    end loop;
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(n.key order by n.key), '{}')
      into v_changed
      from jsonb_each(v_new) as n
     where n.key <> all (v_ignored)
       and n.value is distinct from (v_old -> n.key);
    if cardinality(v_changed) = 0 then
      return null;
    end if;
  end if;

  if tg_nargs > 0 then
    foreach v_arg in array tg_argv loop
      continue when left(v_arg, 1) = '-';
      if left(v_arg, 1) = '~' then
        v_col := substr(v_arg, 2);
        if tg_op = 'UPDATE' and v_col = any (v_changed)
           and jsonb_typeof(v_new -> v_col) = 'object' and jsonb_typeof(v_old -> v_col) = 'object' then
          select coalesce(array_agg(k order by k), '{}') into v_keys
            from (select e.key as k from jsonb_each(v_new -> v_col) as e
                   where e.value is distinct from (v_old -> v_col -> e.key)
                  union
                  select e.key from jsonb_each(v_old -> v_col) as e
                   where not ((v_new -> v_col) ? e.key)) as s;
          v_values := v_values || jsonb_build_object(v_col, jsonb_build_object('changed_keys', to_jsonb(v_keys)));
        end if;
        continue;
      end if;
      v_col := v_arg;
      if (tg_op <> 'UPDATE' or v_col = any (v_changed))
         and (coalesce(v_old -> v_col, 'null'::jsonb) <> 'null'::jsonb
              or coalesce(v_new -> v_col, 'null'::jsonb) <> 'null'::jsonb) then
        v_values := v_values || jsonb_build_object(v_col,
          jsonb_strip_nulls(jsonb_build_object('old', v_old -> v_col, 'new', v_new -> v_col)));
      end if;
    end loop;
  end if;

  insert into public.audit_log (org_id, facility_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (coalesce((v_row ->> 'org_id')::uuid, case when tg_table_name = 'orgs' then (v_row ->> 'id')::uuid end),
          (v_row ->> 'facility_id')::uuid,
          public.current_actor(),
          auth.uid(),
          lower(tg_op),
          tg_table_name,
          coalesce(v_row ->> 'id', v_row ->> 'case_id', v_row ->> 'user_id')::uuid,
          jsonb_strip_nulls(jsonb_build_object('changed', to_jsonb(v_changed), 'values', v_values)));
  return null;
end
$$;

-- device_tokens carry no org: one audit row per org the user belongs to. Never records the token.
-- last_seen_at heartbeats are not audited.
create function public.tg_audit_device_tokens()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id       uuid;
  v_user     uuid;
  v_platform text;
  v_prev     uuid;
begin
  if tg_op = 'DELETE' then
    v_id := old.id; v_user := old.user_id; v_platform := old.platform;
  else
    v_id := new.id; v_user := new.user_id; v_platform := new.platform;
  end if;
  if tg_op = 'UPDATE' then
    if new.user_id is not distinct from old.user_id and new.platform is not distinct from old.platform
       and new.token is not distinct from old.token then
      return null;
    end if;
    if new.user_id is distinct from old.user_id then
      v_prev := old.user_id;
    end if;
  end if;
  insert into public.audit_log (org_id, actor, actor_user_id, action, entity, entity_id, detail)
  select distinct m.org_id, public.current_actor(), auth.uid(), lower(tg_op), 'device_tokens', v_id,
         jsonb_strip_nulls(jsonb_build_object('platform', v_platform, 'user_id', v_user, 'previous_user_id', v_prev))
    from public.members m
   where m.user_id = v_user or (v_prev is not null and m.user_id = v_prev);
  return null;
end
$$;

-- Cases: SLA clock, status bookkeeping, grievance gate (0001), plus:
--   * signed-in users cannot backdate (created_at = now()) or write server-owned bookkeeping
--     (escalation ladder, SLA breach, reputation follow-up stamps, satisfaction outside rate_case());
--   * a family member's case may only reference their own conversation and resident, and at most 5 per 24 h;
--   * next_escalation_at starts at sla_due_at and restarts with a priority change or a reopen.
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
      if public.facility_role(new.facility_id) = 'family' then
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
    -- Server-owned bookkeeping (sla-sweeper, notify, rate_case): signed-in users cannot write it.
    new.escalation_level := old.escalation_level;
    new.last_escalated_at := old.last_escalated_at;
    new.next_escalation_at := old.next_escalation_at;
    new.sla_breached_at := old.sla_breached_at;
    new.review_requested_at := old.review_requested_at;
    new.recovery_alerted_at := old.recovery_alerted_at;
    new.reputation_processed_at := old.reputation_processed_at;
    if new.satisfaction is distinct from old.satisfaction
       and coalesce(current_setting('evenline.rate_case', true), '') <> 'on' then
      new.satisfaction := old.satisfaction;
    end if;
  end if;
  if new.priority is distinct from old.priority then
    -- A re-prioritised case gets a fresh clock for its new priority and restarts the ladder.
    new.sla_due_at := public.compute_sla_due_at(new.priority, now());
    new.next_escalation_at := new.sla_due_at;
    new.escalation_level := 0;
    new.last_escalated_at := null;
    new.sla_breached_at := null;
  elsif new.sla_due_at is distinct from old.sla_due_at and v_uid is not null then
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
  end if;
  if new.status = 'closed' and old.status <> 'closed' then
    new.closed_at := now();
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

-- Satisfaction is written only through this RPC (the trigger above ignores direct writes by users).
create or replace function public.rate_case(p_case uuid, p_rating integer)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c public.cases;
begin
  select * into c from public.cases where id = p_case;
  if not found or not public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id) then
    raise exception 'case not found' using errcode = 'no_data_found';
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

-- Reviews: rating, text, author and source are facts from the review site (not editable by users).
-- A low-star reply's approval belongs to the exact text approved: editing the reply clears it, unless the
-- editor is the approver (who re-approves the new text).
create or replace function public.tg_reviews_approval()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    if v_uid is not null and (new.rating is distinct from old.rating or new.source is distinct from old.source
        or new.body is distinct from old.body or new.author is distinct from old.author
        or new.external_id is distinct from old.external_id or new.at is distinct from old.at or new.url is distinct from old.url) then
      raise exception 'The review itself (rating, text, author, source) cannot be edited' using errcode = 'insufficient_privilege';
    end if;
    if new.reply is distinct from old.reply and old.approved_by is not null
       and new.approved_by is not distinct from old.approved_by then
      if v_uid is not null and v_uid = new.approved_by then
        new.approved_at := now();          -- the approver edited their own approved text
      else
        new.approved_by := null;           -- approval no longer covers the text
        new.approved_at := null;
      end if;
    end if;
  end if;
  if new.approved_by is distinct from (case when tg_op = 'UPDATE' then old.approved_by end) then
    if new.approved_by is not null then
      if v_uid is not null and new.approved_by <> v_uid then
        raise exception 'You can only approve replies as yourself' using errcode = 'insufficient_privilege';
      end if;
      if not exists (
           select 1 from public.members m
           where m.user_id = new.approved_by and m.org_id = new.org_id
             and (m.role in ('owner', 'admin') or (m.role = 'director' and new.facility_id = any (m.facility_ids)))) then
        raise exception 'Approver must be an owner, admin or director of this facility' using errcode = 'insufficient_privilege';
      end if;
      new.approved_at := now();
    else
      new.approved_at := null;
    end if;
  end if;
  if new.rating <= 3 and new.reply_status in ('approved', 'posted') and new.approved_by is null then
    raise exception 'Replies to reviews rated % stars need manager approval first', new.rating
      using errcode = 'check_violation';
  end if;
  if new.reply_status = 'posted' and (tg_op = 'INSERT' or old.reply_status <> 'posted') then
    new.replied_at := coalesce(new.replied_at, now());
  end if;
  return new;
end
$$;

-- Broadcast delivery state belongs to broadcast-send / the sweeper; a sent broadcast is a record.
create function public.tg_broadcasts_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.sent_at := null;
    new.send_started_at := null;
    new.stats := '{}'::jsonb;
    return new;
  end if;
  if (old.sent_at is not null or old.send_started_at is not null)
     and (new.title is distinct from old.title or new.body is distinct from old.body or new.audience is distinct from old.audience
          or new.resident_ids is distinct from old.resident_ids or new.channel is distinct from old.channel
          or new.channels is distinct from old.channels or new.urgent is distinct from old.urgent) then
    raise exception 'This broadcast has already been sent and cannot be edited' using errcode = 'check_violation';
  end if;
  new.sent_at := old.sent_at;
  new.send_started_at := old.send_started_at;
  new.stats := old.stats;
  return new;
end
$$;

-- Account deletion requests: the requester is the signed-in user; only status/note change afterwards,
-- and handled_by / handled_at are stamped by the server.
create function public.tg_account_deletion_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.requested_at := now();
    if auth.uid() is not null then
      new.user_id := auth.uid();
      new.status := 'pending';
      new.handled_by := null;
      new.handled_at := null;
    end if;
    return new;
  end if;
  new.user_id := old.user_id;
  new.org_id := old.org_id;
  new.requested_at := old.requested_at;
  new.created_at := old.created_at;
  if new.status is distinct from old.status then
    if old.status <> 'pending' then
      raise exception 'A % deletion request cannot change status', old.status using errcode = 'check_violation';
    end if;
    new.handled_by := coalesce(auth.uid(), new.handled_by);
    new.handled_at := now();
  else
    new.handled_by := old.handled_by;
    new.handled_at := old.handled_at;
  end if;
  return new;
end
$$;

-- Passcodes ---------------------------------------------------------------------
-- Owners, admins and directors set (or clear) a contact's 4-8 digit passcode; the family is told by text or
-- email (sla-sweeper) when a team member changes it. A reset also lifts any lockout.
create or replace function public.set_contact_passcode(p_contact uuid, p_passcode text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_facility uuid;
  v_org      uuid;
begin
  select c.facility_id, c.org_id into v_facility, v_org from public.contacts c where c.id = p_contact;
  if v_facility is null then
    raise exception 'contact not found' using errcode = 'no_data_found';
  end if;
  -- Service role (no auth.uid) is trusted; signed-in users must manage the facility.
  if auth.uid() is not null and not public.is_facility_manager(v_facility) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege',
      hint = 'Owners, admins and directors can set or reset family passcodes.';
  end if;
  if p_passcode is not null and p_passcode !~ '^[0-9]{4,8}$' then
    raise exception 'passcode must be 4 to 8 digits' using errcode = 'check_violation';
  end if;

  update public.contacts
     set passcode_hash = case when p_passcode is null then null
                              else extensions.crypt(p_passcode, extensions.gen_salt('bf', 10)) end,
         passcode_failed_attempts = 0,
         passcode_locked_until = null,
         passcode_lockouts = 0,
         passcode_last_lockout_at = null,
         passcode_notice_pending = (auth.uid() is not null)
   where id = p_contact;

  insert into public.audit_log (org_id, facility_id, actor, actor_user_id, action, entity, entity_id)
  values (v_org, v_facility, public.current_actor(), auth.uid(),
          case when p_passcode is null then 'passcode_cleared' else 'passcode_set' end, 'contacts', p_contact);
end
$$;

-- Service role only (the concierge). Returns 'verified' | 'invalid' | 'locked' | 'locked_out' | 'no_passcode'.
-- Five failures lock the contact for 30 minutes. The third lockout within 24 hours locks the passcode until a
-- manager resets it and returns 'locked_out' once, so the concierge alerts the administrator.
create or replace function public.verify_contact_passcode(p_contact uuid, p_passcode text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c          record;
  v_result   text;
  v_lockouts integer;
begin
  select id, org_id, facility_id, passcode_hash, passcode_failed_attempts, passcode_locked_until,
         passcode_lockouts, passcode_last_lockout_at
    into c
    from public.contacts
   where id = p_contact
   for update;
  if not found then
    return 'invalid';
  end if;

  if c.passcode_hash is null then
    v_result := 'no_passcode';
  elsif c.passcode_locked_until is not null and c.passcode_locked_until > now() then
    v_result := 'locked';
  elsif coalesce(p_passcode, '') ~ '^[0-9]{4,8}$'
        and extensions.crypt(p_passcode, c.passcode_hash) = c.passcode_hash then
    v_result := 'verified';
    update public.contacts
       set passcode_failed_attempts = 0, passcode_locked_until = null, passcode_lockouts = 0, passcode_last_lockout_at = null
     where id = c.id;
  elsif c.passcode_failed_attempts + 1 >= 5 then
    v_lockouts := case when c.passcode_last_lockout_at > now() - interval '24 hours' then c.passcode_lockouts + 1 else 1 end;
    v_result := case when v_lockouts >= 3 then 'locked_out' else 'invalid' end;
    update public.contacts
       set passcode_failed_attempts = 0,
           passcode_locked_until    = case when v_lockouts >= 3 then 'infinity'::timestamptz else now() + interval '30 minutes' end,
           passcode_lockouts        = v_lockouts,
           passcode_last_lockout_at = now()
     where id = c.id;
  else
    v_result := 'invalid';
    update public.contacts set passcode_failed_attempts = c.passcode_failed_attempts + 1 where id = c.id;
  end if;

  insert into public.audit_log (org_id, facility_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (c.org_id, c.facility_id, public.current_actor(), auth.uid(), 'passcode_verify', 'contacts', c.id,
          jsonb_build_object('result', v_result));
  return v_result;
end
$$;

-- Routing helpers: same results as 0002, but only for members of the facility's org (or the service role /
-- triggers, where auth.uid() is null). Another tenant gets an empty list / null.
create or replace function public.facility_departments(p_facility uuid)
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select array(
      select jsonb_array_elements_text(
        case when jsonb_typeof(f.settings -> 'departments') = 'array'
                  and jsonb_array_length(f.settings -> 'departments') > 0
             then f.settings -> 'departments'
             else p.departments end))
    from public.facilities f
    join public.care_packs p on p.care_type = f.care_type
    where f.id = p_facility
      and ((select auth.uid()) is null
           or exists (select 1 from public.members m where m.org_id = f.org_id and m.user_id = (select auth.uid())))), '{}')
$$;

create or replace function public.route_intent(p_facility uuid, p_intent text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select coalesce(f.settings -> 'routing' ->> p_intent, p.intents ->> p_intent, p.intents ->> 'other')
  from public.facilities f
  join public.care_packs p on p.care_type = f.care_type
  where f.id = p_facility
    and ((select auth.uid()) is null
         or exists (select 1 from public.members m where m.org_id = f.org_id and m.user_id = (select auth.uid())))
$$;

create or replace function public.facility_stages(p_facility uuid)
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select array(select jsonb_array_elements_text(p.stages)) || array['Waitlist', 'Lost']
    from public.facilities f
    join public.care_packs p on p.care_type = f.care_type
    where f.id = p_facility
      and ((select auth.uid()) is null
           or exists (select 1 from public.members m where m.org_id = f.org_id and m.user_id = (select auth.uid())))), '{}')
$$;

-- Transcript access (minimum necessary). Owners/admins: all. Family: their own contact's conversations.
-- Directors, staff and on-call: conversations linked to a case they can see, conversations assigned to them,
-- and (directors, on-call) conversations waiting for a person (status handed_off).
create function public.can_view_conversation(p_conversation uuid, p_facility uuid, p_contact uuid,
                                             p_status public.conversation_status, p_assigned uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select case
             when m.role in ('owner', 'admin') then true
             when m.role = 'family' then p_contact is not null and p_contact = m.contact_id
             else p_assigned is not distinct from m.user_id
                  or (m.role in ('director', 'oncall') and p_status = 'handed_off')
                  or exists (select 1 from public.cases c
                             where c.conversation_id = p_conversation
                               and public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id))
           end
    from public.facilities f
    join public.members m on m.org_id = f.org_id and m.user_id = (select auth.uid())
    where f.id = p_facility
      and (m.role in ('owner', 'admin') or p_facility = any (m.facility_ids))
    limit 1
  ), false)
$$;

-- Tours: capacity is checked and the tour inserted under a per-facility advisory lock, so two callers booking
-- the same slot at once cannot overbook it. Returns the tour id, or null when the slot is full.
create function public.book_tour_slot(p_facility uuid, p_lead uuid, p_at timestamptz, p_duration integer,
                                      p_type public.tour_type, p_max integer)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_taken integer;
  v_id    uuid;
begin
  if p_duration is null or p_duration not between 15 and 240 then
    raise exception 'duration must be 15 to 240 minutes' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.leads l where l.id = p_lead and l.facility_id = p_facility) then
    raise exception 'lead not found at this facility' using errcode = 'no_data_found';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evenline:tours:' || p_facility::text, 0));
  select count(*) into v_taken
    from public.tours t
   where t.facility_id = p_facility
     and t.status in ('requested', 'scheduled')
     and t.at < p_at + make_interval(mins => p_duration)
     and t.at + make_interval(mins => t.duration_minutes) > p_at;
  if v_taken >= greatest(coalesce(p_max, 1), 1) then
    return null;
  end if;
  insert into public.tours (lead_id, at, duration_minutes, type, status, booked_by)
  values (p_lead, p_at, p_duration, p_type, 'scheduled', 'ai')
  returning id into v_id;
  return v_id;
end
$$;

-- Web chat / family app: one turn against a rate-limit bucket. Fixed window of p_window_seconds holding at most
-- p_limit turns; p_max_total caps the key's lifetime (0 = no cap). Rejected attempts count too.
create function public.chat_take_turn(p_key text, p_facility uuid, p_limit integer, p_window_seconds integer,
                                      p_max_total integer default 0)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_total integer;
begin
  if p_limit is null or p_limit < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'invalid rate limit' using errcode = 'check_violation';
  end if;
  insert into public.chat_rate_limits as r (key, facility_id, window_start, count, total, updated_at)
  values (p_key, p_facility, now(), 1, 1, now())
  on conflict (key) do update
     set count        = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then 1 else r.count + 1 end,
         window_start = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then now() else r.window_start end,
         total        = r.total + 1,
         updated_at   = now()
  returning count, total into v_count, v_total;
  return v_count <= p_limit and (coalesce(p_max_total, 0) <= 0 or v_total <= p_max_total);
end
$$;

-- Push tokens: register (or move to the signed-in user) a device token. Keeps the 20 most recent per user.
create function public.register_device_token(p_platform text, p_token text)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.members m where m.user_id = v_uid) then
    raise exception 'not a member of any organization' using errcode = 'insufficient_privilege';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android', 'web') then
    raise exception 'platform must be ios, android or web' using errcode = 'check_violation';
  end if;
  if p_token is null or length(p_token) not between 16 and 4096 or p_token ~ '\s' then
    raise exception 'invalid device token' using errcode = 'check_violation';
  end if;
  insert into public.device_tokens as d (user_id, platform, token)
  values (v_uid, p_platform, p_token)
  on conflict (token) do update
     set user_id = excluded.user_id, platform = excluded.platform, last_seen_at = now()
  returning d.id into v_id;
  delete from public.device_tokens d
   where d.user_id = v_uid
     and d.id not in (select x.id from public.device_tokens x where x.user_id = v_uid order by x.last_seen_at desc limit 20);
  return v_id;
end
$$;

create function public.unregister_device_token(p_token text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  delete from public.device_tokens where token = p_token and user_id = auth.uid();
  return found;
end
$$;

-- Each member sets their own alert preferences (members_update is admin-only).
create function public.set_my_notification_prefs(p_prefs jsonb, p_org uuid default null)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n   integer;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then
    raise exception 'preferences must be a JSON object' using errcode = 'check_violation';
  end if;
  if exists (select 1 from jsonb_each(p_prefs) e
              where e.key not in ('p1', 'new_cases', 'sla_breaches', 'leads', 'call_offs', 'family_messages', 'broadcasts')
                 or jsonb_typeof(e.value) <> 'object'
                 or exists (select 1 from jsonb_each(e.value) c
                             where c.key not in ('push', 'sms', 'email') or jsonb_typeof(c.value) <> 'boolean')) then
    raise exception 'unknown category or setting' using errcode = 'check_violation',
      hint = 'Categories: p1, new_cases, sla_breaches, leads, call_offs, family_messages, broadcasts. Settings: push, sms, email (true/false).';
  end if;
  if exists (select 1 from jsonb_each(p_prefs -> 'p1') c where c.value = 'false'::jsonb) then
    raise exception 'P1 emergency alerts cannot be turned off' using errcode = 'check_violation';
  end if;
  update public.members set notification_prefs = p_prefs
   where user_id = v_uid and (p_org is null or org_id = p_org);
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

-- =============================================================================
-- 4. Triggers
-- =============================================================================
create trigger tg_90_updated_at before update on public.account_deletion_requests
  for each row execute function public.tg_set_updated_at();
create trigger tg_20_account_deletion_rules before insert or update on public.account_deletion_requests
  for each row execute function public.tg_account_deletion_rules();
create trigger tg_20_broadcasts_rules before insert or update on public.broadcasts
  for each row execute function public.tg_broadcasts_rules();

-- Audit coverage (security page: every change to cases, contacts, settings, roles and permissions).
create trigger tg_audit after insert or update or delete on public.orgs
  for each row execute function public.tg_audit_row_change('plan', '~settings');
create trigger tg_audit after insert or update or delete on public.facilities
  for each row execute function public.tg_audit_row_change('care_type', 'timezone', 'beds', '~settings');
create trigger tg_audit after insert or update or delete on public.members
  for each row execute function public.tg_audit_row_change('user_id', 'role', 'facility_ids', 'departments', 'contact_id');
create trigger tg_audit after insert or update or delete on public.contacts
  for each row execute function public.tg_audit_row_change(
    'kind', 'resident_id', 'consent_sms', 'consent_sms_at', 'sms_opted_out_at', 'consent_email', 'consent_email_at',
    'language', 'timezone', 'has_passcode',
    '-passcode_failed_attempts', '-passcode_locked_until', '-passcode_lockouts', '-passcode_last_lockout_at',
    '-passcode_notice_pending');
create trigger tg_audit after insert or update or delete on public.residents
  for each row execute function public.tg_audit_row_change('status', 'move_in_date');
create trigger tg_audit after insert or update or delete on public.knowledge
  for each row execute function public.tg_audit_row_change('category', 'share_with', 'language', 'active');
create trigger tg_audit after insert or update or delete on public.broadcasts
  for each row execute function public.tg_audit_row_change(
    'audience', 'channel', 'channels', 'urgent', 'scheduled_for', 'send_started_at', 'sent_at', 'created_by');
create trigger tg_audit after insert or update or delete on public.account_deletion_requests
  for each row execute function public.tg_audit_row_change('user_id', 'status', 'handled_by', 'handled_at', 'requested_at');
create trigger tg_audit after insert or update or delete on public.device_tokens
  for each row execute function public.tg_audit_device_tokens();

-- =============================================================================
-- 5. Row Level Security
-- =============================================================================
alter table public.device_tokens enable row level security;
alter table public.account_deletion_requests enable row level security;
alter table public.chat_rate_limits enable row level security;
revoke all on table public.device_tokens, public.account_deletion_requests, public.chat_rate_limits from public, anon, authenticated;
grant select, insert, delete on table public.device_tokens to authenticated;
grant update (platform, last_seen_at) on table public.device_tokens to authenticated;
grant select, insert, update, delete on table public.device_tokens to service_role;
grant select, insert on table public.account_deletion_requests to authenticated;
grant update (status, note) on table public.account_deletion_requests to authenticated;
grant select, insert, update on table public.account_deletion_requests to service_role;
grant select, insert, update, delete on table public.chat_rate_limits to service_role;   -- no client access at all

create policy device_tokens_select on public.device_tokens for select to authenticated
  using (user_id = (select auth.uid()));
create policy device_tokens_insert on public.device_tokens for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy device_tokens_update on public.device_tokens for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy device_tokens_delete on public.device_tokens for delete to authenticated
  using (user_id = (select auth.uid()));

create policy account_deletion_select on public.account_deletion_requests for select to authenticated
  using (user_id = (select auth.uid()) or public.is_org_admin(org_id));
create policy account_deletion_insert on public.account_deletion_requests for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_org_member(org_id));
create policy account_deletion_update on public.account_deletion_requests for update to authenticated
  using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));

-- Transcripts follow conversation access; staff replies need access to the conversation.
drop policy conversations_select on public.conversations;
create policy conversations_select on public.conversations for select to authenticated
  using (public.can_view_conversation(id, facility_id, contact_id, status, assigned_staff_id));
drop policy conversations_update on public.conversations;
create policy conversations_update on public.conversations for update to authenticated
  using (public.is_facility_staff(facility_id)
         and public.can_view_conversation(id, facility_id, contact_id, status, assigned_staff_id))
  with check (public.is_facility_staff(facility_id));

drop policy messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id));   -- conversations RLS applies
drop policy messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (
    (author = 'staff' and staff_id = (select auth.uid()) and public.is_facility_staff(facility_id)
     and exists (select 1 from public.conversations c where c.id = conversation_id))
    or (author = 'caller' and staff_id is null
        and exists (select 1 from public.conversations c
                    where c.id = conversation_id and c.channel = 'app'
                      and c.contact_id = public.my_family_contact(c.facility_id))));

-- Residents: managers and on-call see the building; frontline staff see residents on cases they can see.
drop policy residents_select on public.residents;
create policy residents_select on public.residents for select to authenticated
  using (public.has_facility_role(facility_id, array['owner', 'admin', 'director', 'oncall']::public.member_role[])
         or id = public.my_family_resident(facility_id)
         or (public.is_facility_staff(facility_id)
             and exists (select 1 from public.cases c where c.resident_id = residents.id)));

-- Contacts: managers and on-call see the building; frontline staff see coworkers (call-off lists) and the
-- contacts on cases and conversations they can see; family see themselves.
drop policy contacts_select on public.contacts;
create policy contacts_select on public.contacts for select to authenticated
  using (public.has_facility_role(facility_id, array['owner', 'admin', 'director', 'oncall']::public.member_role[])
         or id = public.my_family_contact(facility_id)
         or (public.is_facility_staff(facility_id)
             and (kind = 'staff'
                  or exists (select 1 from public.cases c where c.contact_id = contacts.id)
                  or exists (select 1 from public.conversations v where v.contact_id = contacts.id))));

-- New contact columns: timezone is client-editable; lockout state is readable (console shows "locked").
grant select (timezone, passcode_locked_until) on table public.contacts to authenticated;
grant insert (timezone) on table public.contacts to authenticated;
grant update (timezone) on table public.contacts to authenticated;

-- =============================================================================
-- 6. Care packs
-- =============================================================================
-- SNF and ALF buildings commonly run secure dementia units: a missing resident starts the elopement protocol.
update public.care_packs
   set emergency_rules = emergency_rules || jsonb_build_object(
         'elopement_protocol', true,
         'notes', (emergency_rules ->> 'notes') || ' A report of a missing resident starts the elopement protocol: page the charge nurse and administrator, open a P1 case.')
 where care_type in ('snf', 'alf');

-- Allegations of abuse, neglect or exploitation go to the administrator / abuse coordinator's department.
update public.care_packs set intents = intents || '{"abuse_allegation": "Social Services"}' where care_type = 'snf';
update public.care_packs set intents = intents || '{"abuse_allegation": "Business Office"}' where care_type in ('alf', 'mc', 'ccrc');
update public.care_packs set intents = intents || '{"abuse_allegation": "Care Management"}' where care_type = 'home';
update public.care_packs set intents = intents || '{"abuse_allegation": "Social Work"}' where care_type = 'hospice';
update public.care_packs set intents = intents || '{"abuse_allegation": "Program"}' where care_type = 'adc';

-- =============================================================================
-- 7. Function privileges (same pattern as 0001/0002)
-- =============================================================================
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('tg_audit_device_tokens', 'tg_broadcasts_rules', 'tg_account_deletion_rules',
                        'can_view_conversation', 'book_tour_slot', 'chat_take_turn', 'register_device_token',
                        'unregister_device_token', 'set_my_notification_prefs')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$$;
grant execute on function
  public.can_view_conversation(uuid, uuid, uuid, public.conversation_status, uuid),
  public.register_device_token(text, text),
  public.unregister_device_token(text),
  public.set_my_notification_prefs(jsonb, uuid)
  to authenticated, service_role;
grant execute on function
  public.book_tour_slot(uuid, uuid, timestamptz, integer, public.tour_type, integer),
  public.chat_take_turn(text, uuid, integer, integer, integer)
  to service_role;

comment on function public.verify_contact_passcode(uuid, text) is
  'Service role only. verified | invalid | locked | locked_out (third lockout in 24 h: staff reset required) | no_passcode.';
comment on function public.book_tour_slot(uuid, uuid, timestamptz, integer, public.tour_type, integer) is
  'Service role only. Inserts a scheduled AI-booked tour if fewer than p_max overlap the slot; null when full.';
comment on function public.chat_take_turn(text, uuid, integer, integer, integer) is
  'Service role only (line-chat). True when the key may take another turn.';
