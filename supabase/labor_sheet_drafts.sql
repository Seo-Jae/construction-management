begin;
create table public.labor_sheet_drafts (
  project_name text not null,
  context_key text not null check(length(context_key) between 1 and 64),
  snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and snapshot->>'schema'='1' and jsonb_typeof(snapshot->'rows')='array' and jsonb_array_length(snapshot->'rows') between 1 and 5000 and octet_length(snapshot::text)<=10000000),
  revision integer not null default 1 check(revision>0),
  updated_at timestamptz not null default now(),
  updated_by uuid not null default auth.uid(),
  primary key(project_name,context_key)
);
alter table public.labor_sheet_drafts enable row level security;
revoke all on public.labor_sheet_drafts from public,anon,authenticated;
grant select,insert,update on public.labor_sheet_drafts to authenticated;
create policy labor_sheet_read on public.labor_sheet_drafts for select to authenticated
using(public.labor_statement_access_v1(project_name,false));
create policy labor_sheet_insert on public.labor_sheet_drafts for insert to authenticated
with check(updated_by=(select auth.uid()) and public.labor_statement_access_v1(project_name,false) and public.labor_statement_access_v1(project_name,true));
create policy labor_sheet_update on public.labor_sheet_drafts for update to authenticated
using(public.labor_statement_access_v1(project_name,false) and public.labor_statement_access_v1(project_name,true))
with check(updated_by=(select auth.uid()) and public.labor_statement_access_v1(project_name,false) and public.labor_statement_access_v1(project_name,true));

create function public.save_labor_sheet_draft_v1(p_project text,p_context text,p_snapshot jsonb,p_expected_revision integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_current integer; v_saved public.labor_sheet_drafts%rowtype;
begin
 if not public.labor_statement_access_v1(p_project,false) or not public.labor_statement_access_v1(p_project,true) then raise exception '이 현장의 편집 권한이 없습니다.'; end if;
 if p_context<>'initial' and not exists(select 1 from public.labor_statement_versions where project_name=p_project and id::text=p_context) then raise exception '내역 버전이 올바르지 않습니다.'; end if;
 if p_snapshot is null or p_snapshot->>'schema' is distinct from '1' or jsonb_typeof(p_snapshot->'rows') is distinct from 'array' then raise exception '편집 문서 형식이 올바르지 않습니다.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('labor-sheet:'||p_project||':'||p_context,0));
 select revision into v_current from public.labor_sheet_drafts where project_name=p_project and context_key=p_context for update;
 if coalesce(v_current,0) is distinct from p_expected_revision then raise exception '다른 담당자가 먼저 저장했습니다. 현재 창을 유지하고 최신 문서를 확인해 주세요.'; end if;
 insert into public.labor_sheet_drafts(project_name,context_key,snapshot,revision,updated_by,updated_at)
 values(p_project,p_context,p_snapshot,coalesce(v_current,0)+1,auth.uid(),now())
 on conflict(project_name,context_key) do update set snapshot=excluded.snapshot,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=excluded.updated_at returning * into v_saved;
 return jsonb_build_object('revision',v_saved.revision,'updated_at',v_saved.updated_at);
end;$$;
revoke all on function public.save_labor_sheet_draft_v1(text,text,jsonb,integer) from public,anon;
grant execute on function public.save_labor_sheet_draft_v1(text,text,jsonb,integer) to authenticated;

create function public.apply_labor_statement_v2(p_project text,p_source_file text,p_items jsonb,p_expected_id uuid,p_editor jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_saved jsonb;
begin
 v_saved:=public.apply_labor_statement_v1(p_project,p_source_file,p_items,p_expected_id);
 if p_editor is not null then
   perform public.save_labor_sheet_draft_v1(p_project,v_saved->>'id',p_editor,0);
 end if;
 return v_saved;
end;$$;
revoke all on function public.apply_labor_statement_v2(text,text,jsonb,uuid,jsonb) from public,anon;
grant execute on function public.apply_labor_statement_v2(text,text,jsonb,uuid,jsonb) to authenticated;
commit;