import {createPortal,flushSync} from 'react-dom';
import {useWorksheetPageSettings,useWorksheetPrintGuides} from './WorkbookPageLayout';
import {useWorksheetViewMode} from './WorkbookViewState';
import WorkbookPagePreview from './WorkbookPagePreview';
import {constructionGroups, constructionPaymentProcess, constructionAssignmentKey} from '../utils/laborConstructionLayout';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {downloadConstructionRange} from '../utils/laborWorkbookExcel';
import {constructionMonthPaymentUnits} from '../utils/laborConstructionPayments';
import WorkbookConstructionPayments from './WorkbookConstructionPayments';
import {Fragment,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import LaborWorkbookRibbon from './LaborWorkbookRibbon';
const EMPTY_ROWS=[];
const LABELS={previous:'전월시공',current:'금월시공',pending:'미시공',working:'작업중',undated:'완료일 미등록',future:'작성월 이후 완료'};
const MAP_STATES=['previous','current','pending'];
const METRICS=[['all','전체물량'],['previous','전월누계'],['current','금월시공'],['remaining','잔여물량']];
const COMPACT_OVERVIEW='(max-width: 840px) and (max-height: 800px)';
const POPOVER_BOTTOM_GAP=108; // Leave room for the workbook status toast.
const POPOVER_INSET=8;
const POPOVER_SELECTION_GAP=8;
const popoverHeight=batch=>batch?390:280;
const POPOVER_KEY_OFFSETS={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]};
const mapState=status=>status==='previous'||status==='current'?status:'pending';
const amount=value=>Number(value).toLocaleString('ko',{maximumFractionDigits:3});
const quantityLabel=metric=>metric.missing?'물량 확인 필요':amount(metric.quantity);
const householdLabel=count=>count.toLocaleString('ko-KR')+'세대';

function ConstructionLegend({className,caption=false}){
  return <div className={className}>
    {caption&&<strong>범례</strong>}
    {MAP_STATES.map(id=><span key={id}><i className={'lw-state-'+id} aria-hidden="true"/>{LABELS[id]}</span>)}
  </div>;
}

