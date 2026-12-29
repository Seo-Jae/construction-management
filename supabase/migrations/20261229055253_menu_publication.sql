-- The publication layer is separate from all per-member / site ACLs.
create schema erp_navigation;
revoke all on schema erp_navigation from public, anon, authenticated;
grant usage on schema erp_navigation to authenticated;
create table erp_navigation.catalog (
  menu_key text primary key,
  manager_default text not null,
  staff_default text,
  unfinished boolean not null
);
create table erp_navigation.revisions (
  revision integer primary key check (revision > 0),
  rules jsonb not null,
  changes jsonb not null,
  reason text not null,
  actor uuid not null,
  actor_name text not null,
  saved_at timestamptz not null default clock_timestamp()
);
alter table erp_navigation.catalog enable row level security;
alter table erp_navigation.revisions enable row level security;
revoke all on erp_navigation.catalog,erp_navigation.revisions from public,anon,authenticated;

-- Missing staff default means a role restriction, never a grant.
insert into erp_navigation.catalog (menu_key,manager_default,staff_default,unfinished) values
  ('admin-dashboard','published','published',false),
  ('user-management','published',null,false),
  ('attendance','published','hidden',false),
  ('statement-board','published',null,false),
  ('approval-inbox','published','published',false),
  ('group-weeklyOverview','published','hidden',false),
  ('weekly-overview','published','published',false),
  ('weekly-overview-archive','published','published',false),
  ('main','published','published',false),
  ('organization-chart','published','published',false),
  ('group-construction','published','published',false),
  ('group-daily','published','published',false),
  ('daily','published','published',false),
  ('daily-monthly-workers','published','published',false),
  ('daily-cumulative-workers','published','published',false),
  ('labor-contract','published','published',false),
  ('group-progress','published','published',false),
  ('progress-input','published','published',false),
  ('progress-multi','published','published',false),
  ('progress-daily','published','published',false),
  ('progress-weekly','published','published',false),
  ('progress-monthly','published','published',false),
  ('group-option','published','published',false),
  ('option-insulation-status','hidden','hidden',false),
  ('option-selection-status','published','published',false),
  ('option-comparison','published','published',false),
  ('group-material','published','published',false),
  ('material-unit-price','published','published',false),
  ('material-takeoff','published','published',false),
  ('material-order','published','published',false),
  ('material-input-status','published','published',false),
  ('group-report','published','published',false),
  ('report-weekly','published','published',false),
  ('report-expense-resolution','published','published',false),
  ('report-approval','published','published',false),
  ('report-outsourcing-approval','preparing','preparing',true),
  ('report-accident','preparing','preparing',true),
  ('group-office','published','published',false),
  ('group-payment','published','published',false),
  ('payment-claim','published','published',false),
  ('payment-contract-mapping','preparing','preparing',false),
  ('payment-sales-status','preparing','preparing',true),
  ('group-labor','published','published',false),
  ('labor-statement-settings','published','published',false),
  ('drawing-quantity','preparing','preparing',false),
  ('business-library','published','published',false),
  ('feedback','published','published',false),
  ('material-master','published','published',false);

create function erp_navigation.require_admin() returns void
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  if auth.uid() is null or public.is_active_super_admin() is not true then
    raise exception '최고관리자만 메뉴 공개 설정을 관리할 수 있습니다.' using errcode='42501';
  end if;
end $$;

create function erp_navigation.read_settings() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare
  actor_role text;
  latest erp_navigation.revisions%rowtype;
  is_admin boolean;
