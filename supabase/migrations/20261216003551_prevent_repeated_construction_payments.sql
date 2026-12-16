-- Closed workbook snapshots are the authoritative source for paid household/stage pairs.
create function public.labor_construction_payment_coverage_v1(p_payments jsonb)
returns table(source_key text, payment jsonb, has_payment boolean)
language sql immutable security invoker set search_path = ''
as $function$
  with linked as (
    select row, (case when jsonb_typeof(row->'sourceUnits') = 'array' then row->'sourceUnits'
                       else '[]'::jsonb end) || jsonb_build_array(row->>'sourceUnit') as source_keys
    from jsonb_array_elements(case when jsonb_typeof(p_payments) = 'array' then p_payments
                                    else '[]'::jsonb end) row
    where row ? 'sourceUnits' or row ? 'sourceUnit'
  ), pricing as (
    select row, source_keys, p.amount, p.qty, p.rate, p.cut, p.extra, p.deduction
    from linked
    cross join lateral (
      select max(value) filter (where field = 'amount') as amount,
             max(value) filter (where field = 'quantity') as qty,
             max(value) filter (where field = 'rate') as rate,
             max(value) filter (where field = 'cut') as cut,
             max(value) filter (where field = 'extra') as extra,
             max(value) filter (where field = 'deduction') as deduction
      from (
        select field, case when raw_value ~ '^[[:space:]]*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?[[:space:]]*$'
                            and pg_input_is_valid(raw_value, 'numeric') then raw_value::numeric end as value
        from unnest(array['amount','quantity','rate','cut','extra','deduction']) field
        cross join lateral (select replace(row->>field, ',', '') as raw_value) raw
      ) normalized
    ) p
  ), priced as (
    select row, source_keys, coalesce(amount, trunc(qty * rate / divisor) * divisor, 0) as gross,
           coalesce(extra, 0) - coalesce(deduction, 0) as adjustment
    from pricing
    cross join lateral (select coalesce(nullif(cut, 0), 1) as divisor) rounding
  )
  select k.key, row, gross > 0 or gross + adjustment > 0
  from priced cross join lateral jsonb_array_elements_text(source_keys) k(key)
  where k.key is not null and k.key <> '';
$function$;
revoke all on function public.labor_construction_payment_coverage_v1(jsonb) from public, anon;
grant execute on function public.labor_construction_payment_coverage_v1(jsonb) to authenticated, service_role;

create function public.reject_repeated_construction_payments_v1()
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
  )
  select m.month, added.source_key into conflict_month, conflict_key
  from public.labor_workbook_months m
  cross join lateral public.labor_construction_payment_coverage_v1(m.snapshot->'payments') past
  join added on added.source_key = past.source_key
  where m.project_name = new.project_name and m.month < payment_month and past.has_payment
  order by m.month desc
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
revoke all on function public.reject_repeated_construction_payments_v1() from public, anon;
grant execute on function public.reject_repeated_construction_payments_v1() to authenticated, service_role;

create trigger reject_repeated_construction_payments_on_save
after insert or update of snapshot on public.labor_workbooks
for each row execute function public.reject_repeated_construction_payments_v1();

create trigger reject_repeated_construction_payments_on_close
after insert on public.labor_workbook_months
for each row execute function public.reject_repeated_construction_payments_v1();
