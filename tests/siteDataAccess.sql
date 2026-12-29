-- Run with psql -v ON_ERROR_STOP=1 in an empty disposable DB only.
create role anon;
create role service_role;
create role authenticated;
create schema auth;
grant usage on schema auth to authenticated, anon;
create function auth.uid() returns uuid language sql stable as $$
  select current_setting('qa.actor', true)::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create table public.project_registry(project_name text primary key);
create table public.daily_reports(project_name text, date text, workers jsonb, author_email text,
  tasks jsonb, today_task text, tomorrow_task text, status text, primary key(date,project_name));
create table public.building_settings(project_name text, building_name text, config_json jsonb,
  primary key(project_name,building_name));
create table public.unit_progress(project_name text, building text, unit text);
create table public.project_unit_types(project_name text, building text, unit text);
create table public.option_status_documents(project_name text, unit_values jsonb);
grant all on public.daily_reports, public.building_settings to anon, authenticated;

-- Simulate a stale legacy grant. The new scope must reject it even inside a definer RPC.
create function public.progress_user_can_access_project(text) returns boolean language sql as $$ select true $$;
create function public.report_user_can_access_project(text) returns boolean language sql as $$ select true $$;
create function public.dashboard_permission_effective_v52_13(text,text) returns boolean language sql as $$ select true $$;
create function public.labor_permission_allowed_v52_33(uuid,text,text) returns boolean language sql stable as $$
  select case right($1::text,1)
    when '1' then $3='A'
    when '2' then true
    when '3' then $3='A' and $2='construction.daily_report.view'
    else false end
$$;
\ir ../supabase/v199_building_setup.sql
begin;
\ir ../supabase/migrations/20261229014214_daily_report_sheet_notes.sql
insert into public.project_registry values ('A'),('B');
insert into public.daily_reports(project_name,date,status) values ('A','01','open'),('B','01','open');
insert into public.building_settings values ('A','101','{}'),('B','101','{}');
insert into public.daily_report_sheet_notes values ('A','01','{}'),('B','01','{}');
set local qa.actor='00000000-0000-0000-0000-000000000001';
set local role authenticated;
do $$
begin
  update public.daily_reports set status='closed' where project_name='B';
  if not found then raise exception 'expected pre-fix daily exposure'; end if;
  update public.building_settings set config_json='{"unsafe":true}' where project_name='B';
  if not found then raise exception 'expected pre-fix building exposure'; end if;
end $$;
reset role;
\ir ../supabase/migrations/20261229030404_protect_site_reports_and_buildings.sql
\ir ../supabase/migrations/20261229031206_isolate_building_setup_rpc.sql

set local role authenticated;
do $$
declare
  cfg jsonb := '{"floors":2,"unitsPerFloor":2,"unitTypes":{},"floorUnitTypes":{},"linePilotiFloors":{},"exceptions":{},"initialSetupDraft":{"lines":[]}}';
  change jsonb := jsonb_build_object('building_name','102','config_json',cfg);
begin
  if (select count(*) from public.daily_reports)<>1 or (select count(*) from public.building_settings)<>1
    or (select count(*) from public.daily_report_sheet_notes)<>1 then raise exception 'scope mismatch'; end if;
  update public.daily_reports set status='open' where project_name='B';
  if found then raise exception 'cross-site edit'; end if;
  delete from public.daily_reports where project_name='B';
  if found then raise exception 'cross-site delete'; end if;
  update public.daily_report_sheet_notes set payload='{}' where project_name='B';
  if found then raise exception 'cross-site notes'; end if;
  begin
    insert into public.daily_reports(project_name,date) values ('B','02');
    raise exception 'cross-site insert';
  exception when insufficient_privilege then null; end;
  begin
    update public.daily_reports set date='03',project_name='B' where project_name='A';
    raise exception 'cross-site move';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_daily_report_with_sheet('B','01','[]','{}');
    raise exception 'cross-site sheet upsert';
  exception when insufficient_privilege then null; end;
  begin
    update public.building_settings set config_json='{}' where project_name='B';
    raise exception 'unvalidated building edit';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_building_setup_v199('B',jsonb_build_array(change));
    raise exception 'cross-site setup';
  exception when raise_exception then
    if sqlerrm <> '이 현장의 골구도를 수정할 권한이 없습니다.' then raise; end if;
  end;
  perform public.save_building_setup_v199('A',jsonb_build_array(change));
  perform public.save_building_setup_v199('A',jsonb_build_array(change || jsonb_build_object('expected_config',cfg)));
  if (select count(*) from public.building_settings)<>2 then raise exception 'setup failed'; end if;
  perform public.save_daily_report_with_sheet('A','02','[]','{}');
  perform public.save_daily_report_with_sheet('A','02','[{}]','{"memo":1}');
  if not exists(select from public.daily_report_sheet_notes where date='02' and payload='{"memo":1}') then
    raise exception 'sheet update failed'; end if;
  update public.daily_reports set status='closed' where date='02';
  if not found then raise exception 'close failed'; end if;
  update public.daily_reports set status='open' where date='02';
  if not found then raise exception 'reopen failed'; end if;
  insert into public.daily_reports(project_name,date,status) values ('A','03','closed'),('A','04','closed')
    on conflict(date,project_name) do update set status=excluded.status;
  delete from public.daily_reports where date='04';
  if not found then raise exception 'own delete failed'; end if;
end $$;

set local qa.actor='00000000-0000-0000-0000-000000000002';
do $$ begin
  if (select count(*) from public.daily_reports)<>4 or (select count(*) from public.building_settings)<>3
    or not exists(select from public.daily_reports where project_name='B' and status='closed') then
    raise exception 'all-site access or isolation failed'; end if;
end $$;
set local qa.actor='00000000-0000-0000-0000-000000000003';
do $$ begin
  if (select count(*) from public.daily_reports)<>3 or exists(select from public.building_settings) then
    raise exception 'view override failed'; end if;
  update public.daily_reports set status='closed';
  if found then raise exception 'read-only user wrote data'; end if;
end $$;
set local qa.actor='00000000-0000-0000-0000-000000000004';
do $$ begin
  if exists(select from public.daily_reports) or exists(select from public.building_settings)
    or exists(select from public.daily_report_sheet_notes) then raise exception 'inactive account'; end if;
end $$;
reset role;
do $$ begin
  if (select prosecdef from pg_proc where oid='public.save_building_setup_v199(text,jsonb)'::regprocedure)
    or has_function_privilege('anon','public.save_building_setup_v199(text,jsonb)','execute')
    or has_function_privilege('anon','site_guard.save_building_setup_v199(text,jsonb)','execute')
    or has_schema_privilege('anon','site_guard','usage') then
    raise exception 'unexpected access to building setup'; end if;
  if has_table_privilege('anon','public.daily_reports','select,insert,update,delete,truncate')
    or has_table_privilege('anon','public.building_settings','select,insert,update,delete,truncate')
    or has_table_privilege('authenticated','public.building_settings','insert,update,delete,truncate')
    or has_table_privilege('authenticated','public.daily_reports','truncate') then
    raise exception 'unexpected table privilege'; end if;
end $$;
rollback;
