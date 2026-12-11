-- Tour hosts, open slots, booking / reschedule / cancel, calendar connections and feeds (SPEC 3.8; migration 0011).
-- The slot checks use the SPEC 9.2 N2.1 data in a coming week (Monday = the Monday of the week of today + 7 days) at
-- Willow Ridge, which has no seeded hosts. Runs after 10-61. Each block rolls back.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

create function test.mon() returns date language sql stable as $$ select date_trunc('week', current_date + 7)::date $$;
create function test.at(p_day integer, p_time text) returns timestamptz language sql stable as $$
  select ((test.mon() + p_day) + p_time::time) at time zone 'America/Chicago'
$$;
-- Open starts as 'Dy HH24:MI host-initial', comma-separated.
create function test.slots(p_from timestamptz default null, p_days integer default 3) returns text language sql stable as $$
  select coalesce(string_agg(to_char(s.starts_at at time zone 'America/Chicago', 'Dy HH24:MI') || ' ' || left(s.host_name, 1), ', ' order by s.starts_at), '')
    from public.open_tour_slots('20000000-0000-4000-8000-000000000004', coalesce(p_from, test.at(0, '09:00')), p_days) s
$$;
grant execute on function test.mon(), test.at(integer, text), test.slots(timestamptz, integer) to authenticated, service_role;

\echo '--- 0011: open_tour_slots (SPEC 9.2 N2.1)'
begin;
update public.facilities set settings = settings || '{"holidays": []}' where id = '20000000-0000-4000-8000-000000000004';
insert into public.tour_hosts (id, facility_id, name, tour_minutes, buffer_minutes, tours_per_slot, created_at) values
  ('c1000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-000000000004', 'Ava Host', 45, 15, 1, now() - interval '2 days');
insert into public.tour_availability (host_id, dow, start_time, end_time) values
  ('c1000000-0000-4000-8000-0000000000a1', 2, '10:00', '12:00'),
  ('c1000000-0000-4000-8000-0000000000a1', 2, '14:00', '16:00'),
  ('c1000000-0000-4000-8000-0000000000a1', 3, '11:00', '12:00');
select test.expect_text('Tue 10:00, 11:00, 14:00, 15:00 and Wed 11:00', test.slots(),
  'Tue 10:00 A, Tue 11:00 A, Tue 14:00 A, Tue 15:00 A, Wed 11:00 A');
select test.expect_text('same algorithm as the line: 45 min tours with 15 min buffer end on time',
  (select to_char(ends_at at time zone 'America/Chicago', 'HH24:MI') from public.open_tour_slots('20000000-0000-4000-8000-000000000004', test.at(0, '09:00'), 3) limit 1), '10:45');
savepoint s;
insert into public.oauth_connections (id, facility_id, host_id, provider, account_email) values
  ('c2000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-0000000000a1', 'google_calendar', 'ava.host@example.com');
insert into public.calendar_busy (host_id, connection_id, starts_at, ends_at)
values ('c1000000-0000-4000-8000-0000000000a1', 'c2000000-0000-4000-8000-0000000000a1', test.at(1, '10:30'), test.at(1, '11:00'));
select test.expect_text('a busy block Tue 10:30-11:00 removes Tue 10:00 and 11:00 (buffer)', test.slots(),
  'Tue 14:00 A, Tue 15:00 A, Wed 11:00 A');
rollback to savepoint s;
insert into public.tour_exceptions (host_id, on_date, kind) values ('c1000000-0000-4000-8000-0000000000a1', test.mon() + 1, 'time_off');
select test.expect_text('a full-day time off on Tuesday removes Tuesday', test.slots(), 'Wed 11:00 A');
rollback to savepoint s;
insert into public.tour_exceptions (host_id, on_date, start_time, end_time, kind)
values ('c1000000-0000-4000-8000-0000000000a1', test.mon() + 1, '14:30', '15:10', 'time_off');
select test.expect_text('a partial time off removes only the slots it overlaps', test.slots(),
  'Tue 10:00 A, Tue 11:00 A, Wed 11:00 A');
rollback to savepoint s;
insert into public.tour_exceptions (host_id, on_date, start_time, end_time, kind)
values ('c1000000-0000-4000-8000-0000000000a1', test.mon(), '16:00', '17:00', 'extra');
select test.expect_text('an extra window adds a Monday slot', test.slots(),
  'Mon 16:00 A, Tue 10:00 A, Tue 11:00 A, Tue 14:00 A, Tue 15:00 A, Wed 11:00 A');
rollback to savepoint s;
update public.facilities set settings = settings || jsonb_build_object('holidays', jsonb_build_array(to_char(test.mon() + 1, 'YYYY-MM-DD')))
 where id = '20000000-0000-4000-8000-000000000004';
select test.expect_text('a building holiday removes the day', test.slots(), 'Wed 11:00 A');
rollback to savepoint s;
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f2', '20000000-0000-4000-8000-000000000004', 'Pat Dunmore', 'Inquiry', 'phone');
insert into public.tours (lead_id, at, duration_minutes, host_id) values ('70000000-0000-4000-8000-0000000000f2', test.at(1, '14:00'), 45, 'c1000000-0000-4000-8000-0000000000a1');
select test.expect_text('one tour per slot: a booked Tue 14:00 takes 14:00 only', test.slots(),
  'Tue 10:00 A, Tue 11:00 A, Tue 15:00 A, Wed 11:00 A');
update public.tour_hosts set tours_per_slot = 2 where id = 'c1000000-0000-4000-8000-0000000000a1';
select test.expect_text('tours per slot 2 keeps Tue 14:00', test.slots(),
  'Tue 10:00 A, Tue 11:00 A, Tue 14:00 A, Tue 15:00 A, Wed 11:00 A');
