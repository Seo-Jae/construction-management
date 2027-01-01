-- Monthly safety assessments. Keep raw evidence, review notes and authors private.
set local lock_timeout='5s';
alter table site_guard.safety_findings add column completed_on date;
-- Before this migration completed findings could not be edited through save_finding.
update site_guard.safety_findings set completed_on=(updated_at at time zone 'Asia/Seoul')::date
  where state='조치 완료';
alter table site_guard.safety_findings add constraint safety_completion_state
  check((state='조치 완료')=(completed_on is not null));

create function site_guard.stamp_finding_completion() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.state<>'조치 완료' then new.completed_on:=null;
  elsif tg_op='UPDATE' and old.state='조치 완료' then new.completed_on:=old.completed_on;
  else new.completed_on:=(now() at time zone 'Asia/Seoul')::date;
  end if;
  return new;
end $$;
revoke all on function site_guard.stamp_finding_completion() from public, anon, authenticated;
create trigger safety_completion before insert or update on site_guard.safety_findings
for each row execute function site_guard.stamp_finding_completion();

create or replace function site_guard.safety_snapshot(p_day date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare allowed text[];
begin
  if auth.uid() is null or p_day is null then raise exception '로그인과 기준일을 확인해 주세요.'; end if;
  allowed:=array(select * from site_guard.safety_sites() order by 1);
  return jsonb_build_object(
    'sites',allowed,'reports','[]'::jsonb,'workers','[]'::jsonb,
    'plans',(select coalesce(jsonb_agg(jsonb_build_object('site',c.project_name,'start',c.starts,
      'days',c.days,'revision',c.revision) order by c.starts),'[]') from site_guard.assessment_cycles c
      where c.project_name=any(allowed)),
    'assessments',(select coalesce(jsonb_agg(jsonb_build_object('site',f.project_name,'kind',f.kind,'date',f.assessed,
      'start',f.period_start,'end',f.period_end,'file',f.file_name,'key',f.object_key,'size',f.bytes,
      'submitted',(f.submitted at time zone 'Asia/Seoul')::date) order by f.assessed desc),'[]')
      from site_guard.assessment_uploads f where f.project_name=any(allowed) and f.submitted is not null),
    'issues',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'site',i.project_name,'name',i.title,'place',i.place,
      'by',i.assignee,'need',i.instruction,'reported',i.reported,'deadline',i.deadline,'state',i.state,'result',i.result,
      'completedOn',i.completed_on,'revision',i.revision,'updated',(i.updated_at at time zone 'Asia/Seoul')::date) order by i.deadline,i.id),'[]')
      from site_guard.safety_findings i where i.project_name=any(allowed))
  );
end $$;

create table site_guard.monthly_scores(
  project_name text not null, month_start date not null check(extract(day from month_start)=1),
  revision int not null default 0, review jsonb not null default '{}',
  reviewed_by uuid, reviewed_at timestamptz,
  zero_checked_by uuid, zero_checked_at timestamptz,
  published jsonb, published_by uuid, published_at timestamptz,
  primary key(project_name,month_start),
  check((published is null)=(published_at is null) and (published is null)=(published_by is null))
);
alter table site_guard.monthly_scores enable row level security;
revoke all on site_guard.monthly_scores from public,anon,authenticated;
create policy score_rpc_only on site_guard.monthly_scores as restrictive for all using(false) with check(false);

-- A period belongs to the month of its deadline, not the month it started.
-- Match the assessment register, including a change of cadence at a new cycle.
create function site_guard.score_evidence(site text,m date,cutoff date)
returns jsonb language sql stable security invoker set search_path='' as $$
  with plans as (
    select starts,days,lead(starts) over(order by starts) as until_day
    from site_guard.assessment_cycles where project_name=site
  ), periods as (
    select p.starts+i*p.days as first_day,p.starts+(i+1)*p.days-1 as due
    from plans p cross join lateral generate_series(greatest(0,(m-p.starts)/p.days),
      (least(cutoff,coalesce(p.until_day-1,cutoff))-p.starts+1)/p.days-1) as n(i)
  ), risk as (
    select count(*) n,count(u.submitted) sent,
      count(*) filter(where (u.submitted at time zone 'Asia/Seoul')::date<=p.due) timely
    from periods p left join site_guard.assessment_uploads u on u.project_name=site
      and u.kind='recurring' and u.period_start=p.first_day and u.period_end=p.due
      and (u.submitted at time zone 'Asia/Seoul')::date<=cutoff
    where p.due between m and cutoff
  ), fixes as (
    select count(*) n,count(*) filter(where completed_on<=cutoff) done,
      count(*) filter(where completed_on<=deadline) timely
    from site_guard.safety_findings where project_name=site and deadline between m and cutoff and reported<=cutoff
  )
  select jsonb_build_object('initial',exists(select from site_guard.assessment_uploads where project_name=site
      and kind='initial' and (submitted at time zone 'Asia/Seoul')::date<=cutoff),
    'configured',exists(select from plans),'due',r.n,'sent',r.sent,'onTime',r.timely,
    'issues',f.n,'done',f.done,'timely',f.timely)
  from risk r cross join fixes f
