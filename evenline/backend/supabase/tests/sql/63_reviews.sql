-- Reviews inbox (SPEC 3.5, note 8 / decision G; migration 0012): Google stars stay 1-5, every Google reply is
-- approved by an owner, admin or director before it is posted, sync and report fields are server-owned, a report to
-- Google needs a listed reason and a written basis and happens once, one appeal only after no_violation, and no one
-- deletes a review. Runs after 10-62. Each block rolls back.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

\echo '--- 0012: seed and scale'
select test.expect('seed: four Google reviews', (select count(*) from public.reviews where source = 'google'), 4);
select test.expect('...three of them 1-3 stars', (select count(*) from public.reviews where source = 'google' and rating <= 3), 3);
select test.expect('seed: the new laurel 2-star review was alerted and waits for approval',
  (select count(*) from public.reviews where external_id = 'demo-g-1003' and alerted_at is not null and reply_status = 'pending_approval'
     and approved_by is null and lang = 'en' and google_update_time is not null), 1);
select test.expect('seed: the juniper 1-star review is reported, decision pending',
  (select count(*) from public.reviews where external_id = 'demo-g-1004' and report_status = 'decision_pending'
     and report_reason = 'conflict_of_interest' and length(report_basis) >= 20 and reported_at is not null and appealed_at is null), 1);
select test.expect('seed: every other review is not reported',
  (select count(*) from public.reviews where external_id <> 'demo-g-1004' and report_status <> 'not_reported'), 0);
begin; select test.login(null, 'service_role');
select test.expect_error('a Google rating stays 1-5 (6 refused)',
  $$insert into public.reviews (facility_id, source, external_id, rating) values ('20000000-0000-4000-8000-000000000001', 'google', 'x-6', 6)$$,
  '%reviews_rating_check%');
select test.expect_error('...and 10 refused (1-10 is only for our own ratings)',
  $$insert into public.reviews (facility_id, source, external_id, rating) values ('20000000-0000-4000-8000-000000000001', 'google', 'x-10', 10)$$,
  '%reviews_rating_check%');
select test.expect_error('...and 0 refused',
  $$insert into public.reviews (facility_id, source, external_id, rating) values ('20000000-0000-4000-8000-000000000001', 'google', 'x-0', 0)$$,
  '%reviews_rating_check%');
select test.expect_error('a report needs its reason, basis and time (table check)',
  $$insert into public.reviews (facility_id, source, external_id, rating, report_status)
    values ('20000000-0000-4000-8000-000000000001', 'google', 'x-r', 1, 'reported')$$, '%reviews_report_complete%');
select test.expect_error('a report status outside the list is refused',
  $$update public.reviews set report_status = 'hidden' where external_id = 'demo-g-1004'$$, '%reviews_report_status_check%');
rollback;

\echo '--- 0012: no one deletes a review'
begin; select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('the owner cannot delete a review',
  $$delete from public.reviews where external_id = 'demo-g-1002'$$, 'permission denied for table reviews');
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect_error('the admin cannot delete a review',
  $$delete from public.reviews where rating <= 3$$, 'permission denied for table reviews');
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('a director cannot delete a review',
  $$delete from public.reviews where external_id = 'demo-g-1002'$$, 'permission denied for table reviews');
rollback;
select test.expect('the reviews are all still there', (select count(*) from public.reviews), 4);

\echo '--- 0012: every Google reply is approved by an owner, admin or director first'
begin; select test.login(null, 'service_role');
insert into public.reviews (facility_id, source, external_id, rating, author, body, at, ai_draft, reply_status) values
  ('20000000-0000-4000-8000-000000000001', 'google', 'x-g5', 5, 'P. W.', 'Lovely staff.', now() - interval '2 hours',
   'Thank you for the kind words.', 'drafted'),
  ('20000000-0000-4000-8000-000000000001', 'google', 'x-g4', 4, 'T. S.', 'Good care, slow phones.', now() - interval '2 hours',
   'Thank you. We are working on the phones.', 'drafted'),
  ('20000000-0000-4000-8000-000000000001', 'caring', 'x-c5', 5, 'M. L.', 'Kind team.', now() - interval '2 hours',
   'Thank you!', 'drafted');
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot post a 5-star Google reply unapproved',
  $$update public.reviews set reply = ai_draft, reply_status = 'posted' where external_id = 'x-g5'$$,
  'Every Google reply needs manager approval (owner, admin or director) before it is posted');
