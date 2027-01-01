-- HQ weekly reporting is separate from construction approvals. The only shared
-- projection is a jointly published safety/repair pair, keyed by Sunday.
set local lock_timeout='5s';
create table site_guard.weekly_team (
  singleton boolean primary key default true check(singleton),
  leader uuid, revision int not null default 0, active_from date,
  changed_by uuid, changed_at timestamptz
);
insert into site_guard.weekly_team(singleton) values(true);
create table site_guard.weekly_safety (
  week_start date primary key check(extract(dow from week_start)=0),
  revision int not null default 0, writer_revision int not null default 0, lead_revision int not null default 0,
  author uuid, author_name text, body text not null default '',
  stage text not null default 'none' check(stage in ('none','draft','pending','rejected','approved')),
  requested timestamptz, reviewer uuid, reviewed timestamptz, reason text not null default '',
  editor uuid, composition jsonb, published jsonb, published_at timestamptz
);
create table site_guard.weekly_safety_history (
  id bigint generated always as identity primary key, week_start date, actor uuid not null,
  event text not null, snapshot jsonb not null, logged_at timestamptz not null default now()
);
alter table site_guard.weekly_team enable row level security;
alter table site_guard.weekly_safety enable row level security;
alter table site_guard.weekly_safety_history enable row level security;
revoke all on site_guard.weekly_team,site_guard.weekly_safety,site_guard.weekly_safety_history from public,anon,authenticated;
create policy team_rpc_only on site_guard.weekly_team as restrictive for all using(false) with check(false);
create policy weekly_rpc_only on site_guard.weekly_safety as restrictive for all using(false) with check(false);
create policy history_rpc_only on site_guard.weekly_safety_history as restrictive for all using(false) with check(false);

create function site_guard.hq_weekly_member(person uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from public.user_profiles u join public.user_access_settings_v2 s using(auth_user_id)
    where u.auth_user_id=person and u.role='안전관리자' and u.account_status='active' and u.safety_only
    and u.organization_type='본사' and s.organization_type='본사' and s.department_code='safety'
    and s.permission_template_code='hq_safety_portal')
$$;
-- Revocation is permanent even if the original account is subsequently reactivated.
create function site_guard.clear_weekly_leader() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' or new.auth_user_id is distinct from old.auth_user_id
    or not site_guard.hq_weekly_member(old.auth_user_id) then
    update site_guard.weekly_team set leader=null,revision=revision+1,changed_by=auth.uid(),changed_at=now()
      where leader=old.auth_user_id;
  end if;
  return null;
end $$;
create trigger weekly_leader_profile after delete or update of role,organization_type,safety_only,account_status,auth_user_id
 on public.user_profiles for each row execute function site_guard.clear_weekly_leader();
create trigger weekly_leader_template after delete or update of permission_template_code,organization_type,department_code,auth_user_id
 on public.user_access_settings_v2 for each row execute function site_guard.clear_weekly_leader();

