-- Ratings 1-10, "Was it taken care of?", reopen and service recovery, session asks, the review link, who may answer
-- an ask (record_rating fails closed), flagging a case sensitive by hand (manager + written reason) and the
-- never-asked report (SPEC 3.3, 3.4; migration 0010). Runs after 10-60. Each block rolls back.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

\echo '--- 0010: seed and scale'
select test.expect('seed case 4 rated 10 and taken care of',
  (select (satisfaction = 10 and taken_care_of)::int from public.cases where id = '60000000-0000-4000-8000-000000000004'), 1);
select test.expect('...recorded as an answered case rating', (select count(*) from public.service_ratings
  where case_id = '60000000-0000-4000-8000-000000000004' and score = 10 and taken_care_of and answered_at is not null and not needs_alert), 1);
select test.expect('seed: the juniper 4 / No reopened its case with a service-recovery call',
  (select count(*) from public.cases c
     join public.service_ratings r on r.case_id = c.id and r.score = 4 and r.taken_care_of = false and r.needs_alert and r.reopened_case_id = c.id
     join public.case_tasks t on t.case_id = c.id and t.kind = 'service_recovery_call'
    where c.id = '60000000-0000-4000-8000-000000000006' and c.status = 'in_progress' and c.reopen_count = 1 and c.reopened_at is not null), 1);
select test.expect('seed: one session ask still unanswered', (select count(*) from public.service_ratings where kind = 'session' and answered_at is null), 1);
select test.expect('low_rating_max() = 6', public.low_rating_max(), 6);
select test.expect_error('satisfaction is 1-10 now',
  $$update public.cases set satisfaction = 11 where id = '60000000-0000-4000-8000-000000000004'$$, '%cases_satisfaction_check%');

\echo '--- 0010: rate_case'
begin; select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('rating 11 refused', $$select public.rate_case('60000000-0000-4000-8000-000000000005', 11)$$, 'rating must be 1 to 10');
select test.expect_error('rating 0 refused', $$select public.rate_case('60000000-0000-4000-8000-000000000005', 0)$$, 'rating must be 1 to 10');
select test.expect_text('rate_case(case, 7, true) is complete with the review link',
  (select (r ->> 'complete') || ' ' || (r ->> 'needs_alert') || ' ' || (r ->> 'invite_url')
     from (select public.rate_case('60000000-0000-4000-8000-000000000005', 7, true) as r) x),
  'true false https://reviews.example.com/northbrook-cedar-glen');
select test.expect('...stores 7', (select satisfaction from public.cases where id = '60000000-0000-4000-8000-000000000005'), 7);
select test.expect('...and a second service_ratings row (the first ask was answered)',
  (select count(*) from public.service_ratings where case_id = '60000000-0000-4000-8000-000000000005'), 2);
select test.expect('the family member sees only their own ratings', (select count(*) from public.service_ratings), 2);
select test.expect_error('family cannot write ratings directly',
  $$update public.service_ratings set score = 1$$, 'permission denied%');
reset role;
select test.expect('...and a rating the family gives in the app is theirs (channel app, no entered_by)',
  (select count(*) from public.service_ratings where case_id = '60000000-0000-4000-8000-000000000005' and score = 7
      and channel = 'app' and entered_by is null), 1);
rollback;

begin; select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect_text('an administrator enters a rating the family gave by phone',
  (select public.rate_case('60000000-0000-4000-8000-000000000005', 9, true) ->> 'complete'), 'true');
reset role;
select test.expect('...marked as entered by that administrator, not given by the family in the app',
  (select count(*) from public.service_ratings where case_id = '60000000-0000-4000-8000-000000000005' and score = 9
      and entered_by = 'a0000000-0000-4000-8000-000000000002' and channel = 'voice'), 1);
rollback;

begin;
update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000001';
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_text('rate_case(case, 4, false) needs an alert',
  (select public.rate_case('60000000-0000-4000-8000-000000000001', 4, false) ->> 'needs_alert'), 'true');
reset role;
select test.expect('...reopens the resolved case (in progress, reopen_count 1, fresh 2 h clock)',
  (select (status = 'in_progress' and reopen_count = 1 and reopened_at is not null and resolved_at is null and taken_care_of = false
           and satisfaction = 4 and abs(extract(epoch from sla_due_at - (now() + interval '2 hours'))) < 2)::int
     from public.cases where id = '60000000-0000-4000-8000-000000000001'), 1);
select test.expect('...with a service-recovery call due in 4 hours',
  (select count(*) from public.case_tasks where case_id = '60000000-0000-4000-8000-000000000001' and kind = 'service_recovery_call'
      and abs(extract(epoch from due_at - (now() + interval '4 hours'))) < 2), 1);
