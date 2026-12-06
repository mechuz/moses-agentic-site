-- =============================================================================
-- Evenline core schema (SPEC.md §6) — tables, integrity rules, RLS, audit.
-- =============================================================================
-- Conventions used throughout this file
--   * Every tenant row carries org_id, and facility_id where relevant. Both are
--     derived server-side (tg_fill_tenant) from the facility or the parent row,
--     never trusted from the client.
--   * Composite foreign keys (child.parent_id, child.facility_id) ->
--     parent(id, facility_id) make cross-facility references impossible.
--   * Row Level Security is enabled on every table. Policies call SECURITY
--     DEFINER helpers that run with an empty search_path; everything inside
--     them is schema-qualified.
--   * Edge functions use the service role (bypasses RLS) and identify
--     themselves with the `x-evenline-actor` request header, which PostgREST
--     exposes as request.headers and the audit trigger records.
--   * PHI never goes into audit detail: audit rows list changed column names
--     plus a per-table whitelist of non-free-text values (status, priority...).
--   * Records are never cascade-deleted (HIPAA retention); only membership rows
--     cascade with their org / auth user.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;   -- crypt()/gen_salt() for passcodes

-- -----------------------------------------------------------------------------
-- Types
-- -----------------------------------------------------------------------------
create type public.care_type          as enum ('snf', 'alf', 'mc', 'ccrc', 'home', 'hospice', 'adc');
create type public.org_plan           as enum ('line', 'growth', 'portfolio');
create type public.member_role        as enum ('owner', 'admin', 'director', 'staff', 'oncall', 'family');
-- 'unknown' = a caller we have not identified yet (first call from a new number).
create type public.contact_kind       as enum ('resident', 'family', 'prospect', 'referral_partner', 'staff', 'vendor', 'unknown');
create type public.channel            as enum ('voice', 'sms', 'chat', 'app', 'email');
create type public.handled_by         as enum ('ai', 'human');
create type public.conversation_status as enum ('open', 'handed_off', 'closed');
create type public.message_author     as enum ('caller', 'ai', 'staff');
create type public.case_priority      as enum ('P1', 'P2', 'P3', 'P4');
create type public.case_status        as enum ('new', 'assigned', 'in_progress', 'resolved', 'closed');
create type public.resident_status    as enum ('pending', 'active', 'on_leave', 'discharged', 'deceased');
create type public.partner_kind       as enum ('hospital', 'placement', 'physician', 'home_health', 'hospice', 'other');
create type public.tour_type          as enum ('in_person', 'virtual');
create type public.tour_status        as enum ('requested', 'scheduled', 'completed', 'cancelled', 'no_show');
create type public.call_off_status    as enum ('open', 'offered', 'covered', 'uncovered');
create type public.offer_status       as enum ('pending', 'sent', 'accepted', 'declined', 'expired', 'cancelled', 'failed');
create type public.review_reply_status as enum ('none', 'drafted', 'pending_approval', 'approved', 'posted');
create type public.broadcast_audience as enum ('everyone', 'families', 'residents', 'staff');
create type public.knowledge_share    as enum ('public', 'verified');
create type public.outbound_status    as enum ('queued', 'sent', 'delivered', 'failed', 'blocked');

create domain public.e164 as text
  check (value ~ '^\+[1-9][0-9]{6,14}$');
create domain public.email_address as text
  check (value ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

-- -----------------------------------------------------------------------------
-- Pure helpers
-- -----------------------------------------------------------------------------
create function public.is_valid_timezone(p_tz text)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz)
$$;

-- SLA targets from SPEC: P1 15 min, P2 2 h, P3 24 h, P4 72 h.
create function public.sla_interval(p_priority public.case_priority)
returns interval
language sql immutable parallel safe
set search_path = ''
as $$
  select case p_priority
           when 'P1' then interval '15 minutes'
           when 'P2' then interval '2 hours'
           when 'P3' then interval '24 hours'
           else           interval '72 hours'
         end
$$;

create function public.compute_sla_due_at(p_priority public.case_priority, p_from timestamptz default now())
returns timestamptz
language sql stable parallel safe
set search_path = ''
as $$
  select p_from + public.sla_interval(p_priority)
$$;

create function public.tg_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- =============================================================================
-- Tables
-- =============================================================================

create table public.orgs (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 200),
  plan        public.org_plan not null default 'line',
  settings    jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.facilities (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.orgs (id),
  name        text not null check (length(btrim(name)) between 1 and 200),
  care_type   public.care_type not null,
  beds        integer check (beds is null or beds >= 0),
  units       jsonb not null default '[]'::jsonb check (jsonb_typeof(units) = 'array'),
  timezone    text not null default 'America/New_York' check (public.is_valid_timezone(timezone)),
  -- The Twilio number for this building's Line. Inbound webhooks resolve the facility by it.
  phone       public.e164 unique,
  address     text,          -- postal address (CAN-SPAM footer on outbound email)
  -- Operational configuration (on-call ladder, hours, AI switches, routing contacts...).
  -- Shape is documented in README.md ("Facility settings").
  settings    jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, org_id)
);
create index facilities_org_idx on public.facilities (org_id);

create table public.residents (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  facility_id   uuid not null,
  name          text not null check (length(btrim(name)) between 1 and 200),
  unit          text,
  level_of_care text,
  payer         text,
  move_in_date  date,
  status        public.resident_status not null default 'active',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id)
);
create index residents_facility_status_idx on public.residents (facility_id, status);

