import {useContext, useEffect, useState} from 'react';
import {ChevronRight, ChevronLeft, Close, Refresh, Add, FactCheckOutlined,
  FindInPageOutlined, ListAlt, ApartmentOutlined} from '@mui/icons-material';
import {supabase} from '../supabaseClient';
import {DraftNavigation, useDraftGuard, useDraftState} from '../hooks/useDraftNavigation.jsx';
import {safetySummary, dayGap, workerStatus, percentage, listGroups, isDone, safetyPages} from '../utils/safetyWorkspace.js';
import './SafetyWorkspace.css';

function Heading({icon,title,onClick,label='전체 보기'}){
  return <header><h2>{icon}{title}</h2>{onClick&&<button className="sf-more" onClick={onClick}>{label}<ChevronRight/></button>}</header>;
}
function Metric({title,value,unit,alert,onClick}) {
  return <button onClick={onClick}>
    <span>{title}<ChevronRight/></span><b className={alert?'sf-red':''}>{value??'–'}<small>{unit}</small></b>
  </button>;
}
function Badge({row,contract,today,compact=false}){
  let text=contract?workerStatus(row.status):row.state;
  let tone=['조치 완료','계약 완료'].includes(text)?'good':['미조치','미작성'].includes(text)?'amber':'blue';
  if(contract && ['반려','동명이인 확인'].includes(text))tone='red';
  if(!contract&&!isDone(row)){
    const d=dayGap(row.deadline,today);
    if(d<=0||compact){
      text=d<0?(-d)+'일 초과':d===0?'오늘':'D−'+d;
      tone=d<0?'red':d===0?'amber':'blue';
    }
  }
  return <span className={'sf-pill '+tone}>{text}</span>;
}
function Rows({items,contract,site,today,selected,onPick,compact=false}){
  const columns=contract?['계약 상태','근로자','직종','현장명','계약 시작일']:['기한 상태','지적 사항',site?'위치':'현장명','담당자','조치 기한'];
  return <>
    <div className="sf-row sf-label">{columns.map(c=><span key={c}>{c}</span>)}</div>
    {items.map(row=>{
      const location=site?row.place:row.site;
      const detail=contract?[row.trade,row.site].filter(Boolean).join(' · '):location+' · '+row.deadline;
      const active=selected===row.id;
      return <button className="sf-row" key={row.id} aria-expanded={active} onClick={()=>onPick(active?null:row)}>
        <span><Badge {...{row,contract,today,compact}}/></span>
        <span><b>{row.name}</b><small>{detail}</small></span>
        <span>{contract?row.trade||'–':location}</span><span>{contract?row.site:row.by}</span>
        <span>{contract?row.start||'–':row.deadline}</span><ChevronRight/>
      </button>
    })}
    {!items.length&&<div className="sf-empty">{compact?'미완료 조치가 없습니다.':'해당 항목이 없습니다.'}</div>}
  </>;
}
const percentText=n=>n===null?'–':n+'%';
const ratio=s=>percentage(s.issues.length-s.open.length,s.issues.length);
function Comparison({data,onSite,today}){
  return <section className="sf-box sf-comparison">
    <Heading icon={<ApartmentOutlined/>} title={'담당 현장별 현황 · '+data.sites.length+'개 현장'}/>
    <div className="sf-table">
      <div className="sf-row sf-label"><span>현장명</span><span>금일 출역</span><span>계약 확인 필요</span><span>기한 초과</span><span>조치 완료율</span></div>
      {data.sites.map(site=>{
        const s=safetySummary(data,site,today);
        return <button className="sf-row" key={site} onClick={()=>onSite(site)}>
          <span><b>{site}</b></span><span>{s.reported?s.present.length+'명':'일보 미작성'}</span>
          <span>{s.reported?s.pending.length+'명':'–'}</span>
          <span className={s.late.length?'sf-red':''}>{s.late.length}건</span>
          <span className="sf-rate"><span className="sf-track"><i style={{width:(ratio(s)||0)+'%'}}/></span>{percentText(ratio(s))}</span>
          <ChevronRight/>
        </button>
      })}
    </div>
  </section>;
}
function Charts({s,go}){
  const groups=listGroups(s,false),contracts=listGroups(s,true);
  const amount=s.required.length-s.pending.length,rate=percentage(amount,s.required.length);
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
      <Heading icon={<FindInPageOutlined/>} title="근로계약서 현황" onClick={()=>go(1)} label="명단 조회"/>
      <div className="sf-percent">
        <div><strong>{percentText(rate)}</strong><span>계약 확인 완료 <b>{amount}</b> / {s.required.length}명</span></div>
        <div className="sf-track"><i style={{width:(rate||0)+'%'}}/></div>
        <div>{['미작성','진행·반려'].map(k=><button key={k} onClick={()=>go(1,k)}>{k}<b>{s.reported?contracts[k].length:'–'}명</b></button>)}</div>
        <small>{s.reported?'금일 출역자 기준 · 계약 대상 제외 '+(s.present.length-s.required.length)+'명':'출력일보가 등록되면 집계됩니다.'}</small>
      </div>
    </section>
  </div>;
}
function Overview({data,s,site,today,go,onSite}){
  return <>
    <section className="sf-box sf-metrics">
      <Metric title="금일 출역 인원" unit="명" value={s.reported?s.present.length:null} onClick={()=>go(1)}/>
      <Metric title="계약 확인 필요" unit="명" value={s.reported?s.pending.length:null} onClick={()=>go(1,'확인 필요')}/>
      <Metric title="미완료 조치" unit="건" value={s.open.length} onClick={()=>go(2,'미완료')}/>
      <Metric title="기한 초과" unit="건" value={s.late.length} alert={s.late.length>0} onClick={()=>go(2,'기한 초과')}/>
    </section>
    {site?<Charts s={s} go={go}/>:<Comparison {...{data,onSite,today}}/>}
    <section className="sf-box sf-priority">
      <Heading icon={<ListAlt/>} title="우선 조치 대상" onClick={()=>go(2,'미완료')} label="미완료 전체"/>
      <Rows items={s.open.slice(0,5)} site={site} today={today} compact onPick={row=>go(2,'미완료',row)}/>
    </section>
  </>;
}
function Detail({row,contract,sites,today,close,notify,saved}) {
  const fresh=!row.id;
  const [form,edit,,dirty,commit]=useDraftState(()=>fresh?
    {site:row.site,name:'',place:'',by:'',need:'',deadline:today}:{result:row.result||''});
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const input=(key,label,max,type='text')=>{
    const props={required:true,maxLength:max,value:form[key],disabled:busy,onChange:e=>edit({...form,[key]:e.target.value})};
    return <label>{label}{type==='memo'?<textarea {...props} rows={4}/>:<input {...props} type={type}/>}</label>;
  };
  const save=async(state='조치 중')=>{
    if(contract||busy||isDone(row))return false;
    if(Object.values(form).some(x=>!x.trim())){fail(fresh?'모든 항목을 입력해 주세요.':'진행 상황 또는 조치 결과를 입력해 주세요.');return false}
    setBusy(true);fail('');
    try{
      const {error}=await supabase.rpc('save_safety_finding',{p_site:fresh?form.site:row.site,
        p_item:fresh?form:{id:row.id,revision:row.revision,result:form.result,state}});
      if(error)throw error;
      commit(form);
      notify(fresh?'지적 사항을 등록했습니다.':state==='조치 완료'?'조치를 완료했습니다.':'진행 상황을 저장했습니다.','success');
      saved();return true;
    }catch(e){
      fail(e.code==='40001'?'다른 사용자가 먼저 변경했습니다. 새로고침 후 확인해 주세요.':
        e.code==='42501'?'해당 현장에 대한 안전관리 권한을 확인해 주세요.':'저장하지 못했습니다. 입력 내용과 연결 상태를 확인해 주세요.');
      return false;
    }finally{setBusy(false)}
  };
  useDraftGuard({title:'부적합조치결과',detail:fresh?'지적 사항 등록':row.name,dirty,busy,save});
  const details=contract?[['현장명',row.site],['직종',row.trade],['출역일',row.present?today:'선택일 미출역'],
    ['계약 시작일',row.start],['계약 종료일',row.end],['확인일',row.confirmed]]:
    [['현장명',row.site],['위치',row.place],['담당자',row.by],['지적일',row.reported],['조치 기한',row.deadline],['진행 상태',row.state],
      ...(isDone(row)?[['조치일',row.updated]]:[])];
  return <aside className="sf-box sf-panel">
    <header><h2>{fresh?'지적 사항 등록':contract?'근로계약서 상세':'부적합 조치 상세'}</h2>
      <button className="sf-control" aria-label="상세 닫기" onClick={close}><Close/></button></header>
    <div className="sf-fields">
      {fresh?<><label>현장명<select disabled={busy} value={form.site} onChange={e=>edit({...form,site:e.target.value})}>
        <option value="">현장 선택</option>{sites.map(t=><option key={t}>{t}</option>)}</select></label>
        {input('name','지적 사항',120)}{input('place','위치',100)}{input('by','담당자',60)}
        {input('deadline','조치 기한',10,'date')}{input('need','조치 요청 사항',1000,'memo')}</>:
        <><div className="sf-between"><h3>{row.name}</h3><Badge {...{row,contract,today}}/></div>
          <dl>{details.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value||'–'}</dd></div>)}</dl>
          {contract?<div className="sf-note">{row.status==='ambiguous'?'출력일보에 동일 이름이 여러 건 있어 계약을 자동 연결하지 않았습니다.':
            row.status==='missing'?'선택한 달의 근로계약 등록부에 일치하는 기록이 없습니다.':'근로계약 등록부 기준 · 조회 전용'}</div>:
          <><div className="sf-note"><b>조치 요청 사항</b>{row.need}</div>
            {isDone(row)?<div className="sf-note"><b>조치 결과</b>{row.result}</div>:input('result','진행 상황 및 조치 결과',1000,'memo')}</>}
        </>}
      {error&&<p className="sf-red" role="alert">{error}</p>}
      {!contract&&!isDone(row)&&<div className="sf-actions">
        {!fresh&&<button className="sf-control" disabled={busy} onClick={()=>save()}>진행 저장</button>}
        <button className="sf-control primary" disabled={busy} onClick={()=>save('조치 완료')}>{fresh?'등록':'조치 완료'}</button>
      </div>}
    </div>
  </aside>;
}
function Register({contract,s,site,today,data,go,notify,initial,refresh}){
  const groups=listGroups(s,contract);
  const [filter,setFilter]=useState(initial?.filter || (contract?'출역 인원':'전체'));
  const [page,setPage]=useState(0);
  const [selected,select]=useState(initial?.row||null);
  const items=groups[filter], size=8, count=Math.max(1,Math.ceil(items.length/size));
  const current=Math.min(page,count-1);
  const focus=selected?.id?items.find(x=>x.id===selected.id):selected;
  const start=n=>{select(null);setPage(n)};
  return <div className={'sf-list'+(focus?' sf-shared':'')}>
    <section className="sf-box">
      <div className="sf-filters">
        {Object.keys(groups).map(k=><button className="sf-control" key={k} aria-pressed={k===filter}
          onClick={()=>go(()=>{start(0);setFilter(k)})}>{k} <b>{groups[k].length}</b></button>)}
        {!contract&&<button className="sf-control primary" onClick={()=>go(()=>select({site:site||(data.sites.length===1?data.sites[0]:'')}))}><Add/>지적 등록</button>}
      </div>
      <Rows {...{site,today,contract}} selected={focus?.id} items={items.slice(current*size,(current+1)*size)}
        onPick={row=>go(()=>select(row))}/>
      <footer className="sf-between"><span>총 {items.length}건</span>
        <div className="sf-actions">
          <button className="sf-control" disabled={!current} aria-label="이전 페이지" onClick={()=>go(()=>start(current-1))}><ChevronLeft/></button>
          {current+1} / {count}
          <button className="sf-control" disabled={current===count-1} aria-label="다음 페이지" onClick={()=>go(()=>start(current+1))}><ChevronRight/></button>
        </div>
      </footer>
    </section>
    {focus&&<Detail key={focus.id||'new'} row={focus} contract={contract} sites={site?[site]:data.sites} today={today}
      notify={notify} close={()=>go(()=>select(null))} saved={()=>{start(0);refresh()}}/>}
  </div>;
}

