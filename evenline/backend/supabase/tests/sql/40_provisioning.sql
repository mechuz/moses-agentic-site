-- Tests for the provisioning tool's output (tools/provision.ts -> onboarding/example.sql). run.sh passes the
-- generated file as -v prov_sql=<path>. Applies it to the test database, checks the rows it creates, applies it
-- again to prove a re-run changes nothing (no row, no updated_at, no audit row), then shows that a re-run puts
-- back what the file manages and leaves settings the file does not mention alone. Runs after 10_-30_.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

-- Everything the provisioning file can touch, as one fingerprint per table (ids, values and updated_at).
create function test.prov_state() returns table (t text, n bigint, h text) language sql as $$
  with o as (select id from public.orgs where slug = 'quillmont')
  select 'orgs', count(*), md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.orgs x where x.id in (select id from o)
  union all
  select 'facilities', count(*), md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.facilities x where x.org_id in (select id from o)
  union all
  select 'knowledge', count(*), md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.knowledge x where x.org_id in (select id from o)
  union all
  select 'contacts', count(*), md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.contacts x where x.org_id in (select id from o)
  union all
  select 'members', count(*), md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.user_id), '')) from public.members x where x.org_id in (select id from o)
  union all
  select 'audit_log', count(*), null from public.audit_log
$$;

\echo '--- provisioning: first run'
-- Two of the six console users already have a login (one with a capitalised email); the rest are reported.
insert into auth.users (id, email) values
  ('b0000000-0000-4000-8000-000000000001', 'sam.owner@quillmont.example.com'),
  ('b0000000-0000-4000-8000-000000000002', 'DON@quillmont-health.example.com');
select test.expect('no Quillmont rows before the first run', (select count(*) from public.orgs where slug = 'quillmont'), 0);
set client_min_messages = warning;
\i :prov_sql
set client_min_messages = notice;

select test.expect('org created with its slug, name and plan',
  (select count(*) from public.orgs where slug = 'quillmont' and name = 'Quillmont Senior Living (example)' and plan = 'growth'
      and settings ->> 'support_email' = 'support@quillmont.example.com'), 1);
select test.expect('two facilities in the org',
  (select count(*) from public.facilities f join public.orgs o on o.id = f.org_id where o.slug = 'quillmont'), 2);
select test.expect_text('SNF: care type, time zone, beds, units, line number',
  (select care_type || ' ' || timezone || ' ' || beds || ' ' || jsonb_array_length(units) || ' ' || phone
     from public.facilities where slug = 'quillmont-health'), 'snf America/New_York 90 2 +14235550100');
select test.expect_text('ALF: care type and line number',
  (select care_type || ' ' || phone from public.facilities where slug = 'quillmont-gardens'), 'alf +18655550100');
