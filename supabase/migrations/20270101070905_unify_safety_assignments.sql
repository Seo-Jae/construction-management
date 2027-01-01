-- One safety role for one or more explicitly assigned sites. Keep the existing
-- approval checks, construction workflow, named project keys and grant expiry.
set local lock_timeout = '5s';

do $patch$
declare ddl text; item text[]; edits text[]; previous text;
begin
  if exists(select from public.user_access_settings_v2 where permission_template_code='site_safety_portal') then
    raise exception '현장 안전 전용 계정의 배정을 먼저 검토해 주세요.';
  end if;
  update public.permission_templates set is_active=false where code='site_safety_portal';
  update public.permission_templates set name='안전관리자',description='담당 현장 비교, 근로계약서 조회 및 부적합 조치'
    where code='hq_safety_portal';

  -- A cached client can still submit a single-site signup. Normalise it before review.
  ddl:=pg_get_functiondef('public.handle_new_auth_user_profile()'::regprocedure);
  previous:=ddl;
  ddl:=replace(ddl,$a$when metadata ->> 'organization_type' = '본사'$a$,
    $b$when metadata ->> 'requested_area' = 'safety' or metadata ->> 'organization_type' = '본사'$b$);
  if previous=ddl then raise exception 'signup trigger changed'; end if;
  execute ddl;

  ddl:=pg_get_functiondef('public.review_signup(uuid,text,text)'::regprocedure);
  edits:=array[
    [$a$if u.requested_area='safety' and approved and$a$,
     $b$if u.requested_area='safety' and approved then u.organization_type:='본사'; end if;
    if u.requested_area='safety' and approved and$b$],
    [$a$then case when u.organization_type='현장' then 'site_safety_portal' else 'hq_safety_portal' end$a$,
     $b$then 'hq_safety_portal'$b$],
    [$a$u.requested_area,template,'home_project',auth.uid()$a$,
     $b$u.requested_area,template,case when u.requested_area='safety' then 'selected' else 'home_project' end,auth.uid()$b$],
    [$a$set account_status=next_status,$a$,$b$set account_status=next_status,organization_type=u.organization_type,$b$]
  ];
  foreach item slice 1 in array edits loop
    if strpos(ddl,item[1])=0 then raise exception 'signup approval changed near %',item[1]; end if;
    ddl:=replace(ddl,item[1],item[2]);
  end loop;
  execute ddl;

  ddl:=pg_get_functiondef('site_guard.safety_sites()'::regprocedure);
  previous:=ddl;
  ddl:=replace(ddl,$a$s.permission_template_code in ('site_safety_portal','hq_safety_portal')$a$,
    $b$u.role='안전관리자' and s.permission_template_code='hq_safety_portal'$b$);
  if previous=ddl then raise exception 'safety access rules changed'; end if;
  execute ddl;
end $patch$;

-- A delegated approver may only grant named sites they can access themselves.
-- The first assignment runs through the existing approval and audit routine.
-- All other assignments and their audit record are part of the same transaction.
create function site_guard.approve_safety_signup(p_applicant uuid,p_projects text[]) returns integer
language plpgsql security definer set search_path='' as $fn$
declare sites text[]; site text;
begin
  if auth.uid() is null or public.can_review_signup() is not true or auth.uid()=p_applicant then
    raise exception '회원가입 승인 권한이 없습니다.' using errcode='42501';
  end if;
  perform from public.user_profiles where auth_user_id=p_applicant and requested_area='safety'
    and account_status='pending' for update;
  if not found then raise exception '승인 대기 중인 안전관리 신청을 선택해 주세요.'; end if;

  select array_agg(distinct n order by n) into sites from unnest(p_projects) n;
  if coalesce(cardinality(sites),0)=0 then raise exception '담당 현장을 선택해 주세요.'; end if;
  foreach site in array sites loop
    perform from public.project_registry p where p.project_name=site and site not in ('','본사','전체현장') for share;
    if not found or public.progress_user_can_access_project(site) is not true then
      raise exception '배정할 수 없는 현장이 있습니다. 담당 현장을 다시 선택해 주세요.' using errcode='42501';
    end if;
  end loop;
  perform public.review_signup(p_applicant,'assign',sites[1]);
  if cardinality(sites)>1 then
    insert into public.user_project_access_v2(auth_user_id,project_name,is_active)
      select p_applicant,n,true from unnest(sites) n where n<>sites[1];
    insert into public.user_access_audit_log_v2(target_user_id,changed_by,before_value,after_value,change_summary,changed_fields)
      values(p_applicant,auth.uid(),jsonb_build_object('project_names',array[sites[1]]),
        jsonb_build_object('project_names',sites),'안전관리자 담당 현장 일괄 배정','["project_names"]'::jsonb);
  end if;
  return cardinality(sites);
end $fn$;
create function public.approve_safety_signup(p_applicant uuid,p_projects text[]) returns integer
language sql security invoker set search_path='' as $$select site_guard.approve_safety_signup(p_applicant,p_projects)$$;

revoke all on function site_guard.approve_safety_signup(uuid,text[]),public.approve_safety_signup(uuid,text[]) from public,anon,authenticated;
grant execute on function site_guard.approve_safety_signup(uuid,text[]),public.approve_safety_signup(uuid,text[]) to authenticated;
