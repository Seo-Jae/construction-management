-- A requested area is only a pending choice. All grants come from an approved
-- membership. Reuse the dated site assignments without granting legacy authoring.
alter table public.user_profiles
  add column requested_area text not null default 'construction' check (requested_area in ('construction','safety')),
  add column safety_only boolean not null default false;

insert into public.permission_templates(code,name,organization_type,department_code,description,sort_order,is_system,is_active)
values ('site_safety_portal','현장 안전 전용','현장','safety','배정 현장 안전 현황, 근로계약 조회, 부적합 조치',79,true,true),
       ('hq_safety_portal','본사 안전 전용','본사','safety','배정 현장 안전 현황 비교, 근로계약 조회, 부적합 조치',19,true,true);

-- Legacy construction RPCs consult the profile mirror instead of dated assignments.
-- Do not publish safety-only projects there. Re-evaluate when a super-admin changes the template.
create function site_guard.sync_safety_area() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  portal boolean:=new.permission_template_code in ('site_safety_portal','hq_safety_portal');
begin
  if portal then
    update public.user_profiles set safety_only=true,project_names='{}',project_name=null
      where auth_user_id=new.auth_user_id;
  elsif tg_op='UPDATE' and old.permission_template_code in ('site_safety_portal','hq_safety_portal') then
    update public.user_profiles set safety_only=false where auth_user_id=new.auth_user_id;
  end if;
  return new;
end $$;
revoke all on function site_guard.sync_safety_area() from public,anon,authenticated;
create trigger sync_safety_area after insert or update of permission_template_code on public.user_access_settings_v2
for each row execute function site_guard.sync_safety_area();