select test.expect('...a family-visible "reopened" event',
  (select count(*) from public.case_events where case_id = '60000000-0000-4000-8000-000000000001' and kind = 'reopened' and visible_to_family), 1);
select test.expect('...and the rating row needs an alert', (select count(*) from public.service_ratings
  where case_id = '60000000-0000-4000-8000-000000000001' and needs_alert and alerted_at is null), 1);
rollback;

begin;
update public.cases set status = 'closed' where id = '60000000-0000-4000-8000-000000000005';
select test.login('a0000000-0000-4000-8000-000000000007');
select public.rate_case('60000000-0000-4000-8000-000000000005', 5, false);
reset role;
select test.expect('a closed case with taken false stays closed and gets a follow-up case',
  (select count(*) from public.cases f join public.cases c on c.id = f.follow_up_of
    where c.id = '60000000-0000-4000-8000-000000000005' and c.status = 'closed' and f.status = 'new' and f.priority = 'P3'
      and f.category = 'service_recovery' and f.department = 'Administration' and f.source = 'system'
      and f.contact_id = c.contact_id and f.title like 'Not taken care of: case #%'), 1);
select test.expect('...linked from the rating', (select count(*) from public.service_ratings r join public.cases f on f.id = r.reopened_case_id
  where r.case_id = '60000000-0000-4000-8000-000000000005' and f.follow_up_of = r.case_id), 1);
rollback;

begin; select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('a signed-in user cannot set follow_up_of / reopen bookkeeping on insert',
  $q$do $x$ begin
      insert into public.cases (facility_id, title, department, priority, source, follow_up_of, reopen_count, taken_care_of)
      values ('20000000-0000-4000-8000-000000000001', 'forged follow-up', 'Nursing', 'P3', 'staff', '60000000-0000-4000-8000-000000000005', 3, false);
      if exists (select 1 from public.cases where title = 'forged follow-up' and (follow_up_of is not null or reopen_count <> 0 or taken_care_of is not null)) then
        raise exception 'forged';
      end if;
      raise exception 'clean';
    end $x$$q$, 'clean');
update public.cases set reopen_count = 5, reopened_at = now(), taken_care_of = false, satisfaction = 2
 where id = '60000000-0000-4000-8000-000000000004';
select test.expect('...nor on update', (select (reopen_count = 0 and reopened_at is null and taken_care_of and satisfaction = 10)::int
  from public.cases where id = '60000000-0000-4000-8000-000000000004'), 1);
select test.expect_error('reopen_case only from resolved',
  $$select public.reopen_case('60000000-0000-4000-8000-000000000002', 'test')$$, 'Only a resolved case can be reopened%');
select public.reopen_case('60000000-0000-4000-8000-000000000005', 'staff reopened');
select test.expect('staff can reopen a resolved case they can see',
  (select (status = 'in_progress' and reopen_count = 1)::int from public.cases where id = '60000000-0000-4000-8000-000000000005'), 1);
rollback;

\echo '--- 0010: grievances and allegations'
begin;
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('an open grievance is refused',
  $$select public.rate_case('60000000-0000-4000-8000-000000000003', 8, true)$$, '%it is a grievance');
select test.login('a0000000-0000-4000-8000-000000000003');
update public.grievances
   set complainant = 'Daughter (Nora Ellison)', issue = 'Long call-light waits on nights',
       investigation = 'Reviewed call-light logs and interviewed night staff.', findings = 'Staffing gap on two nights.',
       decision = 'Added a float CNA on nights; family informed in writing.', decision_sent_at = now()
 where case_id = '60000000-0000-4000-8000-000000000003';
update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000003';
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('...still refused while resolved but not closed',
  $$select public.rate_case('60000000-0000-4000-8000-000000000003', 8, true)$$, '%it is a grievance');
select test.login('a0000000-0000-4000-8000-000000000003');
update public.grievances set closed_at = now() where case_id = '60000000-0000-4000-8000-000000000003';
update public.cases set status = 'closed' where id = '60000000-0000-4000-8000-000000000003';
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_text('the same grievance, closed with its written decision, can be rated',
  (select public.rate_case('60000000-0000-4000-8000-000000000003', 8, true) ->> 'complete'), 'true');
reset role;
select test.expect('...stored', (select satisfaction from public.cases where id = '60000000-0000-4000-8000-000000000003'), 8);
rollback;

begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, title, category, department, priority, source)
values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'rating allegation', 'abuse_allegation', 'Administration', 'P1', 'ai');
update public.grievances
   set complainant = 'Family', issue = 'Allegation', investigation = 'Investigated and reported.', findings = 'Substantiated.',
       decision = 'Staff member removed; state notified.', decision_sent_at = now(), closed_at = now()
 where case_id = (select id from public.cases where title = 'rating allegation');
