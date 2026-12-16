create or replace function public.reject_repeated_construction_payments_v1()
returns trigger
language plpgsql security invoker set search_path = ''
as $function$
declare
  payment_month text := new.snapshot->>'month';
  existing_payments jsonb := '[]'::jsonb;
  conflict_month text;
  conflict_key text;
begin
  if tg_table_name = 'labor_workbook_months' then
    payment_month := new.month;
  elsif tg_op = 'UPDATE' then
    -- Opening a saved draft must remain possible so an existing duplicate can be removed.
    if old.snapshot->>'month' is distinct from payment_month then return new; end if;
    existing_payments := old.snapshot->'payments';
    if existing_payments is not distinct from new.snapshot->'payments' then return new; end if;
  end if;

  with added as materialized (
    select distinct newer.source_key
    from public.labor_construction_payment_coverage_v1(new.snapshot->'payments') newer
    where newer.has_payment and not exists (
      select 1 from jsonb_array_elements(coalesce(existing_payments, '[]')) older
      where older->>'id' = newer.payment->>'id'
        and older - 'note' = newer.payment - 'note'
    )
  ), archived_payments as materialized (
    -- Extract each archived payment array once before matching household keys.
    select m.month, m.snapshot->'payments' as payments
    from public.labor_workbook_months m
    where m.project_name = new.project_name and m.month < payment_month
      and exists (select 1 from added)
  ), paid_history as materialized (
    select m.month, past.source_key
    from archived_payments m
    cross join lateral public.labor_construction_payment_coverage_v1(m.payments) past
    where past.has_payment
  )
  select past.month, past.source_key into conflict_month, conflict_key
  from paid_history past
  join added on added.source_key = past.source_key
  order by past.month desc, past.source_key
  limit 1;

  if conflict_month is not null then
    if pg_input_is_valid(conflict_key, 'jsonb') then
      conflict_key := concat_ws(' · ',
        regexp_replace(conflict_key::jsonb->>0, '동$', '') || '동 ' || (conflict_key::jsonb->>1) || '호',
        conflict_key::jsonb->>2);
    end if;
    raise exception '이전 월에 이미 지급이 확정된 세대가 포함되어 있습니다. 지급월 % · %',
      conflict_month, conflict_key using errcode = '23514';
  end if;
  return new;
end;
$function$;