update public.tour_hosts set tours_per_slot = 1 where id = 'c1000000-0000-4000-8000-0000000000a1';
update public.tours set status = 'cancelled' where lead_id = '70000000-0000-4000-8000-0000000000f2';
select test.expect_text('a cancelled tour frees its slot', test.slots(),
  'Tue 10:00 A, Tue 11:00 A, Tue 14:00 A, Tue 15:00 A, Wed 11:00 A');
rollback to savepoint s;
-- Two hosts free at the same start: one slot, for the host with fewer tours that day (tie: host order).
insert into public.tour_hosts (id, facility_id, name, created_at) values
  ('c1000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-000000000004', 'Ben Host', now() - interval '1 day');
insert into public.tour_availability (host_id, dow, start_time, end_time) values ('c1000000-0000-4000-8000-0000000000b1', 2, '10:00', '12:00');
select test.expect_text('tie: the first host', test.slots(), 'Tue 10:00 A, Tue 11:00 A, Tue 14:00 A, Tue 15:00 A, Wed 11:00 A');
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f2', '20000000-0000-4000-8000-000000000004', 'Pat Dunmore', 'Inquiry', 'phone');
insert into public.tours (lead_id, at, duration_minutes, host_id) values ('70000000-0000-4000-8000-0000000000f2', test.at(1, '15:00'), 45, 'c1000000-0000-4000-8000-0000000000a1');
select test.expect_text('Ava has a tour on Tuesday, so Ben takes the shared starts', test.slots(), 'Tue 10:00 B, Tue 11:00 B, Tue 14:00 A, Wed 11:00 A');
select test.expect_text('p_host limits the slots to one host', (select string_agg(to_char(starts_at at time zone 'America/Chicago', 'Dy HH24:MI'), ', ' order by starts_at)
  from public.open_tour_slots('20000000-0000-4000-8000-000000000004', test.at(0, '09:00'), 3, 'c1000000-0000-4000-8000-0000000000a1')),
  'Tue 10:00, Tue 11:00, Tue 14:00, Wed 11:00');
rollback to savepoint s;
-- Lead time: nothing starts before now + tours.lead_minutes (default 120).
insert into public.tour_exceptions (host_id, on_date, start_time, end_time, kind) values
  ('c1000000-0000-4000-8000-0000000000a1', (now() at time zone 'America/Chicago')::date, '00:00', '23:59', 'extra'),
  ('c1000000-0000-4000-8000-0000000000a1', (now() at time zone 'America/Chicago')::date + 1, '00:00', '23:59', 'extra');
select test.expect('lead 120 min: the first open start is 2-3 h away',
  (select (min(starts_at) >= now() + interval '120 minutes' and min(starts_at) < now() + interval '181 minutes')::int
     from public.open_tour_slots('20000000-0000-4000-8000-000000000004', now(), 2)), 1);
update public.facilities set settings = settings || jsonb_build_object('tours', coalesce(settings -> 'tours', '{}') || '{"lead_minutes": 0}')
 where id = '20000000-0000-4000-8000-000000000004';
select test.expect('lead 0: the first open start is within the hour',
  (select (min(starts_at) >= now() and min(starts_at) < now() + interval '61 minutes')::int
     from public.open_tour_slots('20000000-0000-4000-8000-000000000004', now(), 2)), 1);
rollback;

\echo '--- 0011: booking, reschedule, cancel'
begin;
update public.facilities set settings = settings || '{"holidays": []}' where id = '20000000-0000-4000-8000-000000000004';
insert into public.tour_hosts (id, facility_id, name, created_at) values
  ('c1000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-000000000004', 'Ava Host', now() - interval '2 days'),
  ('c1000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-000000000004', 'Ben Host', now() - interval '1 day');
insert into public.tour_availability (host_id, dow, start_time, end_time) values
  ('c1000000-0000-4000-8000-0000000000a1', 2, '10:00', '12:00'),
  ('c1000000-0000-4000-8000-0000000000b1', 2, '10:00', '12:00');
insert into public.leads (id, facility_id, name, stage, source) values
  ('70000000-0000-4000-8000-0000000000f2', '20000000-0000-4000-8000-000000000004', 'Pat Dunmore', 'Inquiry', 'phone'),
  ('70000000-0000-4000-8000-0000000000f3', '20000000-0000-4000-8000-000000000004', 'Lee Ortiz', 'Inquiry', 'phone'),
  ('70000000-0000-4000-8000-0000000000f4', '20000000-0000-4000-8000-000000000004', 'Sam Rowe', 'Inquiry', 'phone');
select test.login(null, 'service_role');
create temp table b62 (n integer, id uuid) on commit drop;
insert into b62 select 1, public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f2', test.at(1, '10:00'));
insert into b62 select 2, public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f3', test.at(1, '10:00'));
select test.expect_text('two bookings at the same start get the two hosts',
  (select string_agg(h.name, ', ' order by b.n) from b62 b join public.tours t on t.id = b.id join public.tour_hosts h on h.id = t.host_id),
  'Ava Host, Ben Host');
select test.expect('...45-minute AI bookings with a stable iCalendar UID at sequence 0',
  (select count(*) from b62 b join public.tours t on t.id = b.id
    where t.booked_by = 'ai' and t.status = 'scheduled' and t.duration_minutes = 45 and t.ical_sequence = 0
      and t.ical_uid ~ '^tour-[0-9a-f-]{36}@mosesagentic\.com$'), 2);
select test.expect_error('a third booking at that start is refused',
  $$select public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f4', test.at(1, '10:00'))$$,
  'That time is no longer open');
select test.expect_error('a start that is not a slot is refused',
  $$select public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f4', test.at(1, '10:20'))$$,
  'That time is no longer open');
