-- Existing posts were public on both screens. New posts opt in to public display.
alter table public.system_notice_posts
  add column display_target text not null default 'both'
  check (display_target in ('dashboard', 'login', 'both'));
alter table public.system_notice_posts alter column display_target set default 'dashboard';

alter policy system_notice_posts_public_select on public.system_notice_posts
  to anon using (is_published and display_target in ('login', 'both'));

alter policy system_notice_posts_admin_select on public.system_notice_posts
  to authenticated using (
    (select public.system_notice_is_admin())
    or (is_published and (display_target in ('login', 'both') or exists (
      select 1 from public.user_profiles p
      where p.auth_user_id = (select auth.uid()) and p.account_status = 'active'
    )))
  );

-- The legacy copies must not expose text withdrawn from the login screen.
alter policy system_notices_public_read on public.system_notices
  using (exists (
    select 1 from public.system_notice_posts post
    where post.legacy_notice_id = system_notices.id::text
      and post.is_published and post.display_target in ('login', 'both')
  ));

-- PostgreSQL checks EXECUTE for all functions in a policy, even for unrelated buckets.
-- Keep the employee-photo guard for members and explicitly deny guest access to photos.
alter policy profile_photos_read_guard on storage.objects to authenticated;
create policy profile_photos_guest_guard on storage.objects as restrictive
  for select to anon using (bucket_id <> 'profile-photos');

-- Authorize each download against the parent post, including after a change of target.
update storage.buckets set public = false where id = 'system-notice-images';
alter policy system_notice_images_public_select on storage.objects
  to anon, authenticated using (
    bucket_id = 'system-notice-images'
    and exists (
      select 1 from public.system_notice_posts post
      where post.is_published and objects.name = any(post.image_paths)
    )
  );
create policy system_notice_images_admin_select on storage.objects
  for select to authenticated using (
    bucket_id = 'system-notice-images' and (select public.system_notice_is_admin())
  );