begin
  select role into actor_role from public.user_profiles
    where auth_user_id=auth.uid() and coalesce(account_status,'active')='active';
  if not found or auth.uid() is null then
    raise exception '사용 중인 계정만 메뉴를 조회할 수 있습니다.' using errcode='42501';
  end if;
  is_admin := public.is_active_super_admin() is true;
  if is_admin then actor_role:='최고관리자';
  elsif actor_role not in ('관리자','안전관리자') or actor_role is null then actor_role:='담당자';
  end if;
  select * into latest from erp_navigation.revisions order by revision desc limit 1;
  return jsonb_build_object('revision',coalesce(latest.revision,0),'role',actor_role,
    'savedAt',latest.saved_at,'rules',case when is_admin then coalesce(latest.rules,'{}'::jsonb)
      else jsonb_build_object(actor_role,coalesce(latest.rules->actor_role,'{}'::jsonb)) end);
end $$;

create function erp_navigation.save_settings(expected integer, edits jsonb, description text) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  previous erp_navigation.revisions%rowtype;
  row_def erp_navigation.catalog%rowtype;
  updated jsonb; delta jsonb:='[]'; entry jsonb;
  audience text; menu text; desired text; prior text; default_value text;
  actor_label text;
begin
  perform erp_navigation.require_admin();
  if jsonb_typeof(edits) is distinct from 'array' or jsonb_array_length(edits) not between 1 and 96
      or length(coalesce(description,''))>200 then
    raise exception '메뉴 변경 항목과 변경 사유를 확인해 주세요.' using errcode='22023';
  end if;
  -- Serialize even the first two concurrent saves. Older editors cannot overwrite new changes.
  lock table erp_navigation.revisions in share row exclusive mode;
  select * into previous from erp_navigation.revisions order by revision desc limit 1;
  if expected is distinct from coalesce(previous.revision,0) then
    raise exception '다른 관리자가 설정을 변경했습니다. 새로고침 후 다시 확인해 주세요.' using errcode='PT409';
  end if;
  updated:=coalesce(previous.rules,'{"관리자":{},"담당자":{}}'::jsonb);
  for entry in select value from jsonb_array_elements(edits) loop
    audience:=entry->>'role'; menu:=entry->>'key'; desired:=entry->>'status';
    select * into row_def from erp_navigation.catalog where menu_key=menu;
    if not found or audience is null or audience not in ('관리자','담당자')
      or desired is null or desired not in ('published','preparing','hidden')
      or (audience='담당자' and row_def.staff_default is null)
      or (row_def.unfinished and desired='published') then
      raise exception '설정할 수 없는 메뉴 또는 공개 상태입니다.' using errcode='22023';
    end if;
    default_value:=case when audience='관리자' then row_def.manager_default else row_def.staff_default end;
    prior:=coalesce(updated->audience->>menu,default_value);
    if delta @> jsonb_build_array(jsonb_build_object('role',audience,'key',menu)) then
      raise exception '동일한 변경 대상이 중복되었습니다.' using errcode='22023';
    end if;
    if prior=desired then continue; end if;
    updated:=jsonb_set(updated,array[audience,menu],to_jsonb(desired));
    delta:=delta||jsonb_build_array(jsonb_build_object('role',audience,'key',menu,'before',prior,'after',desired));
  end loop;
  if delta='[]'::jsonb then raise exception '변경한 메뉴가 없습니다.' using errcode='22023'; end if;
  select coalesce(nullif(btrim(manager_name),''),'최고관리자') into strict actor_label
    from public.user_profiles where auth_user_id=auth.uid();
  insert into erp_navigation.revisions(revision,rules,changes,reason,actor,actor_name)
    values(expected+1,updated,delta,btrim(coalesce(description,'')),auth.uid(),actor_label);
  return erp_navigation.read_settings();
end $$;

create function erp_navigation.history(before_revision integer) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  perform erp_navigation.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(h) order by h.revision desc) from (
    select revision, changes, reason, actor_name, saved_at from erp_navigation.revisions
    where before_revision is null or revision<before_revision order by revision desc limit 21
  ) h),'[]'::jsonb);
end $$;