select test.expect_error('a named host who is not free is refused',
  $$select public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f4', test.at(1, '10:00'), null, 'in_person', 'c1000000-0000-4000-8000-0000000000a1')$$,
  'That time is no longer open');
create temp table u62 on commit drop as select id, ical_uid, ical_sequence, at from public.tours where id = (select id from b62 where n = 1);
select public.reschedule_tour((select id from u62), test.at(1, '11:00'));
select test.expect('reschedule keeps the UID, increments SEQUENCE, records the old time and re-arms the reminder',
  (select (t.ical_uid = u.ical_uid and t.ical_sequence = u.ical_sequence + 1 and t.rescheduled_from = u.at
           and t.at = test.at(1, '11:00') and t.reminder_sent_at is null)::int
     from public.tours t join u62 u on u.id = t.id), 1);
select test.expect_error('reschedule into a taken slot is refused',
  $$select public.reschedule_tour((select id from b62 where n = 2), test.at(1, '11:00'), 'c1000000-0000-4000-8000-0000000000a1')$$,
  'That time is no longer open');
grant select on b62, u62 to authenticated;
select public.cancel_tour((select id from u62), 'Family plans changed');
select test.expect('cancel sets cancelled_at and the reason and increments SEQUENCE again',
  (select (t.status = 'cancelled' and t.cancelled_at is not null and t.cancel_reason = 'Family plans changed'
           and t.ical_sequence = u.ical_sequence + 2 and t.ical_uid = u.ical_uid)::int from public.tours t join u62 u on u.id = t.id), 1);
select test.expect_error('a cancelled tour cannot be cancelled again',
  $$select public.cancel_tour((select id from u62), 'x')$$, 'Only a booked tour can be cancelled%');
select test.login('a0000000-0000-4000-8000-000000000001');
update public.tours set ical_uid = 'tour-forged@example.com', at = test.at(1, '11:00') where id = (select id from b62 where n = 2);
select test.expect('staff edits keep the UID and bump SEQUENCE',
  (select (ical_uid <> 'tour-forged@example.com' and ical_sequence = 1)::int from public.tours where id = (select id from b62 where n = 2)), 1);
select test.expect_error('clients cannot call book_tour_slot',
  $$select public.book_tour_slot('20000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-0000000000f4', test.at(1, '11:00'))$$, 'permission denied%');
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('a director of another building cannot cancel this tour',
  $$select public.cancel_tour((select id from b62 where n = 2), 'x')$$, 'tour not found');
rollback;

\echo '--- 0011: hosts, connections, busy blocks and feeds'
begin;
select test.expect('seed: 5 hosts (Cedar Glen 2, The Laurel 2, Juniper House 1)',
  (select count(*) from public.tour_hosts h join public.facilities f on f.id = h.facility_id
    where (f.id, (select count(*) from public.tour_hosts x where x.facility_id = f.id)) in
          (('20000000-0000-4000-8000-000000000001'::uuid, 2), ('20000000-0000-4000-8000-000000000002'::uuid, 2), ('20000000-0000-4000-8000-000000000003'::uuid, 1))), 5);
select test.expect('seed: calendar connections hold no tokens', (select count(*) from public.oauth_secrets), 0);
select test.expect('seed: every booked tour has a host', (select count(*) from public.tours where host_id is null), 0);
select test.expect('calendar_busy has no title or attendee column',
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'calendar_busy'
      and column_name ~ '(title|summary|subject|attendee|description|location)'), 0);
select test.expect('cedar has open slots in the next 14 days', (select (count(*) > 0)::int from public.open_tour_slots('20000000-0000-4000-8000-000000000001')), 1);
select test.expect('no Cedar Glen slot for Dana overlaps her busy blocks (with buffer)',
  (select count(*) from public.open_tour_slots('20000000-0000-4000-8000-000000000001', now(), null, 'c1000000-0000-4000-8000-000000000001') s
     join public.calendar_busy b on b.host_id = 'c1000000-0000-4000-8000-000000000001'
      and b.starts_at < s.ends_at + interval '15 minutes' and b.ends_at > s.starts_at - interval '15 minutes'), 0);
select test.expect('no Laurel slot for Marisol on her day off',
  (select count(*) from public.open_tour_slots('20000000-0000-4000-8000-000000000002', now(), null, 'c1000000-0000-4000-8000-000000000003') s
    where (s.starts_at at time zone 'America/Chicago')::date = current_date + 1), 0);
insert into public.oauth_secrets (connection_id, ciphertext, iv) values ('c2000000-0000-4000-8000-000000000001', 'AAAA', 'BBBB');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('oauth_secrets are not selectable by signed-in users (not even the owner)',
  $$select count(*) from public.oauth_secrets$$, 'permission denied%');
select test.expect('the owner sees connections (no secrets)', (select count(*) from public.oauth_connections), 3);
select test.expect_error('connections are created by the service role only',
  $$insert into public.oauth_connections (facility_id, host_id, provider) values ('20000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002', 'google_calendar')$$,
  'permission denied%');
select test.expect_error('clients cannot write busy blocks',
  $$insert into public.calendar_busy (host_id, connection_id, starts_at, ends_at) values ('c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', now(), now() + interval '1 hour')$$,
  'permission denied%');
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect('family members see no hosts', (select count(*) from public.tour_hosts), 0);
select test.expect('...no connections', (select count(*) from public.oauth_connections), 0);
select test.expect('...and no busy blocks', (select count(*) from public.calendar_busy), 0);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('staff see their building''s hosts', (select count(*) from public.tour_hosts), 2);
select test.expect_error('staff cannot add a host',
  $$insert into public.tour_hosts (facility_id, name) values ('20000000-0000-4000-8000-000000000001', 'New Host')$$, 'Only an administrator or director adds tour hosts');
with u as (update public.tour_availability set end_time = '18:00' returning 1)
  select test.expect('staff cannot edit another host''s windows', (select count(*) from u), 0);
