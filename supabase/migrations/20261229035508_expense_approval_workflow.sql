-- One immutable report per submission. The expense table remains the source for drafting.
alter table public.report_documents drop constraint report_documents_type_check,
  add constraint report_documents_type_check check (report_type in ('weekly','proposal','labor','expense'));
create unique index expense_one_live_report on public.report_documents(report_key)
  where report_type='expense' and status in ('pending','approved');
create unique index expense_submission_round on public.report_documents(report_key,current_round)
  where report_type='expense';

-- Limit receipt details to participants, even if other site reports are visible.
create function public.expense_report_visible_v1(p_doc uuid) returns boolean
language sql stable security definer set search_path=pg_catalog as $$
  select exists(select from public.report_documents d where d.id=p_doc and
    (d.report_type<>'expense' or (public.current_account_is_active() and
     (d.author_user_id=auth.uid() or exists(select from public.report_document_approval_steps s
       where s.document_id=d.id and s.approver_user_id=auth.uid())))))
$$;
revoke all on function public.expense_report_visible_v1(uuid) from public,anon;
grant execute on function public.expense_report_visible_v1(uuid) to authenticated;
create policy expense_report_participant on public.report_documents as restrictive for select to authenticated
  using (report_type<>'expense' or public.expense_report_visible_v1(id));
create policy expense_step_participant on public.report_document_approval_steps as restrictive for select to authenticated
  using (public.expense_report_visible_v1(document_id));

-- Only the workflow functions can set a final status. Keep the existing draft RPCs.
create policy expense_draft_insert on public.expense_resolutions as restrictive for insert to authenticated
  with check (status='draft' and created_by=auth.uid());
create policy expense_draft_update on public.expense_resolutions as restrictive for update to authenticated
  using (status in ('draft','rejected')) with check (status in ('draft','rejected'));

create function private.guard_expense_source() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_op='DELETE' then
    if old.status<>'draft' or exists(select from public.report_documents
      where report_type='expense' and report_key=old.id::text) then
      raise exception '결재 이력이 있는 지출결의서는 삭제할 수 없습니다.';
    end if;
    return old;
  end if;
  if (old.id,old.created_by) is distinct from (new.id,new.created_by)
    or (old.status='rejected' and (new.project_name<>old.project_name or auth.uid() is distinct from old.created_by))
    or (new.status=old.status and old.status in ('submitted','approved')) then
    raise exception '작성자와 결재 상태를 확인하세요. 이 문서는 변경할 수 없습니다.';
  end if;
  if new.status is distinct from old.status and not (
    (old.status in ('draft','rejected') and new.status='submitted') or
    (old.status='submitted' and new.status in ('approved','rejected')
      and (to_jsonb(old)-'status'-'updated_at')=(to_jsonb(new)-'status'-'updated_at'))
  ) then raise exception '허용되지 않는 지출결의서 상태 변경입니다.'; end if;
  return new;
end $$;
create trigger expense_source_lock before update or delete on public.expense_resolutions
  for each row execute function private.guard_expense_source();

create function private.guard_expense_items() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare parent_id uuid; source public.expense_resolutions%rowtype;
begin
  if tg_op='UPDATE' and new.resolution_id is distinct from old.resolution_id then
    raise exception '지출 항목의 원본을 변경할 수 없습니다.';
  end if;
  parent_id:=case when tg_op='DELETE' then old.resolution_id else new.resolution_id end;
  select * into source from public.expense_resolutions where id=parent_id for update;
  if found and (source.status in ('submitted','approved') or
    (source.status='rejected' and source.created_by is distinct from auth.uid())) then
    raise exception '결재 중이거나 승인된 지출내역은 변경할 수 없습니다.';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger expense_item_lock before insert or update or delete on public.expense_resolution_items
  for each row execute function private.guard_expense_items();

-- Show ineligible designees without dropping them from the proposed route.
create function public.expense_reviewers_v1(p_project text)
returns table(user_id uuid,full_name text,position_name text,approval_order integer,reason text,can_receive boolean)
language sql stable security definer set search_path=pg_catalog as $$
  select r.*,public.labor_permission_allowed_v52_33(r.user_id,'approval.inbox.view','') is true
  from public.designated_report_approvers_v1(p_project,'expense') r order by r.approval_order
$$;
revoke all on function public.expense_reviewers_v1(text) from public,anon;
grant execute on function public.expense_reviewers_v1(text) to authenticated;

create function public.submit_expense_resolution_v1(
  p_request_id uuid,p_resolution_id uuid,p_expected_updated_at timestamptz,p_project_name text,
  p_expense_month date,p_claim_date date,p_claimant_name text,p_items jsonb,p_ids uuid[],p_expected_total numeric
) returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare
  source public.expense_resolutions%rowtype;
  actor public.user_profiles%rowtype;
  saved uuid; round_no integer; snapshot jsonb; inserted integer;