create table public.contacts (
  id                        uuid primary key default gen_random_uuid(),
  org_id                    uuid not null,
  facility_id               uuid not null,
  kind                      public.contact_kind not null default 'unknown',
  name                      text,
  phone                     public.e164,
  email                     public.email_address,
  relation                  text,              -- e.g. "daughter", "POA", "discharge planner"
  resident_id               uuid,              -- the resident this contact belongs to (family, resident)
  staff_role                text,              -- kind = staff: CNA, LPN, RN, Cook... (call-off replacement lists)
  -- Bcrypt hash of the family passcode. Never selectable by clients (column grants below);
  -- set via set_contact_passcode(), checked via verify_contact_passcode().
  passcode_hash             text,
  passcode_failed_attempts  integer not null default 0,
  passcode_locked_until     timestamptz,
  has_passcode              boolean generated always as (passcode_hash is not null) stored,
  consent_sms               boolean not null default false,
  consent_sms_at            timestamptz,
  sms_opted_out_at          timestamptz,
  consent_email             boolean not null default false,
  consent_email_at          timestamptz,
  language                  text not null default 'en' check (language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  notes                     text,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (resident_id, facility_id) references public.residents (id, facility_id)
);
create index contacts_facility_phone_idx on public.contacts (facility_id, phone);
create index contacts_facility_kind_idx on public.contacts (facility_id, kind);
create index contacts_resident_idx on public.contacts (resident_id) where resident_id is not null;
create index contacts_email_idx on public.contacts (facility_id, lower(email)) where email is not null;

create table public.members (
  user_id       uuid not null references auth.users (id) on delete cascade,
  org_id        uuid not null references public.orgs (id) on delete cascade,
  role          public.member_role not null,
  -- Facilities this member works in. Ignored for owner/admin (they see every facility in the org).
  facility_ids  uuid[] not null default '{}',
  -- Departments a director/staff member owns (case routing + visibility).
  departments   text[] not null default '{}',
  -- Family members: the contact row (in one of facility_ids) that represents them.
  contact_id    uuid references public.contacts (id),
  display_name  text,
  phone         public.e164,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (user_id, org_id),
  check (role <> 'family' or contact_id is not null)
);
create index members_org_idx on public.members (org_id);
create index members_contact_idx on public.members (contact_id) where contact_id is not null;

create table public.conversations (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  facility_id        uuid not null,
  channel            public.channel not null,
  contact_id         uuid,
  started_at         timestamptz not null default now(),
  ended_at           timestamptz,
  last_message_at    timestamptz not null default now(),
  ai_summary         text,
  intent             text,
  sentiment          numeric(3, 2) check (sentiment between -1 and 1),
  confidence         numeric(3, 2) check (confidence between 0 and 1),
  language           text,
  handled_by         public.handled_by not null default 'ai',
  status             public.conversation_status not null default 'open',
  handoff_reason     text,
  assigned_staff_id  uuid references auth.users (id),
  -- Provider id: Twilio CallSid for voice. Unique per channel so retried webhooks are idempotent.
  external_ref       text,
  -- Session-level identity verification (SPEC §5 PHI rule).
  verified_at        timestamptz,
  awaiting_passcode  boolean not null default false,
  passcode_attempts  integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (contact_id, facility_id) references public.contacts (id, facility_id)
);
create unique index conversations_external_ref_uidx on public.conversations (channel, external_ref) where external_ref is not null;
create index conversations_facility_started_idx on public.conversations (facility_id, started_at desc);
create index conversations_contact_recent_idx on public.conversations (contact_id, last_message_at desc);
create index conversations_open_idx on public.conversations (facility_id, status) where status <> 'closed';

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  facility_id      uuid not null,
  conversation_id  uuid not null,
  at               timestamptz not null default now(),
  author           public.message_author not null,
  staff_id         uuid references auth.users (id),
  body             text not null,
  audio_url        text,
  external_ref     text,          -- Twilio MessageSid (idempotency)
  meta             jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (conversation_id, facility_id) references public.conversations (id, facility_id),
  check (author <> 'staff' or staff_id is not null)
);
create index messages_conversation_at_idx on public.messages (conversation_id, at);
create unique index messages_external_ref_uidx on public.messages (facility_id, external_ref) where external_ref is not null;

create table public.cases (
  id                     uuid primary key default gen_random_uuid(),
  number                 bigint generated always as identity unique,   -- human-friendly "#1042"
  org_id                 uuid not null,
  facility_id            uuid not null,
  conversation_id        uuid,
  contact_id             uuid,
  resident_id            uuid,
  title                  text not null check (length(btrim(title)) between 1 and 300),
  description            text,
  category               text not null default 'other',
  department             text not null,
  priority               public.case_priority not null default 'P3',
  status                 public.case_status not null default 'new',
  assignee_id            uuid references auth.users (id),
  sla_due_at             timestamptz not null,          -- computed by trigger from priority
  resolved_at            timestamptz,
  closed_at              timestamptz,
  is_grievance           boolean not null default false,
  satisfaction           smallint check (satisfaction between 1 and 5),
  corrective_action_ref  text,                          -- SurveyPass corrective action id
  source                 text not null default 'staff' check (source in ('ai', 'staff', 'family', 'system')),
  -- SLA ladder state (sla-sweeper)
  escalation_level       integer not null default 0 check (escalation_level >= 0),
  last_escalated_at      timestamptz,
  sla_breached_at        timestamptz,
  -- Reputation follow-up state (notify / sla-sweeper)
  review_requested_at    timestamptz,
  recovery_alerted_at    timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (conversation_id, facility_id) references public.conversations (id, facility_id),
  foreign key (contact_id, facility_id) references public.contacts (id, facility_id),
  foreign key (resident_id, facility_id) references public.residents (id, facility_id)
);
create index cases_facility_status_idx on public.cases (facility_id, status, priority);
create index cases_facility_department_idx on public.cases (facility_id, department);
create index cases_sla_open_idx on public.cases (sla_due_at) where status in ('new', 'assigned', 'in_progress');
create index cases_assignee_idx on public.cases (assignee_id) where assignee_id is not null;
create index cases_conversation_idx on public.cases (conversation_id) where conversation_id is not null;
create index cases_contact_idx on public.cases (contact_id) where contact_id is not null;
create index cases_resident_idx on public.cases (resident_id) where resident_id is not null;
create index cases_followup_idx on public.cases (resolved_at)
  where satisfaction is not null and review_requested_at is null and recovery_alerted_at is null;

create table public.case_events (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  facility_id    uuid not null,
  case_id        uuid not null,
  at             timestamptz not null default now(),
  actor          text not null,           -- 'user:<uuid>' | 'svc:ai:concierge' | 'svc:sla-sweeper' ...
  actor_user_id  uuid references auth.users (id),
  kind           text not null check (kind in ('created', 'status', 'assigned', 'priority', 'note', 'escalation',
                                               'notification', 'grievance', 'ai_action', 'family_update')),
  body           text,
  -- Family app shows only events explicitly marked visible (never internal notes).
  visible_to_family boolean not null default false,
  detail         jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (case_id, facility_id) references public.cases (id, facility_id)
);
create index case_events_case_at_idx on public.case_events (case_id, at);

-- Grievance log in surveyor format (CMS F585 for SNF; state rules for ALF/MC).
create table public.grievances (
  case_id           uuid primary key,
  org_id            uuid not null,
  facility_id       uuid not null,
  received_at       timestamptz not null default now(),
  complainant       text,
  issue             text,
  investigation     text,
  findings          text,
  decision          text,          -- the written decision
  decision_sent_at  timestamptz,
  closed_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (case_id, facility_id) references public.cases (id, facility_id),
  -- Backstop for tg_grievances_validate (which raises a friendlier message).
  constraint grievance_complete_before_close check (
    closed_at is null or (
          nullif(btrim(complainant), '')   is not null
      and nullif(btrim(issue), '')         is not null
      and nullif(btrim(investigation), '') is not null
      and nullif(btrim(findings), '')      is not null
      and nullif(btrim(decision), '')      is not null
      and decision_sent_at is not null
      and closed_at >= received_at
      and decision_sent_at >= received_at
    )
  )
);
create index grievances_facility_idx on public.grievances (facility_id, received_at desc);

create table public.referral_partners (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  facility_id  uuid not null,
  name         text not null,
  kind         public.partner_kind not null default 'other',
  contact      jsonb not null default '{}'::jsonb check (jsonb_typeof(contact) = 'object'),  -- {name, phone, email}
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id)
);
create index referral_partners_facility_idx on public.referral_partners (facility_id);

