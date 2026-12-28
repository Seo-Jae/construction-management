-- Role defaults must not change templates shared with staff. Keep each function's
-- existing account checks, project membership, override precedence and ACLs.
do $migration$
declare
  runtime text := replace(pg_get_functiondef('public.get_my_runtime_access_v2()'::regprocedure), chr(13), '');
  workbook text := replace(pg_get_functiondef('public.labor_statement_access_v1(text,boolean)'::regprocedure), chr(13), '');
  permission text := replace(pg_get_functiondef('public.labor_permission_allowed_v52_33(uuid,text,text)'::regprocedure), chr(13), '');
  old_runtime text := $old$select jsonb_agg(tp.permission_key order by tp.permission_key)
      from public.template_permissions tp
      where tp.template_code = v_permission_template_code
        and tp.is_granted = true$old$;
  new_runtime text := $new$select jsonb_agg(keys.permission_key order by keys.permission_key)
      from (
        select tp.permission_key from public.template_permissions tp
        where tp.template_code = v_permission_template_code and tp.is_granted = true
        union
        select k from (values ('labor.cost.view'), ('labor.statement.manage')) as defaults(k)
        where v_role = '관리자'
      ) as keys$new$;
  old_workbook text := $old$if v_profile.role = '최고관리자' then return true; end if;$old$;
  new_workbook text := old_workbook || $new$
  -- A denied view also blocks writing and closing via the RPCs.
  if p_manage and v_profile.role = '관리자' then
    if public.labor_statement_access_v1(p_project, false) is not true then return false; end if;
  end if;$new$;
  old_permission text := $old$v_granted :=
    exists (
      select 1
      from public.template_permissions tp$old$;
  new_permission text := $new$if v_role = '관리자' and p_permission_key = 'labor.statement.manage' then
    if public.labor_permission_allowed_v52_33(p_user_id, 'labor.cost.view', p_project_name) is not true then
      return false;
    end if;
  end if;

  v_granted :=
    (v_role = '관리자' and p_permission_key in ('labor.cost.view', 'labor.statement.manage'))
    or exists (
      select 1
      from public.template_permissions tp$new$;
begin
  if strpos(runtime, new_runtime) = 0 then
    if strpos(runtime, old_runtime) = 0 then raise exception 'Unexpected runtime permission source'; end if;
    execute replace(runtime, old_runtime, new_runtime);
  end if;
  if strpos(workbook, new_workbook) = 0 then
    if strpos(workbook, old_workbook) = 0 then raise exception 'Unexpected workbook access guard'; end if;
    execute replace(workbook, old_workbook, new_workbook);
  end if;
  if strpos(permission, new_permission) = 0 then
    if strpos(permission, old_permission) = 0 then raise exception 'Unexpected permission source'; end if;
    execute replace(permission, old_permission, new_permission);
  end if;
end;
$migration$;
