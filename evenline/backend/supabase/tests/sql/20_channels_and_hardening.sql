-- Tests for 0003_channels_and_hardening.sql. Runs after 10_rls_and_rules.sql (reuses its test schema and members):
--   a0..01 owner, a0..02 admin, a0..03 director (Nursing @ Cedar Glen), a0..04 director (Housekeeping @ Cedar Glen),
--   a0..05 staff, a0..06 oncall, a0..07 family Nora (contact 40..01), a0..08 family Luis (40..02),
--   a0..09 family Ruth (Juniper House), a0..0a outsider. Every block rolls back.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

\echo '--- 0003: family case inserts (backdating, other families, rate limit)'
begin; select test.login('a0000000-0000-4000-8000-000000000007');
insert into public.cases (facility_id, contact_id, title, department, priority, source, created_at, satisfaction, review_requested_at)
  values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Backdated', 'Nursing', 'P2', 'family',
          '2000-01-01', 5, now() - interval '1 day');
select test.expect('family cannot backdate a case', (select (created_at = now())::int from public.cases where title = 'Backdated'), 1);
select test.expect('family SLA starts now (P2 = 2 h)', (select extract(epoch from sla_due_at - now())::bigint from public.cases where title = 'Backdated'), 7200);
select test.expect('family cannot write rating / review stamps',
  (select (satisfaction is null and review_requested_at is null)::int from public.cases where title = 'Backdated'), 1);
select test.expect('resident defaults to their own', (select (resident_id = '30000000-0000-4000-8000-000000000001')::int from public.cases where title = 'Backdated'), 1);
select test.expect('ladder starts at the SLA', (select (next_escalation_at = sla_due_at)::int from public.cases where title = 'Backdated'), 1);
insert into public.cases (facility_id, contact_id, title, department, priority, source)
  select '20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Request ' || g, 'Nursing', 'P3', 'family'
  from generate_series(1, 4) g;
select test.expect_error('at most 5 family requests a day',
  $$insert into public.cases (facility_id, contact_id, title, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Sixth', 'Nursing', 'P3', 'family')$$,
  'Too many requests today%');
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000008');
insert into public.cases (facility_id, contact_id, conversation_id, title, department, priority, source)
  values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001',
          'Attach to Nora''s transcript', 'Nursing', 'P3', 'family');
select test.expect('another family''s conversation is not attached',
  (select (conversation_id is null)::int from public.cases where title = 'Attach to Nora''s transcript'), 1);
select test.expect_error('another family''s resident is refused',
  $$insert into public.cases (facility_id, contact_id, resident_id, title, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
            'x', 'Nursing', 'P3', 'family')$$, 'You can only open requests about your own family member');
rollback;

\echo '--- 0003: server-owned case bookkeeping'
begin;
insert into public.cases (facility_id, title, department, priority) values ('20000000-0000-4000-8000-000000000001', 'ladder', 'Nursing', 'P3');
select test.expect('next_escalation_at starts at sla_due_at', (select (next_escalation_at = sla_due_at)::int from public.cases where title = 'ladder'), 1);
update public.cases set escalation_level = 2, next_escalation_at = null where title = 'ladder';
update public.cases set priority = 'P1' where title = 'ladder';
select test.expect('a priority change re-arms the ladder',
  (select (escalation_level = 0 and next_escalation_at = sla_due_at)::int from public.cases where title = 'ladder'), 1);
update public.cases set status = 'resolved' where title = 'ladder';
update public.cases set next_escalation_at = null where title = 'ladder';
update public.cases set status = 'in_progress' where title = 'ladder';
select test.expect('a reopened case is picked up again', (select (next_escalation_at is not null)::int from public.cases where title = 'ladder'), 1);
select test.login('a0000000-0000-4000-8000-000000000001');
update public.cases set escalation_level = 9, sla_breached_at = now(), next_escalation_at = now() + interval '9 days',
                        review_requested_at = now(), reputation_processed_at = now(), satisfaction = 1
 where id = '60000000-0000-4000-8000-000000000004';
select test.expect('users cannot write ladder / reputation bookkeeping or ratings',
  (select (escalation_level = 0 and sla_breached_at is null and review_requested_at is null and reputation_processed_at is null
           and satisfaction = 10)::int from public.cases where id = '60000000-0000-4000-8000-000000000004'), 1);
