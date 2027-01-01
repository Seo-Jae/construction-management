-- Run in a rollback-only transaction after provisioning. Uses temporary
-- business tables and the real RPC permissions. No outbound HTTP or ERP writes.
begin;
do $$ begin
  if erp_mobile.owner() is null or exists(select 1 from erp_mobile.config where binding is not null)
    then raise exception 'Run before live pairing'; end if;
  if has_function_privilege('anon','public.erp_mobile_settings(text,text[])','execute')
    or has_function_privilege('authenticated','public.erp_mobile_worker(text,jsonb)','execute')
    or has_table_privilege('authenticated','erp_mobile.config','select') then raise exception 'grant'; end if;
  perform set_config('request.jwt.claim.sub',(select auth_user_id::text from public.user_profiles
    where role='최고관리자' and account_status='active' and auth_user_id<>erp_mobile.owner() limit 1),true);
  perform set_config('request.jwt.claim.role','authenticated',true);
end $$;
set local role authenticated;
do $$ begin
  if auth.uid() is null or public.erp_mobile_settings() is not null then raise exception 'second admin'; end if;
  begin perform public.erp_mobile_settings('save',array['bug']); raise exception 'unexpected access';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claim.sub',erp_mobile.owner()::text,true); end $$;
set local role authenticated;
do $$ begin
  if public.erp_mobile_settings()->>'connected' is distinct from 'false' then raise exception 'owner read'; end if;
  perform public.erp_mobile_fault('runtime');
  begin perform public.erp_mobile_fault('raw error contents'); raise exception 'accepted free text';
  exception when invalid_parameter_value then null; end;
  begin perform public.erp_mobile_settings('begin'); raise exception 'legacy pairing enabled';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
  if exists(select from erp_mobile.events) then raise exception 'pre-pair enqueue'; end if;
  perform set_config('request.jwt.claim.role','service_role',true);
  -- A synthetic key is scoped to this rollback. Do not access real signing material.
  update erp_mobile.config set vapid_public='B'||repeat('a',86),
    vapid_secret=vault.create_secret('test-only-placeholder');
  perform set_config('erp.pair',(select jsonb_build_object('owner',owner_id,'publicKey',vapid_public,
    'subscription',jsonb_build_object('endpoint','https://fcm.googleapis.com/fcm/send/example-device1',
    'keys',jsonb_build_object('p256dh','B'||repeat('b',86),'auth',repeat('c',22))))::text from erp_mobile.config),true);
end $$;
set local role service_role;
do $$ declare params jsonb:=current_setting('erp.pair')::jsonb;
begin
  if public.erp_mobile_worker('register',params||jsonb_build_object('owner',gen_random_uuid())) is not null then raise exception 'wrong user'; end if;
  if public.erp_mobile_worker('register',jsonb_set(params,'{subscription,endpoint}','"https://example.org/fcm/send/test-device"')) is not null then raise exception 'unknown provider'; end if;
  if public.erp_mobile_worker('register',params)->>'ok' is distinct from 'true' then raise exception 'register'; end if;
  if public.erp_mobile_worker('register',jsonb_set(params,'{subscription,endpoint}','"https://fcm.googleapis.com/fcm/send/example-device2"'))->>'ok' is distinct from 'false' then raise exception 'second device'; end if;
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claim.role','authenticated',true); end $$;
set local role authenticated;
do $$ begin
  if public.erp_mobile_settings()::text like '%example-device%' or public.erp_mobile_settings()::text like '%placeholder%' then raise exception 'secret exposed'; end if;
  perform public.erp_mobile_settings('save',array['signup','site','bug','runtime','backend','approval','decision']);
  perform public.erp_mobile_fault('runtime');
  perform public.erp_mobile_fault('runtime');
  perform public.erp_mobile_fault('write');
end $$;
reset role;
create temp table user_profiles(account_status text,is_legacy_account boolean);
create temp table signup_project_requests(id int);
create temp table system_feedback(category text);
create temp table report_document_approval_steps(status text,approver_user_id uuid);
create temp table report_documents(status text,author_user_id uuid);
create trigger s after insert on pg_temp.user_profiles for each row execute function erp_mobile.capture();
create trigger p after insert on pg_temp.signup_project_requests for each row execute function erp_mobile.capture();
create trigger f after insert on pg_temp.system_feedback for each row execute function erp_mobile.capture();
create trigger a after insert on pg_temp.report_document_approval_steps for each row execute function erp_mobile.capture();
create trigger d after update on pg_temp.report_documents for each row execute function erp_mobile.capture();
insert into pg_temp.user_profiles values ('pending',false),('active',false);
insert into pg_temp.signup_project_requests values(1);
insert into pg_temp.system_feedback values ('bug'),('improvement'),('question');
insert into pg_temp.report_document_approval_steps values ('pending',erp_mobile.owner()),('pending',gen_random_uuid());
insert into pg_temp.report_documents values ('pending',erp_mobile.owner());
update pg_temp.report_documents set status='rejected';
do $$ begin
  if (select array_agg(kind order by kind) from erp_mobile.events) is distinct from
    array['approval','backend','bug','decision','runtime','signup','site'] then
      raise exception 'event mismatch %',(select array_agg(kind) from erp_mobile.events);
  end if;
  perform public.erp_mobile_settings('save',array['bug']);
  update erp_mobile.config set ticket=gen_random_uuid(),ticket_until=now()+interval '55 seconds';
  perform set_config('erp.ticket',(select jsonb_build_object('ticket',ticket,'binding',binding)::text from erp_mobile.config),true);
  perform set_config('request.jwt.claim.role','service_role',true);
end $$;
set local role service_role;
do $$ declare params jsonb:=current_setting('erp.ticket')::jsonb; job jsonb;
begin
  job := public.erp_mobile_worker('claim',params);
  if job->'items'->0->>'kind' is distinct from 'bug' or jsonb_array_length(job->'items')<>1 then raise exception 'claim'; end if;
  if public.erp_mobile_worker('claim',params) is not null then raise exception 'replay'; end if;
  perform public.erp_mobile_worker('finish',params||jsonb_build_object('status','busy','delay',100));
end $$;
reset role;
do $$ begin
  if not exists (select from erp_mobile.config where problem='busy' and retry_after=now()+interval '100 seconds')
     or not exists (select from erp_mobile.events where attempts=1) then raise exception 'retry'; end if;
  update erp_mobile.config set ticket=gen_random_uuid(),ticket_until=now()+interval '55 seconds',retry_after=null;
  perform set_config('erp.ticket',(select jsonb_build_object('ticket',ticket,'binding',binding)::text from erp_mobile.config),true);
end $$;
set local role service_role;
do $$ declare params jsonb:=current_setting('erp.ticket')::jsonb;
begin
  if public.erp_mobile_worker('claim',params) is null then raise exception 'retry claim'; end if;
  perform public.erp_mobile_worker('finish',params||jsonb_build_object('status','sent'));
end $$;
reset role;
do $$ begin
  perform set_config('request.jwt.claim.role','authenticated',true);
  if exists(select from erp_mobile.events) then raise exception 'undelivered'; end if;
  perform erp_mobile.enqueue('bug');
  perform public.erp_mobile_settings('disconnect');
  if exists(select from erp_mobile.events) or public.erp_mobile_settings()->>'connected'<>'false'
    then raise exception 'disconnect'; end if;
end $$;
select 'owner, second admin, roles, single device, events, toggles, dedupe, delivery, replay, disconnect OK' as result;
rollback;