update public.cases set status = 'closed' where title = 'rating allegation';
select test.expect_error('an allegation is always refused, even closed with its decision',
  $$select public.open_rating_ask('20000000-0000-4000-8000-000000000001', null, 'case', (select id from public.cases where title = 'rating allegation'), null, 'sms')$$,
  '%it is an allegation%');
rollback;

\echo '--- 0010: asks and the cool-down'
begin; select test.login(null, 'service_role');
select test.expect_text('case asks ignore the cool-down',
  public.rating_ask_allowed('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'case')::text, 'true');
select test.expect_text('a session ask 2 h after the last one is refused (24 h cool-down)',
  public.rating_ask_allowed('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'session')::text, 'false');
select test.expect_text('...allowed 25 h later',
  public.rating_ask_allowed('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'session', now() + interval '25 hours')::text, 'true');
select test.expect_text('...the cool-down is per building',
  public.rating_ask_allowed('20000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', 'session')::text, 'true');
update public.facilities set settings = jsonb_set(settings, '{ratings}', '{"cooldown_hours": 0}') where id = '20000000-0000-4000-8000-000000000001';
select test.expect_text('cooldown_hours 0 allows every session ask',
  public.rating_ask_allowed('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'session')::text, 'true');
update public.facilities set settings = settings - 'ratings' where id = '20000000-0000-4000-8000-000000000001';
select test.expect_error('open_rating_ask refuses a session ask inside the cool-down',
  $$select public.open_rating_ask('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'session', null, null, 'sms')$$,
  '%cool-down%');
select test.expect_error('open_rating_ask refuses an unresolved case',
  $$select public.open_rating_ask('20000000-0000-4000-8000-000000000001', null, 'case', '60000000-0000-4000-8000-000000000001', null, 'sms')$$,
  '%not resolved yet');
select test.expect_text('record_rating takes partial answers: a score first',
  (select public.record_rating((select id from public.service_ratings where kind = 'session' and answered_at is null), 3, null) ->> 'complete'), 'false');
create temp table r61 on commit drop as
  select public.record_rating((select id from public.service_ratings where kind = 'session' and contact_id = '40000000-0000-4000-8000-000000000002'), null, false) as r;
select test.expect_text('...then the Yes/No completes it (with the same review link for every answer)',
  (select (r - 'reopened_case_id')::text from r61),
  '{"complete": true, "invite_url": "https://reviews.example.com/northbrook-cedar-glen", "needs_alert": true}');
select test.expect('...naming the new case', (select count(*) from r61 join public.cases c on c.id = (r ->> 'reopened_case_id')::uuid), 1);
select test.expect('a session "No" opens a P3 service-recovery case in Administration',
  (select count(*) from public.cases where title like 'Not taken care of: conversation on %' and priority = 'P3'
      and category = 'service_recovery' and department = 'Administration' and source = 'system'
      and contact_id = '40000000-0000-4000-8000-000000000002'), 1);
select test.expect('...and the rating needs an alert', (select count(*) from public.service_ratings
  where contact_id = '40000000-0000-4000-8000-000000000002' and needs_alert and answered_at is not null), 1);
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('open_rating_ask is for the service role',
  $$select public.open_rating_ask('20000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000003', 'session', null, null, 'sms')$$,
  'permission denied%');
select test.login('a0000000-0000-4000-8000-000000000008');
select test.expect_error('a family member cannot answer someone else''s ask',
  $$select public.record_rating((select id from public.service_ratings where case_id = '60000000-0000-4000-8000-000000000005'), 1, false)$$,
  'rating not found');
rollback;

\echo '--- 0010: record_rating fails closed (no role in the building = no answer)'
-- Luis's unanswered Cedar Glen session ask, given a low score by the line first: it needs an alert. The id is read
-- here, as the superuser, so a refusal below cannot come from RLS hiding the row from the caller.
begin;
select id as cedar_ask from public.service_ratings
 where kind = 'session' and answered_at is null and facility_id = '20000000-0000-4000-8000-000000000001' \gset
select test.login(null, 'service_role');
select test.expect_text('the line records a low score on the Cedar Glen ask (partial: no Yes/No yet)',
  (select public.record_rating(:'cedar_ask', 3, null) ->> 'needs_alert'), 'true');
select test.login('a0000000-0000-4000-8000-00000000000a');
select test.expect_error('an outsider with no membership cannot answer it (it used to write 10 / Yes and clear the alert)',
  format('select public.record_rating(%L, 10, true)', :'cedar_ask'), 'rating not found');
select test.login('a0000000-0000-4000-8000-000000000009');
select test.expect_error('a family member of another building (Ruth, Juniper House) cannot answer a Cedar Glen ask',
  format('select public.record_rating(%L, 10, true)', :'cedar_ask'), 'rating not found');
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('a family member of the same building whose contact was not asked (Nora) cannot either',
  format('select public.record_rating(%L, 10, true)', :'cedar_ask'), 'rating not found');
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('nor can staff (a rating the family gave by phone goes through rate_case)',
  format('select public.record_rating(%L, 10, true)', :'cedar_ask'), 'rating not found');
reset role;
select test.expect('...the rating is untouched: still 3, unanswered, its alert pending',
  (select (score = 3 and taken_care_of is null and answered_at is null and needs_alert and alerted_at is null)::int
     from public.service_ratings where id = :'cedar_ask'), 1);
select test.login('a0000000-0000-4000-8000-000000000008');
select test.expect_text('the family member who was asked (Luis) still answers it',
  (select public.record_rating(:'cedar_ask', 8, true) ->> 'complete'), 'true');
reset role;
select test.expect('...stored as his answer (8 / Yes, no alert)',
  (select (score = 8 and taken_care_of and answered_at is not null and not needs_alert)::int
     from public.service_ratings where id = :'cedar_ask'), 1);
rollback;
begin;
select test.login(null, 'service_role');
select test.expect_text('the service role (no auth.uid()) still records an answer',
  (select public.record_rating((select id from public.service_ratings where kind = 'session' and answered_at is null
                                  and facility_id = '20000000-0000-4000-8000-000000000001'), 9, true) ->> 'complete'), 'true');
rollback;
begin;
select test.login('a0000000-0000-4000-8000-000000000009');
select test.expect_error('the family rules on a new case apply to someone with no role in that building (Ruth at Cedar Glen: fails closed)',
  $$insert into public.cases (facility_id, resident_id, title, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'other building case', 'Nursing', 'P3', 'family')$$,
  'You can only open requests about your own family member');
rollback;

\echo '--- 0010: flagging a case sensitive by hand (manager + written reason)'
begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, resident_id, title, category, department, priority, status, source, assignee_id) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   'hf menu', 'dining', 'Nursing', 'P3', 'in_progress', 'staff', 'a0000000-0000-4000-8000-000000000005');
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot flag a case sensitive, even with a reason',
  $$update public.cases set sensitive = true, sensitive_note = 'Family asked for no texts this month.' where title = 'hf menu'$$,
  'Only an owner, administrator or director can flag case #% sensitive');
select test.login('a0000000-0000-4000-8000-000000000006');
select test.expect_error('on-call cannot either',
  $$update public.cases set sensitive = true, sensitive_note = 'Family asked for no texts this month.' where title = 'hf menu'$$,
  'Only an owner, administrator or director can flag case #% sensitive');
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('nor can a family member open a case already flagged',
  $$insert into public.cases (facility_id, contact_id, title, department, priority, source, sensitive, sensitive_note)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'hf family', 'Nursing', 'P3', 'family',
            true, 'Please never ask me to rate this.')$$,
  'Only an owner, administrator or director can flag case #% sensitive');
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('a director with no reason is refused',
  $$update public.cases set sensitive = true where title = 'hf menu'$$, 'Write why case #% is sensitive (at least 10 characters) to flag it');
select test.expect_error('...or with spaces only',
  $$update public.cases set sensitive = true, sensitive_note = '            ' where title = 'hf menu'$$, 'Write why case #% is sensitive%');
select test.expect_error('...or punctuation only',
  $$update public.cases set sensitive = true, sensitive_note = '..........!!' where title = 'hf menu'$$, 'Write why case #% is sensitive%');
select test.expect_error('...or fewer than 10 visible characters (" too short ")',
  $$update public.cases set sensitive = true, sensitive_note = ' too short ' where title = 'hf menu'$$, 'Write why case #% is sensitive%');
select test.expect_error('...or padded out with zero-width and no-break spaces',
  $$update public.cases set sensitive = true, sensitive_note = E'abc​​​  ﻿⁠　def' where title = 'hf menu'$$,
  'Write why case #% is sensitive%');
reset role;
select test.expect('...and nothing was flagged', (select (not sensitive and sensitive_reason is null and sensitive_note is null)::int
  from public.cases where title = 'hf menu'), 1);
select test.login('a0000000-0000-4000-8000-000000000003');
update public.cases set sensitive = true, sensitive_note = '  Resident moved to hospice care; family asked for quiet.  ' where title = 'hf menu';
reset role;
select test.expect('a director with a written reason flags it: flagged, the reason kept (trimmed), who and when',
  (select (sensitive and sensitive_reason = 'flagged' and sensitive_note = 'Resident moved to hospice care; family asked for quiet.'
           and sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000003' and sensitive_flagged_at > now() - interval '1 minute')::int
     from public.cases where title = 'hf menu'), 1);
select test.expect('...on the case timeline with the reason, staff only',
  (select count(*) from public.case_events e join public.cases c on c.id = e.case_id
    where c.title = 'hf menu' and e.kind = 'note' and not e.visible_to_family
      and e.actor = 'user:a0000000-0000-4000-8000-000000000003'
      and e.body = 'Flagged sensitive: no rating or review request. Reason: Resident moved to hospice care; family asked for quiet.'), 1);
select test.expect('...and in the audit log (who, the flag and its reason code; never the free text)',
  (select count(*) from public.audit_log a join public.cases c on c.id = a.entity_id
    where c.title = 'hf menu' and a.entity = 'cases' and a.action = 'update'
      and a.actor_user_id = 'a0000000-0000-4000-8000-000000000003'
      and a.detail #>> '{values,sensitive_reason,new}' = 'flagged' and a.detail #>> '{values,sensitive,new}' = 'true'
      and a.detail #>> '{values,sensitive_flagged_by,new}' = 'a0000000-0000-4000-8000-000000000003'
      and a.detail::text not like '%hospice%'), 1);
select test.login('a0000000-0000-4000-8000-000000000001');
update public.cases set sensitive = false, sensitive_note = 'Rewritten later by someone else.', sensitive_flagged_by = null where title = 'hf menu';
reset role;
select test.expect('the flag, its reason and who flagged stay as written (even for the owner)',
  (select (sensitive and sensitive_note like 'Resident moved%' and sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000003')::int
     from public.cases where title = 'hf menu'), 1);
select test.login('a0000000-0000-4000-8000-000000000001');
update public.cases set status = 'resolved' where title = 'hf menu';
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('a flagged case takes no rating', $$select public.rate_case((select id from public.cases where title = 'hf menu'), 9, true)$$,
  '%it is flagged sensitive');
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_text('never_asked_cases lists it with who flagged it and why',
  (select reason || ' | ' || reason_label || ' | ' || flagged_by_name || ' | ' || flag_reason
     from public.never_asked_cases('20000000-0000-4000-8000-000000000001') n join public.cases c on c.id = n.case_id where c.title = 'hf menu'),
  'flagged | flagged sensitive | don@evenline.test | Resident moved to hospice care; family asked for quiet.');
select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect('...for an administrator too, with its number and department',
  (select count(*) from public.never_asked_cases('20000000-0000-4000-8000-000000000001') n join public.cases c on c.id = n.case_id
    where c.title = 'hf menu' and n.case_number = c.number and n.department = 'Nursing' and n.flagged_at is not null), 1);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot read the never-asked report',
  $$select * from public.never_asked_cases('20000000-0000-4000-8000-000000000001')$$, 'Only an owner, administrator or director%');
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('...nor a director for a building they do not manage',
  $$select * from public.never_asked_cases('20000000-0000-4000-8000-000000000002')$$, 'Only an owner, administrator or director%');
select test.login(null, 'service_role');
select test.expect_error('the service role needs a written reason too',
  $$update public.cases set sensitive = true where id = '60000000-0000-4000-8000-000000000002'$$, 'Write why case #% is sensitive%');
update public.cases set sensitive = true, sensitive_note = 'Family asked for no follow-up messages.',
                        sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000002'
 where id = '60000000-0000-4000-8000-000000000002';
select test.expect('...and may name the manager it acts for',
  (select (sensitive_reason = 'flagged' and sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000002')::int
     from public.cases where id = '60000000-0000-4000-8000-000000000002'), 1);
rollback;

\echo '--- 0010: automatic sensitivity is unchanged (no manager, no reason needed)'
begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, title, category, department, priority, status, source, assignee_id) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'auto lift', 'maintenance', 'Nursing', 'P3', 'in_progress', 'staff',
   'a0000000-0000-4000-8000-000000000005');
select test.login('a0000000-0000-4000-8000-000000000005');
update public.cases set priority = 'P1', sensitive = true, sensitive_note = 'Not kept: this flag is automatic.' where title = 'auto lift';
insert into public.cases (facility_id, contact_id, title, category, department, priority, source)
values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'auto crisis', 'self_harm', 'Nursing', 'P2', 'staff');
reset role;
select test.expect_text('staff raising a case to severity 5 makes it sensitive for that reason (no note; who did it is kept)',
  (select sensitive::text || ':' || sensitive_reason || ':' || coalesce(sensitive_note, '-') || ':' || coalesce(sensitive_flagged_by::text, '-')
     || ':' || (sensitive_flagged_at is not null)::text
     from public.cases where title = 'auto lift'), 'true:p1:-:a0000000-0000-4000-8000-000000000005:true');
select test.expect('...and the staff timeline says what made it sensitive',
  (select count(*) from public.case_events e join public.cases c on c.id = e.case_id
    where c.title = 'auto lift' and e.kind = 'note' and not e.visible_to_family
      and e.actor = 'user:a0000000-0000-4000-8000-000000000005'
      and e.body = 'Now sensitive: a severity 5 (Emergency) case. No rating or review request. Changed: severity 3 to 5.'), 1);
select test.expect_text('staff filing a self-harm case: crisis, automatically',
  (select sensitive::text || ':' || sensitive_reason || ':' || coalesce(sensitive_note, '-') from public.cases where title = 'auto crisis'), 'true:crisis:-');
select test.login('a0000000-0000-4000-8000-000000000005');
update public.cases set priority = 'P3' where title = 'auto lift';
reset role;
select test.expect_text('...and it stays excluded when lowered again (sticky)',
  (select sensitive::text || ':' || sensitive_reason from public.cases where title = 'auto lift'), 'true:p1');
select test.expect('automatic flags add no hand-flag timeline note',
  (select count(*) from public.case_events e join public.cases c on c.id = e.case_id
    where c.title in ('auto lift', 'auto crisis') and e.body like 'Flagged sensitive%'), 0);
rollback;

\echo '--- 0010: a category set and set back cannot quietly take a family out of the ask'
begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, resident_id, title, category, department, priority, status, source, assignee_id) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   'toggle menu', 'dining', 'Nursing', 'P3', 'in_progress', 'staff', 'a0000000-0000-4000-8000-000000000005');
update public.cases set status = 'resolved' where title = 'toggle menu';
select test.login('a0000000-0000-4000-8000-000000000005');
update public.cases set category = 'bereavement' where title = 'toggle menu';
update public.cases set category = 'dining' where title = 'toggle menu';
reset role;
select test.expect_text('staff setting an end-of-life category and back: still sensitive, and who did it is stamped',
  (select category || ':' || sensitive::text || ':' || sensitive_reason || ':' || coalesce(sensitive_flagged_by::text, '-')
     from public.cases where title = 'toggle menu'), 'dining:true:end_of_life:a0000000-0000-4000-8000-000000000005');
select test.expect('...with a staff-only timeline note naming the change',
  (select count(*) from public.case_events e join public.cases c on c.id = e.case_id
    where c.title = 'toggle menu' and e.kind = 'note' and not e.visible_to_family
      and e.actor = 'user:a0000000-0000-4000-8000-000000000005'
      and e.body = 'Now sensitive: a death or end-of-life case. No rating or review request. Changed: category dining to bereavement.'), 1);
select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect_text('...and never_asked_cases shows who',
  (select reason || ' | ' || coalesce(flagged_by::text, '-') || ' | ' || coalesce(flag_reason, '-')
     from public.never_asked_cases('20000000-0000-4000-8000-000000000001') n join public.cases c on c.id = n.case_id
    where c.title = 'toggle menu'), 'end_of_life | a0000000-0000-4000-8000-000000000005 | -');
rollback;

begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, title, category, department, priority, status, source) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'svc crisis', 'self_harm', 'Nursing', 'P2', 'in_progress', 'ai');
select test.expect_text('the line filing a crisis case: sensitive, no flagger (no one changed it by hand)',
  (select sensitive::text || ':' || sensitive_reason || ':' || coalesce(sensitive_flagged_by::text, '-') from public.cases where title = 'svc crisis'),
  'true:crisis:-');
