-- Compare the original editable fields under the row lock, including the notes sidecar.
-- No backfill or permission changes to existing tables. RLS applies to every statement.
create function public.write_daily_checked_v1(p_project text, p_date text, p_expected jsonb,
    p_action text, p_workers jsonb default null, p_sheet jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  d public.daily_reports%rowtype;
  notes jsonb;
  existing boolean;
  conflict_msg constant text := '다른 창에서 일보가 변경되었습니다. 입력 내용을 따로 보관하고 최신 일보를 다시 열어 주세요.';
begin
  if auth.uid() is null or p_action is null or p_action not in ('save','no_work','close','open')
    or (p_action='save' and (jsonb_typeof(p_workers) is distinct from 'array'
      or jsonb_typeof(p_sheet) is distinct from 'object')) then
    raise exception '일보 작성 정보와 권한을 확인해 주세요.';
  end if;
  select * into d from public.daily_reports where project_name=p_project and date=p_date for update;
  existing:=found;
  if existing then
    select payload into notes from public.daily_report_sheet_notes where project_name=p_project and date=p_date;
    if jsonb_build_object('id',d.id,'status',d.status,'workers',d.workers,'tasks',d.tasks,
      'today_task',d.today_task,'tomorrow_task',d.tomorrow_task,'notes',notes) is distinct from p_expected then
      raise exception using errcode='PT409', message=conflict_msg;
    end if;
    if p_action in ('save','no_work') and d.status='closed' then raise exception '이미 마감된 일보입니다.'; end if;
    if p_action in ('close','open') then
      update public.daily_reports set status=case when p_action='open' then 'open' else 'closed' end
        where id=d.id returning * into d;
    elsif p_action='no_work' then
      update public.daily_reports set status='closed',workers='[]',tasks='[]',today_task='작업없음',
        tomorrow_task='작업없음',author_email=auth.jwt()->>'email' where id=d.id returning * into d;
    else
      update public.daily_reports set workers=p_workers,author_email=auth.jwt()->>'email',
        today_task=case when jsonb_array_length(p_workers)>0 and today_task='작업없음' then '' else today_task end,
        tomorrow_task=case when jsonb_array_length(p_workers)>0 and today_task='작업없음' and tomorrow_task='작업없음'
          then '' else tomorrow_task end where id=d.id returning * into d;
    end if;
    if not found then raise exception '일보 수정 권한을 확인해 주세요.'; end if;
  else
    if p_expected is not null then raise exception using errcode='PT409', message=conflict_msg; end if;
    insert into public.daily_reports(project_name,date,author_email,status,workers,tasks,today_task,tomorrow_task)
      values(p_project,p_date,auth.jwt()->>'email',case when p_action in ('close','no_work') then 'closed' else 'open' end,
      case when p_action='save' then p_workers else '[]'::jsonb end,'[]',
      case when p_action='no_work' then '작업없음' else '' end,
      case when p_action='no_work' then '작업없음' else '' end)
      on conflict(date,project_name) do nothing returning * into d;
    if not found then raise exception using errcode='PT409', message=conflict_msg; end if;
  end if;
  if p_action='save' and coalesce(notes,'{}'::jsonb)<>p_sheet then
    insert into public.daily_report_sheet_notes(project_name,date,payload) values(p_project,p_date,p_sheet)
      on conflict(project_name,date) do update set payload=excluded.payload;
    notes:=p_sheet;
  end if;
  return jsonb_build_object('id',d.id,'status',d.status,'workers',d.workers,'tasks',d.tasks,
    'today_task',d.today_task,'tomorrow_task',d.tomorrow_task,'notes',notes);
end $$;
revoke all on function public.write_daily_checked_v1(text,text,jsonb,text,jsonb,jsonb) from public,anon;
grant execute on function public.write_daily_checked_v1(text,text,jsonb,text,jsonb,jsonb) to authenticated;