$$;

-- No caller-supplied scores. Two independently answered criteria per 5-point review.
create function site_guard.score_result(e jsonb,form jsonb,finalize boolean)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare
  n int:=(e->>'due')::int; f int:=(e->>'issues')::int;
  confirmed boolean:=form->'zeroConfirmed'='true'::jsonb and length(btrim(form->>'zeroNote',E' \t\n\r'))>0;
  checks jsonb:=form->'checks'; reasons jsonb:=form->'reasons';
  auto numeric[]; grades numeric[]:='{}'; a numeric; b numeric:=0; v numeric; i int;
  left_ok jsonb; right_ok jsonb;
begin
  if jsonb_typeof(checks) is distinct from 'array' or jsonb_typeof(reasons) is distinct from 'array'
     or jsonb_array_length(checks)<>22 or jsonb_array_length(reasons)<>11
     or jsonb_typeof(form->'zeroConfirmed') is distinct from 'boolean'
     or jsonb_typeof(form->'zeroNote') is distinct from 'string' or length(form->>'zeroNote')>500
     or (form->'zeroConfirmed'='true'::jsonb and not confirmed) then
    raise exception '평가 항목과 0건 확인 근거를 확인해 주세요.';
  end if;
  if finalize and n=0 then raise exception '해당 월의 수시평가 주기와 도래한 회차를 확인해 주세요.';end if;
  if finalize and f=0 and not confirmed then raise exception '조치 대상 0건에 대한 본사 확인이 필요합니다.'; end if;
  auto:=array[case when (e->>'initial')::boolean then 5 else 0 end,
    round(10.0*(e->>'sent')::int/nullif(n,0),1),round(10.0*(e->>'onTime')::int/nullif(n,0),1),
    case when f=0 and confirmed then 10 else round(10.0*(e->>'done')::int/nullif(f,0),1) end,
    case when f=0 and confirmed then 10 else round(10.0*(e->>'timely')::int/nullif(f,0),1) end];
  a:=auto[1]+auto[2]+auto[3]+auto[4]+auto[5];
  for i in 0..10 loop
    left_ok:=checks->(2*i); right_ok:=checks->(2*i+1);
    if jsonb_typeof(left_ok) not in ('boolean','null') or jsonb_typeof(right_ok) not in ('boolean','null')
       or jsonb_typeof(reasons->i)<>'string' or length(reasons->>i)>500 then raise exception '평가 입력 형식을 확인해 주세요.';end if;
    v:=2.5*((left_ok#>>'{}')::boolean::int+(right_ok#>>'{}')::boolean::int);
    if finalize and v is null then raise exception '본사평가 기준을 모두 확인해 주세요.';end if;
    if finalize and v<5 and btrim(reasons->>i,E' \t\n\r')='' then raise exception '감점 사유를 입력해 주세요.';end if;
    if v=5 then reasons:=jsonb_set(reasons,array[i::text],'""'::jsonb);end if;
    grades:=array_append(grades,v); b:=b+v;
  end loop;
  return jsonb_build_object('version',1,'basis',e,'auto',auto,'grades',grades,'reasons',reasons,
    'autoScore',a,'hqScore',b,'total',a+b);
end $$;

create function site_guard.month_score_call(op text,site text,m date,arg jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid(); hq boolean:=site_guard.hq_weekly_member(uid);
  oversight boolean; today date:=(now() at time zone 'Asia/Seoul')::date;
  next_month date:=(m+interval '1 month')::date;
  team site_guard.weekly_team%rowtype; row_data site_guard.monthly_scores%rowtype;
  basis jsonb; form jsonb; result jsonb; closed boolean:=next_month<=today;
begin
  if uid is null or not exists(select from site_guard.safety_sites() x where x=site) then
    raise exception '해당 현장의 평가표 조회 권한이 없습니다.' using errcode='42501';
  end if;
  if m is null or not isfinite(m) or m<date '2000-01-01' or m>today or extract(day from m)<>1
     or op is null or op not in ('read','draft','publish') then raise exception '평가월과 요청을 확인해 주세요.';end if;
  select exists(select from public.user_profiles where auth_user_id=uid and role='최고관리자'
    and account_status='active' and not safety_only) into oversight;
  if op<>'read' and not hq then raise exception '본사 안전관리자만 평가할 수 있습니다.' using errcode='42501';end if;
  select * into team from site_guard.weekly_team for share;
  if op='read' then
    select * into row_data from site_guard.monthly_scores where project_name=site and month_start=m;
  else
    if op='publish' and (team.leader is distinct from uid or not closed) then
      raise exception '해당 월이 끝난 뒤 지정된 안전팀장만 확정할 수 있습니다.' using errcode='42501';
    end if;
    if op='draft' then insert into site_guard.monthly_scores(project_name,month_start) values(site,m) on conflict do nothing;end if;
    select * into row_data from site_guard.monthly_scores where project_name=site and month_start=m for update;
    if not found or row_data.revision is distinct from (arg->>'revision')::int or row_data.published is not null then
      raise exception '이미 확정되었거나 다른 사용자가 수정했습니다. 다시 조회해 주세요.' using errcode='40001';end if;
  end if;
  -- No access to draft existence, reviewer notes, checks or identities for field users.
  if not hq and not oversight then
    return jsonb_build_object('mode','field','publishedAt',row_data.published_at,'published',row_data.published);
  end if;
  if row_data.published is null then
    basis:=site_guard.score_evidence(site,m,least(next_month-1,today));
    if op<>'read' and basis is distinct from arg->'basis' then
      raise exception '산출 근거가 변경되었습니다. 새로고침 후 확인해 주세요.' using errcode='40001';end if;
    if op='draft' then
      form:=jsonb_build_object('checks',arg#>'{form,checks}','reasons',arg#>'{form,reasons}',
        'zeroConfirmed',case when (basis->>'issues')::int>0 then 'false'::jsonb else arg#>'{form,zeroConfirmed}' end,
        'zeroNote',case when (basis->>'issues')::int>0 then '""'::jsonb else arg#>'{form,zeroNote}' end);
      perform site_guard.score_result(basis,form,false);
      update site_guard.monthly_scores set revision=revision+1,review=form,reviewed_by=uid,reviewed_at=now(),
        zero_checked_by=case when form->'zeroConfirmed'='true'::jsonb then
          case when review->'zeroNote'=form->'zeroNote' and zero_checked_by is not null then zero_checked_by else uid end end,
        zero_checked_at=case when form->'zeroConfirmed'='true'::jsonb then
          case when review->'zeroNote'=form->'zeroNote' and zero_checked_by is not null then zero_checked_at else now() end end
        where project_name=site and month_start=m returning * into row_data;
    elsif op='publish' then
      -- Publish the reviewed revision only, never the form supplied by the client.
      result:=site_guard.score_result(basis,row_data.review,true);
      update site_guard.monthly_scores set revision=revision+1,published=result,published_by=uid,published_at=now()
        where project_name=site and month_start=m returning * into row_data;
    end if;
  end if;
  return jsonb_build_object('mode',case when hq then 'hq' else 'oversight' end,
    'lead',hq and coalesce(team.leader=uid,false),'assigned',site_guard.hq_weekly_member(team.leader),
    'closed',closed,'basis',coalesce(row_data.published->'basis',basis),
    'revision',coalesce(row_data.revision,0),'form',row_data.review,
    'publishedAt',row_data.published_at,'published',row_data.published);
end $$;

create function public.safety_month_score_v1(p_action text,p_site text,p_month date,p_input jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select site_guard.month_score_call(p_action,p_site,p_month,p_input)
$$;
revoke all on function site_guard.score_evidence(text,date,date),site_guard.score_result(jsonb,jsonb,boolean),
 site_guard.month_score_call(text,text,date,jsonb),public.safety_month_score_v1(text,text,date,jsonb) from public,anon,authenticated;
grant execute on function site_guard.month_score_call(text,text,date,jsonb),public.safety_month_score_v1(text,text,date,jsonb) to authenticated;
