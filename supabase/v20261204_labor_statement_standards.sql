begin;
create table if not exists public.labor_statement_standards (
  kind text not null check(kind in ('location','process','composition')),
  code text not null,
  label text not null,
  sort_order integer not null,
  primary key(kind,code)
);
alter table public.labor_statement_standards enable row level security;
revoke all on public.labor_statement_standards from anon, authenticated;
grant select on public.labor_statement_standards to authenticated;
drop policy if exists labor_statement_standards_read on public.labor_statement_standards;
create policy labor_statement_standards_read on public.labor_statement_standards for select to authenticated using (true);
insert into public.labor_statement_standards(kind,code,label,sort_order) values
('location','L01','단위세대',1),('location','L02','공용부',2),('location','L03','지하주차장',3),
('location','L04','커뮤니티시설',4),('location','L05','근린생활시설',5),('location','L06','기타',6),
('composition','단독','한 가지 공종',1),('composition','복합','서로 다른 공종 2~3개',2),
('process','P01','먹매김',1),('process','P02','단열재 붙이기',2),('process','P03','석고 붙이기',3),
('process','P04','벽체_경량골조',4),('process','P05','벽체_경량석고',5),('process','P06','천정_석고',6),
('process','P07','천정_텍스',7),('process','P08','천정_SMC',8),('process','P09','천정_AL TILE',9),
('process','P10','천정_Louver',10),('process','P11','몰딩',11),('process','P12','걸레받이',12),
('process','P13','아트월',13),('process','P14','바닥',14),('process','P15','금속',15),
('process','P16','그라스크로스',16),('process','P17','기타외주',17),('process','P18','직영',18),
('process','P19','양중',19),('process','P20','기타',20)
on conflict(kind,code) do update set label=excluded.label,sort_order=excluded.sort_order;

create or replace function public.guard_labor_statement_standards_v1()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_row jsonb; v_index integer:=0; v_key text; v_code text; v_codes text[];
begin
  for v_row in select value from jsonb_array_elements(new.items) loop
    v_index:=v_index+1;
    if not exists(select 1 from public.labor_statement_standards where kind='location' and code=v_row->>'location') then
      raise exception '%행: 당사 공사위치 기준표에 없는 코드입니다: %',v_index,v_row->>'location';
    end if;
    if not exists(select 1 from public.labor_statement_standards where kind='composition' and code=v_row->>'composition') then
      raise exception '%행: 공종구성은 단독 또는 복합이어야 합니다.',v_index;
    end if;
    foreach v_key in array array['process','process_a','process_b','process_c'] loop
      v_code:=coalesce(v_row->>v_key,'');
      if v_code<>'' and not exists(select 1 from public.labor_statement_standards where kind='process' and code=v_code) then
        raise exception '%행: 당사 공종 기준표에 없는 코드입니다: %',v_index,v_code;
      end if;
    end loop;
    select coalesce(array_agg(x),array[]::text[]) into v_codes
      from unnest(array[v_row->>'process_a',v_row->>'process_b',v_row->>'process_c']) x where coalesce(x,'')<>'';
    if v_row->>'composition'='단독' and (coalesce(v_row->>'process','')='' or cardinality(v_codes)>0) then
      raise exception '%행: 단독 공종 구성을 확인해주세요.',v_index;
    end if;
    if v_row->>'composition'='복합' and (coalesce(v_row->>'process','')<>'' or cardinality(v_codes)<2 or cardinality(v_codes)<>(select count(distinct x) from unnest(v_codes)x)) then
      raise exception '%행: 서로 다른 복합공종 2~3개가 필요합니다.',v_index;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.guard_labor_statement_standards_v1() from public,anon,authenticated;
drop trigger if exists labor_statement_standards_guard on public.labor_statement_versions;
create trigger labor_statement_standards_guard before insert or update of items on public.labor_statement_versions
for each row execute function public.guard_labor_statement_standards_v1();
commit;
