-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/expenseResolutionSave.sql in an empty test database.
-- This fixture deliberately fails if the database already contains the auth schema.
begin;
create schema auth;
create function auth.uid() returns uuid language sql as
  $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function public.expense_resolution_can_access_project(text) returns boolean language sql as
  $$ select $1 = 'test' $$;
create table public.user_profiles (auth_user_id uuid, manager_name text);
create table public.expense_resolutions (
  id uuid primary key default gen_random_uuid(), project_name text, expense_month date,
  claim_date date, claimant_name text, status text, total_amount numeric(14, 0),
  created_by uuid, created_by_name text, updated_at timestamptz
);
create table public.expense_resolution_items (
  resolution_id uuid references public.expense_resolutions, expense_date date, category text,
  origin text, destination text, destination_time time, description text, amount numeric(14, 0),
  sort_order integer
);

\ir ../supabase/migrations/20261223235300_include_toll_fuel_in_expense_resolution_total.sql

do $test$
declare
  doc uuid;
  day constant date := '2026-01-01';
  items jsonb := '[
    {"expense_date":"2026-01-01","category":"toll","amount":4200,"description":"__TOLL_V2__:{\"distanceKm\":\"46.5\",\"fuelAmount\":18400}"},
    {"expense_date":"2026-01-01","category":"toll","amount":2000,"description":"13.2"},
    {"expense_date":"2026-01-01","category":"fuel","amount":3000,"origin":"A","destination":"B"},
    {"expense_date":"2026-01-01","category":"other","amount":1000,"description":"__TOLL_V2__:{\"fuelAmount\":9999}"}
  ]';
  expected numeric;
  actual numeric;
begin
  -- Insert, save unchanged, edit the embedded fuel, then remove it.
  foreach expected in array array[28600, 28600, 17700, 10200] loop
    if expected = 17700 then
      items := jsonb_set(items, '{0,description}', to_jsonb('__TOLL_V2__:{"fuelAmount":"7,500"}'::text));
    elsif expected = 10200 then
      items := jsonb_set(items, '{0,description}', '"46.5"');
    end if;
    doc := public.save_expense_resolution(doc, 'test', day, day, 'tester', items);
    select total_amount into strict actual from public.expense_resolutions where id = doc;
    if actual is distinct from expected then
      raise exception 'Expected total %, got %', expected, actual;
    end if;
    if (select count(*) from public.expense_resolutions) <> 1
       or (select count(*) from public.expense_resolution_items where resolution_id = doc) <> 4
       or not exists (
         select 1 from public.expense_resolution_items
         where resolution_id = doc and sort_order = 0 and amount = 4200
           and description = items->0->>'description'
       ) then
      raise exception 'Unexpected duplicate document, changed toll amount, or changed detail rows';
    end if;
  end loop;
end;
$test$;
rollback;
