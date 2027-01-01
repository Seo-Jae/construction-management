-- Test identities, reports and assignments only exist in a rollback subtransaction.
do $test$
declare
  su uuid:=gen_random_uuid(); field_id uuid:=gen_random_uuid(); hq uuid:=gen_random_uuid();
  staff uuid:=gen_random_uuid(); person uuid; a text:='안전검증 A'||left(su::text,8);
  b text:='안전검증 B'||left(su::text,8);
  today date:=(now() at time zone 'Asia/Seoul')::date;
  w date:=today-extract(dow from today)::int; draft jsonb; d jsonb;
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
    if exists(select from site_guard.weekly_safety where week_start=w) or exists(select from site_guard.weekly_team where leader is not null) then raise exception 'use isolated fixture week';end if;
    set local role authenticated;
    perform public.safety_weekly_v1('assign',null,jsonb_build_object('revision',0,'leader',hq));
    begin
      perform set_config('request.jwt.claim.sub',hq::text,true);
      draft:='{"teamRevision":1,"revision":0,"editRevision":0,"safety":"팀장 작성","repair":"특이사항 없음","schedule":["","","","","","",""]}';
      d:=public.safety_weekly_v1('publish',w,draft);
      if d#>>'{final,safety}' is distinct from '팀장 작성' then raise exception 'direct lead report';end if;
      raise exception using errcode='ZZ124',message='rollback direct report';
    exception when sqlstate 'ZZ124' then null;end;
    begin
      perform set_config('request.jwt.claim.sub',hq::text,true);
      perform public.safety_weekly_v1('compose',w,draft);
      perform set_config('request.jwt.claim.sub',field_id::text,true);
      perform public.safety_weekly_v1('draft',w,'{"teamRevision":1,"revision":0,"editRevision":0,"safety":"안전"}');
      begin perform public.safety_weekly_v1('draft',w,'{"teamRevision":1,"revision":0,"editRevision":0,"safety":"이전"}');raise exception 'stale writer';exception when serialization_failure then null;end;
      perform set_config('request.jwt.claim.sub',hq::text,true);
      d:=public.safety_weekly_v1('compose',w,draft||'{"revision":1,"editRevision":1}');
      if d->>'stage' is distinct from 'draft' or d->>'revision' is distinct from '3' then raise exception 'independent draft';end if;
      raise exception using errcode='ZZ124',message='rollback simultaneous drafts';
    exception when sqlstate 'ZZ124' then null;end;
    perform set_config('request.jwt.claim.sub',staff::text,true);
    begin perform public.safety_weekly_v1('read',w);raise exception 'field should fail';exception when insufficient_privilege then null;end;
    perform set_config('request.jwt.claim.sub',field_id::text,true);
    begin perform public.safety_weekly_v1('assign',null,jsonb_build_object('revision',1,'leader',field_id));raise exception 'self promotion';exception when insufficient_privilege then null;end;
    begin perform public.safety_weekly_v1('overview',w);raise exception 'construction data';exception when insufficient_privilege then null;end;
    draft:='{"teamRevision":1,"revision":0,"safety":"안전 초안"}';
    begin perform public.safety_weekly_v1('submit',w,draft||'{"repair":"권한 없음"}');raise exception 'defects';exception when insufficient_privilege then null;end;
    begin perform public.safety_weekly_v1('publish',w,draft);raise exception 'team power';exception when insufficient_privilege then null;end;
    d:=public.safety_weekly_v1('draft',w,draft);
    if d->>'stage'<>'draft' or d?'edit' then raise exception 'draft leak';end if;
    d:=public.safety_weekly_v1('submit',w,draft||'{"revision":1}');
    if d->>'stage'<>'pending' then raise exception 'submit';end if;
    begin perform public.safety_weekly_v1('approve',w,draft||'{"revision":2}');raise exception 'own approval';exception when insufficient_privilege then null;end;
    perform set_config('request.jwt.claim.sub',hq::text,true);
    d:=public.safety_weekly_v1('read',w);
    if public.safety_weekly_v1('summary')->>'pending' <> '1' then raise exception 'badge';end if;
    if not (d->'pending' @> jsonb_build_array(w)) or d->>'body'<>'안전 초안' then raise exception 'missing inbox';end if;
    begin perform public.safety_weekly_v1('approve',w,draft);raise exception 'stale';exception when serialization_failure then null;end;
    begin perform public.safety_weekly_v1('reject',w,draft||'{"revision":2}');raise exception 'blank';exception when raise_exception then if sqlerrm='blank' then raise;end if;end;
    perform public.safety_weekly_v1('reject',w,draft||'{"revision":2,"reason":"보완"}');
    perform set_config('request.jwt.claim.sub',field_id::text,true);
    d:=public.safety_weekly_v1('read',w);
    if d->>'reason'<>'보완' then raise exception 'reason';end if;
    perform public.safety_weekly_v1('submit',w,draft||'{"revision":3,"safety":"안전 수정"}');
    perform set_config('request.jwt.claim.sub',hq::text,true);
    draft:='{"teamRevision":1,"revision":4,"safety":"팀 안전","repair":"특이사항","schedule":["월","","","","","","일"]}';
    begin perform public.safety_weekly_v1('publish',w,draft);raise exception 'pending';exception when raise_exception then if sqlerrm='pending' then raise;end if;end;
    d:=public.safety_weekly_v1('approve',w,draft);
    if d#>>'{edit,safety}' is distinct from '안전 수정' then raise exception 'approved content';end if;
    perform public.safety_weekly_v1('compose',w,draft||'{"revision":5}');
    perform set_config('request.jwt.claim.sub',su::text,true);
    if public.safety_weekly_v1('overview',w)->'final' is distinct from 'null'::jsonb then raise exception 'draft reached overview';end if;
    perform set_config('request.jwt.claim.sub',hq::text,true);
    begin perform public.safety_weekly_v1('publish',w,draft||'{"revision":6,"repair":"","schedule":["","","","","","",""]}');raise exception 'missing repair';exception when raise_exception then if sqlerrm='missing repair' then raise;end if;end;
    perform public.safety_weekly_v1('publish',w,draft||'{"revision":6}');
    perform set_config('request.jwt.claim.sub',field_id::text,true);
    d:=public.safety_weekly_v1('read',w);
    if d?'final' or d?'edit' or d::text like '%특이사항%' then raise exception 'repair leak';end if;
    perform set_config('request.jwt.claim.sub',su::text,true);
    d:=public.safety_weekly_v1('overview',w);
    if d->'final' is distinct from (draft-'revision'-'teamRevision') then raise exception 'combined';end if;
    perform public.safety_weekly_v1('assign',null,jsonb_build_object('revision',1,'leader',field_id));
    perform set_config('request.jwt.claim.sub',hq::text,true);
    d:=public.safety_weekly_v1('read',w);
    if d?'edit' or d->>'lead'<>'false' then raise exception 'stale lead';end if;
    reset role;
    update public.user_profiles set account_status='disabled' where auth_user_id=field_id;
    if exists(select from site_guard.weekly_team where leader is not null) then raise exception 'disabled lead'; end if;
    raise exception using errcode='ZZ123',message='rollback';
  exception when sqlstate 'ZZ123' then null;end;
  if exists(select from auth.users where id=su) then raise exception 'rollback failed';end if;
end $test$;
