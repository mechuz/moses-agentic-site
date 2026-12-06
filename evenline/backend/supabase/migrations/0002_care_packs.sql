-- =============================================================================
-- Evenline care-type packs (SPEC.md §4)
-- =============================================================================
-- One row per care type. A pack sets the vocabulary (resident / patient / client
-- / participant), departments, intent -> department routing, admissions stages,
-- levels of care, payers, compliance pack and emergency rules. Facilities may
-- override departments in facilities.settings.departments; everything else comes
-- from the pack. The concierge (edge functions) reads this table with the
-- service role; signed-in users can read it.
-- =============================================================================

-- True when every value of the JSON object p_map is an element of the JSON array p_allowed.
create function public.jsonb_values_subset(p_map jsonb, p_allowed jsonb)
returns boolean
language sql immutable
set search_path = ''
as $$
  select not exists (select 1 from jsonb_each_text(p_map) as e where not (p_allowed ? e.value))
$$;

create table public.care_packs (
  care_type        public.care_type primary key,
  name             text not null,
  vocabulary       jsonb not null check (jsonb_typeof(vocabulary) = 'object'),
  departments      jsonb not null check (jsonb_typeof(departments) = 'array' and jsonb_array_length(departments) > 0),
  stages           jsonb not null check (jsonb_typeof(stages) = 'array' and jsonb_array_length(stages) > 0),
  intents          jsonb not null check (jsonb_typeof(intents) = 'object'),   -- intent -> department
  levels_of_care   jsonb not null default '[]'::jsonb check (jsonb_typeof(levels_of_care) = 'array'),
  payers           jsonb not null default '[]'::jsonb check (jsonb_typeof(payers) = 'array'),
  compliance       jsonb not null default '[]'::jsonb check (jsonb_typeof(compliance) = 'array'),
  emergency_rules  jsonb not null default '{}'::jsonb check (jsonb_typeof(emergency_rules) = 'object'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Every intent must route to one of the pack's departments.
  constraint care_packs_intents_route_to_departments check (public.jsonb_values_subset(intents, departments)),
  constraint care_packs_clinical_department_known check (departments ? (emergency_rules ->> 'clinical_department'))
);

create trigger tg_90_updated_at before update on public.care_packs
  for each row execute function public.tg_set_updated_at();

insert into public.care_packs (care_type, name, vocabulary, departments, stages, intents, levels_of_care, payers, compliance, emergency_rules) values
-- ---------------------------------------------------------------------------- SNF
('snf', 'Skilled Nursing',
 '{"term": "resident", "term_plural": "residents", "home": "center", "admission": "admission", "family": "family"}',
 '["Nursing", "Rehab", "Social Services", "Admissions", "Dietary", "Housekeeping", "Maintenance", "Business Office", "Activities", "Medical Records"]',
 '["Referral", "Clinical review", "Insurance verified", "Bed offered", "Accepted", "Admitted"]',
 '{"emergency": "Nursing", "clinical_question": "Nursing", "medication": "Nursing", "care_concern": "Nursing",
   "complaint": "Social Services", "family_update": "Nursing", "care_conference": "Social Services",
   "billing": "Business Office", "insurance": "Business Office", "admissions_inquiry": "Admissions",
   "tour_request": "Admissions", "hospital_referral": "Admissions", "general_info": "Business Office",
   "visiting": "Activities", "dining": "Dietary", "activities": "Activities", "housekeeping": "Housekeeping",
   "laundry": "Housekeeping", "maintenance": "Maintenance", "transportation": "Social Services", "therapy": "Rehab",
   "discharge_planning": "Social Services", "medical_records": "Medical Records", "staff_call_off": "Nursing",
   "employment": "Business Office", "vendor": "Business Office", "other": "Business Office"}',
 '["Short-term rehab", "Long-term care", "Respite"]',
 '["Medicare Part A", "Medicare Advantage", "Medicaid", "Commercial insurance", "VA", "Private pay"]',
 '["CMS Requirements of Participation (F-tags)", "F585 Grievances", "State Department of Health"]',
 '{"clinical_department": "Nursing", "page_roles": ["charge_nurse", "administrator"], "elopement_protocol": false,
   "advise_911": true, "notes": "The charge nurse on duty owns every clinical call. Never give medical advice."}'),

