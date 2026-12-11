-- Tests for 0004_care_rules_and_onboarding.sql (shared care rules). Runs after 10_ and 20_ (reuses the test schema
-- and members): a0..01 owner, a0..03 director (Nursing @ Cedar Glen), a0..04 director (Housekeeping @ Cedar Glen),
-- a0..05 staff, a0..07 family Nora (contact 40..01). Every block rolls back.
--   1. Feedback: no rating and no review request for grievances, allegations, P1, crisis, death / end of life,
--      or cases flagged sensitive; every other rated case gets the review request whatever the score.
--   2. Grievances and allegations need a written investigation summary and decision to resolve or close.
--   3. Allegations are P1 and route to Administration in all seven packs; the administrator and the pack's
--      clinical lead are named for paging; never Business Office / Billing. Once a case has been an allegation
--      (cases.is_allegation, sticky) it cannot be recategorised, lowered below P1, taken off the grievance log or
--      moved out of Administration, open or resolved, alone or combined, by the superuser, the service role, the
--      owner or the clinical lead. With triggers off (replica mode) the check constraint still refuses each
--      single-field change; what a check cannot see (flag + category in one statement, department, delete) is
--      pinned as the database's limit.
--   4. Grievance and allegation cases, grievance records and timelines are never deleted or truncated (superuser,
--      service role, owner, admin); an ordinary case can be. A written investigation and decision stay written,
--      open, reopened, resolved or closed (rewording allowed and audited; 0005); a closed case's record stays
--      closed. Timelines, the 0005 definition of "written" and the erasure binding: 50_record_integrity.sql.
--   5. A logged outbound message cannot be turned into a review request afterwards (update guard).
--   6. Contract-end erasure (erase_org_records): database owner only, org named first, audited, stays in its org.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

-- Facilities: 20..01 Cedar Glen (snf), 20..02 The Laurel (alf), 20..03 Juniper House (mc), 20..04 Willow Ridge (ccrc),
-- 20..05 Northbrook Home Care (home), 20..06 Northbrook Hospice (hospice), 20..07 Sunpath (adc).

-- ============================================================================ 1. feedback exclusions
\echo '--- 0004: which cases are sensitive'
begin;
insert into public.cases (facility_id, contact_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'fb normal',    'maintenance',        'Maintenance', 'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'fb normal 2',  'dining',             'Dietary',     'P4', 'staff'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'fb emergency', 'emergency',          'Nursing',     'P1', 'ai'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'fb crisis',    'crisis',             'Nursing',     'P2', 'staff'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'fb allegation','abuse_allegation',   'Nursing',     'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000006', null,                                    'fb hospice possible death at home', 'death_notification', 'Clinical', 'P1', 'ai'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'fb self-harm', 'self_harm',          'Nursing',     'P1', 'ai'),
  ('20000000-0000-4000-8000-000000000006', null,                                    'fb hospice death notice', 'death_notification', 'Clinical', 'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000006', null,                                    'fb hospice bereavement',  'bereavement',        'Bereavement', 'P4', 'staff');
select test.expect('normal cases are not sensitive',
  (select count(*) from public.cases where title in ('fb normal', 'fb normal 2') and not sensitive and sensitive_reason is null), 2);
select test.expect_text('P1 emergency -> p1', (select sensitive_reason from public.cases where title = 'fb emergency'), 'p1');
select test.expect_text('crisis -> crisis', (select sensitive_reason from public.cases where title = 'fb crisis'), 'crisis');
select test.expect_text('allegation -> allegation (and on the grievance log)',
  (select sensitive_reason || ':' || is_grievance::text from public.cases where title = 'fb allegation'), 'allegation:true');
select test.expect_text('hospice possible death at home (P1) -> end_of_life',
  (select sensitive_reason from public.cases where title = 'fb hospice possible death at home'), 'end_of_life');
select test.expect_text('self-harm (P1) -> crisis', (select sensitive_reason from public.cases where title = 'fb self-harm'), 'crisis');
select test.expect_text('hospice death notice -> end_of_life', (select sensitive_reason from public.cases where title = 'fb hospice death notice'), 'end_of_life');
select test.expect_text('hospice bereavement -> end_of_life', (select sensitive_reason from public.cases where title = 'fb hospice bereavement'), 'end_of_life');
select test.expect_text('seeded grievance -> grievance',
  (select sensitive_reason from public.cases where id = '60000000-0000-4000-8000-000000000003'), 'grievance');
select test.expect('seeded rated maintenance case is not sensitive',
  (select (not sensitive)::int from public.cases where id = '60000000-0000-4000-8000-000000000004'), 1);
update public.cases set priority = 'P2' where title = 'fb emergency';
select test.expect_text('a P1 lowered to P2 stays excluded (sticky)',
  (select sensitive::text || ':' || sensitive_reason from public.cases where title = 'fb emergency'), 'true:p1');
update public.cases set sensitive = false where title = 'fb crisis';
select test.expect('the flag cannot be cleared', (select sensitive::int from public.cases where title = 'fb crisis'), 1);
select test.login('a0000000-0000-4000-8000-000000000003');
update public.cases set sensitive = true, sensitive_note = 'Family asked for no texts this month.' where title = 'fb normal 2';
select test.login('a0000000-0000-4000-8000-000000000001');
update public.cases set sensitive = true, sensitive_note = 'Family asked for no texts this month.' where title = 'fb normal 2';
select test.expect_text('a manager flags a case sensitive by hand, with a written reason (0010)',
  (select sensitive_reason from public.cases where title = 'fb normal 2'), 'flagged');
select test.expect_text('the shared reason function agrees (hospice death)', public.feedback_block_reason(false, 'death_notification', 'P3'), 'end_of_life');
select test.expect_text('...and lets a normal case through', coalesce(public.feedback_block_reason(false, 'maintenance', 'P3'), 'none'), 'none');
rollback;

\echo '--- 0004: no rating and no review request for sensitive cases'
begin;
-- One case per excluded kind, resolved (grievances need their written decision first).
insert into public.cases (facility_id, contact_id, title, category, department, priority, status, source) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x emergency', 'emergency',  'Nursing', 'P1', 'resolved', 'ai'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x crisis',    'self_harm',  'Nursing', 'P2', 'resolved', 'staff'),
  ('20000000-0000-4000-8000-000000000006', null, 'x hospice possible death at home', 'death_notification', 'Clinical', 'P1', 'resolved', 'ai'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x normal 1', 'housekeeping', 'Housekeeping', 'P3', 'resolved', 'staff'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x normal 5', 'dining',       'Dietary',      'P3', 'resolved', 'staff'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x flagged',  'dining',       'Dietary',      'P3', 'resolved', 'staff'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x normal unrated', 'dining', 'Dietary',      'P3', 'resolved', 'staff');
update public.cases set sensitive = true, sensitive_note = 'Resident moved to hospice care; family asked for quiet.',
                        sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000003' where title = 'x flagged';
