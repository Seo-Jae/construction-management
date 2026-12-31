-- One private Telegram recipient. Provision the verified owner UUID separately.
-- Neither the Telegram token nor event contents belong in the database.
create extension if not exists pg_net with schema extensions;
create schema erp_mobile;
revoke all on schema erp_mobile from public, anon, authenticated, service_role;
grant usage on schema erp_mobile to authenticated, service_role;

create table erp_mobile.config (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null, owner_email text not null,
  worker_url text not null check (worker_url ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/erp-mobile-alerts$'),
  enabled text[] not null default array['signup','site','bug','improvement','question','other','runtime','backend'],
  bot_id bigint, chat_id bigint check (chat_id > 0),
  challenge uuid, expires timestamptz,
  ticket uuid, ticket_until timestamptz, retry_after timestamptz,
  last_sent timestamptz, problem text,
  check ((chat_id is null) = (bot_id is null))
);
create table erp_mobile.events (
  id bigint generated always as identity primary key,
  kind text not null, detail text, created_at timestamptz not null default now(),
  bucket bigint, batch uuid, attempts integer not null default 0,
  unique (kind,detail,bucket)
);
alter table erp_mobile.config enable row level security;
alter table erp_mobile.events enable row level security;
revoke all on all tables in schema erp_mobile from public,anon,authenticated,service_role;

-- Re-check the original verified identity, even for background jobs. A new
-- account with the same address or another super administrator cannot inherit it.
create function erp_mobile.owner() returns uuid language sql stable set search_path='' as $$
  select c.owner_id from erp_mobile.config c
    join auth.users u on u.id=c.owner_id and lower(u.email)=c.owner_email
    join public.user_profiles p on p.auth_user_id=u.id and lower(p.email)=c.owner_email
   where p.role='최고관리자' and p.account_status='active' and u.email_confirmed_at is not null
     and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
$$;

create function erp_mobile.settings(action text, choices text[]) returns jsonb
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
    update erp_mobile.config set enabled=choices;
    delete from erp_mobile.events where not (kind=any(choices));
  elsif action='begin' then
    update erp_mobile.config set challenge=gen_random_uuid(), expires=now()+interval '5 minutes'
      where chat_id is null;
    if not found then raise invalid_parameter_value; end if;
  elsif action='disconnect' then
    update erp_mobile.config set chat_id=null,bot_id=null,challenge=null,expires=null,
      ticket=null,ticket_until=null,retry_after=null,last_sent=null,problem=null;
    delete from erp_mobile.events;
  elsif action is distinct from 'read' then
    raise invalid_parameter_value;
  end if;
  select * into strict cfg from erp_mobile.config;
  return jsonb_build_object('owner',who,'connected',cfg.chat_id is not null,
    'enabled',cfg.enabled,'lastSent',cfg.last_sent,'problem',cfg.problem,
    'challenge',case when cfg.expires>now() then cfg.challenge end,'expires',cfg.expires);
end $$;

-- Small insert only. No HTTP or waits on the delivery worker in a business transaction.
create function erp_mobile.enqueue(kind text, detail text default null) returns void
language sql set search_path='' as $$
  insert into erp_mobile.events(kind,detail,bucket)
    select $1,$2,case when $1 in ('runtime','backend') then floor(extract(epoch from now())/300)::bigint end
      from erp_mobile.config where chat_id is not null and $1=any(enabled)
        and owner_id=erp_mobile.owner()
  on conflict do nothing
$$;
create function erp_mobile.capture() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  case tg_table_name
    when 'user_profiles' then
      if new.account_status='pending' and not coalesce(new.is_legacy_account,false)
        and (tg_op='INSERT' or old.account_status is distinct from 'pending') then
        perform erp_mobile.enqueue('signup');
      end if;
    when 'signup_project_requests' then perform erp_mobile.enqueue('site');
    when 'system_feedback' then
      perform erp_mobile.enqueue(case when new.category in ('bug','question','improvement') then new.category else 'other' end);
    when 'report_document_approval_steps' then
      if new.status='pending' and new.approver_user_id=erp_mobile.owner()
        and (tg_op='INSERT' or old.status is distinct from 'pending') then
        perform erp_mobile.enqueue('approval');
      end if;
    when 'report_documents' then
      if new.status in ('approved','rejected') and old.status is distinct from new.status
        and new.author_user_id=erp_mobile.owner() then
        perform erp_mobile.enqueue('decision',new.status);
      end if;
  end case;
  return new;
exception when others then
  raise warning 'ERP mobile event skipped (%)',sqlstate;
  return new;
end $$;
create trigger erp_mobile_signup after insert or update of account_status on public.user_profiles
  for each row execute function erp_mobile.capture();
create trigger erp_mobile_site after insert on public.signup_project_requests
  for each row execute function erp_mobile.capture();
create trigger erp_mobile_feedback after insert on public.system_feedback
  for each row execute function erp_mobile.capture();
create trigger erp_mobile_approval after insert or update of status on public.report_document_approval_steps
  for each row execute function erp_mobile.capture();
create trigger erp_mobile_decision after update of status on public.report_documents
  for each row execute function erp_mobile.capture();

-- Never accept exception messages, URLs, form fields or free-form user text.
create function erp_mobile.fault(code text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_profiles where auth_user_id=auth.uid() and account_status='active'
  ) then raise insufficient_privilege; end if;
  if code in ('runtime','type','reference','promise','chunk') then
    perform erp_mobile.enqueue('runtime',code);
  elsif code in ('read','write','timeout','network') then
    perform erp_mobile.enqueue('backend',code);
  else raise invalid_parameter_value;
  end if;
end $$;

-- Called by cron only. The random ticket only allows the worker to drain
-- a pending batch once. No Telegram credentials or ERP fields enter pg_net.
create function erp_mobile.tick() returns void language plpgsql set search_path='' as $$
declare
  t uuid;
  endpoint text;
begin
  if not exists(select 1 from erp_mobile.events) then return; end if;
  delete from erp_mobile.events where created_at<now()-interval '24 hours';
  if erp_mobile.owner() is null then
    delete from erp_mobile.events;
    return;
  end if;
  update erp_mobile.config set ticket=gen_random_uuid(),ticket_until=now()+interval '55 seconds'
    where chat_id is not null and coalesce(ticket_until,now())<=now() and coalesce(retry_after,now())<=now()
      and exists (select 1 from erp_mobile.events e where e.attempts<4 and e.kind=any(enabled))
    returning ticket, worker_url into t, endpoint;
  if t is not null and endpoint is not null then
    perform net.http_post(url:=endpoint,body:=jsonb_build_object('action','deliver','ticket',t),timeout_milliseconds:=20000);
  end if;
end $$;

-- Invoked only by the Edge Function. Pair consumes a five-minute private
-- chat proof. Claim and finish are idempotent against replayed tickets.
create function erp_mobile.worker(action text, params jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  cfg erp_mobile.config;
  batch_id uuid;
  items jsonb;
begin
  if auth.role() is distinct from 'service_role' then raise insufficient_privilege; end if;
  select * into cfg from erp_mobile.config for update;
  if not found or cfg.owner_id is distinct from erp_mobile.owner() then return null; end if;
  if action in ('pair','test') then
    if cfg.owner_id is distinct from (params->>'owner')::uuid then return null; end if;
    if action='pair' then
      if cfg.chat_id is not null or cfg.challenge is null or cfg.expires<=now()
        or cfg.challenge is distinct from (params->>'challenge')::uuid
        or coalesce((params->>'chat')::bigint,0)<=0 or coalesce((params->>'bot')::bigint,0)<=0 then return null; end if;
      delete from erp_mobile.events;
      update erp_mobile.config set bot_id=(params->>'bot')::bigint,chat_id=(params->>'chat')::bigint,
        challenge=null,expires=null,problem=null,retry_after=null;
      return jsonb_build_object('ok',true);
    end if;
    if cfg.chat_id is null then return null; end if;
    return jsonb_build_object('chat',cfg.chat_id,'bot',cfg.bot_id);
  end if;
  batch_id := (params->>'ticket')::uuid;
  if batch_id is null or cfg.chat_id is null then return null; end if;
  if action='claim' then
    if cfg.ticket is distinct from batch_id or cfg.ticket_until<=now() then return null; end if;
    update erp_mobile.config set ticket=null;
    with claimed as (
      update erp_mobile.events e set batch=batch_id,attempts=attempts+1
        where e.kind=any(cfg.enabled) and e.attempts<4 returning kind,detail,created_at
    ), grouped as (
      select kind,detail,count(*) as n,min(created_at) as since from claimed group by kind,detail
    ) select jsonb_agg(to_jsonb(g) order by since) into items from grouped g;
    if items is null then return null; end if;
    return jsonb_build_object('chat',cfg.chat_id,'bot',cfg.bot_id,'items',items);
  elsif action='finish' and exists(select 1 from erp_mobile.events e where e.batch=batch_id) then
    if params->>'status'='sent' then
      delete from erp_mobile.events e where e.batch=batch_id;
      update erp_mobile.config set last_sent=now(),problem=null,retry_after=null;
    else
      update erp_mobile.config set problem=case when params->>'status' in ('token','blocked','changed','busy')
        then params->>'status' else 'network' end,
        retry_after=now()+make_interval(secs=>greatest(60,least(3600,(params->>'delay')::int)));
    end if;
    return jsonb_build_object('ok',true);
  end if;
  return null;
end $$;

create function public.erp_mobile_settings(p_action text default 'read',p_choices text[] default null)
returns jsonb language sql security invoker set search_path='' as $$
  select erp_mobile.settings(p_action,p_choices)
$$;
create function public.erp_mobile_fault(p_code text)
returns void language sql security invoker set search_path='' as $$
  select erp_mobile.fault(p_code)
$$;
create function public.erp_mobile_worker(p_action text,p_params jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select erp_mobile.worker(p_action,p_params)
$$;
revoke execute on all functions in schema erp_mobile from public,anon,authenticated,service_role;
revoke execute on function public.erp_mobile_settings(text,text[]), public.erp_mobile_fault(text),
  public.erp_mobile_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_mobile.settings(text,text[]),erp_mobile.fault(text),
  public.erp_mobile_settings(text,text[]),public.erp_mobile_fault(text) to authenticated;
grant execute on function erp_mobile.worker(text,jsonb),public.erp_mobile_worker(text,jsonb) to service_role;
select cron.schedule('erp-mobile-alerts','* * * * *','select erp_mobile.tick()');
