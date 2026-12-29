-- Standard uploads reconcile by stable item key. Saving a round keeps unchanged line IDs.
CREATE OR REPLACE FUNCTION public.sync_progress_contract_master_v1(p_project_name text, p_contract_version_label text, p_effective_date date, p_source_file_name text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_project_name text := btrim(coalesce(p_project_name, ''));
  v_version_label text := btrim(coalesce(p_contract_version_label, ''));
  v_version_id uuid;
  v_item_count integer := 0;
  v_changed integer;
begin
  if auth.uid() is null or not public.progress_user_can_access_project(v_project_name) then
    raise exception '현장 접근 권한을 확인해 주세요.';
  end if;

  if v_project_name = '' then
    raise exception '현장명이 없습니다.';
  end if;

  if v_version_label = '' then
    raise exception '계약버전명이 없습니다.';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
  then
    raise exception '동기화할 계약품목이 없습니다.';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(
      'progress_contract_master:' ||
      v_project_name ||
      ':' ||
      v_version_label
    )
  );

  drop table if exists pg_temp.cm_contract_sync_items_v2;
  create temporary table pg_temp.cm_contract_sync_items_v2 (
    source_key text,
    source_row_no integer,
    sort_order integer,
    classification text,
    housing_type text,
    option_type text,
    work_zone text,
    item_name text,
    base_item_name text,
    specification text,
    unit text,
    process_type text,
    contract_quantity numeric,
    material_unit_price numeric,
    labor_unit_price numeric,
    expense_unit_price numeric,
    contract_material_amount numeric,
    contract_labor_amount numeric,
    contract_expense_amount numeric
  ) on commit drop;

  insert into pg_temp.cm_contract_sync_items_v2 (
    source_key,
    source_row_no,
    sort_order,
    classification,
    housing_type,
    option_type,
    work_zone,
    item_name,
    base_item_name,
    specification,
    unit,
    process_type,
    contract_quantity,
    material_unit_price,
    labor_unit_price,
    expense_unit_price,
    contract_material_amount,
    contract_labor_amount,
    contract_expense_amount
  )
  select
    btrim(coalesce(x.source_key, '')),
    x.source_row_no,
    x.sort_order,
    btrim(coalesce(x.classification, '')),
    btrim(coalesce(x.housing_type, x.classification, '')),
    btrim(coalesce(x.option_type, '기본')),
    btrim(coalesce(x.work_zone, '')),
    btrim(coalesce(x.item_name, '')),
    btrim(coalesce(x.base_item_name, x.item_name, '')),
    btrim(coalesce(x.specification, '')),
    btrim(coalesce(x.unit, '')),
    btrim(coalesce(x.process_type, '')),
    coalesce(x.contract_quantity, 0),
    coalesce(x.material_unit_price, 0),
    coalesce(x.labor_unit_price, 0),
    coalesce(x.expense_unit_price, 0),
    coalesce(x.contract_material_amount, coalesce(x.contract_quantity, 0) * coalesce(x.material_unit_price, 0)),
    coalesce(x.contract_labor_amount, coalesce(x.contract_quantity, 0) * coalesce(x.labor_unit_price, 0)),
    coalesce(x.contract_expense_amount, coalesce(x.contract_quantity, 0) * coalesce(x.expense_unit_price, 0))
  from jsonb_to_recordset(p_items) as x(
    source_key text,
    source_row_no integer,
    sort_order integer,
    classification text,
    housing_type text,
    option_type text,
    work_zone text,
    item_name text,
    base_item_name text,
    specification text,
    unit text,
    process_type text,
    contract_quantity numeric,
    material_unit_price numeric,
    labor_unit_price numeric,
    expense_unit_price numeric,
    contract_material_amount numeric,
    contract_labor_amount numeric,
    contract_expense_amount numeric
  );

  if exists (select 1 from pg_temp.cm_contract_sync_items_v2 where source_key = '' or item_name = '') then
    raise exception '계약 품목의 식별값과 품명을 확인해 주세요.';
  end if;

  if exists (
    select 1
    from pg_temp.cm_contract_sync_items_v2
    group by source_key
    having count(*) > 1
  ) then
    raise exception '표준양식에 동일한 SYSTEM_ITEM_KEY가 중복되어 있습니다.';
  end if;

  select count(*)
    into v_item_count
  from pg_temp.cm_contract_sync_items_v2;

  if v_item_count = 0 then
    raise exception '유효한 계약품목이 없습니다.';
  end if;

  select pcv.id
    into v_version_id
  from public.progress_contract_versions pcv
  where btrim(pcv.project_name) = v_project_name
    and btrim(pcv.version_label) = v_version_label
  order by pcv.created_at desc nulls last
  limit 1
  for update;

  if v_version_id is null then
    insert into public.progress_contract_versions (
      project_name,
      version_label,
      effective_date,
      source_file_name
    )
    values (
      v_project_name,
      v_version_label,
      p_effective_date,
      nullif(btrim(coalesce(p_source_file_name, '')), '')
    )
    returning id into v_version_id;
  end if;

  -- Referenced terms are shared by earlier claims. A revised contract needs its own version.
  if exists (
    select 1 from public.progress_contract_items i
    join pg_temp.cm_contract_sync_items_v2 s on s.source_key=i.source_key
    where i.contract_version_id=v_version_id
      and (i.classification,
        i.option_type,
        i.item_name,
        i.base_item_name,
        coalesce(i.specification,''),
        coalesce(i.unit,''),
        i.contract_quantity,
        i.material_unit_price,
        i.labor_unit_price,
        i.expense_unit_price,
        i.contract_material_amount,
        i.contract_labor_amount,
        i.contract_expense_amount)
        is distinct from (s.classification,
        s.option_type,
        s.item_name,
        s.base_item_name,
        s.specification,
        s.unit,
        s.contract_quantity,
        s.material_unit_price,
        s.labor_unit_price,
        s.expense_unit_price,
        s.contract_material_amount,
        s.contract_labor_amount,
        s.contract_expense_amount)
      and exists (select 1 from public.progress_claim_items ci where ci.contract_item_id=i.id)
  ) then
    raise exception '기성에 연결된 계약 조건이 변경되었습니다. 변경계약은 새 계약 버전으로 등록해 주세요.';
  end if;

  -- Missing rows are review candidates, never an instruction to erase contracts.
  -- Do not replace IDs, mappings or their audit metadata on conflict.
  insert into public.progress_contract_items as i (
        contract_version_id,
        project_name,
        source_key,
        source_row_no,
        sort_order,
        housing_type,
        work_zone,
        process_type,
        classification,
        option_type,
        item_name,
        base_item_name,
        specification,
        unit,
        contract_quantity,
        material_unit_price,
        labor_unit_price,
        expense_unit_price,
        contract_material_amount,
        contract_labor_amount,
        contract_expense_amount)
  select v_version_id, v_project_name, s.source_key, s.source_row_no, s.sort_order,
        s.housing_type, s.work_zone, nullif(s.process_type, ''),
        s.classification,
        s.option_type,
        s.item_name,
        s.base_item_name,
        s.specification,
        s.unit,
        s.contract_quantity,
        s.material_unit_price,
        s.labor_unit_price,
        s.expense_unit_price,
        s.contract_material_amount,
        s.contract_labor_amount,
        s.contract_expense_amount
  from pg_temp.cm_contract_sync_items_v2 s
  on conflict (contract_version_id,source_key) do update set
        classification = excluded.classification,
        option_type = excluded.option_type,
        item_name = excluded.item_name,
        base_item_name = excluded.base_item_name,
        specification = excluded.specification,
        unit = excluded.unit,
        contract_quantity = excluded.contract_quantity,
        material_unit_price = excluded.material_unit_price,
        labor_unit_price = excluded.labor_unit_price,
        expense_unit_price = excluded.expense_unit_price,
        contract_material_amount = excluded.contract_material_amount,
        contract_labor_amount = excluded.contract_labor_amount,
        contract_expense_amount = excluded.contract_expense_amount,
        housing_type = excluded.housing_type,
        work_zone = excluded.work_zone
  where (i.classification,
        i.option_type,
        i.item_name,
        i.base_item_name,
        coalesce(i.specification,''),
        coalesce(i.unit,''),
        i.contract_quantity,
        i.material_unit_price,
        i.labor_unit_price,
        i.expense_unit_price,
        i.contract_material_amount,
        i.contract_labor_amount,
        i.contract_expense_amount)
    is distinct from (excluded.classification,
        excluded.option_type,
        excluded.item_name,
        excluded.base_item_name,
        excluded.specification,
        excluded.unit,
        excluded.contract_quantity,
        excluded.material_unit_price,
        excluded.labor_unit_price,
        excluded.expense_unit_price,
        excluded.contract_material_amount,
        excluded.contract_labor_amount,
        excluded.contract_expense_amount);
  get diagnostics v_changed = row_count;

  return jsonb_build_object('contract_version_id',v_version_id,'item_count',v_item_count,
    'changed_count',v_changed,'process_mapping_preserved',true,'replace_mode',false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_progress_claim(p_project_name text, p_contract_version_label text, p_claim_no integer, p_base_month date, p_source_file_name text, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_project_name text := trim(coalesce(p_project_name, ''));
  v_version_label text := trim(coalesce(p_contract_version_label, ''));
  v_actor_name text;
  v_contract_version_id uuid;
  v_claim public.progress_claims%rowtype;
  v_contract_item public.progress_contract_items%rowtype;
  v_item jsonb;
  v_contract_item_id uuid;
  v_item_count integer := 0;
  v_event_type text;
  v_process_type text;
  v_source_key text;
begin
  if v_project_name = ''
     or not public.progress_user_can_access_project(v_project_name) then
    raise exception '해당 현장의 기성자료를 저장할 권한이 없습니다.';
  end if;

  if v_version_label = '' then
    raise exception '계약 버전을 입력해주세요.';
  end if;

  if p_claim_no is null or p_claim_no < 1 then
    raise exception '기성 회차는 1 이상이어야 합니다.';
  end if;

  if p_base_month is null
     or p_base_month <> date_trunc('month', p_base_month)::date then
    raise exception '기준월은 해당 월의 1일 값이어야 합니다.';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception '저장할 직접비 품목이 없습니다.';
  end if;

  if exists (select 1 from jsonb_array_elements(p_items) x
             group by btrim(x->>'source_key') having count(*) > 1) then
    raise exception '같은 계약 품목을 두 번 저장할 수 없습니다.';
  end if;

  v_actor_name := coalesce(
    public.progress_current_actor_name(),
    '성명 미등록'
  );

  select version_row.id
  into v_contract_version_id
  from public.progress_contract_versions as version_row
  where version_row.project_name = v_project_name
    and version_row.version_label = v_version_label
  for update;

  if v_contract_version_id is null then
    insert into public.progress_contract_versions (
      project_name,
      version_label,
      source_file_name,
      created_by,
      created_by_name
    )
    values (
      v_project_name,
      v_version_label,
      nullif(trim(coalesce(p_source_file_name, '')), ''),
      auth.uid(),
      v_actor_name
    )
    returning id into v_contract_version_id;
  end if;

  select *
  into v_claim
  from public.progress_claims as claim_row
  where claim_row.project_name = v_project_name
    and claim_row.claim_no = p_claim_no
  for update;

  if found then
    if v_claim.status in ('confirmed','completed') then
      raise exception '확정된 기성자료는 수정할 수 없습니다.';
    end if;

    update public.progress_claims
    set
      contract_version_id = v_contract_version_id,
      base_month = p_base_month,
      source_file_name = nullif(trim(coalesce(p_source_file_name, '')), ''),
      updated_by = auth.uid(),
      updated_by_name = v_actor_name,
      updated_at = now()
    where id = v_claim.id
    returning * into v_claim;

    -- Only remove lines explicitly omitted from a full round save, never its contract master.
    delete from public.progress_claim_items ci
    where ci.claim_id = v_claim.id
      and ci.contract_item_id not in (
        select existing.id from public.progress_contract_items existing
        join jsonb_array_elements(p_items) x on existing.source_key = btrim(x->>'source_key')
        where existing.contract_version_id = v_contract_version_id
      );

    v_event_type := 'updated';
  else
    insert into public.progress_claims (
      project_name,
      contract_version_id,
      claim_no,
      base_month,
      source_file_name,
      created_by,
      created_by_name,
      updated_by,
      updated_by_name
    )
    values (
      v_project_name,
      v_contract_version_id,
      p_claim_no,
      p_base_month,
      nullif(trim(coalesce(p_source_file_name, '')), ''),
      auth.uid(),
      v_actor_name,
      auth.uid(),
      v_actor_name
    )
    returning * into v_claim;

    v_event_type := 'created';
  end if;

  for v_item in
    select item.value
    from jsonb_array_elements(p_items) as item(value)
  loop
    v_item_count := v_item_count + 1;
    v_source_key := trim(coalesce(v_item ->> 'source_key', ''));
    v_process_type := nullif(trim(coalesce(v_item ->> 'process_type', '')), '');

    if v_source_key = ''
       or trim(coalesce(v_item ->> 'item_name', '')) = '' then
      raise exception '%번째 품목의 원본 식별값 또는 품명이 없습니다.', v_item_count;
    end if;

    select *
    into v_contract_item
    from public.progress_contract_items as item_row
    where item_row.contract_version_id = v_contract_version_id
      and item_row.source_key = v_source_key
    for update;

    if found then
      if v_contract_item.contract_quantity is distinct from
           coalesce(nullif(v_item ->> 'contract_quantity', ''), '0')::numeric
         or v_contract_item.material_unit_price is distinct from
           coalesce(nullif(v_item ->> 'material_unit_price', ''), '0')::numeric
         or v_contract_item.labor_unit_price is distinct from
           coalesce(nullif(v_item ->> 'labor_unit_price', ''), '0')::numeric
         or v_contract_item.expense_unit_price is distinct from
           coalesce(nullif(v_item ->> 'expense_unit_price', ''), '0')::numeric
         or v_contract_item.contract_material_amount is distinct from
           coalesce(nullif(v_item ->> 'contract_material_amount', ''), '0')::numeric
         or v_contract_item.contract_labor_amount is distinct from
           coalesce(nullif(v_item ->> 'contract_labor_amount', ''), '0')::numeric
         or v_contract_item.contract_expense_amount is distinct from
           coalesce(nullif(v_item ->> 'contract_expense_amount', ''), '0')::numeric then
        raise exception '계약 버전 "%"의 원본 계약금액이 달라졌습니다. 변경계약은 새 계약 버전으로 저장해주세요. (원본 %행)',
          v_version_label,
          coalesce((v_item ->> 'source_row_no')::integer, 0);
      end if;

      update public.progress_contract_items
      set
        source_row_no = coalesce((v_item ->> 'source_row_no')::integer, source_row_no),
        sort_order = coalesce((v_item ->> 'sort_order')::integer, sort_order),
        process_type = v_process_type,
        mapped_by = case
          when process_type is distinct from v_process_type then auth.uid()
          else mapped_by
        end,
        mapped_by_name = case
          when process_type is distinct from v_process_type then v_actor_name
          else mapped_by_name
        end,
        mapped_at = case
          when process_type is distinct from v_process_type then now()
          else mapped_at
        end
      where id = v_contract_item.id
        and (source_row_no,sort_order,process_type) is distinct from
          (coalesce((v_item ->> 'source_row_no')::integer,source_row_no),
           coalesce((v_item ->> 'sort_order')::integer,sort_order),v_process_type);
      v_contract_item_id := v_contract_item.id;
    else
      insert into public.progress_contract_items (
        contract_version_id,
        project_name,
        source_key,
        source_row_no,
        sort_order,
        classification,
        housing_type,
        option_type,
        work_zone,
        item_name,
        base_item_name,
        specification,
        unit,
        process_type,
        contract_quantity,
        material_unit_price,
        labor_unit_price,
        expense_unit_price,
        contract_material_amount,
        contract_labor_amount,
        contract_expense_amount,
        mapped_by,
        mapped_by_name,
        mapped_at
      )
      values (
        v_contract_version_id,
        v_project_name,
        v_source_key,
        coalesce((v_item ->> 'source_row_no')::integer, v_item_count),
        coalesce((v_item ->> 'sort_order')::integer, v_item_count),
        trim(coalesce(v_item ->> 'classification', '')),
        nullif(trim(coalesce(v_item ->> 'housing_type', '')), ''),
        case
          when v_item ->> 'option_type' = '확장' then '확장'
          else '기본'
        end,
        nullif(trim(coalesce(v_item ->> 'work_zone', '')), ''),
        trim(v_item ->> 'item_name'),
        trim(coalesce(v_item ->> 'base_item_name', v_item ->> 'item_name')),
        nullif(trim(coalesce(v_item ->> 'specification', '')), ''),
        nullif(trim(coalesce(v_item ->> 'unit', '')), ''),
        v_process_type,
        coalesce(nullif(v_item ->> 'contract_quantity', ''), '0')::numeric,
        coalesce(nullif(v_item ->> 'material_unit_price', ''), '0')::numeric,
        coalesce(nullif(v_item ->> 'labor_unit_price', ''), '0')::numeric,
        coalesce(nullif(v_item ->> 'expense_unit_price', ''), '0')::numeric,
        coalesce(nullif(v_item ->> 'contract_material_amount', ''), '0')::numeric,
        coalesce(nullif(v_item ->> 'contract_labor_amount', ''), '0')::numeric,
        coalesce(nullif(v_item ->> 'contract_expense_amount', ''), '0')::numeric,
        case when v_process_type is not null then auth.uid() else null end,
        case when v_process_type is not null then v_actor_name else null end,
        case when v_process_type is not null then now() else null end
      )
      returning id into v_contract_item_id;
    end if;

    insert into public.progress_claim_items as ci (
      claim_id,
      contract_item_id,
      project_name,
      sort_order,
      previous_quantity,
      previous_material_amount,
      previous_labor_amount,
      previous_expense_amount,
      current_quantity,
      current_material_amount,
      current_labor_amount,
      current_expense_amount,
      cumulative_quantity,
      cumulative_material_amount,
      cumulative_labor_amount,
      cumulative_expense_amount,
      cumulative_rate,
      source_snapshot
    )
    values (
      v_claim.id,
      v_contract_item_id,
      v_project_name,
      coalesce((v_item ->> 'sort_order')::integer, v_item_count),
      coalesce(nullif(v_item ->> 'previous_quantity', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'previous_material_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'previous_labor_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'previous_expense_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'current_quantity', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'current_material_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'current_labor_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'current_expense_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'cumulative_quantity', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'cumulative_material_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'cumulative_labor_amount', ''), '0')::numeric,
      coalesce(nullif(v_item ->> 'cumulative_expense_amount', ''), '0')::numeric,
      nullif(v_item ->> 'cumulative_rate', '')::numeric,
      v_item
    )
    on conflict (claim_id,contract_item_id) do update set
      sort_order = excluded.sort_order,
      previous_quantity = excluded.previous_quantity,
      previous_material_amount = excluded.previous_material_amount,
      previous_labor_amount = excluded.previous_labor_amount,
      previous_expense_amount = excluded.previous_expense_amount,
      current_quantity = excluded.current_quantity,
      current_material_amount = excluded.current_material_amount,
      current_labor_amount = excluded.current_labor_amount,
      current_expense_amount = excluded.current_expense_amount,
      cumulative_quantity = excluded.cumulative_quantity,
      cumulative_material_amount = excluded.cumulative_material_amount,
      cumulative_labor_amount = excluded.cumulative_labor_amount,
      cumulative_expense_amount = excluded.cumulative_expense_amount,
      cumulative_rate = excluded.cumulative_rate,
      source_snapshot = excluded.source_snapshot
    where (ci.sort_order,
        ci.previous_quantity,
        ci.previous_material_amount,
        ci.previous_labor_amount,
        ci.previous_expense_amount,
        ci.current_quantity,
        ci.current_material_amount,
        ci.current_labor_amount,
        ci.current_expense_amount,
        ci.cumulative_quantity,
        ci.cumulative_material_amount,
        ci.cumulative_labor_amount,
        ci.cumulative_expense_amount,
        ci.cumulative_rate,
        ci.source_snapshot->'quantity_formula')
      is distinct from (excluded.sort_order,
        excluded.previous_quantity,
        excluded.previous_material_amount,
        excluded.previous_labor_amount,
        excluded.previous_expense_amount,
        excluded.current_quantity,
        excluded.current_material_amount,
        excluded.current_labor_amount,
        excluded.current_expense_amount,
        excluded.cumulative_quantity,
        excluded.cumulative_material_amount,
        excluded.cumulative_labor_amount,
        excluded.cumulative_expense_amount,
        excluded.cumulative_rate,
        excluded.source_snapshot->'quantity_formula');
  end loop;

  update public.progress_claims as claim_row
  set
    item_count = totals.item_count,
    contract_material_amount = totals.contract_material_amount,
    contract_labor_amount = totals.contract_labor_amount,
    contract_expense_amount = totals.contract_expense_amount,
    current_material_amount = totals.current_material_amount,
    current_labor_amount = totals.current_labor_amount,
    current_expense_amount = totals.current_expense_amount,
    cumulative_material_amount = totals.cumulative_material_amount,
    cumulative_labor_amount = totals.cumulative_labor_amount,
    cumulative_expense_amount = totals.cumulative_expense_amount,
    updated_by = auth.uid(),
    updated_by_name = v_actor_name,
    updated_at = now()
  from (
    select
      count(*)::integer as item_count,
      coalesce(sum(contract_item.contract_material_amount), 0) as contract_material_amount,
      coalesce(sum(contract_item.contract_labor_amount), 0) as contract_labor_amount,
      coalesce(sum(contract_item.contract_expense_amount), 0) as contract_expense_amount,
      coalesce(sum(item_row.current_material_amount), 0) as current_material_amount,
      coalesce(sum(item_row.current_labor_amount), 0) as current_labor_amount,
      coalesce(sum(item_row.current_expense_amount), 0) as current_expense_amount,
      coalesce(sum(item_row.cumulative_material_amount), 0) as cumulative_material_amount,
      coalesce(sum(item_row.cumulative_labor_amount), 0) as cumulative_labor_amount,
      coalesce(sum(item_row.cumulative_expense_amount), 0) as cumulative_expense_amount
    from public.progress_claim_items as item_row
    join public.progress_contract_items as contract_item
      on contract_item.id = item_row.contract_item_id
    where item_row.claim_id = v_claim.id
  ) as totals
  where claim_row.id = v_claim.id;

  insert into public.progress_claim_events (
    claim_id,
    project_name,
    event_type,
    actor_user_id,
    actor_name,
    event_payload
  )
  values (
    v_claim.id,
    v_project_name,
    v_event_type,
    auth.uid(),
    v_actor_name,
    jsonb_build_object(
      'claim_no', p_claim_no,
      'base_month', p_base_month,
      'contract_version_label', v_version_label,
      'source_file_name', p_source_file_name,
      'item_count', v_item_count
    )
  );

  return v_claim.id;
end;
$function$;
