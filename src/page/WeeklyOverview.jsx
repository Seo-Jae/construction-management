import { useWorkLoading } from '../hooks/useWorkLoading.js';
import { useState, useEffect, useRef } from 'react';
import { Button, Checkbox, IconButton } from '@mui/material';
import { ArrowUpward, ArrowDownward, Refresh, FileDownloadOutlined, SaveOutlined } from '@mui/icons-material';
import { supabase } from '../supabaseClient';
import { useDraftGuard, useDraftState } from '../hooks/useDraftNavigation.jsx';
import { confirmAction } from '../utils/erpFeedback.js';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { buildDirector, carry, fields, legacy, officeText, offset, reportDate, serialize, siteText, sourceOf, sunday } from '../utils/weeklyDirector.js';
import { weeklyWorkbook } from '../utils/weeklyDirectorExcel.js';
import {callWeekly,mergeTeam,preserveOffice} from '../utils/safetyWeekly.js';
import './WeeklyOverview.css';
import PrintContent from '../print/PrintContent.jsx';

const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const empty=()=>legacy({});
const labels=['현장 취합','본사 작성','대표이사 보고본'];
const dates=(day)=>Array.from({length:7},(_,i)=>offset(day,i).slice(5).replace('-','/')+' ('+'월화수목금토일'[i]+')');
const hasDifference=(a,b)=>a.process!==b.process||a.special!==b.special;
const get=async query=>{
  const {data,error}=await query;
  if(error)throw error;
  return data;
};
const getSaved=key=>get(supabase.from('weekly_overviews').select('id,week_start,payload,updated_at,updated_by_name').eq('week_start',key).maybeSingle());
const loadReports=key=>get(supabase.from('weekly_reports').select('id,project_name,author_name,payload,completed_at,updated_at')
  .eq('week_start',key).eq('status','completed').order('updated_at',{ascending:false}));
const lookup=(arr,name)=>arr?.find(s=>s.name===name);

function Schedule({date,doc,onEdit}){
  return <div className="wo-days">{dates(date).map((day,i)=><div key={day}><b>{day}</b>
    {onEdit?<textarea aria-label={day+' 하자보수'} rows={3} value={doc.schedule[i]} onChange={e=>onEdit(i,e.target.value)}/>:<span>{doc.schedule[i]}</span>}
  </div>)}</div>;
}

function Preview({doc,date}){
  const shown=doc.sites.filter(s=>s.visible);
  const office=officeText(doc);
  return <article className="wo-paper">
    <div className="wo-letter"><strong>업 무 보 고</strong><div><strong>주 요 현 황 (주 간)</strong>{date}</div>
      <div className="wo-sign"><b>결<br/>재</b><b>담 당</b><b>대표이사</b><span/><span/></div></div>
    <table><thead><tr><th>구분</th><th>현장명</th><th>특기사항</th></tr></thead><tbody>
      {shown.map((item,i)=><tr key={item.name}>{!i&&<th rowSpan={shown.length}>현장</th>}<th>{item.name}</th><td>{siteText(item)}</td></tr>)}
      {office.map((text,i)=>i===4&&!doc.design?null:<tr key={i}>
        {i===0&&<><th rowSpan={doc.design?7:6}>본사</th><th rowSpan={4}>공무</th></>}
        {i>=4&&<th>{['설계','관리','안전'][i-4]}</th>}
        <td>{text}{i===2&&<Schedule date={date} doc={doc}/>}</td>
      </tr>)}
    </tbody></table>
  </article>;
}

function Entry({label,value,old,onChange}){
  const changed=old!=null&&old!==value;
  return <div className="wo-entry">
    <label><b>{label}</b>{changed&&<span className="wo-flag">전주 대비 변경</span>}
      <textarea aria-label={label} rows={Math.max(3,Math.min(10,value.split('\n').length+1))} value={value} onChange={e=>onChange(e.target.value)}/>
    </label>
    {changed&&<details><summary>전주 내용</summary><p>{old||'기재 내용 없음'}</p></details>}
  </div>;
}