begin
  if p_request_id is null or approval_preferences.allowed(p_project_name,'expense') is not true then
    raise exception '지출결의서 작성 권한을 확인하세요.' using errcode='42501';
  end if;
  select * into actor from public.user_profiles where auth_user_id=auth.uid() and account_status='active';
  if not found then raise exception '사용 가능한 작성자 계정이 아닙니다.'; end if;
  if p_resolution_id is not null then
    select * into source from public.expense_resolutions where id=p_resolution_id for update;
    if not found or source.created_by is distinct from auth.uid() or source.project_name<>p_project_name then
      raise exception '본인이 작성한 지출결의서만 상신할 수 있습니다.' using errcode='42501';
    end if;
    if source.status not in ('draft','rejected') or source.updated_at is distinct from p_expected_updated_at then
      raise exception '문서가 변경되었거나 이미 상신되었습니다. 목록에서 다시 열어 주세요.';
    end if;
  end if;
  if exists(select from unnest(p_ids) a(id) where
    public.labor_permission_allowed_v52_33(a.id,'approval.inbox.view','') is not true) then
    raise exception '결재함 접근 권한이 없는 결재자가 있습니다. 회원 관리에서 권한을 확인하세요.';
  end if;

  -- Save, validate the live ranked line, and capture persisted totals in one transaction.
  saved:=public.save_expense_with_line_v1(p_resolution_id,p_project_name,p_expense_month,
    p_claim_date,p_claimant_name,p_items,p_ids);
  select * into strict source from public.expense_resolutions where id=saved;
  if source.total_amount<=0 or source.total_amount is distinct from p_expected_total then
    raise exception '저장된 청구 합계와 화면 금액이 다릅니다. 사용내역을 확인하세요.';
  end if;
  select coalesce(max(current_round),0)+1 into round_no from public.report_documents
    where report_type='expense' and report_key=saved::text;
  select jsonb_build_object('round',round_no,'month',to_char(source.expense_month,'YYYY-MM'),
    'claimDate',source.claim_date,'claimantName',source.claimant_name,'total',source.total_amount,
    'items',jsonb_agg(to_jsonb(i)-'id'-'resolution_id'-'created_at' order by i.sort_order,i.id))
    into snapshot from public.expense_resolution_items i where i.resolution_id=saved;
  insert into public.report_documents(id,report_type,report_key,project_name,title,author_user_id,author_name,
    author_position,payload,status,current_round,submitted_at,created_at,updated_at)
  values(p_request_id,'expense',saved::text,p_project_name,
    '지출결의서 · '||(snapshot->>'month')||' · '||source.claimant_name||' · '||round_no||'차',
    auth.uid(),coalesce(actor.manager_name,''),actor.position_title,snapshot,'pending',round_no,now(),now(),now());
  insert into public.report_document_approval_steps(document_id,approval_round,step_order,approver_user_id,
    approver_name,approver_position,status,created_at)
  select p_request_id,round_no,s.n,p.auth_user_id,coalesce(p.manager_name,''),p.position_title,
    case when s.n=1 then 'pending' else 'waiting' end,now()
    from unnest(p_ids) with ordinality s(uid,n)
    join public.user_profiles p on p.auth_user_id=s.uid and p.account_status='active' order by s.n;
  get diagnostics inserted=row_count;
  if inserted<>cardinality(p_ids) or inserted=0 then raise exception '결재선을 다시 확인해 주세요.'; end if;
  update public.expense_resolutions set status='submitted' where id=saved;
  return p_request_id;
end $$;
revoke all on function public.submit_expense_resolution_v1(uuid,uuid,timestamptz,text,date,date,text,jsonb,uuid[],numeric) from public,anon;
grant execute on function public.submit_expense_resolution_v1(uuid,uuid,timestamptz,text,date,date,text,jsonb,uuid[],numeric) to authenticated;

-- Reuse the inbox's existing per-step authorization, sequencing and row locks.
create function private.guard_expense_decision() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if exists(select from public.report_documents where id=old.document_id and report_type='expense') then
    if old.status<>'pending' or old.approver_user_id is distinct from auth.uid() or
      public.labor_permission_allowed_v52_33(auth.uid(),'approval.inbox.view','') is not true then
      raise exception '현재 결재자와 결재함 권한을 확인하세요.' using errcode='42501';
    end if;
    if new.status='rejected' and nullif(btrim(new.comment),'') is null then
      raise exception '반려 사유를 입력해 주세요.';
    end if;
  end if;
  return new;
end $$;
create trigger expense_step_decision before update on public.report_document_approval_steps
  for each row when (new.status in ('approved','rejected') and old.status is distinct from new.status)
  execute function private.guard_expense_decision();

create function private.sync_expense_decision() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_op='DELETE' then raise exception '지출결의서 결재 이력은 삭제할 수 없습니다.'; end if;
  if old.status<>'pending' or new.status not in ('pending','approved','rejected') or
    (to_jsonb(old)-'status'-'completed_at'-'updated_at') is distinct from
    (to_jsonb(new)-'status'-'completed_at'-'updated_at') then
    raise exception '상신된 지출결의서 원본은 변경할 수 없습니다.';
  end if;
  if new.status in ('approved','rejected') then
    update public.expense_resolutions set status=new.status
      where id=old.report_key::uuid and status='submitted' and created_by=old.author_user_id;
    if not found then raise exception '지출결의서의 현재 상태를 확인하세요.'; end if;
  end if;
  return new;
end $$;
create trigger expense_decision_sync before update or delete on public.report_documents
  for each row when (old.report_type='expense') execute function private.sync_expense_decision();
revoke all on function private.guard_expense_source(),private.guard_expense_items(),
  private.guard_expense_decision(),private.sync_expense_decision() from public,anon,authenticated;

-- Keep the existing retention policy for every other report type.
do $$
declare src text:=pg_get_functiondef('public.purge_expired_approved_report_documents()'::regprocedure);
begin
  if strpos(src,'where document.status = ''approved''')=0 then raise exception 'Review report retention change'; end if;
  execute replace(src,'where document.status = ''approved''',
    'where document.report_type <> ''expense'' and document.status = ''approved''');
end $$;