select test.expect_text('business hours (closed days are null)',
  (select (settings #>> '{business_hours,mon}') || ' sat=' || coalesce(settings #>> '{business_hours,sat}', 'closed')
     from public.facilities where slug = 'quillmont-health'), '["08:00", "17:00"] sat=closed');
select test.expect_text('on-call ladder and escalation minutes',
  (select (select string_agg(r ->> 'role', '>') from jsonb_array_elements(settings #> '{oncall,ladder}') r)
          || ' P1=' || (settings #>> '{oncall,escalation_minutes,P1}') || ' P4=' || (settings #>> '{oncall,escalation_minutes,P4}')
     from public.facilities where slug = 'quillmont-health'), 'charge_nurse>don>administrator P1=5 P4=240');
select test.expect_text('clinical lead per pack: DON (SNF), Health & Wellness Director role (ALF)',
  (select string_agg(slug || '=' || (settings #>> '{oncall,clinical_lead,role}'), ' ' order by slug)
     from public.facilities where slug like 'quillmont-%'), 'quillmont-gardens=wellness_director quillmont-health=don');
select test.expect('reputation: every family that rates is asked (ask_all true, no min_rating)',
  (select count(*) from public.facilities
    where slug like 'quillmont-%' and settings #>> '{reputation,ask_all}' = 'true'
      and not (settings -> 'reputation') ? 'min_rating' and settings #>> '{reputation,review_url}' like 'https://reviews.example.com/%'), 2);
select test.expect('extra department exists and routes', (select count(*) from public.facilities f
   where f.slug = 'quillmont-gardens' and 'Transportation' = any (public.facility_departments(f.id))
     and 'Administration' = any (public.facility_departments(f.id))
     and public.route_intent(f.id, 'transportation') = 'Transportation'), 1);
select test.expect_text('facility routing override applies', (select public.route_intent(id, 'dining') from public.facilities where slug = 'quillmont-health'), 'Dietary');
select test.expect_text('allegations still route to Administration on a provisioned building',
  (select string_agg(public.route_intent(id, 'abuse_allegation'), ',' order by slug) from public.facilities where slug like 'quillmont-%'),
  'Administration,Administration');
select test.expect('department contacts include Administration',
  (select count(*) from public.facilities where slug like 'quillmont-%' and settings -> 'department_contacts' ? 'Administration'), 2);
select test.expect('knowledge base: 8 answers, 2 for verified callers only, 1 in Spanish',
  (select count(*) * 100 + count(*) filter (where share_with = 'verified') * 10 + count(*) filter (where language = 'es')
     from public.knowledge k join public.orgs o on o.id = k.org_id where o.slug = 'quillmont'), 821);
select test.expect('staff contacts: 8, all kind staff', (select count(*) from public.contacts c join public.orgs o on o.id = c.org_id
   where o.slug = 'quillmont' and c.kind = 'staff'), 8);
select test.expect('CNA replacement list points at the two CNA contacts in the SNF',
  (select count(*) from public.facilities f, jsonb_array_elements_text(f.settings #> '{staffing,replacement_lists,CNA}') as cid
     join public.contacts c on c.id = cid::uuid
    where f.slug = 'quillmont-health' and c.facility_id = f.id and c.staff_role = 'CNA'), 2);
select test.expect('members only for people with a login (2 of 6)',
  (select count(*) from public.members m join public.orgs o on o.id = m.org_id where o.slug = 'quillmont'), 2);
select test.expect_text('owner sees both buildings; the DON owns Nursing in the SNF',
  (select string_agg(m.role || ':' || cardinality(m.facility_ids) || ':' || array_to_string(m.departments, '+'), ' ' order by m.role)
     from public.members m join public.orgs o on o.id = m.org_id where o.slug = 'quillmont'), 'owner:2: director:1:Nursing');
select test.expect('audit rows name the provisioning actor',
  (select count(*) from public.audit_log a join public.orgs o on o.id = a.org_id
    where o.slug = 'quillmont' and a.actor = 'svc:provision' and a.entity in ('orgs', 'facilities') and a.action = 'insert'), 3);
begin;
insert into public.cases (facility_id, title, category, department, priority, source)
  select id, 'prov allegation', 'neglect', 'Administration', 'P3', 'staff' from public.facilities where slug = 'quillmont-health';
select test.login('b0000000-0000-4000-8000-000000000002');
select test.expect('the provisioned DON (clinical lead) sees an allegation case: P1 grievance in Administration',
  (select count(*) from public.cases where title = 'prov allegation' and department = 'Administration' and priority = 'P1' and is_grievance), 1);
rollback;

\echo '--- provisioning: a second run changes nothing'
create temp table prov_before as select * from test.prov_state();
set client_min_messages = warning;
\i :prov_sql
set client_min_messages = notice;
select test.expect('re-run: same rows, same values, same updated_at, no new audit rows',
  (select count(*) from (select * from test.prov_state() except select * from prov_before) d), 0);

\echo '--- provisioning: a re-run restores what the file manages and keeps the rest'
update public.knowledge set answer = 'edited by hand' where topic = 'Visiting hours'
   and facility_id = (select id from public.facilities where slug = 'quillmont-health');
update public.facilities
   set settings = (settings - 'reputation') || '{"overnight_partner": {"enabled": true, "phone": "+14235550199"}}'::jsonb,
       beds = 91
 where slug = 'quillmont-health';
update public.contacts set name = 'Renamed by hand' where phone = '+14235550131';
insert into auth.users (id, email) values ('b0000000-0000-4000-8000-000000000003', 'admissions@quillmont-health.example.com');
set client_min_messages = warning;
\i :prov_sql
set client_min_messages = notice;
select test.expect('knowledge answer restored', (select count(*) from public.knowledge where answer = 'edited by hand'), 0);
select test.expect('beds and reputation restored; a console-only setting kept',
  (select count(*) from public.facilities where slug = 'quillmont-health' and beds = 90
      and settings #>> '{reputation,ask_all}' = 'true' and settings #>> '{overnight_partner,phone}' = '+14235550199'), 1);
select test.expect('staff contact name restored', (select count(*) from public.contacts where phone = '+14235550131' and name = 'Pat Specimen'), 1);
select test.expect_text('a newly invited person gets their membership on the next run',
  (select m.role || ':' || array_to_string(m.departments, '+') from public.members m
     where m.user_id = 'b0000000-0000-4000-8000-000000000003'), 'staff:Admissions');
create temp table prov_after as select * from test.prov_state();
set client_min_messages = warning;
\i :prov_sql
set client_min_messages = notice;
select test.expect('and the run after that is a no-op again',
  (select count(*) from (select * from test.prov_state() except select * from prov_after) d), 0);
select test.expect_error('the database still refuses review gating on a provisioned building',
  $$update public.facilities set settings = jsonb_set(settings, '{reputation,ask_all}', 'false') where slug = 'quillmont-gardens'$$,
  '%facilities_reputation_no_gating%');
