alter table public.labor_workbook_construction_preferences
  add column selected_buildings text[] not null default '{}'::text[]
    check (cardinality(selected_buildings) <= 512);
