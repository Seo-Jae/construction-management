import {useState} from 'react';
import {Close, ChevronRight, DownloadOutlined, UploadFileOutlined, SettingsOutlined} from '@mui/icons-material';
import {supabase} from '../supabaseClient';
import {useDraftGuard,useDraftState} from '../hooks/useDraftNavigation.jsx';
import {assessmentGroups,assessmentRow,shiftDate,riskFileTypes,checkRiskFile} from '../utils/safetyWorkspace.js';
import {getAssessment,saveCycle,uploadAssessment} from '../utils/safetyAssessmentFiles.js';

const range=p=>p.start+' ~ '+p.end;
export function AssessmentBadge({status}){
  const tone=status==='제출 완료'?'good':status==='미제출'?'amber':status==='시작 전'?'blue':'muted';
  return <span className={'sf-pill '+tone}>{status}</span>;
}

function CycleForm({row,today,done,back}){
  const plan=row.latest;
  const fixed=row.locked;
  const next=fixed && (plan.start>today?plan.start:shiftDate(row.current.end,1));
  const [form,edit,,dirty,commit]=useDraftState(()=>({
    start:next||plan?.start||'',days:plan?.days||0,revision:plan?.revision,
  }));
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const save=async()=>{
    if(!form.start||!form.days){fail('시작일과 제출 주기를 선택해 주세요.');return false}
    setBusy(true);fail('');
    try{
      await saveCycle(supabase,row.site,form.start,form.days,form.revision);
      commit(form);
      done('수시위험성평가 주기를 저장했습니다.');
      return true;
    }catch(e){fail(e.message);return false}
    finally{setBusy(false)}
  };
  useDraftGuard({title:'수시위험성평가 주기 설정',detail:row.site,dirty,busy,save});
  return <>
    <h3>수시위험성평가 주기 설정</h3>
    <label>{fixed?'다음 회차 시작일':'첫 회차 시작일'}
      <input type="date" value={form.start} min="1900-01-01" max="9999-01-01" required
        disabled={fixed||busy} onChange={e=>edit({...form,start:e.target.value})}/></label>
    <div className="sf-actions sf-weeks">{[7,14].map(n=>
      <button key={n} className="sf-control" disabled={busy} aria-pressed={form.days===n}
        onClick={()=>edit({...form,days:n})}>{n/7}주마다</button>)}</div>
    <div className="sf-note">
      {form.start&&form.days>0&&<b>{fixed?'다음 회차':'1회차'} · {range({start:form.start,end:shiftDate(form.start,form.days-1)})}</b>}
      {fixed?'제출한 평가와 기존 회차는 유지됩니다.':'현장의 원청사 기준에 맞춰 설정하세요. 시작일부터 지난 회차의 미제출 건도 집계됩니다.'}
    </div>
    {error&&<p className="sf-red" role="alert">{error}</p>}
    <div className="sf-actions"><button className="sf-control" onClick={back}>취소</button>
      <button className="sf-control primary" onClick={save} disabled={busy||!dirty}>주기 저장</button></div>
  </>;
}

function UploadForm({site,period,today,back,done}){
  const [file,pick]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const max=period?.end<today?period.end:today;
  const title=period?'수시위험성평가 · '+period.number+'회차':'최초위험성평가';
  const [date,setDate,,changed,commit]=useDraftState(max);
  const save=async()=>{
    if(!date||date>max||date<(period?.start||'1900-01-01')){
      fail('해당 기간에 실제 평가를 실시한 날짜를 입력해 주세요.');return false;
    }
    setBusy(true);fail('');
    try{
      await uploadAssessment(supabase,site,period,date,file);
      commit(date);pick(null);
      done(title+' 결과를 등록했습니다.');
      return true;
    }catch(e){fail(e.message);return false}
    finally{setBusy(false)}
  };
  useDraftGuard({title,detail:site,dirty:changed||!!file,busy,save});
  return <>
    <h3>{title}</h3>
    <div className="sf-note">{period?range(period):'현장별로 한 번만 등록합니다.'}</div>
    <label>평가 실시일<input type="date" value={date} required min={period?.start||'1900-01-01'} max={max}
      disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
    <label>평가 결과 파일
      <input disabled={busy} type="file" accept={riskFileTypes} onChange={e=>{
        const selected=e.target.files?.[0];
        const reason=selected?checkRiskFile(selected):'';
        fail(reason);pick(reason?null:selected);
        if(reason)e.target.value='';
      }}/>
      <small>PDF, 한글, Excel, DOCX, JPG, PNG · 최대 20MB</small>
    </label>
    {file&&<div className="sf-note"><b>{file.name}</b>해당 평가에 한 번만 제출할 수 있습니다. 파일을 확인해 주세요.</div>}
    {error&&<p className="sf-red" role="alert">{error}</p>}
    <div className="sf-actions"><button className="sf-control" disabled={busy} onClick={back}>취소</button>
      <button className="sf-control primary" disabled={busy||!file} onClick={save}>{busy?'전송 중…':'제출'}</button></div>
  </>;
}

