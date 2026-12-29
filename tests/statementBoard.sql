-- Run in a disposable empty PostgreSQL database with psql -v ON_ERROR_STOP=1.
begin;
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.uid',true),'')::uuid$$;
create table user_profiles(auth_user_id uuid primary key, manager_name text,position_title text,account_status text,role text);
create table report_documents(id uuid primary key default gen_random_uuid(),report_type text constraint report_documents_type_check check(report_type in ('weekly','proposal','labor','expense')),report_key text,project_name text,status text,current_round integer,author_user_id uuid,author_name text,author_position text,payload jsonb,title text,updated_at timestamptz,submitted_at timestamptz,completed_at timestamptz);
create table report_document_approval_steps(id uuid primary key default gen_random_uuid(),document_id uuid references report_documents(id),approval_round int,step_order int,approver_user_id uuid,approver_name text,approver_position text,status text,created_at timestamptz,acted_at timestamptz,comment text);
create table labor_workbooks(project_name text primary key,snapshot jsonb,revision bigint,updated_by uuid,updated_at timestamptz);
create table labor_workbook_months(project_name text,month text,snapshot jsonb,closed_by uuid,closed_at timestamptz);
create table labor_workbook_drafts(project_name text,month text,snapshot jsonb,updated_by uuid,updated_at timestamptz);
create table project_registry(project_name text,start_date date,end_date date);
create table building_settings(project_name text, config_json jsonb);
create table progress_claims(id uuid primary key,project_name text,claim_no integer,base_month date,status text,updated_at timestamptz,
 completed_by_name text,updated_by_name text,created_by_name text,current_material_amount numeric,current_labor_amount numeric,current_expense_amount numeric);
create table progress_claim_work_drafts(project_name text,claim_no integer,base_month date,updated_at timestamptz,updated_by_name text,created_by_name text);
create function public.labor_permission_allowed_v52_33(uuid,text,text) returns boolean language sql stable as $$select $3='A' and $1 is not null$$;
create function public.labor_statement_access_v1(text,boolean) returns boolean language sql stable as $$select $1='A'$$;
create function public.progress_user_can_access_project(text) returns boolean language sql stable as $$select $1='A'$$;
create function public.list_report_approval_candidates() returns table(user_id uuid,full_name text,position_name text) language sql stable as $$
 select auth_user_id,manager_name,position_title from public.user_profiles where account_status='active'
$$;
create function public.get_my_runtime_access_v2() returns jsonb language sql stable as $$
 select case when role='최고관리자' then '{"access_scope":"all"}'::jsonb
 else '{"access_scope":"selected","project_names":["A"]}'::jsonb end from public.user_profiles where auth_user_id=auth.uid()
$$;
create function public.purge_expired_approved_report_documents() returns integer language plpgsql as $$
begin
 delete from public.report_documents as document where document.report_type <> 'expense' and document.status = 'approved';
 return 0;
end $$;
\ir ../supabase/migrations/20261229040756_statement_status_board.sql
insert into user_profiles values
 ('11111111-1111-1111-1111-111111111111','user','staff','active','담당자'),
 ('22222222-2222-2222-2222-222222222222','admin','mgr','active','관리자'),
 ('33333333-3333-3333-3333-333333333333','super','head','active','최고관리자'),
 ('44444444-4444-4444-4444-444444444444','inactive','mgr','disabled','관리자');
insert into project_registry values('A','2025-01-01',null),('B',null,null);
insert into labor_workbooks values('A','{"month":"2025-12","author":"작성자"}',1,null,now());
insert into labor_workbook_months values('A','2025-11','{}',null,now());
insert into labor_workbook_drafts values('A','2025-11','{}',null,now());
insert into report_documents(report_type,report_key,project_name,status,current_round) values('labor','2025-12','A','pending',1),('expense','ex','A','approved',1);
insert into progress_claims values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','A',11,'2026-07-01','completed',now(),'tester',null,null,100,110,20),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','B',1,'2026-03-01','completed',now(),'tester',null,null,10,100,50);
insert into progress_claim_work_drafts values('A',10,'2026-06-01',now(),'tester',null);
set local role authenticated;
do $test$
declare
 staff uuid:='11111111-1111-1111-1111-111111111111';
 mgr uuid:='22222222-2222-2222-2222-222222222222';
 head uuid:='33333333-3333-3333-3333-333333333333';
 claim uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 info jsonb;
 state jsonb;
 data jsonb;