select test.login(null, 'service_role');
update public.tour_hosts set user_id = 'a0000000-0000-4000-8000-000000000005' where id = 'c1000000-0000-4000-8000-000000000002';
select test.login('a0000000-0000-4000-8000-000000000005');
with u as (update public.tour_availability set end_time = '18:00' where host_id = 'c1000000-0000-4000-8000-000000000002' and dow = 2 returning 1)
  select test.expect('a host edits their own windows', (select count(*) from u), 1);
insert into public.tour_exceptions (host_id, on_date, kind, note) values ('c1000000-0000-4000-8000-000000000002', current_date + 9, 'time_off', 'Vacation');
select test.expect('...and adds their own day off', (select count(*) from public.tour_exceptions where note = 'Vacation'), 1);
update public.tour_hosts set user_id = 'a0000000-0000-4000-8000-000000000003', tour_minutes = 60 where id = 'c1000000-0000-4000-8000-000000000002';
select test.expect('...edits their own settings but cannot hand the row to someone else',
  (select (user_id = 'a0000000-0000-4000-8000-000000000005' and tour_minutes = 60)::int from public.tour_hosts where id = 'c1000000-0000-4000-8000-000000000002'), 1);
select test.expect_error('a window must end after it starts',
  $$insert into public.tour_availability (host_id, dow, start_time, end_time) values ('c1000000-0000-4000-8000-000000000002', 1, '12:00', '11:00')$$, '%check%');
select test.expect_error('a host cannot raise how many tours they give at once',
  $$update public.tour_hosts set tours_per_slot = 3 where id = 'c1000000-0000-4000-8000-000000000002'$$,
  'Only an administrator or director changes how many tours a host gives at once');
select test.login(null, 'service_role');
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f6', '20000000-0000-4000-8000-000000000001', 'Gordon Pell', 'Referral', 'phone');
select test.login('a0000000-0000-4000-8000-000000000005');
insert into public.tours (lead_id, at, duration_minutes, host_id)
values ('70000000-0000-4000-8000-0000000000f6', date_trunc('hour', now()) + interval '6 days', 45, 'c1000000-0000-4000-8000-000000000002');
select test.expect_error('staff cannot book a host over capacity by hand (overlapping live tour)',
  $$insert into public.tours (lead_id, at, duration_minutes, host_id)
    values ('70000000-0000-4000-8000-0000000000f6', date_trunc('hour', now()) + interval '6 days 30 minutes', 45, 'c1000000-0000-4000-8000-000000000002')$$,
  'That host already has a tour at that time');
select test.expect_error('...nor inside the host''s 15 minute buffer after it (the line would not offer it either)',
  $$insert into public.tours (lead_id, at, duration_minutes, host_id)
    values ('70000000-0000-4000-8000-0000000000f6', date_trunc('hour', now()) + interval '6 days 50 minutes', 45, 'c1000000-0000-4000-8000-000000000002')$$,
  'That host already has a tour at that time');
select test.expect_error('...nor ending inside the buffer before it',
  $$insert into public.tours (lead_id, at, duration_minutes, host_id)
    values ('70000000-0000-4000-8000-0000000000f6', date_trunc('hour', now()) + interval '5 days 23 hours 5 minutes', 45, 'c1000000-0000-4000-8000-000000000002')$$,
  'That host already has a tour at that time');
insert into public.tours (lead_id, at, duration_minutes, host_id)
values ('70000000-0000-4000-8000-0000000000f6', date_trunc('hour', now()) + interval '6 days 1 hour', 45, 'c1000000-0000-4000-8000-000000000002');
select test.expect('...a tour after the tour and its buffer is fine',
  (select count(*) from public.tours where lead_id = '70000000-0000-4000-8000-0000000000f6'), 2);
select test.expect_error('...and a tour cannot be moved onto another one',
  $$update public.tours set at = date_trunc('hour', now()) + interval '6 days 15 minutes'
     where lead_id = '70000000-0000-4000-8000-0000000000f6' and at = date_trunc('hour', now()) + interval '6 days 1 hour'$$,
  'That host already has a tour at that time');
select test.login('a0000000-0000-4000-8000-000000000003');
update public.tour_hosts set tours_per_slot = 2 where id = 'c1000000-0000-4000-8000-000000000002';
select test.expect('a director may let a host give two at once',
  (select tours_per_slot from public.tour_hosts where id = 'c1000000-0000-4000-8000-000000000002'), 2);
rollback;

\echo '--- 0011: a tour with no host, booked by hand, has the building as its host (max_concurrent, end to end like the line)'
begin; select test.login(null, 'service_role');
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f7', '20000000-0000-4000-8000-000000000001', 'Rosalind Fairchild', 'Referral', 'phone');
select test.login('a0000000-0000-4000-8000-000000000005');
insert into public.tours (lead_id, at, duration_minutes)
values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days', 45);
select test.expect_error('staff cannot put a second tour with no host on top of it (Cedar Glen: tours.max_concurrent 1)',
  $$insert into public.tours (lead_id, at, duration_minutes)
    values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days 30 minutes', 45)$$,
  'The building already has a tour with no host at that time');
select test.expect_error('...nor one that ends inside it',
  $$insert into public.tours (lead_id, at, duration_minutes)
    values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '5 days 23 hours 30 minutes', 45)$$,
  'The building already has a tour with no host at that time');
insert into public.tours (lead_id, at, duration_minutes)
values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days 1 hour', 45);
insert into public.tours (lead_id, at, duration_minutes, host_id)
values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days', 30, 'c1000000-0000-4000-8000-000000000002');
select test.expect('after the tour is fine, and a host''s own tour at the same time is the host''s capacity',
  (select count(*) from public.tours where lead_id = '70000000-0000-4000-8000-0000000000f7'), 3);
