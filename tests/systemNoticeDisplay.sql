-- Run after the display-target migration. All test writes roll back.
begin;
select set_config('request.jwt.claim.sub', (
  select auth_user_id::text from public.user_profiles where role = '최고관리자' and account_status = 'active' limit 1
), true) is not null as has_admin;
select set_config('request.test.staff', (
  select auth_user_id::text from public.user_profiles where role = '담당자' and account_status = 'active' limit 1
), true) is not null as has_staff;
set local role authenticated;
do $$
begin
  if not public.system_notice_is_admin() then raise exception 'Need an active administrator'; end if;
  insert into public.system_notice_posts (category, title, summary, content)
    values ('공지', 'test-default-' || txid_current(), 'summary', 'body');
  insert into public.system_notice_posts (category, title, summary, content, display_target, is_published)
    values ('공지', 'test-login-' || txid_current(), 'summary', 'body', 'login', true),
           ('공지', 'test-both-' || txid_current(), 'summary', 'body', 'both', true),
           ('공지', 'test-hidden-' || txid_current(), 'summary', 'body', 'both', false);
  begin
    update public.system_notice_posts set display_target = 'invalid' where title = 'test-login-' || txid_current();
    raise exception 'Invalid target accepted';
  exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub', current_setting('request.test.staff'), true) is not null as staff;
do $$
begin
  if (select count(*) from public.system_notice_posts where title like 'test-%-' || txid_current()
      and display_target in ('both','dashboard')) <> 2 then raise exception 'Dashboard mismatch'; end if;
  update public.system_notice_posts set display_target = 'both' where title = 'test-default-' || txid_current();
  if found then raise exception 'Staff changed the display target'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true) is not null as anonymous;
set local role anon;
do $$
begin
  perform count(*) from storage.objects where bucket_id = 'system-notice-images';
  if exists (select 1 from storage.objects where bucket_id = 'profile-photos') then
    raise exception 'Guest could list employee photos';
  end if;
  if (select count(*) from public.system_notice_posts where title like 'test-%-' || txid_current()) <> 2
    or exists (select 1 from public.system_notice_posts where title = 'test-default-' || txid_current())
    then raise exception 'Anonymous exposure'; end if;
end $$;
reset role;
update public.system_notice_posts set display_target = 'dashboard' where title = 'test-login-' || txid_current();
set local role anon;
do $$
begin
  if exists (select 1 from public.system_notice_posts where title = 'test-login-' || txid_current())
    then raise exception 'Visibility change ignored'; end if;
end $$;
rollback;
