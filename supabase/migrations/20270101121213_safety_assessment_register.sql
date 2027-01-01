-- Preserve existing finding history and restrict new records to the same safety perimeter.
set local lock_timeout='5s';
create table site_guard.assessment_cycles (
  project_name text not null, starts date not null, days integer not null check (days in (7,14)),
  revision uuid not null default gen_random_uuid(), changed_by uuid not null,
  changed_at timestamptz not null default now(), primary key (project_name,starts)
);
create table site_guard.assessment_uploads (
  object_key text primary key,
  project_name text not null,
  kind text not null check (kind in ('initial','recurring')),
  assessed date not null, period_start date, period_end date,
  check ((kind='initial' and period_start is null and period_end is null)
    or (kind='recurring' and period_start is not null and period_end is not null and assessed between period_start and period_end)),
  file_name text not null, bytes bigint not null check(bytes between 1 and 20971520),
  created_by uuid not null, created_at timestamptz not null default now(), submitted timestamptz
);
create unique index assessment_once on site_guard.assessment_uploads(project_name)
  where submitted is not null and kind='initial';
create unique index assessment_period on site_guard.assessment_uploads(project_name,period_start)
  where submitted is not null and kind='recurring';
alter table site_guard.assessment_cycles enable row level security;
alter table site_guard.assessment_uploads enable row level security;
revoke all on site_guard.assessment_cycles,site_guard.assessment_uploads from public,anon,authenticated;
create policy cycle_rpc_only on site_guard.assessment_cycles as restrictive for all to authenticated,anon using(false) with check(false);
create policy uploads_rpc_only on site_guard.assessment_uploads as restrictive for all to authenticated,anon using(false) with check(false);

insert into storage.buckets(id,name,public,file_size_limit)
 values('safety-assessments','safety-assessments',false,20971520);