select test.expect_error('a tour with no host cannot be moved onto another one',
  $$update public.tours set at = date_trunc('hour', now()) + interval '6 days 15 minutes'
     where lead_id = '70000000-0000-4000-8000-0000000000f7' and host_id is null and at = date_trunc('hour', now()) + interval '6 days 1 hour'$$,
  'The building already has a tour with no host at that time');
select test.expect_error('...nor taken off its host onto a taken time',
  $$update public.tours set host_id = null where lead_id = '70000000-0000-4000-8000-0000000000f7' and host_id is not null$$,
  'The building already has a tour with no host at that time');
update public.tours set status = 'cancelled'
 where lead_id = '70000000-0000-4000-8000-0000000000f7' and host_id is null and at = date_trunc('hour', now()) + interval '6 days';
insert into public.tours (lead_id, at, duration_minutes)
values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days 10 minutes', 30);
select test.expect('a cancelled tour frees its time',
  (select count(*) from public.tours where lead_id = '70000000-0000-4000-8000-0000000000f7' and status in ('requested', 'scheduled')), 3);
reset role;
update public.facilities set settings = jsonb_set(settings, '{tours,max_concurrent}', '2') where id = '20000000-0000-4000-8000-000000000001';
select test.login('a0000000-0000-4000-8000-000000000005');
insert into public.tours (lead_id, at, duration_minutes)
values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days', 30);
select test.expect('tours.max_concurrent 2 lets two tours with no host overlap',
  (select count(*) from public.tours where lead_id = '70000000-0000-4000-8000-0000000000f7' and host_id is null
      and status in ('requested', 'scheduled')), 3);
select test.expect_error('...but not three',
  $$insert into public.tours (lead_id, at, duration_minutes)
    values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days 5 minutes', 30)$$,
  'The building already has 2 tours with no host at that time');
select test.login(null, 'service_role');
insert into public.tours (lead_id, at, duration_minutes)
values ('70000000-0000-4000-8000-0000000000f7', date_trunc('hour', now()) + interval '6 days 5 minutes', 30);
select test.expect('the line (service role) is not checked here: it books through book_tour_slot',
  (select count(*) from public.tours where lead_id = '70000000-0000-4000-8000-0000000000f7' and host_id is null
      and status in ('requested', 'scheduled')), 4);
rollback;

\echo '--- 0009: tours.slot_minutes 15-240 and tours.max_concurrent 1-50, whole numbers only (facilities_settings_r7_check)'
begin;
update public.tour_hosts set active = false where facility_id = '20000000-0000-4000-8000-000000000001';
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000fa', '20000000-0000-4000-8000-000000000001', 'Octavia Penrose', 'Referral', 'phone');
select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect_error(format('an admin cannot save tours.%s %s', x.k, x.v),
  format($q$update public.facilities set settings = jsonb_set(settings, '{tours,%s}', %L) where id = '20000000-0000-4000-8000-000000000001'$q$, x.k, x.v),
  '%facilities_settings_r7_check%')
  from (values ('slot_minutes', '10'), ('slot_minutes', '300'), ('slot_minutes', '0'), ('slot_minutes', '-1'), ('slot_minutes', '"abc"'),
               ('slot_minutes', '1.5'), ('slot_minutes', '14'), ('slot_minutes', '241'), ('slot_minutes', '"60"'),
               ('max_concurrent', '0'), ('max_concurrent', '-1'), ('max_concurrent', '"abc"'), ('max_concurrent', '1.5'),
               ('max_concurrent', '51'), ('max_concurrent', '300'), ('max_concurrent', '"2"')) x(k, v);
update public.facilities set settings = jsonb_set(jsonb_set(settings, '{tours,slot_minutes}', '240'), '{tours,max_concurrent}', '50')
 where id = '20000000-0000-4000-8000-000000000001';
select test.expect('...but tours.slot_minutes 240 and tours.max_concurrent 50 are saved',
  (select count(*) from public.facilities where id = '20000000-0000-4000-8000-000000000001'
      and settings @> '{"tours": {"slot_minutes": 240, "max_concurrent": 50}}'), 1);
select test.login(null, 'service_role');
create temp table bk (k integer, id uuid) on commit drop;
grant all on bk to authenticated;
insert into bk select 240, public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000fa',
  date_trunc('day', now()) + interval '6 days 8 hours', null);
select test.expect('...and the line books a 240-minute tour with no host',
  (select t.duration_minutes from public.tours t join bk on bk.id = t.id where bk.k = 240), 240);
select test.login('a0000000-0000-4000-8000-000000000002');
update public.facilities set settings = jsonb_set(jsonb_set(settings, '{tours,slot_minutes}', '15'), '{tours,max_concurrent}', '1')
 where id = '20000000-0000-4000-8000-000000000001';
select test.expect('tours.slot_minutes 15 and tours.max_concurrent 1 are saved',
  (select count(*) from public.facilities where id = '20000000-0000-4000-8000-000000000001'
      and settings @> '{"tours": {"slot_minutes": 15, "max_concurrent": 1}}'), 1);
select test.login(null, 'service_role');
insert into bk select 15, public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000fa',
  date_trunc('day', now()) + interval '7 days 10 hours', null);
select test.expect('...and the line books a 15-minute tour with no host',
  (select t.duration_minutes from public.tours t join bk on bk.id = t.id where bk.k = 15), 15);
select test.login('a0000000-0000-4000-8000-000000000002');
update public.facilities set settings = jsonb_set(jsonb_set(settings, '{tours,slot_minutes}', 'null'), '{tours,max_concurrent}', 'null')
 where id = '20000000-0000-4000-8000-000000000001';
