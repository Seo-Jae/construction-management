-- A material viewer gets only the wall lines of the current revision.
-- No access to the workbook, payroll, prices, previous revisions or other projects.
create schema material_takeoff;
revoke all on schema material_takeoff from public, anon;
grant usage on schema material_takeoff to authenticated;

create table material_takeoff.wall_settings (
  version_id uuid primary key references public.labor_statement_versions(id) on delete cascade,
  links jsonb not null check (jsonb_typeof(links) = 'object'),
  markup int not null check (markup in (0,3,5,7,10)),
  runner_mm int not null check (runner_mm between 1 and 20000),
  stud_mm int not null check (stud_mm between 1 and 20000),
  counter bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid not null
);
alter table material_takeoff.wall_settings enable row level security;
revoke all on material_takeoff.wall_settings from public, anon, authenticated;

-- The original statement's RLS is restricted to payroll staff. Keep the
-- projection in a non-API schema and check both permission and site scope.
create function material_takeoff.wall_source(p_project text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if auth.uid() is null or nullif(trim(p_project),'') is null or
     not coalesce(public.labor_permission_allowed_v52_33(auth.uid(),'material.input.view',p_project),false)
  then raise exception '자재 투입 현황 조회 권한이 없습니다.' using errcode='42501'; end if;

  select jsonb_build_object('version', v.id, 'revision', v.revision,
      'counter', coalesce(s.counter,0), 'links', coalesce(s.links,'{}'::jsonb),
      'rate', coalesce(s.markup,0), 'runnerMM', coalesce(s.runner_mm,3000),
      'studMM', coalesce(s.stud_mm,2600), 'walls', coalesce((
        select jsonb_agg(jsonb_build_object('line',idx, 'name',item->>'item_name',
          'spec',item->>'specification','unit',item->>'unit','location',item->>'location',
          'area',item->>'execution_quantity') order by idx)
        from jsonb_array_elements(v.items) with ordinality as a(item,idx)
        where regexp_replace(item->>'item_name','[[:space:]]','','g') like '%경량벽체%'
      ),'[]'::jsonb))
    into result
    from public.labor_statement_versions v
    left join material_takeoff.wall_settings s on s.version_id=v.id
    where v.project_name=p_project order by v.revision desc limit 1;
  return result;
end $$;

create function material_takeoff.save_wall_settings(
  p_project text,p_version uuid,p_counter bigint,p_links jsonb,p_rate int,p_runner_mm int,p_stud_mm int
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  src jsonb;
  new_counter bigint;
begin
  if auth.uid() is null or not coalesce(public.labor_permission_allowed_v52_33(auth.uid(),'material.input.edit',p_project),false)
    then raise exception '자재 관리 권한이 없습니다.' using errcode='42501'; end if;
  src := material_takeoff.wall_source(p_project);
  if src is null or p_version is distinct from (src->>'version')::uuid
     or p_counter is distinct from (src->>'counter')::bigint then
    raise exception '다른 사용자가 산출 내역을 변경했거나 실행내역서가 바뀌었습니다. 다시 불러와 주세요.' using errcode='40001';
  end if;
  if jsonb_typeof(p_links) is distinct from 'object' or exists (
    select 1 from jsonb_each_text(p_links) as x(line,spec)
    where not exists (select 1 from jsonb_array_elements(src->'walls') w where w->>'line'=x.line)
      or not exists (select 1 from public.unit_price_specs t where t.id::text=x.spec
        and t.is_active and t.middle_category='C_STUD' and t.major_category='벽체')
  ) then raise exception '연결할 경량벽체 규격과 일위대가를 확인해 주세요.' using errcode='22023'; end if;
  insert into material_takeoff.wall_settings as curr
    (version_id,links,markup,runner_mm,stud_mm,updated_by)
  values(p_version,p_links,p_rate,p_runner_mm,p_stud_mm,auth.uid())
  on conflict (version_id) do update set links=excluded.links,markup=excluded.markup,
    runner_mm=excluded.runner_mm,stud_mm=excluded.stud_mm,updated_at=now(),
    updated_by=excluded.updated_by,counter=curr.counter+1
    where curr.counter=p_counter
  returning counter into new_counter;
  if new_counter is null then
    raise exception '다른 사용자가 먼저 저장했습니다. 다시 불러와 주세요.' using errcode='40001';
  end if;
  return new_counter;
end $$;

create function public.material_wall_source(p_project text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select material_takeoff.wall_source(p_project)
$$;
create function public.save_material_wall_settings(
  p_project text,p_version uuid,p_counter bigint,p_links jsonb,p_rate int,p_runner_mm int,p_stud_mm int
) returns bigint language sql security invoker set search_path = '' as $$
  select material_takeoff.save_wall_settings(p_project,p_version,p_counter,p_links,p_rate,p_runner_mm,p_stud_mm)
$$;
revoke execute on function material_takeoff.wall_source(text),
  material_takeoff.save_wall_settings(text,uuid,bigint,jsonb,int,int,int),
  public.material_wall_source(text),public.save_material_wall_settings(text,uuid,bigint,jsonb,int,int,int)
  from public,anon;
grant execute on function material_takeoff.wall_source(text),
  material_takeoff.save_wall_settings(text,uuid,bigint,jsonb,int,int,int),
  public.material_wall_source(text),public.save_material_wall_settings(text,uuid,bigint,jsonb,int,int,int)
  to authenticated;
notify pgrst,'reload schema';
