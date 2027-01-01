-- PostgREST uses safeupdate. Address only the configured owner or current device.
create or replace function erp_mobile.disconnect_push(reason text) returns void
language plpgsql set search_path='' as $$
begin
  update erp_mobile.config set subscription=null,binding=null,ticket=null,ticket_until=null,
    last_sent=null,problem=reason,retry_after=null where singleton;
  delete from erp_mobile.events where created_at<=clock_timestamp();
end $$;
revoke execute on function erp_mobile.disconnect_push(text) from public,anon,authenticated,service_role;

create or replace function erp_mobile.settings(action text, choices text[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  cfg erp_mobile.config;
  who uuid := auth.uid();
begin
  if who is null or who is distinct from erp_mobile.owner() then
    if action='read' then return null; end if;
    raise insufficient_privilege;
  end if;
  if action='save' then
    if choices is null or cardinality(choices)>10 or array_position(choices,null) is not null
      or not choices <@ array['signup','site','bug','improvement','question','other','runtime','backend','approval','decision']
      then raise invalid_parameter_value; end if;
    update erp_mobile.config set enabled=choices where owner_id=who;
    delete from erp_mobile.events where not (kind=any(choices));
  elsif action='disconnect' then
    perform erp_mobile.disconnect_push(null);
  elsif action is distinct from 'read' then
    raise invalid_parameter_value;
  end if;
  select * into strict cfg from erp_mobile.config;
  -- The browser never receives the subscription endpoint, auth or VAPID signing secret.
  return jsonb_build_object('owner',who,'connected',cfg.binding is not null,
    'enabled',cfg.enabled,'lastSent',cfg.last_sent,'problem',cfg.problem,
    'publicKey',cfg.vapid_public,'deviceKey',cfg.subscription#>>'{keys,p256dh}');
end $$;

create or replace function erp_mobile.tick() returns void language plpgsql set search_path='' as $$
declare
  t uuid;
  endpoint text;
begin
  if not exists(select 1 from erp_mobile.events) then return; end if;
  delete from erp_mobile.events where created_at<now()-interval '24 hours';
  if erp_mobile.owner() is null then
    delete from erp_mobile.events where created_at<=clock_timestamp();
    return;
  end if;
  update erp_mobile.config set ticket=gen_random_uuid(),ticket_until=now()+interval '55 seconds'
    where binding is not null and coalesce(ticket_until,now())<=now() and coalesce(retry_after,now())<=now()
      and exists (select 1 from erp_mobile.events e where e.attempts<4 and e.kind=any(enabled))
    returning ticket, worker_url into t, endpoint;
  if t is not null and endpoint is not null then
    perform net.http_post(url:=endpoint,body:=jsonb_build_object('action','deliver','ticket',t),timeout_milliseconds:=20000);
  end if;
end $$;

-- Called only through the service_role RPC. During initial provisioning
-- the server stores a generated VAPID secret in Vault. It never enters pg_net.
create or replace function erp_mobile.worker(action text, params jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  cfg erp_mobile.config;
  batch_id uuid;
  items jsonb;
  signing_key text;
  sub jsonb;
  outcome text;
begin
  if auth.role() is distinct from 'service_role' then raise insufficient_privilege; end if;
  select * into cfg from erp_mobile.config for update;
  if not found or cfg.owner_id is distinct from erp_mobile.owner() then return null; end if;
  if action in ('setup_check','initialize') then
    if cfg.vapid_secret is not null or cfg.ticket is null or cfg.ticket_until<=now()
      or cfg.ticket is distinct from (params->>'ticket')::uuid then return null; end if;
    if action='setup_check' then return jsonb_build_object('ok',true); end if;
    if coalesce(params->>'publicKey','') !~ '^B[A-Za-z0-9_-]{86}$'
      or coalesce(params->>'privateKey','') !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
    update erp_mobile.config set
      vapid_secret=vault.create_secret(params->>'privateKey','erp_push_vapid'),
      vapid_public=params->>'publicKey',ticket=null,ticket_until=null where ticket=cfg.ticket;
    return jsonb_build_object('ok',true);
  elsif action='register' then
    if cfg.owner_id is distinct from (params->>'owner')::uuid or cfg.vapid_secret is null
      or cfg.vapid_public is distinct from params->>'publicKey' then return null; end if;
    sub:=params->'subscription';
    if length(sub->>'endpoint')>2048 or coalesce(sub->>'endpoint','') !~ '^https://fcm[.]googleapis[.]com/(fcm/send|wp)/[A-Za-z0-9_:=.-]{12,}$'
      or coalesce(sub#>>'{keys,p256dh}','') !~ '^B[A-Za-z0-9_-]{86}$'
      or coalesce(sub#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}$' then return null; end if;
    if cfg.binding is not null then
      return jsonb_build_object('ok',cfg.subscription=sub);
    end if;
    perform erp_mobile.disconnect_push(null);
    update erp_mobile.config set subscription=sub,binding=gen_random_uuid() where owner_id=cfg.owner_id;
    return jsonb_build_object('ok',true);
  end if;
  if cfg.binding is null or cfg.vapid_secret is null then return null; end if;
  batch_id := (params->>'ticket')::uuid;
  if action='test' then
    if cfg.owner_id is distinct from (params->>'owner')::uuid then return null; end if;
  elsif action='claim' then
    if batch_id is null or cfg.ticket is distinct from batch_id or cfg.ticket_until<=now() then return null; end if;
    update erp_mobile.config set ticket=null where ticket=batch_id;
    with claimed as (
      update erp_mobile.events e set batch=batch_id,attempts=attempts+1
        where e.kind=any(cfg.enabled) and e.attempts<4 returning kind,detail,created_at
    ), grouped as (
      select kind,detail,count(*) as n,min(created_at) as since from claimed group by kind,detail
    ) select jsonb_agg(to_jsonb(g) order by since) into items from grouped g;
    if items is null then return null; end if;
  elsif action in ('finish','tested') then
    if cfg.binding is distinct from (params->>'binding')::uuid then return null; end if;
    if action='finish' and not exists(select 1 from erp_mobile.events e where e.batch=batch_id) then return null; end if;
    outcome:=params->>'status';
    if outcome='expired' then
      perform erp_mobile.disconnect_push('expired');
    elsif outcome='sent' then
      if action='finish' then delete from erp_mobile.events e where e.batch=batch_id; end if;
      update erp_mobile.config set last_sent=now(),problem=null,retry_after=null where binding=cfg.binding;
    else
      update erp_mobile.config set problem=case when outcome in ('busy','blocked') then outcome else 'network' end,
        retry_after=now()+make_interval(secs=>greatest(60,least(3600,coalesce((params->>'delay')::int,60)))) where binding=cfg.binding;
    end if;
    return jsonb_build_object('ok',true);
  else
    return null;
  end if;
  select decrypted_secret into strict signing_key from vault.decrypted_secrets where id=cfg.vapid_secret;
  return jsonb_build_object('binding',cfg.binding,'subscription',cfg.subscription,'items',items,
    'publicKey',cfg.vapid_public,'privateKey',signing_key);
end $$;
-- CREATE OR REPLACE preserves the existing grants. Keep the service
-- entry points unavailable to clients, including the designated owner.
revoke execute on function erp_mobile.worker(text,jsonb),public.erp_mobile_worker(text,jsonb)
  from public,anon,authenticated;
