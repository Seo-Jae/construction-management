-- Run ONLY on an isolated schema fixture (nullable column replicas, mocked auth.uid
-- reading test.actor, super-admin-only signup and admin checks). No real user data.
begin;
set local plpgsql.check_asserts = on;
set local test.actor = '00000000-0000-0000-0000-000000000001';
insert into public.user_profiles(auth_user_id, role, account_status, organization_type,project_name)
values
  ('00000000-0000-0000-0000-000000000001','최고관리자','active','본사','전체현장'),
  ('00000000-0000-0000-0000-000000000002','관리자','active','본사','본사'),
  ('00000000-0000-0000-0000-000000000003','담당자','pending','현장','옛건설 A'),
  ('00000000-0000-0000-0000-000000000004','담당자','active','현장','옛건설 A');
insert into public.user_access_settings_v2(auth_user_id,access_scope)
values ('00000000-0000-0000-0000-000000000002','selected');
insert into public.user_project_access_v2(auth_user_id,project_name,is_active)
select '00000000-0000-0000-0000-000000000002',name,true from unnest(array['옛건설 A','기존 B']) name;
insert into public.user_permission_overrides_v2(auth_user_id,scope_key,permission_key,effect)
select '00000000-0000-0000-0000-000000000002',name,'labor.cost.view','deny'
from unnest(array['옛건설 A','*']) name;
insert into public.permission_templates(code,is_active) values('site_construction',true);
insert into public.signup_project_requests(applicant,contractor,site,start_date)
values('00000000-0000-0000-0000-000000000003','옛건설','A','2028-02-03');
insert into public.project_registry(project_name) values('기존 B');
insert into public.daily_reports(project_name,workers) values ('옛건설 A','[{"name":"과거직원"}]'),('기존 B','[]');
insert into public.weekly_reports(project_name,status) values ('옛건설 A','completed');
insert into public.unit_progress(project_name,status) values ('옛건설 A','작업완료');
insert into public.labor_project_access(project_name,active) values('노임전용 C',true);
insert into public.weekly_overviews(payload) values('{"director":{"sites":[{"name":"보관전용 D"}]}}');

-- APPLY MIGRATION HERE

do $test$
declare
  saved jsonb;
  fresh text;
  summary jsonb;
  choice jsonb;
  member uuid:='00000000-0000-0000-0000-000000000002';
  applicant_id uuid:='00000000-0000-0000-0000-000000000003';
begin
  assert not has_table_privilege('authenticated','site_guard.project_key_ledger','select');
  assert not has_function_privilege('authenticated','site_guard.allocate_project_key()', 'execute');
  assert (select count(*)=1 from site_guard.project_key_ledger where current_site);
  summary:=workforce_private.directory_with_links('전체현장','cumulative');
  assert summary->'sites'='["기존 B"]'::jsonb;
  begin
    perform workforce_private.attendance_directory('옛건설 A','daily');
    raise exception 'Retired site directory accepted';
  exception when insufficient_privilege then null; end;

  -- A failed creation must not consume a key.
  begin
    perform public.admin_save_project_v1(null,'옛건설 A','[{"building_name":"101","config_json":{"floors":0}}]');
    raise exception 'Bad building unexpectedly saved';
  exception when raise_exception then
    if sqlerrm not like '%최고층%' then raise; end if;
  end;
  saved:=public.admin_save_project_registration_v190(null,'옛건설 A',
    '[{"building_name":"101","config_json":{"floors":3,"unitsPerFloor":2}}]','2027-01-02',null);
  fresh:=saved->>'project_name';
  assert fresh='옛건설 A (재등록 2)';
  assert exists(select 1 from public.building_settings where project_name=fresh);
  assert exists(select 1 from public.project_registry where project_name=fresh and start_date='2027-01-02');
  assert not exists(select from public.daily_reports where project_name=fresh);
  assert not exists(select from public.user_project_access_v2 where project_name=fresh);
  assert not exists(select from public.unit_progress where project_name=fresh);
  assert not exists(select from public.weekly_reports where project_name=fresh);
  assert not exists(select from public.user_permission_overrides_v2 where scope_key=fresh);
  perform public.admin_save_project_registration_v190(fresh,fresh,'[]',null,'2027-12-31');
  assert exists(select from public.project_registry where project_name=fresh and end_date='2027-12-31');
  assert exists(select from public.building_settings where project_name=fresh);
  begin
    perform public.admin_save_project_v1(null,'옛 건설 a','[]');
    raise exception 'Duplicate active name accepted';
  exception when unique_violation then null; end;
  select x into choice from jsonb_array_elements(erp_navigation.preview_members()) x where x->>'id'=member::text;
  assert choice->'project_names'='["기존 B"]'::jsonb;
  assert jsonb_array_length(choice->'permission_overrides')=1;
  perform set_config('test.actor',member::text,true);
  summary:=public.get_my_runtime_access_v2();
  assert summary->'project_names'='["기존 B"]'::jsonb;
  assert summary#>>'{permission_overrides,0,scope_key}'='*';
  assert jsonb_array_length(summary->'permission_overrides')=1;
  begin
    perform public.admin_save_project_v1(null,'무단 개설','[]');
    raise exception 'Unexpected access';
  exception when raise_exception then if sqlerrm not like '%최고관리자%' then raise; end if; end;
  perform set_config('test.actor','00000000-0000-0000-0000-000000000004',true);
  assert public.get_my_runtime_access_v2()->'project_names'='[]'::jsonb;
  perform set_config('test.actor','00000000-0000-0000-0000-000000000001',true);
  perform public.admin_delete_project_v1(fresh);
  fresh:=public.review_signup(applicant_id,'create',null);
  assert fresh='옛건설 A (재등록 3)';
  assert exists(select from public.signup_project_owners o where o.project_name=fresh and o.applicant=applicant_id);
  assert exists(select from public.project_registry where project_name=fresh and start_date='2028-02-03');
  assert exists(select from public.user_project_access_v2 where auth_user_id=applicant_id and project_name=fresh);
  assert not exists(select from public.user_project_access_v2 where auth_user_id=member and project_name=fresh);
  assert (select count(*)=1 from public.weekly_reports where project_name='옛건설 A' and status='completed');
  assert (select count(*)=1 from public.unit_progress where project_name='옛건설 A' and status='작업완료');
  assert (select count(*)=1 from public.daily_reports where project_name='옛건설 A' and workers->0->>'name'='과거직원');
  assert public.admin_save_project_v1(null,'노임전용 C','[]')->>'project_name'='노임전용 C (재등록 2)';
  assert public.admin_save_project_v1(null,'보관전용 D','[]')->>'project_name'='보관전용 D (재등록 2)';
  assert public.admin_save_project_v1(null,'신규 E','[]')->>'project_name'='신규 E';
  perform public.admin_delete_project_v1('신규 E');
  assert public.admin_save_project_v1(null,'신규 E','[]')->>'project_name'='신규 E (재등록 2)';
  update public.daily_reports set project_name='옛건설 A' where project_name='기존 B';
  summary:=workforce_private.directory_with_links('전체현장','cumulative');
  assert summary->'sites'='[]'::jsonb and summary->'records'='[]'::jsonb;
  update public.daily_reports set project_name='기존 B' where workers='[]'::jsonb;
end $test$;
rollback;