rollback;

\echo '--- 0010: the flag note, who and when stay off the family app'
begin; select test.login('a0000000-0000-4000-8000-000000000004');
update public.cases set sensitive = true, sensitive_note = 'Family is litigious; do not ask them for reviews.'
 where id = '60000000-0000-4000-8000-000000000001';
reset role;
select test.expect('the Housekeeping director flagged Nora''s Housekeeping case',
  (select count(*) from public.cases where id = '60000000-0000-4000-8000-000000000001' and sensitive_reason = 'flagged'
      and sensitive_note like 'Family is litigious%' and sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000004'), 1);
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect('the family member still reads their cases', (select count(*) from public.cases where id = '60000000-0000-4000-8000-000000000001'), 1);
select test.expect_error('...but not the flag note', $$select sensitive_note from public.cases$$, 'permission denied%');
select test.expect_error('...nor who flagged it', $$select sensitive_flagged_by from public.cases$$, 'permission denied%');
select test.expect_error('...nor when', $$select sensitive_flagged_at from public.cases$$, 'permission denied%');
select test.expect('...and no flag note on their timeline', (select count(*) from public.case_events where body like 'Flagged sensitive%'), 0);
-- the column grant means a signed-in query on cases names its columns (backend README: select * and returning * fail)
select test.expect_error('a signed-in select * on cases fails, for the family too', $$select * from public.cases$$, 'permission denied%');
select test.expect('...while the same case read by named columns works',
  (select count(*) from (select id, number, title, priority, status from public.cases where id = '60000000-0000-4000-8000-000000000001') c), 1);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff read the reason on the timeline, not from the case row', $$select sensitive_note from public.cases$$, 'permission denied%');
select test.expect_error('a signed-in select * on cases fails for staff', $$select * from public.cases$$, 'permission denied%');
select test.expect_error('...and so does an update returning *', $$update public.cases set title = title where false returning *$$, 'permission denied%');
with u as (update public.cases set title = title where false returning id, number, title, priority, status)
  select test.expect('...while an update returning named columns runs', (select count(*) from u), 0);
rollback;

\echo '--- 0010: a director sees only their own departments in never_asked_cases'
begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, title, category, department, priority, status, source) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'na nursing', 'self_harm', 'Nursing', 'P2', 'in_progress', 'ai'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'na house', 'end_of_life', 'Housekeeping', 'P3', 'in_progress', 'ai');
update public.cases set status = 'resolved' where title in ('na nursing', 'na house');
select test.login('a0000000-0000-4000-8000-000000000004');
select test.expect('a Housekeeping director sees the Housekeeping case only',
  (select count(*) from public.never_asked_cases('20000000-0000-4000-8000-000000000001') n join public.cases c on c.id = n.case_id
    where c.title in ('na nursing', 'na house')), 1);
