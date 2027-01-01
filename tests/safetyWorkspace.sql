-- Test identities, findings and assignments only exist in a rollback subtransaction.
do $test$
declare
  su uuid:=gen_random_uuid(); field_id uuid:=gen_random_uuid(); hq uuid:=gen_random_uuid();
  staff uuid:=gen_random_uuid(); person uuid; a text:='안전검증 A'||left(su::text,8);
  b text:='안전검증 B'||left(su::text,8); finding uuid; payload jsonb; snapshot jsonb;
  today date:=(now() at time zone 'Asia/Seoul')::date;
  first_file text; second_file text; self_id uuid; req jsonb;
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
    begin perform public.approve_safety_signup(staff,array['전체현장']); raise exception 'construction crossover';
      exception when raise_exception then if sqlerrm='construction crossover' then raise; end if; end;
    begin perform public.approve_safety_signup(hq,array[a,'미등록'||a]); raise exception 'partial assignment';
      exception when insufficient_privilege then null; end;
    if public.approve_safety_signup(hq,array['전체현장'])<>(select count(*) from public.project_registry) then raise exception 'safety site count'; end if;
    perform public.review_signup(field_id,'assign','전체현장');
    perform public.review_signup(staff,'assign',a);
    if (select count(*) from public.user_profiles where auth_user_id in (field_id,hq)
      and role='안전관리자' and organization_type='본사' and safety_only)<>2 then raise exception 'single role'; end if;
    insert into public.project_registry(project_name) values (b||'C');
    payload:=jsonb_build_object('name','검증','by','담당','place','구역','need','확인','deadline',current_date);
    perform set_config('request.jwt.claim.sub',hq::text,true);
    set local role authenticated;
    snapshot:=public.get_safety_workspace(current_date);
    if not (snapshot->'sites' @> jsonb_build_array(a,b,b||'C')) or public.progress_user_can_access_project(a)
      or public.labor_permission_allowed_v52_33(hq,'construction.daily_report.edit',a)
      or public.labor_has_access(a) or public.labor_user_can_access_project(a)
      or public.get_my_runtime_access_v2()->'template_permissions'<>'[]'
      or public.get_my_runtime_access_v2()->'project_names'<>'[]' then raise exception 'safety perimeter'; end if;
    if exists(select from public.daily_reports) or exists(select from public.unit_progress)
      or exists(select from public.building_settings) or exists(select from public.report_documents)
      then raise exception 'construction visibility'; end if;
    begin
      if exists(select from public.labor_workers) then raise exception 'worker visibility'; end if;
    exception when insufficient_privilege then null; end;
    begin
      update public.unit_progress set project_name=a where project_name=a;
      if found then raise exception 'safety construction update'; end if;
    exception when insufficient_privilege then null; end;
    finding:=public.save_safety_finding(a,payload);
    perform public.save_safety_finding(b,payload);
    perform public.save_safety_finding(b||'C',payload);
    perform set_config('request.jwt.claim.sub',staff::text,true);
    snapshot:=public.get_safety_workspace(current_date);
    if snapshot->'sites'<>jsonb_build_array(a) or jsonb_array_length(snapshot->'issues')<>1
      or public.get_my_runtime_access_v2()->>'permission_template_code'<>'site_construction'
      or not public.progress_user_can_access_project(a) then raise exception 'field restriction'; end if;
    self_id:=public.save_safety_finding(a,payload||jsonb_build_object('state','조치 완료','result','현장 즉시 조치'));
    if not exists(select from jsonb_array_elements(public.get_safety_workspace(today)->'issues') i
        where i->>'id'=self_id::text and i->>'result'='현장 즉시 조치' and i->>'state'='조치 완료') then raise exception 'self inspection'; end if;
    perform public.save_safety_finding(a,payload);
    if snapshot->'reports'<>'[]' or snapshot->'workers'<>'[]' then raise exception 'attendance exposed'; end if;
    begin perform public.safety_assessment_v1(b,'cycle',jsonb_build_object('start',today,'days',7)); raise exception 'other site policy';
      exception when insufficient_privilege then null; end;
    perform public.safety_assessment_v1(a,'cycle',jsonb_build_object('start',today-15,'days',7));
    begin perform public.safety_assessment_v1(a,'cycle',jsonb_build_object('start',today,'days',14)); raise exception 'lost update';
      exception when serialization_failure then null; end;
    req:=jsonb_build_object('name','최초.pdf','size',124,'kind','initial','date',today);
    first_file:=public.safety_assessment_v1(a,'prepare',req)->>'key';
    if not site_guard.assessment_file_access(first_file,'upload') then raise exception 'own upload'; end if;
    begin perform public.safety_assessment_v1(a,'publish',jsonb_build_object('key',first_file)); raise exception 'phantom document';
      exception when raise_exception then if sqlerrm not like '파일 전송%' then raise; end if; end;
    req:=req||jsonb_build_object('kind','recurring','start',today-1,'end',today+5);
    second_file:=public.safety_assessment_v1(a,'prepare',req)->>'key';
    begin perform public.safety_assessment_v1(a,'prepare',req||jsonb_build_object('end',today)); raise exception 'wrong period';
      exception when serialization_failure then null; end;
    if jsonb_array_length(public.get_safety_workspace(today)->'assessments')<>0 then raise exception 'pending counted'; end if;
    perform set_config('request.jwt.claim.sub',hq::text,true);
    if site_guard.assessment_file_access(first_file,'read') then raise exception 'pending visible'; end if;
    perform public.safety_assessment_v1(b,'cycle',jsonb_build_object('start',today-14,'days',14));
    perform public.safety_assessment_v1(b,'prepare',req||jsonb_build_object('start',today,'end',today+13));
    reset role;
    -- Emulate completed files only in the rollback fixture, never write to storage.objects.
    update site_guard.assessment_uploads set submitted=now() where object_key in (first_file,second_file);
    set local role authenticated;
    if site_guard.assessment_file_access(first_file,'cancel') or not site_guard.assessment_file_access(first_file,'read')
      then raise exception 'file access'; end if;
    perform set_config('request.jwt.claim.sub',staff::text,true);
    snapshot:=public.get_safety_workspace(today);
    if jsonb_array_length(snapshot->'plans')<>1 or jsonb_array_length(snapshot->'assessments')<>2 then raise exception 'scope'; end if;
    begin perform public.safety_assessment_v1(a,'prepare',req); raise exception 'duplicate period'; exception when unique_violation then null; end;
    begin perform public.safety_assessment_v1(a,'prepare',req||'{"kind":"initial"}'::jsonb); raise exception 'duplicate initial'; exception when unique_violation then null; end;
    perform public.safety_assessment_v1(a,'cycle',jsonb_build_object('start',today+6,'days',14,'revision',snapshot#>>'{plans,0,revision}'));
    begin perform public.save_safety_finding(b,payload); raise exception 'unauthorized create'; exception when insufficient_privilege then null; end;
    begin perform public.save_safety_finding(b,jsonb_build_object('id',finding,'revision',1,'result','검증','state','조치 완료')); raise exception 'cross-site response'; exception when insufficient_privilege then null; end;
    perform public.save_safety_finding(a,jsonb_build_object('id',finding,'revision',1,'state','조치 완료','result','확인 완료'));
    begin perform public.save_safety_finding(a,jsonb_build_object('id',finding,'revision',1,'state','조치 중','result','중복')); raise exception 'stale write'; exception when serialization_failure then null; end;
    reset role;
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform set_config('site_guard.safety_notified','',true);
    perform public.admin_update_safety_manager_access_v52_14_9(staff,'안전관리자','안전','본사','safety','hq_safety_portal','selected','{}','[]','[]','[]','active');
    perform set_config('request.jwt.claim.sub',staff::text,true);
    if not (public.get_safety_workspace(current_date)->'sites' @> jsonb_build_array(a,b,b||'C'))
      or public.progress_user_can_access_project(a) or public.labor_has_access(a)
      or public.get_my_runtime_access_v2()->>'permission_template_code'<>'hq_safety_portal'
      then raise exception 'switched to safety'; end if;
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform set_config('site_guard.safety_notified','',true);
    perform public.admin_update_user_access_v2(staff,'담당자','공사','현장','construction','site_construction','home_project',array[a],
      jsonb_build_array(jsonb_build_object('project_name',a)),'[]','[]','active');
    perform set_config('request.jwt.claim.sub',staff::text,true);
    if public.get_safety_workspace(current_date)->'sites'<>jsonb_build_array(a)
       or not public.progress_user_can_access_project(a) or public.progress_user_can_access_project(b)
       then raise exception 'restored construction'; end if;
    perform set_config('realtime.topic','safety-assignments:'||staff::text,true);
    set local role authenticated;
    if (select count(*) from realtime.messages m where topic=realtime.topic() and private
      and event='refresh' and m.payload-'id'='{}'::jsonb)<>3 then raise exception 'private role signals'; end if;
    perform set_config('request.jwt.claim.sub',hq::text,true);
    if exists(select 1 from realtime.messages where topic=realtime.topic()) then raise exception 'cross-account broadcast'; end if;
    reset role;
    perform set_config('request.jwt.claim.sub',staff::text,true);
    update public.user_project_access_v2 set access_end_date=current_date-1 where auth_user_id=staff and project_name=a;
    if site_guard.assessment_file_access(first_file,'read') then raise exception 'expired file access'; end if;
    if public.get_safety_workspace(current_date)->'sites'<>'[]' or public.get_safety_workspace(current_date)->'issues'<>'[]' then raise exception 'expiry'; end if;
    perform set_config('request.jwt.claim.sub',hq::text,true);
    update public.user_profiles set account_status='disabled' where auth_user_id=hq;
    if public.get_safety_workspace(current_date)->'sites'<>'[]' then raise exception 'disabled'; end if;
    raise exception using errcode='ZZ123',message='rollback fixtures';
  exception when sqlstate 'ZZ123' then null; end;
  if exists(select from auth.users where id in(su,field_id,hq,staff)) then raise exception 'fixture cleanup'; end if;
end $test$;
