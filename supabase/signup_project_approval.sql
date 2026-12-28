-- A request is not a project. Only an authenticated approver can materialize it.
create table public.signup_project_requests (
  applicant uuid primary key references auth.users(id) on delete cascade,
  contractor text not null check (length(contractor) between 1 and 50),
  site text not null check (length(site) between 1 and 80),
  start_date date, end_date date,
  check (start_date <= end_date)
);
create table public.signup_review_delegates (
  reviewer uuid primary key references auth.users(id) on delete cascade,
  assigned_by uuid not null, assigned_at timestamptz not null default now()
);
create table public.signup_project_owners (
  project_name text primary key references public.project_registry(project_name) on delete cascade,
  applicant uuid not null references auth.users(id) on delete cascade,
  approved_by uuid not null, approved_at timestamptz not null default now()
);
create index if not exists signup_project_owners_applicant_idx on public.signup_project_owners(applicant);
alter table public.signup_project_requests enable row level security;
alter table public.signup_review_delegates enable row level security;
alter table public.signup_project_owners enable row level security;
revoke all on public.signup_project_requests, public.signup_review_delegates, public.signup_project_owners from public, anon, authenticated;

-- Runs after the existing profile insertion trigger. Never read later edits to user_metadata.
create function public.capture_signup_project() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  m jsonb := new.raw_user_meta_data;
  firm text := btrim(m->>'contractor');
  site_name text := btrim(m->>'site');
begin
  if m->>'registration_kind' = 'new' then
    if m->>'organization_type' is distinct from '현장'
       or m->>'requested_project_name' is distinct from (firm || ' ' || site_name)
       or regexp_replace(firm || site_name,'[[:space:]]','','g') in ('본사','전체현장')
       or (firm || site_name) ~ '[[:cntrl:]]'
       or not exists(select from public.user_profiles where auth_user_id=new.id
                     and account_status='pending' and not coalesce(is_legacy_account,false)) then
      raise exception '신규 현장 신청 정보를 확인해 주세요.';
    end if;
    insert into public.signup_project_requests(applicant,contractor,site,start_date,end_date)
      values(new.id,firm,site_name,nullif(m->>'start_date','')::date,nullif(m->>'end_date','')::date);
  end if;
  return new;
end $$;
revoke all on function public.capture_signup_project() from public,anon,authenticated;
create trigger zz_capture_signup_project after insert on auth.users
  for each row execute function public.capture_signup_project();

create function public.can_review_signup() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.user_profiles u
    where u.auth_user_id=auth.uid() and u.account_status='active'
      and (u.role='최고관리자' or (u.role='관리자' and exists(
        select from public.signup_review_delegates d where d.reviewer=u.auth_user_id))))
$$;
create function public.revoke_signup_on_role_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.auth_user_id is distinct from new.auth_user_id or new.role is distinct from '관리자'
     or new.account_status is distinct from 'active' then
    delete from public.signup_review_delegates where reviewer=old.auth_user_id;
  end if;
  return new;
end $$;
revoke all on function public.revoke_signup_on_role_change() from public,anon,authenticated;
create trigger signup_role_change after update of role,account_status,auth_user_id on public.user_profiles
  for each row execute function public.revoke_signup_on_role_change();

