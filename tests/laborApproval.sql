-- Run on an isolated local DB with the migration installed. All writes are to
-- session-local tables. Use the installed financial calculation and approval RPC bodies.
begin;
create temp table qa_profiles(auth_user_id uuid,manager_name text,position_title text,account_status text,role text);
create temp table qa_docs(id uuid primary key default gen_random_uuid(),report_type text,project_name text,
  report_key text,title text,author_user_id uuid,author_name text,author_position text,status text,current_round integer,
  created_at timestamptz,submitted_at timestamptz,updated_at timestamptz,completed_at timestamptz,payload jsonb);
create temp table qa_steps(id uuid primary key default gen_random_uuid(),document_id uuid references qa_docs on delete cascade,
  approval_round int,step_order int,approver_user_id uuid,approver_name text,approver_position text,status text,
  created_at timestamptz,acted_at timestamptz,comment text);
create temp table qa_books(project_name text primary key,snapshot jsonb,revision bigint,updated_by uuid,updated_at timestamptz);
create temp table qa_archives(project_name text,month text,snapshot jsonb,closed_by uuid,primary key(project_name,month));
create temp table qa_drafts(project_name text,month text,snapshot jsonb);

create function pg_temp.actor() returns uuid language sql as $$select current_setting('qa.actor')::uuid$$;
create function pg_temp.active() returns boolean language sql as $$select true$$;
create function pg_temp.access_site(text,boolean) returns boolean language sql as $$
  select $1='QA' and (not $2 or manager_name in ('작성','마감')) from pg_temp.qa_profiles where auth_user_id=pg_temp.actor()
$$;
create function pg_temp.can_close(text) returns boolean language sql as $$
  select $1='QA' and manager_name='마감' from pg_temp.qa_profiles where auth_user_id=pg_temp.actor()
$$;
create function pg_temp.allowed(uuid,text,text) returns boolean language sql as $$select $3='QA'$$;
create function pg_temp.people() returns table(user_id uuid,full_name text,position_name text) language sql as $$
  select auth_user_id,manager_name,position_title from pg_temp.qa_profiles where auth_user_id<>pg_temp.actor()
$$;

do $copy$
declare f regprocedure; source text;
begin
  if has_function_privilege('anon','public.submit_labor_approval_v1(text,text,bigint,jsonb,uuid[])','execute')
    then raise exception 'Anonymous submission allowed'; end if;
  foreach f in array array[
    'labor_approval.fingerprint(jsonb)'::regprocedure,
    'labor_approval.preview(text,bigint,jsonb,jsonb,text)'::regprocedure,
    'labor_approval.candidates(text)'::regprocedure,'labor_approval.submit(text,text,bigint,jsonb,uuid[])'::regprocedure,
    'labor_approval.state(text,text,bigint)'::regprocedure,'labor_approval.invalidate()'::regprocedure,
    'labor_approval.guard_decision()'::regprocedure,'labor_approval.require_final()'::regprocedure,
    'public.act_report_document_approval(uuid,text,text)'::regprocedure,
    'public.close_labor_workbook_month_v2(text,bigint,jsonb,jsonb,text)'::regprocedure,
    'public.purge_expired_approved_report_documents()'::regprocedure
  ] loop
    source:=replace(pg_get_functiondef(f),'labor_approval.','pg_temp.');
    source:=replace(source,'public.act_report_document_approval','pg_temp.act');
    source:=replace(source,'public.close_labor_workbook_month_v2','pg_temp.close_month');
    source:=replace(source,'public.purge_expired_approved_report_documents','pg_temp.purge');
    source:=replace(source,'auth.uid()','pg_temp.actor()');
    source:=replace(source,'public.current_account_is_active','pg_temp.active');
    source:=replace(source,'public.labor_statement_access_v1','pg_temp.access_site');
    source:=replace(source,'public.labor_workbook_can_close_v1','pg_temp.can_close');
    source:=replace(source,'public.labor_permission_allowed_v52_33','pg_temp.allowed');
    source:=replace(source,'public.list_report_approval_candidates','pg_temp.people');
    source:=replace(source,'public.report_documents','pg_temp.qa_docs');
    source:=replace(source,'public.report_document_approval_steps','pg_temp.qa_steps');
    source:=replace(source,'public.user_profiles','pg_temp.qa_profiles');
    source:=replace(source,'public.labor_workbooks','pg_temp.qa_books');
    source:=replace(source,'public.labor_workbook_months','pg_temp.qa_archives');
    source:=replace(source,'public.labor_workbook_drafts','pg_temp.qa_drafts');
    if source not like 'CREATE OR REPLACE FUNCTION pg_temp.%' then raise exception 'Unexpected function %',f; end if;
    execute source;
  end loop;
