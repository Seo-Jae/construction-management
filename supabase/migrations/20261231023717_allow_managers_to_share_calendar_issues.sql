-- Changes only calendar publication. Project access, notice permissions and
-- existing individual calendar grants continue to be checked independently.
create or replace function public.main_calendar_issue_can_share_all_projects(p_project_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.main_calendar_issue_can_access_project(p_project_name)
    and (
      public.permission_phase2_is_super_admin()
      or exists (
        select 1
        from public.user_profiles profile
        where profile.auth_user_id = auth.uid()
          and coalesce(lower(trim(profile.account_status)), 'active') = 'active'
          and lower(trim(profile.role)) in ('관리자', 'admin', 'administrator')
      )
      or exists (
        select 1
        from public.user_special_permissions_v2 special_permission
        where special_permission.auth_user_id = auth.uid()
          and special_permission.permission_key = 'common.main.calendar_issue_global_share'
      )
    );
$$;