-- Preserve the deployed approval checks, project-key allocation, delegation and audit trail.
-- Fail closed if their definitions have drifted.
do $patch$
declare ddl text; original text; replacements text[]; item text[];
begin
  ddl:=pg_get_functiondef('public.handle_new_auth_user_profile()'::regprocedure);
  if strpos(ddl,'insert into public.user_profiles (')=0 or strpos(ddl,'new.id,')=0 then raise exception 'profile trigger changed'; end if;
  ddl:=replace(ddl,'insert into public.user_profiles (','insert into public.user_profiles (requested_area,');
  ddl:=replace(ddl,'new.id,',$new$case when metadata->>'requested_area'='safety' then 'safety' else 'construction' end, new.id,$new$);
  execute ddl;

  ddl:=pg_get_functiondef('public.signup_review_list()'::regprocedure);
  original:=ddl;
  ddl:=replace(ddl,'''organization'',u.organization_type','''area'',u.requested_area,''organization'',u.organization_type');
  if ddl=original then raise exception 'approval list changed'; end if;
  execute ddl;

  ddl:=pg_get_functiondef('public.review_signup(uuid,text,text)'::regprocedure);
  replacements:=array[
    [$a$if p_action='create' then$a$,$b$if u.requested_area='safety' and approved and (p_action<>'assign' or r.applicant is not null) then
      raise exception '안전관리 가입은 등록된 현장에만 배정할 수 있습니다.';
    end if;
    if p_action='create' then$b$],
    [$a$template:=case when u.organization_type='현장' then 'site_construction' else 'hq_construction' end;$a$,
    $b$template:=case when u.requested_area='safety' then case when u.organization_type='현장' then 'site_safety_portal' else 'hq_safety_portal' end
      when u.organization_type='현장' then 'site_construction' else 'hq_construction' end;$b$],
    [$a$u.organization_type,'construction',template$a$,$b$u.organization_type,u.requested_area,template$b$],
    [$a$set account_status=next_status,$a$,$b$set account_status=next_status,
      role=case when approved and u.requested_area='safety' and u.organization_type='본사' then '안전관리자' else u.role end,$b$],
    [$a$project_name=case when organization_type='본사'$a$,$b$project_name=case when approved and u.requested_area='safety' then null when organization_type='본사'$b$],
    [$a$project_names=case when approved then array[project]$a$,$b$project_names=case when approved and u.requested_area='safety' then '{}'::text[] when approved then array[project]$b$],
    [$a$next_status,'담당자',project$a$,$b$next_status,case when approved and u.requested_area='safety' and u.organization_type='본사' then '안전관리자' else '담당자' end,project$b$],
    [$a$next_status,'project',project$a$,$b$next_status,'project',project,'area',u.requested_area$b$]
  ];
  foreach item slice 1 in array replacements loop
    if strpos(ddl,item[1])=0 then raise exception 'approval workflow changed near %',item[1]; end if;
    ddl:=replace(ddl,item[1],item[2]);
  end loop;
  execute ddl;

  select pg_get_functiondef(oid) into strict ddl from pg_proc where pronamespace='public'::regnamespace
     and proname='admin_update_safety_manager_access_v52_14_9';
  original:=ddl;
  ddl:=replace(ddl,$a$p_permission_template_code <> 'hq_safety'$a$,$b$p_permission_template_code not in ('hq_safety','hq_safety_portal')$b$);
  if ddl=original then raise exception 'safety permission editor changed'; end if;
  execute ddl;
end $patch$;

create table site_guard.safety_findings (
  id uuid primary key default gen_random_uuid(),
  project_name text not null,
  title text not null check (length(title) between 1 and 120),
  place text not null check (length(place) between 1 and 100),
  assignee text not null check (length(assignee) between 1 and 60),
  instruction text not null check (length(instruction) between 1 and 1000),
  reported date not null default (now() at time zone 'Asia/Seoul')::date,
  deadline date not null,
  result text not null default '' check (length(result)<=1000),
  state text not null default '미조치' check(state in ('미조치','조치 중','조치 완료')),
  created_by uuid not null, updated_by uuid not null,
  updated_at timestamptz not null default now(), revision integer not null default 1,
  check(state<>'조치 완료' or length(btrim(result))>0)
);
create index safety_findings_project on site_guard.safety_findings(project_name,deadline);
alter table site_guard.safety_findings enable row level security;
revoke all on site_guard.safety_findings from public,anon,authenticated,service_role;
create policy safety_internal_only on site_guard.safety_findings for all using (false) with check(false);

create function site_guard.safety_sites() returns setof text
language sql stable security definer set search_path='' as $$
 select r.project_name from public.project_registry r
 where auth.uid() is not null and exists (
   select 1 from public.user_profiles u
   left join public.user_access_settings_v2 s on s.auth_user_id=u.auth_user_id
   where u.auth_user_id=auth.uid() and u.account_status='active'
     and (u.role='최고관리자' or (
       u.safety_only and s.department_code='safety' and s.permission_template_code in ('site_safety_portal','hq_safety_portal')
       and s.access_scope in ('selected','home_project')
       and exists(select 1 from public.user_project_access_v2 a
           where a.auth_user_id=u.auth_user_id and a.project_name=r.project_name and a.is_active
             and (a.access_start_date is null or a.access_start_date<=current_date)
             and (a.access_end_date is null or a.access_end_date>=current_date))
     ))
 )
$$;
revoke all on function site_guard.safety_sites() from public,anon,authenticated;
-- This projection never exposes contact, wages, national IDs, scans or raw reports.
-- Match the contract register's project/month/name key. Flag ambiguous same-day names.
create function site_guard.safety_snapshot(p_day date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare allowed text[];
begin
  if auth.uid() is null or p_day is null then raise exception '로그인과 기준일을 확인해 주세요.'; end if;
  allowed:=array(select * from site_guard.safety_sites() order by 1);
  return jsonb_build_object(
    'sites',allowed,
    'reports',(select coalesce(jsonb_agg(distinct d.project_name),'[]') from public.daily_reports d
      where d.project_name=any(allowed) and d.date in (to_char(p_day,'YY.MM.DD'),to_char(p_day,'YYYY-MM-DD'),to_char(p_day,'YY-MM-DD'),to_char(p_day,'YYYY.MM.DD'))),
    'workers',(
      with reports as (
        select distinct on (d.project_name) d.project_name,d.workers from public.daily_reports d
        where d.project_name=any(allowed) and d.date in (to_char(p_day,'YY.MM.DD'),to_char(p_day,'YYYY-MM-DD'),to_char(p_day,'YY-MM-DD'),to_char(p_day,'YYYY.MM.DD'))
        order by d.project_name,d.created_at desc nulls last,d.id
      ), entries as (
        select d.project_name, btrim(w->>'name') as name, coalesce(nullif(w->>'job',''),w->>'process') trade,
          lower(regexp_replace(w->>'name','[[:space:]]','','g')) as norm, seq
        from reports d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.workers)='array' then d.workers else '[]' end)
          with ordinality e(w,seq)
        where btrim(w->>'name')<>'' and (case when w->>'day' ~ '^[0-9]+([.][0-9]+)?$' then (w->>'day')::numeric else 0 end
          +case when w->>'night' ~ '^[0-9]+([.][0-9]+)?$' then (w->>'night')::numeric else 0 end)>0
      ), roster as (
        select *, count(*) over(partition by project_name,norm)>1 ambiguous from entries
      ), registry as (
        select w.project_name,w.name,w.job,w.normalized_name,r.id,r.status,r.contract_month,
          f.contract_start_date,f.contract_end_date,r.manager_confirmed_at
        from public.labor_contract_requirements r join public.labor_workers w on w.id=r.worker_id and w.project_name=r.project_name
        left join public.labor_contract_forms f on f.requirement_id=r.id and f.project_name=r.project_name and f.worker_id=r.worker_id
        where r.project_name=any(allowed) and r.contract_month=date_trunc('month',p_day)::date
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'site',coalesce(a.project_name,c.project_name),'name',coalesce(a.name,c.name),
        'trade',coalesce(nullif(a.trade,''),c.job),'present',a.seq is not null,
        'id',case when a.seq is null then c.id::text else a.project_name||':'||a.seq end,
        'status',case when a.ambiguous then 'ambiguous' else coalesce(c.status,'missing') end,
        'start',c.contract_start_date,'end',c.contract_end_date,
        'confirmed',(c.manager_confirmed_at at time zone 'Asia/Seoul')::date
      ) order by a.seq nulls last,c.name),'[]')
      from roster a full join registry c on a.project_name=c.project_name and a.norm=c.normalized_name and not a.ambiguous
    ),
    'issues',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'site',i.project_name,'name',i.title,'place',i.place,
      'by',i.assignee,'need',i.instruction,'reported',i.reported,'deadline',i.deadline,'state',i.state,'result',i.result,
      'revision',i.revision,'updated',(i.updated_at at time zone 'Asia/Seoul')::date) order by i.deadline,i.id),'[]')
      from site_guard.safety_findings i where i.project_name=any(allowed))
  );
