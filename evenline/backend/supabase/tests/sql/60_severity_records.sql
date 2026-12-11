-- Severity 1-5 (P5 = Minor), the minor-days clock and records-request clocks (SPEC 3.1, 3.6; migrations 0008-0009).
-- Runs after 10-50 (uses their test schema and users). Each block rolls back.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

\echo '--- 0008/0009: severity'
select test.expect('P5 exists and sorts after P4',
  (select count(*) from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = 'case_priority' and e.enumlabel = 'P5' and e.enumsortorder > (
      select e2.enumsortorder from pg_enum e2 where e2.enumtypid = t.oid and e2.enumlabel = 'P4')), 1);
select test.expect('case_severity(P5) = 1', public.case_severity('P5'), 1);
select test.expect('case_severity(P1) = 5', public.case_severity('P1'), 5);
select test.expect_text('severity words', (select string_agg(public.severity_word(p), ',' order by p)
  from unnest(array['P1', 'P2', 'P3', 'P4', 'P5']::public.case_priority[]) p), 'Emergency,Urgent,Routine,Low,Minor');
select test.expect('sla_interval(P5) = 5 days', extract(epoch from public.sla_interval('P5'))::bigint, 432000);
select test.expect('sla_interval(P1) still 15 min', extract(epoch from public.sla_interval('P1'))::bigint, 900);

begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, title, category, department, priority, source, created_at)
values ('20000000-0000-4000-8000-000000000002', 'minor remote', 'maintenance', 'Maintenance', 'P5', 'ai', now() - interval '1 hour');
select test.expect('a P5 case is due created_at + 5 days',
  (select extract(epoch from sla_due_at - created_at)::bigint from public.cases where title = 'minor remote'), 432000);
select test.expect('...and the ladder starts there', (select (next_escalation_at = sla_due_at)::int from public.cases where title = 'minor remote'), 1);
update public.facilities set settings = jsonb_set(settings, '{sla}', '{"minor_days": 3}') where id = '20000000-0000-4000-8000-000000000002';
insert into public.cases (facility_id, title, category, department, priority, source)
values ('20000000-0000-4000-8000-000000000002', 'minor bulb', 'maintenance', 'Maintenance', 'P5', 'ai');
select test.expect('sla.minor_days = 3 gives 3 days',
  (select extract(epoch from sla_due_at - created_at)::bigint from public.cases where title = 'minor bulb'), 259200);
update public.cases set priority = 'P3' where title = 'minor bulb';
select test.expect('re-prioritised to P3: 24 h from now',
  (select (abs(extract(epoch from sla_due_at - (now() + interval '24 hours'))) < 2)::int from public.cases where title = 'minor bulb'), 1);
update public.cases set priority = 'P5' where title = 'minor bulb';
select test.expect('back to P5: minor days from now',
  (select (abs(extract(epoch from sla_due_at - (now() + interval '3 days'))) < 2)::int from public.cases where title = 'minor bulb'), 1);
select test.expect_error('sla.minor_days outside 1-14 is refused',
  $$update public.facilities set settings = jsonb_set(settings, '{sla}', '{"minor_days": 30}') where id = '20000000-0000-4000-8000-000000000002'$$,
  '%facilities_settings_r7_check%');
select test.expect_error('ratings.cooldown_hours outside 0-168 is refused',
  $$update public.facilities set settings = jsonb_set(settings, '{ratings}', '{"cooldown_hours": 200}') where id = '20000000-0000-4000-8000-000000000002'$$,
  '%facilities_settings_r7_check%');
select test.expect_error('holidays must be YYYY-MM-DD strings',
  $$update public.facilities set settings = jsonb_set(settings, '{holidays}', '["12/25/2026"]') where id = '20000000-0000-4000-8000-000000000002'$$,
  '%facilities_settings_r7_check%');
select test.expect_error('tours.horizon_days outside 1-60 is refused',
  $$update public.facilities set settings = jsonb_set(settings, '{tours,horizon_days}', '90') where id = '20000000-0000-4000-8000-000000000002'$$,
  '%facilities_settings_r7_check%');
rollback;

begin; select test.login('a0000000-0000-4000-8000-000000000007');
with i as (insert into public.cases (facility_id, contact_id, title, department, priority, source)
  values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'TV remote', 'Housekeeping', 'P5', 'family') returning 1)
  select test.expect('a family member can open a severity 1 (P5) request', (select count(*) from i), 1);
