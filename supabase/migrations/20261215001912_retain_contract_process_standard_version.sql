CREATE OR REPLACE FUNCTION public.apply_labor_statement_v1(p_project text, p_source_file text, p_items jsonb, p_expected_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_latest public.labor_statement_versions%rowtype;
  v_saved public.labor_statement_versions%rowtype;
  v_row jsonb; v_clean jsonb; v_rows jsonb := '[]'::jsonb; v_key text;
  v_contract numeric; v_execution numeric; v_contract_total numeric := 0; v_execution_total numeric := 0;
  v_composite text[];
  v_numeric_keys text[] := array['contract_quantity','contract_material','contract_labor','contract_expense',
    'execution_quantity','execution_material','execution_labor','execution_expense'];
  v_text_keys text[] := array['location','composition','process','process_a','process_b','process_c','item_name','specification','unit','note'];
begin
  if not public.labor_statement_access_v1(p_project, false) or not public.labor_statement_access_v1(p_project, true) then raise exception '이 현장의 노임관리 권한이 없습니다.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception '내역 배열이 필요합니다.'; end if;
  if jsonb_array_length(p_items) not between 1 and 5000 or octet_length(p_items::text) > 10000000 then
    raise exception '내역은 1~5,000개, 10MB 이하로 입력해주세요.';
  end if;
  if nullif(btrim(p_source_file), '') is null or length(p_source_file) > 255 then raise exception '파일명이 올바르지 않습니다.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('labor-statement:' || p_project, 0));
  select * into v_latest from public.labor_statement_versions where project_name = p_project order by revision desc limit 1;
  if v_latest.id is distinct from p_expected_id then raise exception '다른 사용자가 먼저 적용했습니다. 화면을 새로고침하고 최신 내역을 확인해주세요.'; end if;
  for v_row in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception '품목 형식이 올바르지 않습니다.'; end if;
    v_clean := '{}'::jsonb;
    -- The same code has different meanings in the original and revised company standards.
    if v_row->>'processStandardVersion'='2' then
      v_clean := jsonb_build_object('processStandardVersion',2);
    end if;
    foreach v_key in array v_text_keys loop
      if v_row ? v_key and jsonb_typeof(v_row->v_key) not in ('string','null') then raise exception '문자 항목이 올바르지 않습니다: %', v_key; end if;
      if length(coalesce(v_row->>v_key, '')) > 1000 then raise exception '문자는 1,000자 이하로 입력해주세요.'; end if;
      v_clean := v_clean || jsonb_build_object(v_key, btrim(coalesce(v_row->>v_key, '')));
    end loop;
    foreach v_key in array array['location','item_name','unit'] loop
      if v_clean->>v_key = '' then raise exception '공사위치·품명·단위는 필수입니다.'; end if;
    end loop;
    foreach v_key in array v_numeric_keys loop
      if coalesce(jsonb_typeof(v_row->v_key), '') <> 'number'
        or coalesce(v_row->>v_key, '') !~ '^[0-9]+(\.[0-9]{1,4})?$' then raise exception '수량·단가는 0 이상의 숫자, 소수점 4자리까지 입력해주세요.'; end if;
      if (v_row->>v_key)::numeric > 1000000000000 then raise exception '숫자 범위를 초과했습니다.'; end if;
      v_clean := v_clean || jsonb_build_object(v_key, (v_row->>v_key)::numeric);
    end loop;
    select coalesce(array_agg(x order by x), '{}'::text[]) into v_composite
      from unnest(array[v_clean->>'process_a',v_clean->>'process_b',v_clean->>'process_c']) x where x <> '';
    if v_clean->>'composition' = '단독' then
      if v_clean->>'process' = '' or cardinality(v_composite) <> 0 then raise exception '단독 공종 구성을 확인해주세요.'; end if;
    elsif v_clean->>'composition' = '복합' then
      if v_clean->>'process' <> '' or cardinality(v_composite) < 2
        or cardinality(v_composite) <> (select count(distinct x) from unnest(v_composite) x) then raise exception '복합 공종 구성을 확인해주세요.'; end if;
    else raise exception '공종구성은 단독 또는 복합이어야 합니다.';
    end if;
    -- Preserve repeated line items independently, in their submitted order.
    v_contract := round((v_clean->>'contract_quantity')::numeric * ((v_clean->>'contract_material')::numeric + (v_clean->>'contract_labor')::numeric + (v_clean->>'contract_expense')::numeric), 0);
    v_execution := round((v_clean->>'execution_quantity')::numeric * ((v_clean->>'execution_material')::numeric + (v_clean->>'execution_labor')::numeric + (v_clean->>'execution_expense')::numeric), 0);
    if greatest(v_contract, v_execution) > 900000000000000 then raise exception '품목 금액이 허용 범위를 초과했습니다.'; end if;
    v_contract_total := v_contract_total + v_contract; v_execution_total := v_execution_total + v_execution;
    v_rows := v_rows || jsonb_build_array(v_clean || jsonb_build_object('contract_amount', v_contract, 'execution_amount', v_execution));
  end loop;
  if greatest(v_contract_total, v_execution_total) > 9007199254740991 then raise exception '합계 금액이 허용 범위를 초과했습니다.'; end if;
  insert into public.labor_statement_versions(project_name,revision,source_file,items,item_count,contract_total,execution_total)
    values(p_project,coalesce(v_latest.revision,0)+1,p_source_file,v_rows,jsonb_array_length(v_rows),v_contract_total,v_execution_total)
    returning * into v_saved;
  return to_jsonb(v_saved) - 'items' - 'created_by' - 'project_name';
end;
$function$
;
