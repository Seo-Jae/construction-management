-- Separate the safety reporting perimeter from all construction project grants.
set local lock_timeout='5s';

create or replace function site_guard.signal_safety_assignments() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  recipient uuid:=case when tg_op='DELETE' then old.auth_user_id else new.auth_user_id end;
  prior uuid:=case when tg_op='UPDATE' then old.auth_user_id end;
  target uuid;
begin
  for target in select distinct id from unnest(array[recipient,prior]) id where id is not null loop
    if current_setting('site_guard.safety_notified',true) is distinct from target::text then
      perform realtime.send('{}'::jsonb,'refresh','safety-assignments:'||target::text,true);
      perform set_config('site_guard.safety_notified',target::text,true);
    end if;
  end loop;
  return null;
end $$;
create trigger signal_member_area after update of role,organization_type,account_status,safety_only,project_name,project_names
  on public.user_profiles for each row
  when ((old.role,old.organization_type,old.account_status,old.safety_only,old.project_name,old.project_names)
     is distinct from (new.role,new.organization_type,new.account_status,new.safety_only,new.project_name,new.project_names))
  execute function site_guard.signal_safety_assignments();

-- A safety-only user can consume the limited safety snapshot but cannot use
-- general construction views, old permissive table policies or writes.
create function site_guard.construction_visible() returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from public.user_profiles p where p.auth_user_id=auth.uid()
    and (p.safety_only or p.role='안전관리자'))
$$;
revoke all on function site_guard.construction_visible() from public,anon;
grant execute on function site_guard.construction_visible() to authenticated;

