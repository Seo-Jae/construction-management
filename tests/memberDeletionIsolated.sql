-- Run with psql -f in an empty, disposable database only.
\set ON_ERROR_STOP on
begin;
-- Isolated empty PostgreSQL only. The first statement must fail on an ERP database.
create schema auth;
create role anon;
create role authenticated;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql as $$ select current_setting('test.actor')::uuid $$;
create table public.user_profiles(auth_user_id uuid primary key, manager_name text,role text);
create function public.is_active_super_admin() returns boolean language sql as $$ select exists(select 1 from public.user_profiles where auth_user_id=auth.uid() and role='최고관리자') $$;
create table public.user_access_sessions(auth_user_id uuid not null references auth.users on delete cascade);
create table public.user_access_audit_log_v2(target_user_id uuid not null references auth.users on delete cascade,changed_by uuid references auth.users);
create table public.deleted_user_account_audit(target_user_id uuid,target_email text,target_name text,target_role text,deleted_by uuid);
create table public.labor_project_access(user_email text,active boolean,updated_at timestamptz);
create table public.report_documents(id int,status text,author_user_id uuid,current_round int);
create table public.report_document_approval_steps(document_id int,approval_round int,approver_user_id uuid,status text);
create table public.approval_requests(id int,status text,requester_user_id uuid not null references auth.users,current_approver_email text);
create table public.approval_steps(request_id int,approver_email text,status text);
create table public.approval_approvers(email text,active boolean);
create table public.organization_chart_nodes(profile_user_id uuid references auth.users on delete set null, is_active boolean);
create table public.user_account_events(target_user_id uuid);
create table public.daily_reports(author_email text);
create table public.messenger_room_members(user_id uuid not null references auth.users on delete cascade);
create table public.messenger_user_preferences(user_id uuid not null references auth.users on delete cascade);
create table public.messenger_messages(sender_id uuid references auth.users on delete set null,sender_name text,body text);
create table public.future_work(owner uuid not null references auth.users on delete cascade);
create table public.weekly_reports(project_name text,author_user_id uuid not null references auth.users);

\ir ../supabase/migrations/20261229024106_admin_account_deletion_preflight.sql

do $test$
declare
  admin_id uuid:=gen_random_uuid(); member_id uuid:=gen_random_uuid();
  addr text:='qa@example.invalid'; result jsonb;
begin
  insert into auth.users values(admin_id,'admin@example.invalid'),(member_id,addr);
  insert into public.user_profiles values(admin_id,'Admin','최고관리자'),(member_id,'Member','담당자');
  perform set_config('test.actor',member_id::text,true);
  begin
    perform public.admin_precheck_user_deletion(admin_id);
    raise exception 'unauthorized';
  exception when insufficient_privilege then null; end;
  perform set_config('test.actor',admin_id::text,true);
  begin
    perform public.admin_precheck_user_deletion(admin_id);
    raise exception 'self';
  exception when raise_exception then if sqlerrm not like '%본인%' then raise; end if; end;
  insert into public.user_access_sessions select member_id from generate_series(1,10);
  insert into public.user_access_audit_log_v2 values(member_id,member_id);
  insert into public.user_account_events select member_id from generate_series(1,10);
  insert into public.labor_project_access values(upper(addr),true,now());
  insert into public.messenger_room_members values(member_id),(member_id);
  insert into public.messenger_user_preferences values(member_id);
  insert into public.messenger_messages select member_id,'Member','kept' from generate_series(1,70);
  result:=public.admin_precheck_user_deletion(member_id);
  if not result @> '{"canDelete":true,"items":[{"code":"messenger_room_members","count":2,"kind":"cleanup"},{"code":"messenger_messages","count":70,"kind":"retain"},{"code":"user_access_sessions","count":10,"kind":"retain"},{"code":"labor_grant","count":1,"kind":"cleanup"}]}' then raise exception 'wrong preview %',result; end if;
  insert into public.organization_chart_nodes values(member_id,true);
  insert into public.future_work values(member_id);
  insert into public.weekly_reports values('Site A',member_id),('Site B',member_id);
  insert into public.report_documents values(1,'pending',admin_id,2);
  insert into public.report_document_approval_steps values(1,2,member_id,'waiting');
  result:=public.admin_precheck_user_deletion(member_id);
  if not result @> '{"canDelete":false,"items":[{"code":"org_profile","kind":"action"},{"code":"approval_pending","kind":"action"},{"code":"weekly_reports","kind":"action","project":"Site A","count":1},{"code":"weekly_reports","kind":"action","project":"Site B","count":1},{"code":"future_work","kind":"action"}]}' then raise exception 'wrong blockers %',result; end if;
  begin
    perform public.admin_delete_user_account(member_id,addr);
    raise exception 'race';
  exception when raise_exception then if sqlerrm not like '필수 업무%' then raise; end if; end;
  if exists(select from public.deleted_user_account_audit) or (select count(*) from public.messenger_room_members)<>2 then raise exception 'mutated'; end if;
  update public.organization_chart_nodes set profile_user_id=null where profile_user_id=member_id;
  update public.report_documents set status='approved' where id=1;
  update public.future_work set owner=admin_id where owner=member_id;
  update public.weekly_reports set author_user_id=admin_id where author_user_id=member_id;
  begin
    perform public.admin_delete_user_account(member_id,'wrong');
    raise exception 'wrong email';
  exception when raise_exception then if sqlerrm not like '삭제 확인 이메일%' then raise; end if; end;
  perform public.admin_delete_user_account(member_id,addr);
  if (select count(*) from public.messenger_messages where sender_name='Member' and body='kept' and sender_id is null)<>70
    or (select count(*) from public.user_access_sessions where archived_user_id=member_id)<>10
    or not exists(select from public.user_access_audit_log_v2 where archived_target_user_id=member_id and archived_changed_by=member_id)
    or exists(select from public.labor_project_access where active)
    or exists(select from public.messenger_room_members)
    or exists(select from public.messenger_user_preferences)
    or not exists(select from public.deleted_user_account_audit where target_user_id=member_id and deleted_by=admin_id)
    or (select count(*) from public.user_account_events)<>10
    then raise exception 'history or cleanup'; end if;
