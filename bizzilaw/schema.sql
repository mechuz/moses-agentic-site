-- BizziLaw database (Supabase). Kept outside public/ so it is never served.
-- Run once in the firm's own Supabase project, then put the project URL and the public anon key
-- into public/levkovich/app/config.js. Every person sees only their own firm's records.

create extension if not exists pgcrypto;

create table if not exists public.firms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- who belongs to which firm, and in what role: owner (the attorney), staff, admin (Moses Agentic)
create table if not exists public.members (
  firm_id uuid not null references public.firms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  role text not null check (role in ('owner','staff','admin')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (firm_id, user_id)
);

-- every record the app keeps (clients, cases, court dates, front desk items, documents, papers,
-- charges, payments, settings), one row each, with its fields in "data"
create table if not exists public.records (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms(id) on delete cascade,
  kind text not null check (kind in ('client','case','event','inbox','document','draft','charge','payment','settings')),
  data jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists records_firm_kind on public.records (firm_id, kind);

-- a history of every change, so nothing is ever lost or changed without a trace
create table if not exists public.record_history (
  id bigserial primary key,
  record_id uuid not null,
  firm_id uuid not null,
  action text not null,
  data jsonb,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);

create or replace function public.is_member(f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.firm_id = f and m.user_id = auth.uid() and m.active)
$$;
create or replace function public.my_role(f uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.members m where m.firm_id = f and m.user_id = auth.uid() and m.active limit 1
$$;

create or replace function public.touch_and_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.record_history(record_id, firm_id, action, data) values (old.id, old.firm_id, 'delete', old.data);
    return old;
  end if;
  new.updated_at := now();
  insert into public.record_history(record_id, firm_id, action, data) values (new.id, new.firm_id, lower(tg_op), new.data);
  return new;
end $$;
drop trigger if exists records_log on public.records;
create trigger records_log before insert or update or delete on public.records for each row execute function public.touch_and_log();

alter table public.firms enable row level security;
alter table public.members enable row level security;
alter table public.records enable row level security;
alter table public.record_history enable row level security;

create policy firms_read on public.firms for select using (public.is_member(id));
create policy members_read on public.members for select using (public.is_member(firm_id));
create policy records_read on public.records for select using (public.is_member(firm_id));
create policy records_insert on public.records for insert with check (public.is_member(firm_id));
create policy records_update on public.records for update using (public.is_member(firm_id)) with check (public.is_member(firm_id));
-- staff can add and edit; only the attorney and Moses Agentic can delete
create policy records_delete on public.records for delete using (public.my_role(firm_id) in ('owner','admin'));
-- money records are visible to the attorney and Moses Agentic only
create policy records_money_guard on public.records as restrictive for select
  using (kind not in ('charge','payment') or public.my_role(firm_id) in ('owner','admin'));
create policy history_read on public.record_history for select using (public.my_role(firm_id) in ('owner','admin'));

-- private file storage: one folder per firm
insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict (id) do nothing;
create policy files_read on storage.objects for select using (bucket_id = 'files' and public.is_member((storage.foldername(name))[1]::uuid));
create policy files_write on storage.objects for insert with check (bucket_id = 'files' and public.is_member((storage.foldername(name))[1]::uuid));
create policy files_delete on storage.objects for delete using (bucket_id = 'files' and public.my_role((storage.foldername(name))[1]::uuid) in ('owner','admin'));

-- Setting up a firm (run by Moses Agentic after the people have been invited in Supabase Auth):
--   insert into public.firms(name) values ('Levkovich Law') returning id;
--   insert into public.members(firm_id, user_id, name, email, role) values (<firm id>, <auth user id>, 'Alex', '<email>', 'owner');
--   insert into public.records(firm_id, kind, data) values (<firm id>, 'settings', '<settings json from sample.js>');

-- ===================== Client portal =====================
-- Clients sign in with a one-time email link. A client is linked to one client record of one firm
-- and can only ever read what the portal functions below hand them: their own cases, upcoming
-- court dates, the firm's posted updates, documents the firm shared, and their balance.
alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('client','case','event','inbox','document','draft','charge','payment','settings','update'));

create table if not exists public.portal_users (
  firm_id uuid not null references public.firms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.records(id) on delete cascade,
  active boolean not null default true,
  primary key (user_id)
);
alter table public.portal_users enable row level security;
create policy portal_self on public.portal_users for select using (user_id = auth.uid());

create or replace function public.portal_me() returns public.portal_users
language sql stable security definer set search_path = public as $$
  select * from public.portal_users where user_id = auth.uid() and active limit 1
$$;

create or replace function public.portal_feed() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me public.portal_users; ids uuid[]; res jsonb;
begin
  me := public.portal_me(); if me.user_id is null then return null; end if;
  select array_agg(id) into ids from public.records where firm_id = me.firm_id and kind = 'case' and (data->>'client_id')::uuid = me.client_id;
  ids := coalesce(ids, '{}');
  select jsonb_build_object(
    'firm_id', me.firm_id,
    'client', (select jsonb_build_object('id', id, 'name', data->>'name') from public.records where id = me.client_id),
    'mainLine', (select data->>'mainLine' from public.records where firm_id = me.firm_id and kind = 'settings' limit 1),
    'payLink', (select data->>'payLink' from public.records where firm_id = me.firm_id and kind = 'settings' limit 1),
    'cases', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'address', data->>'address', 'index_no', data->>'index_no', 'court', data->>'court', 'stage', data->>'stage', 'step', (data->>'step')::int, 'files_link', case when (data->>'files_shared')::boolean then data->>'files_link' end)) from public.records where id = any(ids)), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('case_id', data->>'case_id', 'date', data->>'date', 'time', data->>'time', 'title', data->>'title', 'attend', data->>'attend') order by data->>'date') from public.records where kind = 'event' and (data->>'case_id')::uuid = any(ids) and data->>'etype' = 'court' and data->>'date' >= to_char(now(), 'YYYY-MM-DD')), '[]'),
    'updates', coalesce((select jsonb_agg(jsonb_build_object('case_id', data->>'case_id', 'text', data->>'text', 'at', data->>'at', 'by', data->>'by') order by data->>'at' desc) from public.records where kind = 'update' and (data->>'case_id')::uuid = any(ids)), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('case_id', data->>'case_id', 'name', data->>'name', 'path', data->>'path', 'status', data->>'status', 'from_portal', coalesce((data->>'from_portal')::boolean, false))) from public.records where kind = 'document' and (data->>'case_id')::uuid = any(ids) and (coalesce((data->>'shared')::boolean, false) or coalesce((data->>'from_portal')::boolean, false))), '[]'),
    'balance', coalesce((select sum((data->>'amount')::numeric) from public.records where kind = 'charge' and (data->>'case_id')::uuid = any(ids) and data->>'status' = 'billed'), 0)
  ) into res;
  return res;
