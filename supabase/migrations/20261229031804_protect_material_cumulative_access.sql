-- Preserve the installed GROUP BY, order statuses, numeric precision and columns.
alter view public.material_supply_cumulative set (security_invoker = true);
revoke all on public.material_supply_cumulative from public, anon, authenticated;
grant select on public.material_supply_cumulative to authenticated;

-- Evaluate the existing dated assignments, account state and overrides once per
-- project, not once for every row in a receipt ledger. No privileged lookup.
create function site_guard.material_projects(menu text)
returns setof text language sql stable security invoker set search_path = '' as $$
  select r.project_name from public.project_registry r
  where (select auth.uid()) is not null
    and r.project_name <> '' and r.project_name = btrim(r.project_name)
    and menu in ('material.input.view', 'material.order.view')
    and public.labor_permission_allowed_v52_33((select auth.uid()), menu, r.project_name)
$$;
revoke all on function site_guard.material_projects(text) from public, anon;
grant execute on function site_guard.material_projects(text) to authenticated;

-- Restrictive policies intersect the existing action policies and account guards.
-- Do not change templates, special permissions, shared company catalogs or aliases.
do $sites$
declare
  t text;
begin
  foreach t in array array[
    'material_input_imports', 'material_input_records', 'material_project_materials',
    'material_orders', 'material_order_items', 'material_order_project_settings',
    'material_order_setting_history', 'material_supply_orders', 'material_supply_order_items',
    'material_supply_order_sequence', 'material_supply_project_items'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
    if t in ('material_orders','material_order_project_settings','material_order_setting_history',
             'material_supply_orders','material_supply_order_sequence','material_supply_project_items') then
      execute format($sql$
        create policy assigned_material_order on public.%I as restrictive for all to authenticated
          using (project_name in (select site_guard.material_projects('material.order.view')))
          with check (project_name in (select site_guard.material_projects('material.order.view')))
      $sql$, t);
    end if;
  end loop;
end
$sites$;

create policy assigned_material_ledger on public.material_input_imports as restrictive for all to authenticated
  using (project_name in (select site_guard.material_projects('material.input.view')))
  with check (project_name in (select site_guard.material_projects('material.input.view')));

-- The parent ledger is already scoped. Check both keys to exclude mismatched imports.
create policy assigned_material_record on public.material_input_records as restrictive for all to authenticated
  using ((import_id,project_name) in (select id,project_name from public.material_input_imports))
  with check ((import_id,project_name) in (select id,project_name from public.material_input_imports));

-- Execution quantities are shared by the input and order screens.
create policy assigned_material_plan on public.material_project_materials as restrictive for all to authenticated
  using (project_name in (select site_guard.material_projects('material.input.view')
                          union all select site_guard.material_projects('material.order.view')))
  with check (project_name in (select site_guard.material_projects('material.input.view')
                               union all select site_guard.material_projects('material.order.view')));

create policy assigned_legacy_line on public.material_order_items as restrictive for all to authenticated
  using (order_id in (select id from public.material_orders))
  with check (order_id in (select id from public.material_orders));

create policy assigned_supply_line on public.material_supply_order_items as restrictive for all to authenticated
  using (order_id in (select id from public.material_supply_orders))
  with check (exists (
    select 1 from public.material_supply_orders o
    where o.id = material_supply_order_items.order_id
      and (material_supply_order_items.project_material_id is null or exists (
        select 1 from public.material_supply_project_items p
        where p.id = material_supply_order_items.project_material_id and p.project_name = o.project_name
      ))
  ));

-- The admin test reset also reads order counts. It must respect the same RLS,
-- and a missing/disabled profile must not pass a nullable role comparison.
do $reset$
declare
  ddl text := pg_get_functiondef('public.admin_reset_material_order_test_v1(text)'::regprocedure);
  guard constant text := 'if v_role <> ''최고관리자'' then';
begin
  if strpos(ddl,guard) = 0 then raise exception 'Unexpected material reset guard'; end if;
  execute replace(ddl,guard,'if v_role is distinct from ''최고관리자'' then');
end
$reset$;
alter function public.admin_reset_material_order_test_v1(text) security invoker;
alter function public.admin_reset_material_order_test_v1(text) set search_path = '';
revoke execute on function public.admin_reset_material_order_test_v1(text) from public, anon;
notify pgrst, 'reload schema';