end $$;
create function public.get_safety_workspace(p_day date) returns jsonb
language sql stable security invoker set search_path='' as $$select site_guard.safety_snapshot(p_day)$$;

create function site_guard.save_finding(p_site text,p_item jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  item uuid:=(p_item->>'id')::uuid;
  next_state text:=p_item->>'state';
begin
  if uid is null or not exists(select 1 from site_guard.safety_sites() s where s=p_site) then
    raise exception '안전관리 접근 권한이 없습니다.' using errcode='42501';
  end if;
  if item is null then
    insert into site_guard.safety_findings(project_name,title,place,assignee,instruction,deadline,created_by,updated_by)
      values(p_site,btrim(p_item->>'name'),btrim(p_item->>'place'),btrim(p_item->>'by'),btrim(p_item->>'need'),
        (p_item->>'deadline')::date,uid,uid) returning id into item;
  else
    if next_state not in ('조치 중','조치 완료') or coalesce(btrim(p_item->>'result'),'')='' then
      raise exception '진행 상황 또는 조치 결과를 입력해 주세요.';
    end if;
    update site_guard.safety_findings set state=next_state,result=btrim(p_item->>'result'),revision=revision+1,updated_by=uid,updated_at=now()
    where id=item and project_name=p_site and revision=(p_item->>'revision')::integer and state<>'조치 완료';
    if not found then raise exception '조치 상태가 변경되었습니다. 새로고침 후 다시 확인해 주세요.' using errcode='40001'; end if;
  end if;
  return item;
end $$;
create function public.save_safety_finding(p_site text,p_item jsonb) returns uuid
language sql security invoker set search_path='' as $$select site_guard.save_finding(p_site,p_item)$$;

revoke all on function site_guard.safety_snapshot(date),site_guard.save_finding(text,jsonb),
  public.get_safety_workspace(date),public.save_safety_finding(text,jsonb) from public,anon,authenticated;
grant execute on function site_guard.safety_snapshot(date),site_guard.save_finding(text,jsonb),
  public.get_safety_workspace(date),public.save_safety_finding(text,jsonb) to authenticated;