rollback;

\echo '--- 0009: records clocks (SPEC 3.6 worked examples, America/Chicago)'
create function test.rc(p_care public.care_type, p_local text, p_settings jsonb default '{}')
returns text language sql stable as $$
  select k.rule_key || ' | ' || to_char(k.access_due_at at time zone 'America/Chicago', 'Dy YYYY-MM-DD HH24:MI') || ' | '
         || to_char(k.copies_due_at at time zone 'America/Chicago', 'Dy YYYY-MM-DD HH24:MI') || ' | '
         || to_char(k.callback_due_at at time zone 'America/Chicago', 'Dy YYYY-MM-DD HH24:MI')
  from public.records_clock(p_care, (p_local::timestamp) at time zone 'America/Chicago', p_settings, 'America/Chicago') k
$$;
grant execute on function test.rc(public.care_type, text, jsonb) to authenticated, service_role;
select test.expect_text('snf Fri 15:00', test.rc('snf', '2026-12-11 15:00'),
  'cfr483_10g2 | Mon 2026-12-14 15:00 | Tue 2026-12-15 15:00 | Mon 2026-12-14 10:00');
select test.expect_text('snf Thu 12-24 10:00 (Christmas)', test.rc('snf', '2026-12-24 10:00'),
  'cfr483_10g2 | Mon 2026-12-28 10:00 | Tue 2026-12-29 10:00 | Thu 2026-12-24 14:00');
select test.expect_text('snf Sat 10:00', test.rc('snf', '2026-12-12 10:00'),
  'cfr483_10g2 | Tue 2026-12-15 00:00 | Wed 2026-12-16 00:00 | Mon 2026-12-14 12:00');
select test.expect_text('snf Wed 16:30', test.rc('snf', '2026-12-09 16:30'),
  'cfr483_10g2 | Thu 2026-12-10 16:30 | Fri 2026-12-11 16:30 | Thu 2026-12-10 11:30');
select test.expect_text('alf default (MLK day excluded)', test.rc('alf', '2027-01-15 12:00'),
  'state_default | Tue 2027-01-19 12:00 | Wed 2027-01-20 12:00 | Fri 2027-01-15 16:00');
select test.expect_text('home', test.rc('home', '2026-12-09 09:00'),
  'cfr484_110e | Tue 2026-12-15 09:00 | Tue 2026-12-15 09:00 | Wed 2026-12-09 13:00');
select test.expect_text('hospice', test.rc('hospice', '2026-12-09 09:00'),
  'hipaa_164_524 | Thu 2026-12-24 09:00 | Thu 2026-12-24 09:00 | Wed 2026-12-09 13:00');
select test.expect_text('hospice across the DST change (same wall time)', test.rc('hospice', '2027-03-05 10:00'),
  'hipaa_164_524 | Sat 2027-03-20 10:00 | Sat 2027-03-20 10:00 | Fri 2027-03-05 14:00');
select test.expect('...which is 15 days minus one hour of elapsed time',
  (select extract(epoch from k.access_due_at - ('2027-03-05 10:00'::timestamp at time zone 'America/Chicago'))::bigint
     from public.records_clock('hospice', '2027-03-05 10:00'::timestamp at time zone 'America/Chicago', '{}', 'America/Chicago') k),
  15 * 86400 - 3600);
select test.expect_text('a holidays setting adding 2026-12-14 moves the Fri 15:00 example to Tue 15:00',
  test.rc('snf', '2026-12-11 15:00', jsonb_build_object('holidays',
    (select jsonb_agg(d) from (select to_char(x, 'YYYY-MM-DD') as d from unnest(public.facility_holidays('{}')) x
                               union all select '2026-12-14') y))),
  'cfr483_10g2 | Tue 2026-12-15 15:00 | Wed 2026-12-16 15:00 | Tue 2026-12-15 10:00');
select test.expect_text('alf custom rule: 120 calendar hours = +5 days',
  (select k.rule_key || ' ' || to_char(k.access_due_at at time zone 'America/Chicago', 'YYYY-MM-DD HH24:MI')
     from public.records_clock('alf', '2026-12-09 09:00'::timestamp at time zone 'America/Chicago',
                               '{"records": {"access_hours": 120, "access_basis": "calendar", "copies_days": 5, "label": "State rule (test)"}}',
                               'America/Chicago') k),
  'state_custom 2026-12-14 09:00');
