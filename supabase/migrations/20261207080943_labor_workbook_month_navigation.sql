-- Keep editable months separately from immutable closed-month snapshots.
create table public.labor_workbook_drafts (
 project_name text not null, month text not null check(month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 snapshot jsonb not null, updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id), primary key(project_name,month)
);
alter table public.labor_workbook_drafts enable row level security;
revoke all on public.labor_workbook_drafts from anon,authenticated;
grant select,insert,update on public.labor_workbook_drafts to authenticated;
create policy workbook_draft_read on public.labor_workbook_drafts for select to authenticated using(public.labor_statement_access_v1(project_name,false));
create policy workbook_draft_insert on public.labor_workbook_drafts for insert to authenticated with check(public.labor_statement_access_v1(project_name,true) and updated_by=auth.uid());
create policy workbook_draft_update on public.labor_workbook_drafts for update to authenticated using(public.labor_statement_access_v1(project_name,true)) with check(public.labor_statement_access_v1(project_name,true) and updated_by=auth.uid());

create function public.switch_labor_workbook_month_v1(p_project text,p_month text,p_expected_revision bigint)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.labor_workbooks%rowtype; target jsonb; people jsonb;
begin
 if auth.uid() is null or not public.labor_statement_access_v1(p_project,true) then raise exception '수정 권한이 없습니다.' using errcode='42501'; end if;
 if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception '작성월을 확인하세요.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
 select * into r from public.labor_workbooks where project_name=p_project for update;
 if not found or r.revision is distinct from p_expected_revision then raise exception '다른 창에서 문서가 변경되었습니다. 다시 열어 주세요.' using errcode='40001'; end if;
 if p_month=r.snapshot->>'month' then return jsonb_build_object('snapshot',r.snapshot,'revision',r.revision); end if;
 if exists(select 1 from public.labor_workbook_months where project_name=p_project and month>=p_month) then raise exception '마감된 월은 마감본으로 조회하세요. 마감 이전 월을 새로 작성할 수 없습니다.'; end if;
 insert into public.labor_workbook_drafts(project_name,month,snapshot,updated_by)
 values(p_project,r.snapshot->>'month',r.snapshot,auth.uid()) on conflict(project_name,month)
 do update set snapshot=excluded.snapshot,updated_at=now(),updated_by=excluded.updated_by;
 select snapshot into target from public.labor_workbook_drafts where project_name=p_project and month=p_month;
 if target is null then
  -- A new month carries shared setup, never another month's attendance/payments.
  target:=(r.snapshot-'systemConstruction')||jsonb_build_object('month',p_month,'payroll','[]'::jsonb,'split','{}'::jsonb,'expenses','[]'::jsonb,'adjustments','[]'::jsonb,'payments','[]'::jsonb,'ledger','{}'::jsonb);
 end if;
 -- Keep registered workers available in every editable month; preserve target-only IDs.
 select coalesce(jsonb_agg(value order by value->>'id'),'[]') into people from (
  select distinct on (value->>'id') value from (
   select value,0 priority from jsonb_array_elements(r.snapshot->'workers')
   union all select value,1 priority from jsonb_array_elements(target->'workers')
  ) w order by value->>'id',priority
 ) merged;
 target:=target||jsonb_build_object('workers',people);
 update public.labor_workbooks set snapshot=target,revision=revision+1,updated_by=auth.uid(),updated_at=now() where project_name=p_project returning * into r;
 return jsonb_build_object('snapshot',r.snapshot,'revision',r.revision);
end $$;
revoke all on function public.switch_labor_workbook_month_v1(text,text,bigint) from public,anon;
grant execute on function public.switch_labor_workbook_month_v1(text,text,bigint) to authenticated;

