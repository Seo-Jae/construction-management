-- Compute the caller's allowed sites once per policy, not once per worker/day.
-- Reuse the existing active-account, dated membership, template and override checks.
create schema site_guard;
revoke all on schema site_guard from public, anon, authenticated;
grant usage on schema site_guard to authenticated;

create function site_guard.projects_for(operation text)
returns setof text language sql stable security definer set search_path = '' as $$
  select r.project_name
  from public.project_registry r
  where auth.uid() is not null and r.project_name <> '' and r.project_name = btrim(r.project_name)
    and case when operation = 'building_read' then
      public.labor_permission_allowed_v52_33(auth.uid(), 'construction.progress.view', r.project_name)
    else
      public.labor_permission_allowed_v52_33(auth.uid(), 'construction.daily_report.view', r.project_name)
      and case operation
        when 'daily_read' then true
        when 'daily_insert' then
          public.labor_permission_allowed_v52_33(auth.uid(), 'construction.daily_report.create', r.project_name)
          or public.labor_permission_allowed_v52_33(auth.uid(), 'construction.daily_report.edit', r.project_name)
        when 'daily_update' then
          public.labor_permission_allowed_v52_33(auth.uid(), 'construction.daily_report.edit', r.project_name)
        when 'daily_delete' then
          public.labor_permission_allowed_v52_33(auth.uid(), 'construction.daily_report.delete', r.project_name)
        else false
      end
    end
$$;
revoke all on function site_guard.projects_for(text) from public, anon, authenticated;
grant execute on function site_guard.projects_for(text) to authenticated;

alter table public.daily_reports enable row level security;
alter table public.building_settings enable row level security;
revoke all on public.daily_reports, public.building_settings from public, anon, authenticated;
grant select, insert, update, delete on public.daily_reports to authenticated;
grant select on public.building_settings to authenticated;

create policy assigned_daily_read on public.daily_reports for select to authenticated
  using (project_name in (select site_guard.projects_for('daily_read')));
create policy assigned_daily_create on public.daily_reports for insert to authenticated
  with check (project_name in (select site_guard.projects_for('daily_insert')));
create policy assigned_daily_edit on public.daily_reports for update to authenticated
  using (project_name in (select site_guard.projects_for('daily_update')))
  with check (project_name in (select site_guard.projects_for('daily_update')));
create policy assigned_daily_delete on public.daily_reports for delete to authenticated
  using (project_name in (select site_guard.projects_for('daily_delete')));

-- Existing sheet policies also check editability and closed status.
create policy assigned_sheet_scope on public.daily_report_sheet_notes as restrictive for all to authenticated
  using (project_name in (select site_guard.projects_for('daily_read')))
  with check (project_name in (select site_guard.projects_for('daily_read')));

-- All application writes go through the validated, locking setup function.
create policy assigned_building_read on public.building_settings for select to authenticated
  using (project_name in (select site_guard.projects_for('building_read')));

-- Keep the installed validation and concurrency checks intact. A definer function
-- bypasses RLS, so require current assignment even if the legacy profile still lists a site.
do $guard$
declare
  ddl text := pg_get_functiondef('public.save_building_setup_v199(text,jsonb)'::regprocedure);
  old_guard constant text := 'if auth.uid() is null or not coalesce(public.progress_user_can_access_project(p_project), false)';
begin
  if strpos(ddl, old_guard) = 0 then
    raise exception 'Unexpected save_building_setup_v199 definition. Review its guard before deploying.';
  end if;
  execute replace(ddl, old_guard, old_guard ||
    ' or not exists (select 1 from site_guard.projects_for(''building_read'') as allowed(name) where allowed.name = p_project)');
end
$guard$;
revoke execute on function public.save_building_setup_v199(text,jsonb) from public, anon;
grant execute on function public.save_building_setup_v199(text,jsonb) to authenticated;
alter function public.save_building_setup_v199(text,jsonb) set search_path = '';