-- ---------------------------------------------------------------------------- ALF
('alf', 'Assisted Living',
 '{"term": "resident", "term_plural": "residents", "home": "community", "admission": "move-in", "family": "family"}',
 '["Wellness", "Life Enrichment", "Dining", "Housekeeping", "Maintenance", "Business Office", "Sales"]',
 '["Inquiry", "Contacted", "Tour scheduled", "Toured", "Assessment", "Deposit", "Moved in"]',
 '{"emergency": "Wellness", "clinical_question": "Wellness", "medication": "Wellness", "care_concern": "Wellness",
   "complaint": "Business Office", "family_update": "Wellness", "care_conference": "Wellness",
   "billing": "Business Office", "insurance": "Business Office", "admissions_inquiry": "Sales",
   "tour_request": "Sales", "hospital_referral": "Sales", "general_info": "Business Office",
   "visiting": "Life Enrichment", "dining": "Dining", "activities": "Life Enrichment", "housekeeping": "Housekeeping",
   "laundry": "Housekeeping", "maintenance": "Maintenance", "transportation": "Life Enrichment", "therapy": "Wellness",
   "discharge_planning": "Wellness", "medical_records": "Wellness", "staff_call_off": "Wellness",
   "employment": "Business Office", "vendor": "Business Office", "other": "Business Office"}',
 '["Assisted living", "Respite"]',
 '["Private pay", "Long-term care insurance", "Medicaid waiver", "VA Aid & Attendance"]',
 '["State assisted living regulations", "Resident grievance procedure"]',
 '{"clinical_department": "Wellness", "page_roles": ["charge_nurse", "administrator"], "elopement_protocol": false,
   "advise_911": true, "notes": "The wellness nurse on duty owns clinical calls."}'),

-- ---------------------------------------------------------------------------- Memory care
('mc', 'Memory Care',
 '{"term": "resident", "term_plural": "residents", "home": "community", "admission": "move-in", "family": "family"}',
 '["Wellness", "Memory Care Program", "Dining", "Housekeeping", "Maintenance", "Business Office", "Sales"]',
 '["Inquiry", "Contacted", "Tour scheduled", "Toured", "Assessment", "Deposit", "Moved in"]',
 '{"emergency": "Wellness", "clinical_question": "Wellness", "medication": "Wellness", "care_concern": "Memory Care Program",
   "behavior_change": "Memory Care Program", "complaint": "Business Office", "family_update": "Memory Care Program",
   "care_conference": "Memory Care Program", "billing": "Business Office", "insurance": "Business Office",
   "admissions_inquiry": "Sales", "tour_request": "Sales", "hospital_referral": "Sales",
   "general_info": "Business Office", "visiting": "Memory Care Program", "dining": "Dining",
   "activities": "Memory Care Program", "housekeeping": "Housekeeping", "laundry": "Housekeeping",
   "maintenance": "Maintenance", "transportation": "Memory Care Program", "therapy": "Wellness",
   "discharge_planning": "Wellness", "medical_records": "Wellness", "staff_call_off": "Wellness",
   "employment": "Business Office", "vendor": "Business Office", "other": "Business Office"}',
 '["Memory care", "Respite"]',
 '["Private pay", "Long-term care insurance", "Medicaid waiver", "VA Aid & Attendance"]',
 '["State assisted living / memory care regulations", "Elopement prevention protocol", "Resident grievance procedure"]',
 '{"clinical_department": "Wellness", "page_roles": ["charge_nurse", "administrator"], "elopement_protocol": true,
   "advise_911": true,
   "notes": "Any report of a missing resident starts the elopement protocol immediately: page the charge nurse and administrator, open a P1 case."}'),

-- ---------------------------------------------------------------------------- CCRC / Life Plan
('ccrc', 'CCRC / Life Plan Community',
 '{"term": "resident", "term_plural": "residents", "home": "community", "admission": "move-in", "family": "family"}',
 '["Independent Living", "Assisted Living", "Memory Care", "Health Center", "Dining", "Maintenance", "Business Office", "Sales"]',
 '["Inquiry", "Discovery visit", "Priority list", "Deposit", "Contract signed", "Moved in"]',
 '{"emergency": "Health Center", "clinical_question": "Health Center", "medication": "Health Center",
   "care_concern": "Health Center", "complaint": "Business Office", "family_update": "Health Center",
   "care_conference": "Health Center", "billing": "Business Office", "insurance": "Business Office",
   "admissions_inquiry": "Sales", "tour_request": "Sales", "hospital_referral": "Health Center",
   "general_info": "Independent Living", "visiting": "Independent Living", "dining": "Dining",
   "activities": "Independent Living", "housekeeping": "Independent Living", "laundry": "Independent Living",
   "maintenance": "Maintenance", "transportation": "Independent Living", "therapy": "Health Center",
   "discharge_planning": "Health Center", "medical_records": "Health Center", "staff_call_off": "Health Center",
   "employment": "Business Office", "vendor": "Business Office", "other": "Business Office"}',
 '["Independent living", "Assisted living", "Memory care", "Skilled nursing"]',
 '["Entrance fee (Type A)", "Entrance fee (Type B)", "Entrance fee (Type C)", "Rental", "Long-term care insurance", "Medicare Part A (health center)", "Private pay"]',
 '["State CCRC / life plan regulations", "CMS F-tags (skilled nursing)", "State assisted living regulations"]',
 '{"clinical_department": "Health Center", "page_roles": ["charge_nurse", "administrator"], "elopement_protocol": true,
   "advise_911": true,
   "notes": "Multi-level campus: a missing memory care resident starts the elopement protocol."}'),

