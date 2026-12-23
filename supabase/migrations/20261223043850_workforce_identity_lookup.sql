-- Project-scoped identity projection. Do not grant report viewers access to payroll snapshots.
create schema if not exists workforce_private;
revoke all on schema workforce_private from public, anon;
grant usage on schema workforce_private to authenticated;

create or replace function workforce_private.attendance_directory(p_project text, p_view text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  access_info jsonb;
  permission_key text;
  sites text[];
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  access_info := public.get_my_runtime_access_v2();
  permission_key := case p_view
    when 'monthly' then 'construction.daily_monthly_workers.view'
    when 'cumulative' then 'construction.daily_cumulative_workers.view'
    when 'daily' then 'construction.daily_report.view'
  end;
  if permission_key is null or nullif(trim(p_project),'') is null
    or (p_project='전체현장' and (p_view<>'cumulative' or access_info->>'access_scope'<>'all'))
    then raise insufficient_privilege; end if;

  select array_agg(project_name) into sites from (
    select distinct project_name from public.daily_reports where p_project='전체현장'
    union select p_project where p_project<>'전체현장'
  ) s
  where (access_info->>'access_scope'='all' or (access_info->'project_names') ? s.project_name)
    and (access_info->>'role'='최고관리자'
      or public.dashboard_permission_effective_v52_13(permission_key,s.project_name)
      or (access_info->>'runtime_source'='legacy_fallback' and (access_info->'template_permissions') ? permission_key));
  if sites is null then raise insufficient_privilege; end if;

  return (
    with roster as materialized (
      select distinct d.project_name site, lower(regexp_replace(trim(w->>'name'),'\s+',' ','g')) nm,
        trim(w->>'job') job, d.date as day_key
      from public.daily_reports d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.workers)='array' then d.workers else '[]'::jsonb end) w
      where d.project_name=any(sites) and nullif(trim(w->>'name'),'') is not null
    ), names as materialized (select distinct site,nm from roster),
    source as materialized (
      select b.project_name site, lower(regexp_replace(trim(w->>'name'),'\s+',' ','g')) nm,
        w->>'id' ref, seq as db_no, trim(w->>'job') job, regexp_replace(w->>'residentId','[^0-9]','','g') rid
      from public.labor_workbooks b cross join lateral jsonb_array_elements(b.snapshot->'workers') with ordinality as entries(w,seq)
      where b.project_name=any(sites) and w->>'id' ~* '^[0-9a-f-]{36}$' and nullif(trim(w->>'name'),'') is not null
    ), directory as materialized (
      select s.site,s.nm,s.ref,s.job,s.db_no,
        min(s.ref) over (partition by case when rid ~ '^[0-9]{13}$' and rid !~ '0{6}$' then rid else s.ref end) person
      from source s
      where exists (select from names n where n.site=s.site and n.nm=s.nm)
        or (p_view='daily' and (public.dashboard_permission_effective_v52_13('construction.daily_report.create',s.site)
          or public.dashboard_permission_effective_v52_13('construction.daily_report.edit',s.site)))
    ), homonyms as materialized (
      select site,nm from directory group by site,nm having count(distinct person)>1
    ), history as materialized (
      select b.project_name site,b.month,b.snapshot->'payroll' payroll
      from public.labor_workbook_months b where b.project_name in (select site from homonyms)
      union all
      select b.project_name,b.snapshot->>'month',b.snapshot->'payroll'
      from public.labor_workbooks b where b.project_name in (select site from homonyms)
        and not exists (select from public.labor_workbook_months m where m.project_name=b.project_name and m.month=b.snapshot->>'month')
    ), evidence as materialized (
      -- Only match an existing report's date and trade. Never return payment or private fields.
      select distinct d.site,d.ref,r.day_key,r.job
      from history h cross join lateral jsonb_array_elements(h.payroll) p
      join directory d on d.site=h.site and d.ref=p->>'workerId'
      join homonyms a on a.site=d.site and a.nm=d.nm
      join roster r on r.site=d.site and r.nm=d.nm and r.job=trim(p->>'process')
        and left(r.day_key,5)=replace(substr(h.month,3,5),'-','.')
      where r.day_key ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}$'
        and case when p->'days'->>(right(r.day_key,2)::int-1) ~ '^[0-9]+(\.[0-9]+)?$'
          then (p->'days'->>(right(r.day_key,2)::int-1))::numeric>0 else false end
    ), records as (
      select d.site,d.nm,d.ref,d.job,d.db_no,d.person,'db' as kind,
        (select jsonb_agg(jsonb_build_array(e.day_key,e.job)) from evidence e
         where e.site=d.site and e.ref=d.ref) as matches
      from directory d
      union all
      select l.project_name,n.nm,l.id::text,trim(l.job),null::bigint,l.id::text,'contract',null::jsonb
      from public.labor_workers l join names n on n.site=l.project_name
        and n.nm=lower(regexp_replace(trim(l.name),'\s+',' ','g'))
      where not exists(select from directory d where d.site=n.site and d.nm=n.nm)
    )
    select jsonb_build_object('sites',sites,'records',coalesce(jsonb_agg(to_jsonb(rec) order by rec.ref),'[]'::jsonb)) from records rec
  );
end;
$$;
revoke all on function workforce_private.attendance_directory(text,text) from public,anon;
grant execute on function workforce_private.attendance_directory(text,text) to authenticated;

create or replace function public.workforce_directory_v1(p_project text,p_view text)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select workforce_private.attendance_directory(p_project,p_view) $$;
revoke all on function public.workforce_directory_v1(text,text) from public,anon;
grant execute on function public.workforce_directory_v1(text,text) to authenticated;