select test.expect('null (use the default) is saved too',
  (select count(*) from public.facilities where id = '20000000-0000-4000-8000-000000000001'
      and settings @> '{"tours": {"slot_minutes": null, "max_concurrent": null}}'), 1);
rollback;

\echo '--- 0009/0011: a tours value stored before the check (0003 never read it) cannot stop bookings, and 0009 rewrites it'
begin;
-- A building as it could stand before 0009: the check is dropped inside this transaction only.
alter table public.facilities drop constraint facilities_settings_r7_check;
update public.tour_hosts set active = false where facility_id = '20000000-0000-4000-8000-000000000001';
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000fb', '20000000-0000-4000-8000-000000000001', 'Leopold Haverford', 'Referral', 'phone');
create temp table lg (n integer, v text, want integer, id uuid) on commit drop;
insert into lg (n, v, want) values (1, '10', 15), (2, '300', 240), (3, '0', 15), (4, '-1', 60), (5, '"abc"', 60), (6, '1.5', 60),
  (7, '" 45 "', 45), (8, '999999', 240);
do $$
declare
  r record;
begin
  for r in select * from lg order by n loop
    update public.facilities set settings = jsonb_set(settings, '{tours,slot_minutes}', r.v::jsonb) where id = '20000000-0000-4000-8000-000000000001';
    update lg set id = public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000fb',
                                             date_trunc('day', now()) + make_interval(days => 6 + r.n, hours => 10), null)
     where n = r.n;
  end loop;
end
$$;
select test.expect('a stored slot_minutes of 10, 300, 0, -1, "abc", 1.5, " 45 " or 999999 still books (no 23514 / 22P02)',
  (select count(*) from lg where id is not null), 8);
select test.expect_text('...clamped to 15-240, or the default 60 when it is no whole number',
  (select string_agg(l.v || '=' || t.duration_minutes, ' ' order by l.n) from lg l join public.tours t on t.id = l.id),
  (select string_agg(v || '=' || want, ' ' order by n) from lg));
create temp table lm (v text, a uuid, b uuid) on commit drop;
insert into lm (v) values ('0'), ('-1'), ('"abc"'), ('1.5');
do $$
declare
  r record;
  i integer := 0;
begin
  for r in select * from lm loop
    i := i + 1;
    update public.facilities set settings = jsonb_set(jsonb_set(settings, '{tours,max_concurrent}', r.v::jsonb), '{tours,slot_minutes}', '60')
     where id = '20000000-0000-4000-8000-000000000001';
    update lm set a = public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000fb',
                                            date_trunc('day', now()) + make_interval(days => 20 + i, hours => 10), null),
                  b = public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000fb',
                                            date_trunc('day', now()) + make_interval(days => 20 + i, hours => 10, mins => 30), null)
     where v = r.v;
  end loop;
end
$$;
select test.expect('a stored max_concurrent of 0, -1, "abc" or 1.5 reads as 1: the first tour books, an overlapping one is full (null)',
  (select count(*) from lm where a is not null and b is null), 4);
-- What 0009 does before it adds the check: rewrite such values the way book_tour_slot reads them.
select test.expect_text('facility_settings_r7_fix: out-of-range numbers and digit strings are clamped, anything else removed',
  (select string_agg(public.facility_settings_r7_fix(jsonb_build_object('tours', jsonb_build_object('slot_minutes', x.s::jsonb, 'max_concurrent', x.m::jsonb, 'virtual', true)))::text, ' | ' order by x.n)
     from (values (1, '300', '0'), (2, '10', '51'), (3, '"45"', '"two"'), (4, '1.5', '-1'), (5, '60', '2'), (6, 'null', '50')) x(n, s, m)),
  '{"tours": {"virtual": true, "slot_minutes": 240, "max_concurrent": 1}} | '
  || '{"tours": {"virtual": true, "slot_minutes": 15, "max_concurrent": 50}} | '
  || '{"tours": {"virtual": true, "slot_minutes": 45}} | '
  || '{"tours": {"virtual": true}} | '
  || '{"tours": {"virtual": true, "slot_minutes": 60, "max_concurrent": 2}} | '
  || '{"tours": {"virtual": true, "slot_minutes": null, "max_concurrent": 50}}');
select test.expect_text('...and leaves settings with no tours object alone', public.facility_settings_r7_fix('{"tours": "x", "sla": {"minor_days": 3}}')::text,
  '{"sla": {"minor_days": 3}, "tours": "x"}');
update public.facilities set settings = jsonb_set(jsonb_set(settings, '{tours,slot_minutes}', '300'), '{tours,max_concurrent}', '"two"')
 where id = '20000000-0000-4000-8000-000000000001';
update public.facilities set settings = jsonb_set(jsonb_set(settings, '{tours,slot_minutes}', '"45"'), '{tours,max_concurrent}', '0')
 where id = '20000000-0000-4000-8000-000000000002';
