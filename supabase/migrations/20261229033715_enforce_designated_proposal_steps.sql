-- Enforce the directory even for old clients. Never revalidate actions on existing steps.
create function private.check_new_proposal_reviewer() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare site text;
begin
  select d.project_name into site from public.report_documents d
    where d.id=new.document_id and d.report_type='proposal';
  if found then
    lock table public.approval_approvers in share mode;
    if approval_preferences.valid_line(site,'proposal',array[new.approver_user_id]) is not true then
      raise exception '결재자 지정이 변경됐습니다. 결재선을 다시 확인하세요.';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.check_new_proposal_reviewer() from public,anon,authenticated;
create trigger check_new_proposal_reviewer before insert on public.report_document_approval_steps
  for each row execute function private.check_new_proposal_reviewer();
