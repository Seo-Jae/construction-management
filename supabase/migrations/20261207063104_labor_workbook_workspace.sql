create table public.labor_workbooks (
  project_name text primary key,
  snapshot jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id)
);
create table public.labor_workbook_months (
  project_name text not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  snapshot jsonb not null,
  closed_at timestamptz not null default now(),
  closed_by uuid not null references auth.users(id),
  primary key(project_name, month)
);
alter table public.labor_workbooks enable row level security;
alter table public.labor_workbook_months enable row level security;
revoke all on public.labor_workbooks, public.labor_workbook_months from anon, authenticated;
grant select, insert, update on public.labor_workbooks to authenticated;
grant select, insert on public.labor_workbook_months to authenticated;
create policy workbook_read on public.labor_workbooks for select to authenticated using (public.labor_statement_access_v1(project_name,false));
create policy workbook_insert on public.labor_workbooks for insert to authenticated with check (public.labor_statement_access_v1(project_name,true) and updated_by=auth.uid());
create policy workbook_update on public.labor_workbooks for update to authenticated using (public.labor_statement_access_v1(project_name,true)) with check (public.labor_statement_access_v1(project_name,true) and updated_by=auth.uid());
create policy workbook_month_read on public.labor_workbook_months for select to authenticated using (public.labor_statement_access_v1(project_name,false));
create policy workbook_month_insert on public.labor_workbook_months for insert to authenticated with check (public.labor_statement_access_v1(project_name,true) and closed_by=auth.uid());

create function public.save_labor_workbook_v1(p_project text,p_snapshot jsonb,p_expected_revision bigint)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_row public.labor_workbooks%rowtype; v_key text;
begin
  if not public.labor_statement_access_v1(p_project,true) then raise exception '수정 권한이 없습니다.' using errcode='42501'; end if;
  if p_snapshot->>'schema' is distinct from '1' or coalesce(p_snapshot->>'month','') !~ '^\d{4}-(0[1-9]|1[0-2])$' or octet_length(p_snapshot::text)>15000000 then raise exception '노임 문서 형식 또는 크기를 확인하세요.'; end if;
  foreach v_key in array array['basis','workers','payroll','expenses','adjustments','units','specialFloors','teams','payments'] loop
    if jsonb_typeof(p_snapshot->v_key) is distinct from 'array' or jsonb_array_length(p_snapshot->v_key)>15000 then raise exception '문서 목록 형식 또는 행 수 오류: %',v_key; end if;
  end loop;
  foreach v_key in array array['ledger','split','allocations','costs','rates','formats'] loop
    if jsonb_typeof(p_snapshot->v_key) is distinct from 'object' then raise exception '문서 설정 형식 오류: %',v_key; end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
  select * into v_row from public.labor_workbooks where project_name=p_project for update;
  if coalesce(v_row.revision,0) is distinct from p_expected_revision then raise exception '다른 창에서 노임 문서가 변경되었습니다. 현재 내용을 다운로드한 뒤 다시 열어 주세요.' using errcode='40001'; end if;
  if v_row.project_name is not null and v_row.snapshot->>'month' is distinct from p_snapshot->>'month' then raise exception '작성월 변경은 월마감 기능을 사용하세요.'; end if;
  if exists(select 1 from public.labor_workbook_months where project_name=p_project and month>=p_snapshot->>'month') then raise exception '이미 마감된 월은 수정할 수 없습니다.'; end if;
  insert into public.labor_workbooks(project_name,snapshot,revision,updated_by)
  values(p_project,p_snapshot,p_expected_revision+1,auth.uid())
  on conflict(project_name) do update set snapshot=excluded.snapshot,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=now()
  returning * into v_row;
  return jsonb_build_object('revision',v_row.revision,'updated_at',v_row.updated_at);
end $$;
revoke all on function public.save_labor_workbook_v1(text,jsonb,bigint) from public,anon;
grant execute on function public.save_labor_workbook_v1(text,jsonb,bigint) to authenticated;

create function public.close_labor_workbook_month_v1(p_project text,p_expected_revision bigint,p_posting jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_row public.labor_workbooks%rowtype; s jsonb; v_next jsonb; v_month text; v_next_month text;
  item jsonb; entry jsonb; v_ledger jsonb := '{}'::jsonb; v_qty numeric; v_prev numeric; v_rate numeric;
  v_claim numeric:=0; v_pay numeric:=0; v_gross numeric; v_days numeric; v_exp numeric:=0; v_adj numeric:=0;
  v_meal numeric:=0; v_post jsonb; v_costs jsonb; k text; v_value numeric; v_payroll jsonb:='[]'::jsonb; v_units jsonb:='[]'::jsonb; v_status jsonb;
begin
  if not public.labor_statement_access_v1(p_project,true) then raise exception '마감 권한이 없습니다.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
  select * into v_row from public.labor_workbooks where project_name=p_project for update;
  if not found or v_row.revision is distinct from p_expected_revision then raise exception '문서가 변경되었습니다. 다시 불러온 뒤 마감하세요.' using errcode='40001'; end if;
  s:=v_row.snapshot;v_month:=s->>'month';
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
  if v_post is distinct from p_posting then raise exception '투입비 계산이 변경되었습니다. 다시 확인하세요.'; end if;
  for item in select value from jsonb_array_elements(s->'units') loop
    select coalesce(jsonb_object_agg(key,case when value='2'::jsonb then '1'::jsonb else value end),'{}') into v_status from jsonb_each(coalesce(item->'status','{}'));
    v_units:=v_units||jsonb_build_array(item||jsonb_build_object('status',v_status));
  end loop;
  v_costs:=coalesce(s->'costs','{}')||jsonb_build_object(v_month,coalesce(s->'costs'->v_month,'{}')||v_post);
  insert into public.labor_workbook_months(project_name,month,snapshot,closed_by) values(p_project,v_month,s||jsonb_build_object('costs',v_costs),auth.uid());
  v_next_month:=to_char((v_month||'-01')::date+interval '1 month','YYYY-MM');
  v_next:=s||jsonb_build_object('month',v_next_month,'ledger',v_ledger,'payroll',v_payroll,'split','{}'::jsonb,'expenses','[]'::jsonb,'adjustments','[]'::jsonb,'payments','[]'::jsonb,'units',v_units,'costs',v_costs);
  update public.labor_workbooks set snapshot=v_next,revision=revision+1,updated_by=auth.uid(),updated_at=now() where project_name=p_project returning * into v_row;
  return jsonb_build_object('snapshot',v_next,'revision',v_row.revision,'closed_month',v_month);
end $$;
revoke all on function public.close_labor_workbook_month_v1(text,bigint,jsonb) from public,anon;
grant execute on function public.close_labor_workbook_month_v1(text,bigint,jsonb) to authenticated;
