-- Run after the task-count migration. Use a session-only copy with synthetic source rows.
begin;
create temporary table test_contracts(project_name text,contract_month date, worker_id int, status text);
create temporary table test_workers(id int, name text);
create temporary table test_reports(project_name text,date text, workers jsonb);
insert into test_workers values (1, '완료자'), (2, '제외자'), (3, '미입력'), (4, '다른 현장');
insert into test_contracts values
('test-site', '2026-12-01', 1, 'manager_confirmed'),
('test-site', '2026-12-01', 2, 'excluded'),
('test-site', '2026-12-01', 3, 'required'),
('다른 현장', '2026-12-01', 4, 'required'),
('test-site', '2026-11-01', 4, 'required');
insert into test_reports values
('test-site','26.12.17','[{"name":"신 규"},{"name":"완료자"},{"name":"제외자"},{"name":"미입력"}]'),
('test-site','2026-12-18','[{"name":"신규","job":"다른 직종"},{"name":""}]'),
('test-site','2026.12.19','[{"name":"추가자"}]'),
('test-site','26-12-20','[{"name":"추가자2"}]'),
('test-site','26.12.22','{}'),
('다른 현장','26.12.18','[{"name":"다른 현장"}]'),
('test-site','26.11.17','[{"name":"이전 월"}]');

do $test$
declare
  definition text := pg_get_functiondef('public.staff_contract_task_count(text,text)'::regprocedure);
begin
  if has_function_privilege('anon','public.staff_contract_task_count(text,text)','EXECUTE') then
    raise exception 'Anonymous access to contract counts';
  end if;
  definition := replace(definition, 'public.staff_contract_task_count(', 'pg_temp.staff_contract_task_count(');
  definition := replace(definition, 'public.daily_reports', 'pg_temp.test_reports');
  definition := replace(definition, 'public.labor_contract_requirements', 'pg_temp.test_contracts');
  definition := replace(definition, 'public.labor_workers', 'pg_temp.test_workers');
  execute definition;
  perform set_config('request.jwt.claim.sub',
    (select auth_user_id::text from public.user_profiles where role='최고관리자' and account_status='active' limit 1), true);
  if pg_temp.staff_contract_task_count('test-site','2026-12') is distinct from 4 then
    raise exception 'Expected one open contract and three distinct unregistered workers';
  end if;
  if pg_temp.staff_contract_task_count('test-site','2027-01') is distinct from 0 then
    raise exception 'Wrong project or month';
  end if;
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  begin
    perform pg_temp.staff_contract_task_count('test-site','2026-12');
    raise exception 'Unknown user should not have access';
  exception when insufficient_privilege then null;
  end;
end
$test$;
rollback;
