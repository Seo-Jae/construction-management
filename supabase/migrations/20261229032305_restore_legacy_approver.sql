-- Keep the original release log. Older releases had no recorded rank.
alter table private.legacy_approver_changes
  add column approval_order integer,
  add column action text not null default 'release' check(action in ('release','restore'));

-- Release only the legacy directory entry. No document, step or role is edited.
create or replace function public.admin_release_legacy_approver(p_user_id uuid,p_approver_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare addr text; old_order integer;
begin
  perform private.check_removal_target(p_user_id);
  perform 1 from auth.users where id=p_user_id for update;
  perform 1 from public.user_profiles where auth_user_id=p_user_id for update;
  addr:=private.check_removal_target(p_user_id);
  lock table public.approval_requests,public.approval_steps,public.report_documents,
    public.report_document_approval_steps in share mode nowait;
  if private.review_member_links(p_user_id) @> '[{"code":"approval_pending"}]' then
    raise exception '진행 중인 결재를 먼저 처리해 주세요.';
  end if;
  update public.approval_approvers set active=false,updated_at=now()
    where id=p_approver_id and active and lower(btrim(email))=lower(btrim(addr)) returning approval_order into old_order;
  if not found then raise exception '지정 상태가 바뀌었습니다. 다시 점검해 주세요.'; end if;
  insert into private.legacy_approver_changes(approver_id,member_id,changed_by,approval_order,action)
    values(p_approver_id,p_user_id,auth.uid(),old_order,'release');
end;
$$;
revoke all on function public.admin_release_legacy_approver(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_release_legacy_approver(uuid,uuid) to authenticated;

-- Match the same member and the exact release, including the version of the directory row.
-- Unrelated deactivations and new accounts reusing an email must not be restorable.
create function private.released_approvers(p_user_id uuid)
returns setof public.approval_approvers language sql stable set search_path=pg_catalog as $$
  select a.* from public.approval_approvers a
  join auth.users u on u.id=p_user_id and lower(btrim(u.email))=lower(btrim(a.email))
  where not a.active and a.approval_order>0 and exists (
    select from private.legacy_approver_changes h
    where h.member_id=u.id and h.approver_id=a.id and h.action='release'
      and h.changed_at=a.updated_at and (h.approval_order is null or h.approval_order=a.approval_order)
  )
$$;
revoke all on function private.released_approvers(uuid) from public,anon,authenticated;

create or replace function public.admin_precheck_user_deletion_v2(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare items jsonb;
begin
  perform private.check_removal_target(p_user_id);
  items:=private.review_member_links(p_user_id);
  return jsonb_build_object('userId',p_user_id,'canDelete',not (items @> '[{"kind":"action"}]'),
    'releasedApprovers',coalesce((
      select jsonb_agg(jsonb_build_object('recordId',a.id,'position',a.position,'order',a.approval_order,
        'releasedAt',a.updated_at,'inactiveMember',p.account_status is distinct from 'active',
        'occupied',exists(select from public.approval_approvers other where other.active
          and other.approval_order=a.approval_order)) order by a.approval_order)
      from private.released_approvers(p_user_id) a
      join public.user_profiles p on p.auth_user_id=p_user_id
    ),'[]'::jsonb),
    'items',coalesce((select jsonb_agg(i - 'col') from jsonb_array_elements(items) i),'[]'::jsonb));
end;
$$;
revoke all on function public.admin_precheck_user_deletion_v2(uuid) from public, anon, authenticated;
grant execute on function public.admin_precheck_user_deletion_v2(uuid) to authenticated;

create function public.admin_restore_legacy_approver(
  p_user_id uuid,p_approver_id uuid,p_expected_order integer,p_released_at timestamptz
) returns void language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform private.check_removal_target(p_user_id);
  perform 1 from auth.users where id=p_user_id for update;
  perform 1 from public.user_profiles where auth_user_id=p_user_id and account_status='active' for update;
  if not found then raise exception '사용 중인 회원만 재지정할 수 있습니다.'; end if;
  perform private.check_removal_target(p_user_id);
  -- Serialize rank checks with other writers without blocking directory readers.
  lock table public.approval_approvers in share row exclusive mode nowait;
  if not exists(select from private.released_approvers(p_user_id) where id=p_approver_id
      and approval_order=p_expected_order and updated_at=p_released_at) then
    raise exception '지정 상태가 바뀌었습니다. 다시 점검해 주세요.';
  end if;
  if exists(select from public.approval_approvers where active and approval_order=p_expected_order) then
    raise exception '기존 순위에 다른 결재자가 지정되어 있습니다.';
  end if;
  update public.approval_approvers set active=true,updated_at=now()
    where id=p_approver_id and not active and approval_order=p_expected_order and updated_at=p_released_at;
  if not found then raise exception '지정 상태가 바뀌었습니다. 다시 점검해 주세요.'; end if;
  insert into private.legacy_approver_changes(approver_id,member_id,changed_by,approval_order,action)
    values(p_approver_id,p_user_id,auth.uid(),p_expected_order,'restore');
end;
$$;
revoke all on function public.admin_restore_legacy_approver(uuid,uuid,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.admin_restore_legacy_approver(uuid,uuid,integer,timestamptz) to authenticated;
