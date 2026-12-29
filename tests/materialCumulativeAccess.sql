-- Empty disposable PostgreSQL database only. Run with psql -v ON_ERROR_STOP=1.
begin;
create role anon;
create role authenticated;
create schema auth;
create schema site_guard;
grant usage on schema site_guard,auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select current_setting('qa.actor')::uuid $$;
create table public.project_registry(project_name text primary key);
create table public.user_profiles(auth_user_id uuid,role text,account_status text,organization_type text,project_name text);
insert into public.user_profiles select ('00000000-0000-0000-0000-00000000000'||n)::uuid,
  case when n=2 then '최고관리자' else '담당자' end,case when n=4 then 'disabled' else 'active' end,'현장','A'
  from generate_series(1,4) n;
create function public.labor_permission_allowed_v52_33(uuid,text,text) returns boolean language sql stable as $$
  select case right($1::text,1) when '1' then $3='A' when '2' then true
    when '3' then $3='A' and $2='material.input.view' else false end
$$;
create function public.admin_reset_material_order_test_v1(p_project_name text) returns jsonb
language plpgsql security definer as $$
declare v_role text;
begin
  select role into v_role from public.user_profiles where auth_user_id=auth.uid() and account_status='active';
  if v_role <> '최고관리자' then raise exception 'denied'; end if;
  return '{}'::jsonb;
end $$;

grant execute on function public.admin_reset_material_order_test_v1(text) to authenticated;
insert into public.project_registry values ('A'),('B');
create table public.material_input_imports(id int primary key,project_name text);
create table public.material_input_records(import_id int,project_name text,amount numeric);
create table public.material_project_materials(project_name text);
create table public.material_order_project_settings(project_name text);
create table public.material_order_setting_history(project_name text);
create table public.material_supply_order_sequence(project_name text);
create table public.material_supply_project_items(id int primary key,project_name text);
create table public.material_orders(id int primary key,project_name text);
create table public.material_order_items(order_id int);
create table public.material_supply_orders(id int primary key,project_name text,status text);
create table public.material_supply_order_items(order_id int,project_material_id int,material_id uuid,current_order_quantity numeric);
create view public.material_supply_cumulative as
 SELECT o.project_name,
    i.project_material_id,
    max(i.material_id::text)::uuid AS material_id,
    sum(i.current_order_quantity)::numeric(18,4) AS cumulative_order_quantity
   FROM material_supply_orders o
     JOIN material_supply_order_items i ON i.order_id = o.id
  WHERE (o.status = ANY (ARRAY['ordered'::text, 'confirmed'::text])) AND i.project_material_id IS NOT NULL
  GROUP BY o.project_name, i.project_material_id;
grant all on all tables in schema public to anon, authenticated;
do $$ declare t text;
begin
  for t in select tablename from pg_tables where schemaname='public' and tablename like 'material_%' loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy existing on public.%I for all to authenticated using(true) with check(true)',t);
  end loop;
end $$;
insert into public.material_supply_project_items values (11,'A'),(22,'B');
insert into public.material_supply_orders values (1,'A','confirmed'),(2,'B','confirmed'),(3,'A','ordered'),(4,'A','draft'),(5,'A','cancelled');
insert into public.material_supply_order_items values (1,11,null,2.1234),(2,22,null,7),(3,11,null,3),(4,11,null,9),(5,11,null,9),(1,null,null,9);
insert into public.material_orders values (1,'A'),(2,'B');
insert into public.material_order_items values (1),(2);
insert into public.material_input_imports values (1,'A'),(2,'B');
insert into public.material_input_records values (1,'A',111),(2,'B',222);
insert into public.material_project_materials values ('A'),('B');
set local qa.actor='00000000-0000-0000-0000-000000000001';
set local role authenticated;
do $$ begin
  if (select count(*) from public.material_supply_cumulative)<>2 or
     (select sum(amount) from public.material_input_records)<>333 then raise exception 'pre-fix setup failed'; end if;
end $$;
reset role;
\ir ../supabase/migrations/20261229031804_protect_material_cumulative_access.sql

set local role authenticated;
do $$ begin
  if (select count(*) from public.material_supply_cumulative)<>1 or
     (select sum(cumulative_order_quantity) from public.material_supply_cumulative) is distinct from 5.1234 or
     (select sum(amount) from public.material_input_records) is distinct from 111::numeric or
     (select count(*) from public.material_order_items)<>1 or
     (select count(*) from public.material_supply_order_items)<>5 then raise exception 'assigned site scope'; end if;
  update public.material_input_records set amount=0 where project_name='B';
  if found then raise exception 'cross-site edit'; end if;
  delete from public.material_supply_order_items where order_id=2;
  if found then raise exception 'cross-site line delete'; end if;
  begin
    update public.material_supply_orders set project_name='B' where id=1;
    raise exception 'moved order';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.material_input_records values (2,'A',444);
    raise exception 'mismatched import';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.material_supply_order_items values (1,22,null,100);
    raise exception 'mismatched project material';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.material_supply_order_items values (2,11,null,100);
    raise exception 'mismatched order';
  exception when insufficient_privilege then null; end;
  insert into public.material_input_imports values (3,'A');
  insert into public.material_input_records values (3,'A',50);
  update public.material_input_records set amount=60 where import_id=3;
  if not found then raise exception 'own edit failed'; end if;
  insert into public.material_supply_order_items values (4,11,null,100);
end $$;
set local qa.actor='00000000-0000-0000-0000-000000000002';
do $$ begin
  if (select sum(cumulative_order_quantity) from public.material_supply_cumulative) is distinct from 12.1234
    or (select sum(amount) from public.material_input_records) is distinct from 393::numeric then raise exception 'admin totals'; end if;
end $$;
set local qa.actor='00000000-0000-0000-0000-000000000003';
do $$ begin
  if exists(select from public.material_supply_cumulative) or exists(select from public.material_supply_order_items)
    or (select count(*) from public.material_project_materials)<>1 or (select count(*) from public.material_input_records)<>2
    then raise exception 'input-only user'; end if;
end $$;
set local qa.actor='00000000-0000-0000-0000-000000000004';
do $$ begin
  if exists(select from public.material_supply_cumulative) or exists(select from public.material_input_records)
    then raise exception 'inactive user'; end if;
  begin
    perform public.admin_reset_material_order_test_v1('B');
    raise exception 'missing profile passed admin guard';
  exception when raise_exception then
    if sqlerrm not in ('denied','자재발주 테스트 초기화는 최고관리자만 가능합니다.') then raise; end if;
  end;
end $$;
reset role;
do $$ begin
  if has_table_privilege('anon','public.material_supply_cumulative','select')
    or has_table_privilege('anon','public.material_input_records','select')
    or has_table_privilege('authenticated','public.material_supply_orders','truncate')
    or has_function_privilege('anon','public.admin_reset_material_order_test_v1(text)','execute')
    then raise exception 'unwanted grants'; end if;
end $$;
rollback;
