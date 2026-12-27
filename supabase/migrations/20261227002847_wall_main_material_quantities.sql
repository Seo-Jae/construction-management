-- One site plan per master ID. A null stock length denotes an independent
-- manual plan. Do not change any receipt, order snapshot or unit rate.
alter table public.material_project_materials
  add column wall_stock_mm integer check (wall_stock_mm between 1 and 20000),
  add column wall_source_version uuid;

-- A system-created initial match has no human author. Subsequent edits use
-- the authenticated author set by save_wall_settings.
alter table material_takeoff.wall_settings alter column updated_by drop not null;
alter table material_takeoff.wall_settings add constraint wall_settings_editor
  check (updated_by is not null or counter = 1);

create function material_takeoff.wall_plan_counts(p_version uuid)
returns table(material_id uuid, stock_mm integer, pieces numeric)
language sql stable security invoker set search_path = '' as $$
  with areas as (
    select s.runner_mm, s.stud_mm, s.markup, e.value as spec_id,
      sum(replace(trim(w.item->>'execution_quantity'),',','')::numeric) as area
    from material_takeoff.wall_settings s
    join public.labor_statement_versions v on v.id=s.version_id
    cross join lateral jsonb_array_elements(v.items) with ordinality as w(item,idx)
    join lateral jsonb_each_text(s.links) e on e.key=w.idx::text
    where s.version_id=p_version
      and regexp_replace(w.item->>'item_name','[[:space:]]','','g') like '%경량벽체%'
      and upper(trim(w.item->>'unit')) in ('M2','M²','㎡')
      and replace(trim(w.item->>'execution_quantity'),',','') ~ '^[0-9]+([.][0-9]+)?$'
    group by s.runner_mm,s.stud_mm,s.markup,e.value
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

create function material_takeoff.sync_wall_plans()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  site text;
begin
  select v.project_name into site from public.labor_statement_versions v where v.id=new.version_id;
  if not found or exists (select 1 from public.labor_statement_versions v
    where v.project_name=site and v.revision>(select revision from public.labor_statement_versions where id=new.version_id))
    then raise exception '최신 실행내역서를 다시 불러와 주세요.' using errcode='40001'; end if;
  -- Replace, never increment. An unlinked profile releases only our own plan.
  with counts as materialized (
    select * from material_takeoff.wall_plan_counts(new.version_id)
  ), targets as (
    select m.material_id,c.stock_mm,c.pieces
    from public.material_project_materials m left join counts c on c.material_id=m.material_id
    where m.project_name=site and (m.wall_stock_mm is not null or c.material_id is not null)
  )
  update public.material_project_materials p set
    execution_quantity=coalesce(t.pieces,0),wall_stock_mm=t.stock_mm,
    wall_source_version=case when t.pieces is not null then new.version_id end,
    updated_by=new.updated_by::text
  from targets t
  where p.project_name=site and p.material_id=t.material_id and p.is_main_material and not p.is_excluded
    and (p.wall_stock_mm is not null or p.execution_quantity=0)
    and (p.execution_quantity,p.wall_stock_mm,p.wall_source_version) is distinct from
        (coalesce(t.pieces,0),t.stock_mm,case when t.pieces is not null then new.version_id end);
  return new;
end $$;

create trigger wall_plan_sync after insert or update on material_takeoff.wall_settings
  for each row execute function material_takeoff.sync_wall_plans();

-- The existing order settings editor can override an automatic plan. A save
-- that only changes display order or a note must keep the automatic link.
create function material_takeoff.release_manual_plan()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.execution_quantity is distinct from old.execution_quantity or new.is_excluded or not new.is_main_material then
    new.wall_stock_mm=null;
    new.wall_source_version=null;
  end if;
  return new;
end $$;
create trigger wall_plan_manual before update of execution_quantity,is_excluded,is_main_material
  on public.material_project_materials for each row
  when (old.wall_stock_mm is not null and pg_trigger_depth()=0)
  execute function material_takeoff.release_manual_plan();

-- The line numbers of a new contract revision cannot inherit old links.
create function material_takeoff.retire_wall_plans()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='DELETE' then
    update public.material_project_materials set execution_quantity=0,wall_stock_mm=null,wall_source_version=null
      where project_name=old.project_name and wall_source_version=old.id;
    return old;
  end if;
  update public.material_project_materials p set execution_quantity=0,wall_stock_mm=null,wall_source_version=null
    from public.labor_statement_versions v
    where p.project_name=new.project_name and v.id=p.wall_source_version and v.revision<new.revision;
  return new;
end $$;
create trigger retire_wall_plans after insert or delete on public.labor_statement_versions
  for each row execute function material_takeoff.retire_wall_plans();

revoke all on function material_takeoff.wall_plan_counts(uuid),material_takeoff.sync_wall_plans(),
  material_takeoff.release_manual_plan(),material_takeoff.retire_wall_plans() from public,anon,authenticated;
notify pgrst,'reload schema';