select test.expect_error('...nor mark it approved without an approver',
  $$update public.reviews set reply = ai_draft, reply_status = 'approved' where external_id = 'x-g5'$$, 'Every Google reply needs manager approval%');
select test.expect_error('...nor post a 4-star one',
  $$update public.reviews set reply = ai_draft, reply_status = 'posted' where external_id = 'x-g4'$$, 'Every Google reply needs manager approval%');
select test.expect_error('a 2-star reply keeps the low-star message',
  $$update public.reviews set reply = ai_draft, reply_status = 'posted' where external_id = 'demo-g-1002'$$,
  'Replies to reviews rated 2 stars need manager approval first');
select test.expect_error('staff cannot approve',
  $$update public.reviews set approved_by = 'a0000000-0000-4000-8000-000000000005', reply_status = 'approved' where external_id = 'x-g5'$$,
  'Approver must be an owner, admin or director of this facility');
with u as (update public.reviews set reply = ai_draft, reply_status = 'pending_approval' where external_id = 'x-g5' returning 1)
  select test.expect('staff may send a Google reply for approval', (select count(*) from u), 1);
with u as (update public.reviews set reply = ai_draft, reply_status = 'posted' where external_id = 'x-c5' returning replied_at)
  select test.expect('a 4-5 star reply off Google is unchanged (no approval step)', (select count(*) from u where replied_at is not null), 1);
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('a director approves only as themselves',
  $$update public.reviews set approved_by = 'a0000000-0000-4000-8000-000000000001', reply_status = 'approved' where external_id = 'x-g5'$$,
  'You can only approve replies as yourself');
with u as (update public.reviews set approved_by = 'a0000000-0000-4000-8000-000000000003', reply_status = 'approved'
            where external_id = 'x-g5' returning approved_at)
  select test.expect('the director approves the 5-star reply', (select count(*) from u where approved_at is not null), 1);
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('a staff edit after approval needs approval again before posting',
  $$update public.reviews set reply = 'Thanks!!', reply_status = 'posted' where external_id = 'x-g5'$$, 'Every Google reply needs manager approval%');
with u as (update public.reviews set reply_status = 'posted' where external_id = 'x-g5' returning replied_at)
  select test.expect('the approved text is posted', (select count(*) from u where replied_at is not null), 1);
rollback;

begin; select test.login('a0000000-0000-4000-8000-000000000002');
with u as (update public.reviews set reply = ai_draft, approved_by = 'a0000000-0000-4000-8000-000000000002', reply_status = 'posted'
            where external_id = 'demo-g-1003' returning approved_at, replied_at)
  select test.expect('the admin approves and posts the laurel 2-star reply in one step',
    (select count(*) from u where approved_at is not null and replied_at is not null), 1);
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000003');
with u as (update public.reviews set reply = 'x', reply_status = 'posted' where external_id = 'demo-g-1003' returning 1)
  select test.expect('a cedar director does not touch the laurel review', (select count(*) from u), 0);
rollback;

\echo '--- 0012: the sync records replies already on Google, and posts nothing by itself'
begin; select test.login(null, 'service_role');
with i as (insert into public.reviews (facility_id, source, external_id, rating, body, at, reply, reply_status, google_update_time)
           values ('20000000-0000-4000-8000-000000000001', 'google', 'x-sync', 5, 'Great.', now() - interval '1 day',
                   'Thank you! (written in Business Profile)', 'posted', now() - interval '1 day')
           returning replied_at)
  select test.expect('the sync records a reply written in Business Profile', (select count(*) from i where replied_at is not null), 1);
with u as (update public.reviews set reply = 'Thank you, edited on Google.', google_update_time = now() where external_id = 'x-sync' returning 1)
  select test.expect('...and an edit made on Google', (select count(*) from u), 1);
