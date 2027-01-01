-- Test identities, findings and assignments only exist in a rollback subtransaction.
do $test$
declare
  su uuid:=gen_random_uuid(); field_id uuid:=gen_random_uuid(); hq uuid:=gen_random_uuid();
  staff uuid:=gen_random_uuid(); person uuid; a text:='안전검증 A'||left(su::text,8);
  b text:='안전검증 B'||left(su::text,8); finding uuid; payload jsonb; snapshot jsonb;
begin
  begin
    insert into public.project_registry(project_name) values (a),(b);
    foreach person in array array[su,field_id,hq,staff] loop
      insert into auth.users(id,email,created_at,updated_at,raw_user_meta_data)
      values(person,person::text||'@example.invalid',now(),now(),jsonb_build_object(
        'manager_name','검증','position_title','안전','requested_project_name',case when person in (su,hq) then '본사' else a end,
        'registration_kind',case when person in (su,hq) then 'hq' else 'existing' end,
        'organization_type',case when person in (su,hq) then '본사' else '현장' end,
        'requested_area',case when person in (hq,field_id) then 'safety' else 'construction' end));
    end loop;
    update public.user_profiles set role='최고관리자',account_status='active' where auth_user_id=su;
    perform set_config('request.jwt.claim.sub',field_id::text,true);
    if public.get_safety_workspace(current_date)->'sites'<>'[]' then raise exception 'before approval'; end if;
    perform set_config('request.jwt.claim.sub',su::text,true);
    if not (public.signup_review_list()->'pending' @> jsonb_build_array(jsonb_build_object('id',field_id,'area','safety'))) then raise exception 'review label'; end if;
    begin perform public.approve_safety_signup(staff,array[a]); raise exception 'construction crossover';
      exception when raise_exception then if sqlerrm='construction crossover' then raise; end if; end;
    begin perform public.approve_safety_signup(hq,array[a,'미등록'||a]); raise exception 'partial assignment';
      exception when insufficient_privilege then null; end;
    if public.approve_safety_signup(hq,array[a,b,b])<>2 then raise exception 'multi assignment count'; end if;
    perform public.review_signup(field_id,'assign',a);
    perform public.review_signup(staff,'assign',a);
    if (select count(*) from public.user_profiles where auth_user_id in (field_id,hq)
      and role='안전관리자' and organization_type='본사' and safety_only)<>2 then raise exception 'single role'; end if;
    perform set_config('request.jwt.claim.sub',staff::text,true);
    if public.get_safety_workspace(current_date)->'sites'<>'[]' or public.get_my_runtime_access_v2()->>'permission_template_code'<>'site_construction' then raise exception 'construction'; end if;
    perform set_config('request.jwt.claim.sub',field_id::text,true);
    if public.get_safety_workspace(current_date)->'sites'<>jsonb_build_array(a) or public.progress_user_can_access_project(a)
      or public.labor_permission_allowed_v52_33(field_id,'construction.daily_report.edit',a)
      or public.get_my_runtime_access_v2()->'template_permissions'<>'[]'
      or public.get_my_runtime_access_v2()->>'permission_template_code' is distinct from 'hq_safety_portal'
      or public.get_my_runtime_access_v2()->>'access_scope' is distinct from 'selected'
      or public.get_my_runtime_access_v2()->'project_names' is distinct from jsonb_build_array(a)
      then raise exception 'safety grant'; end if;
    payload:=jsonb_build_object('name','검증','by','담당','place','구역','need','확인','deadline',current_date);
    begin perform public.save_safety_finding(b,payload); raise exception 'unauthorized create'; exception when insufficient_privilege then null; end;
    finding:=public.save_safety_finding(a,payload);
    perform set_config('request.jwt.claim.sub',hq::text,true);
    snapshot:=public.get_safety_workspace(current_date);
    if jsonb_array_length(snapshot->'sites')<>2 or jsonb_array_length(snapshot->'issues')<>1 or public.progress_user_can_access_project(a)
      or public.get_my_runtime_access_v2()->>'permission_template_code' is distinct from 'hq_safety_portal'
      or jsonb_array_length(public.get_my_runtime_access_v2()->'project_names') is distinct from 2
      then raise exception 'multi'; end if;
    perform public.save_safety_finding(a,jsonb_build_object('id',finding,'revision',1,'state','조치 완료','result','확인 완료'));
    begin perform public.save_safety_finding(a,jsonb_build_object('id',finding,'revision',1,'state','조치 중','result','중복')); raise exception 'stale write'; exception when serialization_failure then null; end;
    perform set_config('request.jwt.claim.sub',su::text,true);
    -- These saves normally use separate transactions. Reset the transaction-local
    -- coalescing key and count the notifications from each simulated call.
    perform set_config('site_guard.safety_notified','',true);
    perform public.admin_update_safety_manager_access_v52_14_9(hq,'안전관리자','안전','본사','safety','hq_safety_portal','selected',array[b],
      jsonb_build_array(jsonb_build_object('project_name',b)),'[]','[]','active');
    perform set_config('request.jwt.claim.sub',hq::text,true);
    if public.get_safety_workspace(current_date)->'sites'<>jsonb_build_array(b) or public.get_safety_workspace(current_date)->'issues'<>'[]'
      or public.get_my_runtime_access_v2()->>'permission_template_code' is distinct from 'hq_safety_portal' then raise exception 'one assigned'; end if;
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform set_config('site_guard.safety_notified','',true);
    perform public.admin_update_safety_manager_access_v52_14_9(hq,'안전관리자','안전','본사','safety','hq_safety_portal','selected',array[a,b],
      jsonb_build_array(jsonb_build_object('project_name',a),jsonb_build_object('project_name',b)),'[]','[]','active');
    perform set_config('request.jwt.claim.sub',hq::text,true);
    if jsonb_array_length(public.get_safety_workspace(current_date)->'sites')<>2 then raise exception 'two restored'; end if;
    perform set_config('realtime.topic','safety-assignments:'||hq::text,true);
    set local role authenticated;
    if (select count(*) from realtime.messages m where topic=realtime.topic() and private
      and event='refresh' and m.payload-'id'='{}'::jsonb)<>3 then raise exception 'private assignment signals'; end if;
    perform set_config('request.jwt.claim.sub',staff::text,true);
    if exists(select 1 from realtime.messages where topic=realtime.topic()) then raise exception 'cross-account broadcast'; end if;
    reset role;
    perform set_config('request.jwt.claim.sub',hq::text,true);
    update public.user_project_access_v2 set access_end_date=current_date-1 where auth_user_id=hq and project_name=a;
    if public.get_safety_workspace(current_date)->'sites'<>jsonb_build_array(b) or public.get_safety_workspace(current_date)->'issues'<>'[]' then raise exception 'expiry'; end if;
    update public.user_profiles set account_status='disabled' where auth_user_id=hq;
    if public.get_safety_workspace(current_date)->'sites'<>'[]' then raise exception 'disabled'; end if;
    raise exception using errcode='ZZ123',message='rollback fixtures';
  exception when sqlstate 'ZZ123' then null; end;
  if exists(select from auth.users where id in(su,field_id,hq,staff)) then raise exception 'fixture cleanup'; end if;
end $test$;
