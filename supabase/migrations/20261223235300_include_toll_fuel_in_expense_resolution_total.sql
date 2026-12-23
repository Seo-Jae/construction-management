CREATE OR REPLACE FUNCTION public.save_expense_resolution(p_resolution_id uuid, p_project_name text, p_expense_month date, p_claim_date date, p_claimant_name text, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_resolution_id uuid;
  v_user_name text := '';
  v_month date;
  v_total numeric(14, 0) := 0;
  v_toll_prefix constant text := '__TOLL_V2__:';
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if nullif(trim(coalesce(p_project_name, '')), '') is null then
    raise exception '현장명이 없습니다.';
  end if;

  if not public.expense_resolution_can_access_project(p_project_name) then
    raise exception '해당 현장의 지출결의서에 접근할 권한이 없습니다.';
  end if;

  if p_expense_month is null then
    raise exception '작성월을 입력해주세요.';
  end if;

  if p_claim_date is null then
    raise exception '청구일을 입력해주세요.';
  end if;

  if nullif(trim(coalesce(p_claimant_name, '')), '') is null then
    raise exception '영수자 이름을 입력해주세요.';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception '지출내역을 한 건 이상 입력해주세요.';
  end if;

  v_month := date_trunc('month', p_expense_month)::date;

  if exists (
    select 1
    from jsonb_array_elements(p_items) item
    where nullif(item->>'expense_date', '') is null
       or date_trunc('month', (item->>'expense_date')::date)::date <> v_month
  ) then
    raise exception '모든 사용일은 선택한 작성월 안에 있어야 합니다.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) item
    where coalesce((item->>'amount')::numeric, 0) <= 0
  ) then
    raise exception '각 지출내역의 금액은 0원보다 커야 합니다.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) item
    where item->>'category' = 'fuel'
      and (
        nullif(trim(coalesce(item->>'origin', '')), '') is null
        or nullif(trim(coalesce(item->>'destination', '')), '') is null
      )
  ) then
    raise exception '유류대는 출발지와 도착지를 모두 입력해주세요.';
  end if;

  select coalesce(up.manager_name, '')
    into v_user_name
  from public.user_profiles up
  where up.auth_user_id = auth.uid()
  limit 1;

  -- A toll row stores only the toll in amount. Rebuild the total from the
  -- submitted rows every time, including fuel embedded by serializeDescription.
  with line_items as (
    select round((item->>'amount')::numeric) as amount,
           case when item->>'category' = 'toll'
                     and starts_with(trim(item->>'description'), v_toll_prefix)
                then substr(trim(item->>'description'), length(v_toll_prefix) + 1)
           end as toll_meta
    from jsonb_array_elements(p_items) item
  ), line_costs as (
    select amount,
           case when pg_input_is_valid(toll_meta, 'jsonb')
                then trim(replace(toll_meta::jsonb->>'fuelAmount', ',', ''))
           end as fuel
    from line_items
  )
  select coalesce(sum(amount + case when fuel ~ '^[0-9]+([.][0-9]+)?$'
                                    then round(fuel::numeric) else 0 end), 0)
    into v_total
  from line_costs;

  if p_resolution_id is null then
    insert into public.expense_resolutions (
      project_name,
      expense_month,
      claim_date,
      claimant_name,
      status,
      total_amount,
      created_by,
      created_by_name
    ) values (
      trim(p_project_name),
      v_month,
      p_claim_date,
      trim(p_claimant_name),
      'draft',
      round(v_total),
      auth.uid(),
      coalesce(v_user_name, '')
    )
    returning id into v_resolution_id;
  else
    if not exists (
      select 1
      from public.expense_resolutions er
      where er.id = p_resolution_id
        and public.expense_resolution_can_access_project(er.project_name)
    ) then
      raise exception '수정할 지출결의서를 찾을 수 없거나 권한이 없습니다.';
    end if;

    update public.expense_resolutions
       set project_name = trim(p_project_name),
           expense_month = v_month,
           claim_date = p_claim_date,
           claimant_name = trim(p_claimant_name),
           total_amount = round(v_total),
           updated_at = now()
     where id = p_resolution_id;

    v_resolution_id := p_resolution_id;

    delete from public.expense_resolution_items
     where resolution_id = v_resolution_id;
  end if;

  insert into public.expense_resolution_items (
    resolution_id,
    expense_date,
    category,
    origin,
    destination,
    destination_time,
    description,
    amount,
    sort_order
  )
  select
    v_resolution_id,
    (item.value->>'expense_date')::date,
    item.value->>'category',
    trim(coalesce(item.value->>'origin', '')),
    trim(coalesce(item.value->>'destination', '')),
    nullif(item.value->>'destination_time', '')::time,
    trim(coalesce(item.value->>'description', '')),
    round((item.value->>'amount')::numeric),
    coalesce((item.value->>'sort_order')::integer, item.ordinality::integer - 1)
  from jsonb_array_elements(p_items) with ordinality as item(value, ordinality);

  return v_resolution_id;
end;
$function$;
