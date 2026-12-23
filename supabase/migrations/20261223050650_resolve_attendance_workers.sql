-- Resolutions are keyed by the original attendance, not by a mutable workbook row number.
create table workforce_private.attendance_links (
  project_name text not null,
  report_day text not null,
  source_name text not null,
  source_job text not null,
  source_ref text not null default '',
  worker_id uuid not null,
  linked_by uuid not null,
  linked_at timestamptz not null default now(),
  primary key (project_name, source_name, source_job, source_ref, report_day)
);
alter table workforce_private.attendance_links enable row level security;
revoke all on workforce_private.attendance_links from public, anon, authenticated;

-- The existing directory authorizes the requested view and site(s). Only send
-- the non-sensitive identity projection for the worker selected by the operator.
create function workforce_private.directory_with_links(p_project text,p_view text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare directory jsonb; links jsonb;
begin
  directory := workforce_private.attendance_directory(p_project,p_view);
  if p_view='daily' then return directory; end if;
  with linked as materialized (
    select * from workforce_private.attendance_links
    where (directory->'sites') ? project_name
  ), personnel as materialized (
    select b.project_name site,w->>'id' ref,trim(w->>'name') label,seq db_no
    from public.labor_workbooks b
    cross join lateral jsonb_array_elements(b.snapshot->'workers') with ordinality as a(w,seq)
    where b.project_name in (select project_name from linked)
  ), people as (
    select v->>'site' site,v->>'ref' ref,v->>'person' person
    from jsonb_array_elements(directory->'records') v where v->>'kind'='db'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'site',l.project_name,'nm',l.source_name,'job',l.source_job,'source',l.source_ref,
    'day',l.report_day,'ref',p.ref,'person',coalesce(d.person,p.ref),'name',p.label,'db_no',p.db_no
  )),'[]'::jsonb) into links
  from linked l join personnel p on p.site=l.project_name and p.ref=l.worker_id::text
  left join people d on d.site=p.site and d.ref=p.ref
  where nullif(p.label,'') is not null;
  return directory || jsonb_build_object('links',links);
end;
$$;

create or replace function public.workforce_directory_v1(p_project text,p_view text)
returns jsonb language sql stable security invoker set search_path=''
as $$ select workforce_private.directory_with_links(p_project,p_view) $$;

-- Linking requires the site's daily editing or workbook management permission.
-- Creating a new workbook worker uses the same authorization as the workbook itself.
create function workforce_private.review_options(p_project text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  ctx jsonb; can_create boolean; can_link boolean; book public.labor_workbooks%rowtype;
  candidates jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or nullif(trim(p_project),'') is null or p_project='전체현장' then raise insufficient_privilege; end if;
  ctx := public.get_my_runtime_access_v2();
  if not coalesce((ctx->>'access_scope'='all' or (ctx->'project_names') ? p_project)
    and (ctx->>'role'='최고관리자' or public.dashboard_permission_effective_v52_13('construction.daily_cumulative_workers.view',p_project)
      or (ctx->>'runtime_source'='legacy_fallback' and (ctx->'template_permissions') ? 'construction.daily_cumulative_workers.view')),false)
    then raise insufficient_privilege; end if;
  can_create := public.labor_statement_access_v1(p_project,true);
  can_link := can_create or public.dashboard_permission_effective_v52_13('construction.daily_report.edit',p_project);
  if not coalesce(can_link,false) then
    return jsonb_build_object('canLink',false,'canCreate',false,'workers',candidates);
  end if;
  select * into book from public.labor_workbooks where project_name=p_project;
  if not found then
    return jsonb_build_object('canLink',false,'canCreate',false,'noBook',true,'workers',candidates);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'ref',w->>'id','name',trim(w->>'name'),'job',trim(w->>'job'),
      'dbNo',seq,'first',w->>'firstMonth','last',w->>'lastMonth'
    ) order by seq),'[]'::jsonb) into candidates
  from jsonb_array_elements(book.snapshot->'workers') with ordinality as a(w,seq)
  where w->>'id' ~* '^[0-9a-f-]{36}$' and nullif(trim(w->>'name'),'') is not null;
  return jsonb_build_object('canLink',true,'canCreate',can_create,'workers',candidates,'revision',book.revision);
end;
$$;

create function public.workforce_review_options_v1(p_project text)
returns jsonb language sql stable security invoker set search_path=''
as $$ select workforce_private.review_options(p_project) $$;