end $copy$;
create trigger qa_decide before update on qa_steps for each row
  when (new.status in ('approved','rejected') and old.status is distinct from new.status) execute function pg_temp.guard_decision();
create trigger qa_invalidate after update of snapshot on qa_books for each row execute function pg_temp.invalidate();
create trigger qa_require before insert on qa_archives for each row execute function pg_temp.require_final();

do $test$
declare
  writer uuid:=gen_random_uuid(); first_id uuid:=gen_random_uuid(); last_id uuid:=gen_random_uuid(); closer uuid:=gen_random_uuid();
  doc uuid; result jsonb;
  posting jsonb:='{"18":6730000,"19":0,"25":0,"26":0,"27":0,"28":0}';
begin
  insert into qa_profiles values (writer,'작성','담당','active','담당자'), (first_id,'검토','팀장','active','관리자'),
    (last_id,'승인','부장','active','관리자'),(closer,'마감','담당','active','담당자');
  insert into qa_books(project_name,revision,snapshot) values ('QA',1,'{
    "month":"2026-11","basis":[{"id":"x","item_name":"가상 품목","execution_labor":260000,"execution_quantity":50}],
    "ledger":{"x":{"current":26}},"workers":[{"id":"w","name":"가상근로자","account":"SECRET"}],
    "payroll":[{"id":"p","workerId":"w","rate":260000,"days":[26],
      "settlementDeductions":[{"reason":"주차비","amount":30000}]}],
    "units":[],"payments":[],"expenses":[],"adjustments":[],"split":{},"costs":{}}');
  perform set_config('qa.actor',writer::text,true);
  doc:=pg_temp.submit('QA','2026-11',1,posting,array[first_id,last_id]);
  if (select payload::text like '%SECRET%' from qa_docs where id=doc) then raise exception 'Personal data in inbox'; end if;
  perform set_config('qa.actor',first_id::text,true);
  perform pg_temp.act(doc,'approve','');
  perform set_config('qa.actor',closer::text,true);
  begin
    perform pg_temp.close_month('QA',1,posting,null,null);
    raise exception 'Intermediate approval allowed closing';
  exception when insufficient_privilege then if sqlerrm not like '%최종 승인%' then raise; end if; end;
  perform set_config('qa.actor',last_id::text,true);
  perform pg_temp.act(doc,'reject','금액 확인');
  result:=pg_temp.state('QA','2026-11',1);
  if result#>>'{steps,1,comment}' is distinct from '금액 확인' or result->>'status' is distinct from 'rejected'
    then raise exception 'Rejection missing'; end if;
  perform set_config('qa.actor',writer::text,true);
  update qa_books set revision=2,snapshot=snapshot||'{"note":"수정"}'::jsonb;
  doc:=pg_temp.submit('QA','2026-11',2,posting,array[first_id]);
  perform set_config('qa.actor',first_id::text,true);
  perform pg_temp.act(doc,'approve','');
  update qa_books set revision=3,snapshot=snapshot||'{"note":"추가 수정"}'::jsonb;
  if pg_temp.state('QA','2026-11',3)->>'status' is distinct from 'cancelled' then raise exception 'Approval not voided'; end if;
  perform set_config('qa.actor',writer::text,true);
  doc:=pg_temp.submit('QA','2026-11',3,posting,array[first_id,last_id]);
  perform set_config('qa.actor',first_id::text,true);
  perform pg_temp.act(doc,'approve','');
  perform set_config('qa.actor',last_id::text,true);
  perform pg_temp.act(doc,'approve','');
  update qa_docs set completed_at=now()-interval '22 days' where id=doc;
  if pg_temp.purge()<>0 then raise exception 'Unclosed document purged'; end if;
  perform set_config('qa.actor',writer::text,true);
  begin
    perform pg_temp.close_month('QA',3,posting,null,null);
    raise exception 'Writer was allowed to close';
  exception when insufficient_privilege then if sqlerrm not like '%권한%' then raise; end if; end;
  perform set_config('qa.actor',closer::text,true);
  result:=pg_temp.close_month('QA',3,posting,null,null);
  if result->>'closed_month' is distinct from '2026-11' or result#>>'{snapshot,month}' is distinct from '2026-12'
    or (result#>>'{close_summary,paymentAmount}')::numeric is distinct from 6730000
    or (select (payload#>>'{summary,paymentAmount}')::numeric from qa_docs where id=doc) is distinct from 6730000
    then raise exception 'Payment mismatch %',result; end if;
  if pg_temp.purge()<>1 then raise exception 'Unexpected cleanup after close'; end if;
end $test$;
rollback;
