-- No existing account or project is used. All fixture changes are rolled back.
do $test$
declare
  su uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid(); delegate_id uuid:=gen_random_uuid();
  addr text:=worker::text||'@example.invalid'; site text:='검증 '||left(worker::text,16);
begin
  begin
    insert into auth.users(id,email,created_at,updated_at,raw_user_meta_data)
    select id,id::text||'@example.invalid',now(),now(),
      jsonb_build_object('organization_type','본사','requested_project_name','본사','manager_name','검증','position_title','관리')
      from unnest(array[su,delegate_id]) as u(id);
    update public.user_profiles set role=case when auth_user_id=su then '최고관리자' else '관리자' end,
      account_status='active' where auth_user_id in (su,delegate_id);
    insert into auth.users(id,email,created_at,updated_at,raw_user_meta_data) values(worker,addr,now(),now(),
      jsonb_build_object('registration_kind','new','organization_type','현장',
        'requested_project_name',site,'contractor','검증','site',split_part(site,' ',2),
        'manager_name','임시검증','position_title','담당'));
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform public.set_signup_reviewer(delegate_id,true);
    perform public.review_signup(worker,'create');
    if not exists(select from public.signup_project_requests where applicant=worker)
      or not exists(select from public.signup_project_owners where applicant=worker and project_name=site)
      then raise exception 'fixture links missing'; end if;
    perform set_config('request.jwt.claim.sub',delegate_id::text,true);
    begin
      perform public.admin_delete_user_account(worker,addr);
      raise exception 'delegated delegate_id deleted user';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',su::text,true);
    begin
      perform public.admin_delete_user_account(worker,'wrong@example.invalid');
      raise exception 'wrong address accepted';
    exception when raise_exception then if sqlerrm not like '삭제 확인 이메일%' then raise; end if; end;
    perform public.admin_delete_user_account(worker,addr);
    if exists(select from auth.users where id=worker) or exists(select from public.user_profiles where auth_user_id=worker)
      or exists(select from public.signup_project_requests where applicant=worker)
      or exists(select from public.signup_project_owners where applicant=worker)
      or not exists(select from public.project_registry where project_name=site)
      or not exists(select from public.deleted_user_account_audit where target_user_id=worker and deleted_by=su)
      then raise exception 'deletion, project or audit check failed'; end if;
    perform public.admin_delete_user_account(delegate_id,delegate_id::text||'@example.invalid');
    if exists(select from public.signup_review_delegates where reviewer=delegate_id) then raise exception 'delegate not removed'; end if;
    raise exception using errcode='ZZ123',message='rollback fixtures';
  exception when sqlstate 'ZZ123' then null; end;
  if exists(select from auth.users where id in(su,delegate_id,worker)) or exists(select from public.project_registry where project_name=site)
    then raise exception 'fixture cleanup failed'; end if;
end $test$;
