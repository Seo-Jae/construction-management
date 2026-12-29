-- One active approval per site/month. The normal inbox owns routing and decisions.
-- Each resubmission gets its own ID so an old open inbox cannot approve a new request.
create schema labor_approval;
revoke all on schema labor_approval from public,anon;
grant usage on schema labor_approval to authenticated;

alter table public.report_documents drop constraint report_documents_type_check;
alter table public.report_documents add constraint report_documents_type_check
  check (report_type in ('weekly','proposal','labor'));
create unique index labor_approval_active on public.report_documents(project_name,report_key)
  where report_type='labor' and status in ('pending','approved');
create index labor_approval_history on public.report_documents(project_name,report_key,submitted_at desc)
  where report_type='labor';

-- Report readers may have no payroll access. Never export the workbook or personnel to the inbox.
create policy labor_report_reader on public.report_documents as restrictive for select
  to authenticated using (report_type <> 'labor' or public.labor_statement_access_v1(project_name,false));

-- Reuse the installed close calculation through the last read, before the archive INSERT.
-- Fail deployment if its boundary or the existing close permission guard changes.
do $install$
declare
  body text;
  boundary constant text := 'insert into public.labor_workbook_months(project_name,month,snapshot,closed_by)';
  guard constant text := 'public.labor_workbook_can_close_v1(p_project)';
begin
  select prosrc into strict body from pg_proc where oid =
    'public.close_labor_workbook_month_v2(text,bigint,jsonb,jsonb,text)'::regprocedure;
  if strpos(body,boundary)=0 or strpos(body,guard)=0 then
    raise exception 'Unexpected close implementation';
  end if;
  body:=split_part(body,boundary,1);
  if strpos(body,'v_archive:=')=0 or body ~* '(insert into|delete from|update public[.]|execute )' then
    raise exception 'Close preflight must not write data';
  end if;
  body:=replace(body,guard,'public.labor_statement_access_v1(p_project,true)');
  execute format('create function labor_approval.preview(p_project text,p_expected_revision bigint,
    p_posting jsonb,p_construction jsonb,p_author text) returns jsonb
    language plpgsql set search_path=pg_catalog,public,pg_temp as %L',body||'return v_archive; end;');
end $install$;
revoke all on function labor_approval.preview(text,bigint,jsonb,jsonb,text) from public,anon,authenticated;

create function labor_approval.fingerprint(data jsonb) returns text
language sql immutable strict set search_path=pg_catalog as $$
  select encode(sha256(convert_to(data::text,'UTF8')),'hex')
$$;

create function labor_approval.candidates(p_project text)
returns table(user_id uuid,full_name text,position_name text)
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select c.user_id,c.full_name,c.position_name from public.list_report_approval_candidates() c
  where auth.uid() is not null and public.labor_statement_access_v1(p_project,true)
    and public.labor_permission_allowed_v52_33(c.user_id,'labor.cost.view',p_project)
    and public.labor_permission_allowed_v52_33(c.user_id,'approval.inbox.view',p_project)
$$;
create function public.labor_approval_candidates_v1(p_project text)
returns table(user_id uuid,full_name text,position_name text)
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
  select * from labor_approval.candidates(p_project)
$$;

create function labor_approval.submit(p_project text,p_month text,p_revision bigint,
  p_posting jsonb,p_approvers uuid[]) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  w public.labor_workbooks%rowtype;
  archive jsonb;
  doc uuid;
  n int := cardinality(p_approvers);
  seq int;
