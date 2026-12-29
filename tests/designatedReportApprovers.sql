-- psql -X -v ON_ERROR_STOP=1 -f tests/designatedReportApprovers.sql
-- Only for a fresh, disposable PostgreSQL database without an existing auth schema.
begin;
create schema auth;
create role authenticated;
create role anon;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key,email text);
insert into auth.users select md5(n::text)::uuid,n::text||'@test.invalid' from generate_series(1,5) n;
create function auth.uid() returns uuid language sql stable as $$
  select md5(current_setting('qa.actor'))::uuid
$$;
create function public.current_account_is_active() returns boolean language sql stable as $$
  select current_setting('qa.actor') in ('1','2')
$$;
create function public.labor_statement_access_v1(text,boolean) returns boolean language sql as $$select $1='A'$$;
create function public.labor_permission_allowed_v52_33(uuid,text,text) returns boolean language sql as $$
  select $1=auth.uid() and $2='report.proposal.view' and $3 in ('A','B')
$$;
create function public.list_report_approval_candidates() returns table(user_id uuid) language sql as $$
  select md5(i::text)::uuid from generate_series(1,5) i where md5(i::text)::uuid<>auth.uid()
$$;
create function public.labor_approval_candidates_v1(text) returns table(user_id uuid) language sql as $$
  select * from public.list_report_approval_candidates() where user_id<>md5('5')::uuid and $1='A'
$$;

\ir ../supabase/migrations/20261229024234_default_approval_lines.sql


create schema private;
create function public.expense_resolution_can_access_project(text) returns boolean language sql as
  $$ select $1 = 'A' $$;
create table public.user_profiles (auth_user_id uuid, manager_name text,position_title text,account_status text);
create table public.expense_resolutions (
  id uuid primary key default gen_random_uuid(), project_name text, expense_month date,
  claim_date date, claimant_name text, status text, total_amount numeric(14, 0),
  created_by uuid, created_by_name text, updated_at timestamptz
);
create table public.expense_resolution_items (
  resolution_id uuid references public.expense_resolutions, expense_date date, category text,
  origin text, destination text, destination_time time, description text, amount numeric(14, 0),
  sort_order integer
);

\ir ../supabase/migrations/20261223235300_include_toll_fuel_in_expense_resolution_total.sql


create table public.approval_approvers (email text,approval_order integer,active boolean,position text);
create table public.report_documents (id uuid,project_name text,report_type text);
create table public.report_document_approval_steps (document_id uuid, approver_user_id uuid,status text);
insert into public.user_profiles select id,email,'staff','active' from auth.users;
insert into public.approval_approvers values ('1@test.invalid',1,true,'self'),('2@test.invalid',2,true,'mgr'),('unlinked@test.invalid',3,true,'other');
insert into public.report_documents values(md5('doc')::uuid,'A','proposal');
insert into public.report_document_approval_steps values(md5('doc')::uuid,md5('2')::uuid,'pending');
\ir ../supabase/migrations/20261229033422_use_designated_report_approvers.sql
\ir ../supabase/migrations/20261229033715_enforce_designated_proposal_steps.sql

set local role authenticated;
do $roles$
declare b uuid:=md5('2')::uuid;
begin
  perform set_config('qa.actor','1',true);
  if has_function_privilege('anon','public.designated_report_approvers_v1(text,text)','execute') then
    raise exception 'anonymous directory access';
  end if;
  perform public.set_default_approval_line_v1('A','expense',array[b],'{}');
  if public.get_default_approval_line_v1('A','expense')<>array[b]
    or public.get_default_approval_line_v1('A','proposal')<>'{}'::uuid[]
    then raise exception 'preset leaked between reports'; end if;
end $roles$;
reset role;

do $test$
declare
  b uuid:=md5('2')::uuid; doc uuid; kind text; rows jsonb:='[{"expense_date":"2026-01-01","category":"other","amount":1000}]';
begin
  perform set_config('qa.actor','1',true);
  foreach kind in array array['proposal','expense'] loop
    if (select count(user_id) from public.designated_report_approvers_v1('A',kind))<>1
      or not approval_preferences.valid_line('A',kind,array[b])
      or approval_preferences.valid_line('A',kind,array[b,b])
      or approval_preferences.valid_line('A',kind,array[auth.uid()]) then raise exception 'invalid eligibility'; end if;
    begin
      perform public.designated_report_approvers_v1('blocked',kind);
      raise exception 'site leak';
    exception when insufficient_privilege then null; end;
  end loop;
  doc:=public.save_expense_with_line_v1(null,'A','2026-01-01','2026-01-10','QA',rows,array[b]);
  if not exists(select from public.expense_resolutions where id=doc and total_amount=1000 and draft_approver_ids=array[b] and status='draft') then raise exception 'not saved'; end if;
  update public.approval_approvers set active=false where approval_order=2;
  foreach kind in array array['proposal','expense'] loop
    if exists(select from public.designated_report_approvers_v1('A',kind) where user_id is not null)
      then raise exception 'released member still listed'; end if;
  end loop;
  begin
    perform public.save_expense_with_line_v1(doc,'A','2026-01-01','2026-01-11','QA',rows,array[b]);
    raise exception 'released member saved';
  exception when raise_exception then if sqlerrm not like '결재자 지정%' then raise; end if; end;
  begin
    insert into public.report_document_approval_steps values(md5('doc')::uuid,b,'waiting');
    raise exception 'new step for released member';
  exception when raise_exception then if sqlerrm not like '결재자 지정%' then raise; end if; end;
  if (select count(*) from public.report_document_approval_steps where status='pending' and approver_user_id=b)<>1
    or not exists(select from public.expense_resolutions where id=doc and draft_approver_ids=array[b] and claim_date='2026-01-10')
    then raise exception 'history changed'; end if;
  update public.approval_approvers set active=true where approval_order=2;
  update public.user_profiles set account_status='disabled' where auth_user_id=b;
  if exists(select from public.designated_report_approvers_v1('A','expense') where user_id=b)
    then raise exception 'disabled user exposed'; end if;
  update public.user_profiles set account_status='active' where auth_user_id=b;
  update public.expense_resolutions set status='submitted' where id=doc;
  begin
    update public.expense_resolutions set draft_approver_ids=null where id=doc;
    raise exception 'pending expense changed';
  exception when raise_exception then if sqlerrm not like '진행 중%' then raise; end if; end;
  foreach kind in array array['proposal','expense'] loop
    if not exists(select from public.designated_report_approvers_v1('A',kind) where user_id=b and approval_order=2)
      then raise exception 'rank not restored'; end if;
  end loop;
end $test$;
rollback;
