-- Test identities, reports and assignments only exist in a rollback subtransaction.
do $test$
declare
  su uuid:=gen_random_uuid(); field_id uuid:=gen_random_uuid(); hq uuid:=gen_random_uuid();
  staff uuid:=gen_random_uuid(); person uuid; a text:='안전검증 A'||left(su::text,8);
  b text:='안전검증 B'||left(su::text,8);
  today date:=(now() at time zone 'Asia/Seoul')::date;
  m date:='2025-01-01'; d jsonb; arg jsonb; form jsonb; item uuid; result jsonb; outcome jsonb;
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
    perform set_config('request.jwt.claim.sub',su::text,true);
    perform public.approve_safety_signup(hq,array['전체현장']);
    perform public.approve_safety_signup(field_id,array['전체현장']);
    perform public.review_signup(staff,'assign',a);
    update site_guard.weekly_team set leader=hq;
    insert into site_guard.assessment_cycles(project_name,starts,days,changed_by)
      values (a,m,7,hq),(a,m+14,14,hq),(b,m,14,hq);
    insert into site_guard.assessment_uploads(object_key,project_name,kind,assessed,period_start,period_end,file_name,bytes,created_by,submitted)
      values (a||'init',a,'initial',m,null,null,'t.pdf',1,hq,'2025-01-01'),
       (a||'1',a,'recurring',m,m,m+6,'t.pdf',1,hq,'2025-01-07 14:59:59+00'),
       (a||'2',a,'recurring',m+7,m+7,m+13,'t.pdf',1,hq,'2025-01-14 15:00+00'),
       (a||'3',a,'recurring',m+14,m+14,m+27,'t.pdf',1,hq,'2025-02-01'),
       (a||'4',a,'recurring',m+14,m+14,m+27,'t.pdf',1,hq,null);
    insert into site_guard.safety_findings(project_name,title,place,assignee,instruction,reported,deadline,created_by,updated_by)
      values(a,'예시','구역','담당','점검',m,m+12,hq,hq),(a,'다음 달','구역','담당','점검',m,m+31,hq,hq);
    -- Insert and progress paths both stamp the server date. Later edits cannot change it.
    insert into site_guard.safety_findings(project_name,title,place,assignee,instruction,deadline,state,result,created_by,updated_by,completed_on)
      values(a,'즉시','구역','담당','점검',today,'조치 완료','확인',hq,hq,m) returning id into item;
    update site_guard.safety_findings set completed_on=m where id=item;
    if (select completed_on from site_guard.safety_findings where id=item) is distinct from today then raise exception 'immediate stamp';end if;
    update site_guard.safety_findings set state='조치 완료',result='확인' where project_name=a and deadline=m+12 returning id into item;
    if (select completed_on from site_guard.safety_findings where id=item) is distinct from today then raise exception 'completion stamp';end if;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub',field_id::text,true);
    d:=public.safety_month_score_v1('read',a,m);
    if not (d->'basis' @> '{"initial":true,"due":3,"sent":2,"onTime":1,"issues":1,"done":0,"timely":0}') then raise exception 'invalid scope %',d;end if;
    form:=jsonb_build_object('checks',array_fill(true,array[22]),'reasons',array_fill(''::text,array[11]),'zeroConfirmed',false,'zeroNote','');
    form:=jsonb_set(form,'{checks,0}','false');
    arg:=jsonb_build_object('form',form,'basis',d->'basis','revision',0);
    d:=public.safety_month_score_v1('draft',a,m,arg);
    begin perform public.safety_month_score_v1('draft',a,m,arg);raise exception 'stale save';exception when serialization_failure then null;end;
    arg:=arg||jsonb_build_object('revision',1);
    begin perform public.safety_month_score_v1('publish',a,m,arg);raise exception 'non-leader';exception when insufficient_privilege then null;end;
    perform set_config('request.jwt.claim.sub',staff::text,true);
    d:=public.safety_month_score_v1('read',a,m);
    if d is distinct from '{"mode":"field","published":null,"publishedAt":null}'::jsonb then raise exception 'draft exposed';end if;
    begin perform public.safety_month_score_v1('read',b,m);raise exception 'cross site';exception when insufficient_privilege then null;end;
    begin perform public.safety_month_score_v1('draft',a,m,arg);raise exception 'field edit';exception when insufficient_privilege then null;end;
    begin perform 1 from site_guard.monthly_scores;raise exception 'raw access';exception when insufficient_privilege then null;end;
    perform set_config('request.jwt.claim.sub',hq::text,true);
    begin perform public.safety_month_score_v1('publish',a,m,arg);raise exception 'missing reason';exception when raise_exception then if sqlerrm not like '%감점 사유%' then raise;end if;end;
    arg:=jsonb_set(arg,'{form,reasons,0}','"재점검 누락"');
    d:=public.safety_month_score_v1('draft',a,m,arg);
    arg:=arg||jsonb_build_object('revision',2,'total',100,'form','{}'::jsonb);
    begin perform public.safety_month_score_v1('publish',a,m,jsonb_set(arg,'{basis,sent}','9'));raise exception 'stale evidence';exception when serialization_failure then null;end;
    result:=public.safety_month_score_v1('publish',a,m,arg)->'published';
    if not (result @> '{"total":67.5,"autoScore":15,"hqScore":52.5}') or result#>>'{reasons,0}' is distinct from '재점검 누락' then raise exception 'bad score %',result;end if;
    begin perform public.safety_month_score_v1('draft',a,m,arg||'{"revision":3}');raise exception 'overwrote';exception when serialization_failure then null;end;
    d:=public.safety_month_score_v1('read',b,m);
    if (d#>>'{basis,due}')::int<>2 then raise exception '2 week';end if;
    arg:=jsonb_build_object('form',form,'basis',d->'basis','revision',0);
    perform public.safety_month_score_v1('draft',b,m,arg);
    arg:=arg||'{"revision":1}';
    begin perform public.safety_month_score_v1('publish',b,m,arg);raise exception 'zero bypass';exception when raise_exception then if sqlerrm not like '%0건%' then raise;end if;end;
    arg:=jsonb_set(arg,'{form,zeroConfirmed}','true');
    begin perform public.safety_month_score_v1('draft',b,m,arg);raise exception 'no evidence';exception when raise_exception then if sqlerrm not like '%확인 근거%' then raise;end if;end;
    arg:=jsonb_set(jsonb_set(arg,'{form,zeroNote}','"내부 확인 기록"'),'{form,checks,0}','true');
    perform public.safety_month_score_v1('draft',b,m,arg);
    outcome:=public.safety_month_score_v1('publish',b,m,arg||'{"revision":2}');
    if (outcome#>>'{published,total}')::numeric is distinct from 75 then raise exception 'zero confirm %',outcome;end if;
    begin perform public.safety_month_score_v1('publish',b,date_trunc('month',today)::date,arg);raise exception 'early final';exception when insufficient_privilege then null;end;
    reset role;
    update site_guard.assessment_uploads set submitted='2025-01-28' where object_key=a||'3';
    perform set_config('request.jwt.claim.sub',staff::text,true);
    set local role authenticated;
    d:=public.safety_month_score_v1('read',a,m);
    if d->'published' is distinct from result or d?'form' or d::text like '%checked_by%' then raise exception 'projection';end if;
    begin perform public.safety_month_score_v1('read',b,m);raise exception 'cross site final';exception when insufficient_privilege then null;end;
    raise exception using errcode='ZZ123', message='rollback fixtures';
  exception when sqlstate 'ZZ123' then null;
  end;
end $test$;