select test.expect_text('a custom state rule is ignored for a nursing home', (select rule_key from public.records_clock('snf', now(),
  '{"records": {"access_hours": 120, "access_basis": "calendar"}}', 'America/Chicago')), 'cfr483_10g2');
select test.expect_text('ccrc health center: the federal rule (certified by default)', (select rule_key || ' / ' || rule_label from public.records_clock('ccrc', now(), '{}', 'America/Chicago')),
  'cfr483_10g2 / Federal nursing-home rule: access within 24 hours (excluding weekends and holidays); copies within 2 working days. (health center)');
select test.expect_text('ccrc not certified: state default', (select rule_key from public.records_clock('ccrc', now(),
  '{"compliance": {"certified_snf": false}}', 'America/Chicago')), 'state_default');
select test.expect_text('add_excluded_hours from a Saturday starts Monday 00:00',
  to_char(public.add_excluded_hours('2026-12-12 10:00'::timestamp at time zone 'America/Chicago', 1, 'America/Chicago', public.facility_holidays('{}'))
          at time zone 'America/Chicago', 'Dy HH24:MI'), 'Mon 01:00');
select test.expect_text('add_business_hours skips the night',
  to_char(public.add_business_hours('2026-12-09 16:00'::timestamp at time zone 'America/Chicago', 4, 'America/Chicago', public.facility_holidays('{}'),
                                    array[1, 2, 3, 4, 5], '08:00', '17:00') at time zone 'America/Chicago', 'Dy HH24:MI'), 'Thu 11:00');

\echo '--- 0009: records cases'
begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, title, category, department, priority, source, created_at)
values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'records snf', 'medical_records',
        public.route_intent('20000000-0000-4000-8000-000000000001', 'medical_records'), 'P5', 'ai',
        ('2026-12-09 08:30'::timestamp at time zone 'America/Chicago')),
       ('20000000-0000-4000-8000-000000000005', null, 'records home', 'medical_records',
        public.route_intent('20000000-0000-4000-8000-000000000005', 'medical_records'), 'P5', 'ai',
        ('2026-12-09 09:00'::timestamp at time zone 'America/Chicago')),
       ('20000000-0000-4000-8000-000000000006', null, 'records hospice', 'medical_records',
        public.route_intent('20000000-0000-4000-8000-000000000006', 'medical_records'), 'P5', 'ai',
        ('2026-12-09 09:00'::timestamp at time zone 'America/Chicago'));
select test.expect_text('snf records route to Medical Records', (select department from public.cases where title = 'records snf'), 'Medical Records');
select test.expect('non-SNF records route to the allegation department (Administration-level) in every other pack',
  (select count(*) from public.facilities f join public.care_packs p on p.care_type = f.care_type
    where f.care_type <> 'snf' and public.route_intent(f.id, 'medical_records') = p.emergency_rules ->> 'allegation_department'), 6);
select test.expect_text('snf case clocks equal records_clock(created_at)',
  (select regulatory_rule || ' | ' || to_char(regulatory_due_at at time zone 'America/Chicago', 'Dy YYYY-MM-DD HH24:MI') || ' | '
          || to_char(copies_due_at at time zone 'America/Chicago', 'Dy YYYY-MM-DD HH24:MI') || ' | '
          || to_char(callback_due_at at time zone 'America/Chicago', 'Dy YYYY-MM-DD HH24:MI')
     from public.cases where title = 'records snf'),
  test.rc('snf', '2026-12-09 08:30'));
select test.expect_text('...Wed 08:30 -> access Thu 08:30, callback Wed 12:30',
  (select to_char(regulatory_due_at at time zone 'America/Chicago', 'Dy HH24:MI') || ' / ' || to_char(callback_due_at at time zone 'America/Chicago', 'Dy HH24:MI')
     from public.cases where title = 'records snf'), 'Thu 08:30 / Wed 12:30');
select test.expect('...and the case is due when access is due (not 5 minor days)',
  (select (sla_due_at = regulatory_due_at)::int from public.cases where title = 'records snf'), 1);
