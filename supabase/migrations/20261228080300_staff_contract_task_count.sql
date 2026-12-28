-- Only the count is visible to staff. Never return the underlying report or contract rows.
create or replace function public.staff_contract_task_count(p_project_name text, p_contract_month text)
returns integer
language plpgsql stable security definer
set search_path = ''
as $$
declare
  month_start date;
  missing integer;
begin
  if auth.uid() is null or nullif(btrim(p_project_name), '') is null
    or public.labor_permission_allowed_v52_33(auth.uid(), 'labor.contract.view', p_project_name) is not true then
    raise exception '근로계약서 조회 권한이 없습니다.' using errcode = '42501';
  end if;
  if p_contract_month is null or p_contract_month !~ '^20[0-9]{2}-(0[1-9]|1[012])$' then
    raise exception '계약 대상 월 형식이 올바르지 않습니다.' using errcode = '22023';
  end if;
  month_start := (p_contract_month || '-01')::date;

  -- Count open requirements plus distinct workers still absent from the monthly register.
  with registered as (
    select lower(regexp_replace(w.name, '[[:space:]]+', '', 'g')) as worker_name, r.status
    from public.labor_contract_requirements r
    join public.labor_workers w on w.id = r.worker_id
    where r.project_name = p_project_name and r.contract_month = month_start
  ), reported as (
    select distinct lower(regexp_replace(worker->>'name', '[[:space:]]+', '', 'g')) as worker_name
    from public.daily_reports d
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(d.workers) = 'array' then d.workers else '[]'::jsonb end
    ) as worker
    where d.project_name = p_project_name
      and d.date like any(array[p_contract_month || '-%', substr(p_contract_month, 3) || '-%',
        replace(p_contract_month, '-', '.') || '.%', replace(substr(p_contract_month, 3), '-', '.') || '.%'])
  )
  select (select count(*) from registered where status not in ('manager_confirmed', 'excluded') or status is null)
       + (select count(*) from reported d where d.worker_name <> ''
            and not exists (select 1 from registered r where r.worker_name = d.worker_name))
    into missing;
  return missing;
end;
$$;

revoke all on function public.staff_contract_task_count(text,text) from public, anon;
grant execute on function public.staff_contract_task_count(text,text) to authenticated;