select test.expect('...and no other department at all',
  (select count(*) from public.never_asked_cases('20000000-0000-4000-8000-000000000001') where department <> 'Housekeeping'), 0);
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect('the Nursing director sees the Nursing one',
  (select count(*) from public.never_asked_cases('20000000-0000-4000-8000-000000000001') n join public.cases c on c.id = n.case_id
    where c.title in ('na nursing', 'na house')), 1);
select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect('an administrator sees both',
  (select count(*) from public.never_asked_cases('20000000-0000-4000-8000-000000000001') n join public.cases c on c.id = n.case_id
    where c.title in ('na nursing', 'na house')), 2);
rollback;

\echo '--- 0010: never_asked_cases lists only cases that were never asked'
begin; select test.login(null, 'service_role');
insert into public.cases (facility_id, contact_id, title, category, department, priority, status, source) values
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'na unasked', 'dining', 'Dietary', 'P3', 'in_progress', 'staff');
update public.cases set status = 'resolved' where title = 'na unasked';
select test.login('a0000000-0000-4000-8000-000000000001');
update public.cases set sensitive = true, sensitive_note = 'Flagged after the family had already been asked.'
 where id = '60000000-0000-4000-8000-000000000005' or title = 'na unasked';
select test.expect('a case flagged after it was asked for a rating is not listed as never asked',
  (select count(*) from public.never_asked_cases('20000000-0000-4000-8000-000000000001') where case_id = '60000000-0000-4000-8000-000000000005'), 0);