function FileEntry({doc,title,description,upload}){
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const download=async()=>{
    setBusy(true);fail('');
    try{await getAssessment(supabase,doc)}catch(e){fail(e.message)}
    finally{setBusy(false)}
  };
  return <div className="sf-report">
    <div className="sf-between">
      <b>{title}</b>
      {doc?<button className="sf-control" disabled={busy} onClick={download}><DownloadOutlined/>다운로드</button>
        :<button className="sf-control" onClick={upload}><UploadFileOutlined/>파일 등록</button>}
    </div>
    <small>{description}</small>
    {doc&&<><p>{doc.file}</p><small>실시 {doc.date} · 제출 {doc.submitted}</small></>}
    {error&&<p className="sf-red" role="alert">{error}</p>}
  </div>;
}

function Panel({row,live,today,go,close,done}){
  const [mode,setMode]=useState(null);
  const [showHistory,setShowHistory]=useState(false);
  const back=()=>go(()=>setMode(null));
  const other=row.periods.slice(1);
  const entry=p=><FileEntry key={p.start} doc={p.doc}
    title={p.number+'회차 · '+(p.doc?'제출 완료':p.end<today?'미제출 · 기한 초과':'미제출')}
    description={range(p)} upload={()=>setMode({period:p})}/>;
  const saved=msg=>{
    if(mode?.period && mode.period.start!==row.current?.start)setShowHistory(true);
    setMode(null);
    done(msg);
  };
  return <aside className="sf-box sf-panel sf-assess-panel">
    <header><h2>{row.site}</h2><button className="sf-control" aria-label="상세 닫기" onClick={close}><Close/></button></header>
    <div className="sf-fields">
      {mode==='cycle'?<CycleForm row={live} today={today} back={back} done={saved}/>:
        mode?<UploadForm site={row.site} period={mode.period} today={today} back={back} done={saved}/>:<>
          <FileEntry doc={row.initial} title="최초위험성평가" description={row.initial?'제출 완료':'현장 개설 후 한 번 제출'}
            upload={()=>setMode({period:null})}/>
          <div className="sf-between"><b>수시위험성평가</b>
            <button className="sf-control" onClick={()=>setMode('cycle')}><SettingsOutlined/>주기 설정</button></div>
          {row.latest&&<small>첫 회차 {row.plans[0].start} · {(row.current?.days||row.plans[0].days)/7}주마다
            {row.latest.start>today && row.locked && ' · '+row.latest.start+'부터 '+row.latest.days/7+'주'}</small>}
          {row.current?entry(row.current):<div className="sf-note">{row.latest?'해당 날짜는 첫 회차 시작 전입니다.':'첫 회차 시작일과 제출 주기를 설정해 주세요.'}</div>}
          {!!other.length&&<details open={showHistory||row.missed.length>0} className="sf-history">
            <summary>이전 회차 {other.length}건 · 미제출 {row.missed.length}건</summary>
            {other.map(entry)}
          </details>}
        </>}
    </div>
  </aside>;
}

export default function SafetyAssessments({data,s,initial,go,today,refresh,notify}){
  const groups=assessmentGroups(s.assessments);
  const [filter,change]=useState(initial?.filter||'전체');
  const [selected,pick]=useState(initial?.row?.site||'');
  const rows=groups[filter];
  const focus=rows.find(r=>r.site===selected);
  if(selected&&!focus)pick('');
  return <div className={'sf-list sf-risk'+(focus?' sf-shared':'')}>
    <section className="sf-box">
      <div className="sf-filters">{Object.entries(groups).map(([label,items])=>
        <button className="sf-control" key={label} aria-pressed={filter===label}
          onClick={()=>go(()=>{change(label);pick('')})}>{label} <b>{items.length}</b></button>)}</div>
      <p className="sf-tip">현장을 선택하면 평가 결과를 등록하거나 내려받을 수 있습니다. 조회일은 수시평가 회차에 적용됩니다.</p>
      <div className="sf-row sf-label"><span>현장명</span><span>최초위험성평가</span><span>수시위험성평가</span><span>이번 회차 기간</span><span>이전 누락</span></div>
      {rows.map(r=><button className="sf-row" key={r.site} aria-expanded={r===focus}
        onClick={()=>go(()=>pick(r===focus?'':r.site))}>
        <span><b>{r.site}</b><small>최초 {r.initial?'제출 완료':'미제출'} · 수시 {r.status} · 누락 {r.missed.length}회</small></span>
        <span><AssessmentBadge status={r.initial?'제출 완료':'미제출'}/></span>
        <span><AssessmentBadge status={r.status}/></span>
        <span>{r.current?range(r.current):r.latest?r.latest.start+' 시작':'–'}</span>
        <span className={r.missed.length?'sf-red':''}>{r.missed.length}회</span><ChevronRight/>
      </button>)}
      {!rows.length&&<div className="sf-empty">해당 현장이 없습니다.</div>}
    </section>
    {focus&&<Panel key={selected} row={focus} live={assessmentRow(data,selected,today)} today={today} go={go}
      close={()=>go(()=>pick(''))} done={msg=>{change('전체');notify(msg,'success');refresh()}}/>}
  </div>;
}