create function public.set_signup_reviewer(p_reviewer uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare was_enabled boolean;
begin
  if not public.is_project_super_admin_v1() or p_enabled is null then raise exception '최고관리자만 승인 권한을 위임할 수 있습니다.'; end if;
  perform from public.user_profiles where auth_user_id=p_reviewer and role='관리자' and account_status='active' for update;
  if not found then raise exception '사용 중인 일반 관리자만 선택할 수 있습니다.'; end if;
  was_enabled:=exists(select from public.signup_review_delegates where reviewer=p_reviewer);
  if was_enabled=p_enabled then return; end if;
  if p_enabled then
    insert into public.signup_review_delegates(reviewer,assigned_by) values(p_reviewer,auth.uid());
  else
    delete from public.signup_review_delegates where reviewer=p_reviewer;
  end if;
  insert into public.user_access_audit_log_v2(target_user_id,changed_by,before_value,after_value,change_summary,changed_fields)
  values(p_reviewer,auth.uid(),jsonb_build_object('signup_review',was_enabled),jsonb_build_object('signup_review',p_enabled),
    case when p_enabled then '회원가입 및 현장 개설 승인 위임' else '회원가입 및 현장 개설 승인 위임 회수' end,'["signup_review"]'::jsonb);
end $$;

create function public.signup_review_list() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.can_review_signup() then raise exception '회원가입 승인 권한이 없습니다.'; end if;
  return jsonb_build_object(
    'delegates',case when public.is_project_super_admin_v1() then
       (select coalesce(jsonb_agg(reviewer),'[]') from public.signup_review_delegates) else '[]'::jsonb end,
    'pending',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',u.auth_user_id,'name',u.manager_name,'position',u.position_title,'email',u.email,
      'organization',u.organization_type,'project',u.requested_project_name,'created',u.created_at,
      'contractor',r.contractor,'site',r.site,'start',r.start_date,'end',r.end_date) order by u.created_at),'[]')
    from public.user_profiles u left join public.signup_project_requests r on r.applicant=u.auth_user_id
    where u.account_status='pending' and u.role='담당자' and not coalesce(u.is_legacy_account,false)
      and u.auth_user_id is not null and u.organization_type in ('본사','현장') and u.approved_at is null)
  );
end $$;

-- Scoped approval. Role, template, department and project scope are fixed by the server.
create function public.review_signup(p_applicant uuid, p_action text, p_project text default null)
returns text language plpgsql security definer set search_path='' as $$
declare
  u public.user_profiles%rowtype;
  r public.signup_project_requests%rowtype;
  project text:=nullif(btrim(p_project),'');
  approved boolean:=p_action<>'reject';
  next_status text:=case when p_action='reject' then 'rejected' else 'active' end;
  template text;
begin
  if not public.can_review_signup() or auth.uid()=p_applicant then raise exception '회원가입 승인 권한이 없습니다.'; end if;
  if not public.is_project_super_admin_v1() then
    perform from public.signup_review_delegates where reviewer=auth.uid() for share;
    if not found then raise exception '승인 권한이 회수되었습니다.'; end if;
  end if;
  if p_action is null or p_action not in ('create','assign','reject') then raise exception '승인 유형을 확인해 주세요.'; end if;
  select * into u from public.user_profiles where auth_user_id=p_applicant for update;
  if not found or u.account_status is distinct from 'pending' or u.role is distinct from '담당자'
    or u.organization_type is null or u.organization_type not in ('본사','현장')
    or u.approved_at is not null or coalesce(u.is_legacy_account,false) then
    raise exception '신규 가입 대기 상태가 아닙니다. 목록을 새로고침해 주세요.';
  end if;
  if exists(select from public.user_access_settings_v2 where auth_user_id=p_applicant)
    or exists(select from public.user_special_permissions_v2 where auth_user_id=p_applicant)
    or exists(select from public.user_permission_overrides_v2 where auth_user_id=p_applicant)
    or exists(select from public.user_project_access_v2 where auth_user_id=p_applicant)
  then raise exception '권한 설정 이력이 있어 최고관리자의 개별 검토가 필요합니다.'; end if;
  select * into r from public.signup_project_requests where applicant=p_applicant;
  if p_action='create' then
    if r.applicant is null or u.organization_type<>'현장' then raise exception '신규 현장 신청이 없습니다.'; end if;
    project:=r.contractor || ' ' || r.site;
    lock table public.project_registry in share row exclusive mode;
    if exists(select from public.project_registry where lower(regexp_replace(project_name,'[[:space:]]','','g'))=lower(regexp_replace(project,'[[:space:]]','','g'))) then
      raise exception '이미 등록된 현장입니다. 기존 현장 연결을 선택해 주세요.';
    end if;
    insert into public.project_registry(project_name,start_date,end_date) values(project,r.start_date,r.end_date);
    insert into public.signup_project_owners(project_name,applicant,approved_by) values(project,p_applicant,auth.uid());
  elsif p_action='assign' then
    if project is null or project in ('전체현장','본사') or not exists(select from public.project_registry where project_name=project)
       or not coalesce(public.progress_user_can_access_project(project),false)
    then raise exception '접근할 수 있는 기존 현장을 선택해 주세요.'; end if;
    if r.applicant is null and u.organization_type='현장' and project is distinct from u.requested_project_name then
      raise exception '가입 신청 현장과 일치하지 않습니다.';
    end if;
  else
    project:=u.requested_project_name;
  end if;
  if approved then
    template:=case when u.organization_type='현장' then 'site_construction' else 'hq_construction' end;
    if not exists(select from public.permission_templates where code=template and is_active) then raise exception '기본 권한을 확인해 주세요.'; end if;
    insert into public.user_access_settings_v2(auth_user_id,organization_type,department_code,permission_template_code,access_scope,updated_by)
      values(p_applicant,u.organization_type,'construction',template,'home_project',auth.uid());
    insert into public.user_project_access_v2(auth_user_id,project_name,is_active) values(p_applicant,project,true);
  end if;
  update public.user_profiles set account_status=next_status,
    project_name=case when organization_type='본사' then '본사' else project end,
    project_names=case when approved then array[project] else project_names end,
    approved_by=case when approved then auth.uid() end,approved_at=case when approved then now() end,
    disabled_by=case when not approved then auth.uid() end,disabled_at=case when not approved then now() end,
    updated_at=now() where auth_user_id=p_applicant;
  if not approved then update auth.users set banned_until='9999-12-31 23:59:59+00' where id=p_applicant; end if;
  insert into public.user_account_events(target_user_id,target_email,event_type,previous_status,next_status,role,project_name,performed_by)
    values(p_applicant,u.email,case when approved then 'approved' else 'rejected' end,'pending',next_status,'담당자',project,auth.uid());
  insert into public.user_access_audit_log_v2(target_user_id,changed_by,before_value,after_value,change_summary,changed_fields)
    values(p_applicant,auth.uid(),jsonb_build_object('account_status','pending'),jsonb_build_object('account_status',next_status,'project',project),
    case p_action when 'create' then '회원 승인 및 신규 현장 개설' when 'assign' then '회원 승인 및 현장 배정' else '가입 승인 거절' end,
    '["account_status","project"]'::jsonb);
  return project;
