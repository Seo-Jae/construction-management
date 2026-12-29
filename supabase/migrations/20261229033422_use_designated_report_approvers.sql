-- Document defaults are independent of submitted rounds and personal presets.
alter table approval_preferences.lines drop constraint lines_report_type_check,
  add constraint lines_report_type_check check (report_type in ('proposal','labor','expense'));

create or replace function approval_preferences.allowed(site text,kind text) returns boolean
language sql stable security invoker set search_path='' as $$
  select auth.uid() is not null and public.current_account_is_active()
    and nullif(btrim(site),'') is not null and site=btrim(site)
    and case kind
      when 'labor' then public.labor_statement_access_v1(site,false) and public.labor_statement_access_v1(site,true)
      when 'proposal' then public.labor_permission_allowed_v52_33(auth.uid(),'report.proposal.view',site)
      when 'expense' then public.expense_resolution_can_access_project(site)
      else false end
$$;

-- Only return identifying data for eligible, active members. Never match by display name.
create function public.designated_report_approvers_v1(p_project text,p_type text)
returns table(user_id uuid,full_name text,position_name text,approval_order integer,reason text)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  if p_type not in ('proposal','expense') or approval_preferences.allowed(p_project,p_type) is not true then
    raise exception '결재자를 조회할 권한이 없습니다.' using errcode='42501';
  end if;
  return query
    with matched as (
      select a.approval_order as rank_no, p.auth_user_id as uid, p.manager_name as member_name,
        coalesce(nullif(btrim(p.position_title),''),nullif(btrim(a.position),''),'직급 미등록') as job,
        case when p.auth_user_id is null then '계정 미연결'
          when p.auth_user_id=auth.uid() then '본인 제외'
          when p.account_status is distinct from 'active' then '사용 불가'
          when count(*) over (partition by a.approval_order)>1 or
               count(*) over (partition by p.auth_user_id)>1 then '중복 지정' end as issue
      from public.approval_approvers a
      left join auth.users u on lower(btrim(u.email))=nullif(lower(btrim(a.email)),'')
      left join public.user_profiles p on p.auth_user_id=u.id
      where a.active and a.approval_order>0
    )
    select case when issue is null then uid end,
      case when issue is null then coalesce(nullif(btrim(member_name),''),'성명 미등록') end,
      case when issue is null then job end, rank_no, issue
    from matched order by rank_no;
end $$;
revoke all on function public.designated_report_approvers_v1(text,text) from public,anon;
grant execute on function public.designated_report_approvers_v1(text,text) to authenticated;

create or replace function approval_preferences.valid_line(site text,kind text,ids uuid[]) returns boolean
language sql stable security invoker set search_path='' as $$
  select cardinality(ids) between 1 and 3 and not auth.uid()=any(ids)
    and cardinality(ids) = case
      when kind='labor' then (select count(distinct user_id) from public.labor_approval_candidates_v1(site) where user_id=any(ids))
      when kind in ('proposal','expense') then (select count(distinct user_id) from public.designated_report_approvers_v1(site,kind) where user_id=any(ids))
      else 0 end
$$;

-- Store only a deliberately chosen expense draft line. Unchanged drafts follow the live directory.
alter table public.expense_resolutions add column draft_approver_ids uuid[];

create function public.save_expense_with_line_v1(p_resolution_id uuid,p_project_name text,
  p_expense_month date,p_claim_date date,p_claimant_name text,p_items jsonb,p_ids uuid[])
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare saved uuid;
begin
  if approval_preferences.allowed(p_project_name,'expense') is not true then
    raise exception '지출결의서 작성 권한을 확인하세요.' using errcode='42501';
  end if;
  if p_resolution_id is not null then
    perform 1 from public.expense_resolutions where id=p_resolution_id and project_name=p_project_name
      and status in ('draft','rejected') for update;
    if not found then raise exception '작성 중이거나 반려된 문서만 변경할 수 있습니다.'; end if;
  end if;
  lock table public.approval_approvers in share mode;
  if approval_preferences.valid_line(p_project_name,'expense',p_ids) is not true then
    raise exception '결재자 지정이 변경됐습니다. 결재선을 다시 확인하세요.';
  end if;
  saved:=public.save_expense_resolution(p_resolution_id,p_project_name,p_expense_month,p_claim_date,p_claimant_name,p_items);
  update public.expense_resolutions set draft_approver_ids=p_ids where id=saved;
  return saved;
end $$;
revoke all on function public.save_expense_with_line_v1(uuid,text,date,date,text,jsonb,uuid[]) from public,anon;
grant execute on function public.save_expense_with_line_v1(uuid,text,date,date,text,jsonb,uuid[]) to authenticated;

-- Direct writes to the draft field must obey the same membership and state checks.
create function private.check_expense_draft_line() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_op='UPDATE' and new.draft_approver_ids is not distinct from old.draft_approver_ids then
    return new;
  end if;
  if new.status not in ('draft','rejected') or (tg_op='UPDATE' and old.status not in ('draft','rejected')) then
    raise exception '진행 중이거나 완료된 결재선은 변경할 수 없습니다.';
  end if;
  if new.draft_approver_ids is not null and
     approval_preferences.valid_line(new.project_name,'expense',new.draft_approver_ids) is not true then
    raise exception '결재자 지정을 다시 확인하세요.';
  end if;
  return new;
end $$;
revoke all on function private.check_expense_draft_line() from public,anon,authenticated;
create trigger check_expense_draft_line before insert or update of draft_approver_ids on public.expense_resolutions
  for each row execute function private.check_expense_draft_line();