update public.facilities set settings = public.facility_settings_r7_fix(settings) where not public.facility_settings_r7_ok(settings);
alter table public.facilities add constraint facilities_settings_r7_check check (public.facility_settings_r7_ok(settings));
select test.expect_text('the 0009 steps then add the check: Cedar Glen 300 / "two" -> 240 / default, the second building "45" / 0 -> 45 / 1',
  (select string_agg(coalesce(settings #>> '{tours,slot_minutes}', '-') || ' / ' || coalesce(settings #>> '{tours,max_concurrent}', '-'), ', ' order by id)
     from public.facilities where id in ('20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002')),
  '240 / -, 45 / 1');
select test.expect('...and every building passes it', (select count(*) from public.facilities where not public.facility_settings_r7_ok(settings)), 0);
rollback;

\echo '--- 0011: a tours setting that is not a whole number (stored before the check) falls back to its default (no 22P02)'
begin;
alter table public.facilities drop constraint facilities_settings_r7_check;
update public.facilities set settings = jsonb_set(jsonb_set(settings, '{tours,max_concurrent}', '"two"'), '{tours,slot_minutes}', '"an hour"')
 where id = '20000000-0000-4000-8000-000000000001';
select test.expect('tours_setting_int: "two" is no number', coalesce(public.tours_setting_int('{"tours":{"max_concurrent":"two"}}', 'max_concurrent'), -1), -1);
select test.expect('...1.5 neither', coalesce(public.tours_setting_int('{"tours":{"max_concurrent":1.5}}', 'max_concurrent'), -1), -1);
select test.expect('...a number or a digit string is read', public.tours_setting_int('{"tours":{"max_concurrent":3}}', 'max_concurrent')
  + public.tours_setting_int('{"tours":{"max_concurrent":" 2 "}}', 'max_concurrent'), 5);
update public.tour_hosts set active = false where facility_id = '20000000-0000-4000-8000-000000000001';
select test.login(null, 'service_role');
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f9', '20000000-0000-4000-8000-000000000001', 'Winifred Ashby', 'Referral', 'phone');
create temp table nn (k text, id uuid) on commit drop;
grant all on nn to authenticated;
insert into nn select 'a', public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000f9', date_trunc('day', now()) + interval '6 days 10 hours', null);
insert into nn select 'b', public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000f9', date_trunc('day', now()) + interval '6 days 10 hours', null);
select test.expect('the line still books a tour with no host (max_concurrent "two" read as the default 1)', (select count(*) from nn where k = 'a' and id is not null), 1);
select test.expect('...for the default 60 minutes (slot_minutes "an hour")',
  (select duration_minutes from public.tours where id = (select id from nn where k = 'a')), 60);
select test.expect('...and a second tour at the same time is full, not an error', (select count(*) from nn where k = 'b' and id is null), 1);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff booking by hand get the capacity message, not invalid input syntax',
  $$insert into public.tours (lead_id, at, duration_minutes)
    values ('70000000-0000-4000-8000-0000000000f9', date_trunc('day', now()) + interval '6 days 10 hours 15 minutes', 30)$$,
  'The building already has a tour with no host at that time');
select public.reschedule_tour((select id from nn where k = 'a'), date_trunc('day', now()) + interval '6 days 12 hours');
select test.expect('...and reschedule_tour still moves it',
  (select count(*) from public.tours where id = (select id from nn where k = 'a') and at = date_trunc('day', now()) + interval '6 days 12 hours'), 1);
rollback;

\echo '--- 0011: staff can edit the line''s back-to-back tours in a building with no hosts (same rule as book_tour_slot)'
begin;
update public.tour_hosts set active = false where facility_id = '20000000-0000-4000-8000-000000000001';
select test.login(null, 'service_role');
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f8', '20000000-0000-4000-8000-000000000001', 'Theodora Wilkes', 'Referral', 'phone');
create temp table b2b (k text, id uuid) on commit drop;
grant all on b2b to authenticated;
insert into b2b select '10', public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000f8', date_trunc('day', now()) + interval '6 days 10 hours', 60);
insert into b2b select '11', public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000f8', date_trunc('day', now()) + interval '6 days 11 hours', 60);
insert into b2b select '13', public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000f8', date_trunc('day', now()) + interval '6 days 13 hours', 60);
insert into b2b select '14', public.book_tour_slot('20000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-0000000000f8', date_trunc('day', now()) + interval '6 days 14 hours', 60);
select test.expect('the line books 10:00, 11:00, 13:00 and 14:00 back to back', (select count(*) from b2b where id is not null), 4);
select test.login('a0000000-0000-4000-8000-000000000005');
update public.tours set duration_minutes = 50 where id = (select id from b2b where k = '11');
select test.expect('staff shorten the 11:00 tour', (select duration_minutes from public.tours where id = (select id from b2b where k = '11')), 50);
select public.reschedule_tour((select id from b2b where k = '10'), date_trunc('day', now()) + interval '6 days 12 hours');
select test.expect('staff move the 10:00 tour into the free 12:00 slot with reschedule_tour',
  (select count(*) from public.tours where id = (select id from b2b where k = '10') and at = date_trunc('day', now()) + interval '6 days 12 hours'), 1);
update public.tours set status = 'cancelled' where id = (select id from b2b where k = '13');
update public.tours set status = 'scheduled' where id = (select id from b2b where k = '13');
select test.expect('...and re-activate a cancelled one between two others',
  (select count(*) from public.tours where id = (select id from b2b where k = '13') and status = 'scheduled'), 1);
select test.expect_error('a real overlap is still refused',
  $$update public.tours set at = date_trunc('day', now()) + interval '6 days 13 hours 30 minutes' where id = (select id from b2b where k = '14')$$,
  'The building already has a tour with no host at that time');
select test.expect_error('...also through reschedule_tour',
  $$select public.reschedule_tour((select id from b2b where k = '14'), date_trunc('day', now()) + interval '6 days 12 hours 30 minutes')$$,
  'That time is no longer open');
rollback;

\echo '--- 0011: tour capacity is checked at READ COMMITTED only (REPEATABLE READ is refused, to retry)'
begin isolation level repeatable read;
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('a staff tour written at REPEATABLE READ is refused with a serialization failure',
  $$insert into public.tours (lead_id, at, duration_minutes)
    select id, date_trunc('hour', now()) + interval '9 days', 45 from public.leads
     where facility_id = '20000000-0000-4000-8000-000000000001' limit 1$$,
  'Tour times are checked at READ COMMITTED; retry the booking');
rollback;

begin; select test.login(null, 'service_role');
select test.expect('replace_calendar_busy swaps the window''s blocks (clipped to the window)',
  public.replace_calendar_busy('c2000000-0000-4000-8000-000000000001', now(), now() + interval '14 days',
    jsonb_build_array(jsonb_build_object('start', now() + interval '1 day', 'end', now() + interval '1 day 1 hour'),
                      jsonb_build_object('start', now() + interval '13 days 23 hours', 'end', now() + interval '15 days'),
                      jsonb_build_object('start', now() + interval '2 days', 'end', now() + interval '2 days'))), 2);
select test.expect('...leaving only the new blocks for that connection',
  (select count(*) from public.calendar_busy where connection_id = 'c2000000-0000-4000-8000-000000000001'), 2);
select test.expect('...and stamping the sync', (select (last_synced_at > now() - interval '1 minute' and status = 'active')::int
  from public.oauth_connections where id = 'c2000000-0000-4000-8000-000000000001'), 1);
select test.expect_error('a Business Profile connection has no busy blocks',
  $$select public.replace_calendar_busy('c2000000-0000-4000-8000-000000000003', now(), now() + interval '1 day', '[]')$$, 'calendar connection not found');
rollback;

begin;
select test.login('a0000000-0000-4000-8000-000000000003');
insert into public.calendar_feeds (org_id, user_id, scope, facility_ids, token_hash)
values ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'building', '{20000000-0000-4000-8000-000000000001}', repeat('a', 64));
select test.expect_error('the token hash is never readable back',
  $$select token_hash from public.calendar_feeds$$, 'permission denied%');