select test.expect('...a flagged case that was never asked is',
  (select count(*) from public.never_asked_cases('20000000-0000-4000-8000-000000000001') n join public.cases c on c.id = n.case_id
    where c.title = 'na unasked'), 1);
rollback;

\echo '--- 0010: the service role names a real manager of the building for a hand flag'
begin; select test.login(null, 'service_role');
select test.expect_error('a family member as the flagger is refused',
  $$update public.cases set sensitive = true, sensitive_note = 'Family asked for no follow-up messages.',
                            sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000007'
     where id = '60000000-0000-4000-8000-000000000002'$$, 'Name the owner, administrator or director of this building%');
select test.expect_error('...so is staff',
  $$update public.cases set sensitive = true, sensitive_note = 'Family asked for no follow-up messages.',
                            sensitive_flagged_by = 'a0000000-0000-4000-8000-000000000005'
     where id = '60000000-0000-4000-8000-000000000002'$$, 'Name the owner, administrator or director of this building%');
select test.expect_error('...and no flagger at all',
  $$update public.cases set sensitive = true, sensitive_note = 'Family asked for no follow-up messages.'
     where id = '60000000-0000-4000-8000-000000000002'$$, 'Name the owner, administrator or director of this building%');
rollback;

\echo '--- 0010: visible_length leaves out invisible padding'
select test.expect('plain 10 letters count 10', public.visible_length('abcdefghij'), 10);
select test.expect('a precomposed accent counts once', public.visible_length('Résidence!'), 10);
select test.expect('bidi isolates do not count', public.visible_length(E'abc⁦⁧⁨⁩⁦⁧⁨'), 3);
select test.expect('nor the Arabic letter mark', public.visible_length(E'abc؜؜؜؜؜؜؜'), 3);
select test.expect('nor variation selectors', public.visible_length(E'abc️️️️️️️'), 3);
select test.expect('nor the combining grapheme joiner', public.visible_length(E'abc͏͏͏͏͏͏͏'), 3);
select test.expect('nor stacked combining marks', public.visible_length(E'á́́́́́́́́'), 1);
select test.expect('nor tag characters', public.visible_length(E'abc\U000E0041\U000E0041\U000E0041\U000E0041\U000E0041\U000E0041\U000E0041'), 3);
select test.expect('nor Mongolian selectors, Khmer invisible vowels, annotation or shorthand controls',
  public.visible_length(E'abc᠋᠌឴឵￹￻\U0001BCA0\U0001BCA3᪰᷀⃐︠'), 3);