select test.expect_error('the sync cannot post an unapproved draft',
  $$update public.reviews set reply = ai_draft, reply_status = 'posted' where external_id = 'demo-g-1002'$$, 'Replies to reviews rated 2 stars need%');
select test.expect_error('...nor change the text of a posted reply without a Google update',
  $$update public.reviews set reply = 'Different words.' where external_id = 'x-sync'$$, 'Every Google reply needs manager approval%');
with u as (update public.reviews set alerted_at = now(), reply_moderation = 'pending', lang = 'es' where external_id = 'demo-g-1002' returning 1)
  select test.expect('the service role writes the sync fields', (select count(*) from u), 1);
rollback;

\echo '--- 0012: sync and report fields are server-owned'
begin; select test.login('a0000000-0000-4000-8000-000000000003');
update public.reviews set alerted_at = now(), reply_moderation = 'approved', reply_policy_violation = 'none', lang = 'es',
       google_update_time = now() + interval '1 day', report_status = 'removed', report_reason = 'offensive',
       report_basis = 'Typed straight into the table by a director.', reported_at = now()
 where external_id = 'demo-g-1002';
select test.expect('a director''s direct write of sync or report fields is ignored',
  (select count(*) from public.reviews where external_id = 'demo-g-1002' and alerted_at is null and reply_moderation is null
     and reply_policy_violation is null and lang is null and google_update_time is null and report_status = 'not_reported'
     and report_reason is null and report_basis is null and reported_at is null), 1);
insert into public.reviews (facility_id, source, external_id, rating, body, alerted_at, report_status, report_reason, report_basis,
                            reported_at, reply_moderation)
values ('20000000-0000-4000-8000-000000000001', 'other', 'x-typed', 3, 'Typed in from a comment card.', now(), 'removed',
        'offensive', 'Typed straight into the table by a director.', now(), 'approved');
select test.expect('a review typed in by a manager starts with no sync or report record',
  (select count(*) from public.reviews where external_id = 'x-typed' and alerted_at is null and report_status = 'not_reported'
     and report_reason is null and report_basis is null and reported_at is null and reply_moderation is null), 1);
rollback;

\echo '--- 0012: report to Google (SPEC 3.5)'
begin; select test.login(null, 'service_role');
create temp table rv63 as select external_id, id from public.reviews;
grant select on rv63 to authenticated;
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot report a review',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'offensive',
      'The review uses slurs aimed at a named aide.')$$, 'Only an owner, admin or director reports a review to Google');
select test.login('a0000000-0000-4000-8000-000000000007');
select test.expect_error('a family member cannot report a review',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'offensive',
      'The review uses slurs aimed at a named aide.')$$, 'review not found');
select test.login('a0000000-0000-4000-8000-00000000000a');
select test.expect_error('nor an outsider',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'offensive',
      'The review uses slurs aimed at a named aide.')$$, 'review not found');
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('nor a director of another building',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1003'), 'offensive',
      'The review uses slurs aimed at a named aide.')$$, 'review not found');
select test.expect_error('...who cannot move its report either',
  $$select public.set_review_report_status((select id from rv63 where external_id = 'demo-g-1004'), 'no_violation')$$, 'review not found');
select test.expect_error('disagreeing is not a reason',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'disagree',
      'We do not think the wait was that long on Sunday.')$$, 'Choose one of Google''s reasons. Disagreeing with a review is not a reason.');
select test.expect_error('a reason is required',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), null,
      'We do not think the wait was that long on Sunday.')$$, 'Choose one of Google''s reasons%');
select test.expect_error('a written basis is required',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'fake_or_not_customer', null)$$,
  'Write why you reasonably believe the review breaks this rule (at least 20 characters)');
select test.expect_error('...of at least 20 characters',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'fake_or_not_customer',
      'Not a real visitor')$$, 'Write why you reasonably believe%');
select test.expect_error('...not counting padding',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'fake_or_not_customer',
      '   Not a real visitor      ')$$, 'Write why you reasonably believe%');
select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'fake_or_not_customer',
  '  No visitor log entry that Sunday and the account was created the same day.  ');
