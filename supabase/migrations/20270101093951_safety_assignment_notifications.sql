-- A private invalidation, never a copy of a site, worker, permission or finding.
-- Authorization is recomputed on every read by get_safety_workspace.
set local lock_timeout = '5s';
create policy safety_assignment_receiver on realtime.messages for select to authenticated
using (extension='broadcast'
  and (select realtime.topic()) = 'safety-assignments:' || (select auth.uid())::text
  and topic=(select realtime.topic()));

create function site_guard.signal_safety_assignments() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  recipient uuid:=case when tg_op='DELETE' then old.auth_user_id else new.auth_user_id end;
  prior uuid:=case when tg_op='UPDATE' then old.auth_user_id end;
  target uuid;
begin
  for target in select distinct id from unnest(array[recipient,prior]) id where id is not null loop
    if tg_table_name='user_access_settings_v2' then
      if not ((tg_op<>'INSERT' and old.permission_template_code='hq_safety_portal') or
              (tg_op<>'DELETE' and new.permission_template_code='hq_safety_portal')) then continue; end if;
    elsif not exists(select 1 from public.user_profiles p where p.auth_user_id=target and p.safety_only)
      then continue;
    end if;
    -- A single save replaces the member's assignment rows. One post-commit
    -- wakeup is sufficient irrespective of how many rows that save touches.
    if current_setting('site_guard.safety_notified',true) is distinct from target::text then
      perform realtime.send('{}'::jsonb,'refresh','safety-assignments:'||target::text,true);
      perform set_config('site_guard.safety_notified',target::text,true);
    end if;
  end loop;
  return null;
end $$;
revoke all on function site_guard.signal_safety_assignments() from public,anon,authenticated;
create trigger signal_safety_project_assignment after insert or delete or update of
  auth_user_id,project_name,is_active,access_start_date,access_end_date on public.user_project_access_v2
for each row execute function site_guard.signal_safety_assignments();
create trigger signal_safety_assignment_scope after insert or delete or update of
  auth_user_id,permission_template_code,access_scope,department_code on public.user_access_settings_v2
for each row execute function site_guard.signal_safety_assignments();
