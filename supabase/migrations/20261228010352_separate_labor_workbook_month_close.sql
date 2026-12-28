-- No template grants or backfill. A project override wins over a personal common grant.
insert into public.permission_definitions
  (permission_key,area_code,menu_code,action_code,action_label,action_rank,is_sensitive,area_label,menu_label,is_preparing)
values ('labor.statement.close','labor','statement','close','월마감 및 다음 달 이월',70,false,'노임 관리','노임 월마감',false)
on conflict (permission_key) do nothing;

create or replace function public.labor_workbook_can_close_v1(p_project text)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_effect text;
begin
  -- Retain the original membership, active account and write checks for every role.
  if v_user is null or public.labor_statement_access_v1(p_project,true) is not true then
    return false;
  end if;
  select role into v_role from public.user_profiles where auth_user_id = v_user;
  if v_role in ('최고관리자','관리자') then return true; end if;
  if public.labor_statement_access_v1(p_project,false) is not true then return false; end if;
  select o.effect into v_effect
  from public.user_permission_overrides_v2 o
  join public.user_access_settings_v2 s on s.auth_user_id = o.auth_user_id
  where o.auth_user_id = v_user and o.permission_key = 'labor.statement.close'
    and o.scope_key in ('*',p_project)
  order by (o.scope_key = p_project) desc limit 1;
  return coalesce(v_effect = 'allow',false);
end;
$$;
revoke all on function public.labor_workbook_can_close_v1(text) from public, anon;
grant execute on function public.labor_workbook_can_close_v1(text) to authenticated;

-- The v1 RPC delegates to v2. Replace only the entry guard and keep all financial logic intact.
do $migration$
declare
  definition text := pg_get_functiondef('public.close_labor_workbook_month_v2(text,bigint,jsonb,jsonb,text)'::regprocedure);
  old_guard text := $old$if not public.labor_statement_access_v1(p_project,true) then raise exception '마감 권한이 없습니다.' using errcode='42501'; end if;$old$;
  new_guard text := $new$if public.labor_workbook_can_close_v1(p_project) is not true then raise exception '이 현장의 노임 월마감 권한이 없습니다.' using errcode='42501'; end if;$new$;
begin
  if strpos(definition,old_guard)>0 then
    execute replace(definition,old_guard,new_guard);
  elsif strpos(definition,new_guard)=0 then
    raise exception 'Unexpected labor workbook close guard';
  end if;
end;
$migration$;

-- Direct archive writes require the same permission as both RPCs.
alter policy workbook_month_insert on public.labor_workbook_months
  with check (closed_by=auth.uid() and public.labor_workbook_can_close_v1(project_name));