begin
  if auth.uid() is null or public.labor_statement_access_v1(p_project,true) is not true
     or public.labor_statement_access_v1(p_project,false) is not true then
    raise exception '이 현장의 노임 내역서 작성 권한이 필요합니다.' using errcode='42501';
  end if;
  if n is null or n not between 1 and 3 or auth.uid()=any(p_approvers)
     or (select count(distinct user_id) from labor_approval.candidates(p_project)
         where user_id=any(p_approvers))<>n then
    raise exception '본인을 제외한 노임 조회 가능 결재자를 중복 없이 1~3명 선택하세요.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
  select * into w from public.labor_workbooks where project_name=p_project for update;
  if not found or w.revision is distinct from p_revision or w.snapshot->>'month' is distinct from p_month then
    raise exception '저장본이 변경됐습니다. 다시 열어 확인하세요.';
  end if;
  if exists(select 1 from public.report_documents where report_type='labor'
    and project_name=p_project and report_key=p_month and status in ('pending','approved')) then
    raise exception '이미 결재 중이거나 최종 승인된 노임 내역서입니다.';
  end if;
  -- All amounts, including deductions and team allocations, come from the saved workbook.
  archive:=labor_approval.preview(p_project,p_revision,p_posting,null,null);
  select coalesce(max(current_round),0)+1 into seq from public.report_documents
    where report_type='labor' and project_name=p_project and report_key=p_month;
  insert into public.report_documents(report_type,report_key,title,project_name,author_user_id,
    author_name,author_position,status,current_round,created_at,submitted_at,updated_at,payload)
  select 'labor',p_month,p_month||' 노임 내역서',p_project,auth.uid(),coalesce(nullif(btrim(manager_name),''),'성명 미등록'),
    position_title,'pending',seq,now(),now(),now(),
    jsonb_build_object('month',p_month,'revision',p_revision,'round',seq,'stepCount',n,
      'workbook',labor_approval.fingerprint(w.snapshot),'archive',labor_approval.fingerprint(archive),
      'summary',(archive->'monthClose')-array['outsideExpenses','directLaborEntries'])
    from public.user_profiles where auth_user_id=auth.uid() and coalesce(account_status,'active')='active'
  returning id into strict doc;
  insert into public.report_document_approval_steps(document_id,approval_round,step_order,approver_user_id,
    approver_name,approver_position,status,created_at)
  select doc,seq,u.ord,u.id,c.full_name,c.position_name,
    case when u.ord=1 then 'pending' else 'waiting' end,now()
  from unnest(p_approvers) with ordinality u(id,ord)
  join labor_approval.candidates(p_project) c on c.user_id=u.id;
  if (select count(*) from public.report_document_approval_steps where document_id=doc)<>n then
    raise exception '결재자 권한이 변경됐습니다. 다시 선택하세요.';
  end if;
  return doc;
end $$;
create function public.submit_labor_approval_v1(p_project text,p_month text,p_revision bigint,
  p_posting jsonb,p_approvers uuid[]) returns uuid
language sql security invoker set search_path=pg_catalog,pg_temp as $$
  select labor_approval.submit(p_project,p_month,p_revision,p_posting,p_approvers)
$$;

-- Shared document: a closer need not be the user who submitted it.
create function labor_approval.state(p_project text,p_month text,p_revision bigint) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare d public.report_documents%rowtype;
begin
  if auth.uid() is null or public.labor_statement_access_v1(p_project,false) is not true then
    raise exception '노임 조회 권한이 없습니다.' using errcode='42501';
  end if;
  if not exists(select 1 from public.labor_workbooks where project_name=p_project
    and revision=p_revision and snapshot->>'month'=p_month) then
    return jsonb_build_object('status','stale');
  end if;
  select * into d from public.report_documents where report_type='labor' and project_name=p_project
    and report_key=p_month order by current_round desc limit 1;
  if not found then return jsonb_build_object('status','draft'); end if;
  return jsonb_build_object('status',d.status,'round',d.current_round,'requester',d.author_name,
    'summary',d.payload->'summary','steps',(select jsonb_agg(jsonb_build_object(
      'userId',approver_user_id,'fullName',approver_name,'position',approver_position,
      'status',status,'comment',comment) order by step_order)
    from public.report_document_approval_steps where document_id=d.id and approval_round=d.current_round));
end $$;
create function public.labor_approval_state_v1(p_project text,p_month text,p_revision bigint) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
  select labor_approval.state(p_project,p_month,p_revision)
$$;
revoke all on all functions in schema labor_approval from public,anon,authenticated;
grant execute on function labor_approval.submit(text,text,bigint,jsonb,uuid[]),
  labor_approval.state(text,text,bigint),labor_approval.candidates(text) to authenticated;
revoke all on function public.submit_labor_approval_v1(text,text,bigint,jsonb,uuid[]),
  public.labor_approval_state_v1(text,text,bigint), public.labor_approval_candidates_v1(text) from public,anon;
grant execute on function public.submit_labor_approval_v1(text,text,bigint,jsonb,uuid[]),
  public.labor_approval_state_v1(text,text,bigint), public.labor_approval_candidates_v1(text) to authenticated;

