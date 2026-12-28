-- This is an independent reference, never an update of progress_claims or contract items.
create schema claim_formats;
revoke all on schema claim_formats from public, anon;
grant usage on schema claim_formats to authenticated;

create table claim_formats.project_formats (
  project_name text primary key check (project_name <> '' and project_name = btrim(project_name)),
  registration jsonb not null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  constraint valid_registration check ((
    jsonb_typeof(registration) = 'object'
    and octet_length(registration::text) <= 4194304
    and jsonb_typeof(registration->'format') = 'object'
    and length(registration#>>'{format,sheet}') > 0
    and length(registration#>>'{format,cover}') > 0
    and jsonb_array_length(registration#>'{format,starts}') = 4
    and jsonb_typeof(registration->'header') = 'string'
    and length(registration->>'project') > 0
    and jsonb_typeof(registration->'round') = 'number'
    and (registration->>'round')::integer > 0
    and jsonb_array_length(registration->'totals') = 4
    and jsonb_array_length(registration->'rows') between 1 and 20000
  ) is true)
);
alter table claim_formats.project_formats enable row level security;
revoke all on claim_formats.project_formats from public, anon, authenticated;
grant select, insert, update on claim_formats.project_formats to authenticated;

create function claim_formats.allowed(site text, permission text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select auth.uid() is not null
    and nullif(btrim(site),'') is not null
    and public.progress_user_can_access_project(site)
    and public.labor_permission_allowed_v52_33(auth.uid(),'claim.statement.view',site)
    and (permission = 'view' or public.labor_permission_allowed_v52_33(auth.uid(),'claim.statement.' || permission,site))
$$;
revoke all on function claim_formats.allowed(text,text) from public, anon;
grant execute on function claim_formats.allowed(text,text) to authenticated;

create policy format_select on claim_formats.project_formats for select to authenticated
  using (claim_formats.allowed(project_name,'view'));
create policy format_insert on claim_formats.project_formats for insert to authenticated
  with check (claim_formats.allowed(project_name,'create') and updated_by = (select auth.uid()));
create policy format_update on claim_formats.project_formats for update to authenticated
  using (claim_formats.allowed(project_name,'edit'))
  with check (claim_formats.allowed(project_name,'edit') and updated_by = (select auth.uid()));

create function public.get_project_claim_format(p_project_name text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  current_format claim_formats.project_formats;
begin
  if claim_formats.allowed(p_project_name,'view') is not true then
    raise exception '기성 양식 조회 권한이 없습니다.' using errcode='42501';
  end if;
  select * into current_format from claim_formats.project_formats where project_name = p_project_name;
  return jsonb_build_object(
    'registration',current_format.registration, 'revision',coalesce(current_format.revision,0),
    'canCreate',claim_formats.allowed(p_project_name,'create'),
    'canEdit',claim_formats.allowed(p_project_name,'edit')
  );
end;
$$;

create function public.save_project_claim_format(p_project_name text, p_registration jsonb, p_revision integer)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  next_revision integer;
begin
  if p_revision is null or p_revision < 0 then
    raise exception '양식 버전을 확인해 주세요.' using errcode='22023';
  end if;
  if claim_formats.allowed(p_project_name,case when p_revision=0 then 'create' else 'edit' end) is not true then
    raise exception '현장 기성 양식 등록 또는 수정 권한이 없습니다.' using errcode='42501';
  end if;
  if p_revision = 0 then
    insert into claim_formats.project_formats(project_name,registration)
      values (p_project_name,p_registration)
      on conflict (project_name) do nothing returning revision into next_revision;
  else
    update claim_formats.project_formats
    set registration=p_registration, revision=revision+1, updated_by=auth.uid(), updated_at=now()
    where project_name=p_project_name and revision=p_revision returning revision into next_revision;
  end if;
  if next_revision is null then
    raise exception '현장 양식이 변경되었습니다. 다시 불러와 주세요.' using errcode='PT409';
  end if;
  return next_revision;
end;
$$;
revoke all on function public.get_project_claim_format(text) from public, anon;
revoke all on function public.save_project_claim_format(text,jsonb,integer) from public, anon;
grant execute on function public.get_project_claim_format(text) to authenticated;
grant execute on function public.save_project_claim_format(text,jsonb,integer) to authenticated;
notify pgrst, 'reload schema';