rollback;
begin; select test.login(null, 'service_role');
with e as (update public.cases set escalation_level = 1, last_escalated_at = now(), next_escalation_at = now() + interval '15 minutes'
           where id = '60000000-0000-4000-8000-000000000001' and escalation_level = 0 returning next_escalation_at)
  select test.expect('the sweeper schedules the next rung', (select count(*) from e where next_escalation_at > now()), 1);
rollback;

\echo '--- 0003: transcripts, residents and contacts follow case access'
begin; select test.login('a0000000-0000-4000-8000-000000000004');
select test.expect('housekeeping director sees the transcript of their case', (select count(*) from public.conversations), 1);
select test.expect('...and its messages', (select count(*) from public.messages), 2);
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect('nursing director sees no unrelated transcripts', (select count(*) from public.conversations), 0);
select test.expect('nursing director sees no unrelated messages', (select count(*) from public.messages), 0);
select test.expect('directors see the building''s residents', (select count(*) from public.residents), 2);
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('staff without cases see no residents', (select count(*) from public.residents), 0);
select test.expect('staff without cases see coworkers only', (select count(*) from public.contacts), 5);
select test.expect_error('staff cannot post into a transcript they cannot see',
  $$insert into public.messages (conversation_id, author, staff_id, body)
    values ('50000000-0000-4000-8000-000000000001', 'staff', 'a0000000-0000-4000-8000-000000000005', 'hi')$$, '%row-level security%');
rollback;
begin;
update public.cases set assignee_id = 'a0000000-0000-4000-8000-000000000005' where id = '60000000-0000-4000-8000-000000000001';
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('staff see the transcript of an assigned case', (select count(*) from public.conversations), 1);
select test.expect('...its messages', (select count(*) from public.messages), 2);
select test.expect('...the resident on it', (select count(*) from public.residents), 1);
select test.expect('...and the family contact on it', (select count(*) from public.contacts where kind = 'family'), 1);
insert into public.messages (conversation_id, author, staff_id, body)
  values ('50000000-0000-4000-8000-000000000001', 'staff', 'a0000000-0000-4000-8000-000000000005', 'Found it in the laundry room.');
select test.expect('...and can reply there', (select count(*) from public.messages where author = 'staff'), 1);
rollback;
begin;
insert into public.conversations (facility_id, channel, status) values ('20000000-0000-4000-8000-000000000001', 'chat', 'handed_off');
select test.login('a0000000-0000-4000-8000-000000000006');
select test.expect('on-call sees conversations waiting for a person', (select count(*) from public.conversations), 2);
select test.expect('on-call sees the building''s residents', (select count(*) from public.residents), 2);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('frontline staff do not', (select count(*) from public.conversations), 0);
rollback;

\echo '--- 0003: review approval is tied to the approved text'
begin; select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot change a review''s rating',
  $$update public.reviews set rating = 5, reply_status = 'posted' where rating = 2$$, '%cannot be edited');
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000003');
update public.reviews set reply = 'We are sorry about the wait.', approved_by = 'a0000000-0000-4000-8000-000000000003', reply_status = 'approved'
 where rating = 2;
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('editing an approved low-star reply needs re-approval',
  $$update public.reviews set reply = 'Different text.' where rating = 2$$, '%need manager approval%');
update public.reviews set reply = 'Different text.', reply_status = 'pending_approval' where rating = 2;
select test.expect('the edit clears the approval', (select count(*) from public.reviews where rating = 2 and approved_by is null and approved_at is null), 1);
select test.login('a0000000-0000-4000-8000-000000000003');
update public.reviews set approved_by = 'a0000000-0000-4000-8000-000000000003', reply_status = 'approved' where rating = 2;
update public.reviews set reply = 'We are sorry about the wait on Sunday.' where rating = 2;
select test.expect('the approver may edit their own approved text', (select count(*) from public.reviews where rating = 2 and approved_by is not null), 1);
rollback;

\echo '--- 0003: passcode lockouts and resets'
select test.expect('seed passcodes queue no notices', (select count(*) from public.contacts where passcode_notice_pending), 0);
begin; select test.login(null, 'service_role');
select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0000') from generate_series(1, 5);
update public.contacts set passcode_locked_until = now() - interval '1 second' where id = '40000000-0000-4000-8000-000000000001';
select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0000') from generate_series(1, 5);
update public.contacts set passcode_locked_until = now() - interval '1 second' where id = '40000000-0000-4000-8000-000000000001';
select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0000') from generate_series(1, 4);
select test.expect_text('third lockout in 24 h needs a staff reset',
  public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0000'), 'locked_out');
select test.expect('locked until a manager resets it',
  (select (passcode_locked_until = 'infinity')::int from public.contacts where id = '40000000-0000-4000-8000-000000000001'), 1);
select test.expect_text('even the right passcode is refused', public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '4821'), 'locked');
select test.expect('lockout bookkeeping does not flood the audit log',
  (select count(*) from public.audit_log where entity = 'contacts' and action = 'update'
     and entity_id = '40000000-0000-4000-8000-000000000001' and at >= now()), 0);
