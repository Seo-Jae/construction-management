-- Run only in a disposable, empty PostgreSQL database using psql -v ON_ERROR_STOP=1.
create role anon;
create role authenticated;
create schema auth;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('qa.actor', true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create table public.user_profiles(auth_user_id uuid primary key, manager_name text, role text, account_status text);
insert into public.user_profiles values
  (md5('1')::uuid,'현장작성자','담당자','active'), (md5('2')::uuid,'일반관리','관리자','active'),
  (md5('3')::uuid,'최고관리','최고관리자','active'), (md5('4')::uuid,'퇴사자','관리자','disabled'),
  (md5('5')::uuid,'안전관리','안전관리자','active');
create function public.is_active_super_admin() returns boolean language sql stable security definer as $$
  select exists (select from public.user_profiles where auth_user_id=auth.uid() and role='최고관리자' and account_status='active')
$$;
create schema site_guard;
grant usage on schema site_guard to authenticated;
create function site_guard.projects_for(text) returns setof text language sql stable as $$
  select unnest(case when public.is_active_super_admin() then array['A','B'] else array['A'] end)
$$;
create function public.report_user_can_access_project(text) returns boolean language sql as $$ select true $$;
create function public.dashboard_permission_effective_v52_13(text,text) returns boolean language sql as $$ select true $$;
create table public.daily_reports(project_name text, date text, workers jsonb, author_email text,
  tasks jsonb, today_task text, tomorrow_task text, status text, primary key(date,project_name));
grant select, insert, update, delete on public.daily_reports to authenticated;
\ir ../supabase/migrations/20261229014214_daily_report_sheet_notes.sql
insert into public.daily_reports(project_name,date,status,workers) values
  ('A','26.12.28','open','[{"id":"old","name":"기존","job":"기타"}]');
\ir ../supabase/migrations/20261229081110_daily_report_change_history.sql
do $$begin
  assert not exists (select from daily_report_history), 'no fabricated history';
  assert not has_table_privilege('authenticated','daily_report_history','INSERT,UPDATE,DELETE');
  assert not has_function_privilege('authenticated','site_guard.capture_daily_history()','execute');
  assert not has_column_privilege('authenticated','daily_report_history','actor_id','select');
  assert not has_any_column_privilege('anon','daily_report_history','select');
end$$;

begin;
set role authenticated;
select set_config('qa.actor',md5('1'),false);
select save_daily_report_with_sheet('A','26.12.29',
  '[{"id":1,"name":"가상","job":"직영","process":"현장작업","private":"omit"}]',
  '{"remarks":[[1,"비고1"]]}');
do $$begin assert not exists(select id from daily_report_history), 'staff must not see history'; end$$;
commit;

begin;
select save_daily_report_with_sheet('A','26.12.29',
  '[{"id":1,"name":"가상","job":"직영","process":"단열","day":0.5}]',
  '{"remarks":[[1,"비고2"]]}');
commit;
begin;
select save_daily_report_with_sheet('A','26.12.29',
  '[{"id":1,"name":"가상","job":"직영","process":"단열","day":0.5}]',
  '{"remarks":[[1,"비고3"]]}');
commit;
begin;
update daily_reports set author_email='ignored',workers=jsonb_set(workers,'{0,manualProcess}','true')
where date='26.12.29';
update daily_reports set status='closed' where date='26.12.28';
commit;
begin;
update daily_reports set status='closed' where date='26.12.29';
rollback;
begin;
select set_config('qa.actor',md5('2'),false);
do $$begin
  assert (select array_agg(action order by id) from daily_report_history where project_name='A' and date='26.12.29')
    = array['최초 등록','명단 수정','비고 수정'], 'coalesce, unchanged saves, rollback';
  assert exists(select id from daily_report_history where actor_name='현장작성자' and actor_role='담당자'
    and action='최초 등록' and before_state is null and after_count=1 and after_state#>>'{sheet,remarks,0,1}'='비고1'
    and not (after_state#>'{workers,0}' ? 'private'));
  assert exists(select id from daily_report_history where action='명단 수정' and before_state#>>'{workers,0,process}'='현장작업'
    and after_state#>>'{workers,0,day}'='0.5' and before_state#>>'{sheet,remarks,0,1}'='비고1'
    and after_state#>>'{sheet,remarks,0,1}'='비고2');
  assert exists(select id from daily_report_history where action='마감' and before_state#>>'{workers,0,name}'='기존');
end$$;
update daily_reports set status='open' where date='26.12.28';
commit;
begin;
update daily_reports set status='closed',today_task='작업없음',workers='[]' where date='26.12.28';
commit;
begin;
select set_config('qa.actor',md5('3'),false);
insert into daily_reports(project_name,date,status,workers) values
  ('B','26.12.29','closed','[]'),('B','26.12.28','closed','[]');
do $$begin
  assert (select count(id)=2 from daily_report_history where project_name='B' and action='등록·마감');
  assert (select array_agg(action order by id) from daily_report_history where date='26.12.28' and project_name='A')
    = array['마감','마감 취소','작업 없음'];
end$$;
commit;
begin;
select set_config('qa.actor',md5('2'),false);
do $$begin
  assert not exists(select id from daily_report_history where project_name='B'), 'unassigned site';
end$$;
delete from daily_reports where date='26.12.29' and project_name='A';
do $$begin
  assert exists(select id from daily_report_history where action='삭제' and before_state#>>'{sheet,remarks,0,1}'='비고3'
    and after_state is null), 'retain notes when parent is removed';
end$$;
select set_config('qa.actor',md5('4'),false);
do $$begin assert not exists(select id from daily_report_history), 'disabled admin'; end$$;
select set_config('qa.actor',md5('5'),false);
do $$begin assert not exists(select id from daily_report_history), 'safety role'; end$$;
commit;
-- A move across sites must not expose either site's roster to the other.
begin;
select set_config('qa.actor',md5('3'),false);
update daily_reports set project_name='B', date='26.12.27',
  workers=(select jsonb_agg(jsonb_build_object('id',num,'workbookWorkerId','ref-' || num,'job','CRC') order by num)
    from generate_series(1,520) as x(num))
  where project_name='A' and date='26.12.28';
do $$begin
  assert exists(select id from daily_report_history where project_name='B' and date='26.12.27'
    and before_state is null and after_count=520 and after_state#>>'{workers,519,workerRef}'='ref-520');
end$$;
select set_config('qa.actor',md5('2'),false);
do $$begin
  assert exists(select id from daily_report_history where project_name='A' and date='26.12.28'
    and action='삭제' and after_state is null);
  assert not exists(select id from daily_report_history where project_name='B' or after_count=520);
end$$;
rollback;
reset role;
