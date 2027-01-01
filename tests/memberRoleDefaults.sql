-- Only synthetic members are written. Changes are rolled back even on a passing run.
do $test$
declare
  su uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid();
  other uuid; fixture uuid; site text:='기본권한 '||left(worker::text,12);
  cfg jsonb; rev int; next_rev int; test_id uuid; old_rules jsonb; new_rules jsonb;
  excluded text[]:=array['1@1.com','2@2.com','3@3.com','admin@test.com'];
begin
  begin
    foreach fixture in array array[su,worker,peer] loop
      insert into auth.users(id,email,created_at,updated_at,raw_user_meta_data)
        values(fixture,fixture::text||'@example.invalid',now(),now(),
          jsonb_build_object('manager_name','검증회원','position_title','담당','organization_type','현장',
            'requested_project_name',site,'registration_kind','new','contractor','기본권한','site',split_part(site,' ',2)));
    end loop;
    update public.user_profiles set account_status='active',role='최고관리자',project_names=array['전체현장'] where auth_user_id=su;
    perform set_config('request.jwt.claim.sub',su::text,true);
    set local role authenticated;
    cfg:=public.admin_get_access_catalog_v2();
    old_rules:=cfg#>'{role_defaults,담당자,rules}';
    rev:=(cfg#>>'{role_defaults,담당자,revision}')::int;
    if old_rules is null or cfg#>'{role_defaults,관리자,rules}' is null then raise exception 'missing default'; end if;
    if has_table_privilege('authenticated','site_guard.construction_role_defaults','UPDATE') or
      has_function_privilege('anon','public.save_construction_role_default_v1(text,jsonb,integer)','execute') then
      raise exception 'public access to defaults'; end if;
    begin
      perform public.save_construction_role_default_v1('담당자','{"labor.statement.close":"allow"}',rev);
      raise exception 'month close';
    exception when raise_exception then if sqlerrm not like '일반 메뉴%' then raise; end if; end;
    begin
      perform public.save_construction_role_default_v1('담당자','{"project:other":"allow"}',rev);
      raise exception 'project override';
    exception when raise_exception then if sqlerrm not like '일반 메뉴%' then raise; end if; end;
    perform public.review_signup(worker,'create');
    new_rules:=old_rules || jsonb_build_object('claim.statement.view',case when old_rules->>'claim.statement.view'='allow' then 'deny' else 'allow' end);
    next_rev:=public.save_construction_role_default_v1('담당자',new_rules,rev);
    if next_rev<>rev+1 then raise exception 'wrong version'; end if;
    begin
      perform public.save_construction_role_default_v1('담당자',old_rules,rev);
      raise exception 'stale version';
    exception when raise_exception then if sqlerrm not like '다른 창에서%' then raise; end if; end;
    perform public.review_signup(peer,'assign',site);
    reset role;
    foreach fixture in array array[worker,peer] loop
      if (select coalesce(jsonb_object_agg(permission_key,effect),'{}') from public.user_permission_overrides_v2
           where auth_user_id=fixture and scope_key='*') is distinct from (case when fixture=worker then old_rules else new_rules end)
        or (select array_agg(project_name) from public.user_project_access_v2 where auth_user_id=fixture) is distinct from array[site]
      then raise exception 'changed membership or grants'; end if;
    end loop;
    perform set_config('request.jwt.claim.sub',worker::text,true);
    set local role authenticated;
    begin
      perform public.save_construction_role_default_v1('관리자','{}',1);
      raise exception 'not administrator';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claim.sub',su::text,true);
    foreach other in array array[worker,peer] loop
      if not exists(select from public.list_report_approval_candidates() where user_id=other)
        then raise exception 'staff hidden'; end if;
    end loop;
    -- A reserved address must be invisible even if a legacy directory entry exists.
    insert into public.approval_approvers(full_name,position,email,approval_order,active)
      values('제외 검증','검증','  ADMIN@test.com  ',9712,true),
            ('정상 검증','검증',worker::text||'@example.invalid',9713,true);
    if exists(select from public.designated_report_approvers_v1(site,'proposal') where approval_order=9712)
      or exists(select from public.expense_reviewers_v1(site) where approval_order=9712)
      or not exists(select from public.designated_report_approvers_v1(site,'proposal') where user_id=worker)
      or not exists(select from public.expense_reviewers_v1(site) where user_id=worker)
      then raise exception 'ranked candidates'; end if;
    for test_id in select auth_user_id from public.user_profiles where lower(trim(email))=any(excluded) loop
      if not ((cfg->'excluded_reviewers') ? test_id::text)
        or exists(select from public.list_report_approval_candidates() where user_id=test_id)
        or exists(select from public.labor_approval_candidates_v1(site) where user_id=test_id)
        or exists(select from statement_board.candidates(site) where user_id=test_id)
        or approval_preferences.valid_line(site,'proposal',array[test_id]) is true
        or approval_preferences.valid_line(site,'expense',array[test_id]) is true
        then raise exception 'test user in common choices'; end if;
      begin
        perform public.create_report_document_and_submit(null,'weekly','검증',worker::text,site,'{}',array[test_id]);
        raise exception 'stale submission';
      exception when raise_exception then if sqlerrm not like '지정할 수 없는 결재자%' then raise; end if; end;
    end loop;
    if not site_guard.excluded_reviewer('  Admin@Test.Com  ') or site_guard.excluded_reviewer('different@test.com') then
      raise exception 'email matching'; end if;
    raise exception using errcode='ZZ123',message='rollback fixtures';
  exception when sqlstate 'ZZ123' then null; end;
  if exists(select from auth.users where id in(su,worker,peer)) then raise exception 'test cleanup'; end if;
end $test$;
