import {useContext, useLayoutEffect, useState} from 'react';
import {ChevronRight, ChevronLeft, Close, Refresh, Add, FactCheckOutlined,
  FindInPageOutlined, ListAlt, ApartmentOutlined} from '@mui/icons-material';
import {supabase} from '../supabaseClient';
import {DraftNavigation, useDraftGuard, useDraftState} from '../hooks/useDraftNavigation.jsx';
import {safetySummary, dayGap, percentage, listGroups, isDone, safetyPages, assessmentGroups,safetyOffice} from '../utils/safetyWorkspace.js';
import SafetyWeekly from './SafetyWeekly.jsx';
import SafetyScore from './SafetyScore.jsx';
import SafetyAssessments, {AssessmentBadge} from './SafetyAssessments.jsx';
import './SafetyWorkspace.css';

function Heading({icon,title,onClick,label='전체 보기'}){
  return <header><h2>{icon}{title}</h2>{onClick&&<button className="sf-more" onClick={onClick}>{label}<ChevronRight/></button>}</header>;
}
function Metric({title,value,unit,alert,onClick}) {
  return <button onClick={onClick}>
    <span>{title}<ChevronRight/></span><b className={alert?'sf-red':''}>{value??'–'}<small>{unit}</small></b>
  </button>;
}
function Badge({row,today,compact=false}){
  let text=row.state;
  let tone=text==='조치 완료'?'good':text==='미조치'?'amber':'blue';

  if(!isDone(row)){
    const d=dayGap(row.deadline,today);
    if(d<=0||compact){
      text=d<0?(-d)+'일 초과':d===0?'오늘':'D−'+d;
      tone=d<0?'red':d===0?'amber':'blue';
    }
  }
  return <span className={'sf-pill '+tone}>{text}</span>;
}
function Rows({items,site,today,selected,onPick,compact=false}){
  const columns=['기한 상태','지적 사항',site?'위치':'현장명','담당자','조치 기한'];
  return <>
    <div className="sf-row sf-label">{columns.map(c=><span key={c}>{c}</span>)}</div>
    {items.map(row=>{
      const location=site?row.place:row.site;
      const detail=location+' · '+row.deadline;
      const active=selected===row.id;
      return <button className="sf-row" key={row.id} aria-expanded={active} onClick={()=>onPick(active?null:row)}>
        <span><Badge {...{row,today,compact}}/></span>
        <span><b>{row.name}</b><small>{detail}</small></span>
        <span>{location}</span><span>{row.by}</span>
        <span>{row.deadline}</span><ChevronRight/>
      </button>
    })}
    {!items.length&&<div className="sf-empty">{compact?'미완료 조치가 없습니다.':'해당 항목이 없습니다.'}</div>}
  </>;
}
const percentText=n=>n===null?'–':n+'%';
const ratio=s=>percentage(s.issues.length-s.open.length,s.issues.length);
function Comparison({data,onSite,today}){
  return <section className="sf-box sf-comparison">
    <Heading icon={<ApartmentOutlined/>} title={'현장별 안전 현황 · '+data.sites.length+'개 현장'}/>
    <div className="sf-table">
      <div className="sf-row sf-label"><span>현장명</span><span>최초위험성평가</span><span>수시위험성평가</span><span>조치 기한 초과</span><span>조치 완료율</span></div>
      {data.sites.map(site=>{
        const s=safetySummary(data,site,today),risk=s.assessments[0];
        return <button className="sf-row" key={site} onClick={()=>onSite(site)}>
          <span><b>{site}</b></span><span><AssessmentBadge status={risk.initial?'제출 완료':'미제출'}/></span>
          <span><AssessmentBadge status={risk.status}/>{risk.missed.length>0&&<small className="sf-late">이전 {risk.missed.length}회 누락</small>}</span>
          <span className={s.late.length?'sf-red':''}>{s.late.length}건</span>
          <span className="sf-rate"><span className="sf-track"><i style={{width:(ratio(s)||0)+'%'}}/></span>{percentText(ratio(s))}</span>
          <ChevronRight/>
        </button>
      })}
    </div>
  </section>;
}
function Charts({s,go}){
  const groups=listGroups(s),risk=s.assessments[0];

  const count=s.issues.length,progress=percentage(count-groups['미조치'].length,count);
  const colours=['#208973','#377ab2','#e3a23b'];
  return <div className="sf-charts">
    <section className="sf-box">
      <Heading icon={<FactCheckOutlined/>} title="부적합 조치 현황" onClick={()=>go(2)}/>
      <div className="sf-donut-row">
        <div className="sf-donut" style={count?{background:'conic-gradient(#208973 0 '+ratio(s)+'%,#377ab2 '+ratio(s)+'% '+progress+'%,#e3a23b '+progress+'% 100%)'}:{}}>
          <div><b>{percentText(ratio(s))}</b>조치 완료율</div>
        </div>
        <div className="sf-key">{['조치 완료','조치 중','미조치'].map((name,i)=>
          <button key={name} onClick={()=>go(2,name)}><i style={{background:colours[i]}}/>{name}<b>{groups[name].length}건</b></button>)}
          <button onClick={()=>go(2)}>전체<b>{count}건</b></button>
        </div>
      </div>
    </section>
    <section className="sf-box">
      <Heading icon={<FindInPageOutlined/>} title="위험성평가 제출 현황" onClick={()=>go(1,'전체',risk)} label="등록 및 조회"/>
      <div className="sf-percent">
        <div><b>최초위험성평가</b><AssessmentBadge status={risk.initial?'제출 완료':'미제출'}/></div>
        <div><b>수시위험성평가</b><AssessmentBadge status={risk.status}/></div>
        <small>{risk.current?risk.current.number+'회차 · '+risk.current.start+' ~ '+risk.current.end:
          risk.latest?'첫 회차 '+risk.latest.start+' 시작':'첫 회차 시작일과 1주·2주 주기를 설정해 주세요.'}</small>
        <button onClick={()=>go(1,'전체',risk)}>이전 회차 미제출<b>{risk.missed.length}건</b></button>
      </div>
    </section>
  </div>;
}
function Overview({data,s,site,today,go,onSite}){
  const groups=assessmentGroups(s.assessments);
  return <>
    <section className="sf-box sf-metrics">
      <Metric title="최초평가 미제출" unit="개 현장" value={groups['최초 미제출'].length} onClick={()=>go(1,'최초 미제출')}/>
      <Metric title="수시평가 미제출 · 이번 회차" unit="개 현장" value={groups['이번 회차 미제출'].length} onClick={()=>go(1,'이번 회차 미제출')}/>
      <Metric title="미완료 조치" unit="건" value={s.open.length} onClick={()=>go(2,'미완료')}/>
      <Metric title="조치 기한 초과" unit="건" value={s.late.length} alert={s.late.length>0} onClick={()=>go(2,'기한 초과')}/>
    </section>
    {!!(groups['주기 미설정'].length||groups['이전 회차 누락'].length)&&<div className="sf-risk-notice">
      {['주기 미설정','이전 회차 누락'].filter(k=>groups[k].length).map(k=>
        <button key={k} onClick={()=>go(1,k)}>수시평가 {k} <b>{groups[k].length}개 현장</b><ChevronRight/></button>)}
    </div>}
    {site?<Charts s={s} go={go}/>:<Comparison {...{data,onSite,today}}/>}
    <section className="sf-box sf-priority">
      <Heading icon={<ListAlt/>} title="우선 조치 대상" onClick={()=>go(2,'미완료')} label="미완료 전체"/>
      <Rows items={s.open.slice(0,5)} site={site} today={today} compact onPick={row=>go(2,'미완료',row)}/>
    </section>
  </>;
}
function Detail({row,sites,today,close,notify,saved,select}) {
  const fresh=!row.id;
  const [form,edit,,dirty,commit]=useDraftState(()=>fresh?
    {site:row.site,name:'',place:'',by:'',need:'',deadline:today,state:'미조치',result:''}:{result:row.result||''});
  const immediate=fresh && form.state==='조치 완료';
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const removed=fresh && !!form.site && !sites.includes(form.site);
  useLayoutEffect(()=>{
    if(removed)select(null);
  },[removed,select]);
  const input=(key,label,max,type='text')=>{
    const props={required:true,maxLength:max,value:form[key],disabled:busy,onChange:e=>edit({...form,[key]:e.target.value})};
    return <label>{label}{type==='memo'?<textarea {...props} rows={4}/>:<input {...props} type={type}/>}</label>;
  };
  const save=async(state='조치 중')=>{
    if(busy||isDone(row))return false;
    const required=fresh?['site','name','place','by',...(immediate?['result']:['deadline','need'])]:['result'];
    if(required.some(key=>!form[key].trim())){fail('필수 항목과 조치 내용을 입력해 주세요.');return false}
    setBusy(true);fail('');
    try{
      const {error}=await supabase.rpc('save_safety_finding',{p_site:fresh?form.site:row.site,
        p_item:fresh?(immediate?{...form,need:form.need.trim()||'현장 즉시 조치',deadline:today}:form):{id:row.id,revision:row.revision,result:form.result,state}});
      if(error)throw error;
      commit(form);
      notify(fresh&&!immediate?'자체 점검 사항을 등록했습니다.':immediate||state==='조치 완료'?'조치를 완료했습니다.':'진행 상황을 저장했습니다.','success');
      saved();return true;
    }catch(e){
      fail(e.code==='40001'?'다른 사용자가 먼저 변경했습니다. 새로고침 후 확인해 주세요.':
        e.code==='42501'?'해당 현장에 대한 안전관리 권한을 확인해 주세요.':'저장하지 못했습니다. 입력 내용과 연결 상태를 확인해 주세요.');
      return false;
    }finally{setBusy(false)}
  };
  useDraftGuard({title:'부적합조치결과',detail:fresh?'지적 사항 등록':row.name,dirty,busy,save});
  if(removed)return null;
  const details=

    [['현장명',row.site],['위치',row.place],['담당자',row.by],['지적일',row.reported],['조치 기한',row.deadline],['진행 상태',row.state],
      ...(isDone(row)?[['조치 완료일',row.completedOn]]:[])];
  return <aside className="sf-box sf-panel">
    <header><h2>{fresh?'부적합 자체 점검 등록':'부적합 조치 상세'}</h2>
      <button className="sf-control" aria-label="상세 닫기" onClick={close}><Close/></button></header>
    <div className="sf-fields">
      {fresh?<><label>현장명<select disabled={busy} value={form.site} onChange={e=>edit({...form,site:e.target.value})}>
        <option value="">현장 선택</option>{sites.map(t=><option key={t}>{t}</option>)}</select></label>
        {input('name','지적 사항',120)}{input('place','위치',100)}{input('by','담당자',60)}
        <label className="sf-immediate"><input type="checkbox" checked={immediate} disabled={busy}
          onChange={e=>edit({...form,state:e.target.checked?'조치 완료':'미조치'})}/>현장에서 즉시 조치 완료</label>
        {immediate?input('result','조치 결과',1000,'memo'):<>{input('deadline','조치 기한',10,'date')}{input('need','조치 계획',1000,'memo')}</>}</>:
        <><div className="sf-between"><h3>{row.name}</h3><Badge {...{row,today}}/></div>
          <dl>{details.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value||'–'}</dd></div>)}</dl>
          <div className="sf-note"><b>조치 계획</b>{row.need}</div>
            {isDone(row)?<div className="sf-note"><b>조치 결과</b>{row.result}</div>:input('result','진행 상황 및 조치 결과',1000,'memo')}
        </>}
      {error&&<p className="sf-red" role="alert">{error}</p>}
      {!isDone(row)&&<div className="sf-actions">
        {!fresh&&<button className="sf-control" disabled={busy} onClick={()=>save()}>진행 저장</button>}
        <button className="sf-control primary" disabled={busy} onClick={()=>save('조치 완료')}>{fresh&&!immediate?'등록':'조치 완료'}</button>
      </div>}
    </div>
  </aside>;
}
function Register({s,site,today,data,go,notify,initial,refresh}){
  const groups=listGroups(s);
  const [filter,setFilter]=useState(initial?.filter || '전체');
  const [page,setPage]=useState(0);
  const [selected,select]=useState(initial?.row||null);
  const items=groups[filter], size=8, count=Math.max(1,Math.ceil(items.length/size));
  const current=Math.min(page,count-1);
  const focus=selected?.id?items.find(x=>x.id===selected.id && x.site===selected.site):selected;
  // Forget a revoked row rather than merely hiding it until access returns.
  if(selected?.id && !focus)select(null);
  const start=n=>{select(null);setPage(n)};
  return <div className={'sf-list'+(focus?' sf-shared':'')}>
    <section className="sf-box">
      <div className="sf-filters">
        {Object.keys(groups).map(k=><button className="sf-control" key={k} aria-pressed={k===filter}
          onClick={()=>go(()=>{start(0);setFilter(k)})}>{k} <b>{groups[k].length}</b></button>)}
        <button className="sf-control primary" onClick={()=>go(()=>select({site:site||(data.sites.length===1?data.sites[0]:'')}))}><Add/>자체 점검 등록</button>
      </div>
      <Rows {...{site,today}} selected={focus?.id} items={items.slice(current*size,(current+1)*size)}
        onPick={row=>go(()=>select(row))}/>
      <footer className="sf-between"><span>총 {items.length}건</span>
        <div className="sf-actions">
          <button className="sf-control" disabled={!current} aria-label="이전 페이지" onClick={()=>go(()=>start(current-1))}><ChevronLeft/></button>
          {current+1} / {count}
          <button className="sf-control" disabled={current===count-1} aria-label="다음 페이지" onClick={()=>go(()=>start(current+1))}><ChevronRight/></button>
        </div>
      </footer>
    </section>
    {focus&&<Detail key={focus.id||'new'} row={focus} sites={site?[site]:data.sites} today={today}
      notify={notify} select={select} close={()=>go(()=>select(null))} saved={()=>{start(0);refresh()}}/>}
  </div>;
}