export default function WeeklyOverview({currentUserId,userProfile,readOnly=false,weekStartOverride=''}){
  const notify=useDashboardToast();
  const [week,setWeek]=useState(()=>weekStartOverride||sunday(today()));
  const date=reportDate(week);
  const key=currentUserId?'weekly-overview-draft:v2:'+currentUserId+':'+week:null;
  const [doc,edit,reset,dirty,commit]=useDraftState(empty());
  const [info,setInfo]=useState(null);
  const [error,setError]=useState('');
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(false);
  const [tab,setTab]=useState(readOnly?2:0);
  const [name,select]=useState('');
  const [manual,setManual]=useState('');
  const [settings,configure]=useState(false);
  const [office,setOffice]=useState(0);
  const pane=useRef(null);
  const ready=info?.week===week&&info?.reload===reload;
  useWorkLoading(!ready && !error);
  const navigate=useDraftGuard({title:'주간 업무 총괄',detail:date,dirty:ready&&dirty&&!readOnly,busy,save});
  useEffect(()=>{
    let active=true;
    (async()=>{
      await Promise.resolve();
      if(!active)return;
      setInfo(null);setError('');
      const saved=await getSaved(week);
      const [registry,reports,prior,team,priorTeam]=await Promise.all([
        readOnly?[]:get(supabase.from('project_registry').select('project_name,start_date,end_date').order('project_name')),
        readOnly&&saved?[]:loadReports(week),
        readOnly?null:getSaved(offset(week,-7)),
        callWeekly(supabase,'overview',week),
        readOnly?null:callWeekly(supabase,'overview',offset(week,-7))
      ]);
      if(!active)return;
      const previous=mergeTeam(legacy(prior?.payload)??(priorTeam?.final?empty():null),priorTeam);
      const params={registry,reports,day:week===sunday(today())?today():offset(week,6),previous,archive:readOnly};
      const original=legacy(saved?.payload);
      const base=mergeTeam(buildDirector({...params,saved:original}),team);
      let draft=null;
      if(!readOnly&&key){
        try{draft=JSON.parse(localStorage.getItem(key))}catch{notify('임시저장본을 읽을 수 없습니다.','warning')}
      }
      const restore=draft&&await confirmAction('이 주차에 저장하지 않은 총괄 작성본이 있습니다. 임시저장 내용을 복원할까요? 취소하면 서버 자료를 표시합니다.');
      if(!active)return;
      if(draft&&!restore){try{localStorage.removeItem(key)}catch{notify('임시저장본을 확인해 주세요.','warning')}}
      const next=restore?mergeTeam(buildDirector({...params,saved:legacy(draft)}),team):base;
      reset(base);
      if(restore)edit(next);
      select(next.sites.find(x=>x.visible)?.name||next.sites[0]?.name||'');
      setInfo({week,reload,previous,saved,reports,team,original,active:new Set(registry.filter(r=>(!r.start_date||r.start_date<=params.day)&&(!r.end_date||r.end_date>=params.day)).map(r=>r.project_name))});
    })().catch(e=>{if(active)setError('주간 업무 자료를 불러오지 못했습니다. '+e.message)});
    return ()=>{active=false};
  },[week,key,reload,readOnly,reset,edit,notify]);

  useEffect(()=>{
    if(!ready||!key||readOnly||!dirty)return;
    try{localStorage.setItem(key,JSON.stringify({...serialize(preserveOffice(doc,info.team,info.original)),savedAt:new Date().toISOString()}))}
    catch{notify('임시저장 공간이 부족합니다. 총괄을 저장해 주세요.','warning')}
  },[ready,doc,dirty,readOnly,key,notify,info]);
  useEffect(()=>{
    if(readOnly||busy||dirty||!ready)return;
    const refresh=()=>setReload(x=>x+1);
    window.addEventListener('weekly-report-completed',refresh);
    return()=>window.removeEventListener('weekly-report-completed',refresh);
  },[readOnly,busy,dirty,ready]);
  useEffect(()=>{if(pane.current)pane.current.scrollTop=0},[name,office,tab]);

  async function save(){
    if(!ready||readOnly||busy)return false;
    setBusy(true);
    try{
      const {user}=await get(supabase.auth.getUser());
      if(!user?.id||user.id!==currentUserId)throw Error('로그인 정보를 다시 확인해 주세요.');
      const row={week_start:week,week_end:offset(week,6),display_period:week+'~'+offset(week,6),
        payload:serialize(preserveOffice(doc,info.team,info.original)),updated_by:user.id,updated_by_name:userProfile?.manager_name||user.email,updated_at:new Date().toISOString()};
      const table=supabase.from('weekly_overviews');
      const write=info.saved?table.update(row).eq('id',info.saved.id).eq('updated_at',info.saved.updated_at):table.insert(row);
      const saved=await get(write.select('id,week_start,updated_at,updated_by_name').maybeSingle());
      if(!saved)throw Error('저장본이 변경되었습니다. 새로고침 후 확인해 주세요.');
      commit(doc);setInfo({...info,saved});
      try{localStorage.removeItem(key)}catch{notify('이 기기의 임시저장본을 확인해 주세요.','warning')}
      notify('주간 업무 총괄을 저장하고 보관함에 반영했습니다.','success');
      return true;
    }catch(e){notify(e.code==='23505'?'다른 사용자가 이 주차를 먼저 저장했습니다.':e.message,'error');return false}
    finally{setBusy(false)}
  }

  async function download(){
    setBusy(true);
    try{
      const response=await fetch('/templates/weekly-director.xlsx');
      if(!response.ok)throw Error('양식을 읽을 수 없습니다.');
      const team=await callWeekly(supabase,'overview',week);
      const bytes=await weeklyWorkbook(await response.arrayBuffer(),mergeTeam(doc,team),date);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      a.download='주간업무총괄_'+date+'.xlsx';document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }catch(e){notify('엑셀 다운로드 실패 · '+e.message,'error')}
    finally{setBusy(false)}
  }
  if(!ready)return <div className="wo-loading">{error||'주간 업무를 불러오는 중입니다.'}{error&&<Button onClick={()=>setReload(x=>x+1)}>다시 시도</Button>}</div>;
  const current=lookup(doc.sites,name), prior=info.previous;
  const report=info.reports.find(r=>r.project_name===name);
  const src=sourceOf(report);
  const apply=patch=>edit(mergeTeam({...doc,...patch},info.team));
  const update=(item,patch)=>apply({sites:doc.sites.map(s=>s===item?{...s,...patch}:s)});
  const move=(idx,by)=>{
    const sites=doc.sites.slice();
    sites.splice(idx+by,0,...sites.splice(idx,1));
    apply({sites});
  };
  const add=()=>{
    const n=manual.trim();
    if(!n||lookup(doc.sites,n))return notify('새 현장명을 확인해 주세요.','warning');
    const source=sourceOf(info.reports.find(r=>r.project_name===n));
    apply({sites:[...doc.sites,{name:n,manual:true,visible:true,source,...source}]});
    setManual('');select(n);
  };
  const count=doc.sites.filter(s=>s.visible).length;
  const group=['입찰','예가 및 견적','하자보수','설계','관리','안전'];
  const indexes=[[0,1],[2,3],[4],[5],[6,7],[8]];
  const backup=lookup(prior?.sites,name);
  const shiftWeek=n=>navigate(()=>{setWeek(offset(week,n));setTab(0);configure(false)});
  const restoreAll=async()=>{
    if(await confirmAction('결재 완료된 현장의 공정과 특이사항을 현장 주요보고로 교체할까요? 본사 작성 내용은 유지합니다.')){
      apply({sites:doc.sites.map(s=>{
        const r=info.reports.find(x=>x.project_name===s.name);
        if(!r)return s;
        const source=sourceOf(r);return {...s,...source,source};
      })});
    }
  };

  return <section className="wo" aria-label="주간 업무 총괄">
    <PrintContent>{() => <Preview doc={doc} date={date} />}</PrintContent>
    <div className="wo-head">
      <h2>주간 업무 총괄</h2>
      {!readOnly&&<Button disabled={busy} aria-label="전주" onClick={()=>shiftWeek(-7)}>‹</Button>}
      <strong>{week.replaceAll('-','.')} ~ {offset(week,6).slice(5).replace('-','.')}</strong>
      {!readOnly&&<Button disabled={busy||week>=sunday(today())} aria-label="차주" onClick={()=>shiftWeek(7)}>›</Button>}
      <span>보고일 {date}</span>
      <div className="wo-tools">
        {!readOnly&&<IconButton aria-label="새로고침" disabled={busy} onClick={()=>navigate(()=>setReload(x=>x+1))}><Refresh/></IconButton>}
        <Button disabled={busy} startIcon={<FileDownloadOutlined/>} onClick={download}>엑셀 다운로드</Button>
        {!readOnly&&<Button disabled={busy} variant="contained" startIcon={<SaveOutlined/>} onClick={save}>총괄 저장</Button>}
      </div>
    </div>
    <div className="wo-sub">
      {!readOnly&&labels.map((v,i)=><Button key={v} disabled={busy} variant={tab===i?'contained':'outlined'} onClick={()=>setTab(i)}>{v}</Button>)}
      {readOnly&&<strong>{info.saved?'보관본 · 읽기 전용':'완료 보고 자동 취합 · 읽기 전용'}</strong>}
      <span>{count}개 현장 표시 {dirty?'저장 전':info.saved?'저장본 · '+info.saved.updated_by_name:'자동 취합'}</span>
      {!readOnly&&tab!==2&&<Button disabled={busy||!prior} onClick={async()=>{
        if(await confirmAction('전주 총괄에서 비어 있는 공정·특이사항과 본사 업무, 요일별 하자보수 일정을 채울까요?'))apply(carry(doc,prior))
      }}>전주 내용 불러오기</Button>}
      {!readOnly&&tab===0&&<Button disabled={busy} onClick={()=>configure(!settings)}>{settings?'설정 닫기':'현장 설정'}</Button>}
    </div>
    {tab===2?<div className="wo-scroll"><Preview doc={doc} date={date}/></div>:
    <div className="wo-split" inert={busy||undefined}>
      <div className="wo-list">
        <div className="wo-bar">{tab?'본사 업무':'현장명 · 특기사항'}
          {!tab&&<Button onClick={restoreAll}>전체 원문 반영</Button>}
        </div>
        {!tab&&settings&&<div className="wo-tools"><input aria-label="추가 현장명" placeholder="현장명 직접 입력" value={manual} onChange={e=>setManual(e.target.value)}/><Button onClick={add}>추가</Button></div>}
        <div className="wo-scroll">
          {!tab&&!doc.sites.length&&<p>진행 중인 현장이 없습니다. 현장 설정에서 추가할 수 있습니다.</p>}
          {tab===0?doc.sites.map((s,i)=>{
            const r=info.reports.find(x=>x.project_name===s.name);
            const old=lookup(prior?.sites,s.name);
            const revised=r&&s.source&&hasDifference(s.source,sourceOf(r));
            return <div className="wo-row" key={s.name} data-hidden={!s.visible} data-active={s===current}>
              {settings&&<Checkbox checked={s.visible} onChange={()=>update(s,{visible:!s.visible})} inputProps={{'aria-label':s.name+' 표시'}}/>}
              <button onClick={()=>select(s.name)} aria-pressed={s===current}>
                <span><b>{s.name}</b><small>{!s.visible?'숨김':!info.active.has(s.name)?'수동 · 보관':r?'결재 완료':'완료 보고 없음'}
                {revised?' · 원문 변경':old&&hasDifference(s,old)?' · 전주 대비 변경':''}</small></span>
                <span>{s.special||s.process||'—'}</span>
              </button>
              {settings&&<><IconButton aria-label={s.name+' 위로'} disabled={!i} onClick={()=>move(i,-1)}><ArrowUpward/></IconButton>
                <IconButton aria-label={s.name+' 아래로'} disabled={i===doc.sites.length-1} onClick={()=>move(i,1)}><ArrowDownward/></IconButton></>}
            </div>
          }):group.map((g,i)=><div className="wo-row" key={g} data-active={i===office}>
            <button aria-pressed={i===office} onClick={()=>setOffice(i)}><b>{i<3?'공무 · ':''}{g}</b>
            <span>{i===3&&!doc.design?'보고본에서 숨김':i===2?doc.schedule.filter(Boolean).length+'일 일정 등록':indexes[i].map(n=>doc.office[fields[n][0]]).filter(Boolean).join(' / ')||'—'}</span></button>
          </div>)}
        </div>
      </div>
      <div className="wo-edit">
        <div className="wo-bar">{tab?group[office]:current?.name||'현장 선택'}
          {tab===0&&report&&<Button onClick={async()=>{if(await confirmAction('이 현장의 보고 문구를 현장 원문으로 복원할까요?'))update(current,{...src,source:src})}}>원문 복원</Button>}
        </div>
        <div className="wo-scroll" ref={pane}>
          {tab===0&&current&&<>
            <div className="wo-source"><b>현장 주요보고{report?' · '+(report.author_name||'현장 담당자'):''}</b>
              <p>{siteText(src)||(report?'등록된 주요보고 없음':'결재 완료된 보고가 없습니다.')}</p>
              {report&&<details><summary>금주 현황 · 차주 계획</summary>
                {['public','progress','meeting','directive','material','special'].map((k,i)=><div key={k}><b>{['공무','공정','회의','지시','자재','특이사항'][i]}</b>
                  {['Current','Next'].map((suffix,n)=><p key={suffix}>{n?'차주':'금주'} {[report.payload?.form?.[k+suffix]].flat().filter(Boolean).join(' / ')||'—'}</p>)}</div>)}
              </details>}
            </div>
            {['process','special'].map((k,i)=><Entry key={k} label={i?'특이사항':'공정'} old={backup?.[k]} value={current[k]} onChange={v=>update(current,{[k]:v})}/>)}
            {current.manual&&<Button onClick={async()=>{if(await confirmAction('수동 추가한 현장을 이 보고서에서 제외할까요?')){
              const sites=doc.sites.filter(s=>s!==current);apply({sites});select(sites[0]?.name||'')
            }}}>수동 현장 제거</Button>}
          </>}
          {tab===1&&info.team.managed&&[2,5].includes(office)?<>
            <p className="wo-team">{info.team.final?'안전팀장 확정본 · 읽기 전용':'안전팀에서 안전과 하자를 함께 확정하면 표시됩니다.'}</p>
            {office===2&&<Schedule date={date} doc={doc}/>}
            <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{office===2?doc.office.repair:doc.office.safety}</p>
          </>:tab===1&&<>
            {office===3&&<label><Checkbox checked={doc.design} onChange={()=>apply({design:!doc.design})}/>설계 항목 보고본에 포함</label>}
            {office===2&&<><Schedule date={date} doc={doc} onEdit={(i,v)=>apply({schedule:doc.schedule.map((x,j)=>i===j?v:x)})}/>
              {prior&&doc.schedule.some((x,i)=>prior.schedule[i]!==x)&&<details><summary>전주 대비 변경 · 전주 일정</summary><Schedule date={offset(date,-7)} doc={prior}/></details>}</>}
            {indexes[office].map(n=>{const [k,label]=fields[n];return <Entry key={k} value={doc.office[k]} old={prior?.office[k]} label={label} onChange={v=>apply({office:{...doc.office,[k]:v}})}/>})}
          </>}
        </div>
      </div>
    </div>}
  </section>
}
