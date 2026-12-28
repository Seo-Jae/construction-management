import { confirmIn } from '../utils/erpFeedback.js';
import {createPortal,flushSync} from 'react-dom';
import {useWorksheetPageSettings} from './WorkbookPageLayout';
import {constructionGroups, constructionPaymentProcess, constructionAssignmentKey, constructionProcessGroups, withRequiredConstructionProcesses} from '../utils/laborConstructionLayout';
import ConstructionProcessPicker from './ConstructionProcessPicker';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {downloadConstructionRange} from '../utils/laborWorkbookExcel';
import {workbookSignatureLabel} from '../utils/laborWorkbook';
import {constructionPaymentUnits} from '../utils/laborConstructionPayments';
import {worksheetPageKey,worksheetPageViewport,worksheetPageScroll,worksheetTraversalKey} from '../utils/workbookNavigation';
import {formatSelectionNumber} from '../utils/workbookSelectionSummary';
import {formatLaborPaymentAmount,monthlyLaborPaymentMap,monthlyLaborPaymentTargets} from '../utils/laborPaymentReview';
import {getCellKey} from '../utils/buildingUnits';
import WorkbookConstructionPayments from './WorkbookConstructionPayments';
import WorkbookWarning from './WorkbookWarning';
import WorkbookToast from './WorkbookToast';
import {Fragment,useEffect,useEffectEvent,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
const EMPTY_ROWS=[];
const LABELS={previous:'전월시공',current:'금월시공',pending:'미시공',working:'작업중',undated:'완료일 미등록',future:'작성월 이후 완료',unconfigured:'시작월 미설정'};
const MAP_STATES=['previous','current','pending'];
const METRICS=[['all','전체물량'],['previous','전월누계'],['current','금월시공'],['remaining','잔여물량']];
const mapState=status=>status==='previous'||status==='current'?status:'pending';
const amount=value=>Number(value).toLocaleString('ko',{maximumFractionDigits:3});
const quantityLabel=metric=>metric.missing?'물량 확인 필요':amount(metric.quantity);
const householdLabel=count=>count.toLocaleString('ko-KR')+'세대';
const mapPointKey=({floor,left,right})=>[floor,left,right].join(':');

function withVisibleProcess(ordered,hidden,preferred){
  if(!ordered.length||ordered.some(name=>!hidden.includes(name)))return hidden;
  const retained=ordered.includes(preferred)?preferred:ordered[0];
  return hidden.filter(name=>name!==retained);
}

function ConstructionLegend(){
  return <div className="lw-map-legend" role="group" aria-label="시공상태 범례">
    <strong>범례</strong>
    {MAP_STATES.map(id=><span key={id}><i className={'lw-state-'+id} aria-hidden="true"/>{LABELS[id]}</span>)}
  </div>;
}

function ConstructionOverview({process,period,metrics,signatureLabel}){
  return <section className="lw-map-overview" aria-label="공정 물량 요약">
    <div className="lw-map-overview-heading">
      <h2 title={process}>{process||"공종별 시공현황"}</h2>
      <p>설정 연월 <time>{period}</time></p>
      <p>{signatureLabel}</p>
    </div>
    {process&&<>
      <dl>
        {metrics.map(metric=><div key={metric.kind} data-kind={metric.kind}>
          <dt>{metric.label}</dt>
          <dd className="lw-map-overview-amount">{quantityLabel(metric)}</dd>
          <dd className="lw-map-overview-count">
            {householdLabel(metric.count)}
            {metric.missing>0&&<span>미등록 {householdLabel(metric.missing)}</span>}
          </dd>
        </div>)}
      </dl>
    </>}
  </section>;
}
const buildingLabel=building=>building.replace(/동$/,"")+"동";

function ConstructionBuildingPicker({popup,buildings,chosen,disabled,onChange}){
  const details=useRef(null);
  const count=chosen.size;
  const label=count>1?count+"개 동":count===1?buildingLabel(chosen.values().next().value):"전체 동";
  useEffect(()=>{
    function closeOnOutsideClick(event){
      const picker=details.current;
      if(picker?.open&&!picker.contains(event.target))picker.open=false;
    }
    popup.document.addEventListener("pointerdown",closeOnOutsideClick);
    return ()=>popup.document.removeEventListener("pointerdown",closeOnOutsideClick);
  },[popup]);
  function toggle(building){
    const next=new Set(chosen);
    if(next.has(building))next.delete(building);
    else next.add(building);
    onChange(next);
  }
  return <details ref={details} className="lw-map-building-picker" onKeyDown={event=>{
    if(event.key!=="Escape")return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.open=false;
    event.currentTarget.querySelector("summary").focus();
  }}>
    <summary aria-label={"시공현황 동 선택 · "+label} aria-disabled={disabled||undefined}
      onClick={event=>{if(disabled)event.preventDefault();}}>{label}</summary>
    <div className="lw-map-building-menu" role="group" aria-label="표시할 동">
      <button type="button" aria-pressed={!count} onClick={()=>{if(count)onChange(new Set());}}>전체 동</button>
      {buildings.length?<div className="lw-map-building-options">
        {buildings.map(building=><label key={building}>
          <input type="checkbox" checked={chosen.has(building)} onChange={()=>toggle(building)}/>
          <span>{buildingLabel(building)}</span>
        </label>)}
      </div>:<p>표시할 동이 없습니다.</p>}
    </div>
  </details>;
}

function summarizeQuantities(cells){
  const units=new Map();
  let missing=0;
  for(const {unit} of cells){
    if(unit.quantity==null){missing++;continue;}
    const label=unit.measurementUnit||'';
    const totals=units.get(label)??{quantity:0,count:0};
    totals.quantity+=Number(unit.quantity);
    totals.count++;
    units.set(label,totals);
  }
  return {count:cells.length,missing,units};
}
function rangeBetween(origin,point){
  return {top:Math.max(origin.floor,point.floor),bottom:Math.min(origin.floor,point.floor),
    left:Math.min(origin.left,point.left),right:Math.max(origin.right,point.right)};
}
function inQuantityRange(range,floor,left,right){
  return range&&floor>=range.bottom&&floor<=range.top&&right>=range.left&&left<=range.right;
}
function outlineOccupancy(floors) {
  return floors.map(([,cells])=>{
    const lines=new Set([0]); // The floor label occupies column zero.
    for(const cell of cells) {
      if(cell.record||cell.type==='piloti') {
        for(let line=cell.visualStart;line<=cell.visualEnd;line++)lines.add(line);
      }
    }
    return lines;
  });
}

function mapOutlineEdges(occupancy,row,start,end){
  const top=[],bottom=[];
  for(let line=start;line<=end;line++){
    if(!occupancy[row-1]?.has(line))top.push(line-start);
    if(occupancy[row+1]&&!occupancy[row+1].has(line))bottom.push(line-start);
  }
  return {top,bottom,left:!occupancy[row].has(start-1),right:!occupancy[row].has(end+1)};
}

function MapOutline({occupancy,row,start,end}) {
  const width=end-start+1;
  const {top,bottom,left,right}=mapOutlineEdges(occupancy,row,start,end);
  const segments=[];
  if(left)segments.push('M0 0V1');
  if(right)segments.push('M'+width+' 0V1');
  for(const x of top)segments.push('M'+x+' 0h1');
  for(const x of bottom)segments.push('M'+x+' 1h1');
  return segments.length>0&&<svg aria-hidden="true" className="lw-map-outline" viewBox={'0 0 '+width+' 1'} preserveAspectRatio="none">
    <path d={segments.join(' ')} vectorEffect="non-scaling-stroke"/>
  </svg>;
}

export default function LaborConstructionSheet({projectName,buildingConfigs,month,author,history,source,sourceReady,loadSource,popup,zoom,teams,assignments,assignmentMonths,payments,editable,documentDirty,onAssign,onCancelAssignments,onApplyPayments,onCancelPayments,onOpenPaymentLedger,onManageTeams,onProcessChange,processPreferences,processLinks,canConnectProcess,selectionTarget,pendingPayment,onOpenQuantitySheet,onOpenPaymentSheet,paymentHistory,onOpenArchivedPaymentSheet,monthlyPayments=EMPTY_ROWS,monthlyRosterTarget,onPrintAvailable,onOpenBuildingSetup}){
  const [printing,setPrinting]=useState(false);
  const needsBuildingSetup=!history&&Object.keys(buildingConfigs).length===0;
  const viewport=useRef(null),sheetRoot=useRef(null),printContent=useRef(null);
  const page=useWorksheetPageSettings({sheet:'construction-map',popup,viewport,root:sheetRoot,
    storageKey:'labor-page:'+projectName+':construction-map',printing,fitContent:printContent});
  useEffect(()=>{
    const before=()=>{if(viewport.current?.getClientRects().length)flushSync(()=>setPrinting(true));};
    const after=()=>setPrinting(false);
    popup.addEventListener('beforeprint',before);popup.addEventListener('afterprint',after);
    return ()=>{popup.removeEventListener('beforeprint',before);popup.removeEventListener('afterprint',after);};
  },[popup]);
  const [quantityRange,setQuantityRange]=useState(null);
  const detailPanelId=useId();
  const [paymentRequest,setPaymentRequest]=useState(null),[paymentCollapsed,setPaymentCollapsed]=useState(false);
  const [paymentFocus,setPaymentFocus]=useState(null);
  const [monthlyRosterMonth,setMonthlyRosterMonth]=useState(null);
  const showMonthlyRoster=!printing&&Boolean(month)&&monthlyRosterMonth===month;
  const [monthlyFilter,setMonthlyFilter]=useState(null);
  const monthlyReview=!printing&&monthlyFilter?.month===month?monthlyFilter:null;
  const monthlyPaymentTotal=monthlyPayments.reduce((total,group)=>total+group.total,0);
  const [paymentReset,setPaymentReset]=useState(0);
  const paymentSelectionRequest=paymentRequest?.month===month?paymentRequest:null;
  const [savingRange,setSavingRange]=useState(false),[rangeError,setRangeError]=useState('');
  const quantityDrag=useRef(null),suppressUnitClick=useRef(false);
  const [rawSource,setData]=useState(source||null),[error,setError]=useState(''),[busy,setBusy]=useState(!history&&!sourceReady),[refresh,setRefresh]=useState(0),[selected,setSelected]=useState(null);
  const loadedData=useRef(rawSource);
  const {links,status:linkStatus,connect,retry:retryLinks}=processLinks;
  const data=useMemo(()=>withRequiredConstructionProcesses(rawSource,links),[rawSource,links]);
  const [picked,setPicked]=useState(new Set()),[batchTeam,setBatchTeam]=useState('');
  const [menuOpen,setMenuOpen]=useState(false);
  const processMenu=useRef(null);
  useEffect(()=>{
    if(!menuOpen)return;
    function outside(event){if(!processMenu.current?.contains(event.target))setMenuOpen(false);}
    popup.document.addEventListener('pointerdown',outside,true);
    return ()=>popup.document.removeEventListener('pointerdown',outside,true);
  },[menuOpen,popup]);
  const {preferences,change:setPreferences,retry:retryPreferences,status:preferenceStatus}=processPreferences;
  const preferencesLoading=preferenceStatus==='loading';
  const [orderTarget,setOrderTarget]=useState('');
  const anchor=useRef(null);
  function clearMapSelection(){
    viewport.current?.querySelector('table')?.focus({preventScroll:true});
    resetBatch();
  }
  function clickMapBackground(event){
    if(monthlyReview)return;
    if(suppressUnitClick.current&&event.detail){
      suppressUnitClick.current=false;
      return;
    }
    if(!event.target.matches('.lw-construction-scroll, .lw-construction-grid, .lw-map-empty'))return;
    cancelMapEdits();
  }
  function cancelMapEdits(includeSingle=false){
    if(monthlyReview){setMonthlyFilter(null);return true;}
    const cancelled=editable&&onCancelAssignments({includeSingle});
    if(!cancelled&&!selected&&!quantityRange&&!paymentSelectionRequest&&!pendingPayment.current&&!paymentFocus)return false;
    clearMapSelection();
    setPaymentRequest(null);
    setPaymentReset(value=>value+1);
    return true;
  }
  function resetBatch(){
    setPicked(new Set());
    anchor.current=null;
    setBatchTeam('');
    setSelected(null);
    setQuantityRange(null);
    setPaymentFocus(null);
  }
  useEffect(()=>{
    let cancelled=false;
    function showSource(next){
      if(loadedData.current===next)return;
      loadedData.current=next;
      resetBatch();
      setData(next);
    }
    setError('');
    if(history){showSource(source||null);setBusy(false);return;}
    if(sourceReady&&refresh===0){showSource(source);setBusy(false);return;}
    if(loadedData.current?.month!==month)showSource(source?.month===month?source:null);
    setBusy(true);
    loadSource().then(result=>{
      if(cancelled)return;
      showSource(result);
    }).catch(error=>{
      if(!cancelled)setError('시공현황을 불러오지 못했습니다: '+error.message);
    }).finally(()=>{if(!cancelled)setBusy(false);});
    return()=>{cancelled=true;};
  },[projectName,buildingConfigs,month,history,source,sourceReady,refresh]);
  function retrySource(){
    if(history)return;
    resetBatch();
    loadSource(true).catch(()=>{});
    setRefresh(value=>value+1);
  }
  function showUnit(unit,batch=false){
    setBatchTeam('');
    setSelected({unit,batch});
  }
  const dismissMapEdits=useEffectEvent(event=>{
    if(event.key!=='Escape'||event.repeat||event.isComposing||event.defaultPrevented||
      event.target?.closest?.('dialog[open],.lw-construction-payments,.lw-construction-topbar'))return;
    if(monthlyReview){setMonthlyFilter(null);event.preventDefault();return;}
    if(cancelMapEdits(true))event.preventDefault();
  });
  useEffect(()=>{
    const dismiss=event=>dismissMapEdits(event);
    popup.addEventListener('keydown',dismiss);
    return ()=>popup.removeEventListener('keydown',dismiss);
  },[popup]);
  const ordered=useMemo(()=>{
    const available=data?.processes||[];
    const saved=Array.isArray(preferences.order)?preferences.order.filter(name=>available.includes(name)):[];
    return [...new Set([...saved,...available])];
  },[data,preferences.order]);
  const preferredProcess=preferences.activeProcess;
  const hidden=useMemo(()=>withVisibleProcess(ordered,preferences.hidden,preferredProcess),[ordered,preferences.hidden,preferredProcess]);
  const visibleProcesses=ordered.filter(name=>!hidden.includes(name));
  const lastVisibleProcess=visibleProcesses.length===1?visibleProcesses[0]:null;
  const actual=preferencesLoading?'':visibleProcesses.includes(preferredProcess)?preferredProcess:visibleProcesses[0]||'';
  const paymentReady=linkStatus==='ready';
  const paymentProcess=constructionPaymentProcess(actual,links);
  const processGroups=useMemo(()=>constructionProcessGroups(ordered,links),[ordered,links]);
  useEffect(()=>{onProcessChange?.(paymentProcess);},[onProcessChange,paymentProcess]);
  async function resetProcessSelection(){
    if(pendingPayment.current&&!await confirmIn(popup, '아직 반영하지 않은 노무지급 입력을 버리시겠습니까?'))return false;
    resetBatch();
    setPaymentRequest(null);
    setPaymentReset(value=>value+1);
    return true;
  }
  async function toggleProcess(name){
    if(name===lastVisibleProcess||name===actual&&!await resetProcessSelection())return;
    setPreferences(current=>{
      const previous=withVisibleProcess(ordered,current.hidden,current.activeProcess);
      const hidden=previous.includes(name)?previous.filter(item=>item!==name):[...previous,name];
      const activeProcess=actual&&!hidden.includes(actual)?actual:ordered.find(item=>!hidden.includes(item));
      return activeProcess?{...current,hidden,activeProcess}:current;
    });
  }
  function moveProcess(name,neighbor){
    const index=ordered.indexOf(name),next=ordered.indexOf(neighbor);
    if(index<0||next<0)return;
    const order=[...ordered];
    [order[index],order[next]]=[order[next],order[index]];
    setPreferences(current=>({...current,order}));
  }
  async function showProcess(name){
    if(name!==actual&&!await resetProcessSelection())return false;
    setMonthlyFilter(null);
    setPreferences(current=>({...current,activeProcess:name,
      hidden:withVisibleProcess(ordered,current.hidden,current.activeProcess).filter(item=>item!==name)}));
    setOrderTarget(name);
    setMenuOpen(false);
    return true;
  }
  const teamOptions=teams.filter(team=>team.process===paymentProcess&&team.name?.trim());
  const teamsById=useMemo(()=>new Map(teams.map(team=>[team.id,team])),[teams]);
  const assigned=selected?assignments?.[constructionAssignmentKey(selected.unit,actual)]||'':'';
  const selectedStatus=selected&&mapState(selected.unit.status);
  const selectedQuantity=selected&&(selected.unit.quantity==null?'미등록':amount(selected.unit.quantity)+' '+selected.unit.measurementUnit);
  const rows=data?.rowsByProcess?.[actual]||EMPTY_ROWS;
  const buildings=useMemo(()=>[...new Set((data?.rowsByProcess?.[ordered[0]]||EMPTY_ROWS).map(r=>r.building))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})),[data,ordered]);
  const chosenBuildings=useMemo(()=>{
    const stored=new Set(preferences.buildings);
    return new Set(buildings.filter(building=>stored.has(building)));
  },[buildings,preferences.buildings]);
  const monthlyMap=useMemo(()=>monthlyReview?monthlyLaborPaymentMap(data?.rowsByProcess,actual,
    monthlyLaborPaymentTargets(monthlyPayments,monthlyReview)):null,[data,actual,monthlyPayments,monthlyReview]);
  const activePayment=paymentFocus?.month===month&&paymentFocus?.process===actual?paymentFocus:null;
  const inspectedBuildings=useMemo(()=>activePayment?new Set(rows
    .filter(unit=>activePayment.keys.has(constructionAssignmentKey(unit,actual)))
    .map(unit=>unit.building)):null,[activePayment,rows,actual]);
  const displayedBuildings=monthlyMap?.buildings??(inspectedBuildings?.size?inspectedBuildings:chosenBuildings);
  const inspectedKeys=printing||monthlyMap?null:activePayment?.keys;
  function inspectMonthlyRoster(filter){
    const alreadySelected=filter&&monthlyReview?.process===filter.process&&monthlyReview.teamKey===filter.teamKey;
    setMonthlyFilter(filter&&!alreadySelected?{...filter,month}:null);
    if(filter&&!alreadySelected)setPaymentFocus(null);
  }
  function leaveMonthlyRoster(){
    setMonthlyRosterMonth(null);
    setMonthlyFilter(null);
  }
  function toggleMonthlyRoster(){
    if(showMonthlyRoster){
      leaveMonthlyRoster();
      if(activePayment)preserveMapSelection();
      setPaymentFocus(null);
      return;
    }
    setMonthlyRosterMonth(month);
    setPaymentCollapsed(false);
  }
  function preserveMapSelection(){
    anchor.current=null;
    if(!quantityRange)return;
    setPicked(new Set(selectedCells.map(({unit})=>unit.id)));
    setQuantityRange(null);
  }
  async function inspectPayment(line){
    if(line)setMonthlyFilter(null);
    if(!line){
      if(activePayment)preserveMapSelection();
      setPaymentFocus(null);
      return;
    }
    const keys=new Set(line.keys);
    const process=[actual,...line.processes.filter(name=>name!==actual)].find(name=>
      data?.rowsByProcess?.[name]?.some(unit=>keys.has(constructionAssignmentKey(unit,name))));
    if(!process){
      setPaymentFocus(null);
      return;
    }
    if(process!==actual){if(!await showProcess(process))return;}
    else preserveMapSelection();
    setPaymentFocus({month,process,keys});
  }
  const shown=useMemo(()=>monthlyMap?.shown??(displayedBuildings.size?rows.filter(row=>displayedBuildings.has(row.building)):rows),
    [rows,displayedBuildings,monthlyMap]);
  const groups=useMemo(()=>{
    let start=0;
    return constructionGroups(shown,buildingConfigs).map(group=>{
      const positioned={...group,start,occupancy:outlineOccupancy(group.floors)};
      start+=group.max+2;
      return positioned;
    });
  },[shown,buildingConfigs]);
  useLayoutEffect(()=>{
    const view=viewport.current;
    if(!view||!inspectedKeys&&!monthlyMap)return;
    const bounds=view.getBoundingClientRect();
    const matches=Array.from(view.querySelectorAll('[data-payment-match]'),button=>button.getBoundingClientRect());
    if(!matches.length||matches.some(rect=>rect.right>bounds.left&&rect.left<bounds.left+view.clientWidth&&
      rect.bottom>bounds.top&&rect.top<bounds.top+view.clientHeight))return;
    const first=matches[0];
    view.scrollLeft=worksheetPageScroll(view.scrollLeft,0,first.left-bounds.left+view.scrollLeft,
      first.right-bounds.left+view.scrollLeft,view.clientWidth,0);
    view.scrollTop=worksheetPageScroll(view.scrollTop,0,first.top-bounds.top+view.scrollTop,
      first.bottom-bounds.top+view.scrollTop,view.clientHeight,0);
  },[inspectedKeys,monthlyMap,groups]);
  const printAvailable=!busy&&groups.length>0&&data?.month===month;
  useEffect(()=>{onPrintAvailable?.(printAvailable);},[onPrintAvailable,printAvailable]);
  const mapCells=useMemo(()=>groups.flatMap(group=>group.floors.flatMap(([floor,cells],row)=>
    cells.filter(cell=>cell.record).map(cell=>({
      unit:cell.record,floor,left:group.start+cell.visualStart,right:group.start+cell.visualEnd,
      edges:mapOutlineEdges(group.occupancy,row,cell.visualStart,cell.visualEnd),
    }))
  )),[groups]);
  const selectable=editable&&paymentReady&&!busy&&!error&&!monthlyReview&&Boolean(paymentProcess);
  function unitPoint(target){
    const point=target?.closest('[data-map-point]')?.dataset.mapPoint;
    if(!point)return null;
    const [floor,left,right]=point.split(':').map(Number);
    return {floor,left,right};
  }
  function selectMapDestination(event,target,origin){
    event.preventDefault();event.stopPropagation();
    setPicked(new Set());
    setQuantityRange(event.shiftKey?rangeBetween(origin,target):null);
    anchor.current=event.shiftKey?origin:target;
    showUnit(target.unit,event.shiftKey);
  }
  function moveToMapPage(event,key){
    const view=viewport.current,table=event.currentTarget;
    const cursor=unitPoint(event.target)??mapCells.find(cell=>cell.unit.id===selected?.unit.id)??mapCells[0];
    const buttons=new Map(Array.from(table.querySelectorAll('[data-map-point]'),button=>[button.dataset.mapPoint,button]));
    const current=buttons.get(mapPointKey(cursor));
    if(!current)return;
    const {horizontal,direction}=key;
    const metrics=worksheetPageViewport(view,table);
    const scroll=horizontal?'scrollLeft':'scrollTop',side=horizontal?'left':'top',end=horizontal?'right':'bottom';
    const distance=horizontal?metrics.width:metrics.height;
    const candidates=mapCells.filter(cell=>(horizontal?cell.left-cursor.left:cursor.floor-cell.floor)*direction>0);
    const aligned=candidates.filter(cell=>horizontal?cell.floor===cursor.floor:cell.left<=cursor.right&&cell.right>=cursor.left);
    const position=current.getBoundingClientRect();
    const aim=(position[side]+position[end])/2+distance*direction;
    let next=null,best=Infinity;
    for(const cell of aligned.length?aligned:candidates){
      const button=buttons.get(mapPointKey(cell));
      if(!button)continue;
      const rect=button.getBoundingClientRect();
      const cross=horizontal?Math.abs(rect.top-position.top):Math.abs(rect.left-position.left);
      const difference=Math.abs((rect[side]+rect[end])/2-aim)+cross;
      if(difference<best){best=difference;next={cell,button,rect};}
    }
    if(!next){
      event.preventDefault();event.stopPropagation();
      view[scroll]+=distance*direction;
      return;
    }
    selectMapDestination(event,next.cell,anchor.current??cursor);
    next.button.focus({preventScroll:true});
    const start=view.getBoundingClientRect()[side],previous=view[scroll];
    view[scroll]=worksheetPageScroll(previous,next.rect[side]-position[side],
      next.rect[side]-start+previous,next.rect[end]-start+previous,
      horizontal?view.clientWidth:view.clientHeight,horizontal?metrics.left:metrics.top);
  }
  function navigateMap(event){
    if(!mapCells.length||printing||monthlyReview)return;
    const command=event.ctrlKey||event.metaKey;
    if(command&&!event.altKey&&!event.shiftKey&&!event.isComposing&&event.key.toLowerCase()==='p'){
      event.preventDefault();event.stopPropagation();
      if(printAvailable&&!event.repeat)popup.print();
      return;
    }
    const traversal=worksheetTraversalKey(event);
    if(traversal&&batchCells.length>1){
      const ordered=Array.from(batchCells).sort((a,b)=>traversal.across
        ?b.floor-a.floor||a.left-b.left:a.left-b.left||b.floor-a.floor);
      const cursor=unitPoint(event.target)??anchor.current;
      const index=cursor?ordered.findIndex(cell=>cell.floor===cursor.floor&&cell.left===cursor.left):-1;
      const {direction}=traversal;
      const target=ordered[(index<0?(direction>0?0:ordered.length-1):index+direction+ordered.length)%ordered.length];
      event.preventDefault();event.stopPropagation();
      setSelected({unit:target.unit,batch:true});
      focusMapUnit(target);
      return;
    }
    const pageKey=worksheetPageKey(event);
    if(pageKey){moveToMapPage(event,pageKey);return;}
    if(event.altKey||event.isComposing||(event.key!=='Home'&&!(command&&event.key==='End')))return;
    const cursor=unitPoint(event.target)??mapCells.find(cell=>cell.unit.id===selected?.unit.id)??mapCells[0];
    const candidates=command?mapCells:mapCells.filter(cell=>cell.floor===cursor.floor);
    const first=event.key==='Home';
    const edge=(first,limit,cell)=>{
      const order=limit.floor-cell.floor||cell.left-limit.left;
      return first?order<0:order>0;
    };
    const firstUnit=candidates.reduce((limit,cell)=>edge(true,limit,cell)?cell:limit);
    const target=first?firstUnit:candidates.reduce((limit,cell)=>edge(false,limit,cell)?cell:limit);
    const origin=anchor.current??cursor;
    selectMapDestination(event,target,origin);
    focusMapUnit(target);
  }
  function focusMapUnit(target){
    const view=viewport.current,button=view?.querySelector('[data-map-point="'+mapPointKey(target)+'"]');
    if(button){
      button.focus({preventScroll:true});
      const bounds=view.getBoundingClientRect(),cell=button.getBoundingClientRect();
      if(cell.left<bounds.left)view.scrollLeft+=cell.left-bounds.left;
      else if(cell.right>bounds.right)view.scrollLeft+=cell.right-bounds.right;
      if(cell.top<bounds.top)view.scrollTop+=cell.top-bounds.top;
      else if(cell.bottom>bounds.bottom)view.scrollTop+=cell.bottom-bounds.bottom;
    }
  }
  function startQuantityRange(event){
    if(monthlyReview||event.button!==0||event.pointerType==='touch'||event.shiftKey)return;
    const origin=unitPoint(event.target);
    if(!origin)return;
    const combined=event.ctrlKey||event.metaKey;
    const before=combined?selectedUnitIds():null;
    const first=combined&&mapCells.find(cell=>cell.floor===origin.floor&&cell.left===origin.left);
    quantityDrag.current={id:event.pointerId,x:event.clientX,y:event.clientY,origin,moved:false,
      before,remove:first&&before.has(first.unit.id),previous:{picked,range:quantityRange,selected}};
  }
  function updateDraggedRange(drag,range){
    const cells=mapCells.filter(cell=>inQuantityRange(range,cell.floor,cell.left,cell.right));
    if(!drag.before){setQuantityRange(range);return cells;}
    const next=new Set(drag.before);
    for(const {unit} of cells){
      if(drag.remove)next.delete(unit.id);
      else next.add(unit.id);
    }
    setQuantityRange(null);
    setPicked(next);
    return mapCells.filter(cell=>next.has(cell.unit.id));
  }
  function moveQuantityRange(event){
    const drag=quantityDrag.current;
    if(!drag||drag.id!==event.pointerId)return;
    if(!(event.buttons&1)){cancelQuantityRange(event);return;}
    if(!drag.moved){
      if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
      drag.moved=true;suppressUnitClick.current=true;
      setRangeError('');setSelected(null);
      if(!drag.before)setPicked(new Set());
      event.currentTarget.focus({preventScroll:true});
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const point=unitPoint(popup.document.elementFromPoint(event.clientX,event.clientY));
    if(point||!drag.range){
      drag.range=rangeBetween(drag.origin,point||drag.origin);
      updateDraggedRange(drag,drag.range);
    }
  }
  function endQuantityRange(event){
    const drag=quantityDrag.current;
    if(drag?.id!==event.pointerId)return;
    quantityDrag.current=null;
    if(!drag.moved)return;
    const point=unitPoint(popup.document.elementFromPoint(event.clientX,event.clientY));
    const range=point?rangeBetween(drag.origin,point):drag.range;
    const cells=updateDraggedRange(drag,range);
    const cell=cells.find(cell=>point&&cell.floor===point.floor&&cell.left===point.left)||cells[0];
    anchor.current=drag.origin;
    if(cell)showUnit(cell.unit,true);
    else setSelected(null);
  }
  function cancelQuantityRange(event){
    if(quantityDrag.current?.id!==event.pointerId)return;
    if(quantityDrag.current.moved){
      const {picked,range,selected}=quantityDrag.current.previous;
      setPicked(picked);setQuantityRange(range);setSelected(selected);
    }
    quantityDrag.current=null;
  }
  const selectedCells=useMemo(()=>picked.size?mapCells.filter(cell=>picked.has(cell.unit.id)):
    quantityRange?mapCells.filter(cell=>inQuantityRange(quantityRange,cell.floor,cell.left,cell.right)):EMPTY_ROWS,[mapCells,picked,quantityRange]);
  const batchCells=selectedCells;
  function selectedUnitIds(){
    return new Set(batchCells.length?batchCells.map(({unit})=>unit.id):selected&&!selected.batch?[selected.unit.id]:[]);
  }
  const monthPaymentUnits=useMemo(()=>constructionPaymentUnits(data,links),[data,links]);
  const printPaymentKeys=useMemo(()=>printing?new Set(monthPaymentUnits
    .filter(entry=>entry.process===actual&&(!displayedBuildings.size||displayedBuildings.has(entry.unit.building)))
    .map(entry=>entry.key)):null,[printing,monthPaymentUnits,actual,displayedBuildings]);
  const selectedPaymentKeys=useMemo(()=>{
    if(!selected)return new Set();
    const units=!selected.batch?[selected.unit]:
      picked.size?rows.filter(unit=>picked.has(unit.id)):batchCells.map(cell=>cell.unit);
    return new Set(units.map(unit=>constructionAssignmentKey(unit,actual)));
  },[selected,picked,rows,batchCells,actual]);
  const paidKeys=paymentHistory.paidKeys;
  const paymentSelection=useMemo(()=>new Set([...selectedPaymentKeys].filter(key=>!paidKeys.has(key))),[selectedPaymentKeys,paidKeys]);
  const excludedCount=selectedPaymentKeys.size-paymentSelection.size;
  const selectedHistory=selected&&!selected.batch
    ?paymentHistory.byKey.get(constructionAssignmentKey(selected.unit,actual))??EMPTY_ROWS:EMPTY_ROWS;
  const singleEligible=selectable&&!excludedCount;
  const batchEligible=selectable&&paymentSelection.size>0;
  function openSelectedPayments(expandDetails=false){
    if(!paymentSelection.size)return;
    leaveMonthlyRoster();
    setPaymentRequest({month,expandDetails,keys:paymentSelection});
    setPaymentCollapsed(false);
    if(expandDetails)setPaymentFocus(null);
  }
  function cancelPayments(request){
    const keys=new Set(onCancelPayments(request));
    const units=rows.filter(unit=>keys.has(constructionAssignmentKey(unit,actual)));
    if(!units.length){inspectPayment(null);return;}
    const batch=units.length>1;
    setBatchTeam('');
    anchor.current=null;
    setQuantityRange(null);
    setPicked(new Set(batch?units.map(unit=>unit.id):[]));
    setSelected({unit:units[0],batch});
    setPaymentFocus({month,process:actual,keys});
    setPaymentRequest({month,keys,expandDetails:true});
  }
  function readQuantityGrid(table){
    const bounds=quantityRange??selectedCells.reduce((range,cell)=>({
      top:Math.max(range.top,cell.floor),bottom:Math.min(range.bottom,cell.floor),
      left:Math.min(range.left,cell.left),right:Math.max(range.right,cell.right),
    }),{top:-Infinity,bottom:Infinity,left:Infinity,right:-Infinity});
    const {top,bottom,left,right}=bounds;
    const zoom=table.currentCSSZoom||table.getBoundingClientRect().width/table.offsetWidth||1;
    const measure=(element,axis)=>Math.round(element.getBoundingClientRect()[axis]/zoom);
    const columns=Array.from(table.querySelectorAll(':scope > colgroup > col')).slice(left+1,right+2)
      .map(column=>measure(column,'width'));
    const floors=new Map(Array.from(table.querySelectorAll('[data-map-floor]'),row=>[Number(row.dataset.mapFloor),row]));
    const rowHeights=Array.from({length:top-bottom+1},(_,i)=>measure(floors.get(top-i),'height'));
    const buttons=new Map(Array.from(table.querySelectorAll('[data-map-point][data-quantity-selected]'),
      button=>[button.dataset.mapPoint,button]));
    const hex=(color,fallback)=>{
      const rgb=color?.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
      return rgb?'#'+rgb.slice(1).map(part=>Number(part).toString(16).padStart(2,'0')).join(''):fallback;
    };
    const cells=selectedCells.map(({unit,floor,left:column,right:end,edges})=>{
      const r=top-floor,c=Math.max(left,column)-left;
      const span=Math.min(right,end)-Math.max(left,column)+1;
      const number=unit.quantity==null?NaN:Number(unit.quantity);
      const button=buttons.get([floor,column,end].join(':'));
      const td=button?.closest('td'),outline=td?.querySelector('.lw-map-outline');
      const fill=hex(button&&popup.getComputedStyle(button).backgroundColor,'#ffffff');
      const line=hex(td&&popup.getComputedStyle(td).borderRightColor,'#c9cfd4');
      const rim=hex(outline&&popup.getComputedStyle(outline).stroke,'#596775');
      const strong={top:edges.top.length>0,bottom:edges.bottom.length>0,
        left:edges.left&&left<=column,right:edges.right&&right>=end};
      return {r,c,span,value:Number.isFinite(number)?number:null,fill,line,rim,strong};
    });
    return {columns,rowHeights,cells};
  }
  function copyQuantityRange(event){
    if(!selectedCells.length)return;
    const {columns,rowHeights,cells}=readQuantityGrid(event.currentTarget);
    const values=rowHeights.map(()=>columns.map(()=>''));
    const points=pixels=>Number((pixels*.75).toFixed(2))+'pt';
    const size=(width,height)=>'width:'+points(width)+';height:'+points(height)+';';
    const htmlRows=rowHeights.map(height=>columns.map(width=>'<td style="'+size(width,height)+'"></td>'));
    for(const {r,c,span,value,fill,line,rim,strong} of cells){
      const text=value===null?'':String(value);
      values[r][c]=text;
      const border=edge=>strong[edge]?'2.25pt solid '+rim:'.75pt solid '+line;
      const width=columns.slice(c,c+span).reduce((sum,column)=>sum+column,0);
      const style=size(width,rowHeights[r])+'background-color:'+fill+';text-align:center;mso-number-format:General;'+
        ['top','bottom','left','right'].map(edge=>'border-'+edge+':'+border(edge)+';').join('');
      const attrs=(span>1?' colspan="'+span+'"':'')+(value!==null?' x:num="'+text+'"':'');
      htmlRows[r][c]='<td'+attrs+' bgcolor="'+fill+'" style="'+style+'">'+text+'</td>';
      htmlRows[r].fill('',c+1,c+span);
    }
    event.preventDefault();
    event.clipboardData.setData('text/plain',values.map(row=>row.join('\t')).join('\r\n'));
    const cols=columns.map(width=>'<col style="width:'+points(width)+'">').join('');
    const rows=htmlRows.map((row,i)=>'<tr style="height:'+points(rowHeights[i])+'">'+row.join('')+'</tr>').join('');
    const html='<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body>'+
      '<table style="border-collapse:collapse"><colgroup>'+cols+'</colgroup>'+rows+'</table></body></html>';
    event.clipboardData.setData('text/html',html);
  }
  async function saveQuantityRange(){
    const table=viewport.current?.querySelector('table');
    if(!table||!selectedCells.length||savingRange)return;
    setRangeError('');setSavingRange(true);
    try{
      await downloadConstructionRange(readQuantityGrid(table),actual,popup.document);
    }catch{
      setRangeError('선택 범위를 저장하지 못했습니다. 다시 시도해 주세요.');
    }finally{
      setSavingRange(false);
    }
  }
  const quantitySummary=selectedCells.length?summarizeQuantities(selectedCells):null;
  const batchSummary=selected?.batch&&quantitySummary;
  function selectUnit(event,unit,floor,left,right){
    const point={floor,left,right};
    if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey){
      setQuantityRange(null);
      setPicked(new Set());
      anchor.current=point;
      if(!selected?.batch&&selected?.unit.id===unit.id)setSelected(null);
      else showUnit(unit);
      return;
    }
    if(event.shiftKey&&anchor.current){
      const range=rangeBetween(anchor.current,point);
      setPicked(new Set());
      setQuantityRange(range);
      showUnit(unit,true);
      return;
    }
    anchor.current=point;
    setQuantityRange(null);
    const next=selectedUnitIds();
    if(next.has(unit.id))next.delete(unit.id);
    else next.add(unit.id);
    setPicked(next);
    const cells=mapCells.filter(cell=>next.has(cell.unit.id));
    const active=next.has(unit.id)?unit:cells[0]?.unit;
    if(active)showUnit(active,true);
    else setSelected(null);
  }
  function applyTeam(){
    if(!selectable||!batchTeam||!batchCells.length)return;
    const team=batchTeam==='unassigned'?'':batchTeam;
    if(!onAssign(batchCells.map(cell=>cell.unit),actual,team,{batch:true}))return;
    setBatchTeam('');
    if(team)openSelectedPayments();
  }
  const maxFloor=Math.max(0,...groups.map(group=>group.floors.length));
  const firstFloorRow=10;
  const columnCount=Math.max(1,groups.reduce((count,group)=>count+group.max+2,0)-1);
  const period=month?month.replace('-','년 ')+'월':'미설정';
  const overviewPhase=monthlyMap?.phase??actual;
  const metricRows=printing?shown:data?.rowsByProcess?.[overviewPhase]??rows;
  const metrics=useMemo(()=>METRICS.map(([kind,label])=>{
    const chosen=metricRows.filter(row=>kind==='all'||(kind==='remaining'?mapState(row.status)==='pending':row.status===kind));
    const missing=chosen.filter(row=>row.quantity==null).length;
    return {kind,label,count:chosen.length,quantity:chosen.reduce((total,row)=>total+(row.quantity??0),0),missing};
  }),[metricRows]);
  const constructionTools=<div className="lw-map-tools" role="group" aria-label="시공현황 작업">
      <div ref={processMenu} className="lw-process-menu" onKeyDown={event=>{
        if(event.key!=='Escape'||!menuOpen)return;
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
        processMenu.current?.querySelector('button')?.focus();
      }}>
        <button type="button" aria-label={actual?"공정선택 · "+actual:"공정선택"} aria-expanded={menuOpen}
          disabled={preferencesLoading||preferenceStatus==='loadError'||!ordered.length}
          onClick={()=>setMenuOpen(value=>!value)}>공정 선택 ▾</button>
        {menuOpen&&<ConstructionProcessPicker {...processGroups} actual={actual} activeCode={paymentProcess}
          hidden={hidden} lastVisibleProcess={lastVisibleProcess} orderTarget={orderTarget} onSelectOrder={setOrderTarget} onMove={moveProcess}
          onToggle={name=>{setOrderTarget(name);toggleProcess(name);}} onView={showProcess}
          onConnect={connect} canConnect={canConnectProcess&&paymentReady}/>}
      </div>
      <ConstructionBuildingPicker popup={popup} buildings={buildings} chosen={displayedBuildings}
        disabled={Boolean(monthlyReview)||preferencesLoading||preferenceStatus==='loadError'}
        onChange={next=>{setPreferences(current=>({...current,buildings:[...next]}));resetBatch();}}/>
      {month&&<span className="lw-map-monthly-payment">금월 노무지급 <strong>{formatLaborPaymentAmount(monthlyPaymentTotal)}</strong></span>}
    </div>;
  return <div ref={sheetRoot} className="lw-construction-sheet lw-page-sheet" data-printing={printing||undefined} {...page.sheetData} style={page.sheetStyle}>
    {(error||rangeError)&&<WorkbookWarning error={error||rangeError} onDismiss={()=>error?setError(''):setRangeError('')}
      onRetry={error?retrySource:undefined}/>}
    {busy&&<WorkbookToast>{data?'최신 시공자료 확인 중…':'시공자료 불러오는 중…'}</WorkbookToast>}
    {!data&&!busy&&<WorkbookToast>{history?'이 마감본에는 시스템 시공자료가 저장되어 있지 않습니다.':'연결된 시공자료가 없습니다.'}</WorkbookToast>}
    {preferencesLoading&&<WorkbookToast>시공현황 보기 설정을 불러오는 중…</WorkbookToast>}
    {preferenceStatus.endsWith('Error')&&<WorkbookToast key={preferenceStatus} tone="warning"
      action={<button type="button" onClick={retryPreferences}>보기 설정 다시 시도</button>}>
      {preferenceStatus==='saveError'?'시공현황 보기 설정을 계정에 저장하지 못했습니다.':'계정의 시공현황 보기 설정을 불러오지 못했습니다.'}
    </WorkbookToast>}
    {!needsBuildingSetup&&data&&!ordered.length&&!preferencesLoading&&<WorkbookToast>표시할 공정이 없습니다.</WorkbookToast>}
    <div ref={printContent} className="lw-construction-body">
    <div className="lw-construction-main">
    <div className="lw-construction-viewport">
      {printing&&<div className="lw-construction-print-title"><h1>공종별 시공현황</h1><p>{projectName}</p></div>}
      <header className="lw-construction-topbar">
        <ConstructionOverview process={overviewPhase} period={period} metrics={month?metrics:metrics.slice(0,1)} signatureLabel={workbookSignatureLabel({author})}/>
        {constructionTools}
      </header>
      {needsBuildingSetup&&!printing&&<section className="lw-map-setup-empty" aria-label="골구도 초기 설정">
        <h2>등록된 골구도가 없습니다</h2>
        {onOpenBuildingSetup&&<><p>동·층·호를 입력해 이 현장의 골구도를 만드세요.</p>
          <button type="button" onClick={onOpenBuildingSetup}>골구도 만들기</button></>}
      </section>}
      {!printing&&!needsBuildingSetup&&linkStatus==='error'&&<WorkbookToast tone="warning"
        action={<button type="button" onClick={retryLinks}>다시 불러오기</button>}>
        기준 공종 연결을 불러오지 못했습니다.
      </WorkbookToast>}
      {!printing&&!needsBuildingSetup&&actual&&paymentReady&&!paymentProcess&&<WorkbookToast key={'process:'+actual} tone="warning">
        지급을 작성하려면 공정 선택에서 이 현장 공정을 당사 기준 공종에 연결해 주세요.
      </WorkbookToast>}
      {!needsBuildingSetup&&data&&actual&&<>
        {!data.quantityConfigured&&<WorkbookToast tone="warning"
          action={<button type="button" onClick={onOpenQuantitySheet}>세대물량DB 열기</button>}>
          저장된 세대 물량이 없습니다.
        </WorkbookToast>}
        {!rows.length&&<WorkbookToast>현재 현장의 골구도 또는 공정진척 자료가 없습니다.</WorkbookToast>}
        {month&&!monthlyReview&&<ConstructionLegend/>}
        {monthlyReview&&<div className="lw-map-payment-review">
          <span role="status"><strong>{monthlyReview.label}</strong> · {householdLabel(monthlyMap.matches.size)}</span>
          {monthlyMap.matches.size===0&&<WorkbookToast>골구도에 연결된 지급대상이 없습니다.</WorkbookToast>}
        </div>}
      <div className="lw-construction-map-frame">
      <div ref={viewport} className="lw-construction-scroll"
        onPointerDownCapture={()=>{suppressUnitClick.current=false;}} onClick={clickMapBackground}>
      <div className="lw-construction-grid" style={{zoom:zoom/100,'--lw-grid-scale':zoom/100,'--lw-map-content-rows':maxFloor+(groups.length?1:0)}}>
        <table aria-label="공종별 시공현황 골구도" tabIndex={-1} onCopy={monthlyReview?undefined:copyQuantityRange} onKeyDown={navigateMap}
          onPointerDown={startQuantityRange} onPointerMove={moveQuantityRange}
          onPointerUp={endQuantityRange} onPointerCancel={cancelQuantityRange} onLostPointerCapture={cancelQuantityRange}
          onClickCapture={event=>{if(suppressUnitClick.current&&event.detail){event.preventDefault();event.stopPropagation();suppressUnitClick.current=false;}}}>
          <colgroup>
            <col className="lw-map-gutter"/>
            {groups.flatMap((group,index)=>[
              ...(index?[<col key={group.name+'-gap'} className="lw-map-gap"/>]:[]),
              <col key={group.name+'-floor'} className="lw-map-index"/>,
              ...Array.from({length:group.max},(_,i)=><col key={group.name+'-'+i}/>),
            ])}
          </colgroup>
          <tbody>
            {Array.from({length:firstFloorRow-5},(_,i)=><tr key={'space-'+i} className="lw-map-spacer">
              <th scope="row" className="lw-construction-row-index">{i+5}</th>
              <td colSpan={columnCount} className="lw-map-empty"/>
            </tr>)}
            {Array.from({length:maxFloor},(_,index)=>{
              const floor=maxFloor-index;
              return <tr key={floor} data-map-floor={floor}>
                <th scope="row" className="lw-construction-row-index">{index+firstFloorRow}</th>
                {groups.map((group,groupIndex)=>{
                  const row=group.floors.length-floor;
                  const cells=group.floors[row]?.[1];
                  return <Fragment key={group.name}>
                    {groupIndex>0&&<td className="lw-map-empty"/>}
                    <td className={cells?'lw-construction-floor':'lw-map-empty'}>{cells&&<>{floor}F<MapOutline occupancy={group.occupancy} row={row} start={0} end={0}/></>}</td>
                    {cells?cells.map(cell=>{
                      const unit=cell.record;
                      const paid=unit&&monthlyMap?.matches.get(getCellKey(unit.building,unit.unit));
                      const phase=paid?.entry.phase??monthlyMap?.phase??actual;
                      const assignmentKey=unit&&constructionAssignmentKey(unit,phase);
                      const assignedTeam=unit&&teamsById.get(assignments?.[assignmentKey]);
                      const team=paid?(teamsById.get(paid.entry.teamId)??
                        (assignedTeam?.name===paid.entry.name?assignedTeam:{name:paid.entry.name})):assignedTeam;
                      const paymentMatch=Boolean(paid)||inspectedKeys?.has(assignmentKey);
                      const teamLabel=paid?paid.payments.map(({phase,name})=>[phase,name].filter(Boolean).join(' · ')).join(' / '):team?.name;
                      const address=excelColumn(group.start+cell.visualStart)+(index+firstFloorRow);
                      return <td key={cell.visualStart} colSpan={cell.span} className={cell.type==='piloti'?'lw-piloti':unit?'lw-construction-unit':'lw-map-empty'}>
                        {(unit||cell.type==='piloti')&&<MapOutline occupancy={group.occupancy} row={row} start={cell.visualStart} end={cell.visualEnd}/>}
                        {cell.type==='piloti'?<svg className="lw-piloti-cross" role="img" aria-label="필로티" viewBox="0 0 100 100" preserveAspectRatio="none">
                          <path d="M0 0L100 100M0 100L100 0" vectorEffect="non-scaling-stroke"/>
                        </svg>:unit?<button className={'lw-state-'+mapState(unit.status)+(picked.has(unit.id)?' lw-unit-picked':'')}
                          data-team-assigned={team?true:undefined} style={team?{'--lw-map-team-color':team.color||'#217346'}:undefined}
                          data-payment-match={paymentMatch||undefined} data-payment-muted={(monthlyMap||inspectedKeys)&&!paymentMatch?true:undefined}
                          disabled={Boolean(monthlyReview)}
                          data-map-point={[floor,group.start+cell.visualStart,group.start+cell.visualEnd].join(':')}
                          data-quantity-selected={picked.has(unit.id)||inQuantityRange(quantityRange,floor,group.start+cell.visualStart,group.start+cell.visualEnd)||undefined}
                          aria-controls={detailPanelId} aria-expanded={!selected?.batch&&selected?.unit.id===unit.id}
                          aria-pressed={selected?.batch?picked.has(unit.id)||Boolean(inQuantityRange(quantityRange,floor,group.start+cell.visualStart,group.start+cell.visualEnd)):undefined}
                          onClick={event=>selectUnit(event,unit,floor,group.start+cell.visualStart,group.start+cell.visualEnd)}
                          title={`${address} · ${unit.unit}호${teamLabel?' · '+teamLabel:''} · ${LABELS[mapState(unit.status)]} · ${unit.date||'완료일 없음'}`}>
                          <span className="lw-map-unit-value">
                            {team&&<i className="lw-team-mark" aria-hidden="true"/>}
                            {unit.quantity==null?'물량 미등록':amount(unit.quantity)+' '+unit.measurementUnit}
                          </span>
                        </button>:null}
                      </td>;
                    }):<td colSpan={group.max} className="lw-map-empty"/>}
                  </Fragment>;
                })}
              </tr>;
            })}
            {groups.length>0&&<tr className="lw-construction-building-names"><th scope="row" className="lw-construction-row-index">{maxFloor+firstFloorRow}</th>{groups.map((group,index)=><Fragment key={group.name}>{index>0&&<td className="lw-map-empty"/>}<td colSpan={group.max+1}>{buildingLabel(group.name)}</td></Fragment>)}</tr>}
          </tbody>
        </table>
      </div>
      </div>
      {showMonthlyRoster&&<div className="lw-monthly-roster-outline" aria-hidden="true"/>}
      </div>
      </>}
    </div>
    </div>
    <aside className="lw-construction-sidebar" aria-label="시공현황 상세">
      <h2 className="lw-map-sidebar-title">시공 관리</h2>
      <section id={detailPanelId} className="lw-map-details" aria-label={selected?.batch?"선택 세대 시공 정보":"세대 시공 정보"}>
        <header>
          <h3>{selected?(selected.batch?
            householdLabel(batchCells.length)+' 선택':selected.unit.building+' '+selected.unit.unit+'호'):'세대 시공 정보'}</h3>
          {selected&&<button type="button" onClick={clearMapSelection}>선택 해제</button>}
        </header>
        {selected?<>
        <div className="lw-map-detail-fields">
          {!selected.batch&&<div className="lw-map-detail-status">
            {selected.unit.unitType&&selected.unit.unitType!=='미지정'&&<span className="lw-map-unit-type">타입 {selected.unit.unitType}</span>}
            <span className="lw-map-status-badge" data-status={selectedStatus}>{LABELS[selectedStatus]}</span>
          </div>}
          <dl className="lw-map-detail-metrics" data-batch={selected.batch||undefined}>
            {batchSummary&&<div className="lw-map-detail-total">
              <dt>전체 물량</dt>
              <dd tabIndex={batchSummary.units.size>1?0:undefined}>{batchSummary.units.size?
                [...batchSummary.units].map(([unit,{quantity}])=><span key={unit}>{amount(quantity)}{unit&&' '+unit}</span>):'미등록'}</dd>
              {batchSummary.missing>0&&<small>미등록 {batchSummary.missing.toLocaleString('ko-KR')}세대</small>}
            </div>}
            {!selected.batch&&<>
              <div><dt>물량</dt><dd title={selectedQuantity}>{selectedQuantity}</dd></div>
              <div><dt>완료일</dt><dd>{selected.unit.date||"미등록"}</dd></div>
            </>}
          </dl>
          {paymentProcess&&<div className="lw-map-detail-team">
            {!selected.batch&&<label>시공팀 <select aria-label="시공팀" value={assigned} disabled={!singleEligible||!teamOptions.length}
              onChange={event=>{const team=event.target.value;if(onAssign([selected.unit],actual,team)&&team)openSelectedPayments();}}>
              <option value="">{teamOptions.length?'미지정':'등록된 팀 없음'}</option>
              {teamOptions.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}
            </select></label>}
            {editable&&<button type="button" className="lw-map-detail-manage" aria-haspopup="dialog" onClick={()=>onManageTeams(paymentProcess)}>시공팀 관리</button>}
            {!selected.batch&&singleEligible&&assigned&&
              <button type="button" onClick={()=>openSelectedPayments(true)}>이 세대 지급 작성</button>}
          </div>}
          {!selected.batch&&<section className="lw-map-payment-history" aria-label="확정 지급 이력">
            <h4>확정 지급 이력</h4>
            {excludedCount>0&&<p className="lw-map-paid-note">이 세부 공정은 지급이 확정되었습니다.</p>}
            {selectedHistory.length?<ul>{selectedHistory.map(record=><li key={record.month+'-'+record.id}>
              <div>
                <b>{actual}</b>
                <span><time dateTime={record.month}>{record.month.replace('-','년 ')}월</time> · {record.team}</span>
              </div>
              <div>
                <b>{formatLaborPaymentAmount(record.amount)}</b>
                <button type="button" aria-label={record.month+' 마감본 지급 내역 열기'}
                  onClick={()=>onOpenArchivedPaymentSheet(record.month)}>{record.shared?'팀 일괄 지급':'지급 내역'}</button>
              </div>
            </li>)}</ul>:<p>이 세부 공정의 확정 지급 이력이 없습니다.</p>}
          </section>}
        </div>
        {selected.batch&&<footer className="lw-map-batch-actions">
          {excludedCount>0&&<p className="lw-map-paid-note" role="status">{householdLabel(selectedPaymentKeys.size)} 중 기지급 {householdLabel(excludedCount)} 제외</p>}
          {batchEligible&&<label>일괄 배정할 시공팀 <select aria-label="일괄 배정할 시공팀" value={batchTeam} onChange={event=>setBatchTeam(event.target.value)}>
            <option value="">팀 선택</option>
            {teamOptions.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}
            <option value="unassigned">배정 해제</option>
          </select></label>}
          <div className="lw-map-batch-buttons">
            {batchEligible&&<button type="button" className="lw-batch-apply" disabled={!batchTeam} onClick={applyTeam}>일괄 적용</button>}
            {batchEligible&&[...paymentSelection].some(key=>assignments?.[key])&&
              <button type="button" aria-label="선택 범위 지급 작성" onClick={()=>openSelectedPayments(true)}>지급 작성</button>}
          </div>
        </footer>}
        </>:<div className="lw-map-detail-empty">
          <p>골구도에서 세대를 클릭하거나 범위를 드래그하세요.</p>
          {editable&&paymentProcess&&<button type="button" className="lw-map-detail-manage" aria-haspopup="dialog"
            onClick={()=>onManageTeams(paymentProcess)}>시공팀 관리</button>}
        </div>}
      </section>
    </aside>
    <WorkbookConstructionPayments key={month}
      popup={popup} month={month} process={actual} availableSelection={paymentSelection} selectionRequest={paymentSelectionRequest} resetRequest={paymentReset}
      monthUnits={monthPaymentUnits} closedPayments={history?undefined:paidKeys} teams={teams} assignments={assignments} assignmentMonths={assignmentMonths} payments={payments}
      editable={editable&&paymentReady&&!busy&&!printing&&!monthlyReview} documentDirty={documentDirty} collapsed={paymentCollapsed&&!printing}
      printSelection={printPaymentKeys} onToggle={()=>{
        if(!paymentCollapsed)setMonthlyFilter(null);
        setPaymentCollapsed(!paymentCollapsed);
      }}
      onOpenSheet={onOpenPaymentSheet} monthlyRoster={showMonthlyRoster?monthlyPayments:null}
      onInspectMonthlyRoster={inspectMonthlyRoster} rosterInspection={monthlyReview}
      onLeaveMonthlyRoster={leaveMonthlyRoster} onApply={onApplyPayments} onCancelPayments={cancelPayments}
      onOpenPaymentLedger={onOpenPaymentLedger} pendingDraft={pendingPayment}
      onCancelDraft={()=>cancelMapEdits(true)} onInspectPayment={inspectPayment}/>
    </div>
    {month&&monthlyRosterTarget&&createPortal(<button type="button" className="lw-monthly-roster-toggle" aria-pressed={showMonthlyRoster}
      onClick={toggleMonthlyRoster}>
      <span aria-hidden={showMonthlyRoster}>금월 지급대상 보기</span>
      <span aria-hidden={!showMonthlyRoster}>해제</span>
    </button>,monthlyRosterTarget)}
    {!monthlyReview&&selectionTarget&&quantitySummary?.count>0&&createPortal(<div className="lw-selection-summary">
      <div className="lw-map-summary-values" role="status" aria-label="선택 세대 물량 요약">
        <span>선택 <b>{quantitySummary.count.toLocaleString()}세대</b></span>
        {[...quantitySummary.units].map(([unit,{quantity,count}])=><span key={unit}>
          합계 <b>{formatSelectionNumber(quantity)} {unit}</b> · 평균 <b>{formatSelectionNumber(quantity/count)} {unit}</b>
        </span>)}
        {quantitySummary.missing>0&&<span>물량 미등록 {quantitySummary.missing}세대</span>}
      </div>
      <button type="button" className="lw-map-selection-download" disabled={savingRange} onClick={saveQuantityRange}
        title="선택 범위의 열 너비와 행 높이를 포함하여 저장합니다.">
        {savingRange?'저장 중…':'선택 범위 엑셀 다운로드'}
      </button>
    </div>,selectionTarget)}
  </div>;
}
