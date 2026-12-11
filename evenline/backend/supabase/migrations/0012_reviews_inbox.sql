-- =============================================================================
-- Family Concierge 0012: reviews inbox (Google Business Profile sync, approval of every Google reply, reporting)
-- =============================================================================
--   1. reviews gain the Google sync fields (update time, language, reply moderation), the low-star alert stamp and
--      the report-to-Google record (reason from SPEC 3.5, written basis, status with one appeal).
--   2. mark_review_reported / set_review_report_status: owner, admin or director only, legal transitions only.
--   3. tg_reviews_approval: every Google reply needs owner/admin/director approval before it is approved or posted
--      (not only low stars); sync and report fields are server-owned. reviews.rating stays 1-5 (Google stars).
--   4. Signed-in users lose the delete privilege on reviews (there was never a delete policy): a review is never
--      hidden or deleted here (facilities_reputation_no_gating stays).
-- =============================================================================

alter table public.reviews
  add column google_update_time      timestamptz,
  add column lang                    text check (lang is null or lang ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  add column alerted_at              timestamptz,
  add column reply_moderation        text check (reply_moderation in ('pending', 'rejected', 'approved')),
  add column reply_policy_violation  text check (reply_policy_violation is null or length(reply_policy_violation) <= 500),
  add column report_reason           text check (report_reason in ('fake_or_not_customer', 'conflict_of_interest', 'offensive',
                                                                   'private_information', 'off_topic', 'impersonation',
                                                                   'extortion')),
  add column report_basis            text check (report_basis is null or length(btrim(report_basis)) between 20 and 2000),
  add column reported_at             timestamptz,
  add column reported_by             uuid references auth.users (id),
  add column report_status           text not null default 'not_reported'
                                       check (report_status in ('not_reported', 'reported', 'decision_pending', 'no_violation',
                                                                'removed', 'appealed', 'appeal_denied')),
  add column appealed_at             timestamptz,
  add constraint reviews_report_complete check (report_status = 'not_reported'
                                                or (report_reason is not null and report_basis is not null and reported_at is not null));
create index reviews_alert_idx on public.reviews (facility_id, at) where alerted_at is null and rating <= 3;

-- Body as in 0003, plus: every Google reply needs approval; sync fields (google_update_time, lang, alerted_at,
-- reply_moderation, reply_policy_violation) and the report record are written only by the service role and the
-- report RPCs (evenline.review_report).
create or replace function public.tg_reviews_approval()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    if v_uid is not null and (new.rating is distinct from old.rating or new.source is distinct from old.source
        or new.body is distinct from old.body or new.author is distinct from old.author
        or new.external_id is distinct from old.external_id or new.at is distinct from old.at or new.url is distinct from old.url) then
      raise exception 'The review itself (rating, text, author, source) cannot be edited' using errcode = 'insufficient_privilege';
    end if;
    if v_uid is not null then
      new.google_update_time := old.google_update_time;
      new.lang := old.lang;
      new.alerted_at := old.alerted_at;
      new.reply_moderation := old.reply_moderation;
      new.reply_policy_violation := old.reply_policy_violation;
      if coalesce(current_setting('evenline.review_report', true), '') <> 'on' then
        new.report_reason := old.report_reason;
        new.report_basis := old.report_basis;
        new.reported_at := old.reported_at;
        new.reported_by := old.reported_by;
        new.report_status := old.report_status;
        new.appealed_at := old.appealed_at;
      end if;
    end if;
    if new.reply is distinct from old.reply and old.approved_by is not null
       and new.approved_by is not distinct from old.approved_by then
      if v_uid is not null and v_uid = new.approved_by then
        new.approved_at := now();          -- the approver edited their own approved text
      else
        new.approved_by := null;           -- approval no longer covers the text
        new.approved_at := null;
      end if;
    end if;
  elsif v_uid is not null then
    new.google_update_time := null;
    new.alerted_at := null;
    new.reply_moderation := null;
    new.reply_policy_violation := null;
    new.report_reason := null;
    new.report_basis := null;
    new.reported_at := null;
    new.reported_by := null;
    new.report_status := 'not_reported';
    new.appealed_at := null;
  end if;
  if new.approved_by is distinct from (case when tg_op = 'UPDATE' then old.approved_by end) then
    if new.approved_by is not null then
      if v_uid is not null and new.approved_by <> v_uid then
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
  -- Low-star replies (0001) and now every Google reply are approved by an owner, admin or director before they are
  -- approved or posted. The one exception is the sync recording a reply that is already on Google (written in
  -- Business Profile itself): it is a fact from Google, recorded as it is.
  if new.reply_status in ('approved', 'posted') and new.approved_by is null and (new.rating <= 3 or new.source = 'google')
     and not (v_uid is null and new.source = 'google' and new.reply_status = 'posted'
              and (tg_op = 'INSERT' or new.google_update_time is distinct from old.google_update_time
                   or (old.reply_status = 'posted' and new.reply is not distinct from old.reply))) then
    if new.rating <= 3 then
      raise exception 'Replies to reviews rated % stars need manager approval first', new.rating
        using errcode = 'check_violation';
    end if;
    raise exception 'Every Google reply needs manager approval (owner, admin or director) before it is posted'
      using errcode = 'check_violation';
  end if;
  if new.reply_status = 'posted' and (tg_op = 'INSERT' or old.reply_status <> 'posted') then
    new.replied_at := coalesce(new.replied_at, now());
  end if;
  return new;
end
$$;

-- Report a review to Google (SPEC 3.5): only for a reason in the list with a written basis of 20+ characters, once.
create function public.mark_review_reported(p_review uuid, p_reason text, p_basis text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.reviews;
begin
  select * into r from public.reviews where id = p_review;
  if not found or not public.is_facility_team(r.facility_id) then
    raise exception 'review not found' using errcode = 'no_data_found';
  end if;
  if not public.is_facility_manager(r.facility_id) then
    raise exception 'Only an owner, admin or director reports a review to Google' using errcode = 'insufficient_privilege';
  end if;
  if p_reason is null or p_reason not in ('fake_or_not_customer', 'conflict_of_interest', 'offensive', 'private_information',
                                          'off_topic', 'impersonation', 'extortion') then
    raise exception 'Choose one of Google''s reasons. Disagreeing with a review is not a reason.' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_basis, ''))) < 20 then
    raise exception 'Write why you reasonably believe the review breaks this rule (at least 20 characters)'
      using errcode = 'check_violation';
  end if;
  if r.report_status <> 'not_reported' then
    raise exception 'This review was already reported (%)', r.report_status using errcode = 'check_violation';
  end if;
  perform set_config('evenline.review_report', 'on', true);
  update public.reviews
     set report_reason = p_reason, report_basis = btrim(p_basis), reported_at = now(), reported_by = auth.uid(),
         report_status = 'reported'
   where id = p_review;
  perform set_config('evenline.review_report', '', true);