do $policies$
declare t text;
begin
  for t in select distinct tablename from pg_catalog.pg_policies where schemaname='public'
    and tablename ~ '^(admin_dashboard_|approval_|building_settings$|daily_|drawing_quantity_|expense_resolut|labor_|material_|multi_process_presets$|option_status_|progress_|project_processes|project_unit_types$|report_document|unit_price_|unit_progress|weekly_)'
  loop
    execute format('create policy safety_exclude_construction on public.%I as restrictive for all to authenticated
      using ((select site_guard.construction_visible())) with check ((select site_guard.construction_visible()))',t);
  end loop;
end $policies$;

-- These definer functions run outside table RLS. Leave all of their existing
-- per-project approvals, revision checks and permission checks in force.
do $gates$
declare f record; revised text;
begin
  for f in select p.proname,pg_get_functiondef(p.oid) ddl from pg_proc p
    where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname in
    ('progress_user_can_access_project','labor_user_can_access_project','report_user_can_access_project',
     'drawing_user_can_access_project','report_user_can_read_document','labor_has_access','expense_report_visible_v1')
  loop
    revised:=regexp_replace(f.ddl,'(AS \$function\$\s*select\s+)','\1site_guard.construction_visible() and ','i');
    if revised=f.ddl then raise exception 'Unexpected definition %',f.proname; end if;
    execute revised;
  end loop;
  for f in select p.proname,pg_get_functiondef(p.oid) ddl from pg_proc p
    where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname in
    ('save_weekly_report_revision_draft','act_report_document_approval','complete_weekly_report_direct',
     'create_report_document_and_submit','save_report_document_draft')
  loop
    revised:=regexp_replace(f.ddl,'\mbegin\M',$body$begin
  if not site_guard.construction_visible() then raise exception '공사관리 권한이 없습니다.' using errcode='42501'; end if;$body$,'i');
    if revised=f.ddl then raise exception 'Unexpected definition %',f.proname; end if;
    execute revised;
  end loop;
  revised:=pg_get_functiondef('public.labor_permission_allowed_v52_33(uuid,text,text)'::regprocedure);
  if strpos(revised,'if p_user_id is null then')=0 then raise exception 'Unexpected labor access definition'; end if;
  execute replace(revised,'if p_user_id is null then',
    $body$if p_user_id is null or exists(select 1 from public.user_profiles u where u.auth_user_id=p_user_id
      and (u.safety_only or u.role='안전관리자')) then$body$);
end $gates$;

create or replace function site_guard.safety_sites() returns setof text
language sql stable security definer set search_path='' as $$
 select r.project_name from public.project_registry r
 join public.user_profiles u on u.auth_user_id=auth.uid() and u.account_status='active'
 left join public.user_access_settings_v2 s on s.auth_user_id=u.auth_user_id
 where r.project_name not in ('','본사','전체현장') and (
   u.role='최고관리자' or
   (u.role='안전관리자' and u.safety_only and u.organization_type='본사' and s.organization_type='본사'
    and s.department_code='safety' and s.permission_template_code='hq_safety_portal') or
   (u.role='담당자' and not u.safety_only and u.organization_type in ('현장','본사') and (
     (s.department_code='construction' and s.access_scope in ('selected','home_project')
       and exists(select 1 from public.user_project_access_v2 a
         where a.auth_user_id=u.auth_user_id and a.project_name=r.project_name and a.is_active
         and (a.access_start_date is null or a.access_start_date<=current_date)
         and (a.access_end_date is null or a.access_end_date>=current_date)))
     or (s.auth_user_id is null and u.project_name=r.project_name)
   )))
$$;
-- Site personnel may respond to a directive; issuing one is a head office task.
do $finding$
declare ddl text:=pg_get_functiondef('site_guard.save_finding(text,jsonb)'::regprocedure);
begin
 if strpos(ddl,'if item is null then')=0 then raise exception 'Unexpected directive function'; end if;
 execute replace(ddl,'if item is null then',$gate$if item is null then
    if not exists(select 1 from public.user_profiles where auth_user_id=uid and role in ('안전관리자','최고관리자'))
    then raise exception '안전 지시는 본사 안전관리자만 등록할 수 있습니다.' using errcode='42501'; end if;$gate$);
end $finding$;

-- Explicit all-safety approval. Never add '전체현장' to construction grants.
update public.permission_templates set description='전체 현장 안전 현황·근로계약서 조회 및 조치 지시. 공사관리 접근 불가.'
  where code='hq_safety_portal';
do $review$
declare ddl text:=pg_get_functiondef('public.review_signup(uuid,text,text)'::regprocedure);
begin
 if strpos(ddl,'elsif p_action=''assign'' then')=0 or strpos(ddl,'values(p_applicant,project,true);')=0 then
   raise exception 'Unexpected signup definition';
 end if;
 ddl:=replace(ddl,'elsif p_action=''assign'' then',$body$elsif p_action='assign' and u.requested_area='safety' then
    if project is distinct from '전체현장' or (not public.is_project_super_admin_v1() and
      exists(select 1 from public.project_registry pr where public.progress_user_can_access_project(pr.project_name) is not true))
    then raise exception '전체 현장 안전관리 승인 권한이 필요합니다.' using errcode='42501'; end if;
  elsif p_action='assign' then$body$);
 ddl:=replace(ddl,'insert into public.user_project_access_v2(auth_user_id,project_name,is_active) values(p_applicant,project,true);',
  $body$if u.requested_area is distinct from 'safety' then
    insert into public.user_project_access_v2(auth_user_id,project_name,is_active) values(p_applicant,project,true);
    end if;$body$);
 if strpos(ddl,'if u.requested_area is distinct from ''safety'' then')=0 then raise exception 'Unexpected approval'; end if;
 execute ddl;
end $review$;
create or replace function site_guard.approve_safety_signup(p_applicant uuid,p_projects text[]) returns integer
language plpgsql security definer set search_path='' as $fn$
begin
  if p_projects is distinct from array['전체현장']::text[] or public.can_review_signup() is not true or auth.uid()=p_applicant then
    raise exception '전체 현장 안전관리자 승인을 확인해 주세요.' using errcode='42501';
  end if;
  perform from public.user_profiles where auth_user_id=p_applicant and requested_area='safety'
    and account_status='pending' for update;
  if not found then raise exception '승인 대기 중인 안전관리 신청을 선택해 주세요.'; end if;
  perform public.review_signup(p_applicant,'assign','전체현장');
  return (select count(*)::int from public.project_registry where project_name not in ('','본사','전체현장'));
end $fn$;

-- Saving a safety role must never mirror a site to the legacy construction or
-- payroll account tables, including during conversion of an existing member.
create or replace function public.admin_update_safety_manager_access_v52_14_9(
  p_user_id uuid,p_role text,p_position_title text,p_organization_type text,p_department_code text,
  p_permission_template_code text,p_access_scope text,p_project_names text[],p_project_access jsonb,
  p_permission_overrides jsonb,p_special_permissions jsonb,p_account_status text)
returns void language plpgsql security definer set search_path='' as $fn$
declare prev public.user_profiles%rowtype; before_data jsonb;
begin
  if public.permission_phase2_is_super_admin() is not true or public.current_user_is_super_admin() is not true
    or auth.uid() is null or p_user_id=auth.uid() then raise exception '최고관리자만 다른 회원의 안전 권한을 변경할 수 있습니다.' using errcode='42501'; end if;
  if p_role is distinct from '안전관리자' or p_organization_type is distinct from '본사' or p_department_code is distinct from 'safety'
    or p_permission_template_code is distinct from 'hq_safety_portal' or p_access_scope is distinct from 'selected'
    or p_account_status is null or p_account_status not in ('active','disabled','rejected')
    or coalesce(cardinality(p_project_names),0)<>0 or coalesce(p_project_access,'[]')<>'[]'
    or coalesce(p_permission_overrides,'[]')<>'[]' or coalesce(p_special_permissions,'[]')<>'[]'
    or not exists(select from public.permission_templates where code='hq_safety_portal' and is_active)
  then raise exception '본사 안전관리자는 전체 안전 현장만 사용할 수 있습니다. 최신 화면에서 다시 확인해 주세요.'; end if;
  select * into prev from public.user_profiles where auth_user_id=p_user_id for update;
  if not found or prev.account_status='pending' then raise exception '신규 회원은 가입 승인 화면을 사용하세요.'; end if;
  before_data:=public.admin_user_access_snapshot_v2(p_user_id);
  update public.user_profiles set role='안전관리자',organization_type='본사',position_title=btrim(coalesce(p_position_title,'')),
    account_status=p_account_status,project_name=null,project_names='{}',safety_only=true,updated_at=now(),
    approved_at=case when p_account_status='active' then now() else approved_at end,
    approved_by=case when p_account_status='active' then auth.uid() else approved_by end,
    disabled_at=case when p_account_status<>'active' then now() end,
    disabled_by=case when p_account_status<>'active' then auth.uid() end
    where auth_user_id=p_user_id;
  update auth.users set banned_until=case when p_account_status<>'active' then '9999-12-31 23:59:59+00'::timestamptz end where id=p_user_id;
  insert into public.user_access_settings_v2(auth_user_id,organization_type,department_code,permission_template_code,access_scope,updated_by)
  values(p_user_id,'본사','safety','hq_safety_portal','selected',auth.uid())
  on conflict (auth_user_id) do update set organization_type='본사',department_code='safety',permission_template_code='hq_safety_portal',
    access_scope='selected',updated_at=now(),updated_by=auth.uid();
  delete from public.user_project_access_v2 where auth_user_id=p_user_id;
  delete from public.user_permission_overrides_v2 where auth_user_id=p_user_id;
  delete from public.user_special_permissions_v2 where auth_user_id=p_user_id;
  update public.labor_project_access set active=false,updated_at=now() where lower(user_email)=lower(prev.email) and active;
  insert into public.user_account_events(target_user_id,target_email,event_type,previous_status,next_status,role,project_name,performed_by)
  values(p_user_id,prev.email,case when p_account_status='disabled' then 'disabled' when p_account_status='rejected' then 'rejected'
    when prev.account_status in ('disabled','rejected') then 'reactivated' else 'permission_updated' end,
    prev.account_status,p_account_status,'안전관리자','전체 현장 안전관리',auth.uid());
  insert into public.user_access_audit_log_v2(target_user_id,changed_by,before_value,after_value,change_summary,changed_fields)
    values(p_user_id,auth.uid(),before_data,public.admin_user_access_snapshot_v2(p_user_id),'전체 현장 안전관리 전용 권한 저장',
    '["기본정보","접근현장","권한템플릿","안전관리자역할"]'::jsonb);
end $fn$;
