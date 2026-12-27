-- Keep single links backward compatible. Split links are [{id,area},...].
-- A server-authored update must also advance the optimistic concurrency token.
alter table material_takeoff.wall_settings
  add column system_note text,
  drop constraint wall_settings_editor,
  add constraint wall_settings_author check (
    updated_by is not null or counter=1 or nullif(btrim(system_note),'') is not null
  );

create function material_takeoff.expand_wall_link(p_link jsonb, p_area numeric)
returns table(spec_id text, area numeric)
language plpgsql immutable security invoker set search_path = '' as $$
begin
  if p_area is null or p_area <= 0 then
    raise exception '실행면적을 확인해 주세요.' using errcode='22023';
  end if;
  if jsonb_typeof(p_link)='string' then
    return query select p_link #>> '{}', p_area;
    return;
  end if;
  if jsonb_typeof(p_link) is distinct from 'array' then
    raise exception '연결할 형번을 확인해 주세요.' using errcode='22023';
  end if;
  if jsonb_array_length(p_link)<2 or exists (
    select 1 from jsonb_array_elements(p_link) a
    where jsonb_typeof(a->'id') is distinct from 'string'
      or jsonb_typeof(a->'area') is distinct from 'number'
      or (a->>'area') !~ '^[0-9]+([.][0-9]{1,6})?$'
  ) then
    raise exception '두 개 이상의 형번과 각 배분 면적을 확인해 주세요.' using errcode='22023';
  end if;
  if not (select count(*)=count(distinct a->>'id') and min((a->>'area')::numeric)>0
    and sum((a->>'area')::numeric)=p_area from jsonb_array_elements(p_link) a) then
    raise exception '중복 형번 없이 배분 면적을 실행면적에 맞춰 주세요.' using errcode='22023';
  end if;
  return query select a->>'id', (a->>'area')::numeric from jsonb_array_elements(p_link) a;
end $$;
revoke all on function material_takeoff.expand_wall_link(jsonb,numeric) from public,anon,authenticated;

