-- Keep free-form cells outside the roster, task list and legacy daily report API.
create table public.daily_report_sheet_notes (
  project_name text not null,
  date text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (project_name, date),
  foreign key (date, project_name) references public.daily_reports(date, project_name) on delete cascade
);
alter table public.daily_report_sheet_notes enable row level security;
revoke all on public.daily_report_sheet_notes from public, anon, authenticated;
grant select, insert, update on public.daily_report_sheet_notes to authenticated;

create policy sheet_read on public.daily_report_sheet_notes for select to authenticated
  using (public.report_user_can_access_project(project_name)
    and public.dashboard_permission_effective_v52_13('construction.daily_report.view',project_name));

create policy sheet_create on public.daily_report_sheet_notes for insert to authenticated
  with check (public.report_user_can_access_project(project_name)
    and public.dashboard_permission_effective_v52_13('construction.daily_report.view',project_name)
    and (public.dashboard_permission_effective_v52_13('construction.daily_report.create',project_name)
      or public.dashboard_permission_effective_v52_13('construction.daily_report.edit',project_name))
    and exists (select 1 from public.daily_reports d where d.date=daily_report_sheet_notes.date
      and d.project_name=daily_report_sheet_notes.project_name and d.status is distinct from 'closed'));

create policy sheet_edit on public.daily_report_sheet_notes for update to authenticated
  using (public.report_user_can_access_project(project_name)
    and public.dashboard_permission_effective_v52_13('construction.daily_report.view',project_name)
    and public.dashboard_permission_effective_v52_13('construction.daily_report.edit',project_name)
    and exists (select 1 from public.daily_reports d where d.date=daily_report_sheet_notes.date
      and d.project_name=daily_report_sheet_notes.project_name and d.status is distinct from 'closed'));

-- A rejected note or roster must roll back both writes. Do not overwrite task fields.
create function public.save_daily_report_with_sheet(p_project text, p_date text, p_workers jsonb, p_sheet jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or not public.report_user_can_access_project(p_project)
    or not public.dashboard_permission_effective_v52_13('construction.daily_report.view',p_project)
    or jsonb_typeof(p_workers) is distinct from 'array' then
    raise exception '출력일보 작성 권한과 명단을 확인해 주세요.';
  end if;
  insert into public.daily_reports as d (project_name,date,workers,author_email,tasks,today_task,tomorrow_task,status)
    values (p_project,p_date,p_workers,auth.jwt()->>'email','[]'::jsonb,'','','open')
  on conflict (date,project_name) do update set
    workers=excluded.workers, author_email=excluded.author_email,
    today_task=case when jsonb_array_length(p_workers)>0 and d.today_task='작업없음' then '' else d.today_task end,
    tomorrow_task=case when jsonb_array_length(p_workers)>0 and d.today_task='작업없음' and d.tomorrow_task='작업없음' then '' else d.tomorrow_task end
    where d.status is distinct from 'closed'
      and public.dashboard_permission_effective_v52_13('construction.daily_report.edit',p_project);
  if not found then raise exception '마감 상태와 출력일보 수정 권한을 확인해 주세요.'; end if;
  insert into public.daily_report_sheet_notes(project_name,date,payload)
    values (p_project,p_date,p_sheet)
  on conflict (project_name,date) do update set payload=excluded.payload;
end;
$$;
revoke all on function public.save_daily_report_with_sheet(text,text,jsonb,jsonb) from public, anon;
grant execute on function public.save_daily_report_with_sheet(text,text,jsonb,jsonb) to authenticated;