select test.expect_text('home records case matches the table',
  (select regulatory_rule || ' ' || to_char(regulatory_due_at at time zone 'America/Chicago', 'YYYY-MM-DD HH24:MI') || ' ' || to_char(callback_due_at at time zone 'America/Chicago', 'HH24:MI')
     from public.cases where title = 'records home'), 'cfr484_110e 2026-12-15 09:00 13:00');
select test.expect_text('hospice records case matches the table',
  (select regulatory_rule || ' ' || to_char(regulatory_due_at at time zone 'America/Chicago', 'YYYY-MM-DD HH24:MI') || ' ' || to_char(callback_due_at at time zone 'America/Chicago', 'HH24:MI')
     from public.cases where title = 'records hospice'), 'hipaa_164_524 2026-12-24 09:00 13:00');
select test.expect('every records case gets its callback task, due at callback_due_at',
  (select count(*) from public.case_tasks t join public.cases c on c.id = t.case_id
    where c.title like 'records %' and t.kind = 'records_callback' and t.due_at = c.callback_due_at
      and t.title = 'Call back: find out exactly what they''re looking for'), 3);
rollback;

begin;
select test.expect('the seeded cedar records case has its clocks and callback task',
  (select count(*) from public.cases c join public.case_tasks t on t.case_id = c.id and t.kind = 'records_callback'
    where c.id = '60000000-0000-4000-8000-000000000007' and c.regulatory_rule = 'cfr483_10g2'
      and c.sla_due_at = c.regulatory_due_at and t.due_at = c.callback_due_at), 1);
select test.login('a0000000-0000-4000-8000-000000000001');
update public.cases set regulatory_due_at = now() + interval '30 days', callback_due_at = null, copies_due_at = null,
                        sla_due_at = now() + interval '30 days'
 where id = '60000000-0000-4000-8000-000000000007';
select test.expect('the owner cannot move a regulatory clock (restored)',
  (select (regulatory_due_at < now() + interval '5 days' and callback_due_at is not null and copies_due_at is not null
           and sla_due_at = regulatory_due_at)::int from public.cases where id = '60000000-0000-4000-8000-000000000007'), 1);
with i as (insert into public.cases (facility_id, title, category, department, priority, source, regulatory_due_at)
  values ('20000000-0000-4000-8000-000000000001', 'records by staff', 'records_request', 'Medical Records', 'P5', 'staff', now() + interval '90 days')
  returning regulatory_due_at, sla_due_at)
  select test.expect('a records case opened by staff gets the computed clock, not the one supplied',
    (select (regulatory_due_at < now() + interval '6 days' and sla_due_at = regulatory_due_at)::int from i), 1);
rollback;

begin; select test.login('a0000000-0000-4000-8000-000000000003');
update public.case_tasks set due_at = now() + interval '30 days', kind = 'other', reminded_at = now()
 where case_id = '60000000-0000-4000-8000-000000000007';
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect('task due time, kind and reminder bookkeeping are server-owned',
  (select count(*) from public.case_tasks where case_id = '60000000-0000-4000-8000-000000000007' and kind = 'records_callback'
      and due_at < now() + interval '2 days' and reminded_at is null), 1);
update public.case_tasks set done_at = now() where case_id = '60000000-0000-4000-8000-000000000007';
select test.expect_text('marking it done records who did it',
  (select done_by::text from public.case_tasks where case_id = '60000000-0000-4000-8000-000000000007'), 'a0000000-0000-4000-8000-000000000001');
select test.expect_error('tasks cannot be deleted',
  $$delete from public.case_tasks where case_id = '60000000-0000-4000-8000-000000000007'$$, 'permission denied%');
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect('family members do not see tasks', (select count(*) from public.case_tasks), 0);
select test.login('a0000000-0000-4000-8000-000000000004');
select test.expect('a director of another department does not see the records task',
  (select count(*) from public.case_tasks where case_id = '60000000-0000-4000-8000-000000000007'), 0);
rollback;

\echo '--- 0009: outbound purposes'
begin; select test.login(null, 'service_role');
select test.expect('new outbound purposes accepted',
  (select count(*) from (values ('rating_request'), ('tour_confirmation'), ('tour_reminder'), ('review_alert'),
                                ('records_reminder'), ('rating_alert')) v(p)
    where exists (select 1 from pg_constraint c where c.conrelid = 'public.outbound_messages'::regclass
                   and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%''' || v.p || '''%')), 6);
rollback;

\echo 'ALL TESTS PASSED'
