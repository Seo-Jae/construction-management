-- Build the authorized set once per statement instead of calling the full
-- permission lookup for each row skipped by OFFSET or scanned by count(*).
-- Keep both existing access paths, including sites not yet in the registry.
alter policy labor_workbook_quantity_read on public.labor_unit_quantities
using (
  case when project_name in (select r.project_name from public.project_registry r)
    then project_name in (
      select r.project_name from public.project_registry r
      where public.labor_statement_access_v1(r.project_name, false)
    )
    else public.labor_statement_access_v1(project_name, false)
  end
);

alter policy labor_quantity_select_policy on public.labor_unit_quantities
using (
  case when project_name in (select r.project_name from public.project_registry r)
    then project_name in (
      select r.project_name from public.project_registry r
      where public.labor_user_can_access_project(r.project_name)
    )
    else public.labor_user_can_access_project(project_name)
  end
);