end $test$;
alter table public.weekly_reports add column week_start date, add column status text, add column id uuid default gen_random_uuid();
alter table public.approval_approvers add column id uuid, add column position text, add column approval_order int, add column updated_at timestamptz;
create table public.weekly_overviews(id uuid default gen_random_uuid(),week_start date,updated_by uuid not null references auth.users);
create table public.labor_workbooks(project_name text,snapshot jsonb,updated_by uuid not null references auth.users);
create table public.labor_workbook_months(project_name text,month text,closed_by uuid not null references auth.users);
create table public.attendance_qr_tokens(project_name text,expires_at timestamptz,issued_by uuid not null references auth.users on delete cascade);
create table public.attendance_qr_display_sessions(project_name text,expires_at timestamptz,revoked_at timestamptz,created_by uuid not null references auth.users on delete cascade);
\ir ../supabase/migrations/20261229025701_member_history_and_review_links.sql
\ir ../supabase/migrations/20261229025745_preserve_historical_member_keys.sql
alter table public.user_profiles add column account_status text default 'active';
\ir ../supabase/migrations/20261229032305_restore_legacy_approver.sql
do $test$
declare
  su uuid:=gen_random_uuid(); member uuid:=gen_random_uuid(); directory uuid:=gen_random_uuid();
  addr text:='review@example.invalid'; result jsonb;
