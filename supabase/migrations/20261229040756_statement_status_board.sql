set local lock_timeout='3s';
-- Aggregate only workflow metadata. Never deliver payroll snapshots or row contents.
create schema statement_board;
revoke all on schema statement_board from public, anon, authenticated;
grant usage on schema statement_board to authenticated;

-- A submission describes a particular saved version. Original claims and amounts stay untouched.
create table statement_board.submissions (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.progress_claims(id) on delete cascade,
  claim_version timestamptz not null,
  phase text not null check (phase in ('unsubmitted','submitted','confirmed')),
  requested numeric(18,2),
  applied numeric(18,2),
  submitted_on date,
  actor uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  check (phase='unsubmitted' or (requested is not null and submitted_on is not null)),
  check (phase<>'confirmed' or applied is not null)
);
create index submissions_current on statement_board.submissions (claim_id,claim_version,recorded_at desc);
alter table statement_board.submissions enable row level security;
create policy private_records on statement_board.submissions for all using (false) with check (false);
revoke all on statement_board.submissions from public,anon,authenticated;

create function statement_board.can_claim(site text, writing boolean)
returns boolean language sql stable security invoker set search_path='' as $$
  select auth.uid() is not null and nullif(btrim(site),'') is not null
    and public.progress_user_can_access_project(site)
    and public.labor_permission_allowed_v52_33(auth.uid(),'claim.statement.view',site)
    and (not writing
      or public.labor_permission_allowed_v52_33(auth.uid(),'claim.statement.create',site)
      or public.labor_permission_allowed_v52_33(auth.uid(),'claim.statement.edit',site)
      or public.labor_permission_allowed_v52_33(auth.uid(),'claim.statement.complete',site))
$$;

-- Claim approvals use the existing inbox, with an immutable server-generated amount snapshot.
alter table public.report_documents drop constraint report_documents_type_check;
alter table public.report_documents add constraint report_documents_type_check
  check (report_type in ('weekly','proposal','labor','expense','claim'));
create unique index statement_claim_requests on public.report_documents(report_key,current_round desc)
  where report_type='claim';
-- A final decision is tied to the saved version, even after the routine inbox cleanup.
do $keep$
declare src text:=pg_get_functiondef('public.purge_expired_approved_report_documents()'::regprocedure);
begin
  if strpos(src,'where document.report_type <> ''expense'' and document.status')=0 then raise exception 'Review retention rules'; end if;
  execute replace(src,'where document.report_type <> ''expense'' and document.status',
    'where document.report_type not in (''expense'',''claim'') and document.status');
end $keep$;
create policy statement_claim_reader on public.report_documents as restrictive for select to authenticated
  using (report_type <> 'claim' or statement_board.can_claim(project_name,false));

create function statement_board.step_access(doc uuid) returns boolean language sql stable
security definer set search_path='' as $$
  select auth.uid() is not null and not exists (
    select 1 from public.report_documents d where d.id=doc and d.report_type='claim'
      and statement_board.can_claim(d.project_name,false) is not true)
$$;
create policy statement_claim_step_reader on public.report_document_approval_steps as restrictive
  for select to authenticated using (statement_board.step_access(document_id));

create function statement_board.guard_step() returns trigger language plpgsql security definer set search_path='' as $$
declare site text;
begin
  select project_name into site from public.report_documents where id=old.document_id and report_type='claim';
  if found and (old.approver_user_id is distinct from auth.uid()
     or statement_board.can_claim(site,false) is not true
     or public.labor_permission_allowed_v52_33(auth.uid(),'approval.inbox.view',site) is not true) then
    raise exception '기성 내역서 결재 권한을 확인해 주세요.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger statement_claim_decision before update on public.report_document_approval_steps
  for each row when (new.status in ('approved','rejected') and old.status is distinct from new.status)
  execute function statement_board.guard_step();

create function statement_board.guard_document() returns trigger language plpgsql set search_path='' as $$
begin
  if (old.report_type='claim' or new.report_type='claim') and
    (old.report_type,old.project_name,old.report_key,old.payload,old.current_round,old.author_user_id)
    is distinct from (new.report_type,new.project_name,new.report_key,new.payload,new.current_round,new.author_user_id) then
    raise exception '기성 결재 원본은 변경할 수 없습니다.';
  end if;
  return new;
