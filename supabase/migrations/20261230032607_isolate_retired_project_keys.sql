-- Each project_name is also an immutable storage / permission key throughout the ERP.
-- Never rename old data or recycle that key, even after a second or third retirement.
set local lock_timeout = '5s';
lock table public.project_registry in share row exclusive mode;

create table site_guard.project_key_ledger (
  storage_key text primary key,
  name_key text not null,
  generation integer not null check (generation >= 1),
  current_site boolean not null,
  unique(name_key, generation)
);
create unique index one_registered_site_per_name on site_guard.project_key_ledger(name_key) where current_site;
alter table site_guard.project_key_ledger enable row level security;
revoke all on site_guard.project_key_ledger from public, anon, authenticated, service_role;
create policy project_keys_internal_only on site_guard.project_key_ledger
  as restrictive for all to public using (false) with check (false);

-- Reserve all pre-migration keys, including sites left only in non-public modules,
-- historical documents, permission overrides or old profile arrays. No copied work data.
do $seed$
declare t record;
begin
  for t in
    select n.nspname, c.relname
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attname='project_name' and not a.attisdropped
    where n.nspname in ('public','workforce_private','claim_formats','approval_preferences')
      and c.relkind in ('r','p') and c.relname <> 'user_profiles'
  loop
    execute format($insert$
      insert into site_guard.project_key_ledger
      select distinct k,k,1,false from (
        select lower(regexp_replace(project_name,'[[:space:]]','','g')) k from %I.%I
      ) names where k not in ('','본사','전체현장')
      on conflict do nothing
    $insert$, t.nspname,t.relname);
  end loop;
  insert into site_guard.project_key_ledger
  select distinct k,k,1,false from (
    select lower(regexp_replace(name,'[[:space:]]','','g')) k from (
      select unnest(array_append(project_names,project_name)) as name
        from public.user_profiles where account_status is distinct from 'pending'
      union all select scope_key from public.user_permission_overrides_v2 where scope_key <> '*'
      union all select sender_project_name from public.messenger_messages
      union all select jsonb_array_elements_text(payload#>'{projectSettings,displayProjectNames}')
        from public.weekly_overviews where jsonb_typeof(payload#>'{projectSettings,displayProjectNames}')='array'
      union all select s->>'name' from public.weekly_overviews w cross join lateral
        jsonb_array_elements(case when jsonb_typeof(w.payload#>'{director,sites}')='array'
          then w.payload#>'{director,sites}' else '[]'::jsonb end) s
    ) history
  ) names where k not in ('','본사','전체현장') on conflict do nothing;

  update site_guard.project_key_ledger k set current_site=true
    from public.project_registry p where k.storage_key=lower(regexp_replace(p.project_name,'[[:space:]]','','g'));
  if (select count(*) from public.project_registry) <>
     (select count(*) from site_guard.project_key_ledger where current_site) then
    raise exception '현재 현장명 중 중복·예약된 이름이 있습니다. 현장명 검토가 필요합니다.';
  end if;
end $seed$;

-- A live normalized name is unique. A new registration always gets the next unused key.
-- The ledger and the project row change within the same transaction.
create function site_guard.allocate_project_key() returns trigger
language plpgsql security definer set search_path = '' as $body$
declare
  base text;
  candidate text;
  seq integer;
begin
  if tg_op='DELETE' then
    update site_guard.project_key_ledger set current_site=false
      where storage_key=lower(regexp_replace(old.project_name,'[[:space:]]','','g')) and current_site;
    if not found then raise exception '등록 현장 식별 정보를 확인해 주세요.'; end if;
    return old;
  end if;
  if tg_op='UPDATE' then
    if old.project_name is distinct from new.project_name then
      raise exception '기존 현장의 이름은 변경할 수 없습니다.';
    end if;
    return new;
  end if;

  base:=lower(regexp_replace(new.project_name,'[[:space:]]','','g'));
  if base is null or base in ('','본사','전체현장') or base ~ '\(재등록[0-9]+\)$' then
    raise exception '현장명을 확인해 주세요. 재등록 번호는 시스템에서 부여합니다.';
  end if;
  if exists(select 1 from site_guard.project_key_ledger where name_key=base and current_site) then
    raise exception '이미 등록된 현장입니다. 기존 현장을 확인해 주세요.' using errcode='23505';
  end if;
  select coalesce(max(generation),0)+1 into seq from site_guard.project_key_ledger where name_key=base;
  loop
    candidate:=case when seq=1 then base else base||'(재등록'||seq||')' end;
    exit when not exists(select 1 from site_guard.project_key_ledger where storage_key=candidate);
    seq:=seq+1;
  end loop;
  if seq>1 then new.project_name:=new.project_name||' (재등록 '||seq||')'; end if;
  if char_length(new.project_name)>256 then raise exception '현장명 길이를 줄여 주세요.'; end if;
  insert into site_guard.project_key_ledger values(candidate,base,seq,true);
  return new;
end $body$;
revoke all on function site_guard.allocate_project_key() from public, anon, authenticated, service_role;
create trigger project_key_allocate before insert or update of project_name on public.project_registry
for each row execute function site_guard.allocate_project_key();
create trigger project_key_retire after delete on public.project_registry
for each row execute function site_guard.allocate_project_key();

-- Keep the deployed access checks, signatures and grants. Stop on any unexpected
-- definition instead of overwriting concurrent edits in these long-lived RPCs.
do $upgrade$
declare
  change record;
  ddl text;
begin
  for change in select * from (values
    ('public.admin_save_project_v1(text,text,jsonb)',
      $old$insert into public.project_registry(project_name) values(v_project)
  on conflict(project_name) do nothing;$old$,
      $new$if v_is_new then
    insert into public.project_registry(project_name) values(v_project)
      returning project_name into v_project;
  else
    perform 1 from public.project_registry where project_name=v_project for update;
    if not found then raise exception '존재하지 않는 현장입니다.'; end if;
  end if;$new$),
    ('public.admin_save_project_registration_v190(text,text,jsonb,date,date)',
      $old$where project_name=btrim(p_project_name);$old$,
      $new$where project_name=result->>'project_name';$new$),
    ('public.review_signup(uuid,text,text)',
      $old$insert into public.project_registry(project_name,start_date,end_date) values(project,r.start_date,r.end_date);$old$,
      $new$insert into public.project_registry(project_name,start_date,end_date) values(project,r.start_date,r.end_date)
      returning project_name into project;$new$),

    -- Membership, including legacy fallback, and the administrator's preview
    -- must use the same registration boundary as the normal site picker.
    ('public.get_my_runtime_access_v2()',
      $old$where p.auth_user_id = v_user_id$old$,
      $new$where p.auth_user_id = v_user_id
          and exists(select 1 from public.project_registry r where r.project_name=p.project_name)$new$),
    ('public.get_my_runtime_access_v2()',
      $old$when v_legacy_project_name not in ('', '본사', '전체현장') then jsonb_build_array(v_legacy_project_name)$old$,
      $new$when exists(select 1 from public.project_registry r where r.project_name=v_legacy_project_name)
        then jsonb_build_array(v_legacy_project_name)$new$),
    ('public.get_my_runtime_access_v2()',
      $old$where o.auth_user_id = v_user_id$old$,
      $new$where o.auth_user_id = v_user_id and (o.scope_key='*' or
          exists(select 1 from public.project_registry r where r.project_name=o.scope_key))$new$),
    ('erp_navigation.preview_members()',
      $old$btrim(coalesce(u.project_name,'')) as home$old$,
      $new$case when u.project_name in ('본사','전체현장') or
        exists(select 1 from public.project_registry r where r.project_name=u.project_name)
        then u.project_name else '' end as home$new$),
    ('erp_navigation.preview_members()',
      $old$where p.auth_user_id=m.id and p.is_active$old$,
      $new$where p.auth_user_id=m.id and p.is_active
          and exists(select 1 from public.project_registry r where r.project_name=p.project_name)$new$),
    ('erp_navigation.preview_members()',
      $old$and o.auth_user_id=m.id and o.permission_key$old$,
      $new$and o.auth_user_id=m.id and (o.scope_key='*' or
        exists(select 1 from public.project_registry r where r.project_name=o.scope_key)) and o.permission_key$new$),

    -- Both all-project and explicit lookups are filtered before reading names or links.
    ('workforce_private.attendance_directory(text,text)',
      $old$select distinct project_name from public.daily_reports where p_project='전체현장'
    union select p_project where p_project<>'전체현장'$old$,
      $new$select r.project_name from public.project_registry r
    where r.project_name=p_project or (p_project='전체현장' and exists(
      select 1 from public.daily_reports d where d.project_name=r.project_name))$new$),
    ('workforce_private.attendance_directory(text,text)',
      $old$if sites is null then raise insufficient_privilege; end if;$old$,
      $new$if sites is null and p_project='전체현장' and access_info->>'access_scope'='all' then
    return jsonb_build_object('sites','[]'::jsonb,'records','[]'::jsonb);
  end if;
  if sites is null then raise insufficient_privilege; end if;$new$)
  ) as changes(signature, needle, replacement)
  loop
    ddl:=replace(pg_catalog.pg_get_functiondef(change.signature::regprocedure), chr(13), '');
    if cardinality(string_to_array(ddl,change.needle)) <> 2 then
      raise exception 'Unexpected definition for %',change.signature;
    end if;
    execute replace(ddl, change.needle, change.replacement);
  end loop;
end $upgrade$;
