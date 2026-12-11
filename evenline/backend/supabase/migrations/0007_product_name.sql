-- =============================================================================
-- Evenline 0007: the product name in database messages is Family Concierge
-- =============================================================================
-- The product is sold as Family Concierge ("Evenline" stays the internal codename: schema, settings such as
-- evenline.rate_case, and these file names). The refusal hint of the no-rating rule reached API callers with the
-- old name; both functions that raise it are redefined here with the new name and nothing else changed (bodies
-- as in 0004). create or replace keeps the owner, the grants and the trigger that calls tg_cases_care_rules().
-- =============================================================================

create or replace function public.tg_cases_care_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_reason  text := case when new.is_allegation then 'allegation'
                         else public.feedback_block_reason(new.is_grievance, new.category, new.priority) end;
  v_missing text[];
  v_found   boolean := false;
  v_inv     text;
  v_dec     text;
begin
  if v_reason is not null then
    new.sensitive := true;
    new.sensitive_reason := v_reason;
  elsif tg_op = 'UPDATE' and old.sensitive then
    new.sensitive := true;
    new.sensitive_reason := coalesce(old.sensitive_reason, 'flagged');
  elsif new.sensitive then
    new.sensitive_reason := 'flagged';
  else
    new.sensitive_reason := null;
  end if;

  if new.sensitive then
    if new.satisfaction is not null and (tg_op = 'INSERT' or new.satisfaction is distinct from old.satisfaction) then
      raise exception 'Case #% takes no satisfaction rating or review request: it is %', new.number,
                      public.feedback_block_label(new.sensitive_reason)
        using errcode = 'check_violation',
              hint = 'Family Concierge never asks for a rating or a review on grievances, allegations, P1 emergencies, crisis, death or end-of-life cases, or cases flagged sensitive.';
    end if;
    if new.review_requested_at is not null and (tg_op = 'INSERT' or old.review_requested_at is null) then
      raise exception 'Review request refused for case #%: it is %', new.number, public.feedback_block_label(new.sensitive_reason)
        using errcode = 'check_violation';
    end if;
  end if;

  if new.status in ('resolved', 'closed')
     and (tg_op = 'INSERT' or old.status not in ('resolved', 'closed'))
     and (new.is_grievance or new.is_allegation or public.is_allegation_category(new.category)) then
    select true, case when not public.is_blank(g.investigation) then g.investigation end,
                 case when not public.is_blank(g.decision) then g.decision end
      into v_found, v_inv, v_dec
      from public.grievances g
     where g.case_id = new.id;
    if not coalesce(v_found, false) or v_inv is null or v_dec is null then
      v_missing := array_remove(array[
        case when v_inv is null then 'investigation (written summary)' end,
        case when v_dec is null then 'decision (written decision)' end], null);
      raise exception 'Case #% is %: write the investigation summary and the decision on the grievance record before %',
                      new.number,
                      case when new.is_allegation or public.is_allegation_category(new.category)
                           then 'an allegation' else 'a grievance' end,
                      case when new.status = 'closed' then 'closing it' else 'resolving it' end
        using errcode = 'check_violation',
              hint = 'Missing: ' || array_to_string(v_missing, ', ') || '.';
    end if;
  end if;
  return new;
end
$$;

create or replace function public.rate_case(p_case uuid, p_rating integer)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c     public.cases;
  v_why text;
begin
  select * into c from public.cases where id = p_case;
  if not found or not public.can_view_case(c.facility_id, c.department, c.status, c.assignee_id, c.contact_id) then
    raise exception 'case not found' using errcode = 'no_data_found';
  end if;
  v_why := coalesce(case when c.is_allegation then 'allegation' end,
                    public.feedback_block_reason(c.is_grievance, c.category, c.priority),
                    case when c.sensitive then coalesce(c.sensitive_reason, 'flagged') end);
  if v_why is not null then
    raise exception 'Case #% takes no satisfaction rating or review request: it is %', c.number, public.feedback_block_label(v_why)
      using errcode = 'check_violation',
            hint = 'Family Concierge never asks for a rating or a review on grievances, allegations, P1 emergencies, crisis, death or end-of-life cases, or cases flagged sensitive.';
  end if;
  if c.status not in ('resolved', 'closed') then
    raise exception 'case #% is not resolved yet', c.number using errcode = 'check_violation';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'rating must be 1 to 5' using errcode = 'check_violation';
  end if;
  perform set_config('evenline.rate_case', 'on', true);
  update public.cases set satisfaction = p_rating where id = p_case;
  perform set_config('evenline.rate_case', '', true);
end
$$;