end $$;
create trigger statement_claim_document before update on public.report_documents
  for each row execute function statement_board.guard_document();

-- Reopening a claim invalidates only its pending request. Completed decisions remain historical.
create function statement_board.retire_request() returns trigger language plpgsql security definer set search_path='' as $$
declare doc uuid;
begin
  for doc in update public.report_documents set status='cancelled',updated_at=now()
    where report_type='claim' and report_key=old.id::text and status='pending' returning id loop
    update public.report_document_approval_steps set status='cancelled'
      where document_id=doc and status in ('pending','waiting');
  end loop;
  return null;
end $$;
create trigger statement_claim_reopened after update or delete on public.progress_claims
  for each row when (old.status in ('completed','confirmed')) execute function statement_board.retire_request();

-- Call only from authenticated, project-checked entry points.
create function statement_board.submission(p_id uuid,p_version timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',s.id,'phase',s.phase,'requested',s.requested,'applied',s.applied,
    'submittedOn',s.submitted_on,'approval',d.status,'round',d.current_round)
  from statement_board.submissions s
  left join lateral (
    select status,current_round from public.report_documents
    where report_type='claim' and report_key=p_id::text and payload->>'submissionId'=s.id::text
    order by current_round desc limit 1
  ) d on true
  where s.claim_id=p_id and s.claim_version=p_version order by s.recorded_at desc limit 1
$$;

create function statement_board.overview() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  access_info jsonb;
  result jsonb;
begin
  if uid is null or not exists (select 1 from public.user_profiles u where u.auth_user_id=uid
    and u.role in ('관리자','최고관리자') and u.account_status='active') then
    raise exception '관리자만 집계표를 조회할 수 있습니다.' using errcode='42501';
  end if;
  access_info:=public.get_my_runtime_access_v2();
  with sites as materialized (
    select r.project_name as site,r.start_date,r.end_date,
      statement_board.can_claim(r.project_name,false) as claim_ok,
      public.labor_statement_access_v1(r.project_name,false) as labor_ok
    from public.project_registry r
    where access_info->>'access_scope'='all' or (access_info->'project_names') ? r.project_name
  ), claims as (
    select c.project_name,c.id,c.claim_no,c.base_month,c.status,c.updated_at,
      coalesce(nullif(c.completed_by_name,''),nullif(c.updated_by_name,''),c.created_by_name) as writer,
      coalesce(c.current_material_amount,0)+coalesce(c.current_labor_amount,0)+coalesce(c.current_expense_amount,0) as amount,
      false as temporary
    from public.progress_claims c join sites a on a.site=c.project_name and a.claim_ok
    union all
    select w.project_name,c.id,w.claim_no,w.base_month,'draft',w.updated_at,
      coalesce(nullif(w.updated_by_name,''),w.created_by_name),null,true
    from public.progress_claim_work_drafts w join sites a on a.site=w.project_name and a.claim_ok
    left join public.progress_claims c on c.project_name=w.project_name and c.claim_no=w.claim_no
    where c.id is null or (c.status='draft' and w.updated_at>c.updated_at)
  ), payroll as (
    select w.project_name,w.snapshot->>'month' as ym,'labor_workbooks' as source,
      w.updated_at as changed,w.updated_by as actor,w.snapshot->>'author' as writer,1 as priority
    from public.labor_workbooks w join sites a on a.site=w.project_name and a.labor_ok
    union all
    select w.project_name,w.month,'labor_workbook_months',w.closed_at,w.closed_by,w.snapshot->>'author',2
    from public.labor_workbook_months w join sites a on a.site=w.project_name and a.labor_ok
    union all
    select w.project_name,w.month,'labor_workbook_drafts',w.updated_at,w.updated_by,w.snapshot->>'author',3
    from public.labor_workbook_drafts w join sites a on a.site=w.project_name and a.labor_ok
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'project',a.site,'start',a.start_date,'end',a.end_date,
    'configStart',dates.start_at,'configEnd',dates.end_at,
    'claimAccess',a.claim_ok,'laborAccess',a.labor_ok,
    'claims',case when a.claim_ok then coalesce((
      select jsonb_agg(jsonb_build_object('id',c.id,'number',c.claim_no,'month',to_char(c.base_month,'YYYY-MM'),
        'status',c.status,'amount',c.amount,'temporary',c.temporary,'author',c.writer,'updated',c.updated_at,
        'submission',case when c.status in ('completed','confirmed') then statement_board.submission(c.id,c.updated_at) end)
        order by c.claim_no desc,c.temporary desc)
      from (select distinct on (claim_no) * from claims where project_name=a.site order by claim_no desc,temporary desc) c
    ),'[]'::jsonb) end,
    'labor',case when a.labor_ok then coalesce((
      select jsonb_agg(jsonb_build_object('month',l.ym,'source',l.source,'updated',l.changed,
        'author',coalesce(nullif(l.writer,''),p.manager_name),'round',d.current_round,
        'status',case when l.source='labor_workbook_months' then 'closed' else coalesce(d.status,'draft') end)
        order by l.ym desc)
      from (select distinct on (ym) * from payroll where project_name=a.site and ym is not null order by ym desc,priority) l
      left join public.user_profiles p on p.auth_user_id=l.actor
      left join lateral (select status,current_round from public.report_documents
        where project_name=a.site and report_type='labor' and report_key=l.ym order by current_round desc limit 1) d on true
    ),'[]'::jsonb) end
  ) order by a.site),'[]'::jsonb) into result
  from sites a
  left join lateral (
    select max(coalesce(config_json->>'projectStartDate',config_json->>'project_start_date',
      config_json->>'startDate',config_json->>'start_date')) as start_at,
      max(coalesce(config_json->>'projectEndDate',config_json->>'project_end_date',
      config_json->>'endDate',config_json->>'end_date')) as end_at
    from public.building_settings where project_name=a.site
  ) dates on true;
  return result;
