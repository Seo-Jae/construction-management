-- The report, its H-column notes and spare cells can be written by different
-- statements in one save. The first "before" and final "after" form one event.
-- Deliberately no backfill, and no FK to a user or report that might be removed.
create table public.daily_report_history (
  id bigint generated always as identity primary key,
  project_name text not null,
  date text not null,
  change_tx bigint not null default txid_current(),
  changed_at timestamptz not null default clock_timestamp(),
  actor_id uuid,
  actor_name text not null,
  actor_role text not null,
  before_state jsonb,
  after_state jsonb,
  before_count integer generated always as (coalesce(jsonb_array_length(before_state->'workers'), 0)) stored,
  after_count integer generated always as (coalesce(jsonb_array_length(after_state->'workers'), 0)) stored,
  action text generated always as (
    case
      when after_state is null then '삭제'
      when after_state->>'todayTask' = '작업없음' and after_state->'workers' = '[]'::jsonb
        and (before_state->>'todayTask' is distinct from '작업없음'
             or before_state->'workers' <> '[]'::jsonb) then '작업 없음'
      when before_state is null and after_state->>'status' = 'closed' then '등록·마감'
      when before_state is null then '최초 등록'
      when before_state->>'status' is distinct from after_state->>'status' then
        case when after_state->>'status' = 'closed' then '마감' else '마감 취소' end
      when before_state->'workers' is distinct from after_state->'workers' then '명단 수정'
      when before_state#>'{sheet,remarks}' is distinct from after_state#>'{sheet,remarks}'
        or before_state#>'{sheet,loose}' is distinct from after_state#>'{sheet,loose}' then '비고 수정'
      else '일보 수정'
    end
  ) stored,
  unique (project_name, date, change_tx)
);
create index daily_report_history_lookup on public.daily_report_history(project_name, date, id desc);
alter table public.daily_report_history enable row level security;
revoke all on public.daily_report_history from public, anon, authenticated;
grant select (id, project_name, date, changed_at, actor_name, actor_role, action,
              before_count, after_count, before_state, after_state)
  on public.daily_report_history to authenticated;

-- Check the live profile in addition to the same per-site policy as daily_reports.
create function site_guard.can_review_daily_history()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    public.is_active_super_admin() is true or exists (
      select 1 from public.user_profiles
      where auth_user_id = auth.uid() and role = '관리자' and coalesce(account_status, 'active') = 'active'
    )
  )
$$;
revoke all on function site_guard.can_review_daily_history() from public, anon, authenticated;
grant execute on function site_guard.can_review_daily_history() to authenticated;
create policy daily_history_read on public.daily_report_history for select to authenticated
  using ((select site_guard.can_review_daily_history())
    and project_name in (select site_guard.projects_for('daily_read'))
    and before_state is distinct from after_state);

-- Snapshot only fields used by the report. A supplied author_email is never
-- used to identify the editor. Ignore metadata-only saves (e.g. manualProcess).
create function site_guard.daily_history_state(report jsonb, sheet jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select case when report is not null then jsonb_build_object(
    'status', coalesce(report->>'status','open'),
    'todayTask', coalesce(report->>'today_task',''),
    'tomorrowTask', coalesce(report->>'tomorrow_task',''),
    'tasks', coalesce(nullif(report->'tasks','null'::jsonb),'[]'::jsonb),
    'workers', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', coalesce(w->>'id','saved-' || (pos - 1)),
        'workerRef', nullif(w->>'workbookWorkerId',''),
        'name', coalesce(w->>'name',''), 'job', coalesce(w->>'job',''),
        'process', coalesce(nullif(w->>'process',''),w->>'job',''),
        'location', coalesce(w->>'location',''),
        'workContent', coalesce(w->>'workContent',w->>'work_content',''),
        'day', coalesce(w->>'day','1'), 'night', coalesce(w->>'night','0'),
        'remark', nullif(w->>'remark','')
      )) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(report->'workers') = 'array'
        then report->'workers' else '[]'::jsonb end) with ordinality as roster(w,pos)
    ),'[]'::jsonb),
    'sheet', coalesce(sheet,'{}'::jsonb)
  ) end
$$;
revoke all on function site_guard.daily_history_state(jsonb,jsonb) from public, anon, authenticated;

-- This non-API trigger alone can append. Keep the original before_state if
-- both a roster and its sheet are updated in the same database transaction.
create function site_guard.capture_daily_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  editor text;
  editor_role text;
  prior jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  current_value jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  target record;
  old_part jsonb;
  new_part jsonb;
  other_part jsonb;
  previous_state jsonb;
  saved_state jsonb;
begin
  if actor is not null then
    select nullif(btrim(u.manager_name),''), u.role into editor, editor_role
    from public.user_profiles u where u.auth_user_id = actor;
  end if;
  -- A key move is a removal and an addition. Never show either site's
  -- previous data in the other site's history.
  for target in
    select distinct item->>'project_name' as project, item->>'date' as day
    from (values (prior),(current_value)) as parts(item)
    where item->>'project_name' is not null and item->>'date' is not null
  loop
    old_part := case when prior->>'project_name' = target.project and prior->>'date' = target.day then prior end;
    new_part := case when current_value->>'project_name' = target.project and current_value->>'date' = target.day then current_value end;
    if tg_table_name = 'daily_reports' then
      select n.payload into other_part from public.daily_report_sheet_notes n
      where n.project_name = target.project and n.date = target.day;
      previous_state := site_guard.daily_history_state(old_part,other_part);
      saved_state := site_guard.daily_history_state(new_part,other_part);
    else
      select to_jsonb(d) into other_part from public.daily_reports d
      where d.project_name = target.project and d.date = target.day;
      -- Parent deletion already captured its notes before the FK cascade.
      if other_part is null then continue; end if;
      previous_state := site_guard.daily_history_state(other_part,old_part->'payload');
      saved_state := site_guard.daily_history_state(other_part,new_part->'payload');
    end if;
    if previous_state is not distinct from saved_state then continue; end if;
    insert into public.daily_report_history
      (project_name,date,actor_id,actor_name,actor_role,before_state,after_state)
    values (target.project,target.day,actor,
      coalesce(editor,case when actor is null then '시스템' else '이름 미등록' end),
      coalesce(editor_role,''),previous_state,saved_state)
    on conflict (project_name,date,change_tx) do update set after_state = excluded.after_state;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;
revoke all on function site_guard.capture_daily_history() from public, anon, authenticated;
create trigger daily_history_save after insert or update on public.daily_reports
  for each row execute function site_guard.capture_daily_history();
create trigger daily_history_delete before delete on public.daily_reports
  for each row execute function site_guard.capture_daily_history();
create trigger daily_history_notes after insert or update or delete on public.daily_report_sheet_notes
  for each row execute function site_guard.capture_daily_history();
notify pgrst, 'reload schema';