export default function SafetyWorkspace({page,onPage,site,onSite,today,notify,snapshot,day,setDate,role}){
  const [choice,choose]=useState(null);
  const go=useContext(DraftNavigation).navigate;
  const {data,refresh,loading,failed}=snapshot;
  const s=data?safetySummary(data,site,day):null;
  const open=(dest,filter,row)=>{
    choose({dest,filter,row,site});
    if(dest===1)setDate('');
    onPage(dest);
  };
  if(choice && (choice.dest!==page || choice.site!==site || failed ||
    (choice.row && data && !data.sites.includes(choice.row.site))))choose(null);
  if(page===3&&!safetyOffice(role))return null;
  if(page===3)return <SafetyWeekly key={role} today={today} notify={notify} preview={role==='최고관리자'}/>;
  if(page===4)return <SafetyScore key={role} {...{snapshot,site,today,notify,onSite,go}}/>;
  return <div className="sf-workspace">
    <div className="sf-between sf-title"><h1>{page?safetyPages[page]:'안전관리 Dashboard'}</h1>
      <div className="sf-actions">
        {page===1?<label>회차 조회일 <input aria-label="회차 조회일" type="date" value={day} max={today}
          onChange={e=>{const next=e.target.value;if(next&&next<=today)go(()=>{choose(null);setDate(next)})}}/></label>:
          <span>{new Date(today+'T00:00:00').toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'short'})}</span>}
        <button className="sf-control" aria-label="안전관리 새로고침" disabled={loading} onClick={()=>go(()=>{choose(null);refresh()})}><Refresh/></button>
      </div>
    </div>
    {failed?<div className="sf-empty" role="alert">조회하지 못했습니다. 새로고침해 주세요.</div>:
      !data?<div className="sf-empty" role="status">안전관리 현황을 불러오는 중입니다.</div>:
      !data.sites.length||(site&&!data.sites.includes(site))?<div className="sf-empty">조회 가능한 현장이 없습니다. 현장 배정을 확인해 주세요.</div>:
      !page?<Overview {...{site,today,onSite,data,s}} go={open}/>:
      page===1?<SafetyAssessments key={JSON.stringify([day,site])} {...{s,data,notify,go,refresh,today}} initial={choice}/>:
      <Register key={JSON.stringify([day,site])} {...{s,site,data,notify,go,refresh,today}} initial={choice}/>}
  </div>;
}
