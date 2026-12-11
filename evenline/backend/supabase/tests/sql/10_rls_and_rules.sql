-- RLS + business-rule test suite for the Family Concierge migrations. Run ONLY against a disposable database (run.sh).
-- Each block runs in a transaction and rolls back; the setup at the top (test schema, users, members) does not.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

create schema test;
grant usage on schema test to authenticated, service_role, anon;

create function test.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  perform set_config('request.headers', '{"x-evenline-actor": "test-suite"}', true);
  perform set_config('role', p_role, true);
end $$;

create function test.expect(p_label text, p_actual bigint, p_expected bigint) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL %: expected %, got %', p_label, p_expected, p_actual;
  end if;
  raise notice 'ok   %  (=%)', p_label, p_actual;
end $$;

create function test.expect_text(p_label text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL %: expected %, got %', p_label, p_expected, p_actual;
  end if;
  raise notice 'ok   %  (=%)', p_label, p_actual;
end $$;

create function test.expect_error(p_label text, p_sql text, p_msg_like text default '%') returns void language plpgsql as $$
declare
  v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like p_msg_like then
      raise exception 'FAIL %: error "%" does not match "%"', p_label, v_msg, p_msg_like;
    end if;
    raise notice 'ok   % (error: %)', p_label, left(v_msg, 110);
    return;
  end;
  raise exception 'FAIL %: expected an error, statement succeeded', p_label;
end $$;
grant execute on all functions in schema test to authenticated, service_role, anon;

-- ---------------------------------------------------------------- users & memberships
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'owner@evenline.test'),
  ('a0000000-0000-4000-8000-000000000002', 'admin@evenline.test'),
  ('a0000000-0000-4000-8000-000000000003', 'don@evenline.test'),
  ('a0000000-0000-4000-8000-000000000004', 'evs@evenline.test'),
  ('a0000000-0000-4000-8000-000000000005', 'staff@evenline.test'),
  ('a0000000-0000-4000-8000-000000000006', 'oncall@evenline.test'),
  ('a0000000-0000-4000-8000-000000000007', 'nora@evenline.test'),
  ('a0000000-0000-4000-8000-000000000008', 'luis@evenline.test'),
  ('a0000000-0000-4000-8000-000000000009', 'ruth@evenline.test'),
  ('a0000000-0000-4000-8000-00000000000a', 'outsider@evenline.test');