-- The existing approval RPC checks actor and step order. Check current site rights too,
-- including intermediate decisions which leave report_documents.status pending.
create function labor_approval.step_visible(doc uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select not exists(select 1 from public.report_documents d where d.id=doc and d.report_type='labor'
    and public.labor_statement_access_v1(d.project_name,false) is not true)
$$;
revoke all on function labor_approval.step_visible(uuid) from public,anon;
grant execute on function labor_approval.step_visible(uuid) to authenticated;
create policy labor_step_reader on public.report_document_approval_steps as restrictive for select
  to authenticated using (labor_approval.step_visible(document_id));

create function labor_approval.guard_decision() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare site text;
begin
  select project_name into site from public.report_documents where id=old.document_id and report_type='labor';
  if found and (old.approver_user_id is distinct from auth.uid()
      or public.labor_statement_access_v1(site,false) is not true
      or public.labor_permission_allowed_v52_33(auth.uid(),'approval.inbox.view',site) is not true) then
    raise exception '이 현장의 노임 결재 권한을 확인하세요.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger labor_step_decision before update on public.report_document_approval_steps
  for each row when (new.status in ('approved','rejected') and old.status is distinct from new.status)
  execute function labor_approval.guard_decision();

create function labor_approval.guard_report() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
  if (old.report_type='labor' or new.report_type='labor') and
      (old.report_type,old.project_name,old.report_key,old.payload,old.current_round,old.author_user_id)
      is distinct from
      (new.report_type,new.project_name,new.report_key,new.payload,new.current_round,new.author_user_id) then
    raise exception '노임 결재 원본을 변경할 수 없습니다. 수정 후 재결재를 요청하세요.';
  end if;
  return new;
end $$;
create trigger labor_report_immutable before update on public.report_documents
  for each row execute function labor_approval.guard_report();

-- Compare actual saved content, not revision alone. Switching months and saving identical
-- content can advance revision. Changed carryover and edits invalidate the affected month.
create function labor_approval.invalidate() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare doc uuid;
begin
  update public.report_documents set status='cancelled',updated_at=now()
    where report_type='labor' and project_name=new.project_name and report_key=new.snapshot->>'month'
      and status in ('pending','approved')
      and payload->>'workbook' is distinct from labor_approval.fingerprint(new.snapshot)
    returning id into doc;
  if doc is not null then
    update public.report_document_approval_steps set status='cancelled'
      where document_id=doc and status in ('waiting','pending');
  end if;
  return new;
end $$;
create trigger labor_saved_content_changed after insert or update of snapshot on public.labor_workbooks
  for each row execute function labor_approval.invalidate();

-- Both RPC versions, older apps and direct INSERTs reach the same boundary. The
-- archive must be exactly the approved server calculation, including construction.
create function labor_approval.require_final() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare w public.labor_workbooks%rowtype; d public.report_documents%rowtype;
begin
  if auth.uid() is null or new.closed_by is distinct from auth.uid()
     or public.labor_workbook_can_close_v1(new.project_name) is not true then
    raise exception '이 현장의 노임 월마감 권한이 없습니다.' using errcode='42501';
  end if;
  select * into w from public.labor_workbooks where project_name=new.project_name for update;
  select * into d from public.report_documents where report_type='labor'
    and project_name=new.project_name and report_key=new.month and status='approved' for update;
  if not found or w.snapshot->>'month' is distinct from new.month
     or d.payload->>'workbook' is distinct from labor_approval.fingerprint(w.snapshot)
     or d.payload->>'archive' is distinct from labor_approval.fingerprint(new.snapshot)
     or (select count(*) between 1 and 3 and count(*)=(d.payload->>'stepCount')::int
            and bool_and(status='approved' and acted_at is not null) from public.report_document_approval_steps
         where document_id=d.id and approval_round=d.current_round) is not true then
    raise exception '현재 저장본의 최종 승인이 완료되어야 월마감할 수 있습니다.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger labor_archive_approval before insert on public.labor_workbook_months
  for each row execute function labor_approval.require_final();
revoke all on function labor_approval.guard_decision(),labor_approval.guard_report(),
  labor_approval.invalidate(),labor_approval.require_final() from public,anon,authenticated;

-- Keep the usual inbox retention period, but never purge the approval needed to close.
do $retention$
declare
  def text:=pg_get_functiondef('public.purge_expired_approved_report_documents()'::regprocedure);
  needle text:=$old$document.status = 'approved'$old$;
begin
  if strpos(def,needle)=0 then raise exception 'Unexpected report cleanup implementation'; end if;
  execute replace(def,needle,needle||$new$
    and (document.report_type <> 'labor' or exists (
      select 1 from public.labor_workbook_months m where m.project_name=document.project_name
        and m.month=document.report_key))$new$);
end $retention$;
