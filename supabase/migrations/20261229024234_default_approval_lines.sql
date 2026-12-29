-- A personal preset is independent of document rows and approval history.
create schema approval_preferences;
revoke all on schema approval_preferences from public, anon;
grant usage on schema approval_preferences to authenticated;

create table approval_preferences.lines (
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_name text not null check (project_name <> '' and project_name=btrim(project_name)),
  report_type text not null check (report_type in ('proposal','labor')),
  approvers uuid[] not null check (cardinality(approvers) between 1 and 3
    and array_ndims(approvers)=1 and array_lower(approvers,1)=1 and not owner_id=any(approvers)),
  primary key (owner_id, project_name, report_type)
);
alter table approval_preferences.lines enable row level security;
revoke all on approval_preferences.lines from public, anon, authenticated;
grant select, insert, delete, update(approvers) on approval_preferences.lines to authenticated;

create function approval_preferences.allowed(site text, kind text) returns boolean
language sql stable security invoker set search_path='' as $$
  select auth.uid() is not null and public.current_account_is_active()
    and nullif(btrim(site),'') is not null and site=btrim(site)
    and case kind
      when 'labor' then public.labor_statement_access_v1(site,false) and public.labor_statement_access_v1(site,true)
      when 'proposal' then public.labor_permission_allowed_v52_33(auth.uid(),'report.proposal.view',site)
      else false end
$$;

-- Match each request dialog's existing eligibility rules. Missing, duplicate and
-- inactive IDs cannot silently reduce the number of reviewers.
create function approval_preferences.valid_line(site text, kind text, ids uuid[]) returns boolean
language sql stable security invoker set search_path='' as $$
  select cardinality(ids) between 1 and 3 and not auth.uid()=any(ids)
    and cardinality(ids) = case kind
      when 'labor' then (select count(distinct user_id) from public.labor_approval_candidates_v1(site) where user_id=any(ids))
      when 'proposal' then (select count(distinct user_id) from public.list_report_approval_candidates() where user_id=any(ids))
      else 0 end
$$;
revoke all on all functions in schema approval_preferences from public, anon;
grant execute on all functions in schema approval_preferences to authenticated;

create policy own_line on approval_preferences.lines for all to authenticated
  using (owner_id=(select auth.uid()) and approval_preferences.allowed(project_name,report_type))
  with check (owner_id=(select auth.uid()) and approval_preferences.allowed(project_name,report_type)
    and approval_preferences.valid_line(project_name,report_type,approvers));

create function public.get_default_approval_line_v1(p_project text,p_type text) returns uuid[]
language sql stable security invoker set search_path='' as $$
  select coalesce((select approvers from approval_preferences.lines
    where owner_id=auth.uid() and project_name=p_project and report_type=p_type),'{}'::uuid[])
$$;

-- Only an explicit empty array clears the preset. Reject a stale settings screen.
create function public.set_default_approval_line_v1(p_project text,p_type text,p_ids uuid[],p_expected uuid[])
returns uuid[] language plpgsql security invoker set search_path='' as $$
begin
  if approval_preferences.allowed(p_project,p_type) is not true then
    raise exception '현장과 문서 작성 권한을 확인하세요.' using errcode='42501';
  end if;
  if p_ids is null or (cardinality(p_ids)>0 and
      approval_preferences.valid_line(p_project,p_type,p_ids) is not true) then
    raise exception '현재 선택 가능한 결재자를 중복 없이 1~3명 지정하세요.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_type||':'||p_project,0));
  if public.get_default_approval_line_v1(p_project,p_type) is distinct from p_expected then
    raise exception '다른 창에서 대표 결재선이 변경됐습니다. 결재 창을 다시 열어 주세요.';
  end if;
  if cardinality(p_ids)=0 then
    delete from approval_preferences.lines
      where owner_id=auth.uid() and project_name=p_project and report_type=p_type;
  else
    insert into approval_preferences.lines(owner_id,project_name,report_type,approvers)
      values(auth.uid(),p_project,p_type,p_ids)
    on conflict(owner_id,project_name,report_type) do update set approvers=excluded.approvers;
  end if;
  return p_ids;
end $$;
revoke all on function public.get_default_approval_line_v1(text,text),
  public.set_default_approval_line_v1(text,text,uuid[],uuid[]) from public,anon;
grant execute on function public.get_default_approval_line_v1(text,text),
  public.set_default_approval_line_v1(text,text,uuid[],uuid[]) to authenticated;