end $$;

create function public.my_signup_project(p_project text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('start',p.start_date,'end',p.end_date,
      'configured',exists(select from public.building_settings where project_name=p.project_name))
    from public.signup_project_owners o join public.project_registry p using(project_name)
    where o.applicant=auth.uid() and o.project_name=p_project
      and public.progress_user_can_access_project(p_project)
      and public.dashboard_permission_effective_v52_13('construction.progress.view',p_project)
$$;

create function public.set_signup_project_dates(p_project text,p_start date,p_end date,p_old_start date,p_old_end date)
returns void language plpgsql security definer set search_path='' as $$
begin
  if public.my_signup_project(p_project) is null then raise exception '이 현장의 공사기간을 변경할 수 없습니다.'; end if;
  if p_start>p_end then raise exception '종료일은 시작일보다 빠를 수 없습니다.'; end if;
  update public.project_registry set start_date=p_start,end_date=p_end where project_name=p_project
    and start_date is not distinct from p_old_start and end_date is not distinct from p_old_end;
  if not found then raise exception '공사기간이 변경됐습니다. 현장 설정을 다시 열어 주세요.'; end if;
end $$;

create or replace function public.admin_save_project_registration_v190(
  p_original_project_name text,p_project_name text,p_buildings jsonb,p_start_date date,p_end_date date
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_project_super_admin_v1() then
  raise exception '최고관리자만 현장을 개설하거나 수정할 수 있습니다.';
 end if;
 if p_start_date>p_end_date then raise exception '현장 시작일과 종료일을 확인해주세요.'; end if;
 result := public.admin_save_project_v1(p_original_project_name,p_project_name,p_buildings);
 update public.project_registry set start_date=p_start_date,end_date=p_end_date
 where project_name=btrim(p_project_name);
 return result;
end $$;

revoke all on function public.can_review_signup(),public.set_signup_reviewer(uuid,boolean),
 public.signup_review_list(),public.review_signup(uuid,text,text),public.my_signup_project(text),
 public.set_signup_project_dates(text,date,date,date,date) from public,anon,authenticated;
grant execute on function public.can_review_signup(),public.set_signup_reviewer(uuid,boolean),
 public.signup_review_list(),public.review_signup(uuid,text,text),public.my_signup_project(text),
 public.set_signup_project_dates(text,date,date,date,date) to authenticated;
notify pgrst, 'reload schema';