select test.login('a0000000-0000-4000-8000-000000000006');
select test.expect_error('on-call cannot reset passcodes', $$select public.set_contact_passcode('40000000-0000-4000-8000-000000000001', '5555')$$, 'not allowed');
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot reset passcodes', $$select public.set_contact_passcode('40000000-0000-4000-8000-000000000001', '5555')$$, 'not allowed');
select test.login('a0000000-0000-4000-8000-000000000003');
select public.set_contact_passcode('40000000-0000-4000-8000-000000000001', '5555');
select test.expect('the console shows the lock is gone', (select (passcode_locked_until is null)::int from public.contacts where id = '40000000-0000-4000-8000-000000000001'), 1);
select test.login(null, 'service_role');
select test.expect_text('a manager reset lifts the lock', public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '5555'), 'verified');
select test.expect('the family is told about the change',
  (select passcode_notice_pending::int from public.contacts where id = '40000000-0000-4000-8000-000000000001'), 1);
rollback;

\echo '--- 0003: routing helpers are tenant-scoped'
begin; select test.login('a0000000-0000-4000-8000-00000000000a');
select test.expect('outsider gets no departments', cardinality(public.facility_departments('20000000-0000-4000-8000-000000000001')), 0);
select test.expect_text('outsider gets no routing', public.route_intent('20000000-0000-4000-8000-000000000001', 'tour_request'), null);
select test.expect('outsider gets no stages', cardinality(public.facility_stages('20000000-0000-4000-8000-000000000001')), 0);
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect('members of the org still can', (cardinality(public.facility_departments('20000000-0000-4000-8000-000000000001')) > 0)::int, 1);
rollback;

\echo '--- 0003: care packs'
select test.expect('elopement protocol in every residential pack (snf alf mc ccrc adc)',
  (select count(*) from public.care_packs where (emergency_rules ->> 'elopement_protocol')::boolean), 5);
select test.expect('every pack routes abuse allegations to one of its departments',
  (select count(*) from public.care_packs where intents ? 'abuse_allegation' and departments ? (intents ->> 'abuse_allegation')), 7);