create table public.leads (
  id                      uuid primary key default gen_random_uuid(),
  org_id                  uuid not null,
  facility_id             uuid not null,
  contact_id              uuid,
  conversation_id         uuid,
  name                    text not null,           -- the inquirer
  for_whom                text,                    -- the prospective resident ("my mother")
  care_need               text,
  stage                   text not null,           -- validated against the care pack (0002)
  source                  text not null default 'phone',
  partner_id              uuid,
  payer                   text,
  budget                  numeric(12, 2) check (budget is null or budget >= 0),   -- monthly, USD
  target_move_in          date,
  first_response_seconds  integer check (first_response_seconds is null or first_response_seconds >= 0),
  next_step               text,
  next_step_at            timestamptz,
  owner_id                uuid references auth.users (id),
  lost_reason             text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (contact_id, facility_id) references public.contacts (id, facility_id),
  foreign key (conversation_id, facility_id) references public.conversations (id, facility_id),
  foreign key (partner_id, facility_id) references public.referral_partners (id, facility_id)
);
create index leads_facility_stage_idx on public.leads (facility_id, stage);
create index leads_contact_idx on public.leads (contact_id) where contact_id is not null;
create index leads_partner_idx on public.leads (partner_id) where partner_id is not null;
create index leads_next_step_idx on public.leads (facility_id, next_step_at) where next_step_at is not null;

create table public.tours (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  facility_id       uuid not null,
  lead_id           uuid not null,
  at                timestamptz not null,
  duration_minutes  integer not null default 60 check (duration_minutes between 15 and 240),
  type              public.tour_type not null default 'in_person',
  status            public.tour_status not null default 'scheduled',
  notes             text,
  booked_by         text not null default 'staff' check (booked_by in ('ai', 'staff')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (lead_id, facility_id) references public.leads (id, facility_id)
);
create index tours_lead_idx on public.tours (lead_id);
create index tours_facility_at_idx on public.tours (facility_id, at) where status in ('requested', 'scheduled');

create table public.call_offs (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null,
  facility_id            uuid not null,
  staff_contact_id       uuid not null,
  conversation_id        uuid,
  shift_date             date not null,
  shift                  text not null check (shift in ('day', 'evening', 'night', 'other')),
  role                   text not null,
  reason                 text,          -- "sick" / "personal" — never medical detail
  received_at            timestamptz not null default now(),
  status                 public.call_off_status not null default 'open',
  covered_by             uuid,
  covered_at             timestamptz,
  offer_wave             integer not null default 0,
  next_wave_at           timestamptz,
  scheduler_notified_at  timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (id, facility_id),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (staff_contact_id, facility_id) references public.contacts (id, facility_id),
  foreign key (covered_by, facility_id) references public.contacts (id, facility_id),
  foreign key (conversation_id, facility_id) references public.conversations (id, facility_id),
  check (status <> 'covered' or covered_by is not null)
);
create index call_offs_facility_date_idx on public.call_offs (facility_id, shift_date);
create index call_offs_active_idx on public.call_offs (next_wave_at) where status in ('open', 'offered');

-- One row per person on the replacement list for a call-off, in list order.
create table public.call_off_offers (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  facility_id   uuid not null,
  call_off_id   uuid not null,
  contact_id    uuid not null,
  rank          integer not null check (rank >= 1),
  wave          integer,
  status        public.offer_status not null default 'pending',
  sent_at       timestamptz,
  responded_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (call_off_id, contact_id),
  unique (call_off_id, rank),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (call_off_id, facility_id) references public.call_offs (id, facility_id),
  foreign key (contact_id, facility_id) references public.contacts (id, facility_id)
);
create index call_off_offers_contact_idx on public.call_off_offers (contact_id, status);

create table public.reviews (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  facility_id   uuid not null,
  source        text not null check (source in ('google', 'yelp', 'caring', 'facebook', 'other')),
  external_id   text,
  rating        smallint not null check (rating between 1 and 5),
  author        text,
  body          text,
  at            timestamptz not null default now(),
  url           text,
  ai_draft      text,
  reply         text,
  reply_status  public.review_reply_status not null default 'none',
  approved_by   uuid references auth.users (id),
  approved_at   timestamptz,
  replied_at    timestamptz,
  case_id       uuid,                -- service-recovery case opened for a low rating
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (case_id, facility_id) references public.cases (id, facility_id)
);
create unique index reviews_source_external_uidx on public.reviews (facility_id, source, external_id) where external_id is not null;
create index reviews_facility_at_idx on public.reviews (facility_id, at desc);

create table public.broadcasts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  facility_id    uuid not null,
  audience       public.broadcast_audience not null default 'families',
  resident_ids   uuid[] not null default '{}',   -- empty = everyone in the audience
  channel        public.channel not null default 'sms',
  title          text not null,
  body           text not null,
  scheduled_for  timestamptz,
  sent_at        timestamptz,
  stats          jsonb not null default '{}'::jsonb,
  created_by     uuid references auth.users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id)
);
create index broadcasts_facility_sent_idx on public.broadcasts (facility_id, sent_at desc);

create table public.knowledge (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  facility_id  uuid not null,
  topic        text not null,
  category     text not null default 'faq'
               check (category in ('faq', 'visiting', 'dining', 'activities', 'pricing', 'amenities', 'care', 'policy', 'directions', 'other')),
  answer       text not null,
  share_with   public.knowledge_share not null default 'public',
  language     text not null default 'en',
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id)
);
create index knowledge_facility_idx on public.knowledge (facility_id, active, share_with);

-- Every SMS / call / email Evenline sends (TCPA + delivery evidence).
create table public.outbound_messages (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  facility_id     uuid not null,
  channel         text not null check (channel in ('sms', 'voice', 'email')),
  to_address      text not null,
  contact_id      uuid,
  purpose         text not null check (purpose in ('reply', 'emergency_page', 'escalation', 'case_alert', 'handoff',
                                                   'call_off_offer', 'call_off_update', 'scheduler_alert',
                                                   'review_request', 'service_recovery', 'lead_alert', 'broadcast')),
  related_entity  text,
  related_id      uuid,
  body            text,
  provider_id     text,
  status          public.outbound_status not null default 'queued',
  error           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (facility_id, org_id) references public.facilities (id, org_id),
  foreign key (contact_id, facility_id) references public.contacts (id, facility_id)
);
create index outbound_messages_facility_idx on public.outbound_messages (facility_id, created_at desc);
create index outbound_messages_related_idx on public.outbound_messages (related_entity, related_id);

-- Append-only audit trail. No UPDATE/DELETE/TRUNCATE for anyone (grants + triggers).
create table public.audit_log (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references public.orgs (id),
  facility_id    uuid references public.facilities (id),
  at             timestamptz not null default now(),
  actor          text not null,
  actor_user_id  uuid,
  action         text not null,
  entity         text not null,
  entity_id      uuid,
  detail         jsonb not null default '{}'::jsonb
);
create index audit_log_org_at_idx on public.audit_log (org_id, at desc);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

