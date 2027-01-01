-- Only the checked admin routines and the signup transaction may use these records.
-- A future permissive policy must not open raw access to the settings.
create policy role_defaults_rpc_only on site_guard.construction_role_defaults
  as restrictive for all to anon, authenticated using (false) with check (false);