create or replace function public.close_labor_workbook_month_v1(p_project text,p_expected_revision bigint,p_posting jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_row public.labor_workbooks%rowtype; s jsonb; v_next jsonb; v_month text; v_next_month text;
  item jsonb; entry jsonb; v_ledger jsonb := '{}'::jsonb; v_qty numeric; v_prev numeric; v_rate numeric;
  v_claim numeric:=0; v_pay numeric:=0; v_gross numeric; v_days numeric; v_exp numeric:=0; v_adj numeric:=0;
  v_meal numeric:=0; v_post jsonb; v_costs jsonb; k text; v_value numeric; v_payroll jsonb:='[]'::jsonb; v_units jsonb:='[]'::jsonb; v_status jsonb; v_workers jsonb:='[]'::jsonb; v_draft jsonb;
begin
  if not public.labor_statement_access_v1(p_project,true) then raise exception '마감 권한이 없습니다.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
  select * into v_row from public.labor_workbooks where project_name=p_project for update;
  if not found or v_row.revision is distinct from p_expected_revision then raise exception '문서가 변경되었습니다. 다시 불러온 뒤 마감하세요.' using errcode='40001'; end if;
  s:=v_row.snapshot;v_month:=s->>'month';
  if exists(select 1 from public.labor_workbook_months where project_name=p_project and month>=v_month) then raise exception '이후 월이 이미 마감되어 있습니다.'; end if;
  if jsonb_array_length(s->'basis')=0 then raise exception '계약·실행내역이 없습니다.'; end if;
  for item in select value from jsonb_array_elements(s->'basis') loop
    entry:=coalesce(s->'ledger'->(item->>'id'),'{}');
    v_qty:=coalesce(nullif(entry->>'current',''),'0')::numeric;v_prev:=coalesce(nullif(entry->>'previous',''),'0')::numeric;
    v_rate:=coalesce(nullif(item->>'execution_labor',''),'0')::numeric;
    if v_qty<0 or v_prev<0 or v_qty+v_prev>coalesce(nullif(item->>'execution_quantity',''),'0')::numeric+0.00001 then raise exception '기성수량 범위를 확인하세요: %',item->>'item_name'; end if;
    v_claim:=v_claim+v_qty*v_rate;
    if replace(item->>'item_name',' ','')='식대' then v_meal:=v_meal+v_qty*v_rate; end if;
    v_ledger:=v_ledger||jsonb_build_object(item->>'id',jsonb_build_object('previous',v_qty+v_prev,'previousAmount',coalesce(nullif(entry->>'previousAmount','')::numeric,v_prev*v_rate)+v_qty*v_rate,'current',''));
  end loop;
  for item in select value from jsonb_array_elements(s->'payroll') loop
    select coalesce(sum(coalesce(nullif(value #>> '{}',''),'0')::numeric),0) into v_days from jsonb_array_elements(coalesce(item->'days','[]'));
    v_rate:=coalesce(nullif(item->>'rate',''),'0')::numeric;
    if v_days<0 or (v_days>0 and v_rate<=0) then raise exception '출역과 일당을 확인하세요.'; end if;
    if not exists(select 1 from jsonb_array_elements(s->'workers') w where w->>'id'=item->>'workerId' and nullif(btrim(w->>'name'),'') is not null) then raise exception '근로자 정보가 없습니다.'; end if;
    v_gross:=v_days*v_rate;entry:=coalesce(s->'split'->(item->>'id'),'{}');
    v_pay:=v_pay+v_gross-coalesce(nullif(entry->>'lodging',''),'0')::numeric-coalesce(nullif(entry->>'meal',''),'0')::numeric-coalesce(nullif(entry->>'construction',''),'0')::numeric;
    v_payroll:=v_payroll||jsonb_build_array(jsonb_build_object('id',item->'id','workerId',item->'workerId','process',item->'process','rate',item->'rate','days','[]'::jsonb));
  end loop;
  v_post:=jsonb_build_object('25',0,'26',0,'27',0,'28',0);
  for item in select value from jsonb_array_elements(s->'expenses') loop
    v_value:=coalesce(nullif(item->>'amount',''),'0')::numeric-coalesce(nullif(item->>'lodging',''),'0')::numeric-coalesce(nullif(item->>'meal',''),'0')::numeric-coalesce(nullif(item->>'construction',''),'0')::numeric;
    k:=case item->>'category' when '지게차' then '25' when '숙소' then '26' when '생수' then '27' when '렌탈' then '28' end;
    if k is null and v_value<>0 then raise exception '경비 분류를 확인하세요.'; end if;
    if k is not null then v_post:=jsonb_set(v_post,array[k],to_jsonb((v_post->>k)::numeric+v_value)); end if;
    v_exp:=v_exp+v_value;
  end loop;
  for item in select value from jsonb_array_elements(s->'adjustments') loop
    v_adj:=v_adj+coalesce(nullif(item->>'amount',''),'0')::numeric-coalesce(nullif(item->>'lodging',''),'0')::numeric-coalesce(nullif(item->>'meal',''),'0')::numeric-coalesce(nullif(item->>'construction',''),'0')::numeric;
  end loop;
  if abs(v_claim-v_pay-v_exp+v_adj)>0.000001 then raise exception '금회 기성금액과 노임분할표 지급합계가 일치하지 않습니다.'; end if;
  if jsonb_array_length(s->'payroll')=0 and jsonb_array_length(s->'expenses')=0 and v_claim=0 then raise exception '마감할 입력자료가 없습니다.'; end if;
  v_meal:=v_meal-(v_post->>'27')::numeric;
  if v_meal<0 then raise exception '식대가 생수 경비보다 작습니다.'; end if;
  v_post:=v_post||jsonb_build_object('19',v_meal,'18',v_pay-v_adj-v_meal);
  foreach k in array array['18','19','25','26','27','28'] loop
    if p_posting->>k is null or abs((v_post->>k)::numeric-(p_posting->>k)::numeric)>0.000001 then raise exception '투입비 계산이 변경되었습니다. 다시 확인하세요.'; end if;
  end loop;
  for item in select value from jsonb_array_elements(s->'units') loop
    select coalesce(jsonb_object_agg(key,case when value='2'::jsonb then '1'::jsonb else value end),'{}') into v_status from jsonb_each(coalesce(item->'status','{}'));
    v_units:=v_units||jsonb_build_array(item||jsonb_build_object('status',v_status));
  end loop;
  for item in select value from jsonb_array_elements(s->'workers') loop
    if exists(select 1 from jsonb_array_elements(s->'payroll') p where p->>'workerId'=item->>'id') then
      item:=item||jsonb_build_object('firstMonth',coalesce(nullif(item->>'firstMonth',''),v_month),'lastMonth',v_month,'recordCount',coalesce(nullif(item->>'recordCount',''),'0')::numeric+1);
    end if;
    v_workers:=v_workers||jsonb_build_array(item);
  end loop;
  s:=s||jsonb_build_object('workers',v_workers);
  v_costs:=coalesce(s->'costs','{}')||jsonb_build_object(v_month,coalesce(s->'costs'->v_month,'{}')||v_post);
  insert into public.labor_workbook_months(project_name,month,snapshot,closed_by) values(p_project,v_month,s||jsonb_build_object('costs',v_costs),auth.uid());
  v_next_month:=to_char((v_month||'-01')::date+interval '1 month','YYYY-MM');
  v_next:=s||jsonb_build_object('month',v_next_month,'ledger',v_ledger,'payroll',v_payroll,'split','{}'::jsonb,'expenses','[]'::jsonb,'adjustments','[]'::jsonb,'payments','[]'::jsonb,'units',v_units,'costs',v_costs);
  select snapshot into v_draft from public.labor_workbook_drafts where project_name=p_project and month=v_next_month;
  if v_draft is not null then
    -- Carry only cumulative quantities into an existing draft; keep its current entries.
    for k,entry in select key,value from jsonb_each(v_ledger) loop
      v_draft:=jsonb_set(v_draft,array['ledger',k],coalesce(v_draft->'ledger'->k,'{}')||(entry-'current'));
    end loop;
    v_next:=v_draft||jsonb_build_object('workers',v_workers,'costs',coalesce(v_draft->'costs','{}')||v_costs);
  end if;
  update public.labor_workbooks set snapshot=v_next,revision=revision+1,updated_by=auth.uid(),updated_at=now() where project_name=p_project returning * into v_row;
  return jsonb_build_object('snapshot',v_next,'revision',v_row.revision,'closed_month',v_month);
end $$;
revoke all on function public.close_labor_workbook_month_v1(text,bigint,jsonb) from public,anon;
grant execute on function public.close_labor_workbook_month_v1(text,bigint,jsonb) to authenticated;
