-- 노임관리 계약·실행내역: 독립 버전 저장. 기존 노임/계약 자료는 변경하지 않습니다.
-- 선행: user_profiles, get_my_runtime_access_v2().
begin;

insert into public.permission_definitions
(permission_key,area_code,menu_code,action_code,action_label,action_rank,is_sensitive,area_label,menu_label,is_preparing)
values ('labor.statement.manage','labor','statement','manage','적용',20,false,'노임 관리','내역서 연동 및 설정',false)
on conflict (permission_key) do nothing;


create or replace function public.labor_statement_access_v1(p_project text, p_manage boolean default false)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_access jsonb; v_profile public.user_profiles%rowtype;
  v_key text := case when p_manage then 'labor.statement.manage' else 'labor.cost.view' end; v_granted boolean; v_effect text;
begin
  if auth.uid() is null or nullif(btrim(p_project), '') is null then return false; end if;
  select * into v_profile from public.user_profiles where auth_user_id = auth.uid() limit 1;
  if not found or coalesce(v_profile.account_status, 'active') <> 'active' then return false; end if;
  if v_profile.role = '최고관리자' then return true; end if;
  select to_jsonb(public.get_my_runtime_access_v2()) into v_access;
  if coalesce(v_access->>'access_scope', '') <> 'all'
    and not (coalesce(v_access->'project_names', '[]'::jsonb) ? p_project) then return false; end if;
  v_granted := coalesce(v_access->'template_permissions', '[]'::jsonb) ? v_key
    or coalesce(v_access->'special_permissions', '[]'::jsonb) ? v_key;
  select e->>'effect' into v_effect from jsonb_array_elements(coalesce(v_access->'permission_overrides', '[]'::jsonb)) e
    where e->>'permission_key' = v_key and e->>'scope_key' = '*' limit 1;
  if v_effect is not null then v_granted := v_effect = 'allow'; end if;
  select e->>'effect' into v_effect from jsonb_array_elements(coalesce(v_access->'permission_overrides', '[]'::jsonb)) e
    where e->>'permission_key' = v_key and e->>'scope_key' = p_project limit 1;
  if v_effect is not null then v_granted := v_effect = 'allow'; end if;
  return coalesce(v_granted, false);
end;
$$;
revoke all on function public.labor_statement_access_v1(text,boolean) from public, anon;
grant execute on function public.labor_statement_access_v1(text,boolean) to authenticated;

create table if not exists public.labor_statement_versions (
  id uuid primary key default gen_random_uuid(),
  project_name text not null,
  revision integer not null check (revision > 0),
  source_file text not null,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  item_count integer not null check (item_count between 1 and 5000),
  contract_total numeric not null,
  execution_total numeric not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_name, revision)
);
alter table public.labor_statement_versions enable row level security;
revoke all on public.labor_statement_versions from anon, authenticated;
grant select on public.labor_statement_versions to authenticated;
drop policy if exists labor_statement_read_v1 on public.labor_statement_versions;
create policy labor_statement_read_v1 on public.labor_statement_versions for select to authenticated
  using (public.labor_statement_access_v1(project_name));

create or replace function public.apply_labor_statement_v1(
  p_project text, p_source_file text, p_items jsonb, p_expected_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_latest public.labor_statement_versions%rowtype;
  v_saved public.labor_statement_versions%rowtype;
  v_row jsonb; v_clean jsonb; v_rows jsonb := '[]'::jsonb; v_key text;
  v_contract numeric; v_execution numeric; v_contract_total numeric := 0; v_execution_total numeric := 0;
  v_composite text[]; v_identity text; v_seen text[] := '{}';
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
    v_identity := jsonb_build_array(v_clean->>'location',v_clean->>'composition',v_clean->>'process',
      to_jsonb(v_composite),v_clean->>'item_name',v_clean->>'specification',v_clean->>'unit')::text;
    if v_identity = any(v_seen) then raise exception '중복 품목이 있습니다.'; end if;
    v_seen := array_append(v_seen, v_identity);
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
$$;
revoke all on function public.apply_labor_statement_v1(text,text,jsonb,uuid) from public, anon;
grant execute on function public.apply_labor_statement_v1(text,text,jsonb,uuid) to authenticated;
commit;
