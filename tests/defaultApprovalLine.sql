-- psql -X -v ON_ERROR_STOP=1 -f tests/defaultApprovalLine.sql
-- Only for a fresh, disposable PostgreSQL database without an existing auth schema.
begin;
create schema auth;
create role authenticated;
create role anon;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key);
insert into auth.users select md5(n::text)::uuid from generate_series(1,5) n;
create function auth.uid() returns uuid language sql stable as $$
  select md5(current_setting('qa.actor'))::uuid
$$;
create function public.current_account_is_active() returns boolean language sql stable as $$
  select current_setting('qa.actor') in ('1','2')
$$;
create function public.labor_statement_access_v1(text,boolean) returns boolean language sql as $$select $1='A'$$;
create function public.labor_permission_allowed_v52_33(uuid,text,text) returns boolean language sql as $$
  select $1=auth.uid() and $2='report.proposal.view' and $3 in ('A','B')
$$;
create function public.list_report_approval_candidates() returns table(user_id uuid) language sql as $$
  select md5(i::text)::uuid from generate_series(1,5) i where md5(i::text)::uuid<>auth.uid()
$$;
create function public.labor_approval_candidates_v1(text) returns table(user_id uuid) language sql as $$
  select * from public.list_report_approval_candidates() where user_id<>md5('5')::uuid and $1='A'
$$;

\ir ../supabase/migrations/20261229024234_default_approval_lines.sql

set local role authenticated;
do $test$
declare
  a uuid:=md5('1')::uuid; b uuid:=md5('2')::uuid;
  c uuid:=md5('3')::uuid; d uuid:=md5('4')::uuid; e uuid:=md5('5')::uuid;
  ids uuid[];
begin
  if has_function_privilege('anon','public.set_default_approval_line_v1(text,text,uuid[],uuid[])','EXECUTE')
    then raise exception 'Anonymous update access'; end if;
  perform set_config('qa.actor','1',true);
  foreach ids slice 1 in array array[[a,b],[b,b],[c,e],[d,null::uuid]] loop
    begin
      perform public.set_default_approval_line_v1('A','labor',ids,'{}');
      raise exception 'Invalid route accepted';
    exception when raise_exception then if sqlerrm not like '%결재자%' then raise; end if; end;
  end loop;
  perform public.set_default_approval_line_v1('A','labor',array[d,b,c],'{}');
  perform public.set_default_approval_line_v1('A','proposal',array[b],'{}');
  perform public.set_default_approval_line_v1('B','proposal',array[c],'{}');
  if public.get_default_approval_line_v1('A','labor') is distinct from array[d,b,c]
    or public.get_default_approval_line_v1('A','proposal') is distinct from array[b]
    or public.get_default_approval_line_v1('B','proposal') is distinct from array[c]
    then raise exception 'Lost site, type or order'; end if;
  begin
    perform public.set_default_approval_line_v1('B','labor',array[b],'{}');
    raise exception 'Wrong site allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('qa.actor','2',true);
  if exists(select from approval_preferences.lines) then raise exception 'Other user can read preset'; end if;
  delete from approval_preferences.lines;
  if found then raise exception 'Other user deleted preset'; end if;
  perform public.set_default_approval_line_v1('A','labor',array[a],'{}');
  perform set_config('qa.actor','1',true);
  perform public.set_default_approval_line_v1('A','labor',array[b,c],array[d,b,c]);
  begin
    perform public.set_default_approval_line_v1('A','labor','{}',array[d,b,c]);
    raise exception 'Stale window cleared a new preset';
  exception when raise_exception then if sqlerrm not like '%다른 창%' then raise; end if; end;
  perform public.set_default_approval_line_v1('A','labor','{}',array[b,c]);
  if public.get_default_approval_line_v1('A','labor') is distinct from '{}'::uuid[]
    then raise exception 'Preset still present'; end if;
  perform set_config('qa.actor','2',true);
  if public.get_default_approval_line_v1('A','labor') is distinct from array[a]
    then raise exception 'Other preset affected'; end if;
end $test$;
rollback;