-- =============================================================================
-- Membership / access helpers (SECURITY DEFINER, empty search_path)
-- =============================================================================

-- The caller's role for a facility, or null. Owner/admin cover every facility in their org.
create function public.facility_role(p_facility uuid)
returns public.member_role
language sql stable security definer
set search_path = ''
as $$
  select m.role
  from public.facilities f
  join public.members m on m.org_id = f.org_id
  where f.id = p_facility
    and m.user_id = (select auth.uid())
    and (m.role in ('owner', 'admin') or p_facility = any (m.facility_ids))
  limit 1
$$;

create function public.has_facility_role(p_facility uuid, p_roles public.member_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.facility_role(p_facility) = any (p_roles), false)
$$;

-- Everyone who works there (not family).
create function public.is_facility_staff(p_facility uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_facility_role(p_facility, array['owner', 'admin', 'director', 'staff', 'oncall']::public.member_role[])
$$;

-- Day-team roles (admissions, reputation): excludes on-call-only users.
create function public.is_facility_team(p_facility uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_facility_role(p_facility, array['owner', 'admin', 'director', 'staff']::public.member_role[])
$$;

create function public.is_facility_manager(p_facility uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_facility_role(p_facility, array['owner', 'admin', 'director']::public.member_role[])
$$;

create function public.is_facility_admin(p_facility uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_facility_role(p_facility, array['owner', 'admin']::public.member_role[])
$$;

create function public.is_org_member(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.members m where m.org_id = p_org and m.user_id = (select auth.uid()))
$$;

create function public.is_org_staff(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.members m
                 where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role <> 'family')
$$;

create function public.is_org_admin(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.members m
                 where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
$$;

create function public.is_org_owner(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.members m
                 where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role = 'owner')
$$;

-- Family users: their own contact row in this facility (null for everyone else).
create function public.my_family_contact(p_facility uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select c.id
  from public.members m
  join public.contacts c on c.id = m.contact_id and c.facility_id = p_facility
  where m.user_id = (select auth.uid())
    and m.role = 'family'
    and p_facility = any (m.facility_ids)
  limit 1
$$;

-- Family users: the resident their contact belongs to.
create function public.my_family_resident(p_facility uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select c.resident_id
  from public.members m
  join public.contacts c on c.id = m.contact_id and c.facility_id = p_facility
  where m.user_id = (select auth.uid())
    and m.role = 'family'
    and p_facility = any (m.facility_ids)
  limit 1
$$;

-- Case visibility (SPEC: owner/admin all; director own departments; oncall open cases;
-- family only their own). Staff see their departments' cases; anyone sees cases assigned to them.
create function public.can_view_case(p_facility uuid, p_department text, p_status public.case_status,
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
             when 'staff'    then p_department = any (m.departments) or p_assignee is not distinct from m.user_id
             when 'oncall'   then p_status not in ('resolved', 'closed') or p_assignee is not distinct from m.user_id
             when 'family'   then p_contact is not null and p_contact = m.contact_id
             else false
           end
    from public.facilities f
    join public.members m on m.org_id = f.org_id and m.user_id = (select auth.uid())
    where f.id = p_facility
      and (m.role in ('owner', 'admin') or p_facility = any (m.facility_ids))
    limit 1
  ), false)
$$;

-- Who is acting, for audit rows: a signed-in user, a named service actor, or a DB role.
create function public.current_actor()
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_claims  jsonb;
  v_headers jsonb;
  v_name    text;
begin
  if v_uid is not null then
    return 'user:' || v_uid::text;
  end if;
  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := null;
  end;
  if coalesce(v_claims ->> 'role', '') = 'service_role' then
    begin
      v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
    exception when others then
      v_headers := null;
    end;
    -- Only trusted for the service role; sanitized to a short identifier.
    v_name := left(regexp_replace(coalesce(v_headers ->> 'x-evenline-actor', ''), '[^A-Za-z0-9:_.-]', '', 'g'), 64);
    return 'svc:' || coalesce(nullif(v_name, ''), 'service_role');
  end if;
  return 'db:' || session_user;
end
$$;

-- =============================================================================
-- Integrity triggers
-- =============================================================================

-- Derives facility_id (from the parent row when TG_ARGV = (parent_table, fk_column))
-- and org_id (from the facility). Blocks moving a row to another facility.
create function public.tg_fill_tenant()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row       jsonb := to_jsonb(new);
  v_facility  uuid  := (v_row ->> 'facility_id')::uuid;
  v_parent_id uuid;
  v_org       uuid;
begin
  if tg_nargs = 2 then
    v_parent_id := (v_row ->> tg_argv[1])::uuid;
    if v_parent_id is not null then
      execute format('select facility_id from public.%I where id = $1', tg_argv[0])
        into v_facility using v_parent_id;
      if v_facility is null then
        raise exception '%: % % not found', tg_table_name, tg_argv[0], v_parent_id
          using errcode = 'foreign_key_violation';
      end if;
    end if;
  end if;

  if v_facility is null then
    raise exception '%: facility_id is required', tg_table_name using errcode = 'not_null_violation';
  end if;

  select f.org_id into v_org from public.facilities f where f.id = v_facility;
  if v_org is null then
    raise exception '%: facility % not found', tg_table_name, v_facility using errcode = 'foreign_key_violation';
  end if;

  if tg_op = 'UPDATE' and (to_jsonb(old) ->> 'facility_id')::uuid is distinct from v_facility then
    raise exception '%: facility_id cannot change', tg_table_name using errcode = 'check_violation';
  end if;

  new := jsonb_populate_record(new, jsonb_build_object('facility_id', v_facility, 'org_id', v_org));
  return new;
end
$$;

create function public.tg_members_validate()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.facility_ids := coalesce(array(select distinct x from unnest(new.facility_ids) as x), '{}');
  if exists (select 1 from unnest(new.facility_ids) as fid
             where not exists (select 1 from public.facilities f where f.id = fid and f.org_id = new.org_id)) then
    raise exception 'members: facility_ids must belong to org %', new.org_id using errcode = 'check_violation';
  end if;
  if new.contact_id is not null and not exists (
       select 1 from public.contacts c
       where c.id = new.contact_id and c.org_id = new.org_id
         and (new.role <> 'family' or c.facility_id = any (new.facility_ids))) then
    raise exception 'members: contact must belong to the org (and, for family, to one of facility_ids)'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

-- Every org keeps at least one owner.
create function public.tg_members_keep_owner()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if old.role = 'owner'
     and exists (select 1 from public.orgs o where o.id = old.org_id)
     and exists (select 1 from public.members m where m.org_id = old.org_id)
     and not exists (select 1 from public.members m where m.org_id = old.org_id and m.role = 'owner') then
    raise exception 'org % must keep at least one owner', old.org_id using errcode = 'check_violation';
  end if;
  return null;
end
$$;

-- Keep conversation activity current for inbox sorting and SMS session reuse.
create function public.tg_messages_touch_conversation()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.conversations
     set last_message_at = greatest(last_message_at, new.at)
   where id = new.conversation_id;
  return null;
end
$$;

-- Case rules: SLA from priority, status bookkeeping, grievance close gate.
create function public.tg_cases_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Backdating only ever makes the SLA stricter; future dates are clamped.
    new.created_at := least(coalesce(new.created_at, now()), now());
    new.sla_due_at := public.compute_sla_due_at(new.priority, new.created_at);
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
  if new.priority is distinct from old.priority then
    -- A re-prioritised case gets a fresh clock for its new priority and restarts the ladder.
    new.sla_due_at := public.compute_sla_due_at(new.priority, now());
    new.escalation_level := 0;
    new.last_escalated_at := null;
    new.sla_breached_at := null;
  elsif new.sla_due_at is distinct from old.sla_due_at and auth.uid() is not null then
    -- Signed-in users cannot move the SLA clock directly; they change the priority instead.
    new.sla_due_at := old.sla_due_at;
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

-- Case timeline + grievance log entry when a case is marked as a grievance.
create function public.tg_cases_after()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor text := public.current_actor();
  v_uid   uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, detail)
    values (new.id, new.facility_id, new.org_id, v_actor, v_uid, 'created',
            jsonb_build_object('priority', new.priority, 'department', new.department,
                               'source', new.source, 'sla_due_at', new.sla_due_at));
  else
    if new.status is distinct from old.status then
      insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, detail, visible_to_family)
      values (new.id, new.facility_id, new.org_id, v_actor, v_uid, 'status',
              jsonb_build_object('from', old.status, 'to', new.status), true);
    end if;
    if new.assignee_id is distinct from old.assignee_id then
      insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, detail)
      values (new.id, new.facility_id, new.org_id, v_actor, v_uid, 'assigned',
              jsonb_build_object('from', old.assignee_id, 'to', new.assignee_id));
    end if;
    if new.priority is distinct from old.priority then
      insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, detail)
      values (new.id, new.facility_id, new.org_id, v_actor, v_uid, 'priority',
              jsonb_build_object('from', old.priority, 'to', new.priority, 'sla_due_at', new.sla_due_at));
    end if;
    if new.department is distinct from old.department then
      insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, detail)
      values (new.id, new.facility_id, new.org_id, v_actor, v_uid, 'assigned',
              jsonb_build_object('department_from', old.department, 'department_to', new.department));
    end if;
  end if;

  if new.is_grievance and (tg_op = 'INSERT' or not old.is_grievance) then
    insert into public.grievances (case_id, facility_id, org_id, received_at, complainant, issue)
    select new.id, new.facility_id, new.org_id, new.created_at, c.name, new.title
    from (select 1) as one
    left join public.contacts c on c.id = new.contact_id
    on conflict (case_id) do nothing;
    insert into public.case_events (case_id, facility_id, org_id, actor, actor_user_id, kind, body)
    values (new.id, new.facility_id, new.org_id, v_actor, v_uid, 'grievance', 'Marked as grievance');
  end if;
  return null;
end
$$;

-- Clients cannot spoof the actor on timeline entries.
create function public.tg_case_events_actor()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.actor := 'user:' || auth.uid()::text;
    new.actor_user_id := auth.uid();
  elsif new.actor is null then
    new.actor := public.current_actor();
  end if;
  return new;
end
$$;

-- Grievances must be complete before they close (CMS F585 / state ALF rules).
create function public.tg_grievances_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_missing text[];
begin
  if new.closed_at is not null then
    v_missing := array_remove(array[
      case when nullif(btrim(new.complainant), '')   is null then 'complainant' end,
      case when nullif(btrim(new.issue), '')         is null then 'issue' end,
      case when nullif(btrim(new.investigation), '') is null then 'investigation' end,
      case when nullif(btrim(new.findings), '')      is null then 'findings' end,
      case when nullif(btrim(new.decision), '')      is null then 'decision (written decision)' end,
      case when new.decision_sent_at is null               then 'decision_sent_at' end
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

-- Low-star review replies need a manager's approval before they are approved/posted.
create function public.tg_reviews_approval()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.approved_by is distinct from (case when tg_op = 'UPDATE' then old.approved_by end) then
    if new.approved_by is not null then
      if auth.uid() is not null and new.approved_by <> auth.uid() then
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

-- Generic row-change audit. TG_ARGV = whitelist of columns whose values may be recorded
-- (enums, ids, timestamps — never free text that may contain PHI).
create function public.tg_audit_row_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_new     jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old     jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row     jsonb := coalesce(v_new, v_old);
  v_changed text[];
  v_values  jsonb := '{}'::jsonb;
  v_col     text;
begin
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(n.key order by n.key), '{}')
      into v_changed
      from jsonb_each(v_new) as n
     where n.key <> 'updated_at'
       and n.value is distinct from (v_old -> n.key);
    if cardinality(v_changed) = 0 then
      return null;
    end if;
  end if;

  if tg_nargs > 0 then
    foreach v_col in array tg_argv loop
      if (tg_op <> 'UPDATE' or v_col = any (v_changed))
         and (coalesce(v_old -> v_col, 'null'::jsonb) <> 'null'::jsonb
              or coalesce(v_new -> v_col, 'null'::jsonb) <> 'null'::jsonb) then
        v_values := v_values || jsonb_build_object(v_col,
          jsonb_strip_nulls(jsonb_build_object('old', v_old -> v_col, 'new', v_new -> v_col)));
      end if;
    end loop;
  end if;

  insert into public.audit_log (org_id, facility_id, actor, actor_user_id, action, entity, entity_id, detail)
  values ((v_row ->> 'org_id')::uuid,
          (v_row ->> 'facility_id')::uuid,
          public.current_actor(),
          auth.uid(),
          lower(tg_op),
          tg_table_name,
          coalesce(v_row ->> 'id', v_row ->> 'case_id')::uuid,
          jsonb_strip_nulls(jsonb_build_object('changed', to_jsonb(v_changed), 'values', v_values)));
  return null;
end
$$;

create function public.tg_audit_log_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only' using errcode = 'insufficient_privilege';
end
$$;

-- -----------------------------------------------------------------------------
-- Trigger wiring. Same-event triggers fire in name order: tg_10 < tg_20 < tg_90.
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['orgs', 'facilities', 'residents', 'contacts', 'members', 'conversations', 'messages',
                           'cases', 'case_events', 'grievances', 'referral_partners', 'leads', 'tours', 'call_offs',
                           'call_off_offers', 'reviews', 'broadcasts', 'knowledge', 'outbound_messages'] loop
    execute format('create trigger tg_90_updated_at before update on public.%I
                    for each row execute function public.tg_set_updated_at()', t);
  end loop;

  -- Tables that carry facility_id directly.
  foreach t in array array['residents', 'contacts', 'conversations', 'cases', 'referral_partners', 'leads',
                           'call_offs', 'reviews', 'broadcasts', 'knowledge', 'outbound_messages'] loop
    execute format('create trigger tg_10_fill_tenant before insert or update on public.%I
                    for each row execute function public.tg_fill_tenant()', t);
  end loop;
end
$$;

-- Child tables: facility comes from the parent row.
create trigger tg_10_fill_tenant before insert or update on public.messages
  for each row execute function public.tg_fill_tenant('conversations', 'conversation_id');
create trigger tg_10_fill_tenant before insert or update on public.case_events
  for each row execute function public.tg_fill_tenant('cases', 'case_id');
create trigger tg_10_fill_tenant before insert or update on public.grievances
  for each row execute function public.tg_fill_tenant('cases', 'case_id');
create trigger tg_10_fill_tenant before insert or update on public.tours
  for each row execute function public.tg_fill_tenant('leads', 'lead_id');
create trigger tg_10_fill_tenant before insert or update on public.call_off_offers
  for each row execute function public.tg_fill_tenant('call_offs', 'call_off_id');

create trigger tg_20_members_validate before insert or update on public.members
  for each row execute function public.tg_members_validate();
create trigger tg_members_keep_owner after update or delete on public.members
  for each row execute function public.tg_members_keep_owner();

create trigger tg_messages_touch_conversation after insert on public.messages
  for each row execute function public.tg_messages_touch_conversation();

create trigger tg_20_cases_rules before insert or update on public.cases
  for each row execute function public.tg_cases_rules();
create trigger tg_cases_after after insert or update on public.cases
  for each row execute function public.tg_cases_after();

create trigger tg_20_case_events_actor before insert on public.case_events
  for each row execute function public.tg_case_events_actor();

create trigger tg_20_grievances_validate before insert or update on public.grievances
  for each row execute function public.tg_grievances_validate();

create trigger tg_20_reviews_approval before insert or update on public.reviews
  for each row execute function public.tg_reviews_approval();

-- Audited entities (SPEC: cases, leads, grievances, call-offs).
create trigger tg_audit after insert or update or delete on public.cases
  for each row execute function public.tg_audit_row_change(
    'status', 'priority', 'department', 'category', 'assignee_id', 'is_grievance', 'sla_due_at',
    'escalation_level', 'satisfaction', 'source', 'conversation_id', 'contact_id', 'resident_id');
create trigger tg_audit after insert or update or delete on public.leads
  for each row execute function public.tg_audit_row_change(
    'stage', 'source', 'partner_id', 'owner_id', 'contact_id', 'target_move_in', 'next_step_at', 'first_response_seconds');
create trigger tg_audit after insert or update or delete on public.grievances
  for each row execute function public.tg_audit_row_change('received_at', 'decision_sent_at', 'closed_at');
create trigger tg_audit after insert or update or delete on public.call_offs
  for each row execute function public.tg_audit_row_change(
    'status', 'shift_date', 'shift', 'role', 'staff_contact_id', 'covered_by', 'offer_wave');

create trigger tg_audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.tg_audit_log_immutable();
create trigger tg_audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.tg_audit_log_immutable();

-- =============================================================================
-- RPC: passcodes and family ratings
-- =============================================================================

-- Staff set (or clear, with null) a contact's 4–8 digit passcode. Stored as bcrypt.
create function public.set_contact_passcode(p_contact uuid, p_passcode text)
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
  -- Service role (no auth.uid) is trusted; signed-in users must work at the facility.
  if auth.uid() is not null and not public.is_facility_staff(v_facility) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_passcode is not null and p_passcode !~ '^[0-9]{4,8}$' then
    raise exception 'passcode must be 4 to 8 digits' using errcode = 'check_violation';
  end if;

  update public.contacts
     set passcode_hash = case when p_passcode is null then null
                              else extensions.crypt(p_passcode, extensions.gen_salt('bf', 10)) end,
         passcode_failed_attempts = 0,
         passcode_locked_until = null
   where id = p_contact;

  insert into public.audit_log (org_id, facility_id, actor, actor_user_id, action, entity, entity_id)
  values (v_org, v_facility, public.current_actor(), auth.uid(),
          case when p_passcode is null then 'passcode_cleared' else 'passcode_set' end, 'contacts', p_contact);
end
$$;

-- Service role only (the concierge). Returns 'verified' | 'invalid' | 'locked' | 'no_passcode'.
-- Five failures lock the contact for 30 minutes.
create function public.verify_contact_passcode(p_contact uuid, p_passcode text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c        record;
  v_result text;
begin
  select id, org_id, facility_id, passcode_hash, passcode_failed_attempts, passcode_locked_until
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
    update public.contacts set passcode_failed_attempts = 0, passcode_locked_until = null where id = c.id;
  else
    v_result := 'invalid';
    update public.contacts
       set passcode_failed_attempts = case when c.passcode_failed_attempts + 1 >= 5 then 0
                                           else c.passcode_failed_attempts + 1 end,
           passcode_locked_until    = case when c.passcode_failed_attempts + 1 >= 5 then now() + interval '30 minutes'
                                           else null end
     where id = c.id;
  end if;

  insert into public.audit_log (org_id, facility_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (c.org_id, c.facility_id, public.current_actor(), auth.uid(), 'passcode_verify', 'contacts', c.id,
          jsonb_build_object('result', v_result));
  return v_result;
end
$$;

-- Family app (or staff) records a satisfaction rating on a resolved case they can see.
create function public.rate_case(p_case uuid, p_rating integer)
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
  update public.cases set satisfaction = p_rating where id = p_case;
end
$$;

-- Re-route a case to another department. A plain UPDATE cannot do this for a director, because
-- RLS requires the updated row to stay visible to them (and the new department is not theirs).
-- Clears the assignee (they belong to the old department) and adds an optional staff note.
create function public.route_case(p_case uuid, p_department text, p_note text default null)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c     public.cases;
  v_dep text;
begin
  select * into c from public.cases where id = p_case for update;
  if not found
     or not public.is_facility_staff(c.facility_id)
     or not public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id) then
    raise exception 'case not found' using errcode = 'no_data_found';
  end if;
  if c.status in ('resolved', 'closed') then
    raise exception 'case #% is already %', c.number, c.status using errcode = 'check_violation';
  end if;
  update public.cases
     set department  = p_department,  -- validated + canonicalised by tg_15_cases_department
         assignee_id = null,
         status      = case when status = 'assigned' then 'new'::public.case_status else status end
   where id = p_case
  returning department into v_dep;
  if nullif(btrim(p_note), '') is not null then
    insert into public.case_events (case_id, facility_id, org_id, kind, body)
    values (c.id, c.facility_id, c.org_id, 'note', left(btrim(p_note), 2000));
  end if;
  return v_dep;
end
$$;

-- =============================================================================
-- Row Level Security
-- =============================================================================
do $$
declare
  t text;
begin
  foreach t in array array['orgs', 'facilities', 'residents', 'contacts', 'members', 'conversations', 'messages',
                           'cases', 'case_events', 'grievances', 'referral_partners', 'leads', 'tours', 'call_offs',
                           'call_off_offers', 'reviews', 'broadcasts', 'knowledge', 'outbound_messages', 'audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end
$$;

-- orgs ------------------------------------------------------------------------
create policy orgs_select on public.orgs for select to authenticated
  using (public.is_org_member(id));
create policy orgs_update on public.orgs for update to authenticated
  using (public.is_org_admin(id)) with check (public.is_org_admin(id));

-- facilities ------------------------------------------------------------------
create policy facilities_select on public.facilities for select to authenticated
  using (public.facility_role(id) is not null);
create policy facilities_insert on public.facilities for insert to authenticated
  with check (public.is_org_admin(org_id));
create policy facilities_update on public.facilities for update to authenticated
  using (public.is_facility_admin(id)) with check (public.is_org_admin(org_id));

-- members ---------------------------------------------------------------------
create policy members_select on public.members for select to authenticated
  using (user_id = (select auth.uid())
         or public.is_org_admin(org_id)
         or (role <> 'family' and public.is_org_staff(org_id)));
create policy members_insert on public.members for insert to authenticated
  with check (public.is_org_admin(org_id) and (role <> 'owner' or public.is_org_owner(org_id)));
create policy members_update on public.members for update to authenticated
  using (public.is_org_admin(org_id) and (role <> 'owner' or public.is_org_owner(org_id)))
  with check (public.is_org_admin(org_id) and (role <> 'owner' or public.is_org_owner(org_id)));
create policy members_delete on public.members for delete to authenticated
  using (public.is_org_admin(org_id) and (role <> 'owner' or public.is_org_owner(org_id)));

-- residents -------------------------------------------------------------------
create policy residents_select on public.residents for select to authenticated
  using (public.is_facility_staff(facility_id) or id = public.my_family_resident(facility_id));
create policy residents_insert on public.residents for insert to authenticated
  with check (public.is_facility_team(facility_id));
create policy residents_update on public.residents for update to authenticated
  using (public.is_facility_team(facility_id)) with check (public.is_facility_team(facility_id));
create policy residents_delete on public.residents for delete to authenticated
  using (public.is_facility_admin(facility_id));

-- contacts --------------------------------------------------------------------
create policy contacts_select on public.contacts for select to authenticated
  using (public.is_facility_staff(facility_id) or id = public.my_family_contact(facility_id));
create policy contacts_insert on public.contacts for insert to authenticated
  with check (public.is_facility_staff(facility_id));
create policy contacts_update on public.contacts for update to authenticated
  using (public.is_facility_staff(facility_id)) with check (public.is_facility_staff(facility_id));
create policy contacts_delete on public.contacts for delete to authenticated
  using (public.is_facility_admin(facility_id));

-- conversations ---------------------------------------------------------------
create policy conversations_select on public.conversations for select to authenticated
  using (public.is_facility_staff(facility_id) or contact_id = public.my_family_contact(facility_id));
create policy conversations_insert on public.conversations for insert to authenticated
  with check (public.is_facility_staff(facility_id)
              or (channel = 'app' and contact_id = public.my_family_contact(facility_id)));
create policy conversations_update on public.conversations for update to authenticated
  using (public.is_facility_staff(facility_id)) with check (public.is_facility_staff(facility_id));

-- messages (transcripts are immutable for clients: no update/delete policies) ----
create policy messages_select on public.messages for select to authenticated
  using (public.is_facility_staff(facility_id)
         or exists (select 1 from public.conversations c
                    where c.id = conversation_id and c.contact_id = public.my_family_contact(c.facility_id)));
create policy messages_insert on public.messages for insert to authenticated
  with check (
    (author = 'staff' and staff_id = (select auth.uid()) and public.is_facility_staff(facility_id))
    or (author = 'caller' and staff_id is null
        and exists (select 1 from public.conversations c
                    where c.id = conversation_id and c.channel = 'app'
                      and c.contact_id = public.my_family_contact(c.facility_id))));

-- cases (no client deletes: cases are records) -------------------------------
create policy cases_select on public.cases for select to authenticated
  using (public.can_view_case(facility_id, department, status, assignee_id, contact_id));
create policy cases_insert on public.cases for insert to authenticated
  with check (
    (public.is_facility_staff(facility_id) and source in ('staff', 'family'))
    or (source = 'family' and status = 'new' and assignee_id is null and not is_grievance
        and priority > 'P1' and contact_id = public.my_family_contact(facility_id)));
create policy cases_update on public.cases for update to authenticated
  using (public.is_facility_staff(facility_id)
         and public.can_view_case(facility_id, department, status, assignee_id, contact_id))
  with check (public.is_facility_staff(facility_id));

-- case_events -----------------------------------------------------------------
create policy case_events_select on public.case_events for select to authenticated
  using (
    (public.is_facility_staff(facility_id) and exists (select 1 from public.cases c where c.id = case_id))
    or (visible_to_family and exists (select 1 from public.cases c
                                      where c.id = case_id and c.contact_id = public.my_family_contact(c.facility_id))));
create policy case_events_insert on public.case_events for insert to authenticated
  with check (public.is_facility_staff(facility_id)
              and kind in ('note', 'family_update')
              and exists (select 1 from public.cases c where c.id = case_id));

-- grievances ------------------------------------------------------------------
create policy grievances_select on public.grievances for select to authenticated
  using (public.is_facility_manager(facility_id) and exists (select 1 from public.cases c where c.id = case_id));
create policy grievances_insert on public.grievances for insert to authenticated
  with check (public.is_facility_manager(facility_id) and exists (select 1 from public.cases c where c.id = case_id));
create policy grievances_update on public.grievances for update to authenticated
  using (public.is_facility_manager(facility_id) and exists (select 1 from public.cases c where c.id = case_id))
  with check (public.is_facility_manager(facility_id));

-- admissions: referral partners, leads, tours -----------------------------------
create policy referral_partners_select on public.referral_partners for select to authenticated
  using (public.is_facility_team(facility_id));
create policy referral_partners_write on public.referral_partners for insert to authenticated
  with check (public.is_facility_team(facility_id));
create policy referral_partners_update on public.referral_partners for update to authenticated
  using (public.is_facility_team(facility_id)) with check (public.is_facility_team(facility_id));
create policy referral_partners_delete on public.referral_partners for delete to authenticated
  using (public.is_facility_admin(facility_id));

create policy leads_select on public.leads for select to authenticated
  using (public.is_facility_team(facility_id));
create policy leads_insert on public.leads for insert to authenticated
  with check (public.is_facility_team(facility_id));
create policy leads_update on public.leads for update to authenticated
  using (public.is_facility_team(facility_id)) with check (public.is_facility_team(facility_id));
create policy leads_delete on public.leads for delete to authenticated
  using (public.is_facility_admin(facility_id));

create policy tours_select on public.tours for select to authenticated
  using (public.is_facility_team(facility_id));
create policy tours_insert on public.tours for insert to authenticated
  with check (public.is_facility_team(facility_id));
create policy tours_update on public.tours for update to authenticated
  using (public.is_facility_team(facility_id)) with check (public.is_facility_team(facility_id));
create policy tours_delete on public.tours for delete to authenticated
  using (public.is_facility_team(facility_id));

-- staffing ----------------------------------------------------------------------
create policy call_offs_select on public.call_offs for select to authenticated
  using (public.is_facility_staff(facility_id));
create policy call_offs_insert on public.call_offs for insert to authenticated
  with check (public.is_facility_staff(facility_id));
create policy call_offs_update on public.call_offs for update to authenticated
  using (public.is_facility_staff(facility_id)) with check (public.is_facility_staff(facility_id));
create policy call_offs_delete on public.call_offs for delete to authenticated
  using (public.is_facility_admin(facility_id));

-- Offers are written only by the service role (notify / line-inbound).
create policy call_off_offers_select on public.call_off_offers for select to authenticated
  using (public.is_facility_staff(facility_id));

-- reputation --------------------------------------------------------------------
create policy reviews_select on public.reviews for select to authenticated
  using (public.is_facility_team(facility_id));
create policy reviews_insert on public.reviews for insert to authenticated
  with check (public.is_facility_manager(facility_id));
create policy reviews_update on public.reviews for update to authenticated
  using (public.is_facility_team(facility_id)) with check (public.is_facility_team(facility_id));

-- families: broadcasts ----------------------------------------------------------
create policy broadcasts_select on public.broadcasts for select to authenticated
  using (
    public.is_facility_staff(facility_id)
    or (sent_at is not null
        and audience in ('everyone', 'families')
        and public.facility_role(facility_id) = 'family'
        and (cardinality(resident_ids) = 0 or public.my_family_resident(facility_id) = any (resident_ids))));
create policy broadcasts_insert on public.broadcasts for insert to authenticated
  with check (public.is_facility_manager(facility_id));
create policy broadcasts_update on public.broadcasts for update to authenticated
  using (public.is_facility_manager(facility_id)) with check (public.is_facility_manager(facility_id));
create policy broadcasts_delete on public.broadcasts for delete to authenticated
  using (public.is_facility_manager(facility_id) and sent_at is null);

-- knowledge (family users are authenticated, i.e. verified) ----------------------
create policy knowledge_select on public.knowledge for select to authenticated
  using (public.is_facility_staff(facility_id)
         or (active and public.facility_role(facility_id) = 'family'));
create policy knowledge_insert on public.knowledge for insert to authenticated
  with check (public.is_facility_manager(facility_id));
create policy knowledge_update on public.knowledge for update to authenticated
  using (public.is_facility_manager(facility_id)) with check (public.is_facility_manager(facility_id));
create policy knowledge_delete on public.knowledge for delete to authenticated
  using (public.is_facility_manager(facility_id));

-- outbound log: read-only for managers ------------------------------------------
create policy outbound_messages_select on public.outbound_messages for select to authenticated
  using (public.is_facility_manager(facility_id));

-- audit log: read-only for org owners/admins -------------------------------------
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_org_admin(org_id));

-- =============================================================================
-- Privileges beyond RLS
-- =============================================================================

-- audit_log: append-only for everyone (triggers above also stop the table owner).
revoke insert, update, delete, truncate on table public.audit_log from authenticated;
revoke update, delete, truncate on table public.audit_log from service_role;
grant select, insert on table public.audit_log to service_role;

-- Offers / outbound log are service-written.
revoke insert, update, delete on table public.call_off_offers from authenticated;
revoke insert, update, delete on table public.outbound_messages from authenticated;

-- contacts: the passcode hash and lockout counters are never visible to or writable by clients.
revoke select, insert, update on table public.contacts from authenticated;
grant select (id, org_id, facility_id, kind, name, phone, email, relation, resident_id, staff_role, has_passcode,
              consent_sms, consent_sms_at, sms_opted_out_at, consent_email, consent_email_at, language, notes,
              created_at, updated_at)
  on table public.contacts to authenticated;
grant insert (facility_id, kind, name, phone, email, relation, resident_id, staff_role,
              consent_sms, consent_sms_at, consent_email, consent_email_at, language, notes)
  on table public.contacts to authenticated;
grant update (kind, name, phone, email, relation, resident_id, staff_role,
              consent_sms, consent_sms_at, sms_opted_out_at, consent_email, consent_email_at, language, notes)
  on table public.contacts to authenticated;

-- Functions: nothing is executable by anon; helpers by signed-in users; RPCs as noted.
-- (Scoped to this migration's functions so other code in the schema is untouched.)
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('is_valid_timezone', 'sla_interval', 'compute_sla_due_at', 'tg_set_updated_at',
                        'facility_role', 'has_facility_role', 'is_facility_staff', 'is_facility_team',
                        'is_facility_manager', 'is_facility_admin', 'is_org_member', 'is_org_staff', 'is_org_admin',
                        'is_org_owner', 'my_family_contact', 'my_family_resident', 'can_view_case', 'current_actor',
                        'tg_fill_tenant', 'tg_members_validate', 'tg_members_keep_owner',
                        'tg_messages_touch_conversation', 'tg_cases_rules', 'tg_cases_after', 'tg_case_events_actor',
                        'tg_grievances_validate', 'tg_reviews_approval', 'tg_audit_row_change',
                        'tg_audit_log_immutable', 'set_contact_passcode', 'verify_contact_passcode', 'rate_case',
                        'route_case')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$$;
grant execute on function
  public.is_valid_timezone(text),
  public.sla_interval(public.case_priority),
  public.compute_sla_due_at(public.case_priority, timestamptz),
  public.facility_role(uuid),
  public.has_facility_role(uuid, public.member_role[]),
  public.is_facility_staff(uuid),
  public.is_facility_team(uuid),
  public.is_facility_manager(uuid),
  public.is_facility_admin(uuid),
  public.is_org_member(uuid),
  public.is_org_staff(uuid),
  public.is_org_admin(uuid),
  public.is_org_owner(uuid),
  public.my_family_contact(uuid),
  public.my_family_resident(uuid),
  public.can_view_case(uuid, text, public.case_status, uuid, uuid),
  public.current_actor(),
  public.set_contact_passcode(uuid, text),
  public.rate_case(uuid, integer),
  public.route_case(uuid, text, text)
  to authenticated, service_role;
revoke execute on function public.verify_contact_passcode(uuid, text) from authenticated;
grant execute on function public.verify_contact_passcode(uuid, text) to service_role;

comment on table public.audit_log is 'Append-only. Rows are written by triggers and by edge functions (service role). No UPDATE/DELETE/TRUNCATE.';
comment on column public.contacts.passcode_hash is 'bcrypt (pgcrypto). Not selectable by clients; use set_contact_passcode / verify_contact_passcode.';
comment on column public.cases.sla_due_at is 'Computed on insert from priority (P1 15m, P2 2h, P3 24h, P4 72h); recomputed from now() when priority changes.';