-- Preview needs only active display names, accessible projects and view grants.
-- Never change sessions, roles or impersonate the selected member.
create function erp_navigation.preview_members() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  perform erp_navigation.require_admin();
  return (with members as (
    select u.auth_user_id as id, u.role, u.manager_name as name, u.position_title as position,
      btrim(coalesce(u.project_name,'')) as home, s.auth_user_id is not null as configured,
      coalesce(s.access_scope,case when u.project_name='전체현장' then 'all' else 'home_project' end) as scope,
      coalesce(s.permission_template_code,case when u.organization_type='본사' then 'hq_construction'
        when u.organization_type='외부업체' then 'external_partner'
        when u.role='관리자' then 'site_manager' else 'site_construction' end) as template
    from public.user_profiles u left join public.user_access_settings_v2 s on s.auth_user_id=u.auth_user_id
    where u.account_status='active' and u.role in ('관리자','담당자')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id, 'name',m.name, 'position',m.position, 'role',m.role,'home',m.home,
    'reviewer',m.role='관리자' and exists(select from public.signup_review_delegates d where d.reviewer=m.id),
    'access_scope',m.scope,
    'project_names',case when m.scope='all' then (select jsonb_agg(r.project_name order by r.project_name) from public.project_registry r)
      when m.configured then (select jsonb_agg(p.project_name order by p.project_name) from public.user_project_access_v2 p
        where p.auth_user_id=m.id and p.is_active and (p.access_start_date is null or p.access_start_date<=current_date)
          and (p.access_end_date is null or p.access_end_date>=current_date))
      when m.home not in ('','본사','전체현장') then jsonb_build_array(m.home) else '[]'::jsonb end,
    'template_permissions',(select jsonb_agg(keys.permission_key) from (
      select t.permission_key from public.template_permissions t where t.template_code=m.template and t.is_granted
        and t.permission_key like '%.view'
      union select 'labor.cost.view' where m.role='관리자') keys),
    'permission_overrides',(select jsonb_agg(jsonb_build_object('scope_key',o.scope_key,'permission_key',o.permission_key,'effect',o.effect))
      from public.user_permission_overrides_v2 o where m.configured and o.auth_user_id=m.id and o.permission_key like '%.view'),
    'special_permissions',(select jsonb_agg(s.permission_key) from public.user_special_permissions_v2 s
      where m.configured and s.auth_user_id=m.id and s.permission_key like '%.view')
  ) order by m.name,m.id),'[]'::jsonb) from members m);
end $$;

revoke all on all functions in schema erp_navigation from public,anon,authenticated;
grant execute on function erp_navigation.read_settings(),erp_navigation.save_settings(integer,jsonb,text),
  erp_navigation.history(integer),erp_navigation.preview_members() to authenticated;

create function public.get_menu_publication_v1() returns jsonb
language sql stable security invoker set search_path=pg_catalog as $$
  select erp_navigation.read_settings()
$$;
create function public.admin_set_menu_publication_v1(p_expected_revision integer,p_changes jsonb,p_reason text) returns jsonb
language sql security invoker set search_path=pg_catalog as $$
  select erp_navigation.save_settings(p_expected_revision,p_changes,p_reason)
$$;
create function public.admin_menu_history_v1(p_before integer default null) returns jsonb
language sql stable security invoker set search_path=pg_catalog as $$
  select erp_navigation.history(p_before)
$$;
create function public.admin_menu_preview_v1() returns jsonb
language sql stable security invoker set search_path=pg_catalog as $$
  select erp_navigation.preview_members()
$$;
revoke all on function public.get_menu_publication_v1(),public.admin_set_menu_publication_v1(integer,jsonb,text),
  public.admin_menu_history_v1(integer),public.admin_menu_preview_v1() from public,anon,authenticated;
grant execute on function public.get_menu_publication_v1(),public.admin_set_menu_publication_v1(integer,jsonb,text),
  public.admin_menu_history_v1(integer),public.admin_menu_preview_v1() to authenticated;