-- (0004 moved every pack's allegation route to Administration; see 30_care_rules.sql)
select test.expect_text('SNF allegation route', public.route_intent('20000000-0000-4000-8000-000000000001', 'abuse_allegation'), 'Administration');
select test.expect('the demo org has one building per care pack',
  (select count(distinct care_type) from public.facilities where org_id = '10000000-0000-4000-8000-000000000001'), 7);
select test.expect('allegation route is a real department in every seeded building',
  (select count(*) from public.facilities f where public.route_intent(f.id, 'abuse_allegation') = any (public.facility_departments(f.id))), 7);
begin;
insert into public.cases (facility_id, title, category, department, priority, source, is_grievance)
  select f.id, 'Allegation (test)', 'abuse_allegation', public.route_intent(f.id, 'abuse_allegation'), 'P1', 'ai', true from public.facilities f;
select test.expect('an allegation case opens in all seven care packs', (select count(*) from public.cases where category = 'abuse_allegation'), 7);
select test.expect('every allegation is on the grievance log',
  (select count(*) from public.grievances g join public.cases c on c.id = g.case_id where c.category = 'abuse_allegation'), 7);
select test.expect('allegations carry the 15-minute P1 clock',
  (select count(*) from public.cases where category = 'abuse_allegation' and sla_due_at <= created_at + interval '15 minutes'), 7);
rollback;

\echo '--- 0003: audit coverage'
-- 13 through 0008; 0009-0011 add case_tasks, service_ratings, tour_hosts and oauth_connections.
select test.expect('tables with row-change audit', (select count(*) from pg_trigger where tgname = 'tg_audit' and not tgisinternal), 17);
begin; select test.login('a0000000-0000-4000-8000-000000000003');
update public.contacts set consent_sms = false, notes = 'Prefers email.' where id = '40000000-0000-4000-8000-000000000001';
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_text('consent change audited with its value',
  (select detail -> 'values' -> 'consent_sms' ->> 'new' from public.audit_log
    where entity = 'contacts' and action = 'update' and entity_id = '40000000-0000-4000-8000-000000000001' order by id desc limit 1), 'false');
select test.expect_text('...by the director',
  (select actor from public.audit_log where entity = 'contacts' and action = 'update' order by id desc limit 1),
  'user:a0000000-0000-4000-8000-000000000003');
select test.expect_text('free text is named, never recorded',
  (select (detail -> 'values' ? 'notes')::text || '/' || (detail -> 'changed' ? 'notes')::text
     from public.audit_log where entity = 'contacts' and action = 'update' order by id desc limit 1), 'false/true');
update public.members set role = 'admin' where user_id = 'a0000000-0000-4000-8000-000000000003';
select test.expect_text('role change audited against the user',
  (select detail -> 'values' -> 'role' ->> 'new' from public.audit_log
    where entity = 'members' and entity_id = 'a0000000-0000-4000-8000-000000000003' order by id desc limit 1), 'admin');
update public.facilities set settings = jsonb_set(settings, '{ai,confidence_threshold}', '0.8') where id = '20000000-0000-4000-8000-000000000001';
select test.expect_text('settings change names the keys, not the values',
  (select detail -> 'values' -> 'settings' ->> 'changed_keys' from public.audit_log where entity = 'facilities' order by id desc limit 1), '["ai"]');
update public.orgs set settings = settings || '{"overnight_team": true}' where id = '10000000-0000-4000-8000-000000000001';
select test.expect('org settings audited to the org', (select count(*) from public.audit_log
  where entity = 'orgs' and action = 'update' and entity_id = '10000000-0000-4000-8000-000000000001'), 1);
update public.knowledge set active = false where topic = 'Parking';
update public.residents set status = 'on_leave' where id = '30000000-0000-4000-8000-000000000002';
select test.expect('knowledge and resident changes audited', (select count(*) from public.audit_log
  where action = 'update' and entity in ('knowledge', 'residents')), 2);
rollback;

\echo '--- 0003: device tokens'
begin; select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('register a token', (public.register_device_token('ios', 'tok-ios-aaaaaaaaaaaaaaaaaaaa') is not null)::int, 1);
select test.expect('own tokens visible', (select count(*) from public.device_tokens), 1);
select test.expect_error('invalid platform', $$select public.register_device_token('pager', 'tok-xxxxxxxxxxxxxxxxxxxxxx')$$, 'platform must be%');
select test.login('a0000000-0000-4000-8000-000000000006');
select test.expect('other people''s tokens are invisible', (select count(*) from public.device_tokens), 0);
select test.expect_error('cannot insert a token for someone else',
  $$insert into public.device_tokens (user_id, platform, token)
    values ('a0000000-0000-4000-8000-000000000005', 'web', 'tok-web-bbbbbbbbbbbbbbbbbbbb')$$, '%row-level security%');
select public.register_device_token('ios', 'tok-ios-aaaaaaaaaaaaaaaaaaaa');
select test.expect('signing in on the same device moves the token', (select count(*) from public.device_tokens), 1);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('the previous user no longer has it', (select count(*) from public.device_tokens), 0);
select test.login('a0000000-0000-4000-8000-000000000006');
select test.expect('unregister removes it', public.unregister_device_token('tok-ios-aaaaaaaaaaaaaaaaaaaa')::int, 1);
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect('token changes are audited', (select count(*) from public.audit_log where entity = 'device_tokens'), 3);
select test.expect('the token itself is never audited', (select count(*) from public.audit_log where entity = 'device_tokens' and detail::text like '%tok-%'), 0);
rollback;
begin; select set_config('role', 'anon', true);
select test.expect_error('anon cannot read device tokens', $$select count(*) from public.device_tokens$$, 'permission denied%');
select test.expect_error('anon cannot register tokens', $$select public.register_device_token('web', 'tok-web-cccccccccccccccccc')$$, 'permission denied%');
rollback;

\echo '--- 0003: account deletion requests'
begin; select test.login('a0000000-0000-4000-8000-000000000007');
insert into public.account_deletion_requests (user_id, org_id, status, handled_by, note)
  values ('a0000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', 'completed',
          'a0000000-0000-4000-8000-000000000007', 'Please delete my account.');
select test.expect('recorded as a pending request by the requester', (select count(*) from public.account_deletion_requests
  where user_id = 'a0000000-0000-4000-8000-000000000007' and status = 'pending' and handled_by is null), 1);
select test.expect_error('one pending request at a time',
  $$insert into public.account_deletion_requests (user_id, org_id) values ('a0000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001')$$,
  '%duplicate key%');
with u as (update public.account_deletion_requests set status = 'completed' returning 1)
  select test.expect('the requester cannot complete it', (select count(*) from u), 0);
select test.login('a0000000-0000-4000-8000-000000000008');
select test.expect('other families cannot see it', (select count(*) from public.account_deletion_requests), 0);
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect('directors cannot see it', (select count(*) from public.account_deletion_requests), 0);
select test.login('a0000000-0000-4000-8000-000000000002');
update public.account_deletion_requests set status = 'completed', note = 'Login removed; care records retained as required.'
 where user_id = 'a0000000-0000-4000-8000-000000000007';
select test.expect('an admin completes it (stamped by the server)', (select count(*) from public.account_deletion_requests
  where status = 'completed' and handled_by = 'a0000000-0000-4000-8000-000000000002' and handled_at is not null), 1);
select test.expect_error('a completed request is final',
  $$update public.account_deletion_requests set status = 'pending' where user_id = 'a0000000-0000-4000-8000-000000000007'$$, '%cannot change status');
select test.expect('requests are audited', (select count(*) from public.audit_log where entity = 'account_deletion_requests'), 2);
rollback;

\echo '--- 0003: chat rate limits'
begin; select test.login(null, 'service_role');
select test.expect('turns within the limit',
  (select count(*) from generate_series(1, 3) g where public.chat_take_turn('web:test', '20000000-0000-4000-8000-000000000001', 3, 600, 0)), 3);
select test.expect_text('the next turn is refused', public.chat_take_turn('web:test', '20000000-0000-4000-8000-000000000001', 3, 600, 0)::text, 'false');
select test.expect_text('another key is independent', public.chat_take_turn('ip:test', '20000000-0000-4000-8000-000000000001', 3, 600, 0)::text, 'true');
update public.chat_rate_limits set window_start = now() - interval '11 minutes' where key = 'web:test';
select test.expect_text('a new window allows turns again', public.chat_take_turn('web:test', '20000000-0000-4000-8000-000000000001', 3, 600, 0)::text, 'true');
select test.expect_text('the lifetime cap holds', public.chat_take_turn('web:test', '20000000-0000-4000-8000-000000000001', 3, 600, 5)::text, 'false');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('clients cannot call it', $$select public.chat_take_turn('web:x', '20000000-0000-4000-8000-000000000001', 3, 600, 0)$$, 'permission denied%');
select test.expect_error('clients cannot read the buckets', $$select count(*) from public.chat_rate_limits$$, 'permission denied%');
rollback;

\echo '--- 0003/0011: tour capacity in a building without tour hosts (settings.tours.max_concurrent)'
begin; select test.login(null, 'service_role');
-- Willow (CCRC) has no tour hosts: the 0003 rule (overlapping live tours < max_concurrent, default 1; null when full).
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f1', '20000000-0000-4000-8000-000000000004', 'Capacity Test', 'Waitlist', 'web');
select test.expect('first booking takes the slot', (public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f1',
  date_trunc('day', now()) + interval '10 days 15 hours', 60, 'in_person') is not null)::int, 1);
