-- The Data API should expose only an invoker entry point. Keep the guarded,
-- locking implementation outside the exposed schemas and retain its original ACL.
alter function public.save_building_setup_v199(text,jsonb) set schema site_guard;
grant usage on schema site_guard to service_role;
revoke all on function site_guard.save_building_setup_v199(text,jsonb) from public, anon;
grant execute on function site_guard.save_building_setup_v199(text,jsonb) to authenticated, service_role;

create function public.save_building_setup_v199(p_project text, p_changes jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select site_guard.save_building_setup_v199(p_project,p_changes)
$$;
revoke all on function public.save_building_setup_v199(text,jsonb) from public, anon;
grant execute on function public.save_building_setup_v199(text,jsonb) to authenticated, service_role;
notify pgrst, 'reload schema';
