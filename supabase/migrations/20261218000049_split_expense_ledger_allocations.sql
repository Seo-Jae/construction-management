create or replace function public.close_labor_workbook_month_v2(
  p_project text,p_expected_revision bigint,p_posting jsonb,p_construction jsonb,p_author text
)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_row public.labor_workbooks%rowtype; s jsonb; v_next jsonb; v_month text; v_next_month text;
  v_construction jsonb; v_archive jsonb;
  item jsonb; entry jsonb; v_ledger jsonb := '{}'::jsonb; v_qty numeric; v_prev numeric; v_rate numeric;
  v_claim numeric:=0; v_pay numeric:=0; v_gross numeric; v_days numeric; v_exp numeric:=0; v_adj numeric:=0;
  v_deduction jsonb; v_deduction_amount numeric; v_payroll_deduction numeric; v_payroll_deductions numeric:=0;
  v_meal numeric:=0; v_post jsonb; v_costs jsonb; k text; v_value numeric; v_units jsonb:='[]'::jsonb; v_status jsonb; v_workers jsonb:='[]'::jsonb; v_draft jsonb;
  v_outside_amount numeric; v_outside_expenses jsonb; v_outside_entries jsonb; v_close_summary jsonb;
  v_archived_ledger jsonb; v_outside_entry jsonb; v_outside_qty numeric; v_outside_value numeric;
  v_prior_outside_qty numeric; v_prior_outside_amount numeric; v_previous_amount numeric;
  v_last_ledger jsonb; v_last_entry jsonb; v_last_outside_amount numeric;
  v_direct_entries jsonb:='[]'::jsonb; v_direct_amount numeric:=0; v_direct_carry jsonb;
  v_labor_assignment jsonb; v_labor_payout numeric; v_cost_process text; v_related_process text; v_reason text;
  v_posting text; v_payroll_sheet_row integer:=3;
  v_link jsonb; v_links jsonb; v_link_totals jsonb:='{}'::jsonb; v_seen_links jsonb;
  v_item_id text; v_link_amount numeric; v_linked numeric; v_separate numeric;
  v_team_payroll_ids jsonb; v_team_payroll_amounts jsonb:='{}'::jsonb;
  v_team_payroll_deductions jsonb:='{}'::jsonb; v_net_team_deductions jsonb; v_deductions_in_claim numeric;
  v_team jsonb; v_team_amount numeric; v_shared_coverage numeric;
  v_expense_item jsonb; v_expense_category text; v_meal_expenses numeric:=0;
  v_expense_links jsonb; v_seen_expense_items jsonb; v_expense_piece numeric; v_expense_allocated numeric;
  v_legacy_expenses jsonb:='{}'::jsonb;
  v_expense_contract_totals jsonb:='{}'::jsonb; v_expense_outside_totals jsonb:='{}'::jsonb;