select test.expect('the director sees their feed', (select count(*) from public.calendar_feeds), 1);
select test.expect_error('a feed only for buildings the user works in',
  $$insert into public.calendar_feeds (org_id, user_id, scope, facility_ids, token_hash)
    values ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'mine', '{20000000-0000-4000-8000-000000000002}', repeat('b', 64))$$,
  'You can only subscribe to buildings you work in');
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect('another user does not see it', (select count(*) from public.calendar_feeds), 0);
select test.expect_error('staff cannot subscribe to every tour in the building',
  $$insert into public.calendar_feeds (org_id, user_id, scope, facility_ids, token_hash)
    values ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', 'building', '{20000000-0000-4000-8000-000000000001}', repeat('c', 64))$$,
  'Only an administrator or director can subscribe%');
select test.expect_error('nor create a feed in someone else''s name',
  $$insert into public.calendar_feeds (org_id, user_id, scope, facility_ids, token_hash)
    values ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'mine', '{20000000-0000-4000-8000-000000000001}', repeat('d', 64))$$,
  '%row-level security%');
insert into public.calendar_feeds (org_id, user_id, scope, facility_ids, token_hash)
values ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', 'mine', '{20000000-0000-4000-8000-000000000001}', repeat('e', 64));
select test.login(null, 'service_role');
insert into public.leads (id, facility_id, name, stage, source)
values ('70000000-0000-4000-8000-0000000000f5', '20000000-0000-4000-8000-000000000001', 'Patricia Dunmore', 'Referral', 'phone');
update public.tour_hosts set user_id = 'a0000000-0000-4000-8000-000000000005' where id = 'c1000000-0000-4000-8000-000000000002';
insert into public.tours (lead_id, at, duration_minutes, host_id) values
  ('70000000-0000-4000-8000-0000000000f5', now() + interval '3 days', 30, 'c1000000-0000-4000-8000-000000000002'),
  ('70000000-0000-4000-8000-0000000000f5', now() + interval '4 days', 45, 'c1000000-0000-4000-8000-000000000001');
insert into public.tours (lead_id, at, duration_minutes, host_id, status, cancelled_at) values
  ('70000000-0000-4000-8000-0000000000f5', now() + interval '5 days', 45, 'c1000000-0000-4000-8000-000000000001', 'cancelled', now() - interval '20 days');
select test.login(null, 'service_role');
select test.expect('a building feed lists the building''s live tours',
  (select count(*) from public.tour_feed_events(repeat('a', 64))), 2);
select test.expect_text('...labelled "first name + initial" only',
  (select string_agg(distinct lead_label, ',') from public.tour_feed_events(repeat('a', 64))), 'Patricia D.');
select test.expect('a "mine" feed lists only the host''s own tours', (select count(*) from public.tour_feed_events(repeat('e', 64))), 1);
select test.expect('an unknown token gets nothing', (select count(*) from public.tour_feed_events(repeat('f', 64))), 0);
select test.expect('the fetch is stamped', (select count(*) from public.calendar_feeds where token_hash = repeat('a', 64) and last_fetched_at is not null), 1);
select test.login('a0000000-0000-4000-8000-000000000003');
update public.calendar_feeds set revoked_at = now();
select test.login(null, 'service_role');
select test.expect('a revoked token gets nothing', (select count(*) from public.tour_feed_events(repeat('a', 64))), 0);
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('a revoked feed stays revoked',
  $$update public.calendar_feeds set revoked_at = null$$, 'A revoked feed stays revoked%');
select test.expect_error('clients cannot read feeds through the RPC',
  $$select * from public.tour_feed_events(repeat('e', 64))$$, 'permission denied%');
rollback;

\echo '--- 0011: erasure covers the new tables'
begin;
select set_config('evenline.erase_org', '10000000-0000-4000-8000-000000000001', true);
select test.expect('erase_org_records removes hosts, windows, connections, busy blocks, ratings and tasks',
  (select ((d ->> 'tour_hosts')::int = 5 and (d ->> 'tour_availability')::int > 0 and (d ->> 'oauth_connections')::int = 3
           and (d ->> 'calendar_busy')::int = 3 and (d ->> 'service_ratings')::int = 5 and (d ->> 'case_tasks')::int >= 2)::int
     from (select public.erase_org_records('10000000-0000-4000-8000-000000000001') as d) x), 1);
rollback;

\echo 'ALL TESTS PASSED'
