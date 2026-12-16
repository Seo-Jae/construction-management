create schema if not exists labor_workbook_internal;
revoke all on schema labor_workbook_internal from public, anon;
grant usage on schema labor_workbook_internal to authenticated;

-- The old quantity screen used project membership, while the workbook uses
-- its own project-scoped permissions. Keep the original read policy in place.
create policy labor_workbook_quantity_read on public.labor_unit_quantities
  for select to authenticated
  using (public.labor_statement_access_v1(project_name, false));

create function labor_workbook_internal.apply_quantity_changes(p_project text, p_changes jsonb)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  changed integer;
  actor_name text;
begin
  if auth.uid() is null or not public.labor_statement_access_v1(p_project, true) then
    raise exception '세대 물량을 수정할 권한이 없습니다.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 50000 then
    raise exception '세대 물량 변경 목록을 확인해 주세요.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_changes)
      as c(building text, unit text, process_type text, previous numeric, quantity numeric)
    where coalesce(length(btrim(c.building)), 0) not between 1 and 80
      or coalesce(length(btrim(c.unit)), 0) not between 1 and 40
      or coalesce(length(btrim(c.process_type)), 0) not between 1 and 120
      or c.quantity is not null and not (c.quantity between 0 and 1000000000000000 and round(c.quantity,4) = c.quantity)
      or c.quantity is not distinct from c.previous
  ) then
    raise exception '동·호·공정 또는 세대 물량을 확인해 주세요.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:' || p_project, 0));
  actor_name := public.labor_current_actor_name();
  with edits as materialized (
    select * from jsonb_to_recordset(p_changes)
      as c(building text, unit text, process_type text, previous numeric, quantity numeric)
  ), updated as (
    update public.labor_unit_quantities q
    set quantity = c.quantity, updated_at = now(), updated_by = auth.uid(),
        updated_by_name = actor_name
    from edits c
    where q.project_name = p_project and q.building = c.building
      and q.unit = c.unit and q.process_type = c.process_type
      and q.quantity is not distinct from c.previous
    returning 1
  ), inserted as (
    insert into public.labor_unit_quantities(project_name, building, unit, process_type, quantity, updated_by, updated_by_name)
    select p_project, c.building, c.unit, c.process_type, c.quantity, auth.uid(), actor_name
    from edits c
    where c.previous is null and c.quantity is not null and not exists (
      select 1 from public.labor_unit_quantities q where q.project_name = p_project
        and q.building = c.building and q.unit = c.unit and q.process_type = c.process_type
    )
    on conflict (project_name, process_type, building, unit) do nothing
    returning 1
  )
  select (select count(*) from updated) + (select count(*) from inserted) into changed;

  if changed <> jsonb_array_length(p_changes) then
    raise exception '다른 창에서 세대 물량이 변경되었습니다. 문서를 다시 열고 물량을 확인해 주세요.' using errcode = '40001';
  end if;
end;
$function$;
revoke all on function labor_workbook_internal.apply_quantity_changes(text,jsonb) from public, anon;
grant execute on function labor_workbook_internal.apply_quantity_changes(text,jsonb) to authenticated;

create function public.save_labor_workbook_with_quantities_v1(
  p_project text, p_snapshot jsonb, p_expected_revision bigint, p_changes jsonb
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $function$
declare
  result jsonb;
begin
  result := public.save_labor_workbook_v1(p_project,p_snapshot,p_expected_revision);
  perform labor_workbook_internal.apply_quantity_changes(p_project,p_changes);
  return result;
end;
$function$;
revoke all on function public.save_labor_workbook_with_quantities_v1(text,jsonb,bigint,jsonb) from public, anon;
grant execute on function public.save_labor_workbook_with_quantities_v1(text,jsonb,bigint,jsonb) to authenticated;