begin; select test.login('a0000000-0000-4000-8000-000000000004');
select test.expect_error('a hand flag padded with bidi isolates is refused',
  $$update public.cases set sensitive = true, sensitive_note = E'abc⁦⁧⁨⁩⁦⁧⁨'
     where id = '60000000-0000-4000-8000-000000000001'$$, 'Write why case #% is sensitive%');
rollback;

\echo '--- 0010: who sees ratings'
begin;
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect('owner sees every rating', (select count(*) from public.service_ratings), 5);
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect('a Cedar Glen director sees the building''s ratings only', (select count(*) from public.service_ratings), 2);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('staff see only ratings of cases they can see (none here)', (select count(*) from public.service_ratings), 0);
select test.login('a0000000-0000-4000-8000-000000000009');
select test.expect('Ruth sees her own rating', (select count(*) from public.service_ratings), 1);
select test.login('a0000000-0000-4000-8000-000000000008');
select test.expect('Luis sees his own unanswered ask', (select count(*) from public.service_ratings), 1);
select test.login('a0000000-0000-4000-8000-00000000000a');
select test.expect('an outsider sees none', (select count(*) from public.service_ratings), 0);
rollback;

\echo '--- 0010: review link and the review-request guard'
select test.expect_text('review_url wins', public.review_url('{"reputation": {"review_url": "https://g.page/r/demo/review", "place_id": "ChIJdemoLaurelBrookhaven01"}}'), 'https://g.page/r/demo/review');
select test.expect_text('else the Place ID write-review link', public.review_url('{"reputation": {"place_id": "ChIJdemoLaurelBrookhaven01"}}'),
  'https://search.google.com/local/writereview?placeid=ChIJdemoLaurelBrookhaven01');