-- ---------------------------------------------------------------------------- Home care
('home', 'Home Care',
 '{"term": "client", "term_plural": "clients", "home": "agency", "admission": "start of care", "family": "family"}',
 '["Scheduling", "Care Management", "Intake", "Billing", "HR"]',
 '["Inquiry", "Assessment booked", "Assessed", "Care plan signed", "Service started"]',
 '{"emergency": "Care Management", "clinical_question": "Care Management", "medication": "Care Management",
   "care_concern": "Care Management", "caregiver_issue": "Care Management", "complaint": "Care Management",
   "family_update": "Care Management", "care_conference": "Care Management", "scheduling": "Scheduling",
   "missed_visit": "Scheduling", "billing": "Billing", "insurance": "Billing", "admissions_inquiry": "Intake",
   "tour_request": "Intake", "hospital_referral": "Intake", "general_info": "Intake",
   "transportation": "Scheduling", "discharge_planning": "Intake", "medical_records": "Care Management",
   "staff_call_off": "Scheduling", "employment": "HR", "vendor": "Billing", "other": "Scheduling"}',
 '["Companion care", "Personal care", "Live-in care", "Respite"]',
 '["Private pay", "Long-term care insurance", "Medicaid waiver", "VA"]',
 '["State home care licensure", "Electronic visit verification (EVV)"]',
 '{"clinical_department": "Care Management", "page_roles": ["charge_nurse", "administrator"], "elopement_protocol": false,
   "advise_911": true,
   "notes": "Clients live at home: for any emergency the caller should dial 911 first; then page the on-call care manager.",
   "tour_label": "in-home assessment"}'),

-- ---------------------------------------------------------------------------- Hospice
('hospice', 'Hospice',
 '{"term": "patient", "term_plural": "patients", "home": "hospice", "admission": "admission", "family": "family"}',
 '["Intake", "Clinical", "Social Work", "Spiritual Care", "Bereavement", "Billing"]',
 '["Referral", "Eligibility", "Consent", "Admitted"]',
 '{"emergency": "Clinical", "symptom_crisis": "Clinical", "death_notification": "Clinical",
   "clinical_question": "Clinical", "medication": "Clinical", "care_concern": "Clinical", "complaint": "Social Work",
   "family_update": "Clinical", "care_conference": "Social Work", "spiritual_care": "Spiritual Care",
   "bereavement": "Bereavement", "billing": "Billing", "insurance": "Billing", "admissions_inquiry": "Intake",
   "tour_request": "Intake", "hospital_referral": "Intake", "general_info": "Intake", "medical_records": "Clinical",
   "equipment": "Clinical", "staff_call_off": "Clinical", "employment": "Social Work", "vendor": "Billing",
   "other": "Intake"}',
 '["Routine home care", "Continuous home care", "General inpatient", "Inpatient respite"]',
 '["Medicare Hospice Benefit", "Medicaid", "Commercial insurance", "VA"]',
 '["CMS Hospice Conditions of Participation"]',
 '{"clinical_department": "Clinical", "page_roles": ["charge_nurse", "administrator"], "elopement_protocol": false,
   "advise_911": true,
   "notes": "Department Clinical = the on-call RN case manager. For symptom crises or a death at home, page the on-call RN right away (P1). Families may still call 911 at any time; never discourage it.",
   "tour_label": "admission visit"}'),

