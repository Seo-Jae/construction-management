import {useEffect,useState} from 'react';
import {ChevronLeft,ChevronRight,Done,Refresh,SaveOutlined,FactCheckOutlined,CalculateOutlined} from '@mui/icons-material';
import {supabase} from '../supabaseClient';
import {useDraftGuard,useDraftState} from '../hooks/useDraftNavigation.jsx';
import {confirmAction} from '../utils/erpFeedback.js';
import {autoItems,autoReasons,callScore,previewScore,reviewForm,reviewItems,scoreBlock,zeroItem} from '../utils/safetyScore.js';
import './SafetyScore.css';

const display=n=>n==null?'–':n;
const shift=(month,n)=>{
  const d=new Date(month+'-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth()+n);
  return d.toISOString().slice(0,7);
};

export default function SafetyScore({snapshot,site,today,notify,onSite,go}){
  const current=today.slice(0,7);
  const [month,setMonth]=useState(current);
  const [retry,reload]=useState(0);
  const sites=snapshot.data?.sites||[];
  const selected=site||(sites.length===1?sites[0]:'');
  const change=next=>{if(next>='2000-01'&&next<=current)go(()=>setMonth(next))};
  const refresh=()=>go(()=>{snapshot.refresh();reload(n=>n+1)});
  return <div className="sf-workspace sc">
    <div className="sf-between sf-title">
      <h1>현장 평가표</h1>
      <div className="sf-actions">
        <button className="sf-control" aria-label="이전 평가월" disabled={month<='2000-01'} onClick={()=>change(shift(month,-1))}><ChevronLeft/></button>
        <input type="month" aria-label="평가월" value={month} min="2000-01" max={current} onChange={e=>change(e.target.value)}/>
        <button className="sf-control" aria-label="다음 평가월" disabled={month>=current} onClick={()=>change(shift(month,1))}><ChevronRight/></button>
        <button className="sf-control" onClick={()=>change(current)}>이번 달</button>
        <button className="sf-control" onClick={refresh} aria-label="평가표 새로고침"><Refresh/></button>
      </div>
    </div>
    {snapshot.failed?<div className="sf-empty" role="alert">현장 조회에 실패했습니다. 다시 조회해 주세요.</div>:
      !snapshot.data?<div className="sf-empty">현장을 확인하고 있습니다.</div>:
      !selected||!sites.includes(selected)?<section className="sf-box sc-projects">
        <header><h2>평가 현장 선택</h2><small>{sites.length}개 현장</small></header>
        {sites.map(s=><button key={s} onClick={()=>go(()=>onSite(s))}>{s}<ChevronRight/></button>)}
        {!sites.length&&<div className="sf-empty">조회 가능한 현장이 없습니다.</div>}
      </section>:
      <ScoreRequest key={JSON.stringify([selected,month,retry])} site={selected} {...{month,notify}}/>}
  </div>;
}

function ScoreRequest({site,month,notify}){
  const [data,set]=useState(null);
  const [error,fail]=useState('');
  useEffect(()=>{
    let active=true;
    callScore(supabase,'read',site,month).then(d=>{if(active)set(d)}).catch(e=>{if(active)fail(e.message)});
    return ()=>{active=false};
  },[site,month]);
  if(error)return <div role="alert" className="sf-note">{error}</div>;
  if(!data)return <div className="sf-empty">평가표를 조회하고 있습니다.</div>;
  if(data.mode==='field'&&!data.published)return <section className="sf-box">
    <header><h2>{site}</h2><small>{month}</small></header>
    <div className="sf-empty">이 달에 확정된 평가 결과가 없습니다.</div>
  </section>;
  return <ScoreCard {...{data,site,month,notify}}/>;
}

function ScoreCard({data,site,month,notify}){
  const [row,setRow]=useState(data);
  const [form,edit,reset,dirty]=useDraftState(()=>reviewForm(data));
  const [busy,setBusy]=useState(false);
  const [lead,setLead]=useState(!!data.lead);
  const [changed,setChanged]=useState(false);
  useEffect(()=>{
    const revoke=()=>{setLead(false);setChanged(true)};
    window.addEventListener('safety-week-access',revoke);
    return ()=>window.removeEventListener('safety-week-access',revoke);
  },[]);
  const final=!!row.published;
  const writable=row.mode==='hq'&&!final;
  const score=row.published||previewScore(row.basis,form);
  const e=score.basis, details=autoReasons(e);
  const blocked=scoreBlock({...row,basis:e},form,score,dirty);
  const save=async(action='draft')=>{
    if(!writable||busy||action==='publish'&&(!lead||blocked))return false;
    if(!e.issues&&form.zeroConfirmed&&!form.zeroNote.trim()){
      notify('0건으로 확인한 근거를 입력해 주세요.','warning');return false;
    }
    setBusy(true);
    try{
      if(action==='publish'&&!await confirmAction(site+' · '+month+' 평가를 '+score.total+'점으로 확정할까요? 확정 후에는 수정할 수 없으며 현장에 결과와 감점 사유가 공개됩니다.'))return false;
      const next=await callScore(supabase,action,site,month,row,form);
      setRow(next);reset(reviewForm(next));setLead(!!next.lead);setChanged(false);
      notify(next.published?'월별 평가 결과를 확정했습니다.':'본사 평가를 임시저장했습니다.','success');
      return true;
    }catch(err){notify(err.message,'error');return false}
    finally{setBusy(false)}
  };
  useDraftGuard({title:'현장 평가표',detail:site+' · '+month,dirty:writable&&dirty,busy,save:()=>save()});
  const update=(key,index,v)=>edit({...form,[key]:form[key].map((old,i)=>i===index?v:old)});
  const status=final?'최종 확정':dirty?'저장 전':row.revision?'작성 중':'미작성';
  const hint=changed?'안전팀장 변경 · 저장 후 다시 조회해 주세요.':!row.assigned?'안전팀장 미지정 · 회원관리에서 지정해 주세요.':
    !lead?'안전팀장이 월별 최종 확정합니다.':blocked||'확정 후 현장에 결과와 감점 사유가 공개됩니다.';
  return <>
    <section className="sf-box sc-top">
      <div><span className={'sf-pill '+(final?'good':'blue')}>{status}</span><h2>{site}</h2></div>
      {[['자동평가',score.autoScore,45],['본사평가',score.hqScore,55],['총점',score.total,100]].map(([label,value,max])=>
        <div key={label}><small>{label}</small><b>{display(value)}</b><small>/ {max}</small></div>)}
    </section>
    <div className="sc-panels">
      <section className="sf-box sc-auto">
        <header><h2><CalculateOutlined/>자동평가</h2><small>45점</small></header>
        <div className="sc-body">
          {autoItems.map(([label,max],i)=><div key={label}>
            {(i===0||i===3)&&<h3>{i===0?'위험성평가 제출 · 25점':'부적합 조치 이행 · 20점'}</h3>}
            <div className="sc-stat"><div>{label}<small>{details[i]}</small></div>
              <b className={score.auto[i]!=null&&score.auto[i]<max?'sc-minus':''}>{display(score.auto[i])} / {max}</b></div>
          </div>)}
          {!e.issues&&<div className="sc-zero">
            {final?<b>본사 확인 완료 · 해당 월 조치 대상 0건</b>:<>
              <label><input type="checkbox" checked={form.zeroConfirmed} disabled={!writable||busy}
                onChange={ev=>edit({...form,zeroConfirmed:ev.target.checked})}/>본사 확인 · 조치 대상 0건</label>
              <small>점검 기록을 확인하고 근거를 남기면 20점을 인정합니다.</small>
              <textarea aria-label="0건 확인 근거" rows={2} disabled={!writable||busy} maxLength={500}
                placeholder="점검일과 확인한 자료 입력" value={form.zeroNote}
                onChange={ev=>edit({...form,zeroNote:ev.target.value})}/>
            </>}
          </div>}
          <div className="sc-caption">평가월에 기한이 도래한 회차와 조치 건 기준 · 한국시간</div>
        </div>
      </section>
      <section className="sf-box sc-hq">
        <header><h2><FactCheckOutlined/>본사평가</h2><small>{final?'항목별 결과 및 감점 사유':'확인 '+form.checks.filter(v=>v!=null).length+' / 22 · 기준별 2.5점'}</small></header>
        <div className="sc-body">
          {reviewItems.map(([group,...labels],i)=>{
            const [title,...criteria]=i===0&&!e.issues?zeroItem:labels;
            const grade=score.grades[i];
            const less=grade!==null&&grade<5;
            return <div key={title}>
              {reviewItems[i-1]?.[0]!==group&&<h3>{group} · {reviewItems.filter(item=>item[0]===group).length*5}점</h3>}
              <div className={'sc-review'+(final?' sc-result':'')}>
                <b>{title}</b>
                {final?<span>{less?score.reasons[i]:'충족'}</span>:criteria.map((criterion,j)=>{
                  const k=i*2+j;
                  return <label key={k}>{criterion}
                    <select disabled={!writable||busy} value={form.checks[k]??''} aria-label={criterion}
                      onChange={ev=>update('checks',k,ev.target.value===''?null:ev.target.value==='true')}>
                      <option value="">선택</option><option value="true">충족</option><option value="false">미흡</option>
                    </select>
                  </label>})}
                <strong className={less?'sc-minus':''}>{display(grade)} / 5</strong>
                {!final&&(less||form.reasons[i]&&grade==null)&&<input className="sc-reason" maxLength={500} aria-label={title+' 감점 사유'}
                  disabled={!writable||busy} placeholder="현장에 공개할 감점 사유를 입력해 주세요." value={form.reasons[i]}
                  onChange={ev=>update('reasons',i,ev.target.value)}/>}
              </div>
            </div>;
          })}
        </div>
      </section>
    </div>
    <footer className="sf-box sf-between"><span>{final?'최종 확정 · '+new Date(row.publishedAt).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):
      writable?hint:'최고관리자 조회 화면 · 본사 안전관리자가 평가합니다.'}</span>
      {writable&&<div className="sf-actions">
        <button className="sf-control sc-save" disabled={busy||!dirty} onClick={()=>save()}><SaveOutlined/>임시저장</button>
        {lead&&<button className="sf-control primary sc-final" disabled={busy||!!blocked} onClick={()=>save('publish')}><Done/>월별 최종 확정</button>}
      </div>}
    </footer>
  </>;
}