create function workforce_private.resolve_attendance(
  p_project text, p_case jsonb, p_worker uuid, p_new jsonb, p_revision bigint
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  nm text := lower(regexp_replace(trim(p_case->>'name'),'\s+',' ','g'));
  trade text := trim(p_case->>'job');
  source_id text := coalesce(p_case->>'source','');
  chosen uuid := p_worker;
  days text[]; current_days text[]; opts jsonb; directory jsonb;
  person jsonb; draft jsonb; new_name text; new_job text; memo text;
begin
  if auth.uid() is null or p_project is null or p_project='전체현장' then raise insufficient_privilege; end if;
  if (p_worker is null)=(p_new is null) or nullif(nm,'') is null or nullif(trade,'') is null
     or jsonb_typeof(p_case->'days') is distinct from 'array' then raise exception '확인할 출역 내역을 선택해 주세요.'; end if;
  select array_agg(d order by d) into days from jsonb_array_elements_text(p_case->'days') d;
  if days is null then raise exception '출역일이 없습니다.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
  opts := workforce_private.review_options(p_project);
  if (opts->>'canLink')::boolean is not true or (p_new is not null and (opts->>'canCreate')::boolean is not true)
    then raise insufficient_privilege; end if;
  if (opts->>'revision')::bigint is distinct from p_revision then
    raise exception '근로자DB가 변경되었습니다. 새로고침 후 다시 선택해 주세요.' using errcode='40001';
  end if;
  -- Recheck the exact pending set server-side. A stale selection cannot overwrite
  -- an explicit reference, a payroll match, or someone else's resolution.
  directory := workforce_private.attendance_directory(p_project,'cumulative');
  with candidates as materialized (
    select v from jsonb_array_elements(directory->'records') v where v->>'nm'=nm
  ), pending as (
    select distinct d.date as day_key
    from public.daily_reports d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.workers)='array' then d.workers else '[]'::jsonb end) w
    where d.project_name=p_project and lower(regexp_replace(trim(w->>'name'),'\s+',' ','g'))=nm
      and coalesce(nullif(trim(w->>'job'),''),'미지정')=trade and coalesce(w->>'workbookWorkerId','')=source_id
      and case when source_id<>'' then not exists (
        select from candidates where v->>'ref'=source_id and v->>'kind'='db'
      ) else (select count(distinct v->>'person') from candidates)<>1 and
        (select count(distinct v->>'person') from candidates
          where v->'matches' @> jsonb_build_array(jsonb_build_array(d.date,trade)))<>1 end
      and not exists (
        select from workforce_private.attendance_links l
        where l.project_name=p_project and l.report_day=d.date and l.source_name=nm and l.source_job=trade
          and l.source_ref=source_id and exists (
            select from jsonb_array_elements(opts->'workers') a where a->>'ref'=l.worker_id::text
          )
      )
  ) select array_agg(day_key order by day_key) into current_days from pending;
  if days is distinct from current_days then
    raise exception '이미 연결되었거나 출역 내역이 변경되었습니다. 새로고침 후 확인해 주세요.' using errcode='40001';
  end if;

  if chosen is not null then
    if not exists (select from jsonb_array_elements(opts->'workers') w where w->>'ref'=chosen::text)
      then raise exception '해당 현장의 근로자DB에서 다시 선택해 주세요.'; end if;
  else
    new_name := trim(p_case->>'name');
    new_job := trim(p_new->>'job');
    memo := trim(coalesce(p_new->>'note',''));
    if nullif(new_job,'') is null or length(new_job)>50 or length(new_name)>80 or length(memo)>160
      then raise exception '신규 근로자의 성명, 직종과 비고를 확인해 주세요.'; end if;
    if exists (select from jsonb_array_elements(opts->'workers') w
        where lower(regexp_replace(trim(w->>'name'),'\s+',' ','g'))=nm)
      and (p_new->>'confirmedDifferent') is distinct from 'true'
      then raise exception '같은 이름의 근로자가 있습니다. 동명이인 여부를 확인해 주세요.'; end if;
    chosen := gen_random_uuid();
    person := jsonb_build_object('id',chosen,'name',new_name,'job',new_job,'note',memo);
    select snapshot into draft from public.labor_workbooks where project_name=p_project for update;
    -- Append only to the current worker directory. The existing revision guard
    -- also prevents another open editor from silently overwriting the new entry.
    perform public.save_labor_workbook_v1(p_project,
      jsonb_set(draft,'{workers}',(draft->'workers')||jsonb_build_array(person)),p_revision);
  end if;
  insert into workforce_private.attendance_links
    (project_name,report_day,source_name,source_job,source_ref,worker_id,linked_by)
  select p_project,day_key,nm,trade,source_id,chosen,auth.uid() from unnest(days) day_key
  on conflict (project_name,source_name,source_job,source_ref,report_day)
    do update set worker_id=excluded.worker_id,linked_by=excluded.linked_by,linked_at=now();
  return jsonb_build_object('count',cardinality(days),'created',p_new is not null,'ref',chosen);
end;
$$;

create function public.workforce_resolve_v1(p_project text,p_case jsonb,p_worker uuid,p_new jsonb,p_revision bigint)
returns jsonb language sql security invoker set search_path=''
as $$ select workforce_private.resolve_attendance(p_project,p_case,p_worker,p_new,p_revision) $$;

revoke all on function workforce_private.directory_with_links(text,text),
  workforce_private.review_options(text), workforce_private.resolve_attendance(text,jsonb,uuid,jsonb,bigint),
  public.workforce_directory_v1(text,text), public.workforce_review_options_v1(text),
  public.workforce_resolve_v1(text,jsonb,uuid,jsonb,bigint) from public,anon;
grant execute on function workforce_private.directory_with_links(text,text),
  workforce_private.review_options(text), workforce_private.resolve_attendance(text,jsonb,uuid,jsonb,bigint),
  public.workforce_directory_v1(text,text), public.workforce_review_options_v1(text),
  public.workforce_resolve_v1(text,jsonb,uuid,jsonb,bigint) to authenticated;