create function site_guard.safety_week_call(op text,w date,arg jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid(); u public.user_profiles%rowtype;
  t site_guard.weekly_team%rowtype; r site_guard.weekly_safety%rowtype;
  current_week date:=(now() at time zone 'Asia/Seoul')::date;
  chosen uuid; is_lead boolean; leader_name text; pending jsonb; result jsonb;
  safety_text text:=btrim(coalesce(arg->>'safety',''),E' \n\r\t');
  repair_text text:=btrim(coalesce(arg->>'repair',''),E' \n\r\t');
  reason_text text:=btrim(coalesce(arg->>'reason',''),E' \n\r\t');
  days jsonb:=arg->'schedule';
begin
  current_week:=current_week-extract(dow from current_week)::int;
  select * into u from public.user_profiles where auth_user_id=uid and account_status='active';
  if not found or uid is null or op is null then raise exception '로그인 계정을 확인해 주세요.' using errcode='42501';end if;
  if op in ('overview','archive') then
    if u.role not in ('관리자','최고관리자') or u.role is null or u.safety_only then
      raise exception '총괄 조회 권한이 없습니다.' using errcode='42501';end if;
    if op='archive' then
      return coalesce((select jsonb_agg(jsonb_build_object('week_start',week_start,'week_end',week_start+6,
        'updated_at',published_at,'updated_by_name','안전팀 확정') order by week_start desc)
        from site_guard.weekly_safety where published is not null),'[]');
    end if;
    return (select jsonb_build_object('managed',coalesce(w>=active_from,false),
      'final',(select published from site_guard.weekly_safety where week_start=w))
      from site_guard.weekly_team);
  end if;
  if op in ('team','assign') then
    if u.role is distinct from '최고관리자' or u.safety_only then raise exception '최고관리자 전용입니다.' using errcode='42501';end if;
    if op='assign' then
      chosen:=(arg->>'leader')::uuid;
      if not(arg?'leader') or (chosen is not null and not site_guard.hq_weekly_member(chosen)) then
        raise exception '활성 본사 안전관리자를 선택해 주세요.';end if;
      update site_guard.weekly_team set leader=chosen,revision=revision+1,
        active_from=case when chosen is not null then coalesce(active_from,current_week) else active_from end,
        changed_by=uid,changed_at=now() where revision=(arg->>'revision')::int returning * into t;
      if not found then raise exception '팀장 지정이 변경되었습니다. 다시 조회해 주세요.' using errcode='40001';end if;
      -- A promoted writer cannot review their own outstanding request.
      update site_guard.weekly_safety set stage='rejected',reason='작성자가 팀장으로 변경되어 요청을 종료했습니다.',
        revision=revision+1,reviewed=now() where author=chosen and stage='pending';
      insert into site_guard.weekly_safety_history(actor,event,snapshot) values(uid,op,to_jsonb(t));
    end if;
    select * into t from site_guard.weekly_team;
    return jsonb_build_object('leader',t.leader,'revision',t.revision,'name',
      (select manager_name from public.user_profiles where auth_user_id=t.leader));
  end if;
  if not site_guard.hq_weekly_member(uid) then raise exception '본사 안전관리자만 사용할 수 있습니다.' using errcode='42501';end if;
  if op='summary' then
    return (select jsonb_build_object('revision',revision,'pending',
      case when leader=uid then (select count(*) from site_guard.weekly_safety where stage='pending') else 0 end)
      from site_guard.weekly_team);
  end if;
  if w is null or not isfinite(w) or extract(dow from w)<>0 or w>current_week or w<date '1900-01-01' then
    raise exception '보고 주차를 확인해 주세요.';end if;
  select * into t from site_guard.weekly_team for share;
  if not site_guard.hq_weekly_member(t.leader) then t.leader:=null;end if;
  is_lead:=coalesce(t.leader=uid,false);
  select manager_name into leader_name from public.user_profiles where auth_user_id=t.leader;
  if op<>'read' then
    if t.leader is null or t.active_from is null or w<t.active_from then raise exception '안전팀장과 작성 가능 주차를 확인해 주세요.'; end if;
    if (arg->>'teamRevision')::int is distinct from t.revision then raise exception '팀장이 변경되었습니다. 다시 조회해 주세요.' using errcode='40001';end if;
    if (is_lead and op not in ('approve','reject','compose','publish')) or
       (not is_lead and op not in ('draft','submit')) then raise exception '업무 권한을 확인해 주세요.' using errcode='42501';end if;
    insert into site_guard.weekly_safety(week_start) values(w) on conflict do nothing;
    select * into r from site_guard.weekly_safety where week_start=w for update;
    -- Independent drafts may be saved concurrently. Decisions and final
    -- releases must always reference the complete revision the reviewer saw.
    if r.revision is distinct from (arg->>'revision')::int
      and not (op in ('draft','submit','compose') and (arg->>'editRevision')::int
        is not distinct from (case when is_lead then r.lead_revision else r.writer_revision end)) then
      raise exception '보고서가 변경되었습니다. 다시 조회해 주세요.' using errcode='40001';
    end if;
    if length(safety_text)>5000 or length(repair_text)>2500 or length(reason_text)>1000 then raise exception '입력 길이를 확인해 주세요.';end if;
    if not is_lead then
      if arg ?| array['repair','schedule'] then raise exception '하자는 안전팀장만 작성합니다.' using errcode='42501';end if;
      if r.published is not null or r.stage in ('pending','approved') then raise exception '이미 제출 또는 확정한 보고입니다.';end if;
      if r.author is not null and r.author<>uid and site_guard.hq_weekly_member(r.author) and r.author<>t.leader then
        raise exception '다른 담당자가 작성 중입니다.' using errcode='42501';end if;
      if safety_text='' then raise exception '안전 업무 내용을 작성해 주세요.';end if;
      r.body:=safety_text; r.author:=uid; r.author_name:=u.manager_name;
      if op='submit' then
        r.stage:='pending';r.requested:=now();r.reason:='';r.reviewer:=null;r.reviewed:=null;
      else r.stage:='draft';end if;
    elsif op in ('approve','reject') then
      if r.stage<>'pending' or r.author=uid or r.published is not null then raise exception '결재 대상이 아닙니다.';end if;
      if op='reject' and reason_text='' then raise exception '반려 사유를 입력해 주세요.';end if;
      r.stage:=case when op='approve' then 'approved' else 'rejected' end;
      r.reviewed:=now();r.reviewer:=uid;r.reason:=case when op='reject' then reason_text else '' end;
      if op='approve' and coalesce(r.composition->>'safety','')='' then
        r.composition:=coalesce(r.composition,'{}')||jsonb_build_object('safety',r.body);
      end if;
    else
      if jsonb_typeof(days) is distinct from 'array' or jsonb_array_length(days)<>7 then raise exception '월요일부터 일요일까지의 일정을 확인해 주세요.';end if;
      if exists(select from jsonb_array_elements(days) d where jsonb_typeof(d)<>'string' or length(d#>>'{}')>500) then
        raise exception '일정은 하루 500자까지 작성할 수 있습니다.';end if;
      r.composition:=jsonb_build_object('safety',safety_text,'repair',repair_text,'schedule',days);
      r.editor:=uid;
      if op='publish' then
        if r.stage='pending' then raise exception '담당자의 결재 요청을 먼저 처리해 주세요.';end if;
        if safety_text='' or (repair_text='' and not exists(select from jsonb_array_elements_text(days) d where d ~ '[^[:space:]]')) then
          raise exception '안전 내용과 하자 일정 또는 특이사항을 모두 입력해 주세요.';end if;
        r.published:=r.composition;r.published_at:=now();
      end if;
    end if;
    update site_guard.weekly_safety set revision=revision+1,
      writer_revision=writer_revision+(case when is_lead then 0 else 1 end),
      lead_revision=lead_revision+(case when is_lead then 1 else 0 end),
      author=r.author,author_name=r.author_name,body=r.body,
      stage=r.stage,requested=r.requested,reviewer=r.reviewer,reviewed=r.reviewed,reason=r.reason,
      editor=r.editor,composition=r.composition,published=r.published,published_at=r.published_at where week_start=w returning * into r;
    insert into site_guard.weekly_safety_history(week_start,actor,event,snapshot) values(w,uid,op,to_jsonb(r));
  else
    select * into r from site_guard.weekly_safety where week_start=w;
  end if;
  result:=jsonb_build_object('lead',is_lead,'leaderName',leader_name,'assigned',t.leader is not null,
    'activeFrom',t.active_from,'teamRevision',t.revision,'revision',coalesce(r.revision,0),
    'editRevision',coalesce(case when is_lead then r.lead_revision else r.writer_revision end,0),
    'stage',coalesce(r.stage,'none'),'publishedAt',r.published_at,'own',coalesce(r.author=uid,false),
    'canTake',not site_guard.hq_weekly_member(r.author) or r.author=t.leader);
  if r.author=uid or (is_lead and r.stage not in ('draft','none')) then
    result:=result||jsonb_build_object('body',r.body,'authorName',r.author_name,'reason',r.reason,'requested',r.requested);
  end if;
  if is_lead then
    select coalesce(jsonb_agg(week_start order by week_start),'[]') into pending from site_guard.weekly_safety where stage='pending';
    result:=result||jsonb_build_object('pending',pending,'edit',r.composition,'final',r.published);
  end if;
  return result;
end $$;
create function public.safety_weekly_v1(p_action text,p_week date default null,p_input jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select site_guard.safety_week_call(p_action,p_week,p_input)
$$;
revoke all on function site_guard.hq_weekly_member(uuid),site_guard.clear_weekly_leader(),
 site_guard.safety_week_call(text,date,jsonb),public.safety_weekly_v1(text,date,jsonb) from public,anon,authenticated;
grant execute on function site_guard.safety_week_call(text,date,jsonb),public.safety_weekly_v1(text,date,jsonb) to authenticated;
