-- The preview never mutates data. Only the final, separately confirmed RPC
-- may release identity links. Keep session and permission history in place.
alter table public.user_access_sessions
  add column archived_user_id uuid,
  alter column auth_user_id drop not null,
  add constraint session_identity_check check (num_nonnulls(auth_user_id, archived_user_id) = 1);
alter table public.user_access_audit_log_v2
  add column archived_target_user_id uuid,
  add column archived_changed_by uuid,
  alter column target_user_id drop not null,
  add constraint audit_identity_check check (num_nonnulls(target_user_id, archived_target_user_id) = 1);

create schema if not exists private;
create function private.member_removal_plan(p_user_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = pg_catalog as $plan$
declare
  addr text;
  ref record;
  n bigint;
  site record;
  kind text;
  code text;
  items jsonb := '[]';
begin
  select lower(btrim(email)) into strict addr from auth.users where id = p_user_id;
  if coalesce(addr,'') = '' then raise exception '대상 이메일을 확인할 수 없습니다.'; end if;

  -- Only reviewed personal links may cascade. Treat any new mandatory
  -- reference as a blocker, even if its database default is CASCADE.
  for ref in
    select t.relname as tbl, a.attname as col, a.attnotnull as required,
           fk.confdeltype as rule, cardinality(fk.conkey) as arity
    from pg_constraint fk
    join pg_class t on t.oid = fk.conrelid
    join pg_attribute a on a.attrelid = t.oid and a.attnum = fk.conkey[1]
    where fk.contype = 'f' and fk.confrelid = 'auth.users'::regclass
      and fk.connamespace = 'public'::regnamespace
    order by t.relname, a.attname
  loop
    if ref.arity <> 1 then raise exception '복합 연결 관계를 먼저 확인해 주세요.'; end if;
    execute format('select count(*) from public.%I where %I = $1',ref.tbl,ref.col)
      into n using p_user_id;
    continue when n = 0;
    code := ref.tbl;
    if ref.tbl='user_access_audit_log_v2' and ref.col='changed_by' then
      select count(*) into n from public.user_access_audit_log_v2
        where changed_by=p_user_id and target_user_id is distinct from p_user_id;
      continue when n=0;
      code := 'permission_edits';
    end if;
    if ref.rule = 'c' and (ref.tbl, ref.col) in (
      ('messenger_room_members','user_id'), ('messenger_user_preferences','user_id'),
      ('messenger_announcement_dismissals','user_id'), ('multi_process_presets','user_id'),
      ('labor_workbook_construction_preferences','user_id'), ('labor_download_otp_challenges','auth_user_id'),
      ('user_access_settings_v2','auth_user_id'), ('user_permission_overrides_v2','auth_user_id'),
      ('user_project_access_v2','auth_user_id'), ('user_special_permissions_v2','auth_user_id'),
      ('user_security_phone','auth_user_id'), ('user_security_phone_private','auth_user_id'),
      ('signup_project_requests','applicant'), ('signup_project_owners','applicant'),
      ('signup_review_delegates','reviewer')
    ) then
      kind := 'cleanup';
    elsif ref.required or ref.rule = 'c' and (ref.tbl,ref.col) not in (
      ('user_access_sessions','auth_user_id'), ('user_access_audit_log_v2','target_user_id')
    ) then
      kind := 'action';
    else
      kind := 'retain';
      if ref.tbl = 'organization_chart_nodes' and ref.col = 'profile_user_id' then
        select count(*) into n from public.organization_chart_nodes where profile_user_id=p_user_id and is_active;
        if n > 0 then
          items := items || jsonb_build_object('kind','action','code','org_profile','count',n);
        end if;
        select count(*) into n from public.organization_chart_nodes where profile_user_id=p_user_id and is_active is not true;
        continue when n = 0;
      end if;
    end if;
    if kind='action' and ref.tbl in ('labor_workbooks','labor_workbook_drafts','labor_workbook_months',
        'weekly_reports','attendance_notices','attendance_risk_broadcasts','attendance_qr_display_sessions','attendance_qr_tokens') then
      for site in execute format('select project_name, count(*) as qty from public.%I where %I=$1 group by project_name order by project_name',
          ref.tbl,ref.col) using p_user_id
      loop
        items := items || jsonb_build_object('kind',kind,'code',code,'count',site.qty,'project',site.project_name);
      end loop;
    else
      items := items || jsonb_build_object('kind',kind,'code',code,'count',n,'col',ref.col);
    end if;
  end loop;

  -- The document workflow also assigns work by UUID or email without an auth FK.
  for ref in
    select 'action' as category, 'approval_pending' as item, count(*) as qty from public.report_documents d
    where d.status='pending' and (d.author_user_id=p_user_id or exists (
      select from public.report_document_approval_steps s where s.document_id=d.id
        and s.approval_round=d.current_round and s.approver_user_id=p_user_id and s.status in ('pending','waiting')))
    union all
    select 'action','approval_pending',count(*) from public.approval_requests r
    where r.status='pending' and r.requester_user_id is distinct from p_user_id and
      (lower(btrim(r.current_approver_email))=addr or exists (
        select from public.approval_steps s where s.request_id=r.id
          and lower(btrim(s.approver_email))=addr and s.status in ('pending','waiting')))
    union all
    select 'action','approval_directory',count(*) from public.approval_approvers where lower(btrim(email))=addr and active
    union all
    select 'cleanup','labor_grant',count(*) from public.labor_project_access where lower(btrim(user_email))=addr and active
    union all
    select 'retain','user_account_events',count(*) from public.user_account_events where target_user_id=p_user_id
    union all
    select 'retain','daily_reports',count(*) from public.daily_reports where lower(btrim(author_email))=addr
    union all
    select 'retain','report_documents',count(*) from public.report_documents where author_user_id=p_user_id and status is distinct from 'pending'
    union all
    select 'retain','report_document_approval_steps',count(*) from public.report_document_approval_steps
      where approver_user_id=p_user_id and status in ('approved','rejected','cancelled')
  loop
    if ref.qty > 0 then
      items := items || jsonb_build_object('kind',ref.category,'code',ref.item,'count',ref.qty);
    end if;
  end loop;
  return items;
end;
$plan$;
revoke all on function private.member_removal_plan(uuid) from public, anon, authenticated;

create function private.check_removal_target(p_user_id uuid)
returns text language plpgsql stable security invoker set search_path = pg_catalog as $guard$
declare
  addr text;
  target_role text;
begin
  if auth.uid() is null or not public.is_active_super_admin() then
    raise exception '최고관리자만 회원 삭제를 점검할 수 있습니다.' using errcode='42501';
  end if;
  if auth.uid() = p_user_id then
    raise exception '현재 로그인한 본인 계정은 삭제할 수 없습니다.';
  end if;
  select u.email,p.role into addr,target_role from auth.users u
    left join public.user_profiles p on p.auth_user_id=u.id where u.id=p_user_id;
  if not found or coalesce(btrim(addr),'')='' then raise exception '대상 계정을 확인할 수 없습니다.'; end if;
  if lower(regexp_replace(coalesce(target_role,''),'[[:space:]_-]+','','g')) in ('최고관리자','superadmin','masteradmin') then
    raise exception '최고관리자 계정은 삭제할 수 없습니다.';
  end if;
  return addr;
end;
$guard$;
revoke all on function private.check_removal_target(uuid) from public, anon, authenticated;

create function public.admin_precheck_user_deletion(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $preview$
declare
  items jsonb;
begin
  perform private.check_removal_target(p_user_id);
  items := private.member_removal_plan(p_user_id);
  return jsonb_build_object('userId',p_user_id,'canDelete',not (items @> '[{"kind":"action"}]'),
    'items',coalesce((select jsonb_agg(i - 'col') from jsonb_array_elements(items) i),'[]'::jsonb));
end;
$preview$;
revoke all on function public.admin_precheck_user_deletion(uuid) from public, anon, authenticated;
grant execute on function public.admin_precheck_user_deletion(uuid) to authenticated;

create or replace function public.admin_delete_user_account(p_user_id uuid, p_confirmation_email text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $remove$
declare
  addr text;
  display_name text;
  target_role text;
  items jsonb;
  ref jsonb;
begin
  perform private.check_removal_target(p_user_id);
  -- Serialise changes to this account and references arriving through FKs.
  perform 1 from auth.users where id=p_user_id for update;
  select manager_name,role into display_name,target_role from public.user_profiles
    where auth_user_id=p_user_id for update;
  addr := private.check_removal_target(p_user_id);
  if lower(btrim(coalesce(p_confirmation_email,''))) is distinct from lower(btrim(addr)) then
    raise exception '삭제 확인 이메일이 대상 계정과 일치하지 않습니다.';
  end if;
  -- These assignments do not have auth FKs. Do not let an approval change
  -- between the final check and account removal.
  lock table public.report_documents, public.report_document_approval_steps,
    public.approval_requests, public.approval_steps, public.approval_approvers
    in share mode nowait;
  items := private.member_removal_plan(p_user_id);
  if items @> '[{"kind":"action"}]' then
    raise exception '필수 업무 데이터가 연결되어 있습니다. 다시 점검해 주세요.';
  end if;

  insert into public.deleted_user_account_audit(target_user_id,target_email,target_name,target_role,deleted_by)
    values(p_user_id,addr,display_name,target_role,auth.uid());
  update public.user_access_sessions set archived_user_id=p_user_id, auth_user_id=null
    where auth_user_id=p_user_id;
  update public.user_access_audit_log_v2 set archived_target_user_id=p_user_id, target_user_id=null
    where target_user_id=p_user_id;
  update public.user_access_audit_log_v2 set archived_changed_by=p_user_id, changed_by=null
    where changed_by=p_user_id;
  update public.labor_project_access set active=false, updated_at=now()
    where lower(btrim(user_email))=lower(btrim(addr)) and active;

  -- Only identifiers from pg_constraint/pg_attribute can carry a col key.
  -- Keep document, approval, sender and other snapshots in the original rows.
  for ref in select value from jsonb_array_elements(items)
    where value->>'kind'='retain' and value ? 'col'
      and value->>'code' not in ('user_access_sessions','user_access_audit_log_v2','permission_edits')
  loop
    execute format('update public.%I set %I=null where %I=$1',ref->>'code',ref->>'col',ref->>'col')
      using p_user_id;
  end loop;
  delete from public.user_profiles where auth_user_id=p_user_id;
  -- Reviewed account-only rows are removed by their existing cascade FKs.
  delete from auth.users where id=p_user_id;
  if not found then raise exception '인증 계정을 삭제하지 못했습니다.'; end if;
  return jsonb_build_object('deleted_user_id',p_user_id,'deleted_email',addr,
    'deleted_name',display_name,'deleted_at',now());
end;
$remove$;
revoke all on function public.admin_delete_user_account(uuid,text) from public, anon, authenticated;
grant execute on function public.admin_delete_user_account(uuid,text) to authenticated;
