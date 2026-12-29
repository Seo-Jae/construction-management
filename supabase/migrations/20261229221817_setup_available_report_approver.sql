-- A first assignment is explicit. Never transfer, reactivate or renumber an existing entry.
create table private.report_approver_assignments (
  approver_id uuid primary key, member_id uuid not null, approval_order integer not null,
  assigned_by uuid not null, assigned_at timestamptz not null default now()
);
revoke all on private.report_approver_assignments from public,anon,authenticated;

create schema report_directory_api;
revoke all on schema report_directory_api from public,anon;
grant usage on schema report_directory_api to authenticated;
create function report_directory_api.first_report_approver_v1(p_user_id uuid,p_order integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  addr text;
  member public.user_profiles%rowtype;
  ranks integer[];
  new_id uuid;
  reason text;
begin
  if auth.uid() is null or public.is_active_super_admin() is not true then
    raise exception '최고관리자만 결재자를 지정할 수 있습니다.' using errcode='42501';
  end if;
  if p_order is not null then
    perform 1 from auth.users where id=p_user_id for update;
    perform 1 from public.user_profiles where auth_user_id=p_user_id for update;
    lock table public.approval_approvers in share row exclusive mode nowait;
  end if;
  addr:=private.check_removal_target(p_user_id);
  select * into member from public.user_profiles where auth_user_id=p_user_id;
  select array_agg(n order by n) into ranks from generate_series(1,3) n
    where not exists(select 1 from public.approval_approvers a where a.active and a.approval_order=n);
  if member.account_status is distinct from 'active' then reason:='사용 중인 회원만 지정할 수 있습니다.';
  elsif public.labor_permission_allowed_v52_33(p_user_id,'approval.inbox.view','') is not true then
    reason:='결재함 조회 권한이 없어 지정할 수 없습니다.';
  elsif exists(select 1 from public.approval_approvers where lower(btrim(email))=lower(btrim(addr))) then
    reason:='기존 결재자 기록을 확인해 주세요. 기존 지정은 덮어쓸 수 없습니다.';
  elsif ranks is null then reason:='비어 있는 결재 순위가 없습니다.';
  end if;
  if p_order is null then return jsonb_build_object('ranks',coalesce(ranks,'{}'),'reason',reason); end if;
  if reason is not null then raise exception '%',reason; end if;
  if not (p_order=any(ranks)) then raise exception '순위가 변경되었습니다. 다시 점검해 주세요.'; end if;
  insert into public.approval_approvers(full_name,position,email,approval_order,active)
    values(coalesce(nullif(btrim(member.manager_name),''),'성명 미등록'),
      coalesce(nullif(btrim(member.position_title),''),'직급 미등록'),addr,p_order,true)
    returning id into new_id;
  insert into private.report_approver_assignments(approver_id,member_id,approval_order,assigned_by)
    values(new_id,p_user_id,p_order,auth.uid());
  return jsonb_build_object('assigned',p_order);
end $$;
revoke all on function report_directory_api.first_report_approver_v1(uuid,integer) from public,anon;
grant execute on function report_directory_api.first_report_approver_v1(uuid,integer) to authenticated;
create function public.first_report_approver_v1(p_user_id uuid,p_order integer default null)
returns jsonb language sql security invoker set search_path='' as $$
  select report_directory_api.first_report_approver_v1(p_user_id,p_order)
$$;
revoke all on function public.first_report_approver_v1(uuid,integer) from public,anon;
grant execute on function public.first_report_approver_v1(uuid,integer) to authenticated;