select test.expect('an overlapping booking is refused when full', (public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f1',
  date_trunc('day', now()) + interval '10 days 15 hours 30 minutes', 60, 'in_person') is null)::int, 1);
update public.facilities set settings = jsonb_set(settings, '{tours}', coalesce(settings -> 'tours', '{}') || '{"max_concurrent": 2}')
 where id = '20000000-0000-4000-8000-000000000004';
select test.expect('capacity 2 allows a second', (public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f1',
  date_trunc('day', now()) + interval '10 days 15 hours', 60, 'virtual') is not null)::int, 1);
select test.expect('booked by the AI, scheduled', (select count(*) from public.tours
  where lead_id = '70000000-0000-4000-8000-0000000000f1' and booked_by = 'ai' and status = 'scheduled'), 2);
select test.expect_error('the lead must belong to the facility',
  $$select public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', now() + interval '3 days', 60, 'in_person')$$,
  'lead not found%');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('clients cannot book through the RPC',
  $$select public.book_tour_slot('20000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', now() + interval '3 days', 60, 'in_person')$$,
  'permission denied%');
rollback;

\echo '--- 0003: outbound log accepts push and the new purposes'
begin; select test.login(null, 'service_role');
insert into public.outbound_messages (facility_id, channel, to_address, purpose, status) values
  ('20000000-0000-4000-8000-000000000001', 'push', 'ios:…a1b2c3', 'allegation_page', 'sent'),
  ('20000000-0000-4000-8000-000000000001', 'sms', '+16155550151', 'call_off_confirm', 'sent'),
  ('20000000-0000-4000-8000-000000000001', 'email', 'administrator@cedarglen.example.com', 'security_alert', 'sent');