-- A file is never public. Upload only to a reserved key, read only after registration.
-- The uploader can remove an abandoned transfer but cannot replace a filed report.
create function site_guard.assessment_file_access(path text, op text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists (
    select 1 from site_guard.assessment_uploads a where a.object_key=path
      and a.project_name in (select site_guard.safety_sites()) and
       ((a.submitted is not null and op='read') or
        (a.submitted is null and a.created_by=auth.uid() and
          (op in ('read','cancel') or (op='upload' and a.created_at>now()-interval '30 minutes')))))
$$;
revoke all on function site_guard.assessment_file_access(text,text) from public,anon;
grant execute on function site_guard.assessment_file_access(text,text) to authenticated;
create policy safety_read_file on storage.objects for select to authenticated
  using(bucket_id='safety-assessments' and site_guard.assessment_file_access(name,'read'));
create policy safety_upload_file on storage.objects for insert to authenticated
  with check(bucket_id='safety-assessments' and site_guard.assessment_file_access(name,'upload'));
create policy safety_cancel_file on storage.objects for delete to authenticated
  using(bucket_id='safety-assessments' and site_guard.assessment_file_access(name,'cancel'));

create function site_guard.assessment_action(p_site text,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
  uid uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Seoul')::date;
  plan site_guard.assessment_cycles%rowtype; doc site_guard.assessment_uploads%rowtype;
  start_on date; finish date; duration int; ext text;
begin
  if uid is null or not exists(select from site_guard.safety_sites() s where s=p_site) then
    raise exception '이 현장에 대한 안전관리 권한을 확인해 주세요.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('safety-assessment:'||p_site,0));
  if p_action='cycle' then
    start_on:=(p_data->>'start')::date; duration:=(p_data->>'days')::int;
    if start_on is null or not isfinite(start_on) or start_on<date '1900-01-01' or start_on>date '9999-01-01'
      or duration is null or duration not in (7,14) then raise exception '첫 회차 시작일과 1주 또는 2주 주기를 확인해 주세요.'; end if;
    select * into plan from site_guard.assessment_cycles where project_name=p_site order by starts desc limit 1;
    if plan.revision is distinct from (p_data->>'revision')::uuid then
      raise exception '다른 사용자가 주기를 변경했습니다. 새로고침 후 확인해 주세요.' using errcode='40001'; end if;
    if plan.starts is not null then
      if exists(select from site_guard.assessment_uploads where project_name=p_site and kind='recurring' and submitted is not null)
        or exists(select from site_guard.assessment_cycles where project_name=p_site and starts<plan.starts) then
        if plan.starts>today then
          if start_on<>plan.starts then raise exception '예약된 변경일을 확인해 주세요.'; end if;
          delete from site_guard.assessment_cycles where project_name=p_site and starts=plan.starts;
        elsif start_on<>plan.starts+((today-plan.starts)/plan.days+1)*plan.days then
          raise exception '기존 회차를 보존하려면 다음 회차부터 주기를 변경해 주세요.';
        end if;
      else
        delete from site_guard.assessment_cycles where project_name=p_site;
      end if;
    end if;
    insert into site_guard.assessment_cycles(project_name,starts,days,changed_by) values(p_site,start_on,duration,uid);
    return jsonb_build_object('saved',true);
  elsif p_action='prepare' then
    doc.kind:=p_data->>'kind'; doc.assessed:=(p_data->>'date')::date;
    doc.file_name:=btrim(p_data->>'name'); doc.bytes:=(p_data->>'size')::bigint;
    ext:=lower(substring(doc.file_name from '[.]([a-zA-Z0-9]+)$'));
    if doc.kind is null or doc.kind not in ('initial','recurring') or doc.assessed is null
      or doc.assessed<date '1900-01-01' or doc.assessed>today then raise exception '평가 종류와 실시일을 확인해 주세요.'; end if;
    if doc.bytes is null or doc.bytes not between 1 and 20971520 or char_length(doc.file_name)>200
      or doc.file_name ~ '[[:cntrl:]/\\:*?"<>|]' or ext is null
      or ext not in ('pdf','hwp','hwpx','xlsx','xls','docx','jpg','jpeg','png') then
      raise exception '파일 형식과 용량을 확인해 주세요. 최대 20MB까지 등록할 수 있습니다.'; end if;
    doc.object_key:=gen_random_uuid()::text||'.'||ext;
  elsif p_action='publish' then
    select * into doc from site_guard.assessment_uploads where project_name=p_site and object_key=p_data->>'key'
      and created_by=uid for update;
    if not found then raise exception '등록할 파일을 확인해 주세요.' using errcode='42501'; end if;
    if doc.submitted is not null then return jsonb_build_object('saved',true); end if;
    perform from storage.objects o where o.bucket_id='safety-assessments' and o.name=doc.object_key
      and o.owner_id=uid::text and (o.metadata->>'size')::bigint=doc.bytes for update;
    if not found then raise exception '파일 전송이 완료되지 않았습니다. 다시 등록해 주세요.'; end if;
  else raise exception '지원하지 않는 평가 요청입니다.';
  end if;

  if doc.kind='recurring' then
    select * into plan from site_guard.assessment_cycles where project_name=p_site and starts<=doc.assessed
      order by starts desc limit 1;
    if not found then raise exception '평가일에 해당하는 수시평가 주기를 설정해 주세요.'; end if;
    start_on:=plan.starts+((doc.assessed-plan.starts)/plan.days)*plan.days;
    finish:=start_on+plan.days-1;
    if (p_action='publish' and (doc.period_start,doc.period_end) is distinct from (start_on,finish))
      or (p_action='prepare' and ((p_data->>'start')::date,(p_data->>'end')::date) is distinct from (start_on,finish))
      then raise exception '회차 기간이 변경되었습니다. 새로고침 후 확인해 주세요.' using errcode='40001'; end if;
  end if;
  if exists(select from site_guard.assessment_uploads where project_name=p_site and submitted is not null
    and kind=doc.kind and period_start is not distinct from start_on) then
    raise exception '이미 제출된 평가입니다. 새로고침 후 확인해 주세요.' using errcode='23505'; end if;
  if p_action='prepare' then
    insert into site_guard.assessment_uploads(object_key,project_name,kind,assessed,period_start,period_end,file_name,bytes,created_by)
      values(doc.object_key,p_site,doc.kind,doc.assessed,start_on,finish,doc.file_name,doc.bytes,uid);
    return jsonb_build_object('key',doc.object_key);
  end if;
  update site_guard.assessment_uploads set submitted=now() where object_key=doc.object_key;
  return jsonb_build_object('saved',true);
end $fn$;
create function public.safety_assessment_v1(p_site text,p_action text,p_data jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select site_guard.assessment_action(p_site,p_action,p_data)
$$;
revoke all on function site_guard.assessment_action(text,text,jsonb),public.safety_assessment_v1(text,text,jsonb) from public,anon;
grant execute on function site_guard.assessment_action(text,text,jsonb),public.safety_assessment_v1(text,text,jsonb) to authenticated;

-- A field worker may raise and close a finding without waiting for a head office assignment.
create or replace function site_guard.save_finding(p_site text,p_item jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  item uuid:=(p_item->>'id')::uuid;
  next_state text:=p_item->>'state';
  answer text:=btrim(coalesce(p_item->>'result',''));
begin
  if uid is null or not exists(select 1 from site_guard.safety_sites() s where s=p_site) then
    raise exception '안전관리 접근 권한이 없습니다.' using errcode='42501';
  end if;
  if item is null then
    next_state:=coalesce(next_state,'미조치');
    if next_state not in ('미조치','조치 완료') or (next_state='조치 완료' and answer='') then
      raise exception '조치 완료 시 조치 결과를 입력해 주세요.'; end if;
    insert into site_guard.safety_findings(project_name,title,place,assignee,instruction,deadline,created_by,updated_by,state,result)
      values(p_site,btrim(p_item->>'name'),btrim(p_item->>'place'),btrim(p_item->>'by'),btrim(p_item->>'need'),
        (p_item->>'deadline')::date,uid,uid,next_state,case when next_state='조치 완료' then answer else '' end) returning id into item;
  else
    if next_state is null or next_state not in ('조치 중','조치 완료') or answer='' then
      raise exception '진행 상황 또는 조치 결과를 입력해 주세요.';
    end if;
    update site_guard.safety_findings set state=next_state,result=answer,revision=revision+1,updated_by=uid,updated_at=now()
    where id=item and project_name=p_site and revision=(p_item->>'revision')::integer and state<>'조치 완료';
    if not found then raise exception '조치 상태가 변경되었습니다. 새로고침 후 다시 확인해 주세요.' using errcode='40001'; end if;
  end if;
  return item;
end $$;

-- Keep the old client response shape during rollout, but never fetch payroll or attendance data.
create or replace function site_guard.safety_snapshot(p_day date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare allowed text[];
begin
  if auth.uid() is null or p_day is null then raise exception '로그인과 기준일을 확인해 주세요.'; end if;
  allowed:=array(select * from site_guard.safety_sites() order by 1);
  return jsonb_build_object(
    'sites',allowed,'reports','[]'::jsonb,'workers','[]'::jsonb,
    'plans',(select coalesce(jsonb_agg(jsonb_build_object('site',c.project_name,'start',c.starts,
      'days',c.days,'revision',c.revision) order by c.starts),'[]') from site_guard.assessment_cycles c
      where c.project_name=any(allowed)),
    'assessments',(select coalesce(jsonb_agg(jsonb_build_object('site',f.project_name,'kind',f.kind,'date',f.assessed,
      'start',f.period_start,'end',f.period_end,'file',f.file_name,'key',f.object_key,'size',f.bytes,
      'submitted',(f.submitted at time zone 'Asia/Seoul')::date) order by f.assessed desc),'[]')
      from site_guard.assessment_uploads f where f.project_name=any(allowed) and f.submitted is not null),
    'issues',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'site',i.project_name,'name',i.title,'place',i.place,
      'by',i.assignee,'need',i.instruction,'reported',i.reported,'deadline',i.deadline,'state',i.state,'result',i.result,
      'revision',i.revision,'updated',(i.updated_at at time zone 'Asia/Seoul')::date) order by i.deadline,i.id),'[]')
      from site_guard.safety_findings i where i.project_name=any(allowed))
  );
end $$;
update public.permission_templates set description='전체 현장 위험성평가 조회·등록 및 부적합 자체점검·조치. 공사관리 접근 불가.'
  where code='hq_safety_portal';