create or replace function material_takeoff.save_wall_settings(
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
  if jsonb_typeof(p_links) is distinct from 'object' then
    raise exception '형번 연결 형식을 확인해 주세요.' using errcode='22023';
  end if;
  if exists (
    select 1 from jsonb_each(p_links) x
    left join jsonb_array_elements(src->'walls') w on w->>'line'=x.key
    cross join lateral material_takeoff.expand_wall_link(x.value,
      case when upper(trim(w->>'unit')) in ('M2','M²','㎡')
        and replace(trim(w->>'area'),',','') ~ '^[0-9]+([.][0-9]+)?$'
        then replace(trim(w->>'area'),',','')::numeric end) a
    where w is null or not exists (select 1 from public.unit_price_specs t where t.id::text=a.spec_id
      and t.is_active and t.middle_category='C_STUD' and t.major_category='벽체')
  ) then
    raise exception '연결할 경량벽체 규격과 일위대가를 확인해 주세요.' using errcode='22023';
  end if;
  insert into material_takeoff.wall_settings as curr
    (version_id,links,markup,runner_mm,stud_mm,updated_by)
  values(p_version,p_links,p_rate,p_runner_mm,p_stud_mm,auth.uid())
  on conflict (version_id) do update set links=excluded.links,markup=excluded.markup,
    runner_mm=excluded.runner_mm,stud_mm=excluded.stud_mm,updated_at=now(),
    updated_by=excluded.updated_by,system_note=null,counter=curr.counter+1
    where curr.counter=p_counter
  returning counter into new_counter;
  if new_counter is null then
    raise exception '다른 사용자가 먼저 저장했습니다. 다시 불러와 주세요.' using errcode='40001';
  end if;
  return new_counter;
end $$;

create or replace function material_takeoff.wall_plan_counts(p_version uuid)
returns table(material_id uuid, stock_mm integer, pieces numeric)
language sql stable security invoker set search_path = '' as $$
  with areas as (
    select s.runner_mm, s.stud_mm, s.markup, a.spec_id, sum(a.area) as area
    from material_takeoff.wall_settings s
    join public.labor_statement_versions v on v.id=s.version_id
    cross join lateral jsonb_array_elements(v.items) with ordinality as w(item,idx)
    join lateral jsonb_each(s.links) e on e.key=w.idx::text
    cross join lateral material_takeoff.expand_wall_link(e.value,
      case when replace(trim(w.item->>'execution_quantity'),',','') ~ '^[0-9]+([.][0-9]+)?$'
        then replace(trim(w.item->>'execution_quantity'),',','')::numeric end) a
    where s.version_id=p_version
      and regexp_replace(w.item->>'item_name','[[:space:]]','','g') like '%경량벽체%'
      and upper(trim(w.item->>'unit')) in ('M2','M²','㎡')
      and replace(trim(w.item->>'execution_quantity'),',','') ~ '^[0-9]+([.][0-9]+)?$'
    group by s.runner_mm,s.stud_mm,s.markup,a.spec_id
  ), components as (
    select a.*, i.net_quantity, substring(t.detail_category from '([0-9]+)[[:space:]]*형') shape,
      upper(trim(coalesce(nullif(i.item_name,''),u.item_name))) as name,
      upper(trim(coalesce(nullif(i.unit,''),u.unit))) as unit,
      upper(translate(regexp_replace(coalesce(nullif(i.specification,''),u.specification),'[[:space:]]','','g'),'xX×','***')) as dims
    from areas a
    join public.unit_price_specs t on t.id::text=a.spec_id and t.is_active
      and t.major_category='벽체' and t.middle_category='C_STUD'
    join public.unit_price_spec_items i on i.spec_id=t.id and i.cost_type='material'
    left join public.unit_price_materials u on u.id=i.material_id
    where a.area>0
  ), parts as (
    select c.*,substring(c.name from '^C[-_ ]?(RUNNER|STUD)[[:space:]]*\(') kind
    from components c
  ), matched as (
    select p.*,m.id,
      count(*) over(partition by p.spec_id,p.kind) n,
      upper(translate(regexp_replace(m.specification,'[[:space:]]','','g'),'xX×','***')) =
        split_part(p.dims,'*',3)||split_part(p.dims,'*',1)||'*'||split_part(p.dims,'*',2) as same_spec
    from parts p left join public.material_master_items m
      on m.is_active and m.unit='EA' and trim(m.standard_name)=p.kind||' '||p.shape||'형'
    where p.kind is not null
  ), valid as (
    select spec_id from matched
    group by spec_id having count(*)=2 and count(distinct kind)=2 and
      bool_and(n=1 and id is not null and same_spec is true and unit is not distinct from 'M'
        and coalesce(net_quantity,0)>0 and coalesce(substring(name from '([0-9]+)[[:space:]]*형'),'')=shape)
  ), amounts as (
    select m.id,case when kind='RUNNER' then runner_mm else stud_mm end as mm,
      round(area * net_quantity * (100+markup) / 100,6) as metres
    from matched m join valid using(spec_id)
  )
  select id,mm,ceil(sum(metres)*1000/mm) from amounts group by id,mm
$$;

-- New catalog entry, not a second copy of either physical material.
-- Separate runner and stud runs on the two frames. Store the full rates once.
do $catalog$
declare
  base public.unit_price_specs%rowtype;
  target uuid;
begin
  select * into strict base from public.unit_price_specs
    where major_category='벽체' and middle_category='C_STUD'
      and detail_category='C-STUD(70형)' and is_active for share;
  if (select count(*) from public.unit_price_spec_items i
    where i.spec_id=base.id and cost_type='material' and unit='M' and
    ((i.item_name='C-RUNNER(70형)' and i.net_quantity=0.8 and i.specification='72*40*0.8T')
     or (i.item_name='C-STUD(70형)' and i.net_quantity=2.7 and i.specification='70*45*0.8T')))<>2
  then raise exception '70형 일위대가와 재료 규격을 확인해 주세요.'; end if;
  insert into public.unit_price_specs(major_category,middle_category,detail_category,
    image_key,image_url,sort_order,is_active)
  values(base.major_category,base.middle_category,'C-STUD(70형 더블)',
    base.image_key,base.image_url,base.sort_order,true)
  returning id into target;
  insert into public.unit_price_spec_items(spec_id,material_id,cost_type,item_name,specification,
    unit,net_quantity,unit_conversion_factor,unit_price_override,sort_order,remarks,is_owner_supplied)
  select target,material_id,cost_type,item_name,specification,unit,net_quantity*2,
    unit_conversion_factor,unit_price_override,sort_order,'70형 더블 · 2열 합산',is_owner_supplied
    from public.unit_price_spec_items where spec_id=base.id and cost_type='material'
    and item_name in ('C-RUNNER(70형)','C-STUD(70형)');
  if (select count(distinct item_name) from public.unit_price_spec_items where spec_id=target)<>2
    or (select count(*) from public.unit_price_spec_items where spec_id=target)<>2
    then raise exception '더블 일위대가 구성 확인 필요'; end if;
end $catalog$;
notify pgrst,'reload schema';