select test.expect('push channel and new purposes accepted',
  (select count(*) from public.outbound_messages where purpose in ('allegation_page', 'call_off_confirm', 'security_alert')), 3);
rollback;

\echo '--- 0003: broadcasts'
begin; select test.login('a0000000-0000-4000-8000-000000000003');
insert into public.broadcasts (facility_id, audience, channels, title, body, sent_at, stats)
  values ('20000000-0000-4000-8000-000000000001', 'families', '{sms,push}', 'Flu clinic', 'Flu shots Friday 9 to 12 in the activity room.', now(), '{"sms": 999}');
select test.expect('clients cannot mark a broadcast sent or fake its stats',
  (select count(*) from public.broadcasts where title = 'Flu clinic' and sent_at is null and stats = '{}'), 1);
select test.expect_error('unknown channel',
  $$insert into public.broadcasts (facility_id, channels, title, body) values ('20000000-0000-4000-8000-000000000001', '{fax}', 'x', 'y')$$, '%check constraint%');
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('a sent broadcast is a record',
  $$update public.broadcasts set body = 'changed' where facility_id = '20000000-0000-4000-8000-000000000003'$$, '%already been sent%');
with u as (update public.broadcasts set stats = '{"recipients": 1}' where facility_id = '20000000-0000-4000-8000-000000000003' returning stats)
  select test.expect('delivery stats are server-owned', (select count(*) from u where stats ->> 'recipients' = '34'), 1);
rollback;

\echo '--- 0003: call-off confirmation'
select test.expect('the seeded call-off is confirmed', (select (confirmed_at is not null)::int from public.call_offs where id = '90000000-0000-4000-8000-000000000001'), 1);
begin; select test.login('a0000000-0000-4000-8000-000000000005');
insert into public.call_offs (facility_id, staff_contact_id, shift_date, shift, role)
  values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000022', current_date + 2, 'day', 'CNA');
select test.expect('a call-off entered by staff is confirmed', (select count(*) from public.call_offs
  where staff_contact_id = '40000000-0000-4000-8000-000000000022' and confirmed_at is not null), 1);
select test.login(null, 'service_role');
insert into public.call_offs (facility_id, staff_contact_id, shift_date, shift, role, confirmed_at)
  values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000023', current_date + 2, 'day', 'CNA', null);
select test.expect('an AI-logged call-off waits for confirmation', (select count(*) from public.call_offs
  where staff_contact_id = '40000000-0000-4000-8000-000000000023' and confirmed_at is null), 1);
rollback;

\echo '--- 0003: notification preferences and contact time zones'
begin; select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('own preferences saved', public.set_my_notification_prefs('{"new_cases": {"push": false}}'), 1);
select test.expect_error('unknown category', $$select public.set_my_notification_prefs('{"spam": {"push": true}}')$$, 'unknown category%');
select test.expect_error('P1 cannot be silenced', $$select public.set_my_notification_prefs('{"p1": {"push": false}}')$$, 'P1 emergency alerts%');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_text('stored on the member',
  (select notification_prefs::text from public.members where user_id = 'a0000000-0000-4000-8000-000000000005'), '{"new_cases": {"push": false}}');
select test.expect_error('a contact time zone must be valid',
  $$update public.contacts set timezone = 'Mars/Olympus' where id = '40000000-0000-4000-8000-000000000001'$$, '%check constraint%');
update public.contacts set timezone = 'America/Los_Angeles' where id = '40000000-0000-4000-8000-000000000001';
select test.expect_text('a contact time zone is saved',
  (select timezone from public.contacts where id = '40000000-0000-4000-8000-000000000001'), 'America/Los_Angeles');
rollback;

\echo 'ALL 0003 TESTS PASSED'