export default function SafetyWorkspace({page,onPage,site,onSite,today,notify}){
  const [choice,choose]=useState(null);
  const [date,setDate]=useState('');
  const [revision,update]=useState(0);
  const [snapshot,setSnapshot]=useState(null);
  const go=useContext(DraftNavigation).navigate;
  const day=page===1&&date?date:today;
  const refresh=()=>update(n=>n+1);
  useEffect(()=>{
    const controller=new AbortController();
    let active=true;
    async function load(){
      try{
        const {data,error}=await supabase.rpc('get_safety_workspace',{p_day:day}).abortSignal(controller.signal);
        if(error||!data?.sites)throw error;
        if(active)setSnapshot({day,revision,data});
      }catch{if(active)setSnapshot({day,revision,failed:true})}
    }
    load();
    return ()=>{active=false;controller.abort()};
  },[day,revision]);
  const ready=snapshot?.day===day&&snapshot?.revision===revision;
  const data=ready?snapshot.data:null;
  const s=data?safetySummary(data,site,day):null;
  const open=(dest,filter,row)=>{
    choose({dest,filter,row});setDate('');onPage(dest);
  };
  const [seen,setSeen]=useState(page);
  if(seen!==page){setSeen(page);if(!page||choice?.dest!==page)choose(null);if(page!==1)setDate('')}
  return <div className="sf-workspace">
    <div className="sf-between sf-title"><h1>{page?safetyPages[page]:'안전관리 Dashboard'}</h1>
      <div className="sf-actions">
        {page===1?<label>출역 기준일 <input aria-label="출역 기준일" type="date" value={day} max={today}
          onChange={e=>{if(e.target.value && e.target.value<=today){choose(null);setDate(e.target.value)}}}/></label>:
          <span>{new Date(today+'T00:00:00').toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'short'})}</span>}
        <button className="sf-control" aria-label="안전관리 새로고침" disabled={!ready} onClick={()=>go(()=>{choose(null);refresh()})}><Refresh/></button>
      </div>
    </div>
    {!ready?<div className="sf-empty" role="status">안전관리 현황을 불러오는 중입니다.</div>:
      snapshot.failed?<div className="sf-empty" role="alert">조회하지 못했습니다. 새로고침해 주세요.</div>:
      !data.sites.length||(site&&!data.sites.includes(site))?<div className="sf-empty">조회 가능한 현장이 없습니다. 현장 배정을 확인해 주세요.</div>:
      !page?<Overview {...{site,today,onSite,data,s}} go={open}/>:
      <Register key={page+day} contract={page===1} {...{s,site,data,notify,go,refresh}} today={day} initial={choice}/>}
  </div>;
}