end
$$;

-- reported -> decision_pending -> no_violation | removed; no_violation -> appealed (once) -> appeal_denied | removed.
create function public.set_review_report_status(p_review uuid, p_status text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.reviews;
begin
  select * into r from public.reviews where id = p_review;
  if not found or (auth.uid() is not null and not public.is_facility_team(r.facility_id)) then
    raise exception 'review not found' using errcode = 'no_data_found';
  end if;
  if auth.uid() is not null and not public.is_facility_manager(r.facility_id) then
    raise exception 'Only an owner, admin or director updates a report' using errcode = 'insufficient_privilege';
  end if;
  if not ((r.report_status = 'reported' and p_status in ('decision_pending', 'no_violation', 'removed'))
          or (r.report_status = 'decision_pending' and p_status in ('no_violation', 'removed'))
          or (r.report_status = 'no_violation' and p_status = 'appealed' and r.appealed_at is null)
          or (r.report_status = 'appealed' and p_status in ('appeal_denied', 'removed'))) then
    raise exception 'A report cannot go from % to %', r.report_status, coalesce(p_status, 'nothing')
      using errcode = 'check_violation',
            hint = 'reported -> decision_pending -> no_violation or removed; one appeal after no_violation -> appeal_denied or removed.';
  end if;
  perform set_config('evenline.review_report', 'on', true);
  update public.reviews
     set report_status = p_status, appealed_at = case when p_status = 'appealed' then now() else appealed_at end
   where id = p_review;
  perform set_config('evenline.review_report', '', true);
end
$$;

-- No one deletes a review from the console: the missing delete policy already hid nothing, now the privilege is gone
-- too, so a delete is refused outright instead of matching no rows.
revoke delete on table public.reviews from public, anon, authenticated;

-- Supabase's default privileges also hand TRIGGER and REFERENCES on every new table to anon and authenticated.
-- Nothing in Family Concierge needs either from a signed-in user, so take them back on its tables (named, so other
-- code in the schema is untouched; the 0011 tables already lost everything they do not use).
do $$
declare
  t text;
begin
  foreach t in array array['orgs', 'facilities', 'care_packs', 'residents', 'contacts', 'members', 'conversations',
                           'messages', 'cases', 'case_events', 'case_tasks', 'grievances', 'referral_partners', 'leads',
                           'tours', 'call_offs', 'call_off_offers', 'reviews', 'broadcasts', 'knowledge',
                           'outbound_messages', 'device_tokens', 'account_deletion_requests', 'chat_rate_limits',
                           'audit_log', 'service_ratings', 'tour_hosts', 'tour_availability', 'tour_exceptions',
                           'oauth_connections', 'oauth_secrets', 'calendar_busy', 'calendar_feeds'] loop
    execute format('revoke trigger, references on table public.%I from public, anon, authenticated', t);
  end loop;
end
$$;

revoke all on function public.tg_reviews_approval() from public, anon, authenticated;
revoke all on function public.mark_review_reported(uuid, text, text) from public, anon, authenticated;
revoke all on function public.set_review_report_status(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_review_reported(uuid, text, text), public.set_review_report_status(uuid, text)
  to authenticated, service_role;

comment on column public.reviews.report_status is
  'Report-to-Google record (SPEC 3.5): not_reported, reported, decision_pending, no_violation, removed, appealed, appeal_denied. One appeal.';
comment on function public.mark_review_reported(uuid, text, text) is
  'Owner/admin/director. Records a report to Google with one of the 3.5 reasons and a written basis (20+ characters).';
comment on function public.set_review_report_status(uuid, text) is
  'Owner/admin/director (or the sync). Legal report transitions only; one appeal after no_violation.';
