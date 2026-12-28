-- Return the formula and its item references from this round only.
CREATE OR REPLACE FUNCTION public.get_progress_claim_detail(p_claim_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_project_name text;
  v_claim_json jsonb;
  v_items_json jsonb;
begin
  select claim_row.project_name
  into v_project_name
  from public.progress_claims as claim_row
  where claim_row.id = p_claim_id;

  if v_project_name is null
     or not public.progress_user_can_access_project(v_project_name) then
    raise exception '해당 기성자료를 조회할 권한이 없습니다.';
  end if;

  select to_jsonb(claim_data)
  into v_claim_json
  from (
    select
      claim_row.*,
      version_row.version_label as contract_version_label
    from public.progress_claims as claim_row
    join public.progress_contract_versions as version_row
      on version_row.id = claim_row.contract_version_id
    where claim_row.id = p_claim_id
  ) as claim_data;

  select coalesce(jsonb_agg(to_jsonb(item_data) order by item_data.sort_order), '[]'::jsonb)
  into v_items_json
  from (
    select
      contract_item.id as contract_item_id,
      contract_item.source_key,
      contract_item.source_row_no,
      contract_item.sort_order,
      contract_item.classification,
      contract_item.housing_type,
      contract_item.option_type,
      contract_item.work_zone,
      contract_item.item_name,
      contract_item.base_item_name,
      contract_item.specification,
      contract_item.unit,
      contract_item.process_type,
      contract_item.contract_quantity,
      contract_item.material_unit_price,
      contract_item.labor_unit_price,
      contract_item.expense_unit_price,
      contract_item.contract_material_amount,
      contract_item.contract_labor_amount,
      contract_item.contract_expense_amount,
      claim_item.previous_quantity,
      claim_item.previous_material_amount,
      claim_item.previous_labor_amount,
      claim_item.previous_expense_amount,
      claim_item.current_quantity,
      claim_item.current_material_amount,
      claim_item.current_labor_amount,
      claim_item.current_expense_amount,
      claim_item.cumulative_quantity,
      claim_item.cumulative_material_amount,
      claim_item.cumulative_labor_amount,
      claim_item.cumulative_expense_amount,
      claim_item.source_snapshot -> 'quantity_formula' as quantity_formula,
      claim_item.cumulative_rate
    from public.progress_claim_items as claim_item
    join public.progress_contract_items as contract_item
      on contract_item.id = claim_item.contract_item_id
    where claim_item.claim_id = p_claim_id
    order by claim_item.sort_order
  ) as item_data;

  return jsonb_build_object(
    'claim', v_claim_json,
    'items', v_items_json
  );
end;
$function$;
