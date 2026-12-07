import { useEffect,useRef,useState } from 'react';
import LaborSheetEditor from './LaborSheetEditor';
import LaborWorkbookGrid from './LaborWorkbookGrid';
import { supabase } from '../supabaseClient';
import { blankWorkbook,syncBasis,uid,n,sum,ledgerRows,payrollRows,splitTotals,processRows,constructionSummary,paymentResult,validateWorkbook,costPosting,DEFAULT_RATES } from '../utils/laborWorkbook';
import { workbookView,PROCESS_OPTIONS } from '../utils/laborWorkbookViews';
import { downloadLaborWorkbook,downloadLaborInput,readLaborInput } from '../utils/laborWorkbookExcel';

const TABS=[['contract','계약·실행내역'],['ledger','1.내역서'],['payroll','2.일용노무비명세서'],['split','3.노임분할표'],['process','4.공종별집계표'],['cost','5.매입매출투입현황'],['construction','6.공종별시공현황'],['workers','근로자DB']];
const money=value=>n(value).toLocaleString('ko-KR',{maximumFractionDigits:4});
const clone=value=>structuredClone(value);
export default function LaborWorkbookWorkspace(props) {
  const {popup,projectName,canManage,versions,initialRows,onReadVersion,onSave,onClose}=props;
  const [initialSource]=useState(()=>({rows:initialRows,version:versions[0]?.id||null}));
  const [persisted,setPersisted]=useState(false);
  const [state,setState]=useState(null),[tab,setTab]=useState('contract'),[sub,setSub]=useState(''),[process,setProcess]=useState('P01'),[building,setBuilding]=useState(''),[team,setTeam]=useState('');
  const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState(''),[toast,setToast]=useState(''),[closePreview,setClosePreview]=useState(false),[settings,setSettings]=useState(false);
  const [archives,setArchives]=useState([]),[history,setHistory]=useState(null),[historyMonth,setHistoryMonth]=useState(''),[undo,setUndo]=useState([]),[redo,setRedo]=useState([]);
  const stateRef=useRef(null),dirtyRef=useRef(false),revision=useRef(0),editor=useRef(null),approved=useRef(false),file=useRef(null),mounted=useRef(true),operation=useRef(false);
  useEffect(()=>{mounted.current=true;let cancelled=false;async function load(){try{
    const [document,months]=await Promise.all([supabase.from('labor_workbooks').select('snapshot,revision').eq('project_name',projectName).maybeSingle(),supabase.from('labor_workbook_months').select('month,closed_at').eq('project_name',projectName).order('month',{ascending:false})]);
    if(document.error)throw document.error;if(months.error)throw months.error;if(cancelled)return;
    let next=document.data?.snapshot||syncBasis(blankWorkbook(),initialSource.rows,initialSource.version);
    if(next.schema!==1)throw Error('지원하지 않는 노임 문서입니다.');
    stateRef.current=next;setState(next);setPersisted(Boolean(document.data));revision.current=document.data?.revision||0;setArchives(months.data||[]);
  }catch(e){if(!cancelled)setError(e.message);}}load();return()=>{cancelled=true;mounted.current=false;};},[projectName,initialSource]);
  useEffect(()=>{const warn=e=>{if(dirtyRef.current&&!approved.current){e.preventDefault();e.returnValue='';}};popup.addEventListener('beforeunload',warn);return()=>popup.removeEventListener('beforeunload',warn);},[popup]);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),3500);return()=>clearTimeout(t);},[toast]);
  const displayed=history||state, editable=canManage&&!history&&!busy;
  const monthList=displayed?[...new Set([...Object.keys(displayed.costs),displayed.month])].sort():[];
  const viewId=tab==='construction'?(sub||'construction:'+process):sub||tab;
  let view=null,viewError='';
  if(displayed&&tab!=='contract'){try{view=workbookView(displayed,viewId,monthList);}catch(e){viewError=e.message;}}
  const displayRows=view?.rows||[];
  const rows=tab==='construction'&&!sub&&building?displayRows.filter(r=>r.building===building):displayRows;
  const summary=displayed?constructionSummary(displayed,process):null;
  const teamSummary=displayed?[{id:'',name:'팀 미지정',color:'#64748b'},...displayed.teams.filter(t=>t.process===process)].map(t=>{const units=displayed.units.filter(u=>n(u.status?.[process])===2&&(u.teams?.[process]||'')===t.id);const pay=displayed.payments.filter(p=>p.process===process&&(p.team||'')===t.id).reduce((v,p)=>{try{return v+paymentResult(p).net;}catch{return v;}},0);return {...t,count:units.length,quantity:units.reduce((v,u)=>v+n(u.quantities?.[process]),0),pay};}):[];
  const dirtySet=value=>{dirtyRef.current=value;setDirty(value);};
  function edit(fn){if(!editable||!stateRef.current)return;try{const previous=stateRef.current,next=fn(clone(previous));setUndo(list=>[...list.slice(-19),previous]);setRedo([]);stateRef.current=next;setState(next);dirtySet(true);setError('');}catch(e){setError(e.message);}}
  function restore(which){const list=which==='undo'?undo:redo;if(!list.length||!editable)return;const previous=stateRef.current,next=list.at(-1);if(which==='undo'){setUndo(list.slice(0,-1));setRedo(r=>[...r,previous]);}else{setRedo(list.slice(0,-1));setUndo(r=>[...r,previous]);}stateRef.current=next;setState(next);dirtySet(true);}
  function patch(changes){edit(next=>{
    for(const change of changes){const {id,key,value}=change;
      if(viewId==='ledger'){next.ledger[id]={...next.ledger[id],[key]:value};}
      else if(viewId==='split'){next.split[id]={...next.split[id],[key]:value};}
      else if(viewId==='allocations'){const item=next.basis.find(r=>r.id===id),code=item['process_'+key.slice(-1)];next.allocations[id]={...next.allocations[id],[code]:value};}
      else if(viewId==='cost'){if(key==='label')next.costLabels[id]=value;else if(['initial','changed'].includes(key)){next.costPlan||={initial:{},changed:{}};next.costPlan[key][id]=value;}else next.costs[key]={...next.costs[key],[id]:value};}
      else if(viewId.startsWith('construction:')){const item=next.units.find(r=>r.id===id);const field=key==='team'?'teams':'status';item[field]={...item[field],[process]:value};if(key==='status'&&Number(value)!==2)item.teams={...item.teams,[process]:''};}
      else {const item=next[viewId].find(r=>r.id===id);if(viewId==='payroll'&&key.startsWith('day')){item.days=[...(item.days||[])];item.days[Number(key.slice(3))]=value;}else if(viewId==='units'&&key.startsWith('P'))item.quantities={...item.quantities,[key]:value};else item[key]=value;}
    }return next;
  });}
  function add(){edit(next=>{let row={id:uid()};if(viewId==='payroll')row={...row,workerId:'',process:'',rate:'',days:[]};if(viewId==='units')row={...row,building:'',floor:'',unit:'',type:'',quantities:{},status:{},teams:{}};if(viewId==='teams')row={...row,process,name:'',color:'#2563eb'};if(viewId==='payments')row={...row,process,team:'',name:'',quantity:'',amount:'',cut:1};next[viewId].push(row);return next;});}
  function remove(id){edit(next=>{
    if(viewId==='workers'&&next.payroll.some(r=>r.workerId===id))throw Error('일용명세서에 사용 중인 근로자입니다. 명세서 행을 먼저 삭제하세요.');
    if(viewId==='teams'&&(next.payments.some(r=>r.team===id)||next.units.some(u=>Object.values(u.teams||{}).includes(id))))throw Error('시공 또는 지급내역에 사용 중인 팀입니다. 배정을 먼저 해제하세요.');
    if(viewId==='units'&&Object.values(next.units.find(u=>u.id===id)?.status||{}).some(v=>n(v)!==0))throw Error('시공이 기록된 세대는 삭제할 수 없습니다.');
    next[viewId]=next[viewId].filter(r=>r.id!==id);return next;
  });}
  async function saveWorkspace(){
    if(!stateRef.current)throw Error('노임 문서를 아직 불러오지 못했습니다.');
    const snapshot=stateRef.current,issues=validateWorkbook(snapshot);if(issues.length)throw Error(issues.join('\n'));
    const {data,error:failure}=await supabase.rpc('save_labor_workbook_v1',{p_project:projectName,p_snapshot:snapshot,p_expected_revision:revision.current});if(failure)throw failure;
    revision.current=data.revision;setPersisted(true);if(stateRef.current===snapshot)dirtySet(false);return snapshot;
  }
  async function saveBoth(snapshot){if(dirtyRef.current)await saveWorkspace();return onSave(snapshot);}
  async function action(fn){if(operation.current)return;operation.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{operation.current=false;if(mounted.current)setBusy(false);}}
  async function saveAll(){if(editor.current?.dirty){const ok=await editor.current.save();if(!ok)throw Error('계약·실행내역 저장을 완료하지 못했습니다.');}else if(dirtyRef.current||revision.current===0)await saveWorkspace();setToast('노임 문서를 저장했습니다.');}
  function finish(){approved.current=true;dirtySet(false);onClose();}
  function requestClose(){if(editor.current?.dirty||dirtyRef.current)setTab('contract');editor.current?.close();}
  async function synchronize(){const latest=versions[0];if(!latest)throw Error('계약·실행내역을 먼저 시스템에 적용하세요.');const data=await onReadVersion(latest.id);edit(next=>syncBasis(next,data,latest.id));setToast('적용된 계약·실행내역을 노임 문서에 연결했습니다.');}
  async function loadHistory(month){if(!month){setHistory(null);setHistoryMonth('');return;}const {data,error:failure}=await supabase.from('labor_workbook_months').select('snapshot').eq('project_name',projectName).eq('month',month).single();if(failure)throw failure;setHistory(data.snapshot);setHistoryMonth(month);setSub('');}
  async function closeMonth(){await saveAll();const issues=validateWorkbook(stateRef.current,{closing:true});if(issues.length)throw Error(issues.join('\n'));const {data,error:failure}=await supabase.rpc('close_labor_workbook_month_v1',{p_project:projectName,p_expected_revision:revision.current,p_posting:costPosting(stateRef.current)});if(failure)throw failure;stateRef.current=data.snapshot;setState(data.snapshot);revision.current=data.revision;dirtySet(false);setUndo([]);setRedo([]);setArchives(list=>[{month:data.closed_month,closed_at:new Date().toISOString()},...list]);setClosePreview(false);setToast(data.closed_month+' 마감 완료 · '+data.snapshot.month+'월로 이월했습니다.');}
  async function upload(e){const selected=e.target.files?.[0];e.target.value='';if(!selected)return;await action(async()=>{const imported=await readLaborInput(selected,viewId);edit(next=>{if(viewId==='units'&&next.units.some(u=>Object.values(u.status||{}).some(v=>n(v)!==0)))throw Error('시공기록이 있어 물량을 교체할 수 없습니다. 물량DB에서 직접 수정하세요.');if(viewId==='workers'){const byId=new Map(next.workers.map(r=>[r.id,r]));for(const row of imported){const existing=next.workers.find(w=>w.residentId&&w.residentId===row.residentId);if(existing){row.id=existing.id;byId.set(row.id,{...existing,...row});}else byId.set(row.id,row);}next.workers=[...byId.values()];}else next.units=imported;return next;});});}
  function go(next){setTab(next);setSub('');setBuilding('');setError('');}
  const addable=['workers','payroll','expenses','adjustments','units','specialFloors','teams','payments'].includes(viewId);
  let totals='';if(displayed){try{if(tab==='ledger')totals='금회 '+money(sum(ledgerRows(displayed),'currentAmount'))+'원 · 누계 '+money(sum(ledgerRows(displayed),'cumulativeAmount'))+'원';if(tab==='payroll')totals='총 노임 '+money(sum(payrollRows(displayed),'gross'))+'원 · 수령액 '+money(sum(payrollRows(displayed),'net'))+'원';if(tab==='split'){const v=splitTotals(displayed);totals='노임 '+money(v.labor)+' + 경비 '+money(v.expenses)+' − 공제분 '+money(v.adjustments)+' = 지급합계 '+money(v.total)+'원';}}catch(e){totals=e.message;}}
  return <div className="lw-workspace" onKeyDownCapture={e=>{if(tab!=='contract'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(editable)action(saveAll);}}}>
    <nav className="lw-tabs" aria-label="노임 업무 시트">{TABS.map(([id,label])=><button key={id} className={tab===id?'active':''} disabled={id!=='contract'&&!state} onClick={()=>go(id)}>{label}</button>)}</nav>
    <div className="lw-contract" style={{display:tab==='contract'?'flex':'none'}}><LaborSheetEditor {...props} onSave={saveBoth} onClose={finish} additionalDirty={dirty} onDiscard={()=>dirtySet(false)} onController={value=>{editor.current=value;}}/></div>
    {tab!=='contract'&&displayed&&<section className="lw-main">
      <header className="sheet-title"><div className="sheet-title-content"><strong>내역서작성</strong><span>{projectName}</span><span>{displayed.month}{history?' · 마감본':''}</span></div><span>{dirty?'저장하지 않은 변경사항':'저장 문서'}</span></header>
      <div className="sheet-toolbar"><button disabled={!editable} onClick={()=>action(saveAll)}>문서 저장</button><button disabled={busy} onClick={()=>action(()=>downloadLaborWorkbook(displayed,projectName,popup.document))}>엑셀 다운로드</button><button disabled={!editable||!undo.length} onClick={()=>restore('undo')}>실행 취소</button><button disabled={!editable||!redo.length} onClick={()=>restore('redo')}>다시 실행</button>
        <span className="spacer"/><select aria-label="월마감 이력" disabled={busy} value={historyMonth} onChange={e=>action(()=>loadHistory(e.target.value))}><option value="">{state.month} 작성 중</option>{archives.map(a=><option key={a.month} value={a.month}>{a.month} 마감본</option>)}</select><button disabled={!editable} onClick={()=>setClosePreview(true)}>월마감</button><button disabled={busy} onClick={requestClose}>닫기</button>
      </div>
      {displayed.basisVersion!==versions[0]?.id&&!history&&<div className="lw-notice">시스템에 적용된 계약·실행내역과 연결 버전이 다릅니다. <button disabled={!editable} onClick={()=>action(synchronize)}>최신 계약·실행내역 연결</button></div>}
      {tab==='split'&&<div className="lw-subtabs">{[['','노임'],['expenses','경비'],['adjustments','공제분']].map(([id,label])=><button className={sub===id?'active':''} key={id} onClick={()=>setSub(id)}>{label}</button>)}</div>}
      {tab==='process'&&<div className="lw-subtabs"><button onClick={()=>setSub('')}>공종별집계</button><button onClick={()=>setSub('allocations')}>복합공종 노무비 배분</button><span>{processRows(displayed).some(r=>r.unallocated)?'배분되지 않은 복합공종은 집계에서 제외됩니다. 배분을 완료해 주세요.':''}</span></div>}
      {tab==='payroll'&&<div className="lw-subtabs"><button onClick={()=>setSettings(true)}>공제율·작성자 설정</button><span>공제액을 직접 입력하면 해당 금액을 사용합니다. 비우면 자동 계산합니다.</span></div>}
      {tab==='workers'&&<div className="lw-subtabs"><button disabled={busy} onClick={()=>action(()=>downloadLaborInput('workers',popup.document))}>근로자 양식 다운로드</button><button disabled={!editable} onClick={()=>file.current?.click()}>근로자 엑셀 업로드</button></div>}
      {tab==='construction'&&<><div className="lw-subtabs">{[['','시공현황'],['payments','노무지급 작성'],['teams','시공팀'],['units','물량DB'],['specialFloors','특수층']].map(([id,label])=><button key={id} className={sub===id?'active':''} onClick={()=>setSub(id)}>{label}</button>)}<span className="spacer"/>{sub==='payments'&&<span>시공팀 지급명세 · 일용명세서와 별도 관리</span>}{sub==='units'&&<><button disabled={busy} onClick={()=>action(()=>downloadLaborInput('units',popup.document))}>물량 양식</button><button disabled={!editable} onClick={()=>file.current?.click()}>물량 업로드</button></>}</div>
        {!sub&&<><div className="sheet-toolbar"><select aria-label="시공 공종" value={process} onChange={e=>{setProcess(e.target.value);setTeam('');}}>{PROCESS_OPTIONS.map(p=><option value={p.value} key={p.value}>{p.label}</option>)}</select><select aria-label="동 선택" value={building} onChange={e=>setBuilding(e.target.value)}><option value="">전체 동</option>{[...new Set(displayed.units.map(u=>u.building))].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true})).map(b=><option key={b}>{b}</option>)}</select><select aria-label="시공팀 선택" value={team} onChange={e=>setTeam(e.target.value)}><option value="">팀 미지정</option>{displayed.teams.filter(t=>t.process===process).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select><span>전체 {money(summary.total)} · 전월 {money(summary.previous)} · 금월 {money(summary.current)} · 잔여 {money(summary.remaining)}</span></div>
        <div className="lw-map">{rows.map(u=><button disabled={!editable||u.status===1} key={u.id} style={{background:u.status===1?'#e2e8f0':u.status===2?displayed.teams.find(t=>t.id===u.team)?.color||'#16a34a':'#fff',color:u.status===2?'white':'#334155'}} title={`${u.type||''} · ${u.quantity} · ${u.status===1?'전월시공':u.status===2?'금월시공':'미시공'}`} onClick={()=>edit(next=>{const unit=next.units.find(r=>r.id===u.id);unit.status={...unit.status,[process]:u.status===2?0:2};unit.teams={...unit.teams,[process]:u.status===2?'':team};return next;})}>{u.building}동 {u.unit}호</button>)}{!rows.length&&<span>물량DB에 동·호·공종별 물량을 입력하세요.</span>}</div>
        <div className="lw-team-summary">{teamSummary.map(t=><span key={t.id} style={{borderLeftColor:t.color}}><b>{t.name}</b> {t.count}세대 · 물량 {money(t.quantity)} · 지급 {money(t.pay)}원</span>)}</div>
        {!!displayed.specialFloors.length&&<div className="lw-special">{displayed.specialFloors.filter(s=>!building||s.building===building).map(s=><span key={s.id}>{s.building}동 {s.floor}층 · {s.label||s.type} {s.unit}</span>)}</div>}</>}
      </>}
      {(error||viewError)&&<div className="sheet-error" role="alert">{error||viewError}</div>}
      {view&&<LaborWorkbookGrid key={viewId+':'+historyMonth} id={viewId} columns={view.columns} rows={rows} editable={editable} onPatch={patch} onAdd={addable?add:null} onRemove={addable?remove:null} formats={displayed.formats} onFormat={(key,value)=>edit(next=>{next.formats[key]=value;return next;})} zoom={displayed.zoom} popup={popup} footer={totals}/>}
      <footer className="sheet-footer"><span>{history?'마감본 · 읽기 전용':view?.name}</span><label className="sheet-zoom">배율 <input type="range" min="50" max="150" step="10" disabled={!editable} value={displayed.zoom} onChange={e=>edit(next=>({...next,zoom:Number(e.target.value)}))}/>{displayed.zoom}%</label></footer>
      <input ref={file} hidden type="file" accept=".xlsx" onChange={upload}/>
    </section>}
    {error&&tab==='contract'&&<div className="lw-floating-error" role="alert">{error}</div>}
    {toast&&<div className="sheet-toast" role="status">{toast}</div>}
    {closePreview&&state&&<div className="sheet-dialog-backdrop"><div className="sheet-dialog lw-close-preview"><h3>{state.month} 월마감</h3><p>금회 기성 {money(sum(ledgerRows(state),'currentAmount'))}원<br/>노임분할표 지급합계 {money(splitTotals(state).total)}원</p><p>현재 월을 수정할 수 없는 마감본으로 보관하고, 누계기성과 시공현황을 다음 달로 이월합니다.</p>{validateWorkbook(state,{closing:true}).map(issue=><p className="lw-issue" key={issue}>{issue}</p>)}{error&&<p className="lw-issue">{error}</p>}<button className="primary" disabled={busy||validateWorkbook(state,{closing:true}).length>0} onClick={()=>action(closeMonth)}>마감 및 다음 달 이월</button><button disabled={busy} onClick={()=>setClosePreview(false)}>취소</button></div></div>}
    {settings&&displayed&&<div className="sheet-dialog-backdrop"><div className="sheet-dialog lw-rates"><h3>공제율·작성자 설정</h3><p>원본 엑셀의 계산값을 초기 기준으로 옮겼습니다. 적용할 요율을 직접 설정할 수 있습니다.</p>{!persisted&&!history&&<label>첫 작성월<input type="month" disabled={!editable} value={displayed.month} onChange={e=>{if(e.target.value)edit(next=>({...next,month:e.target.value}));}}/></label>}<label>작성자<input readOnly={!editable} value={displayed.author} onChange={e=>edit(next=>({...next,author:e.target.value}))}/></label><label>결재자<input readOnly={!editable} value={displayed.approver} onChange={e=>edit(next=>({...next,approver:e.target.value}))}/></label>{Object.keys(DEFAULT_RATES).map((k,i)=><label key={k}>{['일당 비과세 기준','소득세 계산율','소득세 최소액','주민세율','국민연금율','건강보험율','장기요양율','고용보험율','보험 적용 공수'][i]}<input type="number" step="any" min="0" disabled={!editable} value={displayed.rates[k]} onChange={e=>edit(next=>({...next,rates:{...next.rates,[k]:e.target.value}}))}/></label>)}<button onClick={()=>setSettings(false)}>닫기</button></div></div>}
  </div>;
}