begin
  if not public.labor_statement_access_v1(p_project,true) then raise exception '마감 권한이 없습니다.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('labor_workbook:'||p_project,0));
  select * into v_row from public.labor_workbooks where project_name=p_project for update;
  if not found or v_row.revision is distinct from p_expected_revision then raise exception '문서가 변경되었습니다. 다시 불러온 뒤 마감하세요.' using errcode='40001'; end if;
  s:=v_row.snapshot;v_month:=s->>'month';
  if exists(select 1 from public.labor_workbook_months where project_name=p_project and month>=v_month) then raise exception '이후 월이 이미 마감되어 있습니다.'; end if;
  if p_construction is not null and (
    jsonb_typeof(p_construction) is distinct from 'object'
    or p_construction->>'month' is distinct from v_month
    or p_construction->>'encoding' is distinct from 'zip-json-v1'
    or jsonb_typeof(p_construction->'data') is distinct from 'string'
    or coalesce(length(p_construction->>'data'),0) not between 1 and 15000000
  ) then raise exception '마감할 시공현황의 작성월 또는 형식을 확인하세요.'; end if;
  v_construction:=coalesce(p_construction,s->'systemConstruction');
  -- The construction map belongs to the archive for its own month.
  s:=s-'systemConstruction';
  if nullif(btrim(p_author),'') is not null then
    s:=s||jsonb_build_object('author',btrim(p_author));
  end if;
  select snapshot->'ledger',
    coalesce(snapshot->'directLaborCarry','[]'::jsonb)||coalesce(snapshot->'monthClose'->'directLaborEntries','[]'::jsonb)
    into v_last_ledger,v_direct_carry from public.labor_workbook_months
  where project_name=p_project and month<v_month order by month desc limit 1;
  if jsonb_array_length(s->'basis')=0 then raise exception '계약·실행내역이 없습니다.'; end if;
  select coalesce(jsonb_object_agg(link->>'payrollId',true) filter(where link->>'payrollId' is not null),'{}'::jsonb)
  into v_team_payroll_ids
  from jsonb_array_elements(s->'payments') p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p->'payrollLinks')='array'
    then p->'payrollLinks' else '[]'::jsonb end) link;
  for item in select value from jsonb_array_elements(s->'payroll') loop
    v_payroll_sheet_row:=v_payroll_sheet_row+2;
    select coalesce(sum(coalesce(nullif(value #>> '{}',''),'0')::numeric),0) into v_days from jsonb_array_elements(coalesce(item->'days','[]'));
    v_rate:=coalesce(nullif(item->>'rate',''),'0')::numeric;
    if v_days<0 or (v_days>0 and v_rate<=0) then raise exception '출역과 일당을 확인하세요.'; end if;
    if not exists(select 1 from jsonb_array_elements(s->'workers') w where w->>'id'=item->>'workerId' and nullif(btrim(w->>'name'),'') is not null) then raise exception '근로자 정보가 없습니다.'; end if;
    v_gross:=v_days*v_rate;entry:=coalesce(s->'split'->(item->>'id'),'{}');
    v_labor_payout:=v_gross-coalesce(nullif(entry->>'lodging',''),'0')::numeric-coalesce(nullif(entry->>'meal',''),'0')::numeric-coalesce(nullif(entry->>'construction',''),'0')::numeric;
    v_payroll_deduction:=0;
    if item ? 'settlementDeductions' then
      if jsonb_typeof(item->'settlementDeductions') is distinct from 'array' then
        raise exception '일용노무비명세서 %행의 공제 내역을 확인하세요.',v_payroll_sheet_row;
      end if;
      for v_deduction in select value from jsonb_array_elements(item->'settlementDeductions') loop
        if jsonb_typeof(v_deduction->'reason') is distinct from 'string'
          or coalesce(v_deduction->>'reason','') !~ '[^[:space:]]'
          or jsonb_typeof(v_deduction->'amount') is distinct from 'number' then
          raise exception '일용노무비명세서 %행의 공제 사유와 금액을 확인하세요.',v_payroll_sheet_row;
        end if;
        v_deduction_amount:=(v_deduction->>'amount')::numeric;
        if v_deduction_amount<1 or v_deduction_amount>1e15 or v_deduction_amount<>trunc(v_deduction_amount) then
          raise exception '일용노무비명세서 %행의 공제액은 1원 이상의 정수로 입력해 주세요.',v_payroll_sheet_row;
        end if;
        v_payroll_deduction:=v_payroll_deduction+v_deduction_amount;
      end loop;
    end if;
    if v_payroll_deduction>0 and v_payroll_deduction-v_labor_payout>0.000001 then
      raise exception '일용노무비명세서 %행의 공제액이 공제 전 지급액을 초과합니다.',v_payroll_sheet_row;
    end if;
    v_payroll_deductions:=v_payroll_deductions+v_payroll_deduction;
    v_pay:=v_pay+v_labor_payout-v_payroll_deduction;
    if v_team_payroll_ids ? (item->>'id') then
      v_team_payroll_amounts:=v_team_payroll_amounts||jsonb_build_object(item->>'id',v_labor_payout);
      if v_payroll_deduction>0 then
        v_team_payroll_deductions:=v_team_payroll_deductions||jsonb_build_object(item->>'id',v_payroll_deduction);
      end if;
    end if;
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
        v_posting:=coalesce(v_labor_assignment->>'posting','');
        v_links:='[]'::jsonb;
        v_separate:=0;
        if v_posting='outside' then
          v_separate:=v_labor_payout;
        elsif v_posting='linked' then
          if jsonb_typeof(v_labor_assignment->'ledgerLinks') is distinct from 'array' then
            raise exception '일용노무비명세서 %행의 내역서 연결을 확인하세요.',v_payroll_sheet_row;
          end if;
          if jsonb_array_length(v_labor_assignment->'ledgerLinks')=0 then
            raise exception '일용노무비명세서 %행의 내역서 연결을 확인하세요.',v_payroll_sheet_row;
          end if;
          v_linked:=0;
          v_seen_links:='{}'::jsonb;
          for v_link in select value from jsonb_array_elements(v_labor_assignment->'ledgerLinks') loop
            v_item_id:=v_link->>'itemId';
            if nullif(v_item_id,'') is null or v_seen_links ? v_item_id then
              raise exception '일용노무비명세서 %행의 연결 품목을 확인하세요.',v_payroll_sheet_row;
            end if;
            v_seen_links:=v_seen_links||jsonb_build_object(v_item_id,true);
            v_link_amount:=coalesce(nullif(v_link->>'amount','')::numeric,
              case when jsonb_array_length(v_labor_assignment->'ledgerLinks')=1 then v_labor_payout else 0 end);
            if v_link_amount<=0 then
              raise exception '일용노무비명세서 %행의 연결 금액을 입력하세요.',v_payroll_sheet_row;
            end if;
            v_linked:=v_linked+v_link_amount;
            v_link_totals:=v_link_totals||jsonb_build_object(v_item_id,
              coalesce((v_link_totals->>v_item_id)::numeric,0)+v_link_amount);
            v_links:=v_links||jsonb_build_array(jsonb_build_object('itemId',v_item_id,'amount',v_link_amount));
          end loop;
          if v_labor_assignment->'outsideRemainder'='true'::jsonb then
            v_separate:=greatest(0,v_labor_payout-v_linked);
          end if;
        elsif v_posting<>'' then
          raise exception '일용노무비명세서 %행의 내역서 연결 또는 별도 집행을 확인하세요.',v_payroll_sheet_row;
        end if;
        v_direct_amount:=v_direct_amount+v_separate;
        v_direct_entries:=v_direct_entries||jsonb_build_array(jsonb_build_object(
          'payrollId',item->>'id','month',v_month,'sheetRow',v_payroll_sheet_row,
          'costProcess',v_cost_process,'relatedProcess',v_related_process,'reason',v_reason,
          'amount',v_labor_payout,'outsideAmount',v_separate,'linkedItems',v_links));
      end if;
    end if;
  end loop;
  v_team:=public.reconcile_labor_team_payments_v1(s->'payments',v_team_payroll_amounts,v_direct_entries);
  -- A fully covered net payment already includes the worker's deduction.
  select coalesce(jsonb_object_agg(d.payroll_id,d.amount), '{}'::jsonb),
    v_payroll_deductions-coalesce(sum(d.amount::numeric),0)
  into v_net_team_deductions,v_deductions_in_claim
  from jsonb_each_text(v_team_payroll_deductions) d(payroll_id,amount)
  left join (
    select direct.value->>'payrollId' as payroll_id,
      (direct.value->>'outsideAmount')::numeric+coalesce((
        select sum((link->>'amount')::numeric)
        from jsonb_array_elements(direct.value->'linkedItems') link
      ),0) as covered
    from jsonb_array_elements(v_direct_entries) direct
  ) direct on direct.payroll_id=d.payroll_id
  where (v_team->'payrollCoverage') ? d.payroll_id
    and abs(coalesce(direct.covered,0)+(v_team->'payrollCoverage'->>d.payroll_id)::numeric
      -((v_team_payroll_amounts->>d.payroll_id)::numeric-d.amount::numeric))<=0.000001;
  v_team_amount:=(v_team->>'standalone')::numeric;
  v_pay:=v_pay+v_team_amount;
  for k,v_link_amount in select key,value::numeric from jsonb_each_text(v_team->'amounts') loop
    v_link_totals:=v_link_totals||jsonb_build_object(k,coalesce((v_link_totals->>k)::numeric,0)+v_link_amount);
  end loop;
  for item in select value from jsonb_array_elements(v_direct_entries) loop
    v_payroll_sheet_row:=(item->>'sheetRow')::integer;
    v_shared_coverage:=coalesce((v_team->'payrollCoverage'->>(item->>'payrollId'))::numeric,0);
    v_separate:=(item->>'outsideAmount')::numeric;
    select coalesce(sum((link->>'amount')::numeric),0) into v_linked from jsonb_array_elements(item->'linkedItems') link;
    if v_linked=0 and v_separate=0 and v_shared_coverage=0 then
      raise exception '일용노무비명세서 %행의 내역서 연결 또는 별도 집행을 확인하세요.',v_payroll_sheet_row;
    end if;
    if abs(v_linked+v_separate+v_shared_coverage-(item->>'amount')::numeric+
      coalesce((v_net_team_deductions->>(item->>'payrollId'))::numeric,0))>0.000001 then
      raise exception '일용노무비명세서 %행의 연결 금액과 별도 집행액의 합계가 지급액과 일치해야 합니다.',v_payroll_sheet_row;
    end if;
  end loop;
  v_post:=jsonb_build_object('25',0,'26',0,'27',0,'28',0);
  for item in select value from jsonb_array_elements(s->'expenses') loop
    v_value:=coalesce(nullif(item->>'amount',''),'0')::numeric-coalesce(nullif(item->>'lodging',''),'0')::numeric-coalesce(nullif(item->>'meal',''),'0')::numeric-coalesce(nullif(item->>'construction',''),'0')::numeric;
    k:=case item->>'category' when '지게차' then '25' when '숙소' then '26' when '생수' then '27' when '렌탈' then '28' end;
    if k is null and v_value<>0 then raise exception '경비 분류를 확인하세요.'; end if;
    if k is not null then v_post:=jsonb_set(v_post,array[k],to_jsonb((v_post->>k)::numeric+v_value)); end if;
    v_exp:=v_exp+v_value;
    v_expense_links:=item->'ledgerLinks';
    if v_expense_links is null then
      v_item_id:=nullif(item->>'ledgerItemId','');
      v_expense_links:=case when v_item_id is null then '[]'::jsonb
        else jsonb_build_array(jsonb_build_object('itemId',v_item_id)) end;
    end if;
    if jsonb_typeof(v_expense_links) is distinct from 'array' then
      raise exception '경비의 내역서 품목 배분을 확인해 주세요.';
    end if;
    if jsonb_array_length(v_expense_links)=0 then
      if k is not null then
        v_legacy_expenses:=v_legacy_expenses||jsonb_build_object(k,coalesce((v_legacy_expenses->>k)::numeric,0)+v_value);
      end if;
      if k='27' then v_meal_expenses:=v_meal_expenses+v_value; end if;
      continue;
    end if;

    v_expense_allocated:=0;
    v_seen_expense_items:='{}'::jsonb;
    for v_link in select value from jsonb_array_elements(v_expense_links) loop
      v_item_id:=nullif(v_link->>'itemId','');
      if v_item_id is null or jsonb_typeof(v_link->'itemId') is distinct from 'string' or v_seen_expense_items ? v_item_id then
        raise exception '경비의 내역서 품목 배분을 확인해 주세요.';
      end if;
      v_seen_expense_items:=v_seen_expense_items||jsonb_build_object(v_item_id,true);
      if jsonb_array_length(v_expense_links)=1 and nullif(v_link->>'amount','') is null then
        v_expense_piece:=v_value;
      else
        v_expense_piece:=coalesce(nullif(v_link->>'amount',''),'0')::numeric;
        if v_expense_piece<=0 then raise exception '품목별 경비 배분액은 0원보다 커야 합니다.'; end if;
      end if;
      v_expense_allocated:=v_expense_allocated+v_expense_piece;
      select b.value into v_expense_item from jsonb_array_elements(s->'basis') b where b.value->>'id'=v_item_id;
      if not found then raise exception '노임분할표 경비에 삭제되거나 변경된 내역서 품목 연결이 있습니다.'; end if;
      v_expense_category:=substring(normalize(v_expense_item->>'item_name',NFKC) from
        '^[[:space:]]*(지게차|숙소|렌탈)(?:[[:space:]]*(?:[0-9]+|\([^()]+\)))?[[:space:]]*$');
      v_rate:=coalesce(nullif(v_expense_item->>'execution_labor',''),'0')::numeric;
      v_qty:=coalesce(nullif(v_expense_item->>'execution_quantity',''),'0')::numeric;
      if v_expense_category is not null and coalesce(v_expense_item->>'composition','')<>'복합'
        and (v_qty=0 or coalesce(nullif(v_expense_item->>'execution_amount','')::numeric,
          v_qty*(v_rate+coalesce(nullif(v_expense_item->>'execution_material',''),'0')::numeric+
            coalesce(nullif(v_expense_item->>'execution_expense',''),'0')::numeric))=0) then
        if v_expense_category is distinct from item->>'category' then
          raise exception '계약 외 경비 품목에는 같은 분류의 경비를 연결해 주세요.';
        end if;
        if v_expense_piece>0 then
          v_expense_outside_totals:=v_expense_outside_totals||jsonb_build_object(v_item_id,
            coalesce((v_expense_outside_totals->>v_item_id)::numeric,0)+v_expense_piece);
        end if;
      else
        if v_rate<=0 then raise exception '경비에 연결한 내역서 품목의 실행단가를 확인해 주세요.'; end if;
        if v_expense_piece>0 then
          v_expense_contract_totals:=v_expense_contract_totals||jsonb_build_object(v_item_id,
            coalesce((v_expense_contract_totals->>v_item_id)::numeric,0)+v_expense_piece);
        end if;
      end if;
      if replace(v_expense_item->>'item_name',' ','')='식대' then v_meal_expenses:=v_meal_expenses+v_expense_piece; end if;
    end loop;
    if abs(v_expense_allocated-v_value)>0.000001 then
      raise exception '노임분할표 % 경비의 지급금액과 품목별 배분액의 합계가 일치해야 합니다.',item->>'category';
    end if;
  end loop;
  for item in select value from jsonb_array_elements(s->'adjustments') loop
    v_adj:=v_adj+coalesce(nullif(item->>'amount',''),'0')::numeric-coalesce(nullif(item->>'lodging',''),'0')::numeric-coalesce(nullif(item->>'meal',''),'0')::numeric-coalesce(nullif(item->>'construction',''),'0')::numeric;
  end loop;

  if v_expense_outside_totals<>'{}'::jsonb then
    -- Keep unlinked rows on their existing automatic destination when it is the only matching item.
    with basis_categories as (
      select b.value->>'id' as id,substring(normalize(b.value->>'item_name',NFKC) from
        '^[[:space:]]*(지게차|숙소|렌탈)(?:[[:space:]]*(?:[0-9]+|\([^()]+\)))?[[:space:]]*$') as category
      from jsonb_array_elements(s->'basis') b
    ), single_category as (
      select min(id) as id,category from basis_categories
      where category is not null group by category having count(*)=1
    )
    select jsonb_object_agg(t.key,t.value::numeric+greatest(0,coalesce(
      (v_legacy_expenses->>(case c.category when '지게차' then '25' when '숙소' then '26' when '렌탈' then '28' end))::numeric,0)))
    into v_expense_outside_totals
    from jsonb_each_text(v_expense_outside_totals) t
    left join single_category c on c.id=t.key;
  end if;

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
    where category is not null and not (v_expense_outside_totals ? id)
    group by category
    having bool_and(composition<>'복합' and (execution_qty=0 or coalesce(execution_amount,execution_qty*(rate+other_rate))=0)
      and current_qty>=0 and current_qty*rate>=0)
  ), qualifying as (
    select category,items,(v_legacy_expenses->>(case category when '지게차' then '25' when '숙소' then '26' when '렌탈' then '28' end))::numeric as amount,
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

  -- Explicitly linked contract-external expenses carry their own amount even without a unit rate.
  with linked as (
    select b.value->>'id' as id,
      substring(normalize(b.value->>'item_name',NFKC) from
        '^[[:space:]]*(지게차|숙소|렌탈)(?:[[:space:]]*(?:[0-9]+|\([^()]+\)))?[[:space:]]*$') as category,
      (v_expense_outside_totals->>(b.value->>'id'))::numeric as amount,
      coalesce(nullif(b.value->>'execution_labor',''),'0')::numeric as rate,
      coalesce(nullif(s->'ledger'->(b.value->>'id')->>'current',''),'0')::numeric as quantity
    from jsonb_array_elements(s->'basis') b where v_expense_outside_totals ? (b.value->>'id')
  ), grouped as (
    select category,sum(amount) as amount,jsonb_agg(jsonb_build_object('id',id,
      'quantity',case when quantity<>0 then quantity when rate>0 then amount/rate else 0 end,
      'amount',amount) order by id) as items
    from linked group by category
  )
  select v_outside_amount+coalesce(sum(amount),0),
    v_outside_expenses||coalesce(jsonb_agg(jsonb_build_object('category',category,'amount',amount,'items',items)
      order by category),'[]'::jsonb)
  into v_outside_amount,v_outside_expenses from grouped;

  select coalesce(jsonb_object_agg(i.value->>'id',i.value),'{}'::jsonb) into v_outside_entries
  from jsonb_array_elements(v_outside_expenses) e
  cross join lateral jsonb_array_elements(e.value->'items') i;

  if exists(select 1 from jsonb_object_keys(v_link_totals) as links(item_id)
    where not exists(select 1 from jsonb_array_elements(s->'basis') b where b->>'id'=links.item_id)) then
    raise exception '노무비에 삭제되거나 변경된 내역서 품목 연결이 있습니다.';
  end if;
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
    v_link_amount:=coalesce((v_link_totals->>k)::numeric,0);
    if v_link_amount>0 and v_outside_entry is not null then
      raise exception '%: 계약 외 경비에는 노무비를 연결할 수 없습니다.',item->>'item_name';
    end if;
    if v_link_amount>0 and v_link_amount-v_qty*v_rate>0.000001 then
      raise exception '%: 연결 노무비가 금회 기성을 초과합니다.',item->>'item_name';
    end if;
    if v_expense_contract_totals ? k and
      v_link_amount+(v_expense_contract_totals->>k)::numeric-v_qty*v_rate>0.000001 then
      raise exception '%: 노무비와 경비 연결액의 합계가 금회 기성을 초과합니다.',item->>'item_name';
    end if;
    v_outside_qty:=coalesce((v_outside_entry->>'quantity')::numeric,0);
    v_outside_value:=coalesce((v_outside_entry->>'amount')::numeric,0);
    if v_outside_qty<0 then raise exception '기성수량 범위를 확인하세요: %',item->>'item_name'; end if;
    if v_prior_outside_qty<0 or v_prior_outside_qty>v_prev+0.00001 or
      v_prior_outside_amount<0 or v_prior_outside_amount>v_previous_amount+0.000001 then
      raise exception '계약 외 경비의 전회기성을 확인하세요: %',item->>'item_name';
    end if;
    if v_outside_entry is not null then
      v_archived_ledger:=jsonb_set(v_archived_ledger,array[k],entry||jsonb_build_object(
        'current',v_outside_qty,'outsideCurrentAmount',v_outside_value));
      v_qty:=0;
    end if;
    if v_qty<0 or v_prev<0 then raise exception '기성수량 범위를 확인하세요: %',item->>'item_name'; end if;
    v_claim:=v_claim+v_qty*v_rate;
    if replace(item->>'item_name',' ','')='식대' then v_meal:=v_meal+v_qty*v_rate; end if;
    v_ledger:=v_ledger||jsonb_build_object(k,jsonb_strip_nulls(jsonb_build_object(
      'previous',v_prev+v_qty+v_outside_qty,'previousAmount',v_previous_amount+v_qty*v_rate+v_outside_value,'current','',
      'outsidePreviousQuantity',nullif(v_prior_outside_qty+v_outside_qty,0),
      'outsidePreviousAmount',nullif(v_prior_outside_amount+v_outside_value,0))));
  end loop;
  if abs(v_claim+v_outside_amount+v_direct_amount-v_pay-v_exp+v_adj-v_deductions_in_claim)>0.000001 then raise exception '금회 기성·계약 외 경비·계약 외 노무비의 합계가 노임분할표 지급합계와 일치하지 않습니다.'; end if;
  if jsonb_array_length(s->'payroll')=0 and jsonb_array_length(s->'expenses')=0 and v_claim=0 then raise exception '마감할 입력자료가 없습니다.'; end if;
  v_meal:=v_meal-v_meal_expenses;
  if v_meal< -0.000001 then raise exception '금회 식대가 식대에 반영할 경비보다 작습니다.'; end if;
  v_meal:=greatest(0,v_meal);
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
    'outsideExpenses',v_outside_expenses,'paymentAmount',v_pay+v_exp-v_adj,'settlementDeduction',v_payroll_deductions,
    'settlementDeductionInClaim',v_deductions_in_claim,
    'directLaborAmount',v_direct_amount,'directLaborEntries',v_direct_entries,'teamPaymentAmount',v_team_amount);
  v_archive:=s||jsonb_build_object('costs',v_costs,'ledger',v_archived_ledger,'monthClose',v_close_summary);
  if v_construction->>'month'=v_month then
    v_archive:=v_archive||jsonb_build_object('systemConstruction',v_construction);
  end if;
  insert into public.labor_workbook_months(project_name,month,snapshot,closed_by)
  values(p_project,v_month,v_archive,auth.uid());
  v_next_month:=to_char((v_month||'-01')::date+interval '1 month','YYYY-MM');
  v_next:=s||jsonb_build_object('month',v_next_month,'ledger',v_ledger,'payroll','[]'::jsonb,'split','{}'::jsonb,'expenses','[]'::jsonb,'adjustments','[]'::jsonb,'payments','[]'::jsonb,'units',v_units,'costs',v_costs);
  select snapshot into v_draft from public.labor_workbook_drafts where project_name=p_project and month=v_next_month;
  if v_draft is not null then
    -- Carry only cumulative quantities into an existing draft; keep its current entries.
    for k,entry in select key,value from jsonb_each(v_ledger) loop
      v_draft:=jsonb_set(v_draft,array['ledger',k],(coalesce(v_draft->'ledger'->k,'{}')-
        array['outsidePreviousQuantity','outsidePreviousAmount'])||(entry-'current'));
    end loop;
    v_next:=v_draft||jsonb_build_object('workers',v_workers,'costs',coalesce(v_draft->'costs','{}')||v_costs);
  end if;
  if v_next->'systemConstruction'->>'month' is distinct from v_next_month then
    v_next:=v_next-'systemConstruction';
  end if;
  v_next:=v_next||jsonb_build_object('directLaborCarry',v_direct_carry||v_direct_entries);
  update public.labor_workbooks set snapshot=v_next,revision=revision+1,updated_by=auth.uid(),updated_at=now() where project_name=p_project returning * into v_row;
  return jsonb_build_object('snapshot',v_next,'revision',v_row.revision,'closed_month',v_month,'close_summary',v_close_summary);
end $$;