-- ---------------------------------------------------------------------------- Adult day
('adc', 'Adult Day',
 '{"term": "participant", "term_plural": "participants", "home": "center", "admission": "enrollment", "family": "family"}',
 '["Program", "Nursing", "Transportation", "Enrollment", "Billing"]',
 '["Inquiry", "Visit", "Assessment", "Enrolled"]',
 '{"emergency": "Nursing", "clinical_question": "Nursing", "medication": "Nursing", "care_concern": "Nursing",
   "complaint": "Program", "family_update": "Program", "care_conference": "Program", "billing": "Billing",
   "insurance": "Billing", "admissions_inquiry": "Enrollment", "tour_request": "Enrollment",
   "hospital_referral": "Enrollment", "general_info": "Program", "attendance": "Program", "dining": "Program",
   "activities": "Program", "transportation": "Transportation", "therapy": "Nursing", "medical_records": "Nursing",
   "staff_call_off": "Program", "employment": "Program", "vendor": "Billing", "other": "Program"}',
 '["Social day program", "Adult day health"]',
 '["Private pay", "Medicaid waiver", "VA", "Long-term care insurance"]',
 '["State adult day services regulations"]',
 '{"clinical_department": "Nursing", "page_roles": ["charge_nurse", "administrator"], "elopement_protocol": true,
   "advise_911": true,
   "notes": "A participant who cannot be found (at the center or on the bus) starts the missing-participant protocol.",
   "tour_label": "visit"}');

-- -----------------------------------------------------------------------------
-- Facility -> pack link and routing helpers
-- -----------------------------------------------------------------------------
alter table public.facilities
  add constraint facilities_care_pack_fk foreign key (care_type) references public.care_packs (care_type);

-- The departments a facility routes to: settings.departments override, else the pack's.
create function public.facility_departments(p_facility uuid)
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select array(
    select jsonb_array_elements_text(
      case when jsonb_typeof(f.settings -> 'departments') = 'array'
                and jsonb_array_length(f.settings -> 'departments') > 0
           then f.settings -> 'departments'
           else p.departments end))
  from public.facilities f
  join public.care_packs p on p.care_type = f.care_type
  where f.id = p_facility
$$;

-- Department for an intent at a facility (falls back to the pack's 'other' route).
create function public.route_intent(p_facility uuid, p_intent text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select coalesce(f.settings -> 'routing' ->> p_intent, p.intents ->> p_intent, p.intents ->> 'other')
  from public.facilities f
  join public.care_packs p on p.care_type = f.care_type
  where f.id = p_facility
$$;

-- Admissions stages valid for a facility's leads (pack stages + Waitlist + Lost).
create function public.facility_stages(p_facility uuid)
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select array(select jsonb_array_elements_text(p.stages)) || array['Waitlist', 'Lost']
  from public.facilities f
  join public.care_packs p on p.care_type = f.care_type
  where f.id = p_facility
$$;

-- Validates and canonicalises cases.department (case-insensitive match).
create function public.tg_cases_department()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_canonical text;
begin
  if tg_op = 'UPDATE' and new.department is not distinct from old.department then
    return new;
  end if;
  select d into v_canonical
  from unnest(public.facility_departments(new.facility_id)) as d
  where lower(d) = lower(btrim(new.department))
  limit 1;
  if v_canonical is null then
    raise exception 'Unknown department "%" for this facility', new.department
      using errcode = 'check_violation',
            hint = 'Valid: ' || array_to_string(public.facility_departments(new.facility_id), ', ');
  end if;
  new.department := v_canonical;
  return new;
end
$$;

create trigger tg_15_cases_department before insert or update on public.cases
  for each row execute function public.tg_cases_department();

-- Validates and canonicalises leads.stage against the facility's pack.
create function public.tg_leads_stage()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_canonical text;
begin
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return new;
  end if;
  select s into v_canonical
  from unnest(public.facility_stages(new.facility_id)) as s
  where lower(s) = lower(btrim(new.stage))
  limit 1;
  if v_canonical is null then
    raise exception 'Unknown admissions stage "%" for this facility', new.stage
      using errcode = 'check_violation',
            hint = 'Valid: ' || array_to_string(public.facility_stages(new.facility_id), ', ');
  end if;
  new.stage := v_canonical;
  return new;
end
$$;

create trigger tg_15_leads_stage before insert or update on public.leads
  for each row execute function public.tg_leads_stage();

-- -----------------------------------------------------------------------------
-- RLS and privileges
-- -----------------------------------------------------------------------------
alter table public.care_packs enable row level security;
revoke all on table public.care_packs from public, anon;
grant select on table public.care_packs to authenticated;
grant select, insert, update on table public.care_packs to service_role;
create policy care_packs_read on public.care_packs for select to authenticated using (true);

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('jsonb_values_subset', 'facility_departments', 'route_intent', 'facility_stages',
                        'tg_cases_department', 'tg_leads_stage')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$$;
grant execute on function public.facility_departments(uuid), public.route_intent(uuid, text), public.facility_stages(uuid)
  to authenticated, service_role;
