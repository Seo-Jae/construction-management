create or replace function public.close_labor_workbook_month_v1(p_project text,p_expected_revision bigint,p_posting jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_row public.labor_workbooks%rowtype; s jsonb; v_next jsonb; v_month text; v_next_month text;
  item jsonb; entry jsonb; v_ledger jsonb := '{}'::jsonb; v_qty numeric; v_prev numeric; v_rate numeric;
  v_claim numeric:=0; v_pay numeric:=0; v_gross numeric; v_days numeric; v_exp numeric:=0; v_adj numeric:=0;
  v_meal numeric:=0; v_post jsonb; v_costs jsonb; k text; v_value numeric; v_payroll jsonb:='[]'::jsonb; v_units jsonb:='[]'::jsonb; v_status jsonb; v_workers jsonb:='[]'::jsonb; v_draft jsonb;
  v_outside_amount numeric; v_outside_expenses jsonb; v_outside_entries jsonb; v_close_summary jsonb;
  v_archived_ledger jsonb; v_outside_entry jsonb; v_outside_qty numeric; v_outside_value numeric;
  v_prior_outside_qty numeric; v_prior_outside_amount numeric; v_previous_amount numeric;
  v_last_ledger jsonb; v_last_entry jsonb; v_last_outside_amount numeric;
  v_direct_entries jsonb:='[]'::jsonb; v_direct_amount numeric:=0; v_direct_carry jsonb;
  v_labor_assignment jsonb; v_labor_payout numeric; v_cost_process text; v_related_process text; v_reason text;
begin
  if not public.labor_statement_access_v1(p_project,true) then raise exception '마감 권한이 없습니다.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
  select * into v_row from public.labor_workbooks where project_name=p_project for update;
  if not found or v_row.revision is distinct from p_expected_revision then raise exception '문서가 변경되었습니다. 다시 불러온 뒤 마감하세요.' using errcode='40001'; end if;
  s:=v_row.snapshot;v_month:=s->>'month';
  if exists(select 1 from public.labor_workbook_months where project_name=p_project and month>=v_month) then raise exception '이후 월이 이미 마감되어 있습니다.'; end if;
  select snapshot->'ledger',
    coalesce(snapshot->'directLaborCarry','[]'::jsonb)||coalesce(snapshot->'monthClose'->'directLaborEntries','[]'::jsonb)
    into v_last_ledger,v_direct_carry from public.labor_workbook_months
  where project_name=p_project and month<v_month order by month desc limit 1;
  if jsonb_array_length(s->'basis')=0 then raise exception '계약·실행내역이 없습니다.'; end if;
  for item in select value from jsonb_array_elements(s->'payroll') loop
    select coalesce(sum(coalesce(nullif(value #>> '{}',''),'0')::numeric),0) into v_days from jsonb_array_elements(coalesce(item->'days','[]'));
    v_rate:=coalesce(nullif(item->>'rate',''),'0')::numeric;
    if v_days<0 or (v_days>0 and v_rate<=0) then raise exception '출역과 일당을 확인하세요.'; end if;
    if not exists(select 1 from jsonb_array_elements(s->'workers') w where w->>'id'=item->>'workerId' and nullif(btrim(w->>'name'),'') is not null) then raise exception '근로자 정보가 없습니다.'; end if;
    v_gross:=v_days*v_rate;entry:=coalesce(s->'split'->(item->>'id'),'{}');
    v_labor_payout:=v_gross-coalesce(nullif(entry->>'lodging',''),'0')::numeric-coalesce(nullif(entry->>'meal',''),'0')::numeric-coalesce(nullif(entry->>'construction',''),'0')::numeric;
    v_pay:=v_pay+v_labor_payout;
    v_labor_assignment:=item->'directLabor';
    if jsonb_typeof(v_labor_assignment) is distinct from 'null' and v_labor_assignment is not null then
      v_cost_process:=coalesce(v_labor_assignment->>'costProcess','');
      v_related_process:=coalesce(v_labor_assignment->>'relatedProcess','');
      v_reason:=regexp_replace(coalesce(v_labor_assignment->>'reason',''),'^[[:space:]]+|[[:space:]]+$','','g');
      if v_cost_process not in ('P18','P19') or v_reason='' or
        (v_related_process<>'' and (v_related_process !~ '^P(0[1-9]|1[0-9]|20)$' or v_related_process=v_cost_process)) then
        raise exception '계약 외 노무비의 원가 공종, 관련 공종과 사유를 확인하세요.';
      end if;
      if v_labor_payout<0 then raise exception '계약 외 노무비의 지급액이 음수입니다.'; end if;
      if v_labor_payout>0 then
        v_direct_amount:=v_direct_amount+v_labor_payout;
        v_direct_entries:=v_direct_entries||jsonb_build_array(jsonb_build_object(
          'payrollId',item->>'id','month',v_month,'costProcess',v_cost_process,'relatedProcess',v_related_process,
          'reason',v_reason,'amount',v_labor_payout));
      end if;
    end if;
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

  -- Separate recorded expenses where the category has no execution quantity or amount.
  with expense_basis as (
    select b.value->>'id' as id,
      substring(normalize(b.value->>'item_name',NFKC) from
        '^[[:space:]]*(지게차|숙소|렌탈)(?:[[:space:]]*(?:[0-9]+|\([^()]+\)))?[[:space:]]*$') as category,
      coalesce(b.value->>'composition','') as composition,
      coalesce(nullif(b.value->>'execution_quantity',''),'0')::numeric as execution_qty,
      nullif(b.value->>'execution_amount','')::numeric as execution_amount,
      coalesce(nullif(b.value->>'execution_material',''),'0')::numeric+
        coalesce(nullif(b.value->>'execution_expense',''),'0')::numeric as other_rate,
      coalesce(nullif(j.entry->>'current',''),'0')::numeric as current_qty,
      coalesce(nullif(b.value->>'execution_labor',''),'0')::numeric as rate
    from jsonb_array_elements(s->'basis') b
    cross join lateral (select s->'ledger'->(b.value->>'id') as entry) j
  ), categories as (
    select category,sum(current_qty*rate) as ledger_amount,
      count(*) as row_count,min(id) as item_id,max(rate) as rate,
      count(*) filter(where current_qty<>0) as entered_count,
      count(*) filter(where current_qty>0 and current_qty*rate>0) as priced_count,
      jsonb_agg(jsonb_build_object('id',id,'quantity',current_qty,'amount',current_qty*rate) order by id)
        filter(where current_qty<>0) as items
    from expense_basis
    where category is not null
    group by category
    having bool_and(composition<>'복합' and (execution_qty=0 or coalesce(execution_amount,execution_qty*(rate+other_rate))=0)
      and current_qty>=0 and current_qty*rate>=0)
  ), qualifying as (
    select category,items,(v_post->>(case category when '지게차' then '25' when '숙소' then '26' when '렌탈' then '28' end))::numeric as amount,
      ledger_amount,entered_count,priced_count,row_count,item_id,rate
    from categories
  ), matched as (
    select category,amount,
      case when entered_count=1 and (ledger_amount=0 or abs(ledger_amount-amount)<=0.000001)
             then jsonb_set(items,'{0,amount}',to_jsonb(amount))
           when entered_count>1 and entered_count=priced_count and abs(ledger_amount-amount)<=0.000001 then items
           when entered_count=0 and row_count=1 then jsonb_build_array(jsonb_build_object(
             'id',item_id,'quantity',case when rate>0 then amount/rate else 0 end,'amount',amount))
      end as items
    from qualifying
    where amount>0
  )
  select coalesce(sum(amount),0),
    coalesce(jsonb_agg(jsonb_build_object('category',category,'amount',amount,'items',items) order by category),'[]'::jsonb)
  into v_outside_amount,v_outside_expenses
  from matched where items is not null;
  select coalesce(jsonb_object_agg(i.value->>'id',i.value),'{}'::jsonb) into v_outside_entries
  from jsonb_array_elements(v_outside_expenses) e
  cross join lateral jsonb_array_elements(e.value->'items') i;

  v_archived_ledger:=coalesce(s->'ledger','{}'::jsonb);
  for item in select value from jsonb_array_elements(s->'basis') loop
    k:=item->>'id';
    entry:=coalesce(s->'ledger'->k,'{}');
    v_qty:=coalesce(nullif(entry->>'current',''),'0')::numeric;v_prev:=coalesce(nullif(entry->>'previous',''),'0')::numeric;
    v_rate:=coalesce(nullif(item->>'execution_labor',''),'0')::numeric;
    v_previous_amount:=coalesce(nullif(entry->>'previousAmount','')::numeric,v_prev*v_rate);
    v_prior_outside_qty:=coalesce(nullif(entry->>'outsidePreviousQuantity',''),'0')::numeric;
    v_prior_outside_amount:=coalesce(nullif(entry->>'outsidePreviousAmount',''),'0')::numeric;
    if v_prior_outside_qty<>0 or v_prior_outside_amount<>0 then
      v_last_entry:=v_last_ledger->k;
      v_last_outside_amount:=coalesce((v_last_entry->>'outsideCurrentAmount')::numeric,0);
      if abs(v_prior_outside_qty-coalesce((v_last_entry->>'outsidePreviousQuantity')::numeric,0)-
        case when v_last_outside_amount>0 then coalesce(nullif(v_last_entry->>'current','')::numeric,0) else 0 end)>0.00001
        or abs(v_prior_outside_amount-coalesce((v_last_entry->>'outsidePreviousAmount')::numeric,0)-v_last_outside_amount)>0.000001 then
        raise exception '계약 외 경비의 이월 금액 또는 수량이 마감본과 일치하지 않습니다: %',item->>'item_name';
      end if;
    end if;
    v_outside_entry:=v_outside_entries->k;
    v_outside_qty:=coalesce((v_outside_entry->>'quantity')::numeric,0);
    v_outside_value:=coalesce((v_outside_entry->>'amount')::numeric,0);
    if v_prior_outside_qty<0 or v_prior_outside_qty>v_prev+0.00001 or
      v_prior_outside_amount<0 or v_prior_outside_amount>v_previous_amount+0.000001 then
      raise exception '계약 외 경비의 전회기성을 확인하세요: %',item->>'item_name';
    end if;
    if v_outside_entry is not null then
      v_archived_ledger:=jsonb_set(v_archived_ledger,array[k],entry||jsonb_build_object(
        'current',v_outside_qty,'outsideCurrentAmount',v_outside_value));
      v_qty:=0;
    end if;
    if v_qty<0 or v_prev<0 or v_qty+v_prev-v_prior_outside_qty>coalesce(nullif(item->>'execution_quantity',''),'0')::numeric+0.00001 then raise exception '기성수량 범위를 확인하세요: %',item->>'item_name'; end if;
    v_claim:=v_claim+v_qty*v_rate;
    if replace(item->>'item_name',' ','')='식대' then v_meal:=v_meal+v_qty*v_rate; end if;
    v_ledger:=v_ledger||jsonb_build_object(k,jsonb_strip_nulls(jsonb_build_object(
      'previous',v_prev+v_qty+v_outside_qty,'previousAmount',v_previous_amount+v_qty*v_rate+v_outside_value,'current','',
      'outsidePreviousQuantity',nullif(v_prior_outside_qty+v_outside_qty,0),
      'outsidePreviousAmount',nullif(v_prior_outside_amount+v_outside_value,0))));
  end loop;
  if abs(v_claim+v_outside_amount+v_direct_amount-v_pay-v_exp+v_adj)>0.000001 then raise exception '금회 기성·계약 외 경비·계약 외 노무비의 합계가 노임분할표 지급합계와 일치하지 않습니다.'; end if;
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
  v_direct_carry:=coalesce(v_direct_carry,'[]'::jsonb);
  s:=s||jsonb_build_object('workers',v_workers,'directLaborCarry',v_direct_carry);
  v_costs:=coalesce(s->'costs','{}')||jsonb_build_object(v_month,coalesce(s->'costs'->v_month,'{}')||v_post);
  v_close_summary:=jsonb_build_object('contractAmount',v_claim,'outsideAmount',v_outside_amount,
    'outsideExpenses',v_outside_expenses,'paymentAmount',v_pay+v_exp-v_adj,
    'directLaborAmount',v_direct_amount,'directLaborEntries',v_direct_entries);
  insert into public.labor_workbook_months(project_name,month,snapshot,closed_by)
  values(p_project,v_month,s||jsonb_build_object('costs',v_costs,'ledger',v_archived_ledger,'monthClose',v_close_summary),auth.uid());
  v_next_month:=to_char((v_month||'-01')::date+interval '1 month','YYYY-MM');
  v_next:=s||jsonb_build_object('month',v_next_month,'ledger',v_ledger,'payroll',v_payroll,'split','{}'::jsonb,'expenses','[]'::jsonb,'adjustments','[]'::jsonb,'payments','[]'::jsonb,'units',v_units,'costs',v_costs);
  select snapshot into v_draft from public.labor_workbook_drafts where project_name=p_project and month=v_next_month;
  if v_draft is not null then
    -- Carry only cumulative quantities into an existing draft; keep its current entries.
    for k,entry in select key,value from jsonb_each(v_ledger) loop
      v_draft:=jsonb_set(v_draft,array['ledger',k],(coalesce(v_draft->'ledger'->k,'{}')-
        array['outsidePreviousQuantity','outsidePreviousAmount'])||(entry-'current'));
    end loop;
    v_next:=v_draft||jsonb_build_object('workers',v_workers,'costs',coalesce(v_draft->'costs','{}')||v_costs);
  end if;
  v_next:=v_next||jsonb_build_object('directLaborCarry',v_direct_carry||v_direct_entries);
  update public.labor_workbooks set snapshot=v_next,revision=revision+1,updated_by=auth.uid(),updated_at=now() where project_name=p_project returning * into v_row;
  return jsonb_build_object('snapshot',v_next,'revision',v_row.revision,'closed_month',v_month,'close_summary',v_close_summary);
end $$;
revoke all on function public.close_labor_workbook_month_v1(text,bigint,jsonb) from public,anon;
grant execute on function public.close_labor_workbook_month_v1(text,bigint,jsonb) to authenticated;

create or replace function public.switch_labor_workbook_month_v1(p_project text,p_month text,p_expected_revision bigint)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.labor_workbooks%rowtype; target jsonb; people jsonb; direct_labor_carry jsonb;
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
 select coalesce(snapshot->'directLaborCarry','[]'::jsonb)||coalesce(snapshot->'monthClose'->'directLaborEntries','[]'::jsonb)
 into direct_labor_carry from public.labor_workbook_months
 where project_name=p_project and month<p_month order by month desc limit 1;
 target:=target||jsonb_build_object('workers',people,'directLaborCarry',coalesce(direct_labor_carry,'[]'::jsonb));
 update public.labor_workbooks set snapshot=target,revision=revision+1,updated_by=auth.uid(),updated_at=now() where project_name=p_project returning * into r;
 return jsonb_build_object('snapshot',r.snapshot,'revision',r.revision);
end $$;
revoke all on function public.switch_labor_workbook_month_v1(text,text,bigint) from public,anon;
grant execute on function public.switch_labor_workbook_month_v1(text,text,bigint) to authenticated;