select test.expect('the director reports it with the reason and the trimmed basis',
  (select count(*) from public.reviews where external_id = 'demo-g-1002' and report_status = 'reported'
     and report_reason = 'fake_or_not_customer' and report_basis = 'No visitor log entry that Sunday and the account was created the same day.'
     and reported_by = 'a0000000-0000-4000-8000-000000000003' and reported_at is not null), 1);
select test.expect('...and the review itself is untouched (still there, still 2 stars)',
  (select count(*) from public.reviews where external_id = 'demo-g-1002' and rating = 2 and body like 'Waited a long time%'), 1);
select test.expect_error('a review is reported only once',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1002'), 'offensive',
      'Second try with a different reason this time.')$$, 'This review was already reported (reported)');
select test.login('a0000000-0000-4000-8000-000000000005');
select test.expect_error('staff cannot move a report',
  $$select public.set_review_report_status((select id from rv63 where external_id = 'demo-g-1002'), 'decision_pending')$$,
  'Only an owner, admin or director updates a report');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('the seeded report cannot be filed again',
  $$select public.mark_review_reported((select id from rv63 where external_id = 'demo-g-1004'), 'offensive',
      'Filing again after the first report is pending.')$$, 'This review was already reported (decision_pending)');
rollback;

\echo '--- 0012: report status: legal steps only, one appeal after no_violation'
begin; select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('no appeal while the decision is pending',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'appealed')$$,
  'A report cannot go from decision_pending to appealed');
select test.expect_error('an unreported review has no status to move',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1002'), 'decision_pending')$$,
  'A report cannot go from not_reported to decision_pending');
select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'no_violation');
select test.expect('Google found no violation',
  (select count(*) from public.reviews where external_id = 'demo-g-1004' and report_status = 'no_violation'), 1);
select test.expect_error('no_violation cannot be turned into removed by hand',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'removed')$$,
  'A report cannot go from no_violation to removed');
select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'appealed');
select test.expect('one appeal after no_violation',
  (select count(*) from public.reviews where external_id = 'demo-g-1004' and report_status = 'appealed' and appealed_at is not null), 1);
select test.expect_error('...not two',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'appealed')$$,
  'A report cannot go from appealed to appealed');
select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'appeal_denied');
select test.expect_error('after the appeal is denied there is no second appeal',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'appealed')$$,
  'A report cannot go from appeal_denied to appealed');
select test.expect_error('...and no way back to no_violation',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'no_violation')$$,
  'A report cannot go from appeal_denied to no_violation');
select test.expect('the review is still there after it all', (select count(*) from public.reviews where external_id = 'demo-g-1004'), 1);
rollback;
begin; select test.login('a0000000-0000-4000-8000-000000000002');
select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'removed');
select test.expect('Google removed it: recorded, and the row stays for the record',
  (select count(*) from public.reviews where external_id = 'demo-g-1004' and report_status = 'removed'), 1);
select test.expect_error('removed is final',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'appealed')$$,
  'A report cannot go from removed to appealed');
rollback;
begin; select test.login(null, 'service_role');
select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'no_violation');
select test.expect('the sync records Google''s decision',
  (select count(*) from public.reviews where external_id = 'demo-g-1004' and report_status = 'no_violation'), 1);
select test.expect_error('the sync follows the same steps',
  $$select public.set_review_report_status((select id from public.reviews where external_id = 'demo-g-1004'), 'removed')$$,
  'A report cannot go from no_violation to removed');
select test.expect_error('the sync cannot file a report (managers only)',
  $$select public.mark_review_reported((select id from public.reviews where external_id = 'demo-g-1002'), 'offensive',
      'The review uses slurs aimed at a named aide.')$$, 'review not found');
rollback;

begin;
select test.expect('no TRIGGER or REFERENCES privilege for anon or authenticated on any Family Concierge table',
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     cross join (values ('anon'), ('authenticated')) r(role) cross join (values ('TRIGGER'), ('REFERENCES')) p(priv)
    where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 'test%'
      and has_table_privilege(r.role, c.oid, p.priv)), 0);
rollback;

\echo 'ALL TESTS PASSED'