begin
 perform set_config('qa.uid',staff::text,true);
 begin perform statement_status_board_v1(); raise exception 'staff read board'; exception when insufficient_privilege then null; end;
 begin perform claim_submission_v1('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','read'); raise exception 'wrong site'; exception when insufficient_privilege then null; end;
 begin perform 1 from statement_board.submissions; raise exception 'unrestricted direct access'; exception when insufficient_privilege then null; end;
 perform set_config('qa.uid','44444444-4444-4444-4444-444444444444',true);
 begin perform statement_status_board_v1(); raise exception 'inactive'; exception when insufficient_privilege then null; end;
 perform set_config('qa.uid',head::text,true);
 state:=statement_status_board_v1();
 assert jsonb_array_length(state)=2 and state#>>'{1,claims}' is null and state#>>'{1,labor}' is null;
 perform set_config('qa.uid',mgr::text,true);
 state:=statement_status_board_v1();
 assert jsonb_array_length(state)=1 and state#>>'{0,project}'='A';
 assert jsonb_array_length(state#>'{0,labor}')=2 and state#>>'{0,labor,0,status}'='pending' and state#>>'{0,labor,1,status}'='closed';
 assert state#>>'{0,claims,0,amount}'='230' and state#>>'{0,claims,1,status}'='draft' and state#>>'{0,claims,0,submission}' is null;
 perform set_config('qa.uid',staff::text,true);
 info:=claim_submission_v1(claim,'read');
 data:=jsonb_build_object('version',info->>'version','requested',230,'applied',null,'submittedOn',current_date,'phase','submitted');
 perform claim_submission_v1(claim,'record',data);
 begin perform claim_submission_v1(claim,'record',data); raise exception 'missed stale update'; exception when others then if sqlerrm not like '다른 곳%' then raise; end if; end;
 info:=claim_submission_v1(claim,'read');
 assert info#>>'{submission,phase}'='submitted' and info#>>'{submission,applied}' is null;
 data:=data||jsonb_build_object('id',info#>>'{submission,id}','approvers',array[mgr,head]);
 begin perform claim_submission_v1(claim,'request',data); raise exception 'premature'; exception when others then if sqlerrm not like '원청사 확정%' then raise; end if; end;
 data:=data||'{"phase":"confirmed"}'::jsonb;
 begin perform claim_submission_v1(claim,'record',data); raise exception 'missing'; exception when others then if sqlerrm not like '확정된%' then raise; end if; end;
 perform claim_submission_v1(claim,'record',data||'{"applied":0}'::jsonb);
 info:=claim_submission_v1(claim,'read');
 assert (info#>>'{submission,applied}')::numeric=0;
 data:=data||jsonb_build_object('id',info#>>'{submission,id}');
 begin perform claim_submission_v1(claim,'request',data||jsonb_build_object('approvers',array[mgr,mgr])); raise exception 'duplicate'; exception when others then if sqlerrm not like '기성 조회%' then raise; end if; end;
 perform claim_submission_v1(claim,'request',data);
 begin perform claim_submission_v1(claim,'request',data); raise exception 'duplicate request'; exception when others then if sqlerrm not like '결재 중%' then raise; end if; end;
 perform set_config('qa.uid',mgr::text,true);
 state:=statement_status_board_v1();
 assert state#>>'{0,claims,0,submission,approval}'='pending';
end $test$;
reset role;
update report_document_approval_steps set status='rejected' where status='pending';
update report_documents set status='rejected' where report_type='claim';
do $test$
declare
 claim uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 info jsonb;
begin
 assert statement_status_board_v1()#>>'{0,claims,0,submission,approval}'='rejected';
 perform set_config('qa.uid','11111111-1111-1111-1111-111111111111',true);
 info:=claim_submission_v1(claim,'read');
 perform claim_submission_v1(claim,'request',jsonb_build_object('version',info->>'version','id',info#>>'{submission,id}',
  'approvers',array['22222222-2222-2222-2222-222222222222']));
 assert (select max(current_round)=2 from report_documents where report_type='claim');
 update progress_claims set status='draft',updated_at=clock_timestamp() where id=claim;
 assert not exists(select 1 from report_documents where report_type='claim' and status='pending');
 assert exists(select 1 from report_documents where report_type='labor' and status='pending');
 assert exists(select 1 from report_documents where report_type='expense' and status='approved');
end $test$;
rollback;
