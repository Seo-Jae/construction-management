-- psql -X -v ON_ERROR_STOP=1 -f tests/expenseApprovalWorkflow.sql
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
  select current_setting('qa.actor') in ('1','2','3','4')
$$;
create function public.labor_statement_access_v1(text,boolean) returns boolean language sql as $$select $1='A'$$;
create function public.labor_permission_allowed_v52_33(uuid,text,text) returns boolean language sql as $$
  select ($1=auth.uid() and $2='report.proposal.view' and $3 in ('A','B')) or ($2='approval.inbox.view' and $1 in (md5('2')::uuid,md5('3')::uuid))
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
  created_by uuid, created_by_name text, updated_at timestamptz default now()
);
create table public.expense_resolution_items (
  id uuid default gen_random_uuid(),resolution_id uuid references public.expense_resolutions, expense_date date, category text,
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


alter table public.user_profiles add column role text default '관리자';
alter table public.report_documents add primary key(id),add column title text,add column report_key text,
add column author_user_id uuid,add column author_name text,add column author_position text,add column payload jsonb,
add column status text,add column current_round int,add column submitted_at timestamptz,add column created_at timestamptz,
add column updated_at timestamptz,add column completed_at timestamptz,add constraint report_documents_type_check check(report_type in ('proposal','weekly','labor'));
alter table public.report_document_approval_steps add column id uuid default gen_random_uuid() primary key,
add column approval_round int,add column step_order int,add column approver_name text,add column approver_position text,
add column created_at timestamptz, add column acted_at timestamptz,add column comment text;
create table public.labor_workbook_months(project_name text,month text);
update public.user_profiles set manager_name=case auth_user_id when md5('1')::uuid then '가상작성자' when md5('2')::uuid then '가상검토자' else '가상승인자' end,position_title='검증';
update public.approval_approvers set email='3@test.invalid' where approval_order=3;
update public.approval_approvers set active=false where approval_order=1;
CREATE OR REPLACE FUNCTION public.act_report_document_approval(p_document_id uuid, p_decision text, p_comment text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  target_document public.report_documents%rowtype;
  target_step public.report_document_approval_steps%rowtype;
  next_step_order integer;
begin
  if not public.current_account_is_active() then
    raise exception '사용 가능한 로그인 계정이 아닙니다.';
  end if;

  if p_decision not in ('approve', 'reject') then
    raise exception '올바르지 않은 결재 동작입니다.';
  end if;

  select *
  into target_document
  from public.report_documents as document
  where document.id = p_document_id
  for update;

  if not found then
    raise exception '결재 문서를 찾을 수 없습니다.';
  end if;

  if target_document.status <> 'pending' then
    raise exception '이미 종료된 결재 문서입니다.';
  end if;

  select *
  into target_step
  from public.report_document_approval_steps as step
  where step.document_id = p_document_id
    and step.approval_round = target_document.current_round
    and step.approver_user_id = auth.uid()
    and step.status = 'pending'
  for update;

  if not found then
    raise exception '현재 본인의 결재 차례가 아니거나 이미 처리된 요청입니다.';
  end if;

  if p_decision = 'reject' then
    update public.report_document_approval_steps
    set
      status = 'rejected',
      acted_at = now(),
      comment = nullif(trim(coalesce(p_comment, '')), '')
    where id = target_step.id;

    update public.report_document_approval_steps
    set status = 'cancelled'
    where document_id = p_document_id
      and approval_round = target_document.current_round
      and step_order > target_step.step_order
      and status = 'waiting';

    update public.report_documents
    set
      status = 'rejected',
      completed_at = null,
      updated_at = now()
    where id = p_document_id;

    return jsonb_build_object(
      'documentId', p_document_id,
      'status', 'rejected'
    );
  end if;

  update public.report_document_approval_steps
  set
    status = 'approved',
    acted_at = now(),
    comment = nullif(trim(coalesce(p_comment, '')), '')
  where id = target_step.id;

  select min(step.step_order)
  into next_step_order
  from public.report_document_approval_steps as step
  where step.document_id = p_document_id
    and step.approval_round = target_document.current_round
    and step.step_order > target_step.step_order
    and step.status = 'waiting';

  if next_step_order is null then
    update public.report_documents
    set
      status = 'approved',
      completed_at = now(),
      updated_at = now()
    where id = p_document_id;

    return jsonb_build_object(
      'documentId', p_document_id,
      'status', 'approved',
      'completed', true
    );
  end if;

  update public.report_document_approval_steps
  set status = 'pending'
  where document_id = p_document_id
    and approval_round = target_document.current_round
    and step_order = next_step_order
    and status = 'waiting';

  update public.report_documents
  set updated_at = now()
  where id = p_document_id;

  return jsonb_build_object(
    'documentId', p_document_id,
    'status', 'pending',
    'nextStepOrder', next_step_order
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.purge_expired_approved_report_documents()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  deleted_count integer := 0;
begin
  delete from public.report_documents as document
  where document.status = 'approved'
    and (document.report_type <> 'labor' or exists (
      select 1 from public.labor_workbook_months m where m.project_name=document.project_name
        and m.month=document.report_key))
    and document.completed_at is not null
    and document.completed_at <= now() - interval '21 days';

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$function$
;
\ir ../supabase/migrations/20261229035508_expense_approval_workflow.sql
select set_config('qa.actor','1',false);
commit;
-- Disposable database only. Requires the existing inbox decision function and synthetic QA actors 1..4.
begin;
do $test$
declare
  b uuid:=md5('2')::uuid; c uuid:=md5('3')::uuid; doc uuid:=gen_random_uuid(); retry uuid:=gen_random_uuid();
  eid uuid; stamp timestamptz; saved_payload jsonb;
  rows jsonb:='[{"expense_date":"2026-12-01","category":"toll","amount":4200,"origin":"A","destination":"B","description":"__TOLL_V2__:{\"distanceKm\":\"12\",\"fuelAmount\":18400}"}]';
begin
  perform set_config('qa.actor','1',true);
  perform public.expense_reviewers_v1('A');
  begin
    perform public.submit_expense_resolution_v1(doc,null,null,'A','2026-12-01','2026-12-01','QA',rows,array[md5('4')::uuid],22600);
    raise exception 'missing inbox';
  exception when raise_exception then if sqlerrm not like '결재함%' then raise; end if; end;
  begin
    perform public.submit_expense_resolution_v1(doc,null,null,'A','2026-12-01','2026-12-01','QA',rows,array[b],4200);
    raise exception 'bad total accepted';
  exception when raise_exception then if sqlerrm not like '저장된 청구%' then raise; end if; end;
  if exists(select from public.expense_resolutions where claimant_name='QA') then raise exception 'partial save'; end if;
  perform public.submit_expense_resolution_v1(doc,null,null,'A','2026-12-01','2026-12-01','QA',rows,array[b,c],22600);
  select report_key::uuid,payload into strict eid,saved_payload from public.report_documents where id=doc;
  if saved_payload->>'total'<>'22600' or not exists(select from public.expense_resolutions where id=eid and status='submitted') then raise exception 'wrong expense'; end if;
  begin
    update public.expense_resolution_items set amount=1 where resolution_id=eid;
    raise exception 'locked item changed';
  exception when raise_exception then if sqlerrm not like '결재 중%' then raise; end if; end;
  perform set_config('qa.actor','3',true);
  begin
    perform public.act_report_document_approval(doc,'approve','');
    raise exception 'out of turn approved';
  exception when raise_exception then if sqlerrm not like '현재 본인%' then raise; end if; end;
  perform set_config('qa.actor','2',true);
  perform public.act_report_document_approval(doc,'approve','검토 완료');
  if (select status from public.expense_resolutions where id=eid)<>'submitted' then raise exception 'premature approval'; end if;
  perform set_config('qa.actor','3',true);
  begin
    perform public.act_report_document_approval(doc,'reject',' ');
    raise exception 'missing reason';
  exception when raise_exception then if sqlerrm not like '반려 사유%' then raise; end if; end;
  perform public.act_report_document_approval(doc,'reject','증빙 보완');
  select updated_at into strict stamp from public.expense_resolutions where id=eid and status='rejected';
  perform set_config('qa.actor','1',true);
  begin
    perform public.submit_expense_resolution_v1(retry,eid,stamp-interval '1 day','A','2026-12-01','2026-12-01','QA',rows,array[b],22600);
    raise exception 'stale submit';
  exception when raise_exception then if sqlerrm not like '문서가 변경%' then raise; end if; end;
  perform public.submit_expense_resolution_v1(retry,eid,stamp,'A','2026-12-01','2026-12-02','QA',rows,array[b],22600);
  perform set_config('qa.actor','2',true);
  perform public.act_report_document_approval(retry,'approve','최종 승인');
  if not exists(select from public.expense_resolutions where id=eid and status='approved')
    or not exists(select from public.report_documents where id=retry and current_round=2 and status='approved')
    or not exists(select from public.report_documents where id=doc and status='rejected' and payload=saved_payload)
    or not exists(select from public.report_document_approval_steps where document_id=doc and comment='증빙 보완')
    or not exists(select from public.report_document_approval_steps where document_id=md5('doc')::uuid and status='pending')
    then raise exception 'approval or history mismatch'; end if;
  begin
    delete from public.report_documents where id=doc;
    raise exception 'deleted snapshot';
  exception when raise_exception then if sqlerrm not like '지출결의서 결재 이력%' then raise; end if; end;
  perform public.purge_expired_approved_report_documents();
end $test$;
rollback;
