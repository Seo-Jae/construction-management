-- One-time correction of the two reviewed July/August drafts. Match complete
-- header and item snapshots so no site, claimant or record IDs are embedded.
-- In any other database, or after a later edit, leave the documents alone.
do $repair$
declare
  targets uuid[];
  changed integer;
begin
  perform set_config('TimeZone', 'UTC', true);
  lock table public.expense_resolutions, public.expense_resolution_items
    in share row exclusive mode nowait;
  with reviewed(expense_month, header_hash, items_hash) as (
    values
      (date '2026-07-01', 'c6c33bc3e06ce6149b813cf936fb7977', 'bc8d999ae200dc645f6c585136780733'),
      (date '2026-08-01', '6344846b8afbd83bd081293d2ffa148e', 'ffcb41ba02c9fa34745d0bca03cc340c')
  )
  select array_agg(e.id) into targets
  from public.expense_resolutions e
  join reviewed r on r.expense_month = e.expense_month
    and r.header_hash = md5((to_jsonb(e) - 'total_amount')::text)
  where e.status = 'draft'
    and (select md5(jsonb_agg(to_jsonb(i) order by i.id)::text)
         from public.expense_resolution_items i where i.resolution_id = e.id) = r.items_hash
    and e.total_amount = (select sum(i.amount) from public.expense_resolution_items i
                          where i.resolution_id = e.id);

  if targets is null then return; end if;
  if cardinality(targets) <> 2 then
    raise exception 'Expense drafts changed since review. Recheck both documents.';
  end if;

  -- Only the timestamp trigger is suspended. The transaction holds both
  -- write locks through re-enable, and any exception rolls back the entire block.
  if not exists (
    select 1 from pg_trigger where tgrelid = 'public.expense_resolutions'::regclass
      and tgname = 'trg_expense_resolutions_updated_at' and tgenabled = 'O'
  ) then
    raise exception 'Unexpected expense timestamp trigger state';
  end if;
  alter table public.expense_resolutions disable trigger trg_expense_resolutions_updated_at;

  with amounts as (
    select i.resolution_id, sum(i.amount) as base,
           sum(case when i.category = 'toll' and starts_with(i.description, '__TOLL_V2__:')
                    then round((substr(i.description, length('__TOLL_V2__:') + 1)::jsonb->>'fuelAmount')::numeric)
                    else 0 end) as fuel
    from public.expense_resolution_items i
    where i.resolution_id = any(targets)
    group by i.resolution_id
  )
  update public.expense_resolutions e
     set total_amount = a.base + a.fuel
    from amounts a
   where e.id = a.resolution_id and e.status = 'draft'
     and e.total_amount = a.base and a.fuel > 0;

  get diagnostics changed = row_count;
  alter table public.expense_resolutions enable trigger trg_expense_resolutions_updated_at;
  if changed <> 2 then raise exception 'Expected two expense total corrections'; end if;
end;
$repair$;
