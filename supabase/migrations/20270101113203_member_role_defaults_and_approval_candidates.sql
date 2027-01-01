-- A role default is a snapshot of common exceptions, not a link to an employee.
-- Never store site membership, expiry, special grants or month-close in a default.
set local lock_timeout='5s';
create table site_guard.construction_role_defaults (
  member_role text primary key check(member_role in ('관리자','담당자')),
  rules jsonb not null check(jsonb_typeof(rules)='object'),
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table site_guard.construction_role_defaults enable row level security;
revoke all on site_guard.construction_role_defaults from public, anon, authenticated;
insert into site_guard.construction_role_defaults(member_role,rules) values
  ('관리자','{
  "approval.inbox.approve": "allow",
  "approval.inbox.download": "allow",
  "approval.inbox.view": "allow",
  "attendance.risk.manage": "deny",
  "claim.sales.view": "deny",
  "construction.daily_report.create": "allow",
  "construction.daily_report.delete": "allow",
  "construction.daily_report.download": "allow",
  "construction.daily_report.edit": "allow",
  "construction.daily_report.historical_upload": "allow",
  "construction.drawing.edit": "deny",
  "construction.drawing.view": "deny",
  "construction.weekly_overview.create": "deny",
  "construction.weekly_overview.delete": "deny",
  "construction.weekly_overview.download": "deny",
  "construction.weekly_overview.edit": "deny",
  "labor.contract.create": "allow",
  "labor.contract.delete": "allow",
  "labor.contract.download": "allow",
  "labor.contract.edit": "allow",
  "labor.documents.view": "deny",
  "material.input.view": "deny",
  "material.order.view": "deny"
}'),
  ('담당자','{
  "claim.process_link.view": "deny",
  "claim.statement.create": "deny",
  "claim.statement.view": "deny",
  "construction.drawing.view": "deny",
  "labor.cost.create": "deny",
  "labor.cost.download": "deny",
  "labor.cost.view": "deny",
  "material.input.create": "deny",
  "material.input.download": "deny",
  "material.input.view": "deny",
  "material.order.create": "deny",
  "material.order.download": "deny",
  "material.order.view": "deny"
}');

create function site_guard.write_construction_role_default(p_role text,p_rules jsonb,p_revision integer)
returns integer language plpgsql security definer set search_path='' as $save$
declare v_next integer;
begin
  if auth.uid() is null or public.permission_phase2_is_super_admin() is not true
    or public.is_active_super_admin() is not true then
    raise exception '최고관리자만 기본 권한을 수정할 수 있습니다.' using errcode='42501';
  end if;
  if p_role is null or p_role not in ('관리자','담당자') or jsonb_typeof(p_rules) is distinct from 'object' then
    raise exception '기본 권한과 역할을 확인해 주세요.';
  end if;
  if exists (
    select from jsonb_each_text(p_rules) r
    left join public.permission_definitions d on d.permission_key=r.key
    where d.is_sensitive is distinct from false or r.key='labor.statement.close'
      or r.value is null or r.value not in ('allow','deny')
  ) then raise exception '일반 메뉴의 허용과 차단만 기본값으로 지정할 수 있습니다.'; end if;
  update site_guard.construction_role_defaults
    set revision=revision+1, rules=p_rules, updated_at=now(), updated_by=auth.uid()
    where member_role=p_role and revision=p_revision returning revision into v_next;
  if not found then raise exception '다른 창에서 기본 권한이 바뀌었습니다. 회원 관리를 새로고침한 뒤 확인해 주세요.'; end if;
  return v_next;
end $save$;
create function public.save_construction_role_default_v1(p_role text,p_rules jsonb,p_revision integer)
returns integer language sql security invoker set search_path='' as $$
  select site_guard.write_construction_role_default(p_role,p_rules,p_revision)
$$;
revoke all on function site_guard.write_construction_role_default(text,jsonb,integer),
  public.save_construction_role_default_v1(text,jsonb,integer) from public,anon;
grant execute on function site_guard.write_construction_role_default(text,jsonb,integer),
  public.save_construction_role_default_v1(text,jsonb,integer) to authenticated;

-- Accounts remain usable. Only new approval assignments are excluded.
create function site_guard.excluded_reviewer(address text) returns boolean
language sql immutable security invoker set search_path='' as $$
  select lower(btrim(coalesce(address,''))) in ('1@1.com','2@2.com','3@3.com','admin@test.com')
$$;
revoke all on function site_guard.excluded_reviewer(text) from public,anon;
grant execute on function site_guard.excluded_reviewer(text) to authenticated;
create policy exclude_test_reviewers on public.approval_approvers as restrictive for select
  to authenticated using (not site_guard.excluded_reviewer(email));

-- Reuse the existing admin gate and the atomic approval path, including delegated reviews.
do $catalog$
declare ddl text:=pg_get_functiondef('public.admin_get_access_catalog_v2()'::regprocedure);
begin
  if strpos(ddl,'''departments'', (')=0 then raise exception 'Check access catalog'; end if;
  execute replace(ddl,'''departments'', (',$add$'role_defaults', (
      select jsonb_object_agg(member_role,jsonb_build_object('rules',rules,'revision',revision))
        from site_guard.construction_role_defaults
    ),
    'excluded_reviewers', (
      select coalesce(jsonb_agg(p.auth_user_id),'[]'::jsonb)
      from public.user_profiles p where site_guard.excluded_reviewer(p.email)
    ),
    'departments', ($add$);
  ddl:=pg_get_functiondef('public.review_signup(uuid,text,text)'::regprocedure);
  if strpos(ddl,'if u.requested_area is distinct from ''safety'' then')=0 then raise exception 'Check signup'; end if;
  execute replace(ddl,'if u.requested_area is distinct from ''safety'' then',$apply$if template='site_construction' and u.requested_area='construction' then
      insert into public.user_permission_overrides_v2(auth_user_id,scope_key,permission_key,effect,updated_by)
        select p_applicant,'*',rule.key,rule.value,auth.uid()
        from site_guard.construction_role_defaults d cross join lateral jsonb_each_text(d.rules) rule
        join public.permission_definitions pd on pd.permission_key=rule.key and not pd.is_sensitive
        where d.member_role='담당자' and rule.key<>'labor.statement.close';
    end if;
    if u.requested_area is distinct from 'safety' then$apply$);
end $catalog$;

-- Both the unranked list (includes claims and payroll) and ranked directory
-- (proposal / expense) validate against these same sources at submit time.
do $reviewers$
declare
  f record;
  ddl text;
  revised text;
begin
  for f in select * from (values
    ('public.list_report_approval_candidates()',
      'where profile.auth_user_id is not null',
      'where profile.auth_user_id is not null and not site_guard.excluded_reviewer(profile.email)'),
    ('public.designated_report_approvers_v1(text,text)',
      'where a.active and a.approval_order>0',
      'where a.active and a.approval_order>0 and not site_guard.excluded_reviewer(a.email) and not site_guard.excluded_reviewer(p.email)'),
    ('public.create_report_document_and_submit(uuid,text,text,text,text,jsonb,uuid[])',
      'where profile.auth_user_id = any(p_approver_user_ids)',
      'where profile.auth_user_id = any(p_approver_user_ids) and not site_guard.excluded_reviewer(profile.email)'),
    ('public.create_report_document_and_submit(uuid,text,text,text,text,jsonb,uuid[])',
      '사용중지 또는 승인대기 회원이 결재선에 포함되어 있습니다. 명단을 새로고침해주세요.',
      '지정할 수 없는 결재자가 포함되어 있습니다. 결재선을 다시 선택해 주세요.'),
    ('public.create_approval_request(text,text,text,text,uuid,text,text,jsonb,uuid[])',
      'if p_requester_user_id is null then',
      $add$if exists(select from public.approval_approvers a where a.id=any(p_approver_ids)
           and site_guard.excluded_reviewer(a.email)) then
         raise exception '테스트 계정은 결재자로 지정할 수 없습니다.';
       end if;
       if p_requester_user_id is null then$add$),
    ('report_directory_api.first_report_approver_v1(uuid,integer)',
      'if member.account_status is distinct from ''active'' then',
      $add$if site_guard.excluded_reviewer(addr) or site_guard.excluded_reviewer(member.email) then
          reason:='테스트 계정은 결재자로 지정할 수 없습니다.';
        elsif member.account_status is distinct from 'active' then$add$)
  ) as changes(signature,anchor,replacement)
  loop
    ddl:=pg_get_functiondef(f.signature::regprocedure);
    revised:=replace(ddl,f.anchor,f.replacement);
    if revised=ddl then raise exception 'Unexpected approval definition %',f.signature; end if;
    execute revised;
  end loop;
end $reviewers$;