end $$;

create function statement_board.candidates(site text)
returns table(user_id uuid,full_name text,position_name text)
language sql stable security invoker set search_path='' as $$
  select c.user_id,c.full_name,c.position_name
  from public.list_report_approval_candidates() c
  where c.user_id<>auth.uid()
    and public.labor_permission_allowed_v52_33(c.user_id,'claim.statement.view',site)
    and public.labor_permission_allowed_v52_33(c.user_id,'approval.inbox.view',site)
$$;

-- Read details, record the result of an external submission, or explicitly send
-- an internal request. No mail or external transmission is performed by a save.
create function statement_board.claim_action(p_id uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  c public.progress_claims%rowtype;
  info jsonb;
  can_write boolean;
  phase text;
  requested numeric;
  applied numeric;
  submitted_on date;
  approvers uuid[];
  n int;
  doc uuid;
  seq int;
  amount numeric;
begin
  if auth.uid() is null or p_action is null or p_action not in ('read','record','request') then
    raise exception '올바른 요청이 아닙니다.' using errcode='42501';
  end if;
  select * into c from public.progress_claims where id=p_id;
  if not found or statement_board.can_claim(c.project_name,p_action<>'read') is not true then
    raise exception '기성 내역서 권한을 확인해 주세요.' using errcode='42501';
  end if;
  if p_action<>'read' then
    select * into c from public.progress_claims where id=p_id and project_name=c.project_name for update;
    if not found then raise exception '회차를 다시 확인해 주세요.'; end if;
  end if;
  if c.status is null or c.status not in ('completed','confirmed') then raise exception '기성 내역서 작성완료 후 등록하세요.'; end if;
  can_write:=statement_board.can_claim(c.project_name,true);
  info:=statement_board.submission(c.id,c.updated_at);
  amount:=coalesce(c.current_material_amount,0)+coalesce(c.current_labor_amount,0)+coalesce(c.current_expense_amount,0);
  if p_action='read' then
    return jsonb_build_object('project',c.project_name,'number',c.claim_no,'version',c.updated_at,
      'month',to_char(c.base_month,'YYYY-MM'),'amount',amount,'submission',info,'canWrite',can_write,
      'candidates',case when can_write then (select coalesce(jsonb_agg(to_jsonb(t) order by t.full_name),'[]'::jsonb)
        from statement_board.candidates(c.project_name) t) end);
  end if;
  if (p_data->>'version')::timestamptz is distinct from c.updated_at or
     (p_data->>'id') is distinct from (info->>'id') then
    raise exception '다른 곳에서 자료가 변경됐습니다. 창을 다시 열어 확인하세요.';
  end if;
  if info->>'approval' in ('pending','approved') then
    raise exception '결재 중이거나 최종 승인된 제출 내역입니다.';
  end if;
  if p_action='record' then
    phase:=p_data->>'phase';
    if phase is null or phase not in ('submitted','confirmed','unsubmitted') then raise exception '제출 상태를 선택하세요.'; end if;
    if phase<>'unsubmitted' then
      submitted_on:=(p_data->>'submittedOn')::date;
      if submitted_on is null or not isfinite(submitted_on) or submitted_on>(now() at time zone 'Asia/Seoul')::date then
        raise exception '제출일을 확인해 주세요.';
      end if;
      if coalesce(p_data->>'requested','') !~ '^-?[0-9]{1,15}([.][0-9]{1,2})?$'
         or (p_data->>'applied' is not null and p_data->>'applied' !~ '^-?[0-9]{1,15}([.][0-9]{1,2})?$') then
        raise exception '요청금액과 반영금액을 숫자로 입력하세요.';
      end if;
      requested:=(p_data->>'requested')::numeric;
      applied:=(p_data->>'applied')::numeric;
      if phase='confirmed' and applied is null then raise exception '확정된 반영금액을 입력하세요.'; end if;
    end if;
    insert into statement_board.submissions(claim_id,claim_version,phase,requested,applied,submitted_on,actor)
      values (c.id,c.updated_at,phase,requested,applied,submitted_on,auth.uid());
    return jsonb_build_object('recorded',true);
  end if;

  if info->>'phase' is distinct from 'confirmed' then raise exception '원청사 확정 후 결재를 요청하세요.'; end if;
  select array_agg(x::uuid order by ord) into approvers from jsonb_array_elements_text(p_data->'approvers') with ordinality a(x,ord);
  n:=cardinality(approvers);
  if n is null or n not between 1 and 3 or auth.uid()=any(approvers)
     or (select count(distinct user_id) from statement_board.candidates(c.project_name) where user_id=any(approvers))<>n then
    raise exception '기성 조회 및 결재 권한이 있는 결재자를 중복 없이 1~3명 지정하세요.';
  end if;
  select coalesce(max(current_round),0)+1 into seq from public.report_documents
    where report_type='claim' and report_key=c.id::text;
  insert into public.report_documents(report_type,report_key,title,project_name,author_user_id,
    author_name,author_position,status,current_round,submitted_at,payload)
  select 'claim',c.id::text,to_char(c.base_month,'YYYY-MM')||' 기성 내역서 · '||c.claim_no||'회차',
    c.project_name,auth.uid(),coalesce(nullif(btrim(manager_name),''),'성명 미등록'),position_title,'pending',seq,now(),
    jsonb_build_object('submissionId',info->>'id','month',to_char(c.base_month,'YYYY-MM'),'number',c.claim_no,
      'amount',amount,'requested',info->'requested','applied',info->'applied','submittedOn',info->>'submittedOn')
  from public.user_profiles where auth_user_id=auth.uid() and account_status='active'
  returning id into doc;
  if doc is null then raise exception '활성 회원만 결재 요청할 수 있습니다.'; end if;
  insert into public.report_document_approval_steps(document_id,approval_round,step_order,approver_user_id,
    approver_name,approver_position,status,created_at)
  select doc,seq,u.ord,u.id,t.full_name,t.position_name,case when u.ord=1 then 'pending' else 'waiting' end,now()
  from unnest(approvers) with ordinality u(id,ord) join statement_board.candidates(c.project_name) t on t.user_id=u.id;
  if (select count(*) from public.report_document_approval_steps where document_id=doc)<>n then
    raise exception '결재자 권한이 변경되었습니다. 다시 확인하세요.';
  end if;
  return jsonb_build_object('requested',true,'round',seq);
end $$;

create function public.statement_status_board_v1() returns jsonb language sql stable security invoker set search_path='' as $$
  select statement_board.overview()
$$;
create function public.claim_submission_v1(p_id uuid,p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select statement_board.claim_action(p_id,p_action,p_data)
$$;
revoke all on all functions in schema statement_board from public,anon,authenticated;
grant execute on function statement_board.can_claim(text,boolean),statement_board.step_access(uuid),
  statement_board.overview(),statement_board.claim_action(uuid,text,jsonb) to authenticated;
revoke all on function public.statement_status_board_v1(),public.claim_submission_v1(uuid,text,jsonb) from public,anon;
grant execute on function public.statement_status_board_v1(),public.claim_submission_v1(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
