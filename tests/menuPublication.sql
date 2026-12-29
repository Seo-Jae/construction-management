-- For an empty disposable PostgreSQL database only.
-- psql -X -v ON_ERROR_STOP=1 -f tests/menuPublication.sql
begin;
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select md5(current_setting('qa.actor'))::uuid
$$;
create table public.user_profiles (
  auth_user_id uuid primary key,manager_name text,role text,organization_type text,project_name text,
  account_status text, position_title text
);
create function public.is_active_super_admin() returns boolean language sql stable as $$
  select exists(select from public.user_profiles where auth_user_id=auth.uid()
    and role='최고관리자' and account_status='active')
$$;
create table public.user_access_settings_v2(auth_user_id uuid,access_scope text,permission_template_code text);
create table public.user_project_access_v2(auth_user_id uuid,project_name text,is_active boolean,
  access_start_date date,access_end_date date);
create table public.user_special_permissions_v2(auth_user_id uuid,permission_key text);
create table public.user_permission_overrides_v2(auth_user_id uuid,scope_key text,permission_key text,effect text);
create table public.template_permissions(template_code text,permission_key text,is_granted boolean);
create table public.signup_review_delegates(reviewer uuid);
create table public.project_registry(project_name text);
insert into public.user_profiles values
(md5('1')::uuid,'검증 총괄','최고관리자','본사','전체현장','active','실장'),
(md5('2')::uuid,'검증 관리자','관리자','본사','전체현장','active','차장'),
(md5('3')::uuid,'검증 담당자','담당자','현장','가상 현장','active','대리'),
(md5('4')::uuid,'사용중지','최고관리자','본사','전체현장','disabled','과장');
insert into public.user_access_settings_v2 values
(md5('2')::uuid,'all','hq_construction'),(md5('3')::uuid,'home_project','site_construction');
insert into public.project_registry values ('가상 현장'),('두 번째 현장');
insert into public.user_project_access_v2 values
(md5('3')::uuid,'가상 현장',true,null,null),(md5('3')::uuid,'기간 종료',true,null,current_date-1);
insert into public.template_permissions
  select a,b,true from unnest(array['hq_construction','site_construction']) a cross join
  unnest(array['construction.daily_report.view','construction.dashboard.view','common.main.view',
    'common.organization.view','material.order.view','material.input.view','construction.progress.view',
    'report.weekly.view','report.proposal.view','approval.inbox.view','attendance.management.view']) b;
insert into public.user_permission_overrides_v2 values(md5('3')::uuid,'가상 현장','report.proposal.view','deny');
insert into public.user_special_permissions_v2 values(md5('3')::uuid,'labor.cost.view');
insert into public.signup_review_delegates values(md5('2')::uuid);
\ir ../supabase/migrations/20261229055253_menu_publication.sql
select set_config('qa.actor','1',false);
commit;

begin;
set local role authenticated;
do $test$
declare res jsonb; member jsonb; edit jsonb:='[{"role":"담당자","key":"daily","status":"preparing"}]';
begin
  if (public.get_menu_publication_v1()->>'revision')::int<>0 or public.admin_menu_history_v1()<>'[]'::jsonb
    then raise exception 'initial state'; end if;
  select value into strict member from jsonb_array_elements(public.admin_menu_preview_v1()) where value->>'role'='담당자';
  if member->'project_names'<>'["가상 현장"]'::jsonb or member#>>'{permission_overrides,0,effect}'<>'deny'
    or not (member->'special_permissions' ? 'labor.cost.view') then raise exception 'preview grant mismatch'; end if;
  begin
    update erp_navigation.catalog set unfinished=false where unfinished;
    raise exception 'direct write';
  exception when insufficient_privilege then null; end;
  perform set_config('qa.actor','2',true);
  begin
    perform public.admin_set_menu_publication_v1(0,edit,'');
    raise exception 'delegated admin wrote settings';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_menu_preview_v1();
    raise exception 'ordinary admin viewed accounts';
  exception when insufficient_privilege then null; end;
  perform set_config('qa.actor','3',true);
  begin
    perform public.admin_menu_history_v1();
    raise exception 'history leak';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_set_menu_publication_v1(0,edit,'');
    raise exception 'staff wrote settings';
  exception when insufficient_privilege then null; end;
  perform set_config('qa.actor','4',true);
  begin
    perform public.admin_set_menu_publication_v1(0,edit,'');
    raise exception 'disabled admin wrote settings';
  exception when insufficient_privilege then null; end;
  begin
    perform public.get_menu_publication_v1();
    raise exception 'disabled read';
  exception when insufficient_privilege then null; end;
  perform set_config('qa.actor','1',true);
  begin
    perform public.admin_set_menu_publication_v1(0,'[{"role":"관리자","key":"menu-management","status":"published"}]','');
    raise exception 'protected menu published';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.admin_set_menu_publication_v1(0,'[{"role":"담당자","key":"statement-board","status":"published"}]','');
    raise exception 'role bypass';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.admin_set_menu_publication_v1(0,edit||'[{"role":"관리자","key":"payment-sales-status","status":"published"}]','');
    raise exception 'empty destination';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.admin_set_menu_publication_v1(0,edit||edit,'');
    raise exception 'duplicate edit';
  exception when invalid_parameter_value then null; end;
  res:=public.admin_set_menu_publication_v1(0,edit||'[{"role":"관리자","key":"group-material","status":"hidden"}]','가상 검증');
  if res#>>'{rules,담당자,daily}' is distinct from 'preparing' or (res->>'revision')::int<>1 then
    raise exception 'save failed %',res; end if;
  begin
    perform public.admin_set_menu_publication_v1(0,edit,'stale');
    raise exception 'stale overwrite';
  exception when sqlstate 'PT409' then null; end;
  perform set_config('qa.actor','3',true);
  res:=public.get_menu_publication_v1();
  if (res->'rules') ? '관리자' or res#>>'{rules,담당자,daily}' is distinct from 'preparing' then
    raise exception 'role read %',res; end if;
  perform set_config('qa.actor','1',true);
  res:=public.admin_set_menu_publication_v1(1,'[{"role":"담당자","key":"group-construction","status":"hidden"}]','그룹 숨김');
  res:=public.admin_set_menu_publication_v1(2,'[{"role":"담당자","key":"group-construction","status":"published"}]','그룹 게시');
  if res#>>'{rules,담당자,daily}' is distinct from 'preparing' or res#>>'{rules,관리자,group-material}' is distinct from 'hidden'
    then raise exception 'lost child settings'; end if;
  if jsonb_array_length(public.admin_menu_history_v1())<>3
      or public.admin_menu_history_v1(2)#>>'{0,changes,0,before}' is distinct from 'published'
      or public.admin_menu_history_v1(2)#>>'{0,reason}' is distinct from '가상 검증'
      or public.admin_menu_history_v1(2)#>>'{0,actor_name}' is distinct from '검증 총괄'
    then raise exception 'wrong history'; end if;
  begin
    delete from erp_navigation.revisions where revision=1;
    raise exception 'history mutable';
  exception when insufficient_privilege then null; end;
end
$test$;
set local role anon;
do $$
begin
  begin
    perform public.get_menu_publication_v1();
    raise exception 'anon read';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