begin
  insert into auth.users values(su,'operator@example.invalid'),(member,addr);
  insert into public.user_profiles values(su,'Operator','최고관리자'),(member,'Member','담당자');
  insert into public.approval_approvers(email,id,active,approval_order) values(addr,directory,true,2);
  insert into public.weekly_reports values('A',member,'2026-07-12','completed');
  insert into public.weekly_overviews(week_start,updated_by) values('2026-08-23',member);
  insert into public.labor_workbooks values('A','{"month":"2025-12"}',member);
  insert into public.labor_workbook_months values('A','2025-11',member);
  insert into public.attendance_qr_display_sessions values('A',now()-interval '1 day',null,member);
  insert into public.attendance_qr_tokens values('A',now()+interval '1 day',member);
  perform set_config('test.actor',member::text,true);
  begin
    perform public.admin_release_legacy_approver(su,directory);
    raise exception 'release by staff';
  exception when insufficient_privilege then null; end;
  perform set_config('test.actor',su::text,true);
  result:=public.admin_precheck_user_deletion_v2(member);
  if not result @> '{"canDelete":false,"items":[{"code":"weekly_reports","kind":"retain","period":"2026-07-12"},{"code":"weekly_overviews","kind":"retain","period":"2026-08-23"},{"code":"approval_directory","kind":"action"},{"code":"attendance_qr_display_sessions","kind":"retain"},{"code":"attendance_qr_tokens","kind":"action"}]}' then raise exception 'review %',result; end if;
  insert into public.report_documents values(18,'pending',su,1);
  insert into public.report_document_approval_steps values(18,1,member,'waiting');
  begin
    perform public.admin_release_legacy_approver(member,directory);
    raise exception 'pending released';
  exception when raise_exception then if sqlerrm not like '진행 중인%' then raise; end if; end;
  update public.report_documents set status='approved' where id=18;
  perform public.admin_release_legacy_approver(member,directory);
  if not exists(select from private.legacy_approver_changes where approver_id=directory and changed_by=su)
    or exists(select from public.approval_approvers where id=directory and active) then raise exception 'missing release'; end if;
  result:=public.admin_precheck_user_deletion_v2(member);
  if not result @> '{"releasedApprovers":[{"order":2,"occupied":false,"inactiveMember":false}]}'
    or result @> '{"items":[{"code":"approval_directory"}]}' then raise exception 'released state %',result; end if;
  perform set_config('test.actor',member::text,true);
  begin
    perform public.admin_restore_legacy_approver(member,directory,2,now());
    raise exception 'staff restored';
  exception when insufficient_privilege then null; end;
  perform set_config('test.actor',su::text,true);
  begin
    perform public.admin_restore_legacy_approver(member,directory,3,now());
    raise exception 'changed rank';
  exception when raise_exception then if sqlerrm not like '지정 상태%' then raise; end if; end;
  begin
    perform public.admin_restore_legacy_approver(member,directory,2,now()-interval '1 day');
    raise exception 'stale release';
  exception when raise_exception then if sqlerrm not like '지정 상태%' then raise; end if; end;
  begin
    update public.user_profiles set account_status='disabled' where auth_user_id=member;
    perform public.admin_restore_legacy_approver(member,directory,2,now());
    raise exception 'disabled restored';
  exception when raise_exception then if sqlerrm not like '사용 중인%' then raise; end if; end;
  begin
    insert into public.approval_approvers(email,id,active,approval_order) values('other@example.invalid',gen_random_uuid(),true,2);
    if not public.admin_precheck_user_deletion_v2(member) @> '{"releasedApprovers":[{"occupied":true}]}' then raise exception 'missing conflict'; end if;
    perform public.admin_restore_legacy_approver(member,directory,2,now());
    raise exception 'rank collision';
  exception when raise_exception then if sqlerrm not like '기존 순위%' then raise; end if; end;
  perform public.admin_restore_legacy_approver(member,directory,2,now());
  if not public.admin_precheck_user_deletion_v2(member) @> '{"releasedApprovers":[],"items":[{"code":"approval_directory","order":2}]}'
    or not exists(select from private.legacy_approver_changes where member_id=member and action='restore' and approval_order=2)
    or not exists(select from public.report_document_approval_steps where document_id=18 and approver_user_id=member and status='waiting')
    then raise exception 'restore failed'; end if;
  begin
    perform public.admin_restore_legacy_approver(member,directory,2,now());
    raise exception 'duplicate restore';
  exception when raise_exception then if sqlerrm not like '지정 상태%' then raise; end if; end;
  perform public.admin_release_legacy_approver(member,directory);
  begin
    perform public.admin_delete_user_account(member,addr);
    raise exception 'active QR ignored';
  exception when raise_exception then if sqlerrm not like '필수 업무%' then raise; end if; end;
  update public.attendance_qr_tokens set expires_at=now() where issued_by=member;
  if not public.admin_precheck_user_deletion(member) @> '{"canDelete":true}' then raise exception 'still blocked'; end if;
  perform public.admin_delete_user_account(member,addr);
  if not exists(select from public.weekly_reports where author_user_id=member and status='completed')
    or not exists(select from public.weekly_overviews where updated_by=member)
    or not exists(select from public.labor_workbooks where updated_by=member and snapshot='{"month":"2025-12"}')
    or not exists(select from public.labor_workbook_months where closed_by=member)
    or not exists(select from public.attendance_qr_tokens where issued_by=member)
    or not exists(select from public.attendance_qr_display_sessions where created_by=member)
    then raise exception 'history changed'; end if;
  begin
    insert into public.labor_workbooks values('B','{}',member);
    raise exception 'deleted author reused';
  exception when foreign_key_violation then null; end;
end $test$;
rollback;