insert into public.cases (facility_id, contact_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x allegation', 'abuse_allegation', 'Social Services', 'P1', 'ai');
update public.grievances set investigation = 'Interviewed staff on both shifts; reviewed the assignment sheet.',
       decision = 'Allegation substantiated in part; staff member removed from the schedule pending review.'
 where case_id in (select id from public.cases where title = 'x allegation' or id = '60000000-0000-4000-8000-000000000003');
update public.cases set status = 'resolved' where title = 'x allegation' or id = '60000000-0000-4000-8000-000000000003';
select test.expect('all five excluded kinds are resolved',
  (select count(*) from public.cases where status = 'resolved' and sensitive
     and (title in ('x emergency', 'x crisis', 'x hospice possible death at home', 'x allegation', 'x flagged')
          or id = '60000000-0000-4000-8000-000000000003')), 6);

select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('grievance: rate_case refused',
  $$select public.rate_case('60000000-0000-4000-8000-000000000003', 5)$$, 'Case #% takes no satisfaction rating or review request: it is a grievance');
select test.expect_error('allegation: rate_case refused',
  $$select public.rate_case((select id from public.cases where title = 'x allegation'), 5)$$,
  '%it is an allegation of abuse, neglect, exploitation or mistreatment');
select test.expect_error('P1: rate_case refused',
  $$select public.rate_case((select id from public.cases where title = 'x emergency'), 5)$$, '%it is a severity 5 (Emergency) case');
select test.expect_error('crisis / self-harm: rate_case refused',
  $$select public.rate_case((select id from public.cases where title = 'x crisis'), 5)$$, '%it is a crisis or self-harm case');
select test.expect_error('hospice possible death at home: rate_case refused',
  $$select public.rate_case((select id from public.cases where title = 'x hospice possible death at home'), 5)$$, '%it is a death or end-of-life case');
select test.expect_error('flagged sensitive: rate_case refused',
  $$select public.rate_case((select id from public.cases where title = 'x flagged'), 5)$$, '%it is flagged sensitive');
select test.expect_error('a low score on an excluded case is refused too',
  $$select public.rate_case((select id from public.cases where title = 'x emergency'), 1)$$, '%takes no satisfaction rating%');

-- Normal cases: any score is accepted (no gating).
select public.rate_case((select id from public.cases where title = 'x normal 1'), 1);
select public.rate_case((select id from public.cases where title = 'x normal 5'), 5);
select test.expect('normal cases rated 1 and 5', (select count(*) from public.cases where title in ('x normal 1', 'x normal 5') and satisfaction in (1, 5)), 2);

-- The service role (edge functions) cannot write a rating or a review stamp on a sensitive case either.
select test.login(null, 'service_role');
select test.expect_error('service role: no satisfaction on a grievance',
  $$update public.cases set satisfaction = 4 where id = '60000000-0000-4000-8000-000000000003'$$, '%takes no satisfaction rating%');
select test.expect_error('service role: no review claim on an allegation',
  $$update public.cases set review_requested_at = now() where title = 'x allegation'$$, 'Review request refused for case #%: it is an allegation%');
select test.expect_error('service role: no review claim on a P1',
  $$update public.cases set review_requested_at = now() where title = 'x emergency'$$, 'Review request refused%severity 5 (Emergency)%');
select test.expect_error('service role: no review claim on a crisis',
  $$update public.cases set review_requested_at = now() where title = 'x crisis'$$, 'Review request refused%crisis%');
select test.expect_error('service role: no review claim on a hospice possible death',
  $$update public.cases set review_requested_at = now() where title = 'x hospice possible death at home'$$, 'Review request refused%death or end-of-life%');
select test.expect_error('no review-request text is logged for a sensitive case (outbound gate)',
  $$insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body, status)
    select facility_id, 'sms', '+16155550141', 'review_request', 'cases', id, 'Would you share an honest review?', 'queued'
    from public.cases where title = 'x allegation'$$, 'Review request refused for case #%');
select test.expect_error('...nor for a hospice death',
  $$insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body, status)
    select facility_id, 'sms', '+19015550199', 'review_request', 'cases', id, 'x', 'queued'
    from public.cases where title = 'x hospice possible death at home'$$, 'Review request refused for case #%');
select test.expect_error('a review request must name its case',
  $$insert into public.outbound_messages (facility_id, channel, to_address, purpose, body, status)
    values ('20000000-0000-4000-8000-000000000001', 'sms', '+16155550141', 'review_request', 'x', 'queued')$$, 'A review request must name the rated case%');
select test.expect_error('a case flagged sensitive by staff gets no review request',
  $$insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body, status)
    select facility_id, 'sms', '+16155550141', 'review_request', 'cases', id, 'x', 'queued'
    from public.cases where title = 'x flagged'$$, 'Review request refused%flagged sensitive');
select test.expect_error('an unrated case gets no review request',
  $$insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body, status)
    select facility_id, 'sms', '+16155550141', 'review_request', 'cases', id, 'x', 'queued'
    from public.cases where title = 'x normal unrated'$$, '%only a resolved case the family has rated gets one');

-- Rated 1 and rated 5: both get the review request (claim + logged text); no gating on the score.
with r as (update public.cases set review_requested_at = now() where title in ('x normal 1', 'x normal 5') and review_requested_at is null returning 1)
  select test.expect('rating 1 and rating 5 both claim a review request', (select count(*) from r), 2);
insert into public.outbound_messages (facility_id, channel, to_address, contact_id, purpose, related_entity, related_id, body, status)
  select facility_id, 'sms', '+16155550141', contact_id, 'review_request', 'cases', id, 'Would you share an honest review?', 'queued'
  from public.cases where title in ('x normal 1', 'x normal 5');
select test.expect('review-request texts logged for both', (select count(*) from public.outbound_messages where purpose = 'review_request'), 2);
-- Rated 1 also alerts the administrator (service recovery).
with r as (update public.cases set recovery_alerted_at = now() where title = 'x normal 1' and recovery_alerted_at is null returning 1)
  select test.expect('service-recovery claim on the 1-star case', (select count(*) from r), 1);
rollback;

\echo '--- 0004: no review gating in facility settings'
begin;
select test.expect_error('reputation.ask_all = false is refused',
  $$update public.facilities set settings = jsonb_set(settings, '{reputation,ask_all}', 'false') where id = '20000000-0000-4000-8000-000000000001'$$,
  '%facilities_reputation_no_gating%');
