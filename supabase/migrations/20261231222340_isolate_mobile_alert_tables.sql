-- No direct client reads or writes, even if table privileges change.
-- Only the owner-checked functions access these tables on behalf of the app.
create policy block_client_access on erp_mobile.config as restrictive for all
  to anon,authenticated using (false) with check (false);
create policy block_client_access on erp_mobile.events as restrictive for all
  to anon,authenticated using (false) with check (false);
