create table public.labor_workbook_construction_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  project_name text not null check (char_length(btrim(project_name)) between 1 and 256),
  active_process text not null default '' check (char_length(active_process) <= 256),
  hidden_processes text[] not null default '{}' check (cardinality(hidden_processes) <= 512),
  process_order text[] not null default '{}' check (cardinality(process_order) <= 512),
  primary key (user_id, project_name)
);

alter table public.labor_workbook_construction_preferences enable row level security;

revoke all on public.labor_workbook_construction_preferences from public, anon, authenticated;
grant select, insert, update on public.labor_workbook_construction_preferences to authenticated;

create policy construction_preferences_read
on public.labor_workbook_construction_preferences
for select to authenticated
using ((select auth.uid()) = user_id and public.labor_statement_access_v1(project_name, false));

create policy construction_preferences_insert
on public.labor_workbook_construction_preferences
for insert to authenticated
with check ((select auth.uid()) = user_id and public.labor_statement_access_v1(project_name, false));

create policy construction_preferences_update
on public.labor_workbook_construction_preferences
for update to authenticated
using ((select auth.uid()) = user_id and public.labor_statement_access_v1(project_name, false))
with check ((select auth.uid()) = user_id and public.labor_statement_access_v1(project_name, false));
