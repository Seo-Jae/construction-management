-- Stage the read-only review separately from changes to account deletion.
create function private.review_member_links(p_user_id uuid)
returns jsonb language sql stable security invoker set search_path = pg_catalog as $$
  with source as (
    select item from jsonb_array_elements(private.member_removal_plan(p_user_id)) item
    where item->>'code' not in ('weekly_reports','weekly_overviews','labor_workbooks',
      'labor_workbook_months','attendance_qr_display_sessions','attendance_qr_tokens','approval_directory')
  ), documents as (
    select 'weekly_reports' as code, project_name as project, week_start::text as period,
      id::text as record_id, status is distinct from 'completed' as blocks
    from public.weekly_reports where author_user_id=p_user_id
    union all
    select 'weekly_overviews',null,week_start::text,id::text,false
    from public.weekly_overviews where updated_by=p_user_id
    union all
    select 'labor_workbooks',project_name,snapshot->>'month',null,false
    from public.labor_workbooks where updated_by=p_user_id
    union all
    select 'labor_workbook_months',project_name,month,null,false
    from public.labor_workbook_months where closed_by=p_user_id
    union all
    select 'attendance_qr_display_sessions',project_name,null,null,revoked_at is null and expires_at>now()
    from public.attendance_qr_display_sessions where created_by=p_user_id
    union all
    select 'attendance_qr_tokens',project_name,null,null,expires_at>now()
    from public.attendance_qr_tokens where issued_by=p_user_id
  ), combined as (
    select item from source
    union all
    select jsonb_strip_nulls(jsonb_build_object('kind',case when blocks then 'action' else 'retain' end,
      'code',code,'project',project,'period',period,'recordId',record_id,'count',count(*)))
    from documents group by code,project,period,record_id,blocks
    union all
    select jsonb_build_object('kind','action','code','approval_directory','count',1,
      'recordId',a.id,'position',a.position,'order',a.approval_order)
    from public.approval_approvers a join auth.users u on lower(btrim(a.email))=lower(btrim(u.email))
    where u.id=p_user_id and a.active
  )
  select coalesce(jsonb_agg(item order by item->>'code',item->>'project',item->>'period' desc),'[]'::jsonb)
  from combined
$$;
revoke all on function private.review_member_links(uuid) from public, anon, authenticated;

create function public.admin_precheck_user_deletion_v2(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare items jsonb;
begin
  perform private.check_removal_target(p_user_id);
  items:=private.review_member_links(p_user_id);
  return jsonb_build_object('userId',p_user_id,'canDelete',not (items @> '[{"kind":"action"}]'),
    'items',coalesce((select jsonb_agg(i - 'col') from jsonb_array_elements(items) i),'[]'::jsonb));
end;
$$;
revoke all on function public.admin_precheck_user_deletion_v2(uuid) from public, anon, authenticated;
grant execute on function public.admin_precheck_user_deletion_v2(uuid) to authenticated;
