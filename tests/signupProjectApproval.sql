-- Run as a database test with auth triggers enabled. All fixtures roll back on success or failure.
do $test$
declare
  su uuid:=gen_random_uuid(); adm uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid();
  another uuid:=gen_random_uuid(); person uuid; site text:='검증 '||left(worker::text,16);
  req jsonb:=jsonb_build_object('registration_kind','new','organization_type','현장',
    'requested_project_name',site,'contractor','검증','site',split_part(site,' ',2),
    'manager_name','임시검증','position_title','담당');
begin
  begin
    foreach person in array array[su,adm,worker,another] loop
      insert into auth.users(id,email,created_at,updated_at,raw_user_meta_data)
      values(person,person::text||'@example.invalid',now(),now(),
        case when person in (worker,another) then req else jsonb_build_object('organization_type','본사','requested_project_name','본사','manager_name','검증','position_title','관리') end);
    end loop;
    update public.user_profiles set role=case when auth_user_id=su then '최고관리자' else '관리자' end,
      account_status='active' where auth_user_id in (su,adm);
    if exists(select from public.project_registry where project_name=site) then raise exception 'premature project'; end if;
    perform set_config('request.jwt.claim.sub',adm::text,true);
    if public.can_review_signup() then raise exception 'early access'; end if;
    begin
      perform public.review_signup(worker,'create');
      raise exception 'unapproved reviewer';
    exception when raise_exception then if sqlerrm not like '회원가입 승인 권한%' then raise; end if; end;
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform public.set_signup_reviewer(adm,true);
    perform set_config('request.jwt.claim.sub',adm::text,true);
    if not exists(select from jsonb_array_elements(public.signup_review_list()->'pending') a where a->>'id'=worker::text and a->>'site' is not null)
      then raise exception 'missing pending application'; end if;
    begin
      perform public.set_signup_reviewer(adm,false);
      raise exception 'redelegation';
    exception when raise_exception then if sqlerrm not like '최고관리자만%' then raise; end if; end;
    perform public.review_signup(worker,'create');
    begin
      perform public.review_signup(another,'create');
      raise exception 'duplicate';
    exception when raise_exception then if sqlerrm not like '이미 등록된 현장%' then raise; end if; end;
    begin
      perform public.review_signup(worker,'reject');
      raise exception 'double decision';
    exception when raise_exception then if sqlerrm not like '신규 가입 대기%' then raise; end if; end;
    if not exists(select from public.user_profiles where auth_user_id=worker and role='담당자' and account_status='active' and project_names=array[site])
      then raise exception 'staff access'; end if;
    if not exists(select from public.project_registry where project_name=site and start_date is null and end_date is null)
      then raise exception 'dates'; end if;
    perform set_config('request.jwt.claim.sub',another::text,true);
    if public.my_signup_project(site) is not null then raise exception 'other user access'; end if;
    begin
      perform public.set_signup_project_dates(site,'2027-01-10',null,null,null);
      raise exception 'other user date edit';
    exception when raise_exception then if sqlerrm not like '이 현장의 공사기간%' then raise; end if; end;
    perform set_config('request.jwt.claim.sub',worker::text,true);
    if public.my_signup_project(site)->>'configured' is distinct from 'false' then raise exception 'empty setup unavailable'; end if;
    perform public.save_building_setup_v199(site,'[{"building_name":"101동","config_json":{"floors":5,"unitsPerFloor":2,"unitTypes":{"1":"84A","2":"84B"},"floorUnitTypes":{},"linePilotiFloors":{"1":[1],"2":[1]},"exceptions":{"1":{"units":[]}},"initialSetupDraft":{"lines":[{"floors":"5","type":"84A","piloti":"1","specialFloors":[]},{"floors":"5","type":"84B","piloti":"1","specialFloors":[]}]}}}]'::jsonb);
    if public.my_signup_project(site)->>'configured' is distinct from 'true' then raise exception 'missing setup'; end if;
    perform public.set_signup_project_dates(site,'2027-01-10',null,null,null);
    begin
      perform public.set_signup_project_dates(site,'2027-01-10','2027-01-01','2027-01-10',null);
      raise exception 'invalid range';
    exception when raise_exception then if sqlerrm not like '종료일은%' then raise; end if; end;
    perform public.set_signup_project_dates(site,'2027-01-10','2027-06-10','2027-01-10',null);
    if public.my_signup_project(site)->>'end' is distinct from '2027-06-10' then raise exception 'end date not saved'; end if;
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform public.set_signup_reviewer(adm,false);
    perform public.review_signup(another,'assign',site);
    perform set_config('request.jwt.claim.sub',another::text,true);
    if public.my_signup_project(site) is not null then raise exception 'unexpected owner'; end if;
    perform set_config('request.jwt.claim.sub',adm::text,true);
    if public.can_review_signup() then raise exception 'revoke failed'; end if;
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform public.set_signup_reviewer(adm,true);
    update public.user_profiles set role='담당자' where auth_user_id=adm;
    update public.user_profiles set role='관리자' where auth_user_id=adm;
    perform set_config('request.jwt.claim.sub',adm::text,true);
    if public.can_review_signup() then raise exception 'role change retained delegation'; end if;
    raise exception using errcode='ZZ123',message='rollback fixtures';
  exception when sqlstate 'ZZ123' then null; end;
  if exists(select from auth.users where id in(su,adm,worker,another)) or exists(select from public.project_registry where project_name=site)
    then raise exception 'fixture cleanup failed'; end if;
end $test$;
