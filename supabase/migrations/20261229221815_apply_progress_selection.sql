-- The entire multi-building selection is validated and changed in one transaction.
-- Match buildingUnits.js (line-specific piloti override, exceptions and merged units).
create function public.apply_progress_selection_v1(p_project text,p_process text,p_status text,p_day date,p_cells jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  affected integer;
begin
  if auth.uid() is null or nullif(trim(p_process),'') is null or p_status is null
    or p_status not in ('작업전','작업중','작업완료') or p_day is null
    or p_day > (now() at time zone 'Asia/Seoul')::date
    or jsonb_typeof(p_cells) is distinct from 'array' or jsonb_array_length(p_cells)=0 then
    raise exception '공종, 작업일과 선택 세대를 확인해 주세요.';
  end if;
  if exists (
    with selected as (select * from jsonb_to_recordset(p_cells) as s(building text,unit text)),
    configs as (select b.building_name, b.config_json as cfg from public.building_settings b
        where b.project_name=p_project and b.building_name in (select building from selected)),
    units as (
      select building_name, f::text || lpad(num, greatest(2,length(num)), '0') as code
      from configs
      cross join lateral generate_series(1,(cfg->>'floors')::integer) floor(f)
      cross join lateral generate_series(1,(cfg->>'unitsPerFloor')::integer) line(l)
      cross join lateral (select case when (cfg->'aliasUnits'->f::text->>l::text)::integer>0
        then (cfg->'aliasUnits'->f::text->>l::text)::integer::text else l::text end as num,
        cfg->'exceptions'->f::text as ex) v
      where (nullif(ex,'null'::jsonb) is null or exists (
        select from jsonb_array_elements_text(ex->'units') u(n) where n=l::text))
      and case when (cfg->'linePilotiFloors') ? l::text then not exists (
        select from jsonb_array_elements_text(cfg->'linePilotiFloors'->l::text) a(n) where n=f::text)
        else nullif(ex,'null'::jsonb) is not null or not exists (
        select from jsonb_array_elements_text(cfg->'pilotiFloors') a(n) where n=f::text) end
    )
    select building,unit from selected except select building_name,code from units
  ) then raise exception '현장 골구도가 바뀌었습니다. 새로고침 후 세대를 다시 선택해 주세요.'; end if;
  if p_status='작업전' then
    delete from public.unit_progress p using jsonb_to_recordset(p_cells) as s(building text,unit text)
      where p.project_name=p_project and p.process_type=p_process and p.building=s.building and p.unit=s.unit;
  else
    insert into public.unit_progress as p(project_name,building,unit,process_type,status,completion_date,
      completion_worker_ids,completion_worker_names,completion_source,completion_approval_group_id)
      select p_project,s.building,s.unit,p_process,p_status,p_day,'{}','{}','manual',null
      from jsonb_to_recordset(p_cells) as s(building text,unit text) order by s.building,s.unit
    on conflict(project_name,building,unit,process_type) do update set status=excluded.status,
      completion_date=excluded.completion_date,completion_worker_ids='{}',completion_worker_names='{}',
      completion_source='manual',completion_approval_group_id=null
      where p_status<>'작업완료' or p.status is distinct from '작업완료';
    get diagnostics affected=row_count;
    if affected<>jsonb_array_length(p_cells) then
      raise exception '이미 완료된 세대가 있습니다. 최신 현황을 다시 확인해 주세요.';
    end if;
  end if;
  return jsonb_array_length(p_cells);
end $$;
revoke all on function public.apply_progress_selection_v1(text,text,text,date,jsonb) from public,anon;
grant execute on function public.apply_progress_selection_v1(text,text,text,date,jsonb) to authenticated;