select test.expect_text('a non-https review_url is ignored', coalesce(public.review_url('{"reputation": {"review_url": "http://example.com/r"}}'), 'null'), 'null');
select test.expect_text('an invalid Place ID gives no link', coalesce(public.review_url('{"reputation": {"place_id": "bad id!"}}'), 'null'), 'null');
select test.expect_text('the seeded Laurel uses its Place ID', (select public.review_url(settings) from public.facilities where id = '20000000-0000-4000-8000-000000000002'),
  'https://search.google.com/local/writereview?placeid=ChIJdemoLaurelBrookhaven01');
select test.expect_error('facilities_reputation_no_gating still rejects ask_all = false',
  $$update public.facilities set settings = jsonb_set(settings, '{reputation,ask_all}', 'false') where id = '20000000-0000-4000-8000-000000000001'$$,
  '%facilities_reputation_no_gating%');
select test.expect_error('...and a score key such as min_score cannot be stored (it would read as gating)',
  $$update public.facilities set settings = jsonb_set(settings, '{reputation,min_score}', '9') where id = '20000000-0000-4000-8000-000000000001'$$,
  '%facilities_reputation_no_score_keys%');
select test.expect_error('...nor a threshold',
  $$update public.facilities set settings = jsonb_set(settings, '{reputation,threshold}', '8') where id = '20000000-0000-4000-8000-000000000001'$$,
  '%facilities_reputation_no_score_keys%');
begin; select test.login(null, 'service_role');
insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body)
select facility_id, 'sms', '+19015550143', 'review_request', 'service_ratings', id, 'Optional Google review link'
  from public.service_ratings where kind = 'session' and answered_at is not null and facility_id = '20000000-0000-4000-8000-000000000002';
select test.expect('an answered session rating may carry the review link', (select count(*) from public.outbound_messages where related_entity = 'service_ratings'), 1);
select test.expect_error('an unanswered one may not',
  $$insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body)
    select facility_id, 'sms', '+16155550142', 'review_request', 'service_ratings', id, 'x'
      from public.service_ratings where kind = 'session' and answered_at is null$$, '%has not been answered');
select test.expect_error('a rating from another building is refused',
  $$insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body)
    select '20000000-0000-4000-8000-000000000001', 'sms', '+16155550142', 'review_request', 'service_ratings', id, 'x'
      from public.service_ratings where kind = 'session' and answered_at is not null$$, '%not found in this facility');
rollback;

\echo 'ALL TESTS PASSED'