update public.facilities set settings = jsonb_set(settings, '{reputation,ask_all}', 'true') where id = '20000000-0000-4000-8000-000000000001';
select test.expect('ask_all = true is fine', (select (settings #>> '{reputation,ask_all}' = 'true')::int from public.facilities where id = '20000000-0000-4000-8000-000000000001'), 1);
rollback;

-- ============================================================================ 2. grievance / allegation resolve gate
\echo '--- 0004: grievances and allegations need an investigation summary and a decision to resolve'
begin; select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('a grievance cannot be resolved without its written decision',
  $$update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000003'$$,
  'Case #% is a grievance: write the investigation summary and the decision on the grievance record before resolving it');
select test.expect_error('the written investigation cannot be emptied, even while the grievance is open (0005)',
  $$update public.grievances set investigation = '' where case_id = '60000000-0000-4000-8000-000000000003'$$,
  'Case #%: the written investigation summary cannot be emptied');
update public.grievances set decision = E'\u200C' where case_id = '60000000-0000-4000-8000-000000000003';
select test.expect_error('...nor resolved with a decision that is only an invisible character (0005)',
  $$update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000003'$$, '%before resolving it');
update public.grievances set investigation = 'Reviewed call-light logs; interviewed night staff.',
                             decision = 'Float CNA added on nights; family informed in writing.'
 where case_id = '60000000-0000-4000-8000-000000000003';
update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000003';
select test.expect_text('resolved once both are written', (select status::text from public.cases where id = '60000000-0000-4000-8000-000000000003'), 'resolved');
select test.expect_error('closing still needs the closed grievance record (0001 gate)',
  $$update public.cases set status = 'closed' where id = '60000000-0000-4000-8000-000000000003'$$, '%close the grievance record%');
rollback;
begin;
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000002', 'gate allegation', 'neglect', 'Wellness', 'P2', 'ai');
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000002', 'gate allegation 2', 'abuse_allegation', 'Administration', 'P1', 'ai');
select test.expect_error('an allegation cannot be resolved without them (system writes too)',
  $$update public.cases set status = 'resolved' where title = 'gate allegation'$$,
  'Case #% is an allegation: write the investigation summary and the decision on the grievance record before resolving it');
select test.expect_error('...or closed',
  $$update public.cases set status = 'closed' where title = 'gate allegation'$$, '%close the grievance record%');
update public.grievances set investigation = 'Statements taken; camera footage reviewed.' where case_id = (select id from public.cases where title = 'gate allegation');
select test.expect_error('the hint names what is missing',
  $$update public.cases set status = 'resolved' where title = 'gate allegation'$$, '%before resolving it');
update public.grievances set decision = 'Not substantiated; reported to the state agency within 2 hours as required.'
 where case_id = (select id from public.cases where title = 'gate allegation');
update public.cases set status = 'resolved' where title = 'gate allegation';
select test.expect_text('allegation resolved with both written', (select status::text from public.cases where title = 'gate allegation'), 'resolved');
select test.expect_error('a grievance cannot be created resolved',
  $$insert into public.cases (facility_id, title, department, priority, status, is_grievance, source)
    values ('20000000-0000-4000-8000-000000000001', 'born resolved', 'Nursing', 'P2', 'resolved', true, 'staff')$$, '%before resolving it');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('route_case cannot touch a resolved allegation',
  $$select public.route_case((select id from public.cases where title = 'gate allegation'), 'Wellness')$$, '%is already resolved');
select test.expect_error('route_case cannot send an open allegation to Business Office',
  $$select public.route_case((select id from public.cases where id in (
      select case_id from public.grievances where issue = 'gate allegation 2')), 'Business Office')$$, '%never route to Business Office');
rollback;

-- ============================================================================ 3. allegation routing in all seven packs
\echo '--- 0004: allegations route to Administration in every pack'
select test.expect('every pack has an Administration department', (select count(*) from public.care_packs where departments ? 'Administration'), 7);
select test.expect('every pack routes abuse_allegation to Administration',
  (select count(*) from public.care_packs where intents ->> 'abuse_allegation' = 'Administration'
                                           and emergency_rules ->> 'allegation_department' = 'Administration'), 7);
select test.expect('every seeded building (one per pack) routes allegations to Administration',
  (select count(*) from public.facilities f where public.route_intent(f.id, 'abuse_allegation') = 'Administration'), 7);
select test.expect('neglect, exploitation and mistreatment too, in every building',
  (select count(*) from public.facilities f, unnest(array['neglect', 'exploitation', 'mistreatment', 'abuse']) i
    where public.route_intent(f.id, i) = 'Administration'), 28);
select test.expect('no allegation route is Business Office or Billing',
  (select count(*) from public.facilities f, unnest(array['abuse_allegation', 'neglect', 'exploitation', 'mistreatment']) i
    where public.route_intent(f.id, i) in ('Business Office', 'Billing')), 0);
select test.expect('Administration is a valid department in every building',
  (select count(*) from public.facilities f where 'Administration' = any (public.facility_departments(f.id))), 7);
select test.expect('the pages go to the administrator and the clinical lead in every pack',
  (select count(*) from public.care_packs where emergency_rules -> 'allegation_page_roles' = '["administrator", "clinical_lead"]'::jsonb), 7);
select test.expect_text('who is paged, per pack',
  (select string_agg(care_type || '=' || (emergency_rules ->> 'administrator_title') || '+' || (emergency_rules ->> 'clinical_lead_title'), '; ' order by care_type)
     from public.care_packs),
  'snf=Administrator+Director of Nursing; alf=Executive Director+Health & Wellness Director; mc=Executive Director+Health & Wellness Director; '
  || 'ccrc=Executive Director+Director of Nursing (Health Center); home=Agency Director+Clinical Manager; hospice=Administrator+Clinical Director; '
  || 'adc=Center Director+Program Director');
select test.expect_error('a pack cannot route allegations to Business Office',
  $$update public.care_packs set intents = intents || '{"abuse_allegation": "Business Office"}' where care_type = 'alf'$$, '%care_packs_allegation_route%');

\echo '--- 0004: allegation cases are P1, on the grievance log, and never in Business Office / Billing'
begin;
select set_config('request.headers', '{"x-evenline-actor": "ai:concierge"}', true);
-- AI path (route_intent) in all seven packs.
insert into public.cases (facility_id, title, category, department, priority, source)
  select f.id, 'route ' || f.care_type, 'abuse_allegation', public.route_intent(f.id, 'abuse_allegation'), 'P2', 'ai' from public.facilities f;
select test.expect('7 allegation cases, all P1 grievances in Administration',
  (select count(*) from public.cases where title like 'route %' and priority = 'P1' and is_grievance and department = 'Administration'), 7);
select test.expect('...each with a 15-minute clock', (select count(*) from public.cases where title like 'route %' and sla_due_at <= created_at + interval '15 minutes'), 7);
-- A case filed in Business Office / Billing is moved to Administration.
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000002', 'bo alf',     'exploitation', 'Business Office', 'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000005', 'bo home',    'abuse',        'Billing',         'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000006', 'bo hospice', 'mistreatment', 'Billing',         'P3', 'staff');
select test.expect('allegations filed in Business Office / Billing land in Administration',
  (select count(*) from public.cases where title like 'bo %' and department = 'Administration' and priority = 'P1' and is_grievance), 3);
select test.expect_error('an allegation cannot be re-routed to Business Office',
  $$update public.cases set department = 'Business Office' where title = 'route alf'$$, '%never route to Business Office');
select test.expect_error('...or to Billing',
  $$update public.cases set department = 'Billing' where title = 'route hospice'$$, '%never route to Billing');
select test.expect_error('...or to any other department (Nursing)',
  $$update public.cases set department = 'Nursing' where title = 'route snf'$$, '%never route to Nursing');
select test.expect_error('...or Wellness',
  $$update public.cases set department = 'Wellness' where title = 'route alf'$$, '%never route to Wellness');
-- Filed by staff in a clinical department, an allegation still lands in Administration.
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', 'nursing snf', 'neglect', 'Nursing', 'P2', 'staff');
select test.expect_text('an allegation filed in Nursing lands in Administration',
  (select department || ':' || priority::text from public.cases where title = 'nursing snf'), 'Administration:P1');
update public.cases set status = 'in_progress' where title = 'nursing snf';
select test.expect_text('...and other edits leave it there',
  (select department from public.cases where title = 'nursing snf'), 'Administration');
select test.expect_error('an allegation stays P1',
  $$update public.cases set priority = 'P2' where title = 'route snf'$$, '%it stays P1');
-- A facility routing override cannot send allegations elsewhere; a department override cannot drop Administration.
update public.facilities
   set settings = settings || '{"routing": {"abuse_allegation": "Business Office"}, "departments": ["Wellness", "Dining", "Business Office", "Sales"]}'
 where id = '20000000-0000-4000-8000-000000000002';
select test.expect_text('facility routing override is ignored for allegations',
  public.route_intent('20000000-0000-4000-8000-000000000002', 'abuse_allegation'), 'Administration');
select test.expect('a department override keeps Administration',
  ('Administration' = any (public.facility_departments('20000000-0000-4000-8000-000000000002')))::int, 1);
-- Recategorising a complaint as an allegation moves it and starts the P1 clock.
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000003', 'recat', 'complaint', 'Business Office', 'P3', 'staff');
update public.cases set category = 'abuse_allegation' where title = 'recat';
select test.expect('recategorised complaint -> P1 grievance in Administration',
  (select count(*) from public.cases where title = 'recat' and priority = 'P1' and is_grievance and department = 'Administration'
     and sla_due_at <= now() + interval '15 minutes'), 1);
rollback;

\echo '--- 0004: the clinical lead sees allegations; other directors do not'
begin;
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', 'snf allegation', 'abuse_allegation', 'Administration', 'P1', 'ai');
select test.login('a0000000-0000-4000-8000-000000000003');   -- director of Nursing (the SNF clinical department)
select test.expect('DON sees the Administration allegation case', (select count(*) from public.cases where title = 'snf allegation'), 1);
select test.expect('...and its grievance record', (select count(*) from public.grievances g join public.cases c on c.id = g.case_id where c.title = 'snf allegation'), 1);
select test.login('a0000000-0000-4000-8000-000000000004');   -- director of Housekeeping
select test.expect('Housekeeping director does not', (select count(*) from public.cases where title = 'snf allegation'), 0);
select test.login('a0000000-0000-4000-8000-000000000005');   -- staff, no departments
select test.expect('frontline staff do not', (select count(*) from public.cases where title = 'snf allegation'), 0);
rollback;

\echo '--- 0004: once an allegation, always an allegation (no recategorising, no lower priority, no other department)'
begin;
-- The ALF clinical lead (Health & Wellness Director: a director of Wellness at The Laurel), added for this block.
insert into auth.users (id, email) values ('a0000000-0000-4000-8000-00000000000b', 'hwd@evenline.test');
insert into public.members (user_id, org_id, role, facility_ids, departments) values
  ('a0000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-000000000001', 'director',
   '{20000000-0000-4000-8000-000000000002}', '{Wellness}');
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000002', 'lock alf',   'abuse_allegation', 'Administration', 'P1', 'ai'),
  ('20000000-0000-4000-8000-000000000001', 'lock snf',   'neglect',          'Nursing',        'P2', 'staff'),
  ('20000000-0000-4000-8000-000000000006', 'lock hosp',  'exploitation',     'Billing',        'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000002', 'lock plain', 'dining',           'Dining',         'P3', 'staff');
select test.expect('allegations carry the sticky flag; the ordinary case does not',
  (select count(*) from public.cases where title like 'lock %' and is_allegation = (title <> 'lock plain')), 4);

-- Superuser (this session), through a normal UPDATE.
select test.expect_error('superuser: category alone (allegation -> general) is refused',
  $$update public.cases set category = 'general' where title = 'lock alf'$$,
  'Case #% is an allegation of abuse, neglect, exploitation or mistreatment: it stays one');
select test.expect_error('superuser: category + priority (-> general, P3) is refused',
  $$update public.cases set category = 'general', priority = 'P3' where title = 'lock alf'$$, '%it stays one');
select test.expect_error('superuser: category + department (-> billing, Business Office) is refused',
  $$update public.cases set category = 'billing', department = 'Business Office' where title = 'lock alf'$$, '%it stays one');
select test.expect_error('superuser: category + priority + department (-> billing, P4, Business Office) is refused',
  $$update public.cases set category = 'billing', priority = 'P4', department = 'Business Office' where title = 'lock alf'$$, '%it stays one');
select test.expect_error('superuser: a hospice allegation to billing / Billing is refused',
  $$update public.cases set category = 'billing', department = 'Billing' where title = 'lock hosp'$$, '%it stays one');
select test.expect_error('superuser: priority alone (-> P4) is refused',
  $$update public.cases set priority = 'P4' where title = 'lock snf'$$, '%it stays P1');
select test.expect_error('superuser: department alone (-> Business Office) is refused',
  $$update public.cases set department = 'Business Office' where title = 'lock snf'$$, '%never route to Business Office');
select test.expect_error('superuser: taking it off the grievance log is refused',
  $$update public.cases set is_grievance = false where title = 'lock snf'$$, '%cannot be un-marked');
update public.cases set is_allegation = false where title = 'lock alf';
select test.expect('superuser: the flag cannot be cleared', (select is_allegation::int from public.cases where title = 'lock alf'), 1);
select test.expect_error('...and "clearing" it in the same statement does not let a recategorisation through',
  $$update public.cases set is_allegation = false, category = 'general', priority = 'P4' where title = 'lock alf'$$, '%it stays one');
select test.expect_error('superuser skipping triggers (replica mode): the check constraint still refuses it',
  $sql$do $do$ begin
      set local session_replication_role = replica;
      update public.cases set category = 'general', priority = 'P4' where title = 'lock alf';
    end $do$$sql$, '%cases_allegation_sticky%');
-- Replica mode, one field at a time: the check refuses each.
select test.expect_error('replica mode: clearing the flag alone is refused (check constraint)',
  $sql$do $do$ begin set local session_replication_role = replica;
      update public.cases set is_allegation = false where title = 'lock alf'; end $do$$sql$, '%cases_allegation_sticky%');
select test.expect_error('replica mode: the category alone is refused',
  $sql$do $do$ begin set local session_replication_role = replica;
      update public.cases set category = 'billing' where title = 'lock alf'; end $do$$sql$, '%cases_allegation_sticky%');
select test.expect_error('replica mode: the priority alone is refused',
  $sql$do $do$ begin set local session_replication_role = replica;
      update public.cases set priority = 'P3' where title = 'lock alf'; end $do$$sql$, '%cases_allegation_sticky%');
select test.expect_error('replica mode: taking it off the grievance log alone is refused',
  $sql$do $do$ begin set local session_replication_role = replica;
      update public.cases set is_grievance = false where title = 'lock alf'; end $do$$sql$, '%cases_allegation_sticky%');
select test.expect_error('replica mode: an ordinary case cannot carry the flag either',
  $sql$do $do$ begin set local session_replication_role = replica;
      update public.cases set is_allegation = true, priority = 'P1', is_grievance = true where title = 'lock plain'; end $do$$sql$,
  '%cases_allegation_sticky%');
-- The limit, pinned: a check sees only the new row, so with triggers off these go through (each attempt is rolled
-- back by the "went through" error). SPEC section 3 and the README say this is outside what the database enforces.
select test.expect_error('replica mode (limit): flag + category + priority + grievance + department in one statement',
  $sql$do $do$ begin set local session_replication_role = replica;
      update public.cases set is_allegation = false, category = 'billing', priority = 'P4', is_grievance = false,
                              department = 'Business Office' where title = 'lock alf';
      raise exception 'went through'; end $do$$sql$, 'went through');
select test.expect_error('replica mode (limit): a department move alone (the check cannot see the pack)',
  $sql$do $do$ begin set local session_replication_role = replica;
      update public.cases set department = 'Business Office' where title = 'lock alf';
      raise exception 'went through'; end $do$$sql$, 'went through');
select test.expect_error('replica mode (limit): deleting the timeline, the grievance record and the case',
  $sql$do $do$ begin set local session_replication_role = replica;
      delete from public.case_events where case_id = (select id from public.cases where title = 'lock alf');
      delete from public.grievances where case_id = (select id from public.cases where title = 'lock alf');
      delete from public.cases where title = 'lock alf';
      raise exception 'went through'; end $do$$sql$, 'went through');
set local session_replication_role = origin;
select test.expect_text('...each of those was rolled back: still the same allegation',
  (select category || ':' || priority::text || ':' || is_grievance::text || ':' || department || ':' || is_allegation::text
     from public.cases where title = 'lock alf'), 'abuse_allegation:P1:true:Administration:true');
-- Allowed: moving between allegation categories, and ordinary edits.
update public.cases set category = 'mistreatment' where title = 'lock alf';
update public.cases set status = 'in_progress', description = 'Statements being taken.' where title = 'lock alf';
select test.expect_text('abuse -> mistreatment is allowed; still a flagged, sensitive P1 grievance in Administration',
  (select category || ':' || priority::text || ':' || is_grievance::text || ':' || department || ':' || is_allegation::text || ':' || sensitive_reason
     from public.cases where title = 'lock alf'), 'mistreatment:P1:true:Administration:true:allegation');
-- Nobody can set the flag on an ordinary case either (server-maintained).
update public.cases set is_allegation = true where title = 'lock plain';
select test.expect_text('the flag is not writable on an ordinary case',
  (select is_allegation::text || ':' || priority::text || ':' || department from public.cases where title = 'lock plain'), 'false:P3:Dining');

-- The ALF clinical lead (sees Administration cases), signed in.
select test.login('a0000000-0000-4000-8000-00000000000b');
select test.expect('clinical lead sees the ALF allegation', (select count(*) from public.cases where title = 'lock alf'), 1);
select test.expect_error('clinical lead: category alone is refused',
  $$update public.cases set category = 'general' where title = 'lock alf'$$, '%it stays one');
select test.expect_error('clinical lead: category + priority (-> general, P3) is refused',
  $$update public.cases set category = 'general', priority = 'P3' where title = 'lock alf'$$, '%it stays one');
select test.expect_error('clinical lead: category + department + priority (-> billing, Business Office, P4) is refused',
  $$update public.cases set category = 'billing', department = 'Business Office', priority = 'P4' where title = 'lock alf'$$, '%it stays one');
select test.expect_error('clinical lead: priority alone is refused',
  $$update public.cases set priority = 'P3' where title = 'lock alf'$$, '%it stays P1');
select test.expect_error('clinical lead: department alone is refused',
  $$update public.cases set department = 'Wellness' where title = 'lock alf'$$, '%never route to Wellness');

-- The service role (edge functions).
select test.login(null, 'service_role');
select test.expect_error('service role: category alone is refused',
  $$update public.cases set category = 'general' where title = 'lock snf'$$, '%it stays one');
select test.expect_error('service role: category + priority is refused',
  $$update public.cases set category = 'complaint', priority = 'P4' where title = 'lock snf'$$, '%it stays one');
select test.expect_error('service role: category + department is refused',
  $$update public.cases set category = 'billing', department = 'Business Office' where title = 'lock snf'$$, '%it stays one');
select test.expect_error('service role: priority alone is refused',
  $$update public.cases set priority = 'P2' where title = 'lock snf'$$, '%it stays P1');

-- The owner, signed in.
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('owner: category alone is refused',
  $$update public.cases set category = 'general' where title = 'lock hosp'$$, '%it stays one');
select test.expect_error('the resolve gate still holds after the refused attempts',
  $$update public.cases set status = 'resolved' where title = 'lock hosp'$$, 'Case #% is an allegation: write the investigation summary%');
reset role;
select test.expect_text('after every attempt: unchanged',
  (select string_agg(title || '=' || category || '/' || priority::text || '/' || department || '/' || is_grievance::text || '/' || is_allegation::text, ', ' order by title)
     from public.cases where title like 'lock %' and title <> 'lock plain'),
  'lock alf=mistreatment/P1/Administration/true/true, lock hosp=exploitation/P1/Administration/true/true, '
  || 'lock snf=neglect/P1/Administration/true/true');

-- Resolved (with the written record) it still cannot be recategorised, lowered or moved; reopened it is the same allegation.
update public.grievances set investigation = 'Statements from both shifts; camera footage reviewed.',
       decision = 'Not substantiated; state agency informed of the outcome.'
 where case_id = (select id from public.cases where title = 'lock snf');
update public.cases set status = 'resolved' where title = 'lock snf';
select test.expect_error('resolved allegation: category is refused',
  $$update public.cases set category = 'general' where title = 'lock snf'$$, '%it stays one');
select test.expect_error('resolved allegation: priority is refused',
  $$update public.cases set priority = 'P4' where title = 'lock snf'$$, '%it stays P1');
select test.expect_error('resolved allegation: department is refused',
  $$update public.cases set department = 'Business Office' where title = 'lock snf'$$, '%never route to Business Office');
select test.expect_error('resolved allegation: reopen + recategorise in one statement is refused',
  $$update public.cases set status = 'in_progress', category = 'general', priority = 'P4' where title = 'lock snf'$$, '%it stays one');
update public.cases set status = 'in_progress' where title = 'lock snf';
select test.expect_text('reopened: still a P1 grievance allegation in Administration',
  (select status::text || ':' || category || ':' || priority::text || ':' || department || ':' || is_allegation::text from public.cases where title = 'lock snf'),
  'in_progress:neglect:P1:Administration:true');
rollback;

\echo '--- 0004: an allegation row from before 0004 (not P1, wrong department, no flag) is fixed by the backfill update'
begin;
-- Same order as the migration: the old row exists before the check constraint, the backfill fixes it, and only
-- then is the constraint added (and it must validate).
select pg_get_constraintdef(oid) as sticky_def from pg_constraint
 where conrelid = 'public.cases'::regclass and conname = 'cases_allegation_sticky' \gset
alter table public.cases drop constraint cases_allegation_sticky;
set local session_replication_role = replica;   -- write the old shape without the 0004 triggers
insert into public.cases (org_id, facility_id, title, category, department, priority, source, sla_due_at) values
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'legacy alf', 'abuse_allegation',
   'Business Office', 'P3', 'staff', now() + interval '24 hours');
set local session_replication_role = origin;
update public.cases set category = category where title = 'legacy alf';   -- what 0004 section 7 runs
alter table public.cases add constraint cases_allegation_sticky :sticky_def;
select test.expect('the check constraint validates after the backfill',
  (select count(*) from pg_constraint where conrelid = 'public.cases'::regclass and conname = 'cases_allegation_sticky' and convalidated), 1);
select test.expect_text('legacy allegation -> flagged, sensitive P1 grievance in Administration',
  (select priority::text || ':' || is_grievance::text || ':' || department || ':' || is_allegation::text || ':' || sensitive_reason
     from public.cases where title = 'legacy alf'), 'P1:true:Administration:true:allegation');
select test.expect_error('...and from then on it is locked',
  $$update public.cases set category = 'billing', priority = 'P4', department = 'Business Office' where title = 'legacy alf'$$, '%it stays one');
rollback;

\echo '--- 0004: a family report of abuse is never rejected'
begin; select test.login('a0000000-0000-4000-8000-000000000007');
with i as (insert into public.cases (facility_id, contact_id, title, category, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Rough handling at bath time', 'abuse_allegation',
            'Business Office', 'P3', 'family') returning 1)
  select test.expect('family files an allegation from the app', (select count(*) from i), 1);
select test.login(null, 'service_role');
select test.expect('...it is a P1 grievance in Administration',
  (select count(*) from public.cases where title = 'Rough handling at bath time' and priority = 'P1' and is_grievance and department = 'Administration'), 1);
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('a family still cannot open other P1s',
  $$insert into public.cases (facility_id, contact_id, title, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x', 'Nursing', 'P1', 'family')$$,
  '%row-level security%');
rollback;

-- ============================================================================ 4. records are kept
\echo '--- 0004: grievance and allegation records are never deleted, by any role in normal operation'
begin;
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000002', 'keep alleg',    'abuse_allegation', 'Administration', 'P1', 'ai'),
  ('20000000-0000-4000-8000-000000000001', 'keep griev',    'complaint',        'Nursing',        'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'keep resolved', 'neglect',          'Nursing',        'P2', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'keep plain',    'housekeeping',     'Housekeeping',   'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'keep plain 2',  'dining',           'Dietary',        'P4', 'staff');
update public.cases set is_grievance = true where title = 'keep griev';
update public.grievances set investigation = 'Statements from both shifts; care plan reviewed.', decision = 'Not substantiated; family told in writing.'
 where case_id = (select id from public.cases where title = 'keep resolved');
update public.cases set status = 'resolved' where title = 'keep resolved';
-- A grievance record written by hand on a case not marked as one (any grievance record is kept).
insert into public.grievances (case_id, complainant, issue)
  select id, 'Front desk', 'Laundry went missing twice' from public.cases where title = 'keep plain 2';

-- Superuser (this session), normal operation.
select test.expect_error('superuser: an open allegation cannot be deleted',
  $$delete from public.cases where title = 'keep alleg'$$,
  'Case #% is an allegation of abuse, neglect, exploitation or mistreatment: it is kept and cannot be deleted');
select test.expect_error('superuser: nor a grievance',
  $$delete from public.cases where title = 'keep griev'$$, 'Case #% is a grievance: it is kept and cannot be deleted');
select test.expect_error('superuser: nor a resolved allegation',
  $$delete from public.cases where title = 'keep resolved'$$, '%is an allegation%it is kept and cannot be deleted');
select test.expect_error('superuser: a grievance record cannot be deleted (case left marked, round-3 attack)',
  $$delete from public.grievances where case_id = (select id from public.cases where title = 'keep griev')$$,
  'The grievance record of case #% is kept and cannot be deleted');
select test.expect_error('superuser: nor a resolved allegation''s record',
  $$delete from public.grievances where case_id = (select id from public.cases where title = 'keep resolved')$$, 'The grievance record of case #%');
select test.expect_error('superuser: nor a record on a case not marked as a grievance',
  $$delete from public.grievances where case_id = (select id from public.cases where title = 'keep plain 2')$$, 'The grievance record of case #%');
select test.expect_error('superuser: an allegation''s timeline cannot be deleted',
  $$delete from public.case_events where case_id = (select id from public.cases where title = 'keep alleg')$$,
  'Case #% is a grievance or an allegation: its timeline is kept and cannot be deleted');
select test.expect_error('superuser: timeline, record and case in one transaction (round-3 attack)',
  $q$do $d$ begin
      delete from public.case_events where case_id = (select id from public.cases where title = 'keep alleg');
      delete from public.grievances where case_id = (select id from public.cases where title = 'keep alleg');
      delete from public.cases where title = 'keep alleg';
    end $d$$q$, '%is kept and cannot be deleted');
select test.expect_error('superuser: truncating grievances is refused', $$truncate public.grievances$$,
  'public.grievances cannot be truncated: it holds grievance and allegation records');
select test.expect_error('superuser: truncating cases (cascade) is refused',
  $q$do $d$ begin set local client_min_messages = warning; truncate public.cases cascade; end $d$$q$, '%cannot be truncated%');
select test.expect_error('superuser: truncating case_events is refused', $$truncate public.case_events$$, '%cannot be truncated%');
select test.expect_error('superuser: naming the org in evenline.erase_org alone opens nothing (no erase audit row)',
  $q$do $d$ begin
      perform set_config('evenline.erase_org', '10000000-0000-4000-8000-000000000001', true);
      delete from public.grievances where case_id = (select id from public.cases where title = 'keep griev');
    end $d$$q$, 'The grievance record of case #%');

-- The service role (edge functions; bypasses RLS).
select test.login(null, 'service_role');
select test.expect_error('service role: an open allegation cannot be deleted',
  $$delete from public.cases where title = 'keep alleg'$$, '%is an allegation%it is kept and cannot be deleted');
select test.expect_error('service role: nor a grievance', $$delete from public.cases where title = 'keep griev'$$, 'Case #% is a grievance: it is kept%');
select test.expect_error('service role: a grievance record cannot be deleted (round-3 attack)',
  $$delete from public.grievances where case_id = (select id from public.cases where title = 'keep griev')$$, 'The grievance record of case #%');
select test.expect_error('service role: nor a timeline',
  $$delete from public.case_events where case_id = (select id from public.cases where title = 'keep resolved')$$, '%its timeline is kept%');
select test.expect_error('service role: timeline, record and case in one transaction (round-3 attack)',
  $q$do $d$ begin
      delete from public.case_events where case_id = (select id from public.cases where title = 'keep alleg');
      delete from public.grievances where case_id = (select id from public.cases where title = 'keep alleg');
      delete from public.cases where title = 'keep alleg';
    end $d$$q$, '%is kept and cannot be deleted');
select test.expect_error('service role: setting evenline.erase_org and writing an erase audit row does not open it',
  $q$do $d$ begin
      perform set_config('evenline.erase_org', '10000000-0000-4000-8000-000000000001', true);
      insert into public.audit_log (org_id, actor, action, entity, entity_id)
        values ('10000000-0000-4000-8000-000000000001', 'svc:test', 'erase', 'orgs', '10000000-0000-4000-8000-000000000001');
      delete from public.grievances where case_id = (select id from public.cases where title = 'keep griev');
    end $d$$q$, 'The grievance record of case #%');
select test.expect_error('service role: cannot run erase_org_records',
  $$select public.erase_org_records('10000000-0000-4000-8000-000000000001')$$, 'permission denied for function erase_org_records');
select test.expect_error('service role: cannot truncate', $$truncate public.grievances$$, 'permission denied%');
-- Allowed: an ordinary case (no app path does this) goes, timeline first.
with d as (delete from public.case_events where case_id = (select id from public.cases where title = 'keep plain') returning 1)
  select test.expect('service role: an ordinary case''s timeline can be deleted', ((select count(*) from d) > 0)::int, 1);
with d as (delete from public.cases where title = 'keep plain' returning 1)
  select test.expect('...and then the ordinary case', (select count(*) from d), 1);

-- Signed-in owner and admin: no delete policy, so nothing goes (and no function either).
select test.login('a0000000-0000-4000-8000-000000000001');
with d as (delete from public.cases where title like 'keep %' returning 1)
  select test.expect('owner: deleting cases removes nothing', (select count(*) from d), 0);
with d as (delete from public.grievances returning 1) select test.expect('owner: deleting grievance records removes nothing', (select count(*) from d), 0);
with d as (delete from public.case_events returning 1) select test.expect('owner: deleting timelines removes nothing', (select count(*) from d), 0);
select test.expect_error('owner: cannot run erase_org_records',
  $$select public.erase_org_records('10000000-0000-4000-8000-000000000001')$$, 'permission denied for function erase_org_records');
select test.expect_error('owner: cannot truncate', $$truncate public.grievances$$, 'permission denied%');
select test.login('a0000000-0000-4000-8000-000000000002');
with d as (delete from public.cases where title like 'keep %' returning 1)
  select test.expect('admin: deleting cases removes nothing', (select count(*) from d), 0);
with d as (delete from public.grievances returning 1) select test.expect('admin: deleting grievance records removes nothing', (select count(*) from d), 0);
with d as (delete from public.case_events returning 1) select test.expect('admin: deleting timelines removes nothing', (select count(*) from d), 0);
select test.expect_error('admin: cannot run erase_org_records',
  $$select public.erase_org_records('10000000-0000-4000-8000-000000000001')$$, 'permission denied for function erase_org_records');
reset role;
select test.expect('after every attempt: the four kept cases are there',
  (select count(*) from public.cases where title in ('keep alleg', 'keep griev', 'keep resolved', 'keep plain 2')), 4);
select test.expect('...with their four grievance records',
  (select count(*) from public.grievances g join public.cases c on c.id = g.case_id
    where c.title in ('keep alleg', 'keep griev', 'keep resolved', 'keep plain 2')), 4);
select test.expect('...and their timelines',
  (select count(distinct e.case_id) from public.case_events e join public.cases c on c.id = e.case_id
    where c.title in ('keep alleg', 'keep griev', 'keep resolved', 'keep plain 2')), 4);
select test.expect('the ordinary case is gone, and its delete is in the audit log',
  (select count(*) from public.audit_log where action = 'delete' and entity = 'cases'
     and entity_id not in (select id from public.cases)), 1);
rollback;

\echo '--- 0004: a resolved or closed grievance keeps its written investigation and decision'
begin;
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', 'rec alleg',  'neglect',      'Nursing',      'P2', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'rec closed', 'complaint',    'Dietary',      'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'rec plain',  'housekeeping', 'Housekeeping', 'P3', 'staff');
update public.cases set is_grievance = true where title = 'rec closed';
update public.grievances set investigation = 'Call-light log reviewed; night staff interviewed.',
       decision = 'Not substantiated; family told in writing.'
 where case_id = (select id from public.cases where title = 'rec alleg');
update public.cases set status = 'resolved' where title = 'rec alleg';
update public.grievances set complainant = 'Daughter of the resident', issue = 'Cold meals at dinner',
       investigation = 'Tray times checked for a week.', findings = 'Trays left the kitchen 25 minutes late on two nights.',
       decision = 'Second tray cart added; family told in writing.', decision_sent_at = now(), closed_at = now()
 where case_id = (select id from public.cases where title = 'rec closed');
update public.cases set status = 'resolved' where title = 'rec closed';
update public.cases set status = 'closed' where title = 'rec closed';
select test.expect_text('set-up: one resolved allegation, one closed grievance',
  (select string_agg(title || '=' || status::text, ', ' order by title) from public.cases where title in ('rec alleg', 'rec closed')),
  'rec alleg=resolved, rec closed=closed');

select test.expect_error('superuser: the investigation of a resolved allegation cannot be emptied',
  $$update public.grievances set investigation = null where case_id = (select id from public.cases where title = 'rec alleg')$$,
  'Case #%: the written investigation summary cannot be emptied');
select test.expect_error('superuser: nor the decision (spaces only)',
  $$update public.grievances set decision = '   ' where case_id = (select id from public.cases where title = 'rec alleg')$$, '%cannot be emptied');
select test.login(null, 'service_role');
select test.expect_error('service role: null investigation and decision (round-3 attack)',
  $$update public.grievances set investigation = null, decision = null where case_id = (select id from public.cases where title = 'rec alleg')$$,
  '%cannot be emptied');
select test.expect_error('service role: a tab is blank too',
  $$update public.grievances set decision = E'\t' where case_id = (select id from public.cases where title = 'rec alleg')$$, '%cannot be emptied');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('owner: empty strings (round-3 attack)',
  $$update public.grievances set investigation = '', decision = '' where case_id = (select id from public.cases where title = 'rec alleg')$$,
  '%cannot be emptied');
select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect_error('admin: a closed grievance''s investigation cannot be emptied either',
  $$update public.grievances set investigation = ' ' where case_id = (select id from public.cases where title = 'rec closed')$$,
  'Case #%: the written investigation summary cannot be emptied');
select test.expect_error('admin: a closed case''s grievance record stays closed',
  $$update public.grievances set closed_at = null where case_id = (select id from public.cases where title = 'rec closed')$$,
  'Case #% is closed: its grievance record stays closed');
select test.expect_error('admin: a grievance record cannot move to another case',
  $$update public.grievances set case_id = (select id from public.cases where title = 'rec plain')
     where case_id = (select id from public.cases where title = 'rec closed')$$, 'A grievance record stays with its case');
-- Allowed: correcting the wording of a resolved record (audited).
update public.grievances set investigation = 'Call-light log reviewed for 14 nights; night staff and the charge nurse interviewed.'
 where case_id = (select id from public.cases where title = 'rec alleg');
select test.expect_text('admin: the wording of a resolved record can be corrected',
  (select left(investigation, 30) from public.grievances where case_id = (select id from public.cases where title = 'rec alleg')),
  'Call-light log reviewed for 14');
reset role;
select test.expect('...and the audit log records each write of the investigation (first draft, correction)',
  (select count(*) from public.audit_log where entity = 'grievances' and action = 'update' and detail -> 'changed' ? 'investigation'
      and entity_id = (select id from public.cases where title = 'rec alleg')), 2);
-- Reopened, the record stays written (0005): it can be reworded, not emptied, and resolved again.
update public.cases set status = 'in_progress' where title = 'rec alleg';
select test.expect_error('reopened: the decision still cannot be emptied (round-4 attack: reopen, then empty)',
  $$update public.grievances set decision = null where case_id = (select id from public.cases where title = 'rec alleg')$$,
  'Case #%: the written decision cannot be emptied');
update public.grievances set decision = 'Not substantiated after the second review; family told in writing.'
 where case_id = (select id from public.cases where title = 'rec alleg');
update public.cases set status = 'resolved' where title = 'rec alleg';
select test.expect_text('reopened, reworded and resolved again', (select status::text from public.cases where title = 'rec alleg'), 'resolved');
-- A field that was never written can still be drafted blank while the case is open.
update public.grievances set findings = '' where case_id = (select id from public.cases where title = 'rec alleg');
select test.expect('open grievances can still be drafted with empty fields',
  (select count(*) from public.grievances where case_id = (select id from public.cases where title = 'rec alleg') and findings = ''), 1);
rollback;

-- ============================================================================ 5. outbound review guard on update
\echo '--- 0004: a logged message cannot be turned into a review request afterwards'
begin;
insert into public.cases (facility_id, contact_id, title, category, department, priority, status, source) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'ob p1',     'medical_emergency', 'Nursing',      'P1', 'new',      'ai'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'ob normal', 'housekeeping',      'Housekeeping', 'P3', 'resolved', 'staff');
select test.login('a0000000-0000-4000-8000-000000000001');
select public.rate_case((select id from public.cases where title = 'ob normal'), 4);
select test.login(null, 'service_role');
insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body)
  select facility_id, 'sms', '+16155550141', 'broadcast', 'cases', id, 'Dinner is at 5 tonight.' from public.cases where title = 'ob p1';
select test.expect_error('service role: a broadcast row cannot become a review request for a P1 case (round-3 attack)',
  $$update public.outbound_messages set purpose = 'review_request' where body = 'Dinner is at 5 tonight.'$$,
  'Review request refused for case #%: it is a severity 5 (Emergency) case');
insert into public.outbound_messages (facility_id, channel, to_address, contact_id, purpose, related_entity, related_id, body)
  select facility_id, 'sms', '+16155550141', contact_id, 'review_request', 'cases', id, 'Would you share an honest review?'
  from public.cases where title = 'ob normal';
select test.expect_error('service role: a logged review request cannot be pointed at a P1 case',
  $$update public.outbound_messages set related_id = (select id from public.cases where title = 'ob p1') where purpose = 'review_request'$$,
  'Review request refused for case #%: it is a severity 5 (Emergency)%');
select test.expect_error('...nor stop naming its case',
  $$update public.outbound_messages set related_entity = null where purpose = 'review_request'$$, 'A review request must name the rated case%');
-- Delivery bookkeeping does not re-run the guard, even after the case is flagged sensitive.
update public.outbound_messages set status = 'sent', provider_id = 'SM-test-0001' where purpose = 'review_request';
reset role;
update public.cases set sensitive = true, sensitive_note = 'Family asked us to stop all follow-up messages.',
                        sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000002' where title = 'ob normal';
select test.login(null, 'service_role');
update public.outbound_messages set status = 'delivered' where purpose = 'review_request';
select test.expect_text('delivery status updates still go through', (select status::text from public.outbound_messages where purpose = 'review_request'), 'delivered');
select test.expect_error('...but the text of a review request for a now-sensitive case cannot change',
  $$update public.outbound_messages set body = 'Please rate us again' where purpose = 'review_request'$$, '%flagged sensitive');
rollback;

-- ============================================================================ 6. contract-end erasure
\echo '--- 0004: contract-end erasure (erase_org_records): database owner only, org named first, audited'
begin;
-- A second, fictional org with one building and an allegation, to show erasure stays inside its org.
insert into public.orgs (id, name, plan, settings) values
  ('10000000-0000-4000-8000-0000000000e1', 'Erase Test Org (fictional)', 'line', '{"support_email": "help@erase-test.example.com"}');
insert into public.facilities (id, org_id, name, care_type, timezone, settings) values
  ('20000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000e1', 'Erase Test House', 'alf', 'America/Chicago',
   '{"business_hours": {"start": "08:00", "end": "20:00"}}');
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-0000000000e1', 'erase alleg', 'abuse_allegation', 'Administration', 'P1', 'ai');

select test.expect_error('superuser: erase_org_records without naming the org first is refused',
  $$select public.erase_org_records('10000000-0000-4000-8000-0000000000e1')$$, 'Erasing org % needs "set local evenline.erase_org = %');
select test.expect_error('superuser: naming a different org is refused',
  $q$do $d$ begin
      perform set_config('evenline.erase_org', '10000000-0000-4000-8000-000000000001', true);
      perform public.erase_org_records('10000000-0000-4000-8000-0000000000e1');
    end $d$$q$, 'Erasing org % needs%');
select test.expect_error('an unknown org is refused', $$select public.erase_org_records('10000000-0000-4000-8000-0000000000ff')$$, 'org % not found');

select set_config('evenline.erase_org', '10000000-0000-4000-8000-0000000000e1', true);
select test.expect('erasing the second org deletes its one case', (public.erase_org_records('10000000-0000-4000-8000-0000000000e1') ->> 'cases')::bigint, 1);
select test.expect('...nothing of its cases, grievance records or timelines is left',
  (select count(*) from public.cases where org_id = '10000000-0000-4000-8000-0000000000e1')
  + (select count(*) from public.grievances where org_id = '10000000-0000-4000-8000-0000000000e1')
  + (select count(*) from public.case_events where org_id = '10000000-0000-4000-8000-0000000000e1'), 0);
select test.expect('...its org and facility rows stay (the audit log refers to them), settings emptied',
  (select count(*) from public.facilities where org_id = '10000000-0000-4000-8000-0000000000e1' and settings = '{}')
  + (select count(*) from public.orgs where id = '10000000-0000-4000-8000-0000000000e1' and settings = '{}'), 2);
select test.expect('...two erase rows in the audit log (start; done with the counts)',
  (select count(*) from public.audit_log where entity = 'orgs' and entity_id = '10000000-0000-4000-8000-0000000000e1' and action = 'erase'), 2);
select test.expect('...the setting is cleared afterwards',
  (coalesce(current_setting('evenline.erase_org', true), '') = '')::int, 1);
select test.expect('...and the demo org is untouched',
  ((select count(*) from public.cases where org_id = '10000000-0000-4000-8000-000000000001') >= 4)::int, 1);
select test.expect_error('after the erasure the guards are back: a demo grievance record cannot be deleted',
  $$delete from public.grievances where case_id = '60000000-0000-4000-8000-000000000003'$$, 'The grievance record of case #%');

-- The full set, on the demo org (rolled back): every table that can hold personal details is emptied for it.
select count(*) as audit_before from public.audit_log where org_id = '10000000-0000-4000-8000-000000000001' \gset
select set_config('evenline.erase_org', '10000000-0000-4000-8000-000000000001', true);
select public.erase_org_records('10000000-0000-4000-8000-000000000001') is not null as erased \gset
select test.expect('demo org erased: no rows left in any of its record tables',
  (select sum(n) from (
     select count(*) as n from public.messages where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.conversations where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.cases where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.case_events where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.grievances where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.reviews where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.contacts where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.residents where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.leads where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.tours where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.referral_partners where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.call_offs where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.broadcasts where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.knowledge where org_id = '10000000-0000-4000-8000-000000000001'
     union all select count(*) from public.members where org_id = '10000000-0000-4000-8000-000000000001') x)::bigint, 0);
select test.expect('...its seven buildings stay, settings emptied',
  (select count(*) from public.facilities where org_id = '10000000-0000-4000-8000-000000000001' and settings = '{}'), 7);
select test.expect('...the audit log only grew (append-only, no PHI)',
  ((select count(*) from public.audit_log where org_id = '10000000-0000-4000-8000-000000000001') > :audit_before)::int, 1);
select test.expect('...and the second org''s erase rows are still there',
  (select count(*) from public.audit_log where entity_id = '10000000-0000-4000-8000-0000000000e1' and action = 'erase'), 2);
rollback;

\echo 'ALL TESTS PASSED'
