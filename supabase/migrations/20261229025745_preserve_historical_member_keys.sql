-- A historical author is a stable identity, not a requirement for a live login.
-- Store only keys, not credentials, names or copies of business documents.
create table private.member_history_keys (id uuid primary key);
revoke all on private.member_history_keys from public,anon,authenticated;
alter table private.member_history_keys enable row level security;

create function private.remember_history_author() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid;
begin
  -- Validate new references against auth just as before. Never rewrite the
  -- historical identifier, even when its login no longer exists.
  if tg_table_name='weekly_reports' then actor:=new.author_user_id;
  elsif tg_table_name='labor_workbook_months' then actor:=new.closed_by;
  elsif tg_table_name='attendance_qr_display_sessions' then actor:=new.created_by;
  elsif tg_table_name='attendance_qr_tokens' then actor:=new.issued_by;
  else actor:=new.updated_by;
  end if;
  perform 1 from auth.users where id=actor for key share;
  if not found then raise exception '등록된 작성자 계정을 확인해 주세요.' using errcode='23503'; end if;
  insert into private.member_history_keys(id) values(actor) on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.remember_history_author() from public,anon,authenticated;

-- Seed and validate each replacement FK while writes are excluded. No UPDATE
-- touches the source tables or fires their timestamp / snapshot triggers.
do $$
declare r record;
begin
  for r in select * from (values
    ('weekly_reports','author_user_id'),('weekly_overviews','updated_by'),
    ('labor_workbooks','updated_by'),('labor_workbook_months','closed_by'),
    ('attendance_qr_display_sessions','created_by'),('attendance_qr_tokens','issued_by')
  ) as links(tbl,col)
  loop
    execute format('lock table public.%I in share row exclusive mode',r.tbl);
    execute format('insert into private.member_history_keys(id) select distinct %I from public.%I on conflict do nothing',r.col,r.tbl);
    execute format('alter table public.%I drop constraint %I, add constraint %I foreign key (%I) references private.member_history_keys(id)',
      r.tbl,r.tbl||'_'||r.col||'_fkey',r.tbl||'_history_author_fk',r.col);
    execute format('create trigger remember_history_author before insert or update of %I on public.%I
       for each row execute function private.remember_history_author()',r.col,r.tbl);
  end loop;
end $$;
-- Reactivating an expired QR also requires a live account and must serialize with deletion.
create trigger validate_qr_session_owner before update of expires_at,revoked_at on public.attendance_qr_display_sessions
  for each row execute function private.remember_history_author();
create trigger validate_qr_token_owner before update of expires_at on public.attendance_qr_tokens
  for each row execute function private.remember_history_author();
create trigger validate_weekly_author before update of status on public.weekly_reports
  for each row when (new.status is distinct from 'completed') execute function private.remember_history_author();

-- Both old and current clients must recheck the same live assignments at commit.
do $$
declare original text; f regprocedure;
begin
  foreach f in array array['public.admin_delete_user_account(uuid,text)'::regprocedure,
                           'public.admin_precheck_user_deletion(uuid)'::regprocedure]
  loop
    original:=pg_get_functiondef(f);
    if strpos(original,'private.member_removal_plan(p_user_id)')=0 then raise exception 'Unexpected account RPC %',f; end if;
    execute replace(original,'private.member_removal_plan(p_user_id)','private.review_member_links(p_user_id)');
  end loop;
end $$;

create table private.legacy_approver_changes (
  approver_id uuid not null, member_id uuid not null, changed_by uuid not null,
  changed_at timestamptz not null default now()
);
alter table private.legacy_approver_changes enable row level security;
revoke all on private.legacy_approver_changes from public,anon,authenticated;

-- Release only the legacy directory entry. No document, step or role is edited.
create function public.admin_release_legacy_approver(p_user_id uuid,p_approver_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare addr text;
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
    where id=p_approver_id and active and lower(btrim(email))=lower(btrim(addr));
  if not found then raise exception '지정 상태가 바뀌었습니다. 다시 점검해 주세요.'; end if;
  insert into private.legacy_approver_changes(approver_id,member_id,changed_by)
    values(p_approver_id,p_user_id,auth.uid());
end;
$$;
revoke all on function public.admin_release_legacy_approver(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_release_legacy_approver(uuid,uuid) to authenticated;
