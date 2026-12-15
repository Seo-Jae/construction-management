create table public.labor_workbook_process_links (
  project_name text not null,
  site_process text not null check (char_length(btrim(site_process)) > 0),
  process_code text not null check (process_code ~ '^P(0[1-9]|1[0-9]|20)$'),
  primary key (project_name, site_process)
);

alter table public.labor_workbook_process_links enable row level security;
revoke all on public.labor_workbook_process_links from public, anon, authenticated;
grant select, insert on public.labor_workbook_process_links to authenticated;

create policy process_links_read on public.labor_workbook_process_links
  for select to authenticated
  using (public.labor_statement_access_v1(project_name, false));

create policy process_links_insert on public.labor_workbook_process_links
  for insert to authenticated
  with check (public.labor_statement_access_v1(project_name, true));