insert into public.members (user_id, org_id, role, facility_ids, departments, contact_id) values
  ('a0000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'owner',    '{}', '{}', null),
  ('a0000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'admin',    '{}', '{}', null),
  ('a0000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'director', '{20000000-0000-4000-8000-000000000001}', '{Nursing}', null),
  ('a0000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'director', '{20000000-0000-4000-8000-000000000001}', '{Housekeeping}', null),
  ('a0000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', 'staff',    '{20000000-0000-4000-8000-000000000001}', '{}', null),
  ('a0000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001', 'oncall',   '{20000000-0000-4000-8000-000000000001}', '{}', null),
  ('a0000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', 'family',   '{20000000-0000-4000-8000-000000000001}', '{}', '40000000-0000-4000-8000-000000000001'),
  ('a0000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', 'family',   '{20000000-0000-4000-8000-000000000001}', '{}', '40000000-0000-4000-8000-000000000002'),
  ('a0000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000001', 'family',   '{20000000-0000-4000-8000-000000000003}', '{}', '40000000-0000-4000-8000-000000000005');

-- ---------------------------------------------------------------- visibility matrix
\echo '--- owner'
begin; select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect('owner facilities', (select count(*) from public.facilities), 7);
select test.expect('owner cases', (select count(*) from public.cases), 8);
select test.expect('owner grievances', (select count(*) from public.grievances), 1);
select test.expect('owner audit rows visible', ((select count(*) from public.audit_log) > 0)::int, 1);
select test.expect('owner members', (select count(*) from public.members), 9);
rollback;

\echo '--- admin'
begin; select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect('admin cases', (select count(*) from public.cases), 8);
select test.expect_error('admin cannot create an owner',
  $$insert into public.members (user_id, org_id, role) values ('a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', 'owner')$$,
  '%row-level security%');
with u as (update public.members set role = 'staff' where user_id = 'a0000000-0000-4000-8000-000000000001' returning 1)
  select test.expect('admin cannot demote the owner', (select count(*) from u), 0);
rollback;
begin;
select test.expect_error('last owner cannot be removed',
  $$delete from public.members where user_id = 'a0000000-0000-4000-8000-000000000001'$$, '%must keep at least one owner');
rollback;

\echo '--- director (Nursing @ Cedar Glen)'
begin; select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect('director facilities', (select count(*) from public.facilities), 1);
select test.expect('director sees only Nursing cases', (select count(*) from public.cases), 1);
select test.expect_text('director case dept', (select department from public.cases), 'Nursing');
select test.expect('director sees grievance of own dept', (select count(*) from public.grievances), 1);
select test.expect('director audit rows', (select count(*) from public.audit_log), 0);
select test.expect('director cedar glen contacts', (select count(*) from public.contacts), 8);
select test.expect('director sees leads (team)', (select count(*) from public.leads), 1);
select test.expect_error('director cannot read passcode hashes',
  $$select passcode_hash from public.contacts limit 1$$, 'permission denied%');
-- moving a case out of your own visibility with a plain UPDATE is blocked by RLS; route_case() does it
select test.expect_error('plain update cannot move a case out of view',
  $$update public.cases set department = 'Social Services' where id = '60000000-0000-4000-8000-000000000003'$$, '%row-level security%');
select test.expect_text('director re-routes via route_case (canonical name)',
  public.route_case('60000000-0000-4000-8000-000000000003', 'social services', 'Family asked for a care conference'), 'Social Services');
select test.expect('director no longer sees re-routed case', (select count(*) from public.cases), 0);
select test.expect_error('cannot route a case you cannot see',
  $$select public.route_case('60000000-0000-4000-8000-000000000001', 'Nursing')$$, 'case not found');
rollback;

\echo '--- director (Housekeeping @ Cedar Glen)'
begin; select test.login('a0000000-0000-4000-8000-000000000004');
select test.expect('evs director cases', (select count(*) from public.cases), 1);
select test.expect('evs director grievances (not own dept)', (select count(*) from public.grievances), 0);
with u as (update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000003' returning 1)
  select test.expect('evs director cannot update a Nursing case', (select count(*) from u), 0);
select test.expect_error('department must exist in pack',
  $$update public.cases set department = 'Valet' where id = '60000000-0000-4000-8000-000000000001'$$, 'Unknown department%');
rollback;

\echo '--- staff (no departments)'
begin; select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('staff sees no unassigned cases', (select count(*) from public.cases), 0);
-- 0003 (minimum necessary): transcripts follow case access, so staff with no departments see none.
select test.expect('staff sees no transcripts without a case', (select count(*) from public.conversations), 0);
select test.expect('staff sees no messages without a case', (select count(*) from public.messages), 0);
rollback;
begin;
update public.cases set assignee_id = 'a0000000-0000-4000-8000-000000000005' where id = '60000000-0000-4000-8000-000000000002';
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('staff sees assigned case', (select count(*) from public.cases), 1);
rollback;

\echo '--- oncall'
begin; select test.login('a0000000-0000-4000-8000-000000000006');
select test.expect('oncall sees open Cedar Glen cases', (select count(*) from public.cases), 4);
select test.expect('oncall leads (not team)', (select count(*) from public.leads), 0);
select test.expect('oncall call-offs', (select count(*) from public.call_offs), 1);
select test.expect('oncall grievances', (select count(*) from public.grievances), 0);
rollback;
begin;
update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000001';
select test.login('a0000000-0000-4000-8000-000000000006');
select test.expect('oncall loses sight of resolved case', (select count(*) from public.cases), 3);
rollback;

\echo '--- family (Nora, Cedar Glen)'
begin; select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect('family facilities', (select count(*) from public.facilities), 1);
select test.expect('family own cases', (select count(*) from public.cases), 3);
select test.expect('family grievances', (select count(*) from public.grievances), 0);
select test.expect('family conversations', (select count(*) from public.conversations), 1);
select test.expect('family messages', (select count(*) from public.messages), 2);
select test.expect('family contacts = self', (select count(*) from public.contacts), 1);
select test.expect('family residents = own resident', (select count(*) from public.residents), 1);
select test.expect('family leads', (select count(*) from public.leads), 0);
select test.expect('family call-offs', (select count(*) from public.call_offs), 0);
select test.expect('family members = self', (select count(*) from public.members), 1);
select test.expect('family knowledge', (select count(*) from public.knowledge), 6);
select test.expect('family case events (family-visible only)', (select count(*) from public.case_events), 0);
select test.expect('family audit', (select count(*) from public.audit_log), 0);
select test.expect_error('family cannot open a P1',
  $$insert into public.cases (facility_id, contact_id, title, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'x', 'Nursing', 'P1', 'family')$$,
  '%row-level security%');
with i as (insert into public.cases (facility_id, contact_id, title, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Menu question', 'dietary', 'P3', 'family') returning 1)
  select test.expect('family opens a P3 for themselves', (select count(*) from i), 1);
select test.expect_error('family cannot open a case for someone else',
  $$insert into public.cases (facility_id, contact_id, title, department, priority, source)
    values ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'x', 'Nursing', 'P3', 'family')$$,
  '%row-level security%');
with u as (update public.cases set status = 'closed' returning 1)
  select test.expect('family cannot update cases', (select count(*) from u), 0);
select test.expect_error('family cannot set passcodes',
  $$select public.set_contact_passcode('40000000-0000-4000-8000-000000000001', '1111')$$, 'not allowed');
select test.expect_error('authenticated cannot call verify_contact_passcode',
  $$select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '4821')$$, 'permission denied%');
rollback;

\echo '--- family (Luis, Cedar Glen)'
begin; select test.login('a0000000-0000-4000-8000-000000000008');
select test.expect('family2 own cases', (select count(*) from public.cases), 2);
select test.expect('family2 conversations', (select count(*) from public.conversations), 0);
select test.expect('family2 messages', (select count(*) from public.messages), 0);
rollback;

\echo '--- family (Ruth, Juniper House) broadcasts'
begin; select test.login('a0000000-0000-4000-8000-000000000009');
select test.expect('family3 broadcasts', (select count(*) from public.broadcasts), 1);
select test.expect('family3 cases (the reopened closet door)', (select count(*) from public.cases), 1);
rollback;

\echo '--- outsider'
begin; select test.login('a0000000-0000-4000-8000-00000000000a');
select test.expect('outsider orgs', (select count(*) from public.orgs), 0);
select test.expect('outsider facilities', (select count(*) from public.facilities), 0);
select test.expect('outsider cases', (select count(*) from public.cases), 0);
select test.expect('outsider contacts', (select count(*) from public.contacts), 0);
select test.expect('outsider care packs (reference data)', (select count(*) from public.care_packs), 7);
rollback;

\echo '--- anon'
begin; select set_config('role', 'anon', true);
select test.expect_error('anon cannot read cases', $$select count(*) from public.cases$$, 'permission denied%');
select test.expect_error('anon cannot read care packs', $$select count(*) from public.care_packs$$, 'permission denied%');
select test.expect_error('anon cannot call helpers', $$select public.facility_role('20000000-0000-4000-8000-000000000001')$$, 'permission denied%');
rollback;

-- ---------------------------------------------------------------- rules
\echo '--- SLA'
begin;
insert into public.cases (facility_id, title, department, priority) values
  ('20000000-0000-4000-8000-000000000001', 'sla p1', 'Nursing', 'P1'),
  ('20000000-0000-4000-8000-000000000001', 'sla p2', 'Nursing', 'P2'),
  ('20000000-0000-4000-8000-000000000001', 'sla p3', 'Nursing', 'P3'),
  ('20000000-0000-4000-8000-000000000001', 'sla p4', 'Nursing', 'P4');
select test.expect('P1 = 15 min', (select extract(epoch from sla_due_at - created_at)::bigint from public.cases where title = 'sla p1'), 900);
select test.expect('P2 = 2 h',    (select extract(epoch from sla_due_at - created_at)::bigint from public.cases where title = 'sla p2'), 7200);
select test.expect('P3 = 24 h',   (select extract(epoch from sla_due_at - created_at)::bigint from public.cases where title = 'sla p3'), 86400);
select test.expect('P4 = 72 h',   (select extract(epoch from sla_due_at - created_at)::bigint from public.cases where title = 'sla p4'), 259200);
with i as (insert into public.cases (facility_id, title, department, priority, sla_due_at)
  values ('20000000-0000-4000-8000-000000000001', 'sla x', 'Nursing', 'P2', now() + interval '30 days') returning sla_due_at, created_at)
  select test.expect('client-supplied sla_due_at ignored on insert', (select extract(epoch from sla_due_at - created_at)::bigint from i), 7200);
update public.cases set priority = 'P1' where title = 'sla p4';
select test.expect('priority change recomputes SLA', (select (sla_due_at <= now() + interval '15 minutes')::int from public.cases where title = 'sla p4'), 1);
select test.expect('created events written', (select count(*) from public.case_events e join public.cases c on c.id = e.case_id where c.title like 'sla p%' and e.kind = 'created'), 4);
select test.expect('priority event written', (select count(*) from public.case_events e join public.cases c on c.id = e.case_id where c.title = 'sla p4' and e.kind = 'priority'), 1);
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000001');
update public.cases set sla_due_at = now() + interval '30 days' where id = '60000000-0000-4000-8000-000000000001';
select test.expect('users cannot move the SLA clock', (select (sla_due_at < now())::int from public.cases where id = '60000000-0000-4000-8000-000000000001'), 1);
rollback;

\echo '--- grievance close gate'
begin;
select test.expect_error('cannot close incomplete grievance',
  $$update public.grievances set closed_at = now() where case_id = '60000000-0000-4000-8000-000000000003'$$,
  'Grievance cannot be closed; missing: findings, decision (written decision), decision_sent_at');
select test.expect_error('cannot close grievance case before grievance',
  $$update public.cases set status = 'closed' where id = '60000000-0000-4000-8000-000000000003'$$, '%close the grievance record%');
select test.expect_error('cannot un-mark grievance',
  $$update public.cases set is_grievance = false where id = '60000000-0000-4000-8000-000000000003'$$, '%cannot be un-marked');
update public.grievances set findings = 'Night staffing gap on two dates.', decision = 'Added a float CNA on nights; family informed in writing.',
  decision_sent_at = now() where case_id = '60000000-0000-4000-8000-000000000003';
update public.grievances set closed_at = now() where case_id = '60000000-0000-4000-8000-000000000003';
update public.cases set status = 'closed' where id = '60000000-0000-4000-8000-000000000003';
select test.expect_text('grievance case closed', (select status::text from public.cases where id = '60000000-0000-4000-8000-000000000003'), 'closed');
select test.expect('grievance audit rows (seed insert+update, 2 here)', (select count(*) from public.audit_log where entity = 'grievances'), 4);
rollback;

\echo '--- tenant integrity'
begin;
select test.expect_error('case cannot reference another facility''s contact',
  $$insert into public.cases (facility_id, contact_id, title, department) values
    ('20000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000001', 'x', 'Wellness')$$, '%foreign key%');
with i as (insert into public.knowledge (org_id, facility_id, topic, answer)
     values ('10000000-0000-4000-8000-0000000000ff', '20000000-0000-4000-8000-000000000001', 't', 'a') returning org_id)
  select test.expect_text('org_id derived from facility (spoofed org ignored)', (select org_id::text from i), '10000000-0000-4000-8000-000000000001');
select test.expect_error('facility_id is immutable',
  $$update public.knowledge set facility_id = '20000000-0000-4000-8000-000000000002' where topic = 'Parking'$$, '%cannot change');
with i as (insert into public.messages (conversation_id, author, body) values ('50000000-0000-4000-8000-000000000001', 'ai', 'hi') returning facility_id)
  select test.expect_text('message facility derived from conversation', (select facility_id::text from i), '20000000-0000-4000-8000-000000000001');
select test.expect_error('lead stage must be in pack',
  $$insert into public.leads (facility_id, name, stage) values ('20000000-0000-4000-8000-000000000002', 'x', 'Bed offered')$$, 'Unknown admissions stage%');
with i as (insert into public.leads (facility_id, name, stage) values ('20000000-0000-4000-8000-000000000002', 'x', 'tour scheduled') returning stage)
  select test.expect_text('lead stage canonicalised', (select stage from i), 'Tour scheduled');
select test.expect_error('family member contact must be in their facility',
  $$insert into public.members (user_id, org_id, role, facility_ids, contact_id) values
    ('a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', 'family', '{20000000-0000-4000-8000-000000000002}', '40000000-0000-4000-8000-000000000001')$$,
  'members: contact must belong%');
rollback;

\echo '--- audit log is append-only'
begin;
select test.expect_error('postgres cannot update audit', $$update public.audit_log set action = 'x'$$, 'audit_log is append-only');
select test.expect_error('postgres cannot delete audit', $$delete from public.audit_log$$, 'audit_log is append-only');
select test.expect_error('postgres cannot truncate audit', $$truncate public.audit_log$$, 'audit_log is append-only');
rollback;
begin; select test.login(null, 'service_role');
select test.expect_error('service_role cannot update audit', $$update public.audit_log set action = 'x'$$, 'permission denied%');
select test.expect_error('service_role cannot delete audit', $$delete from public.audit_log$$, 'permission denied%');
with i as (insert into public.audit_log (org_id, actor, action, entity)
  values ('10000000-0000-4000-8000-000000000001', 'svc:test', 'ai_reply', 'conversations') returning 1)
  select test.expect('service_role can append audit', (select count(*) from i), 1);
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('owner cannot insert audit',
  $$insert into public.audit_log (org_id, actor, action, entity) values ('10000000-0000-4000-8000-000000000001', 'x', 'x', 'x')$$, 'permission denied%');
rollback;

\echo '--- audit trigger records actor'
begin; select test.login(null, 'service_role');
update public.call_offs set status = 'offered' where id = '90000000-0000-4000-8000-000000000001';
select test.expect_text('service actor from header', (select actor from public.audit_log where entity = 'call_offs' order by id desc limit 1), 'svc:test-suite');
select test.expect_text('changed values recorded', (select detail -> 'values' -> 'status' ->> 'new' from public.audit_log where entity = 'call_offs' order by id desc limit 1), 'offered');
select test.expect_text('free text never recorded', (select (detail -> 'values' ? 'reason')::text from public.audit_log where entity = 'call_offs' order by id desc limit 1), 'false');
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000003');
-- (0004) a grievance needs its written decision before it can be resolved
update public.grievances set decision = 'Added a float CNA on nights; family informed in writing.'
 where case_id = '60000000-0000-4000-8000-000000000003';
update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000003';
select test.expect('director update logged as user', (select count(*) from public.case_events
  where case_id = '60000000-0000-4000-8000-000000000003' and kind = 'status' and actor = 'user:a0000000-0000-4000-8000-000000000003'), 1);
rollback;

\echo '--- passcodes'
begin; select test.login(null, 'service_role');
select test.expect_text('correct passcode', public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '4821'), 'verified');
select test.expect_text('wrong passcode', public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0000'), 'invalid');
select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0001');
select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0002');
select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0003');
select public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '0004');
select test.expect_text('locked after 5 failures', public.verify_contact_passcode('40000000-0000-4000-8000-000000000001', '4821'), 'locked');
select test.expect_text('no passcode on file', public.verify_contact_passcode('40000000-0000-4000-8000-000000000004', '1234'), 'no_passcode');
select test.expect('verify attempts audited', (select count(*) from public.audit_log where action = 'passcode_verify'), 8);
rollback;

\echo '--- reviews need approval'
begin; select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot post a 2-star reply unapproved',
  $$update public.reviews set reply = 'Sorry', reply_status = 'posted' where rating = 2$$, '%need manager approval%');
select test.expect_error('staff cannot approve',
  $$update public.reviews set approved_by = 'a0000000-0000-4000-8000-000000000005', reply_status = 'approved' where rating = 2$$, 'Approver must be%');
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000003');
with u as (update public.reviews set approved_by = 'a0000000-0000-4000-8000-000000000003', reply_status = 'posted' where rating = 2 returning replied_at)
  select test.expect('director approves and posts', (select count(*) from u where replied_at is not null), 1);
rollback;

\echo '--- family rating RPC'
begin; select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('cannot rate unresolved case', $$select public.rate_case('60000000-0000-4000-8000-000000000001', 5)$$, '%not resolved yet');
rollback;
begin;
update public.cases set status = 'resolved' where id = '60000000-0000-4000-8000-000000000001';
select test.login('a0000000-0000-4000-8000-000000000007');
select public.rate_case('60000000-0000-4000-8000-000000000001', 4);
select test.expect('family rated own resolved case', (select satisfaction from public.cases where id = '60000000-0000-4000-8000-000000000001'), 4);
select test.expect_error('family cannot rate another family''s case', $$select public.rate_case('60000000-0000-4000-8000-000000000002', 1)$$, 'case not found');
rollback;


\echo '--- edge-function write paths (service_role, as the functions issue them)'
begin; select test.login(null, 'service_role');
select set_config('request.headers', '{"x-evenline-actor": "ai:concierge"}', true);
with c as (insert into public.conversations (facility_id, channel, contact_id, external_ref, language)
           values ('20000000-0000-4000-8000-000000000001', 'voice', '40000000-0000-4000-8000-000000000001', 'CA-test-1', 'en') returning org_id)
  select test.expect_text('voice conversation org derived', (select org_id::text from c), '10000000-0000-4000-8000-000000000001');
select test.expect_error('one conversation per CallSid',
  $$insert into public.conversations (facility_id, channel, external_ref) values ('20000000-0000-4000-8000-000000000001', 'voice', 'CA-test-1')$$, '%duplicate key%');
insert into public.messages (conversation_id, author, body, external_ref)
  select id, 'caller', 'hello', 'CA-test-1:1' from public.conversations where external_ref = 'CA-test-1';
select test.expect_error('Twilio retry of the same turn is rejected (23505)',
  $$insert into public.messages (conversation_id, author, body, external_ref)
    select id, 'caller', 'hello', 'CA-test-1:1' from public.conversations where external_ref = 'CA-test-1'$$, '%duplicate key%');
with c as (insert into public.cases (facility_id, conversation_id, contact_id, resident_id, title, category, department, priority, source)
           select facility_id, id, contact_id, '30000000-0000-4000-8000-000000000001', 'Emergency: fall with injury', 'emergency', 'Nursing', 'P1', 'ai'
           from public.conversations where external_ref = 'CA-test-1' returning id, sla_due_at, created_at)
  select test.expect('AI P1 case due in 15 min', (select extract(epoch from sla_due_at - created_at)::bigint from c), 900);
select test.expect_text('trigger actor is the function', (select actor from public.case_events where kind = 'created' order by at desc limit 1), 'svc:ai:concierge');
insert into public.case_events (case_id, facility_id, actor, kind, body, detail)
  select id, facility_id, 'svc:ai:concierge', 'notification', 'Emergency page sent', '{"sms": 2}' from public.cases where title = 'Emergency: fall with injury';
insert into public.outbound_messages (facility_id, channel, to_address, purpose, related_entity, related_id, body, status)
  select facility_id, 'sms', '+16155550111', 'emergency_page', 'cases', id, 'x', 'queued' from public.cases where title = 'Emergency: fall with injury';
select test.expect('outbound logged with org', (select count(*) from public.outbound_messages where org_id is not null and purpose = 'emergency_page'), 1);
with r as (update public.cases set review_requested_at = now() where id = '60000000-0000-4000-8000-000000000004' and review_requested_at is null returning 1)
  select test.expect('review claim succeeds once', (select count(*) from r), 1);
with r as (update public.cases set review_requested_at = now() where id = '60000000-0000-4000-8000-000000000004' and review_requested_at is null returning 1)
  select test.expect('second review claim is a no-op', (select count(*) from r), 0);
insert into public.call_off_offers (facility_id, call_off_id, contact_id, rank) values
  ('20000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000022', 1),
  ('20000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000023', 2)
  on conflict (call_off_id, contact_id) do nothing;
with w as (update public.call_offs set status = 'covered', covered_by = '40000000-0000-4000-8000-000000000022', covered_at = now()
           where id = '90000000-0000-4000-8000-000000000001' and status in ('open', 'offered', 'uncovered') returning 1)
  select test.expect('first YES wins', (select count(*) from w), 1);
with w as (update public.call_offs set status = 'covered', covered_by = '40000000-0000-4000-8000-000000000023', covered_at = now()
           where id = '90000000-0000-4000-8000-000000000001' and status in ('open', 'offered', 'uncovered') returning 1)
  select test.expect('second YES loses', (select count(*) from w), 0);
with e as (update public.cases set escalation_level = 1, last_escalated_at = now()
           where id = '60000000-0000-4000-8000-000000000001' and escalation_level = 0 returning 1)
  select test.expect('escalation claim', (select count(*) from e), 1);
with e as (update public.cases set escalation_level = 1, last_escalated_at = now()
           where id = '60000000-0000-4000-8000-000000000001' and escalation_level = 0 returning 1)
  select test.expect('concurrent escalation claim is a no-op', (select count(*) from e), 0);
select test.expect_text('route_intent (pack)', public.route_intent('20000000-0000-4000-8000-000000000002', 'tour_request'), 'Sales');
select test.expect_text('route_intent (unknown -> other)', public.route_intent('20000000-0000-4000-8000-000000000001', 'nope'), 'Business Office');
rollback;

\echo 'ALL TESTS PASSED'