function ConstructionOverview({process,period,metrics,popup,projectName}){
  const contentId=useId();
  const preferenceKey='labor-construction-overview:'+projectName;
  const [preference,setPreference]=useState(()=>{
    try{return popup.sessionStorage.getItem(preferenceKey);}
    catch{return null;}
  });
  const [compact,setCompact]=useState(()=>popup.matchMedia(COMPACT_OVERVIEW).matches);
  useEffect(()=>{
    const media=popup.matchMedia(COMPACT_OVERVIEW);
    function update(){setCompact(media.matches);}
    update();
    media.addEventListener('change',update);
    return ()=>media.removeEventListener('change',update);
  },[popup]);
  const minimized=preference===null?compact:preference==='minimized';
  function toggle(){
    const next=minimized?'expanded':'minimized';
    setPreference(next);
    try{popup.sessionStorage.setItem(preferenceKey,next);}
    catch{/* The popup can still be toggled during this visit. */}
  }

  return <aside className="lw-map-overview" aria-label="공정 물량 요약" data-minimized={minimized}>
    <header>
      <div>
        <h3 title={process}>{process}</h3>
        <p>설정 연월 <span>{period}</span></p>
      </div>
      <button type="button" aria-expanded={!minimized} aria-controls={contentId} onClick={toggle}>
        <span aria-hidden="true">{minimized?'+':'−'}</span>{minimized?'펼치기':'최소화'}
      </button>
    </header>
    <div id={contentId} hidden={minimized} className="lw-map-overview-content">
      <dl>
        {metrics.map(metric=><div key={metric.kind} data-kind={metric.kind}>
          <dt>{metric.label}</dt>
          <dd className="lw-map-overview-amount" data-missing={Boolean(metric.missing)}>{quantityLabel(metric)}</dd>
          <dd className="lw-map-overview-count">
            {householdLabel(metric.count)}
            {metric.missing>0&&<span>미등록 {householdLabel(metric.missing)}</span>}
          </dd>
        </div>)}
      </dl>
      <ConstructionLegend className="lw-map-overview-legend" caption/>
    </div>
  </aside>;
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

export default function LaborConstructionSheet({projectName,buildingConfigs,month,history,source,sourceReady,loadSource,popup,zoom,onZoom,teams,assignments,payments,editable,documentDirty,onAssign,onApplyPayments,onManageTeams,onProcessChange,processPreferences,selectionTarget,paymentTarget,pendingPayment,onOpenPaymentSheet}){
  const [viewMode,setViewMode]=useWorksheetViewMode('construction-map');
  const guides=useWorksheetPrintGuides('construction-map');
  const [printing,setPrinting]=useState(false);
  const viewport=useRef(null),sheetRoot=useRef(null);
  const printOptions=useMemo(()=>({area:guides.printArea,fixedRows:Boolean(guides.breakPositions?.rows),
    rowBreaks:new Set(guides.breakPositions?.rows),columnBreaks:new Set(guides.breakPositions?.columns)}),
    [guides.printArea,guides.breakPositions]);
  const page=useWorksheetPageSettings({sheet:'construction-map',popup,viewport,root:sheetRoot,
    storageKey:'labor-page:'+projectName+':construction-map',printing,printOptions});
  useEffect(()=>{
    const before=()=>{if(viewport.current?.getClientRects().length)flushSync(()=>setPrinting(true));};
    const after=()=>setPrinting(false);
    popup.addEventListener('beforeprint',before);popup.addEventListener('afterprint',after);
    return ()=>{popup.removeEventListener('beforeprint',before);popup.removeEventListener('afterprint',after);};
  },[popup]);
  const [quantityRange,setQuantityRange]=useState(null);
  const paymentPanelId=useId();
  const [paymentRequest,setPaymentRequest]=useState(null),[paymentCollapsed,setPaymentCollapsed]=useState(false);
  const paymentPanelOpen=paymentRequest?.month===month;
  const paymentRevision=useRef(0);
  const [savingRange,setSavingRange]=useState(false),[rangeError,setRangeError]=useState('');
  const quantityDrag=useRef(null),suppressUnitClick=useRef(false);
  const popoverDrag=useRef(null);
  const [data,setData]=useState(source||null),[error,setError]=useState(''),[busy,setBusy]=useState(!history&&!sourceReady),[refresh,setRefresh]=useState(0),[building,setBuilding]=useState(''),[query,setQuery]=useState(''),[selected,setSelected]=useState(null);
  const loadedData=useRef(data);
  const [picked,setPicked]=useState(new Set()),[batchTeam,setBatchTeam]=useState('');
  const [menuOpen,setMenuOpen]=useState(false);
  const {preferences,change:setPreferences,retry:retryPreferences,status:preferenceStatus}=processPreferences;
  const preferencesLoading=preferenceStatus==='loading';
  const [orderTarget,setOrderTarget]=useState('');
  const anchor=useRef(null);
  function closePopover(){
    popoverDrag.current=null;
    setSelected(null);
    setPicked(new Set());
    setBatchTeam('');
    if(quantityRange)viewport.current?.querySelector('table')?.focus({preventScroll:true});
  }
  function resetBatch(){
    popoverDrag.current=null;
    setPicked(new Set());
    anchor.current=null;
    setBatchTeam('');
    setSelected(null);
    setQuantityRange(null);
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
  function openUnit(rect,unit,batch=false){
    const width=Math.min(batch?342:296,popup.innerWidth-2*POPOVER_INSET);
    const {topEdge,bottomEdge}=popoverBounds();
    const height=Math.min(popoverHeight(batch),bottomEdge-topEdge);
    const map=viewport.current?.querySelector('table')?.getBoundingClientRect();
    const rightEdge=popup.innerWidth-POPOVER_INSET;
    const adjacent=(left,right)=>{
      if(right+POPOVER_SELECTION_GAP+width<=rightEdge)return right+POPOVER_SELECTION_GAP;
      if(left-POPOVER_SELECTION_GAP-width>=POPOVER_INSET)return left-POPOVER_SELECTION_GAP-width;
      return null;
    };
    const outsideMap=map?adjacent(map.left,map.right):null;
    const beside=outsideMap??adjacent(rect.buildingLeft??rect.left,rect.buildingRight??rect.right)??adjacent(rect.left,rect.right);
    const above=rect.top-POPOVER_SELECTION_GAP-height;
    const below=rect.bottom+POPOVER_SELECTION_GAP;
    const aboveRoom=rect.top-POPOVER_SELECTION_GAP-topEdge;
    const belowRoom=bottomEdge-below;
    const stackedTop=belowRoom>=height||aboveRoom<height&&belowRoom>=aboveRoom?below:above;
    const stackedLeft=Math.min(rect.left,rightEdge-width);
    const spareSide=rect.left-POPOVER_INSET>rightEdge-rect.right?POPOVER_INSET:rightEdge-width;
    const left=beside??(Math.max(aboveRoom,belowRoom)>=height?stackedLeft:spareSide);
    const preferredTop=beside===null?stackedTop:rect.top;
    const top=Math.max(topEdge,Math.min(preferredTop,bottomEdge-height));
    setBatchTeam('');
    popoverDrag.current=null;
    setSelected({unit,batch,left:Math.max(POPOVER_INSET,left),top,width,maxHeight:popup.innerHeight-POPOVER_BOTTOM_GAP-top});
  }
  function popoverBounds(){
    const map=paymentPanelOpen?viewport.current?.getBoundingClientRect():null;
    const topEdge=map?map.top+POPOVER_INSET:POPOVER_INSET;
    const bottomEdge=map?Math.max(topEdge,map.bottom-POPOVER_INSET):popup.innerHeight-POPOVER_BOTTOM_GAP;
    return {topEdge,bottomEdge};
  }
  function clampPopoverPosition(left,top,width,height){
    if(paymentPanelOpen){
      const {topEdge,bottomEdge}=popoverBounds();
      top=Math.max(topEdge,Math.min(top,bottomEdge-height));
    }
    const clamp=(position,space,size)=>Math.max(POPOVER_INSET,Math.min(position,space-size-POPOVER_INSET));
    return {left:clamp(left,popup.innerWidth,width),top:clamp(top,popup.innerHeight,height)};
  }
  function startPopoverDrag(event){
    if(event.button!==0||popoverDrag.current||event.target.closest('button'))return;
    const element=event.currentTarget.parentElement;
    const rect=element.getBoundingClientRect();
    popoverDrag.current={id:event.pointerId,element,x:event.clientX-rect.left,y:event.clientY-rect.top,width:rect.width,height:rect.height};
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePopover(event){
    const drag=popoverDrag.current;
    if(drag?.id!==event.pointerId)return;
    // Move the dialog without re-rendering the grid on every pointer event.
    drag.position=clampPopoverPosition(event.clientX-drag.x,event.clientY-drag.y,drag.width,drag.height);
    drag.element.style.left=drag.position.left+'px';
    drag.element.style.top=drag.position.top+'px';
  }
  function stopPopoverDrag(event){
    const drag=popoverDrag.current;
    if(drag?.id!==event.pointerId)return;
    popoverDrag.current=null;
    if(drag.position)setSelected(current=>current&&{...current,...drag.position});
  }
  function movePopoverWithKey(event){
    const offset=POPOVER_KEY_OFFSETS[event.key];
    if(!offset||event.target!==event.currentTarget)return;
    event.preventDefault();
    const rect=event.currentTarget.parentElement.getBoundingClientRect();
    const position=clampPopoverPosition(rect.left+offset[0],rect.top+offset[1],rect.width,rect.height);
    setSelected(current=>current&&{...current,...position});
  }
  const popoverOpen=Boolean(selected);
  const popoverElement=useRef(null);
  useLayoutEffect(()=>{
    const map=viewport.current,element=popoverElement.current;
    if(!map||!element)return;
    if(!paymentPanelOpen){
      element.style.top=selected.top+"px";
      element.style.maxHeight=selected.maxHeight+"px";
      return;
    }
    function keepPopoverAbovePanel(){
      const {top,bottom}=map.getBoundingClientRect();
      const minTop=top+POPOVER_INSET,maxBottom=Math.max(minTop,bottom-POPOVER_INSET);
      const room=maxBottom-minTop;
      const dialogHeight=element.scrollHeight+element.offsetHeight-element.clientHeight;
      const position=Math.max(minTop,Math.min(selected.top,maxBottom-Math.min(room,dialogHeight)));
      element.style.top=position+"px";
      element.style.maxHeight=maxBottom-position+"px";
    }
    const observer=new popup.ResizeObserver(keepPopoverAbovePanel);
    observer.observe(map);
    keepPopoverAbovePanel();
    return ()=>observer.disconnect();
  },[popup,paymentPanelOpen,selected]);
  useEffect(()=>{
    if(!popoverOpen&&!quantityRange)return;
    const dismiss=event=>{
      if(event.key==='Escape'&&!event.target?.closest?.('dialog[open]')){closePopover();setQuantityRange(null);anchor.current=null;}
      if(event.type==='resize')closePopover();
    };
    popup.addEventListener('keydown',dismiss);
    popup.addEventListener('resize',dismiss);
    return()=>{popup.removeEventListener('keydown',dismiss);popup.removeEventListener('resize',dismiss);};
  },[popup,popoverOpen,quantityRange]);
  const ordered=useMemo(()=>{
    const available=data?.processes||[];
    const saved=Array.isArray(preferences.order)?preferences.order.filter(name=>available.includes(name)):[];
    return [...new Set([...saved,...available])];
  },[data,preferences.order]);
  const hidden=Array.isArray(preferences.hidden)?preferences.hidden:EMPTY_ROWS;
  const visibleProcesses=useMemo(()=>ordered.filter(name=>!hidden.includes(name)),[ordered,hidden]);
  const preferredProcess=preferences.activeProcess;
  const actual=preferencesLoading?'':visibleProcesses.includes(preferredProcess)?preferredProcess:visibleProcesses[0]||'';
  const paymentProcess=constructionPaymentProcess(actual);
  useEffect(()=>{onProcessChange?.(paymentProcess);},[onProcessChange,paymentProcess]);
  function toggleProcess(name){
    setPreferences(current=>{
      const previous=Array.isArray(current.hidden)?current.hidden:EMPTY_ROWS;
      const hidden=previous.includes(name)?previous.filter(item=>item!==name):[...previous,name];
      const activeProcess=actual&&!hidden.includes(actual)?actual:ordered.find(item=>!hidden.includes(item))||'';
      return {...current,hidden,activeProcess};
    });
    if(actual===name)resetBatch();
  }
  function moveProcess(direction){
    const index=ordered.indexOf(orderTarget),next=index+direction;
    if(index<0||next<0||next>=ordered.length)return;
    const order=[...ordered];
    [order[index],order[next]]=[order[next],order[index]];
    setPreferences(current=>({...current,order}));
  }
  function showProcess(name){
    setPreferences(current=>({...current,activeProcess:name,
      hidden:Array.isArray(current.hidden)?current.hidden.filter(item=>item!==name):EMPTY_ROWS}));
    setOrderTarget(name);
    setMenuOpen(false);
    resetBatch();
  }
  const teamOptions=teams.filter(team=>team.process===paymentProcess&&team.name?.trim());
  const teamsById=useMemo(()=>new Map(teams.map(team=>[team.id,team])),[teams]);
  const assigned=selected?assignments?.[constructionAssignmentKey(selected.unit,actual)]||'':'';
  const selectedStatus=selected&&mapState(selected.unit.status);
  const selectedQuantity=selected&&(selected.unit.quantity==null?'미등록':amount(selected.unit.quantity)+' '+selected.unit.measurementUnit);
  const rows=data?.rowsByProcess?.[actual]||EMPTY_ROWS;
  const buildings=useMemo(()=>[...new Set((data?.rowsByProcess?.[ordered[0]]||EMPTY_ROWS).map(r=>r.building))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})),[data,ordered]);
  const matchesFilters=row=>(!building||row.building===building)&&(!query||`${row.building} ${row.unit} ${row.unitType}`.includes(query));
  const shown=useMemo(()=>rows.filter(matchesFilters),[rows,building,query]);
  const groups=useMemo(()=>{
    let start=0;
    return constructionGroups(shown,buildingConfigs).map(group=>{
      const positioned={...group,start,occupancy:outlineOccupancy(group.floors)};
      start+=group.max+2;
      return positioned;
    });
  },[shown,buildingConfigs]);
  const mapCells=useMemo(()=>groups.flatMap(group=>group.floors.flatMap(([floor,cells],row)=>
    cells.filter(cell=>cell.record).map(cell=>({
      unit:cell.record,floor,left:group.start+cell.visualStart,right:group.start+cell.visualEnd,
      edges:mapOutlineEdges(group.occupancy,row,cell.visualStart,cell.visualEnd),
    }))
  )),[groups]);
  function selectionBounds(cells){
    const table=viewport.current.querySelector('table');
    const columns=table.querySelectorAll(':scope > colgroup > col');
    let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity;
    for(const cell of cells){
      left=Math.min(left,cell.left);
      right=Math.max(right,cell.right);
      top=Math.max(top,cell.floor);
      bottom=Math.min(bottom,cell.floor);
    }
    const first=groups.find(group=>group.start+group.max>=left);
    const last=groups.findLast(group=>group.start<=right);
    return {
      left:columns[left+1].getBoundingClientRect().left,
      right:columns[right+1].getBoundingClientRect().right,
      top:table.querySelector(`[data-map-floor="${top}"]`).getBoundingClientRect().top,
      bottom:table.querySelector(`[data-map-floor="${bottom}"]`).getBoundingClientRect().bottom,
      buildingLeft:columns[first.start+1].getBoundingClientRect().left,
      buildingRight:columns[last.start+last.max+1].getBoundingClientRect().right,
    };
  }
  const selectable=editable&&!busy&&!error&&Boolean(paymentProcess);
  function unitPoint(target){
    const point=target?.closest('[data-map-point]')?.dataset.mapPoint;
    if(!point)return null;
    const [floor,left,right]=point.split(':').map(Number);
    return {floor,left,right};
  }
  function startQuantityRange(event){
    suppressUnitClick.current=false;
    if(event.button!==0||event.pointerType==='touch'||event.shiftKey||event.ctrlKey||event.metaKey)return;
    const origin=unitPoint(event.target);
    if(origin)quantityDrag.current={id:event.pointerId,x:event.clientX,y:event.clientY,origin,moved:false};
  }
  function moveQuantityRange(event){
    const drag=quantityDrag.current;
    if(!drag||drag.id!==event.pointerId)return;
    if(!(event.buttons&1)){quantityDrag.current=null;return;}
    if(!drag.moved){
      if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
      drag.moved=true;suppressUnitClick.current=true;
      setRangeError('');setSelected(null);setPicked(new Set());
      event.currentTarget.focus({preventScroll:true});
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const point=unitPoint(popup.document.elementFromPoint(event.clientX,event.clientY));
    if(point||!drag.range){
      drag.range=rangeBetween(drag.origin,point||drag.origin);
      setQuantityRange(drag.range);
    }
  }
  function endQuantityRange(event){
    const drag=quantityDrag.current;
    if(drag?.id!==event.pointerId)return;
    quantityDrag.current=null;
    if(!drag.moved)return;
    const target=popup.document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-map-point]');
    const point=unitPoint(target);
    const range=point?rangeBetween(drag.origin,point):drag.range;
    const cells=mapCells.filter(cell=>inQuantityRange(range,cell.floor,cell.left,cell.right));
    const cell=cells.find(cell=>point&&cell.floor===point.floor&&cell.left===point.left)||cells[0];
    if(!cell)return;
    setQuantityRange(range);
    anchor.current=drag.origin;
    openUnit(selectionBounds(cells),cell.unit,true);
  }
  function cancelQuantityRange(event){
    if(quantityDrag.current?.id!==event.pointerId)return;
    if(quantityDrag.current.moved)setQuantityRange(null);
    quantityDrag.current=null;
  }
  const selectedCells=quantityRange?mapCells.filter(cell=>inQuantityRange(quantityRange,cell.floor,cell.left,cell.right)):EMPTY_ROWS;
  const batchCells=picked.size?mapCells.filter(cell=>picked.has(cell.unit.id)):selectedCells;
  const monthPaymentUnits=useMemo(()=>constructionMonthPaymentUnits(data),[data]);
  function openPayments(units){
    if(!paymentPanelOpen||!paymentCollapsed&&!pendingPayment.current){
      const keys=new Set(units.map(unit=>constructionAssignmentKey(unit,actual)));
      setPaymentRequest({revision:++paymentRevision.current,keys,process:actual,month});
    }
    setPaymentCollapsed(false);
  }
  function openPaymentsFromToolbar(){
    openPayments(batchCells.length?batchCells.map(cell=>cell.unit):selected?[selected.unit]:EMPTY_ROWS);
  }
  function readQuantityGrid(table){
    const {top,bottom,left,right}=quantityRange;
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
  const quantitySummary=quantityRange&&summarizeQuantities(selectedCells);
  const batchSummary=selected?.batch&&(quantitySummary||summarizeQuantities(batchCells));
  function selectUnit(event,unit,floor,left,right){
    const point={floor,left,right};
    const rect=event.currentTarget.getBoundingClientRect();
    if(!selectable||(!event.shiftKey&&!event.ctrlKey&&!event.metaKey)){
      setQuantityRange(null);
      setPicked(new Set());
      anchor.current=point;
      if(!selected?.batch&&selected?.unit.id===unit.id)setSelected(null);
      else openUnit(rect,unit);
      return;
    }
    if(event.shiftKey&&anchor.current){
      const range=rangeBetween(anchor.current,point);
      const cells=mapCells.filter(cell=>inQuantityRange(range,cell.floor,cell.left,cell.right));
      setPicked(new Set());
      setQuantityRange(range);
      openUnit(selectionBounds(cells),unit,true);
      return;
    }
    anchor.current=point;
    setQuantityRange(null);
    const next=new Set(batchCells.map(cell=>cell.unit.id));
    if(next.has(unit.id))next.delete(unit.id);
    else next.add(unit.id);
    setPicked(next);
    const cells=mapCells.filter(cell=>next.has(cell.unit.id));
    const active=next.has(unit.id)?unit:cells[0]?.unit;
    if(active)openUnit(selectionBounds(cells),active,true);
    else setSelected(null);
  }
  function applyTeam(){
    if(!selectable||!batchTeam||!batchCells.length)return;
    if(onAssign(batchCells.map(cell=>cell.unit),actual,batchTeam==='unassigned'?'':batchTeam))setBatchTeam('');
  }
  const maxFloor=Math.max(0,...groups.map(group=>group.floors.length));
  const firstFloorRow=10;
  const columnCount=Math.max(1,groups.reduce((count,group)=>count+group.max+2,0)-1);
  const period=month.replace('-','년 ')+'월';
  const metrics=useMemo(()=>METRICS.map(([kind,label])=>{
    const chosen=rows.filter(row=>kind==='all'||(kind==='remaining'?mapState(row.status)==='pending':row.status===kind));
    const missing=chosen.filter(row=>row.quantity==null).length;
    return {kind,label,count:chosen.length,quantity:chosen.reduce((total,row)=>total+(row.quantity??0),0),missing};
  }),[rows]);
  const tabTools=<div className="lw-construction-tools" role="group" aria-label="시공현황 작업">
      <div className="lw-process-menu" onKeyDown={event=>{if(event.key==='Escape')setMenuOpen(false);}}>
        <button aria-expanded={menuOpen} disabled={preferencesLoading||preferenceStatus==='loadError'||!ordered.length} onClick={()=>setMenuOpen(value=>!value)}>공정선택 · {actual||'공정 선택'} ▾</button>
        {menuOpen&&<div className="lw-process-popover" aria-label="공정표시 설정">
          <header>
            <button aria-label="선택 공정 위로" disabled={ordered.indexOf(orderTarget)<=0} onClick={()=>moveProcess(-1)}>↑</button>
            <button aria-label="선택 공정 아래로" disabled={!orderTarget||ordered.indexOf(orderTarget)>=ordered.length-1} onClick={()=>moveProcess(1)}>↓</button>
          </header>
          <div className="lw-process-options">{ordered.map(name=><div key={name} className={orderTarget===name?'lw-process-order-target':''}>
            <input aria-label={name+' 표시'} type="checkbox" checked={!hidden.includes(name)} onChange={()=>{setOrderTarget(name);toggleProcess(name);}}/>
            <button aria-pressed={orderTarget===name} aria-current={actual===name||undefined}
              title="더블클릭하여 공정 보기" onClick={()=>setOrderTarget(name)} onDoubleClick={()=>showProcess(name)}>{name}</button>
            <button aria-label={name+' 골구도 보기'} onClick={()=>showProcess(name)}>보기</button>
          </div>)}</div>
        </div>}
      </div>
      <select aria-label="시공현황 동 선택" value={building} onChange={e=>{setBuilding(e.target.value);resetBatch();}}><option value="">전체 동</option>{buildings.map(b=><option key={b}>{b}</option>)}</select>
      <span>{busy?(data?'저장본 표시 중 · 최신 자료 확인 중…':'시스템 자료 불러오는 중…'):history?'마감 당시 시스템 자료':data?'시스템 연결 · '+new Date(data.loadedAt).toLocaleTimeString('ko-KR'):''}</span>
    </div>;
  const preview=viewMode==='breaks'&&!printing;
  const outsideColumns=preview?6:0,outsideRows=preview?10:0;
  const outsideRight=Array.from({length:outsideColumns},(_,i)=><td className="lw-map-preview-extra" key={'preview-'+i}/>);
  return <div ref={sheetRoot} className="lw-construction-sheet lw-page-sheet" data-printing={printing||undefined} {...page.sheetData} style={page.sheetStyle}>
    <LaborWorkbookRibbon commands={{view:{mode:viewMode,setMode:setViewMode}}} tabTools={tabTools} readonly onSearch={value=>{setQuery(value);resetBatch();}} query={query} onPrint={()=>popup.print()} onFit={()=>onZoom(70)} onNormalZoom={()=>onZoom(100)}/>
    {error&&<div role="alert" className="sheet-error">{error} <button onClick={retrySource}>다시 불러오기</button></div>}
    {!data&&!busy&&<div className="lw-empty">{history?'이 마감본에는 시스템 시공자료가 저장되어 있지 않습니다.':'연결된 시공자료가 없습니다.'}</div>}
    {preferencesLoading&&<div className="lw-empty" role="status">공정 설정을 불러오는 중…</div>}
    {preferenceStatus.endsWith('Error')&&<div className="lw-notice" role="status">
      {preferenceStatus==='saveError'?'공정 설정을 계정에 저장하지 못했습니다.':'계정의 공정 설정을 불러오지 못했습니다.'}
      <button type="button" onClick={retryPreferences}>공정 설정 다시 시도</button>
    </div>}
    {data&&!actual&&!preferencesLoading&&<div className="lw-empty">{ordered.length?'공정선택에서 표시할 공정을 체크해 주세요.':'표시할 공정이 없습니다.'}</div>}
    <div className="lw-construction-body">
    {data&&actual&&<div className="lw-construction-viewport">
      <div ref={viewport} className="lw-construction-scroll" onScroll={()=>{if(selected&&!selected.batch)closePopover();}}>
      <div className="lw-construction-grid" style={{zoom:zoom/100,'--lw-grid-scale':zoom/100}}>
        <div className={preview?"lw-preview-frame":undefined}><table aria-label="공종별 시공현황 골구도" tabIndex={-1} onCopy={copyQuantityRange}
          onPointerDown={startQuantityRange} onPointerMove={moveQuantityRange}
          onPointerUp={endQuantityRange} onPointerCancel={cancelQuantityRange} onLostPointerCapture={cancelQuantityRange}
          onClickCapture={event=>{if(suppressUnitClick.current&&event.detail){event.preventDefault();event.stopPropagation();suppressUnitClick.current=false;}}}>
          <colgroup>
            <col className="lw-map-index"/>
            {groups.flatMap((group,index)=>[
              ...(index?[<col key={group.name+'-gap'} className="lw-map-gap"/>]:[]),
              <col key={group.name+'-floor'} className="lw-map-index"/>,
              ...Array.from({length:group.max},(_,i)=><col key={group.name+'-'+i}/>),
            ])}
            {outsideRight.map((_,i)=><col className="lw-map-preview-extra" key={i}/>)}
          </colgroup>
          <thead>
            <tr className="lw-construction-letters">
              <th className="lw-construction-row-index" aria-label="행 번호"/>
              {Array.from({length:columnCount+outsideColumns},(_,i)=><th key={i} scope="col"
                className={i>=columnCount?'lw-map-preview-extra':undefined}>{excelColumn(i)}</th>)}
            </tr>
            <tr><th className="lw-construction-row-index" scope="row">1</th><td colSpan={columnCount} className="lw-construction-sheet-title"><h2>공종별 시공현황</h2></td>{outsideRight}</tr>
            <tr><th className="lw-construction-row-index" scope="row">2</th><td colSpan={columnCount}>
              <div className="lw-construction-caption lw-map-print-heading">
                <strong>{projectName} · {actual}</strong><span>{period}</span>
              </div>
            </td>{outsideRight}</tr>
            <tr><th className="lw-construction-row-index" scope="row">3</th><td colSpan={columnCount}>
              <div className="lw-construction-metrics lw-map-print-heading">
                {metrics.map(metric=><div key={metric.kind}>
                  <b>{metric.label}</b><strong>{quantityLabel(metric)}</strong>
                  <span>{householdLabel(metric.count)}{metric.missing>0&&' · 미등록 '+householdLabel(metric.missing)}</span>
                </div>)}
              </div>
            </td>{outsideRight}</tr>
            <tr><th className="lw-construction-row-index" scope="row">4</th><td colSpan={columnCount}>
              <ConstructionLegend className="lw-construction-legend lw-map-print-heading"/>
            </td>{outsideRight}</tr>
          </thead>
          <tbody>
            {Array.from({length:firstFloorRow-5},(_,i)=><tr key={'space-'+i}>
              <th scope="row" className="lw-construction-row-index">{i+5}</th>
              <td colSpan={columnCount} className="lw-map-empty"/>{outsideRight}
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
                      const team=unit&&teamsById.get(assignments?.[constructionAssignmentKey(unit,actual)]);
                      const address=excelColumn(group.start+cell.visualStart)+(index+firstFloorRow);
                      return <td key={cell.visualStart} colSpan={cell.span} className={cell.type==='piloti'?'lw-piloti':unit?'lw-construction-unit':'lw-map-empty'}>
                        {(unit||cell.type==='piloti')&&<MapOutline occupancy={group.occupancy} row={row} start={cell.visualStart} end={cell.visualEnd}/>}
                        {cell.type==='piloti'?<svg className="lw-piloti-cross" role="img" aria-label="필로티" viewBox="0 0 100 100" preserveAspectRatio="none">
                          <path d="M0 0L100 100M0 100L100 0" vectorEffect="non-scaling-stroke"/>
                        </svg>:unit?<button className={'lw-state-'+mapState(unit.status)+(picked.has(unit.id)?' lw-unit-picked':'')}
                          data-map-point={[floor,group.start+cell.visualStart,group.start+cell.visualEnd].join(':')}
                          data-quantity-selected={inQuantityRange(quantityRange,floor,group.start+cell.visualStart,group.start+cell.visualEnd)||undefined}
                          aria-expanded={!selected?.batch&&selected?.unit.id===unit.id}
                          aria-pressed={selected?.batch?picked.has(unit.id)||Boolean(inQuantityRange(quantityRange,floor,group.start+cell.visualStart,group.start+cell.visualEnd)):undefined}
                          onClick={event=>selectUnit(event,unit,floor,group.start+cell.visualStart,group.start+cell.visualEnd)} title={`${address} · ${unit.unit}호${team?' · '+team.name:''} · ${LABELS[mapState(unit.status)]} · ${unit.date||'완료일 없음'}`}>{team&&<i className="lw-team-mark" aria-hidden="true" style={{backgroundColor:team.color||'#217346'}}/>}{unit.quantity==null?'물량 미등록':amount(unit.quantity)+' '+unit.measurementUnit}</button>:null}
                      </td>;
                    }):<td colSpan={group.max} className="lw-map-empty"/>}
                  </Fragment>;
                })}{outsideRight}
              </tr>;
            })}
            {groups.length>0&&<tr className="lw-construction-building-names"><th scope="row" className="lw-construction-row-index">{maxFloor+firstFloorRow}</th>{groups.map((group,index)=><Fragment key={group.name}>{index>0&&<td className="lw-map-empty"/>}<td colSpan={group.max+1}>{group.name.replace(/동$/,'')}동</td></Fragment>)}{outsideRight}</tr>}
            {Array.from({length:outsideRows},(_,i)=><tr className="lw-map-preview-extra" key={'preview-row-'+i}>
              <th scope="row" className="lw-construction-row-index">{firstFloorRow+maxFloor+i+(groups.length?1:0)}</th>
              <td colSpan={columnCount}/>{outsideRight}
            </tr>)}
          </tbody>
        </table>{preview&&<WorkbookPagePreview settings={page.settings} outsideColumns={outsideColumns} outsideRows={outsideRows}
          printArea={guides.printArea} breakPositions={guides.breakPositions}
          onAreaChange={guides.onAreaChange} onBreakChange={guides.onBreakChange}/>}</div>
        {!data.quantityConfigured&&<div className="lw-notice">세대물량 관리에 저장된 물량이 없습니다. 시공상태는 표시하며, 물량을 0으로 처리하지 않습니다.</div>}
        {!rows.length&&<div className="lw-empty">현재 현장의 골구도 또는 공정진척 자료가 없습니다.</div>}
      </div>
      </div>
      <ConstructionOverview key={projectName} process={actual} period={period} metrics={metrics} popup={popup} projectName={projectName}/>
    </div>}
    {paymentPanelOpen&&<WorkbookConstructionPayments id={paymentPanelId} key={paymentRequest.revision}
      popup={popup} month={month} process={paymentRequest.process} initialSelection={paymentRequest.keys}
      monthUnits={monthPaymentUnits} teams={teams} assignments={assignments} payments={payments}
      editable={editable&&!busy} documentDirty={documentDirty} collapsed={paymentCollapsed} onToggle={()=>setPaymentCollapsed(value=>!value)}
      onClose={()=>{setPaymentRequest(null);paymentTarget?.querySelector('button')?.focus({preventScroll:true});}}
      onOpenSheet={onOpenPaymentSheet} onApply={onApplyPayments} pendingDraft={pendingPayment}/>}
    </div>
    {paymentTarget&&createPortal(<button type="button" aria-expanded={paymentPanelOpen&&!paymentCollapsed}
      aria-controls={paymentPanelOpen?paymentPanelId:undefined} disabled={preferencesLoading}
      onClick={openPaymentsFromToolbar}>노무지급 작성</button>,paymentTarget)}
    {selectionTarget&&quantitySummary?.count>0&&createPortal(<div className="lw-selection-summary">
      <div className="lw-map-summary-values" role="status" aria-label="선택 세대 물량 요약">
        <span>선택 <b>{quantitySummary.count.toLocaleString()}세대</b></span>
        {[...quantitySummary.units].map(([unit,{quantity,count}])=><span key={unit}>
          합계 <b>{amount(quantity)} {unit}</b> · 평균 <b>{amount(quantity/count)} {unit}</b>
        </span>)}
        {quantitySummary.missing>0&&<span>물량 미등록 {quantitySummary.missing}세대</span>}
      </div>
      <button type="button" className="lw-map-selection-download" disabled={savingRange} onClick={saveQuantityRange}
        title="선택 범위의 열 너비와 행 높이를 포함하여 저장합니다.">
        {savingRange?'저장 중…':'선택 범위 엑셀 다운로드'}
      </button>
      {rangeError&&<span role="alert">{rangeError}</span>}
    </div>,selectionTarget)}
    {selected&&<aside ref={popoverElement} role="dialog" className="lw-map-popover" aria-label={selected.batch?'선택 세대 시공 정보':'세대 시공 정보'}
      style={{left:selected.left,top:selected.top,width:selected.width,maxHeight:selected.maxHeight}}>
      <header tabIndex={0} aria-label="팝업 이동" title="제목줄을 끌거나 방향키로 팝업 이동"
        onPointerDown={startPopoverDrag} onPointerMove={movePopover} onPointerUp={stopPopoverDrag}
        onPointerCancel={stopPopoverDrag} onLostPointerCapture={stopPopoverDrag} onKeyDown={movePopoverWithKey}>
        <strong>{selected.batch?`${batchCells.length.toLocaleString('ko-KR')}세대 선택`:`${selected.unit.building} ${selected.unit.unit}호`}</strong>
        <button type="button" className="lw-map-popover-close" aria-label="세대 정보 닫기" onClick={closePopover}>×</button>
      </header>
      <div className="lw-map-popover-details">
        {selected.batch&&<label>세대 <select aria-label="상세 정보 볼 세대" value={selected.unit.id} onChange={event=>{
          const detail=batchCells.find(({unit})=>unit.id===event.target.value);
          if(detail)setSelected({...selected,unit:detail.unit});
        }}>
          {batchCells.map(({unit})=><option key={unit.id} value={unit.id}>{unit.building} {unit.unit}호</option>)}
        </select></label>}
        <div className="lw-map-popover-status">
          <span>타입 {selected.unit.unitType||'미지정'}</span>
          <span className="lw-map-status-badge" data-status={selectedStatus}>{LABELS[selectedStatus]}</span>
        </div>
        <dl className="lw-map-popover-metrics" data-batch={selected.batch||undefined}>
          {batchSummary&&<div className="lw-map-popover-total">
            <dt>전체 물량</dt>
            <dd tabIndex={batchSummary.units.size>1?0:undefined}>{batchSummary.units.size?
              [...batchSummary.units].map(([unit,{quantity}])=><span key={unit}>{amount(quantity)}{unit&&' '+unit}</span>):'미등록'}</dd>
            {batchSummary.missing>0&&<small>미등록 {batchSummary.missing.toLocaleString('ko-KR')}세대</small>}
          </div>}
          <div><dt>{selected.batch?'세대 물량':'물량'}</dt><dd title={selectedQuantity}>{selectedQuantity}</dd></div>
          <div><dt>완료일</dt><dd>{selected.unit.date||'미등록'}</dd></div>
        </dl>
        {paymentProcess&&<div className="lw-map-popover-team">
          <label>시공팀 <select aria-label="시공팀" value={assigned} disabled={!selectable||!teamOptions.length}
            onChange={event=>onAssign([selected.unit],actual,event.target.value)}>
            <option value="">{teamOptions.length?'미지정':'등록된 팀 없음'}</option>
            {teamOptions.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}
          </select></label>
          {editable&&<button type="button" className="lw-map-popover-manage" aria-haspopup="dialog" onClick={()=>onManageTeams(paymentProcess)}>시공팀 관리</button>}
          {!selected.batch&&selectable&&assigned&&selected.unit.status==='current'&&
            <button type="button" onClick={()=>openPayments([selected.unit])}>이 세대 지급 작성</button>}
        </div>}
      </div>
      {selected.batch&&<footer className="lw-map-batch-actions">
        {selectable&&<label>일괄 배정할 시공팀 <select aria-label="일괄 배정할 시공팀" value={batchTeam} onChange={event=>setBatchTeam(event.target.value)}>
          <option value="">팀 선택</option>
          {teamOptions.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}
          <option value="unassigned">배정 해제</option>
        </select></label>}
        <div className="lw-map-batch-buttons">
          <button type="button" onClick={()=>{viewport.current?.querySelector('table')?.focus({preventScroll:true});resetBatch();}}>선택 해제</button>
          {selectable&&<button type="button" className="lw-batch-apply" disabled={!batchTeam} onClick={applyTeam}>일괄 적용</button>}
          {selectable&&batchCells.some(({unit})=>unit.status==='current')&&
            <button type="button" aria-label="선택 범위 지급 작성" onClick={()=>openPayments(batchCells.map(cell=>cell.unit))}>지급 작성</button>}
        </div>
      </footer>}
    </aside>}
  </div>;
}