end $$;

create or replace function public.portal_owns_case(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.records r, public.portal_users p
                 where p.user_id = auth.uid() and p.active and r.id = c and r.firm_id = p.firm_id and r.kind = 'case' and (r.data->>'client_id')::uuid = p.client_id)
$$;

create or replace function public.portal_message(p_case uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare me public.portal_users;
begin
  me := public.portal_me(); if me.user_id is null or not public.portal_owns_case(p_case) then raise exception 'not allowed'; end if;
  insert into public.records(firm_id, kind, data) values (me.firm_id, 'inbox', jsonb_build_object(
    'group', 'client', 'channel', 'portal', 'who', (select data->>'name' from public.records where id = me.client_id), 'label', 'Client',
    'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'summary', left(p_text, 4000), 'case_id', p_case, 'urgent', false, 'done', false,
    'facts', jsonb_build_array(jsonb_build_array('Sent from', 'The client portal'))));
end $$;

create or replace function public.portal_document(p_case uuid, p_name text, p_path text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare me public.portal_users; who text;
begin
  me := public.portal_me(); if me.user_id is null or not public.portal_owns_case(p_case) then raise exception 'not allowed'; end if;
  if split_part(p_path, '/', 1) <> me.firm_id::text or split_part(p_path, '/', 2) <> p_case::text then raise exception 'bad path'; end if;
  select data->>'name' into who from public.records where id = me.client_id;
  insert into public.records(firm_id, kind, data) values (me.firm_id, 'document', jsonb_build_object('case_id', p_case, 'name', left(p_name, 300), 'source', 'client', 'status', 'review', 'date', to_char(now(), 'YYYY-MM-DD'), 'path', p_path, 'from_portal', true, 'note', left(p_note, 1000)));
  insert into public.records(firm_id, kind, data) values (me.firm_id, 'inbox', jsonb_build_object('group', 'client', 'channel', 'portal', 'who', who, 'label', 'Client',
    'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'summary', 'Sent a document in the portal: ' || left(p_name, 300), 'case_id', p_case, 'urgent', false, 'done', false));
end $$;

revoke all on function public.portal_feed(), public.portal_message(uuid, text), public.portal_document(uuid, text, text, text) from public, anon;
grant execute on function public.portal_feed(), public.portal_message(uuid, text), public.portal_document(uuid, text, text, text) to authenticated;

-- clients may upload into their own case folder, and read files their firm shared with them
create policy files_portal_write on storage.objects for insert with check (bucket_id = 'files' and public.portal_owns_case((storage.foldername(name))[2]::uuid) and (storage.foldername(name))[1]::uuid = (public.portal_me()).firm_id);
create policy files_portal_read on storage.objects for select using (bucket_id = 'files' and exists (
  select 1 from public.records r where r.kind = 'document' and r.data->>'path' = name and public.portal_owns_case((r.data->>'case_id')::uuid)
    and (coalesce((r.data->>'shared')::boolean, false) or coalesce((r.data->>'from_portal')::boolean, false))));

-- ===================== December 2, 2026 meeting with Alex =====================
-- New record kinds: to-dos, contacts (courts, judges, lawyers, vendors, process servers, investigators...),
-- the outbox (messages the assistant drafts; nothing is sent until a person approves it) and bills to pay.
alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('client','case','event','inbox','document','draft','charge','payment','settings','update','task','contact','outgoing','payable'));
-- Who sees money is the attorney's choice, person by person ("what is for your eyes, what is not").
-- The attorney always sees it; Moses Agentic does not, unless the attorney turns it on.
alter table public.members add column if not exists sees_money boolean not null default false;
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('owner','lawyer','staff','admin'));
alter table public.members add column if not exists nda_signed boolean not null default false;
create or replace function public.sees_money(f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where firm_id = f and user_id = auth.uid() and active and (role = 'owner' or sees_money))
$$;
drop policy if exists records_money_guard on public.records;
create policy records_money_guard on public.records as restrictive for select
  using (kind not in ('charge','payment','payable') or public.sees_money(firm_id));
drop policy if exists history_read on public.record_history;
create policy history_read on public.record_history for select using (public.my_role(firm_id) = 'owner');
-- The client portal also gets the case's files folder link, but only when the firm shares it.
-- (portal_feed above returns 'files_link' for a case only when files_shared is on.)
