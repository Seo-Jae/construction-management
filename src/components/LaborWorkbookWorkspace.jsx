import DashboardToast from './DashboardToast.jsx';
import { useDraftGuard } from '../hooks/useDraftNavigation.jsx';
import { confirmIn } from '../utils/erpFeedback.js';
import {trackSessionPopup} from '../utils/sessionInactivity.js';
import {createPortal,flushSync} from 'react-dom';
import {WorkbookViewProvider} from './WorkbookViewState';
import {WorkbookSearchProvider} from './WorkbookSearchContext';
import {findLaborWorkbookSheet} from '../utils/laborWorkbookSearch';
import {WorkbookZoom} from './WorkbookDimensions';
import {isTextClipboardTarget} from './workbookClipboard';
import WorkbookSheetTabs from './WorkbookSheetTabs';
import WorkbookSaveProgress from './WorkbookSaveProgress';
import WorkbookWarning from './WorkbookWarning';
import WorkbookToast,{WorkbookToastRegion} from './WorkbookToast';
import {WorkbookMonthClosePreview,WorkbookMonthCloseResult} from './WorkbookMonthClose';
import {WorkbookRelatedLabor} from './WorkbookDirectLabor';
import {WorkbookLaborCover,WorkbookPayrollDeductions} from './WorkbookPayrollDeductions';
import WorkbookTeamLaborAllocation from './WorkbookTeamLaborAllocation';
import WorkbookLaborAllocation from './WorkbookLaborAllocation';
import WorkbookExpenseLedgerLink from './WorkbookExpenseLedgerLink';
import WorkbookApprovalDialog from './WorkbookApprovalDialog';
import useLaborApproval from './useLaborApproval';
import {laborApprovalLabel, laborCloseBlock, canRequestLaborApproval, notifyLaborApprovalChange} from '../utils/laborApproval';
import WorkbookWorkerImportReview from './WorkbookWorkerImportReview';
import WorkbookMonthlyPayments from './WorkbookMonthlyPayments';
import {monthlyLaborPaymentGroups} from '../utils/laborPaymentReview';
import {submitWorkbookMonthClose} from '../utils/laborWorkbookMonthClose';
import WorkbookTeamManager from './WorkbookTeamManager';
import {patchWorkbookCells,recalculateWorkbook,workbookFormulaReferences,withCellFormulas,pruneEmptyConstructionTeams,removeWorkbookRows,workbookMonths,upgradeWorkbookWorksheetLayouts,isPayrollCarryoverCandidate,removeUntouchedPayrollCarryover} from '../utils/laborWorkbookCells';
import LaborMonthNavigation from './LaborMonthNavigation';
import LaborWorkerPicker from './LaborWorkerPicker';
import {insertPayrollWorkers,previousExpenseRows} from '../utils/laborWorkbookEntry';
import {reviewWorkerImport,applyWorkerImport} from '../utils/laborWorkerImportReview';
import {prepareLaborExcelImport,readWorkerFile} from '../utils/laborStatementImport';
import { useEffect,useEffectEvent,useLayoutEffect,useMemo,useRef,useState } from 'react';
import LaborSheetEditor,{useLaborContractDraft} from './LaborSheetEditor';
import LaborWorkbookGrid from './LaborWorkbookGrid';
import LaborConstructionSheet from './LaborConstructionSheet';
import WorkbookBuildingSetup from './WorkbookBuildingSetup';
import {useConstructionProcessPreferences} from './useConstructionProcessPreferences';
import {useConstructionProcessLinks} from './useConstructionProcessLinks';
import {bindWorkbookMiddlePan} from '../utils/laborWorkbookPan';
import {normalizePayrollPrintRows,payrollPrintNeedsArchive} from '../utils/laborWorksheetPrint';
import {constructionPaymentProcess, constructionAssignmentKey} from '../utils/laborConstructionLayout';
import {getBuildingCellKeys,getCellKey} from '../utils/buildingUnits';
import {applyConstructionPaymentAmounts,closedConstructionPayments,constructionPaymentKeys,removeConstructionPayments,setConstructionTeam} from '../utils/laborConstructionPayments';
import {buildConstructionSource,readConstructionRecords,readConstructionSource,QuantityLoadTimeout} from '../utils/laborConstructionSource';
import {packConstructionSource,restoreWorkbookConstruction} from '../utils/laborConstructionSnapshot';
import {applyQuantityEdits,rebaseQuantityEdits,updateQuantityEdits,workbookQuantitySheet} from '../utils/laborWorkbookQuantities';
import { supabase } from '../supabaseClient';
import { blankWorkbook,syncBasis,uid,n,nextMonth,payrollSummary,payrollAllocationRows,splitTotals,ledgerRows,monthCloseAmounts,monthCloseQuantityOverrun,directLaborRecords,validateWorkbook,costPosting,costStartMonth,serializeExpenseCategories,restoreExpenseCategories,upgradeWorkbookProcessStandard,constructionTeamIdsInUse,teamLaborReconciliation,setTeamLedgerLinks,setExpenseLedgerLinks,setPayrollDeductions,DEFAULT_RATES } from '../utils/laborWorkbook';
import { CONSTRUCTION_TEAM_COLORS, LABOR_WORKBOOK_TABS, PROCESS_OPTIONS, workbookView } from '../utils/laborWorkbookViews';
import {downloadLaborWorkbook,downloadLaborInput,readLaborInput,downloadWorkbookQuantities,readWorkbookQuantities} from '../utils/laborWorkbookExcel';
import { formatCell } from '../utils/laborSheetFormatting';

// System construction snapshots are read-only; keep the shared reference while editing payroll.
const clone=value=>({...structuredClone({...value,systemConstruction:undefined,quantityEdits:undefined}),
  systemConstruction:value.systemConstruction,quantityEdits:value.quantityEdits});
const EMPTY_CONFIG={};
const comparableDraftValue=value=>JSON.stringify(value,(_,entry)=>entry&&typeof entry==='object'&&!Array.isArray(entry)
  ?Object.fromEntries(Object.keys(entry).sort().map(key=>[key,entry[key]])):entry);
const TEAM_DELETE_BLOCKED='시공현황 또는 노무지급에 사용 중인 팀은 삭제할 수 없습니다. 배정이나 지급 내역을 먼저 정리해 주세요.';
const clampZoom=value=>Math.max(30,Math.min(150,Math.round(value/5)*5));
const defaultSheetZoom=sheet=>sheet==='construction'?70:100;
function readSheetZooms(popup,key){
  try{
    const values=JSON.parse(popup.localStorage.getItem(key));
    return values&&typeof values==='object'&&!Array.isArray(values)?values:{};
  }catch{return {};}
}
function useLaborWorkbookSession({projectName,initialRows,versions,buildingConfigs=EMPTY_CONFIG,reviewLink}){
  const [initialSource]=useState(()=>({rows:initialRows,version:versions[0]?.id||null}));
  const [persisted,setPersisted]=useState(false);
  const [monthConfigured,setMonthConfigured]=useState(false);
  const [state,setState]=useState(null);
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [loadError,setError]=useState('');
  const [drafts,setDrafts]=useState([]);
  const [archives,setArchives]=useState([]);
  const [history,setHistory]=useState(null);
  const [historyMonth,setHistoryMonth]=useState('');
  const [undo,setUndo]=useState([]),[redo,setRedo]=useState([]);
  const [saveProgress,setSaveProgress]=useState(null);
  const savingDocument=useRef(null),lastSavedWorkbook=useRef(null);
  const sourceRef=useRef(null);
  const constructionRecords=useRef(null);
  const [constructionData,setConstructionData]=useState(null);
  const [quantityLoadError,setQuantityLoadError]=useState('');
  function loadConstructionRecords(force=false){
    const previous=constructionRecords.current;
    if(!force&&previous?.projectName===projectName)return previous.promise;
    setQuantityLoadError('');
    const request={projectName};
    request.promise=readConstructionRecords(supabase,projectName).then(records=>{
      request.result=records;
      if(constructionRecords.current===request)setConstructionData(request);
      return records;
    }).catch(error=>{
      if(constructionRecords.current===request){
        constructionRecords.current=null;
        setQuantityLoadError(error instanceof QuantityLoadTimeout
          ? error.message : '세대 물량을 불러오지 못했습니다. 다시 불러와 주세요.');
      }
      throw error;
    });
    constructionRecords.current=request;
    return request.promise;
  }
  useEffect(()=>{
    if(projectName)loadConstructionRecords().catch(()=>{});
  },[projectName]);
  async function loadConstruction(force=false){
    const records=await loadConstructionRecords(force);
    const current=stateRef.current;
    return buildConstructionSource({
      ...records,buildingConfigs,month:monthConfigured?current?.month:null,quantityEdits:current?.quantityEdits,
    });
  }
  const records=constructionData?.projectName===projectName?constructionData.result:null;
  const activeMonth=monthConfigured?state?.month:null;
  const liveConstruction=useMemo(()=>records?buildConstructionSource({
    ...records,buildingConfigs,month:activeMonth,quantityEdits:state?.quantityEdits,
  }):null,[records,buildingConfigs,activeMonth,state?.quantityEdits]);
  useEffect(()=>{
    if(liveConstruction)sourceRef.current=liveConstruction;
  },[liveConstruction]);
  function commitQuantityRecords(saved){
    const previous=constructionRecords.current?.result??records;
    const result={...previous,unitQuantities:applyQuantityEdits(previous.unitQuantities,saved)};
    const request={projectName,result,promise:Promise.resolve(result)};
    constructionRecords.current=request;
    setConstructionData(request);
  }
  const draftNeedsSave=useRef(false);
  function prepareDraft(snapshot,payrollCleaned=false){
    const recalculatedFields=['ledger','payroll','split','costs','payments','expenses','adjustments'];
    const saved=serializeExpenseCategories(snapshot);
    const inputs=recalculatedFields.map(key=>comparableDraftValue(saved[key]));
    const next=recalculateWorkbook(pruneEmptyConstructionTeams(
      upgradeWorkbookProcessStandard(restoreExpenseCategories(clone(snapshot)))));
    const serialized=serializeExpenseCategories(next);
    draftNeedsSave.current=payrollCleaned||saved!==snapshot||
      next.processStandardVersion!==snapshot.processStandardVersion||
      next.payrollLayoutVersion!==snapshot.payrollLayoutVersion||
      next.processReportLayoutVersion!==snapshot.processReportLayoutVersion||
      next.ledgerLayoutVersion!==snapshot.ledgerLayoutVersion||
      next.teams.length!==snapshot.teams.length||
      recalculatedFields.some((key,index)=>inputs[index]!==comparableDraftValue(serialized[key]));
    return next;
  }
  async function preparePayrollSnapshot(snapshot,closedMonths,{removeCarryover=true}={}){
    const previous=closedMonths.find(entry=>nextMonth(entry.month)===snapshot.month);
    const clean=removeCarryover&&snapshot.payroll.some(isPayrollCarryoverCandidate);
    let archived;
    if(previous&&(clean||payrollPrintNeedsArchive(snapshot))){
      const {data}=await supabase.from('labor_workbook_months')
        .select(clean?'payroll:snapshot->payroll,formats:snapshot->formats':'payroll:snapshot->payroll')
        .eq('project_name',projectName).eq('month',previous.month).maybeSingle();
      if(Array.isArray(data?.payroll))archived=data;
    }
    const current=clean&&archived?removeUntouchedPayrollCarryover(snapshot,archived):snapshot;
    return normalizePayrollPrintRows(current,archived?.payroll);
  }
  // Keep the previous teams available until the assignment is reflected or saved.
  const pendingConstructionAssignments=useRef(new Map());
  const [savedRevision,setSavedRevision]=useState(0);
  const stateRef=useRef(null),dirtyRef=useRef(false),revision=useRef(0),mounted=useRef(true),operation=useRef(false);
  useEffect(()=>{mounted.current=true;let cancelled=false;async function load(){try{
    const [document,months,draftList]=await Promise.all([supabase.from('labor_workbooks').select('snapshot,revision').eq('project_name',projectName).maybeSingle(),supabase.from('labor_workbook_months').select('month,closed_at,payments:snapshot->payments').eq('project_name',projectName).order('month',{ascending:false}),supabase.from('labor_workbook_drafts').select('month').eq('project_name',projectName)]);
    if(document.error)throw document.error;if(months.error)throw months.error;if(draftList.error)throw draftList.error;if(cancelled)return;
    if (reviewLink?.code === 'labor_workbook_months' || reviewLink?.code === 'labor_workbook_drafts') {
      const saved = await supabase.from(reviewLink.code).select('snapshot')
        .eq('project_name',projectName).eq('month',reviewLink.period).single();
      if (saved.error) throw saved.error;
      if (cancelled) return;
      const snapshot=await preparePayrollSnapshot(await restoreWorkbookConstruction(saved.data.snapshot),months.data||[],{removeCarryover:false});
      if (cancelled) return;
      setHistory(upgradeWorkbookWorksheetLayouts(upgradeWorkbookProcessStandard(restoreExpenseCategories(snapshot))));
      setHistoryMonth(reviewLink.period);
    } else if (reviewLink?.code === 'labor_workbooks' && document.data?.snapshot?.month !== reviewLink.period) {
      throw Error('노임 저장월이 달라졌습니다. 목록을 새로고침한 뒤 다시 확인해 주세요.');
    }
    let next=await restoreWorkbookConstruction(document.data?.snapshot||syncBasis(blankWorkbook(),initialSource.rows,initialSource.version));
    if(cancelled)return;
    if(next.schema!==1)throw Error('지원하지 않는 노임 문서입니다.');
    const cleaned=await preparePayrollSnapshot(next,months.data||[]);
    if(cancelled)return;
    pendingConstructionAssignments.current.clear();
    next=prepareDraft(cleaned,cleaned!==next);stateRef.current=next;setState(next);setPersisted(Boolean(document.data));setMonthConfigured(Boolean(document.data));revision.current=document.data?.revision||0;setSavedRevision(revision.current);setArchives(months.data||[]);setDrafts(draftList.data||[]);
    lastSavedWorkbook.current=document.data?next:null;
  }catch(e){if(!cancelled)setError(e.message);}}load();return()=>{cancelled=true;mounted.current=false;};},[projectName,initialSource,reviewLink]);
  return {persisted,setPersisted,monthConfigured,setMonthConfigured,state,setState,dirty,setDirty,busy,setBusy,loadError,
    drafts,setDrafts,archives,setArchives,history,setHistory,historyMonth,setHistoryMonth,undo,setUndo,redo,setRedo,
    saveProgress,setSaveProgress,savingDocument,lastSavedWorkbook,sourceRef,liveConstruction,records,loadConstruction,loadConstructionRecords,quantityLoadError,commitQuantityRecords,
    stateRef,dirtyRef,revision,savedRevision,setSavedRevision,mounted,operation,pendingConstructionAssignments,draftNeedsSave,preparePayrollSnapshot,prepareDraft};
}

function openWorkbookPopup(source,name,title,{width=1480,height=860}={}){
  const features='popup=yes,width='+width+',height='+height+',resizable=yes,scrollbars=yes';
  const popup=window.open('',name,features)||(source!==window?source.open('',name,features):null);
  if(!popup)return null;
  popup.document.title=title;
  for(const style of source.document.head.querySelectorAll('style,link[rel="stylesheet"]')){
    popup.document.head.append(popup.document.importNode(style,true));
  }
  const container=popup.document.createElement('div');
  container.id='sheet-root';
  popup.document.body.replaceChildren(container);
  popup.focus();
  return {popup,container};
}

function workbookViewWindow(popup,container,id,initial){
  return {popup,container,id,initial,editor:{current:null},payment:{current:false},approved:{current:false}};
}

export default function LaborWorkbookWorkspace(props){
  const session=useLaborWorkbookSession(props);
  const contract=useLaborContractDraft(props.initialRows,props.initialSnapshot);
  const [views,setViews]=useState(()=>[workbookViewWindow(props.popup,props.container,1,props.reviewLink?.fromBoard ? {tab:'ledger'} : undefined)]);
  const liveViews=useRef(views),nextId=useRef(2);
  useDraftGuard({
    title: '노임 내역서', detail: props.projectName,
    busy: session.busy || contract.busy || Boolean(session.saveProgress && !session.saveProgress.error),
    dirty: () => session.dirtyRef.current || contract.dirty || liveViews.current.some(view => view.payment.current),
    save: () => liveViews.current.find(view => !view.popup.closed)?.saveBeforeLeaving?.() ?? false,
  });
  function updateViews(next){
    liveViews.current=next;
    setViews(next);
  }
  function removeView(view,{close=false}={}){
    if(!liveViews.current.includes(view))return;
    const remaining=liveViews.current.filter(item=>item!==view);
    view.approved.current=true;
    updateViews(remaining);
    if(close&&!view.popup.closed){
      const closeBridge=view.id===1?view.popup.desktopWorkbookClose:null;
      if(closeBridge)closeBridge.finish();
      else view.popup.close();
    }
    if(!remaining.length)props.onClose();
  }

  function openView(source,initial){
    const id=nextId.current;
    const view=openWorkbookPopup(source.popup,'laborWorkbookView-'+id+'-'+Date.now(),props.projectName+' · 내역서작성 ('+id+')');
    if(!view)return false;
    nextId.current++;
    updateViews([...liveViews.current,workbookViewWindow(view.popup,view.container,id,initial)]);
    return true;
  }

  useEffect(()=>{
    if(!props.focusRef)return;
    props.focusRef.current=()=>liveViews.current.find(view=>!view.popup.closed)?.popup.focus();
    return ()=>{props.focusRef.current=null;};
  },[props.focusRef]);
  useEffect(()=>{
    const listeners=views.map(view=>{
      const detach=()=>removeView(view);
      const stopActivity=trackSessionPopup(view.popup);
      view.popup.addEventListener('pagehide',detach);
      return ()=>{
        stopActivity();
        view.popup.removeEventListener('pagehide',detach);
      };
    });
    const timer=setInterval(()=>{
      for(const view of liveViews.current){if(view.popup.closed)removeView(view);}
    },300);
    return ()=>{clearInterval(timer);listeners.forEach(dispose=>dispose());};
  },[views,props.onClose]);
  useEffect(()=>()=>{
    queueMicrotask(()=>{
      if(session.mounted.current)return;
      for(const view of liveViews.current){
        if(view.id===1||view.popup.closed)continue;
        view.approved.current=true;
        view.popup.close();
      }
    });
  },[session.mounted]);

  return views.map(view=>{
    const content=<LaborWorkbookView key={view.id} {...props} popup={view.popup} session={session} contract={contract} windowView={view}
      getViews={()=>liveViews.current} openView={initial=>openView(view,initial)} closeView={()=>removeView(view,{close:true})}/>;
    return view.container?createPortal(content,view.container,view.id):content;
  });
}

function LaborWorkbookView(props) {
  const {popup,projectName,currentUserId,currentUserName,canManage,canCloseMonth=false,versions,onReadVersion,onSave,buildingConfigs=EMPTY_CONFIG,
    session,contract,windowView,getViews,openView,closeView}=props;
  const {persisted,setPersisted,monthConfigured,setMonthConfigured,state,setState,dirty,setDirty,busy:workbookBusy,setBusy,loadError,
    drafts,setDrafts,archives,setArchives,history,setHistory,historyMonth,setHistoryMonth,undo,setUndo,redo,setRedo,
    saveProgress,setSaveProgress,savingDocument,lastSavedWorkbook,sourceRef,liveConstruction,records,loadConstruction,loadConstructionRecords,quantityLoadError,commitQuantityRecords,
    stateRef,dirtyRef,revision,savedRevision,setSavedRevision,mounted,operation,pendingConstructionAssignments,draftNeedsSave,preparePayrollSnapshot,prepareDraft}=session;
  const {editor,payment:pendingPayment,approved,initial}=windowView;
  const busy=workbookBusy||contract.busy;
  const file=useRef(null);
  const preparedWorkerImport=useRef(null);
  useEffect(()=>()=>preparedWorkerImport.current?.worker.terminate(),[]);
  const isOnlyView=()=>{const views=getViews();return views.length===1&&views[0]===windowView;};
  const isPrimaryView=()=>getViews()[0]===windowView;
  const anyPendingPayment=()=>getViews().some(view=>view.payment.current);
  const [buildingSetupOpen,setBuildingSetupOpen]=useState(false);
  const [workerTarget,setWorkerTarget]=useState(null);
  const [workerImport,setWorkerImport]=useState(null);
  const [workerImportProgress,setWorkerImportProgress]=useState(null);
  const [cellFeedback,setCellFeedback]=useState(null);
  const [directLaborDialog,setDirectLaborDialog]=useState(null);
  const [teamLaborDialog,setTeamLaborDialog]=useState(null);
  const [paymentReview,setPaymentReview]=useState(null);
  const [constructionPrintAvailable,setConstructionPrintAvailable]=useState(false);
  const [monthlyRosterTarget,setMonthlyRosterTarget]=useState(null);
  const [laborAllocationTarget,setLaborAllocationTarget]=useState(null);
  const [tab,setTab]=useState(initial?.tab||'contract'),[sub,setSub]=useState(initial?.sub||''),[process,setProcess]=useState('P01');
  const [visibleTabs,setVisibleTabs]=useState(()=>LABOR_WORKBOOK_TABS.map(([id,label])=>({id,label})));
  const [error,setError]=useState(''),[toast,setToast]=useState(''),[closePreview,setClosePreview]=useState(false),[settings,setSettings]=useState(false);
  const [closeProgress,setCloseProgress]=useState(null);
  const [closeResult,setCloseResult]=useState(null);
  const [closeReviewCell,setCloseReviewCell]=useState(null);
  const workspaceRef=useRef(null);
  const focusAfterSheetChange=useRef(false),focusAfterLaborDialog=useRef(false);
  useEffect(()=>bindWorkbookMiddlePan(workspaceRef.current,popup),[popup]);
  useEffect(()=>{const warn=e=>{if((isOnlyView()&&dirtyRef.current||pendingPayment.current)&&!approved.current){e.preventDefault();e.returnValue='';}};popup.addEventListener('beforeunload',warn);return()=>popup.removeEventListener('beforeunload',warn);},[popup,getViews]);
  const displayed=history||state, editable=canManage&&!history&&!busy;
  const [approvalDialog,setApprovalDialog]=useState(false);
  const {approval,refresh:refreshApproval}=useLaborApproval(popup,projectName,persisted&&!history?state?.month:null,savedRevision);
  const unsaved=dirty||contract.dirty||!persisted;
  const closeBlock=laborCloseBlock({canCloseMonth,status:approval.status,dirty:unsaved});
  const feedbackFor=sheet=>!history&&cellFeedback?.sheet===sheet&&cellFeedback.draft===state?cellFeedback:undefined;
  const monthlyPayments=useMemo(()=>monthlyLaborPaymentGroups(displayed?.payments),[displayed?.payments]);
  const paymentHistory=useMemo(()=>closedConstructionPayments(archives,displayed?.month),[archives,displayed?.month]);
  function openPaymentReview(process='',gap=false){setPaymentReview({month:displayed.month,process,gap});}
  const loginName=currentUserName?.trim();
  const hasSignatureChange=snapshot=>Boolean(loginName&&snapshot.author!==loginName);
  const author=history?history.author:loginName||state?.author||'';
  const cachedConstruction=liveConstruction;
  const savedConstruction=state?.systemConstruction?.month===state?.month?state?.systemConstruction:null;
  const monthList=useMemo(()=>displayed?workbookMonths(displayed):[],[displayed]);
  const firstCostMonth=displayed&&costStartMonth(displayed,[...archives,...drafts].map(entry=>entry.month));
  const closedCostMonths=useMemo(()=>new Set(archives.map(entry=>entry.month)),[archives]);
  const viewId=sub||tab;
  const previousExpenseArchive=viewId==='split'&&state&&archives.find(entry=>nextMonth(entry.month)===state.month);
  const previousExpenseDraft=viewId==='split'&&state&&!previousExpenseArchive&&drafts.find(entry=>nextMonth(entry.month)===state.month);
  const previousExpenseMonth=(previousExpenseArchive||previousExpenseDraft)?.month;
  const previousExpensesImported=Boolean(state&&state.previousExpensesImportedFor===state.month);
  const constructionMap=tab==='construction'&&!sub;
  const [contractZoomTarget,setContractZoomTarget]=useState(null);
  const [selectionTarget,setSelectionTarget]=useState(null);
  const [constructionProcess,setConstructionProcess]=useState('');
  const processPreferences=useConstructionProcessPreferences(popup,projectName,currentUserId);
  const processLinks=useConstructionProcessLinks(projectName,constructionMap);
  const [teamManager,setTeamManager]=useState(false);
  const receiveCloseRequest=useEffectEvent(()=>requestClose());
  useEffect(()=>{
    const closeFromTitleBar=event=>{
      event.preventDefault();
      receiveCloseRequest();
    };
    popup.addEventListener('wooklim-workbook-close',closeFromTitleBar);
    const unsubscribe=windowView.id===1?popup.desktopWorkbookClose?.subscribe(()=>receiveCloseRequest()):undefined;
    return ()=>{
      unsubscribe?.();
      popup.removeEventListener('wooklim-workbook-close',closeFromTitleBar);
    };
  },[popup,windowView.id]);
  const zoomStorageKey='labor-sheet-zoom:'+projectName;
  const [sheetZooms,setSheetZooms]=useState(()=>readSheetZooms(popup,zoomStorageKey));
  const [temporaryZooms,setTemporaryZooms]=useState(()=>initial?.zoom?{[initial.zoom.key]:initial.zoom.value}:{});
  const zoomViewKey=sheet=>(historyMonth||'draft')+':'+sheet;
  function zoomForSheet(sheet){
    const workbookZoom=(windowView.id===1?displayed?.sheetSettings:initial?.sheetSettings)?.[sheet]?.zoom;
    const stored=temporaryZooms[zoomViewKey(sheet)]??sheetZooms[sheet]??workbookZoom;
    return Number.isFinite(stored)?clampZoom(stored):defaultSheetZoom(sheet);
  }
  const sheetZoom=zoomForSheet(viewId),teamZoom=zoomForSheet('teams');
  function changeSheetZoom(value,sheet=viewId){
    const next=clampZoom(typeof value==='function'?value(zoomForSheet(sheet)):value);
    setTemporaryZooms(current=>({...current,[zoomViewKey(sheet)]:next}));
    if(!editable||!isPrimaryView())return;
    setSheetZooms(current=>({...current,[sheet]:next}));
    // Zoom belongs to this device. It must never invalidate an approval.
  }
  useEffect(()=>{
    if(!isPrimaryView())return;
    try{popup.localStorage.setItem(zoomStorageKey,JSON.stringify(sheetZooms));}
    catch{/* In-session zoom remains available without browser storage. */}
  },[popup,zoomStorageKey,sheetZooms]);
  useEffect(()=>{
    if(tab==='contract')return;
    function zoomWithWheel(event){
      if(!event.ctrlKey||!event.deltaY)return;
      event.preventDefault();
      const sheet=event.target.closest?.('.lw-team-manager')?'teams':viewId;
      changeSheetZoom(value=>value+(event.deltaY<0?5:-5),sheet);
    }
    popup.addEventListener('wheel',zoomWithWheel,{passive:false});
    return()=>popup.removeEventListener('wheel',zoomWithWheel);
  },[popup,tab,viewId,sheetZoom,teamZoom,editable,historyMonth,displayed]);

  function openNewWindow(){
    if(!openView({tab,sub,zoom:{key:zoomViewKey(viewId),value:sheetZoom},contractZoom:editor.current?.zoom,
      sheetSettings:displayed?.sheetSettings})){
      setError('새 창을 열 수 없습니다. 이 사이트의 팝업을 허용해 주세요.');
    }
  }

  const formulaReferences=useMemo(()=>displayed?workbookFormulaReferences(displayed):null,[displayed]);
  const quantitySource=history?displayed?.systemConstruction:liveConstruction;
  const quantitySheet=useMemo(()=>viewId==='quantity'?workbookQuantitySheet(quantitySource):null,[viewId,quantitySource]);
  const {view,viewError}=useMemo(()=>{
    if(!displayed||tab==='contract'||(tab==='construction'&&!sub))return {view:null,viewError:''};
    try{return {view:workbookView(quantitySheet?{...displayed,quantitySheet}:displayed,viewId,monthList,{firstCostMonth,closedCostMonths}),viewError:''};}
    catch(e){return {view:null,viewError:e.message};}
  },[displayed,tab,sub,viewId,monthList,firstCostMonth,closedCostMonths,quantitySheet]);
  const rows=useMemo(()=>view?withCellFormulas(displayed,viewId,view.rows):[],[view,displayed,viewId]);
  const teamView=useMemo(()=>teamManager&&displayed?workbookView(displayed,'teams',monthList):null,[teamManager,displayed,monthList]);
  const teamRows=useMemo(()=>teamView?withCellFormulas(displayed,'teams',teamView.rows):[],[teamView,displayed]);
  const searchTabs=visibleTabs.filter(sheet=>sheet.id!=='construction');
  if(sub&&view&&!searchTabs.some(sheet=>sheet.id===sub))searchTabs.push({id:sub,label:view.name});
  function findInSheet(id,options){
    if(!displayed||id==='contract'||id==='construction')return [];
    const snapshot=id==='quantity'&&quantitySource
      ?{...displayed,quantitySheet:workbookQuantitySheet(quantitySource)}:displayed;
    const sheet=workbookView(snapshot,id,monthList,{firstCostMonth,closedCostMonths});
    return findLaborWorkbookSheet(snapshot,id,sheet,options,formulaReferences);
  }
  const dirtySet=value=>{dirtyRef.current=value;setDirty(value);};
  function changeSetting(sheet,key,value){
    const original=stateRef.current;
    if(!original||!editable)return;
    const previous=original.sheetSettings||{};
    const next={...original,sheetSettings:{...previous,[sheet]:{...previous[sheet],[key]:value}}};
    stateRef.current=next;setState(next);dirtySet(true);
  }
  function recordEdit(previous,next){
    setUndo(list=>[...list.slice(-19),previous]);
    setRedo([]);
    stateRef.current=next;
    setState(next);
    dirtySet(true);
    setError('');
  }
  function edit(fn,{propagate=false,linkedItems}={}){
    if(!editable||!stateRef.current)return;
    try{
      const previous=stateRef.current;
      recordEdit(previous,recalculateWorkbook(fn(clone(previous)),{linkedItems}));
    }catch(error){
      if(propagate)throw error;
      setError(error.message);
    }
  }
  function restore(which){const list=which==='undo'?undo:redo;if(!list.length||!editable)return;const previous=stateRef.current,next=list.at(-1);if(which==='undo'){setUndo(list.slice(0,-1));setRedo(r=>[...r,previous]);}else{setRedo(list.slice(0,-1));setUndo(r=>[...r,previous]);}stateRef.current=next;setState(next);setCellFeedback(null);dirtySet(true);}
  function recalculate(){
    if(!stateRef.current||history)return;
    try{
      const next=recalculateWorkbook(clone(stateRef.current));
      stateRef.current=next;
      setState(next);
      setCellFeedback(null);
      setError('');
      setToast('통합 문서의 수식을 다시 계산했습니다.');
    }catch(error){setError(error.message);}
  }
  function patch(changes,nextExtras,formats,sheet=viewId){
    if(!editable)return false;
    try{
      const current=stateRef.current;
      let next=clone(current);
      if(nextExtras)next.extraCells={...next.extraCells,[sheet]:nextExtras};
      for(const {key,value} of formats??[])next.formats[key]=value;
      if(sheet==='quantity'){
        if(!records||!quantitySheet)throw Error('세대 물량을 먼저 불러와 주세요.');
        let resolved=changes;
        if(changes.some(({value})=>typeof value==='string'&&value.trim().startsWith('='))){
          const scratch=patchWorkbookCells({...clone(current),quantitySheet:structuredClone(quantitySheet)},sheet,changes);
          const byId=new Map(scratch.quantitySheet.rows.map(row=>[row.id,row]));
          resolved=changes.map(change=>({...change,value:byId.get(change.id)?.[change.key]}));
        }
        next.quantityEdits=updateQuantityEdits(quantitySheet,records.unitQuantities,current.quantityEdits,resolved);
        next=recalculateWorkbook(next);
      }else next=patchWorkbookCells(next,sheet,changes);
      if(sheet==='teams'){
        const used=constructionTeamIdsInUse(current);
        const edited=new Set(changes.filter(change=>change.key==='process'||change.key==='name').map(change=>change.id));
        const previousTeams=new Map(current.teams.map(team=>[team.id,team]));
        for(const team of next.teams){
          if(!edited.has(team.id)||!used.has(team.id))continue;
          if(!String(team.process??'').trim()||!String(team.name??'').trim())throw Error(TEAM_DELETE_BLOCKED);
          if(team.process!==previousTeams.get(team.id)?.process)throw Error('배정 또는 지급에 사용 중인 팀의 공종은 변경할 수 없습니다.');
        }
        const teamCount=next.teams.length;
        pruneEmptyConstructionTeams(next,used);
        if(next.teams.length!==teamCount)next=recalculateWorkbook(next);
      }
      recordEdit(current,next);
      setCellFeedback(null);
      return true;
    }catch(error){
      const draft=stateRef.current,formula=error.workbookCell;
      if(error.attendanceRows){
        setCellFeedback({draft,sheet,attendanceRows:error.attendanceRows});
      }else if(formula){
        const splitRow=sheet==='split'&&['expenses','adjustments'].includes(formula.sheet);
        if(formula.sheet===sheet||splitRow){
          const rowId=splitRow?formula.sheet+':'+formula.rowId:formula.rowId;
          const edited=changes.some(change=>String(change.id)===rowId&&change.key===formula.key);
          setCellFeedback({draft,sheet,formula:{...formula,rowId,attemptedExpression:edited?formula.expression:undefined}});
          setError('');
          return false;
        }
        setCellFeedback(null);
      }else setCellFeedback(null);
      setError(error.message);
      return false;
    }
  }
  function updateExtraCells(sheet,cells){
    return edit(next=>{next.extraCells={...next.extraCells,[sheet]:cells};return next;});
  }
  function updateFormats(sheet,changes,cells){
    return edit(next=>{
      for(const {key,value} of changes)next.formats[key]=value;
      if(cells)next.extraCells={...next.extraCells,[sheet]:cells};
      return next;
    });
  }
  function addConstructionTeam(previous,processCode=previous?.process||process){
    if(!editable)return;
    if(!PROCESS_OPTIONS.some(option=>option.value===processCode))return;
    const current=stateRef.current;
    const colors=CONSTRUCTION_TEAM_COLORS;
    const existing=current.teams.filter(team=>team.process===processCode);
    const usedColors=new Set(existing.map(team=>team.color));
    const color=(colors.find(option=>!usedColors.has(option.value))||colors[existing.length%colors.length]).value;
    const id=uid();
    edit(next=>{
      const index=next.teams.findIndex(team=>team.id===previous?.id);
      next.teams.splice(index<0?next.teams.length:index+1,0,{id,process:processCode,name:'',color});
      return next;
    });
    return id;
  }
  function appendPayment(previous){
    if(!editable)return;
    const id=uid();
    edit(next=>{
      next.payments.push({id,process:previous?.process||process,team:'',name:'',quantity:'',amount:'',cut:1});
      return next;
    });
    return id;
  }
  function add(count=1){if(viewId==='payroll'){setWorkerTarget('new');return;}edit(next=>{for(let i=0;i<Math.min(100,Number(count)||1);i++){let row={id:uid()};if(viewId==='payroll')row={...row,workerId:'',process:'',rate:'',days:[]};if(viewId==='units')row={...row,building:'',floor:'',unit:'',type:'',quantities:{},status:{},teams:{}};if(viewId==='payments')row={...row,process,team:'',name:'',quantity:'',amount:'',cut:1};next[viewId].push(row);}return next;});}
  function remove(id,sheet=viewId){
    if(!editable)return false;
    if(sheet==='teams'&&constructionTeamIdsInUse(stateRef.current).has(id)){setError(TEAM_DELETE_BLOCKED);return false;}
    edit(next=>{
      if(sheet==='workers'&&next.payroll.some(r=>r.workerId===id))throw Error('일용명세서에 사용 중인 근로자입니다. 명세서 행을 먼저 삭제하세요.');
      if(sheet==='units'&&Object.values(next.units.find(u=>u.id===id)?.status||{}).some(v=>n(v)!==0))throw Error('시공이 기록된 세대는 삭제할 수 없습니다.');
      return removeWorkbookRows(next,sheet,new Set([String(id)]));
    });
  }
  function runSaveProgress(save){
    if(savingDocument.current)return savingDocument.current;
    const report=(percent,detail)=>setSaveProgress({percent,detail});
    // Show progress only after any approval reset confirmation has closed.
    const task=(async()=>{
      try{
        const result=await save(report);
        report(100,'변경한 내용을 저장했습니다.');
        await new Promise(resolve=>setTimeout(resolve,100));
        flushSync(()=>setSaveProgress(null));
        return result;
      }catch(error){
        if(error.saveCancelled)setSaveProgress(null);
        else setSaveProgress(previous=>({percent:previous?.percent??0,detail:'저장을 완료하지 못했습니다.',error:error.message||String(error)}));
        throw error;
      }finally{savingDocument.current=null;}
    })();
    savingDocument.current=task;
    return task;
  }
  async function saveWorkspace(report=()=>{}){
    if(!stateRef.current)throw Error('노임 문서를 아직 불러오지 못했습니다.');
    if(!monthConfigured)throw Error('상단에서 시작월을 먼저 선택해 주세요.');
    const original=stateRef.current;
    const {quantityEdits,...document}=original;
    const changedQuantities=Object.values(quantityEdits??{});
    const source=changedQuantities.length?buildConstructionSource({...records,buildingConfigs,month:original.month,quantityEdits}):
      sourceRef.current?.month===original.month?sourceRef.current:original.systemConstruction;
    // A different closer must not overwrite the approved author or construction snapshot.
    const underReview=['pending','approved'].includes(approval.status);
    if(!dirtyRef.current&&!changedQuantities.length&&
      (underReview||['loading','stale','error'].includes(approval.status)))return original;
    if(underReview&&!await confirmIn(popup,'저장하면 기존 결재가 취소되어 다시 결재를 받아야 합니다. 변경 내용을 저장하시겠습니까?')){
      throw Object.assign(Error('저장을 취소했습니다. 변경 내용은 작성 화면에 남아 있습니다.'),{saveCancelled:true});
    }
    report(15,'노임 문서를 확인하고 있습니다.');
    if(original===lastSavedWorkbook.current&&source===original.systemConstruction&&!draftNeedsSave.current&&!hasSignatureChange(original))return original;
    const snapshot={
      ...document,systemConstruction:source,
      ...(loginName&&{author:loginName}),
    };
    const pendingAtSave=new Map(pendingConstructionAssignments.current);
    const issues=validateWorkbook(snapshot);if(issues.length)throw Error(issues.join('\n'));
    report(45,'노임 문서를 서버에 저장하고 있습니다.');
    const construction=await packConstructionSource(source);
    const args={p_project:projectName,p_snapshot:{...serializeExpenseCategories(snapshot),systemConstruction:construction},
      p_expected_revision:revision.current};
    const {data,error:failure,status}=await (changedQuantities.length
      ?supabase.rpc('save_labor_workbook_with_quantities_v1',{...args,p_changes:changedQuantities})
      :supabase.rpc('save_labor_workbook_v1',args));
    if(failure?.code==='57014')throw Error('문서 저장 시간이 초과되었습니다. 다시 저장해 주세요.');
    if(failure)throw Object.assign(new Error(failure.message),failure,{status});
    if(changedQuantities.length){
      commitQuantityRecords(quantityEdits);
      const rebase=list=>list.map(entry=>({...entry,quantityEdits:rebaseQuantityEdits(entry.quantityEdits,quantityEdits)}));
      setUndo(rebase);
      setRedo(rebase);
    }
    draftNeedsSave.current=false;
    if(underReview)notifyLaborApprovalChange();
    for(const [key,change] of pendingAtSave){
      if(pendingConstructionAssignments.current.get(key)===change)pendingConstructionAssignments.current.delete(key);
    }
    revision.current=data.revision;setSavedRevision(revision.current);lastSavedWorkbook.current=snapshot;setPersisted(true);if(stateRef.current===original){stateRef.current=snapshot;setState(snapshot);dirtySet(false);}return snapshot;
  }
  async function saveBoth(snapshot,{showProgress=true}={}){
    if(anyPendingPayment())throw Error('입력한 노무지급 내역을 먼저 문서에 반영해 주세요.');
    const save=async(report=()=>{})=>{
      const current=stateRef.current;
      if(current&&(dirtyRef.current||monthConfigured&&(sourceRef.current?.month===current.month||!history&&(hasSignatureChange(current)||draftNeedsSave.current))))await saveWorkspace(report);
      report(78,'계약·실행내역을 저장하고 있습니다.');
      return onSave(snapshot);
    };
    return showProgress?runSaveProgress(save):save();
  }
  async function action(fn){if(operation.current||contract.busyRef.current)return;operation.current=true;setBusy(true);setError('');try{await fn();}catch(e){if(e.saveCancelled)setToast(e.message);else setError(e.message);}finally{operation.current=false;if(mounted.current)setBusy(false);}}
  async function saveAll({showProgress=true}={}){
    if(anyPendingPayment())throw Error('입력한 노무지급 내역을 먼저 문서에 반영해 주세요.');
    if(contract.dirty){
      const ok=await editor.current.save({showProgress});
      if(!ok)throw Error('계약·실행내역 저장을 완료하지 못했습니다.');
    }else if(showProgress)await runSaveProgress(saveWorkspace);
    else await saveWorkspace();
    setToast('노임 문서를 저장했습니다.');
  }
  useLayoutEffect(()=>{
    windowView.saveBeforeLeaving=async()=>{
      if(!canManage||operation.current||contract.busyRef.current||savingDocument.current)return false;
      popup.focus();
      let saved=false;
      await action(async()=>{
        await saveAll();
        saved=!dirtyRef.current&&!anyPendingPayment();
      });
      return saved;
    };
    return ()=>{delete windowView.saveBeforeLeaving;};
  });
  async function saveFromWorksheet(){
    await action(saveAll);
    const {document}=popup;
    const focused=document.activeElement;
    if(mounted.current&&(focused===document.body||focused?.closest('.lw-title-document-actions')))focusCurrentSheet();
  }
  function saveFromGrid(event){
    event.preventDefault();
    event.stopPropagation();
    if(!editable)return;
    const focused=popup.document.activeElement;
    if(focused?.matches('input, select, textarea')){
      flushSync(()=>focused.blur());
      focusCurrentSheet();
    }
    saveFromWorksheet();
  }
  function finish(){approved.current=true;closeView();}
  function confirmDiscardPayment(){
    return !pendingPayment.current||confirmIn(popup, '아직 반영하지 않은 노무지급 입력을 버리시겠습니까?');
  }
  async function requestClose(){
    if(operation.current||savingDocument.current||editor.current?.busy||editor.current?.closing)return;
    const focused=popup.document.activeElement;
    if(focused?.matches('input, select, textarea')){
      const grid=focused.closest('.sheet-scroll, .lw-grid-scroll');
      flushSync(()=>focused.blur());
      if(popup.document.activeElement===popup.document.body)grid?.focus({preventScroll:true});
    }
    if(!isOnlyView()){
      if(await confirmDiscardPayment())finish();
      return;
    }
    editor.current?.close({pendingPayment:pendingPayment.current});
  }
  async function synchronize(){const latest=versions[0];if(!latest)throw Error('계약·실행내역을 먼저 시스템에 적용하세요.');const data=await onReadVersion(latest.id);edit(next=>syncBasis(next,data,latest.id));setToast('적용된 계약·실행내역을 노임 문서에 연결했습니다.');}
  async function loadHistory(month){
    if(!month){setHistory(null);setHistoryMonth('');return;}
    const {data,error:failure}=await supabase.from('labor_workbook_months').select('snapshot')
      .eq('project_name',projectName).eq('month',month).single();
    if(failure)throw failure;
    const snapshot=await preparePayrollSnapshot(await restoreWorkbookConstruction(data.snapshot),archives,{removeCarryover:false});
    setHistory(upgradeWorkbookWorksheetLayouts(upgradeWorkbookProcessStandard(restoreExpenseCategories(snapshot))));
    setHistoryMonth(month);
    setSub('');
  }
  function requireSavedDocument(transition){
    if(anyPendingPayment())throw Error('노무지급 입력을 문서에 반영하거나 Esc로 취소해 주세요.');
    if(dirtyRef.current||contract.dirty||!persisted)throw Error(transition+' 전에 문서 저장을 눌러 주세요.');
  }
  async function moveMonth(month){
    const current=stateRef.current;
    if(!current||!month||(monthConfigured&&month===(historyMonth||current.month)))return;
    if(!persisted){
      const next=recalculateWorkbook({...current,month,systemConstruction:undefined});
      stateRef.current=next;setState(next);setMonthConfigured(true);sourceRef.current=null;setUndo([]);setRedo([]);dirtySet(true);
      return;
    }
    if(!history)requireSavedDocument('작성월을 바꾸기');
    if(archives.some(row=>row.month===month)){await loadHistory(month);return;}
    const previous=stateRef.current.month;
    const {data,error:failure}=await supabase.rpc('switch_labor_workbook_month_v1',{p_project:projectName,p_month:month,p_expected_revision:revision.current});
    if(failure)throw failure;
    const snapshot=await restoreWorkbookConstruction(data.snapshot);
    const cleaned=await preparePayrollSnapshot(snapshot,archives);
    data.snapshot=prepareDraft(cleaned,cleaned!==snapshot);stateRef.current=data.snapshot;lastSavedWorkbook.current=data.snapshot;setState(data.snapshot);revision.current=data.revision;setSavedRevision(revision.current);
    setDrafts(list=>[...list.filter(row=>row.month!==previous),{month:previous}]);
    setHistory(null);setHistoryMonth('');sourceRef.current=null;setUndo([]);setRedo([]);setSub('');setWorkerTarget(null);dirtySet(false);
    setToast(month.replace('-','년 ')+'월 작성본을 열었습니다.');
  }
  async function requestApproval(approvers){
    if(!editable||operation.current||savingDocument.current||!canRequestLaborApproval(approval.status)){
      throw Error('문서 상태와 작성 권한을 확인하세요.');
    }
    requireSavedDocument('결재 요청');
    operation.current=true;
    setBusy(true);
    try{
      const original=stateRef.current;
      const source=await loadConstruction(true);
      if(original!==stateRef.current||savedRevision!==revision.current)throw Error('문서가 변경되었습니다. 다시 시도하세요.');
      sourceRef.current=source;
      const snapshot=await saveWorkspace();
      if(stateRef.current!==snapshot||dirtyRef.current)throw Error('변경된 문서를 다시 저장하세요.');
      const {error:failure}=await supabase.rpc('submit_labor_approval_v1',{
        p_project:projectName,p_month:snapshot.month,p_revision:revision.current,
        p_posting:costPosting(snapshot),p_approvers:approvers,
      });
      if(failure)throw failure;
      setApprovalDialog(false);
      setToast('노임 내역서 결재를 요청했습니다.');
      notifyLaborApprovalChange();
    }finally{
      operation.current=false;
      if(mounted.current)setBusy(false);
    }
  }
  const monthControls=displayed&&<div className="lw-month-controls">
    <LaborMonthNavigation popup={popup} month={displayed.month} activeMonth={state.month} drafts={drafts} archives={archives}
      unconfigured={!monthConfigured} disabled={busy||!canManage} onChange={month=>action(()=>moveMonth(month))}/>
    {!history&&<button type="button" disabled={busy||approval.status==='loading'||(!canManage&&approval.status==='draft')}
      onClick={()=>{
        if(approval.status==='error'){refreshApproval();return;}
        if(approval.status==='stale'){setError('저장본이 변경됐습니다. 문서를 다시 열어 주세요.');return;}
        setApprovalDialog(true);
      }} title={approval.message||'노임 내역서 결재 순서 및 상태 확인'}>
      {!canManage&&canRequestLaborApproval(approval.status)?'결재 현황':laborApprovalLabel[approval.status]}
    </button>}
    <button type="button" disabled={!editable||Boolean(closeBlock)} title={closeBlock||'월마감'}
      onClick={()=>{setError('');setClosePreview(true);}}>월마감</button>
  </div>;
  async function closeMonth(){
    if(!canCloseMonth||!editable)throw Error('현재 문서를 월마감할 권한이 없습니다.');
    if(closeBlock)throw Error(closeBlock);
    requireSavedDocument('월마감');
    const report=(percent,detail)=>setCloseProgress({percent,detail});
    try{
      // Use exactly the saved, approved version.
      report(65,'이월할 시공현황과 노임 지급액을 확인하고 있습니다.');
      const closing=stateRef.current;
      const issues=validateWorkbook(closing,{closing:true});if(issues.length)throw Error(issues.join('\n'));
      const posting=costPosting(closing);
      report(80,'서버에서 마감본을 저장하고 다음 달로 이월하고 있습니다.');
      const data=await submitWorkbookMonthClose(supabase,{
        project:projectName,month:closing.month,revision:revision.current,posting,
      },()=>report(92,'서버에 저장된 마감 결과를 확인하고 있습니다.'));
      const restored=await restoreWorkbookConstruction(data.snapshot);
      const normalized=normalizePayrollPrintRows(restored,closing.payroll);
      const next=prepareDraft(normalized,normalized!==restored);
      stateRef.current=next;
      lastSavedWorkbook.current=next;
      revision.current=data.revision;setSavedRevision(revision.current);
      setState(next);
      dirtySet(false);
      setUndo([]);
      setRedo([]);
      setArchives(list=>[{
        month:data.closed_month,closed_at:data.closed_at??new Date().toISOString(),
        payments:data.closed_payments??closing.payments,
      },...list.filter(row=>row.month!==data.closed_month)]);
      setClosePreview(false);
      setCloseResult({month:data.closed_month,nextMonth:next.month,
        summary:data.close_summary??{...monthCloseAmounts(closing),paymentAmount:splitTotals(closing).total}});
    }finally{
      setCloseProgress(null);
    }
  }
  async function importPreviousExpenses(){
    if(!previousExpenseMonth||previousExpensesImported)return;
    const targetMonth=stateRef.current.month;
    const table=previousExpenseArchive?'labor_workbook_months':'labor_workbook_drafts';
    const {data,error:failure}=await supabase.from(table).select('expenses:snapshot->expenses')
      .eq('project_name',projectName).eq('month',previousExpenseMonth).maybeSingle();
    if(failure)throw failure;
    const current=stateRef.current;
    if(current.month!==targetMonth||current.previousExpensesImportedFor===targetMonth)return;
    if(!data?.expenses?.length){
      setToast('전월에 불러올 경비 내역이 없습니다.');
      return;
    }
    const additions=previousExpenseRows(current.expenses,data.expenses);
    if(!additions.length){
      setToast('전월 경비에서 추가할 항목이 없습니다.');
      return;
    }
    edit(next=>({...next,expenses:[...next.expenses,...additions],previousExpensesImportedFor:targetMonth}),{propagate:true});
    setToast(`전월 경비 ${additions.length}건을 불러왔습니다. 이번 달 금액을 입력해 주세요.`);
  }
  function runWorkerImportProgress(detail,task){
    return action(async()=>{
      let percent=10;
      const report=(position,message)=>{
        percent=position;
        setWorkerImportProgress({percent,detail:message});
      };
      flushSync(()=>report(percent,detail));
      try{
        // Allow the progress dialog to paint before parsing or applying changes.
        await new Promise(resolve=>setTimeout(resolve,32));
        if(popup.closed)return;
        await task(report);
        setWorkerImportProgress(null);
      }catch(error){
        setWorkerImportProgress({percent,detail:'근로자 엑셀을 처리하지 못했습니다.',error:error.message||String(error)});
      }
    });
  }
  function discardPreparedWorkerImport(){
    preparedWorkerImport.current?.worker.terminate();
    preparedWorkerImport.current=null;
  }
  function chooseWorkerWorkbook(){
    if(!file.current)return;
    discardPreparedWorkerImport();
    preparedWorkerImport.current=prepareLaborExcelImport();
    file.current.click();
  }
  async function upload(event){
    const selected=event.target.files?.[0];
    event.target.value='';
    if(!selected||!editable){discardPreparedWorkerImport();return;}
    if(viewId==='workers'){
      try{
        await runWorkerImportProgress('근로자 엑셀 파일을 읽고 있습니다.',async report=>{
          const prepared=preparedWorkerImport.current;
          preparedWorkerImport.current=null;
          const imported=await readWorkerFile(selected,report,prepared||undefined);
          if(popup.closed)return;
          report(85,'기존 근로자 정보와 비교하고 있습니다.');
          const workers=stateRef.current.workers;
          setWorkerImport({workers,imported,review:reviewWorkerImport(workers,imported),version:0});
        });
      }finally{discardPreparedWorkerImport();}
      return;
    }
    await action(async()=>{
      if(viewId==='quantity'){
        const changes=await readWorkbookQuantities(selected,quantitySheet);
        const current=stateRef.current;
        const next=updateQuantityEdits(quantitySheet,records.unitQuantities,current.quantityEdits,changes);
        edit(state=>({...state,quantityEdits:next}),{propagate:true});
        setToast(`${changes.length.toLocaleString()}개 물량을 불러왔습니다. 문서 저장으로 확정하세요.`);
        return;
      }
      const imported=await readLaborInput(selected,viewId);
      edit(next=>{
        if(next.units.some(unit=>Object.values(unit.status||{}).some(value=>n(value)!==0)))
          throw Error('시공기록이 있어 물량을 교체할 수 없습니다. 물량DB에서 직접 수정하세요.');
        next.units=imported;
        return next;
      });
    });
  }
  function applyWorkerImportReview(selected){
    if(!editable||!workerImport)return;
    return runWorkerImportProgress('선택한 근로자 정보를 확인하고 있습니다.',report=>{
      const workers=stateRef.current.workers;
      if(workers!==workerImport.workers){
        setWorkerImport({...workerImport,workers,review:reviewWorkerImport(workers,workerImport.imported),error:'',
          version:workerImport.version+1});
        return;
      }
      try{
        report(75,'선택한 근로자 정보를 문서에 반영하고 있습니다.');
        edit(next=>{
          next.workers=applyWorkerImport(next.workers,workerImport.review,selected);
          return next;
        },{propagate:true});
        setWorkerImport(null);
        setToast('근로자 정보를 반영했습니다. 문서 저장으로 확정하세요.');
      }catch(error){setWorkerImport({...workerImport,error:error.message});}
    });
  }
  function focusCurrentSheet(){
    const workspace=workspaceRef.current;
    const selector=teamManager?'.lw-team-manager .lw-grid-scroll':
      tab==='contract'?'.lw-contract .sheet-scroll':'.lw-main .lw-grid-scroll,.lw-main .lw-construction-grid table';
    const sheet=workspace?.querySelector(selector);
    (sheet?.querySelector('input.lw-ime-ready')??sheet??workspace?.querySelector('.lw-tabs [aria-current="page"]'))?.focus({preventScroll:true});
  }
  function openSubSheet(next){
    if(next===sub){focusCurrentSheet();return;}
    focusAfterSheetChange.current=true;
    setSub(next);
  }
  function openArchivedPaymentSheet(month){
    action(async()=>{
      await moveMonth(month);
      openSubSheet('payments');
    });
  }
  async function go(next,{keyboard=false}={}){
    if(busy||pendingPayment.current&&!await confirmDiscardPayment())return false;
    if(next===tab&&!sub&&!teamManager){
      if(!keyboard)focusCurrentSheet();
      return false;
    }
    if(keyboard&&next!==tab){
      const focused=popup.document.activeElement;
      if(focused?.matches('input,select,textarea'))flushSync(()=>focused.blur());
    }
    focusAfterSheetChange.current=true;
    setTab(next);setSub('');setTeamManager(false);setError('');
    return true;
  }
  useLayoutEffect(()=>{
    if(!focusAfterSheetChange.current)return;
    focusAfterSheetChange.current=false;
    focusCurrentSheet();
  },[tab,sub,teamManager]);
  useLayoutEffect(()=>{
    if(directLaborDialog||!focusAfterLaborDialog.current)return;
    focusAfterLaborDialog.current=false;
    focusCurrentSheet();
  },[directLaborDialog]);
  function closeLaborDialog(){
    focusAfterLaborDialog.current=true;
    setDirectLaborDialog(null);
  }
  async function validateBuildingChanges(changes){
    const removed=new Set(changes.flatMap(({building_name,expected_config,config_json})=>{
      if(!expected_config)return [];
      const next=getBuildingCellKeys(building_name,config_json);
      return [...getBuildingCellKeys(building_name,expected_config)].filter(key=>!next.has(key));
    }));
    if(!removed.size)return;
    const {unitQuantities}=await loadConstructionRecords(true);
    const current=stateRef.current;
    const assignments=[...Object.keys(current.constructionTeams||{}),...current.payments.flatMap(constructionPaymentKeys)];
    const inUse=assignments.some(key=>{
      try{
        const [building,unit]=JSON.parse(key);
        return removed.has(getCellKey(building,unit));
      }catch{return false;}
    })||applyQuantityEdits(unitQuantities,current.quantityEdits).some(row=>row.quantity!=null&&removed.has(getCellKey(row.building,row.unit)));
    if(inUse)throw Error('물량·시공팀 배정·지급 내역이 연결된 세대는 기존 호수를 유지해 주세요.');
  }
  function assignConstructionTeams(units,process,team,{batch=false}={}){
    const current=stateRef.current;
    if(!editable||!units.length||processLinks.status!=='ready')return false;
    const teamProcess=constructionPaymentProcess(process,processLinks.links);
    if(!teamProcess||team&&!current.teams.some(item=>item.id===team&&item.process===teamProcess))return false;
    const requestedKeys=new Set(units.map(unit=>constructionAssignmentKey(unit,process)));
    const keys=new Set([...requestedKeys].filter(key=>!paymentHistory.paidKeys.has(key)));
    if(!keys.size)return false;
    if(current.payments.some(row=>row.team!==team&&constructionPaymentKeys(row).some(key=>keys.has(key)))){
      setError('이미 지급 행이 있는 세대의 배정은 해당 지급 행을 먼저 정리해 주세요. 선택한 세대는 모두 기존 배정을 유지합니다.');
      return false;
    }
    const month=team?current.month:undefined;
    const changedKeys=[...keys].filter(key=>(current.constructionTeams?.[key]||'')!==team||
      current.constructionAssignmentMonths?.[key]!==month);
    if(!changedKeys.length)return true;
    edit(next=>{
      for(const key of changedKeys)setConstructionTeam(next,key,team,month);
      return next;
    });
    if(stateRef.current===current)return false;
    const pending=pendingConstructionAssignments.current;
    const batchId=Symbol();
    for(const key of changedKeys){
      const assigned=current.constructionTeams?.[key]||'';
      const assignedMonth=current.constructionAssignmentMonths?.[key];
      const earlier=pending.get(key);
      const continues=earlier?.team===assigned&&earlier.month===assignedMonth;
      const previous=continues?earlier.previous:assigned;
      const previousMonth=continues?earlier.previousMonth:assignedMonth;
      if(previous===team&&previousMonth===month)pending.delete(key);
      else pending.set(key,{previous,previousMonth,team,month,teamProcess,batchId,batch});
    }
    const excluded=requestedKeys.size-keys.size;
    setToast(`${keys.size}세대 시공팀 ${team?'지정':'해제'}${excluded?` · 기지급 ${excluded}세대 제외`:''} · 문서 저장으로 확정`);
    return true;
  }
  function cancelConstructionAssignments({includeSingle=false}={}){
    const pending=pendingConstructionAssignments.current;
    if(!editable||savingDocument.current||!pending.size)return false;
    const cancellable=[...pending].filter(([,change])=>includeSingle||change.batch);
    const current=stateRef.current;
    const paidKeys=new Set(current.payments.flatMap(constructionPaymentKeys));
    const teamProcesses=new Map(current.teams.map(team=>[team.id,team.process]));
    const changes=cancellable.filter(([key,{team,month}])=>
      !paidKeys.has(key)&&(current.constructionTeams?.[key]||'')===team&&current.constructionAssignmentMonths?.[key]===month);
    if(changes.length){
      edit(next=>{
        for(const [key,{previous,previousMonth,teamProcess}] of changes){
          const retained=teamProcesses.get(previous)===teamProcess?previous:'';
          setConstructionTeam(next,key,retained,previousMonth);
        }
        return next;
      });
      if(stateRef.current===current)return false;
      const saved=lastSavedWorkbook.current;
      if(saved){
        const {systemConstruction:_source,constructionTeams:teams={},constructionAssignmentMonths:months={},...body}=stateRef.current;
        const {systemConstruction:_savedSource,constructionTeams:savedTeams={},constructionAssignmentMonths:savedMonths={},...savedBody}=saved;
        const sameAssignments=[[teams,savedTeams],[months,savedMonths]].every(([current,previous])=>{
          const keys=Object.keys(current);
          return keys.length===Object.keys(previous).length&&keys.every(key=>current[key]===previous[key]);
        });
        if(sameAssignments&&JSON.stringify(body)===JSON.stringify(savedBody))dirtySet(false);
      }
      setToast('문서에 반영하지 않은 시공팀 배정을 취소했습니다.');
    }
    for(const [key] of cancellable)pending.delete(key);
    return changes.length>0;
  }
  function cancelConstructionPayments({month,monthUnits,selection,requests,process}){
    if(!editable||history||savingDocument.current||stateRef.current?.month!==month){
      throw Error('현재 작성월에서 지급을 취소해 주세요.');
    }
    let keys;
    edit(next=>{
      keys=removeConstructionPayments(next,monthUnits,selection,requests,process,paymentHistory.paidKeys);
      return next;
    },{propagate:true});
    return keys;
  }
  function applyConstructionPayments({month,monthUnits,selection,updates,process}){
    if(!editable||processLinks.status!=='ready'||stateRef.current?.month!==month)throw Error('현재 작성월에서 노무지급 내역을 다시 열어 주세요.');
    edit(next=>applyConstructionPaymentAmounts(next,monthUnits,selection,updates,process,paymentHistory.paidKeys),{propagate:true});
    const pending=pendingConstructionAssignments.current;
    if(!pending.size)return;
    // A reflected payment also finalizes the rest of its batch, including units outside the pay period.
    const reflectedBatches=new Set();
    for(const row of stateRef.current.payments){
      for(const key of constructionPaymentKeys(row)){
        const change=pending.get(key);
        if(change?.team===row.team)reflectedBatches.add(change.batchId);
      }
    }
    for(const [key,change] of pending){
      if(reflectedBatches.has(change.batchId))pending.delete(key);
    }
  }
  function openTeamManager(processCode){
    if(processCode)setProcess(processCode);
    setError('');
    setTeamManager(true);
  }
  function closeTeamManager(){
    setTeamManager(false);
    setError('');
  }
  const addable=['workers','payroll','expenses','adjustments','units','specialFloors','payments'].includes(viewId);
  const closeIssues=closePreview&&state?[closeBlock,...validateWorkbook(state,{closing:true})].filter(Boolean):[];
  const closeSummary=useMemo(()=>{
    if(!closePreview||!state)return null;
    const ledger=ledgerRows(state);
    const amounts=monthCloseAmounts(state,ledger);
    return {...amounts,paymentAmount:splitTotals(state).total,
      overruns:ledger.map(row=>monthCloseQuantityOverrun(row,amounts.outsideEntries)).filter(Boolean),
      executionOnly:ledger.filter(row=>row.currentAmount&&!amounts.outsideEntries.has(row.id)&&!n(row.contract_quantity)&&!n(row.contract_amount)),
    };
  },[closePreview,state]);
  async function openCloseReviewCell(sheet,rowId,key){
    if(viewId!==sheet&&!await go(sheet))return;
    setClosePreview(false);
    setCloseReviewCell({sheet,rowId,key});
  }
  const payrollTotals=useMemo(()=>viewId==='payroll'&&view?payrollSummary(displayed):null,[view,viewId,displayed]);
  const processSubtotal=viewId==='process'?view?.rows.at(-1):null;
  function openPayrollTeamPayment(payrollId){
    const paymentIds=displayed.payments.filter(payment=>history||!constructionPaymentKeys(payment)
      .some(key=>paymentHistory.paidKeys.has(key))).map(row=>row.id);
    setTeamLaborDialog({paymentIds,payrollId});
  }
  function applyTeamPaymentLinks(change){
    if(!editable||teamLaborDialog?.readOnly)throw Error('현재 작성월에서 시공팀 지급 내역을 연결해 주세요.');
    const linkedItems=new Set([...(change.expected?.ledgerLinks??[]),...change.ledgerLinks].map(link=>link.itemId));
    edit(next=>setTeamLedgerLinks(next,change),{propagate:true,linkedItems});
    setTeamLaborDialog(null);
    setToast('시공팀 지급과 내역서 연결을 문서에 반영했습니다.');
  }
  function applyLaborAssignments(changes){
    if(!editable)throw Error('작성 중인 문서에서 원가를 지정해 주세요.');
    const linkedItems=new Set();
    const previousIssues=teamLaborReconciliation(stateRef.current).issues;
    edit(next=>{
      const payroll=new Map(next.payroll.map(row=>[row.id,row]));
      const payouts=changes.some(change=>change.payout!==undefined)
        ?new Map(payrollAllocationRows(next).map(row=>[row.id,row.payout])):null;
      const ledgerIds=new Set(next.basis.map(item=>item.id));
      for(const {id,expected,payout,assignment} of changes){
        const row=payroll.get(id);
        if(!row||payouts&&(Math.abs(payouts.get(id)-payout)>0.000001||JSON.stringify(row.directLabor)!==JSON.stringify(expected))){
          throw Error('선택한 행의 지급액이나 원가 지정이 변경되었습니다. 지정 창을 다시 열어 주세요.');
        }
        if(assignment?.posting==='linked'&&assignment.ledgerLinks.some(link=>!ledgerIds.has(link.itemId))){
          throw Error('연결한 내역서 품목이 변경되었습니다. 품목을 다시 선택해 주세요.');
        }
        for(const current of [row.directLabor,assignment]){
          if(current?.posting==='linked')for(const {itemId} of current.ledgerLinks??[])linkedItems.add(itemId);
        }
        if(assignment)row.directLabor=assignment;
        else delete row.directLabor;
      }
      const issue=teamLaborReconciliation(next).issues.find(message=>!previousIssues.includes(message));
      if(issue)throw Error(issue);
      return next;
    },{propagate:true,linkedItems});
    closeLaborDialog();
  }
  function applyLaborAllocation(changes){
    applyLaborAssignments(changes);
    setToast(changes.length+'개 행의 노무비 배분을 반영했습니다.');
  }
  function applyExpenseLedgerLinks(changes){
    if(!editable)throw Error('작성 중인 문서에서 경비를 연결해 주세요.');
    const linkedItems=new Set(changes.flatMap(change=>[...change.expected,...change.links].map(link=>link.itemId)));
    edit(next=>setExpenseLedgerLinks(next,changes),{propagate:true,linkedItems});
    closeLaborDialog();
    setToast(changes.length+'건의 경비 연결을 문서에 반영했습니다.');
  }
  function applyPayrollDeductions(id,expected,entries){
    if(!editable)throw Error('작성 중인 문서에서 공제 내역을 입력해 주세요.');
    edit(next=>setPayrollDeductions(next,id,expected,entries),{propagate:true});
    closeLaborDialog();
    setToast('공제 내역을 노임현황 갑지와 노임분할표에 반영했습니다.');
  }
  const sheetTools=displayed&&({
    cost:<button type="button" disabled={busy} onClick={()=>go('process')}>공종별집계</button>,
    process:<button type="button" disabled={busy} aria-haspopup="dialog" onClick={()=>setDirectLaborDialog({sheet:'process'})}>관련 공종 조회</button>,
    payroll:<>
      <div className="lw-payroll-tools" ref={setLaborAllocationTarget}/>
      <button type="button" disabled={busy} aria-haspopup="dialog" onClick={()=>setDirectLaborDialog({sheet:'cover'})}>노임현황 갑지</button>
    </>,
    workers:<>
      <button disabled={busy} onClick={()=>action(()=>downloadLaborInput('workers',popup.document))}>근로자 양식 다운로드</button>
      <button disabled={!editable} onClick={chooseWorkerWorkbook}>근로자 엑셀 업로드</button>
    </>,
    quantity:<>
      <button type="button" disabled={busy||!quantitySheet?.rows.length} onClick={()=>action(()=>downloadWorkbookQuantities(quantitySheet,projectName,popup.document))}>물량 엑셀 다운로드</button>
      <button type="button" disabled={!editable||!monthConfigured||!records||!quantitySheet?.rows.length} onClick={()=>file.current?.click()}>물량 엑셀 업로드</button>
      <button type="button" disabled={busy} onClick={()=>go('construction')}>골구도 보기</button>
    </>,
    construction:<>
      <button aria-haspopup="dialog" onClick={()=>openTeamManager(constructionProcess)}>시공팀 관리</button>
      {constructionMap&&monthConfigured&&<div ref={setMonthlyRosterTarget}/>}
    </>,
  })[tab];
  return <WorkbookViewProvider key={projectName+':'+(historyMonth||'draft')} settings={displayed?.sheetSettings}
    clipboardScope={displayed?{workbook:stateRef,month:displayed.month}:undefined} onNewWindow={state&&!busy?openNewWindow:null}
    onChange={editable&&state?changeSetting:null}><div ref={workspaceRef} className="lw-workspace"
      onKeyDownCapture={e=>{if(tab!=='contract'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s')saveFromGrid(e);}}
      onContextMenuCapture={event=>{
        const target=event.target;
        // Chromium dispatches a second context menu when the keyboard menu key is released.
        if(event.button===-1&&target.closest?.('.lw-grid-scroll,.sheet-scroll,.lw-worksheet-menu-popup')&&!isTextClipboardTarget(target)){
          event.preventDefault();
          event.stopPropagation();
        }
      }}>
    <WorkbookSearchProvider popup={popup} activeSheet={viewId} tabs={searchTabs} findInSheet={findInSheet} activateSheet={go} focusSheet={focusCurrentSheet}>
    <WorkbookToastRegion>
    <footer className={'lw-sheet-footer'+(constructionMap?' lw-construction-footer':'')}>
      <WorkbookSheetTabs definitions={LABOR_WORKBOOK_TABS} popup={popup} projectName={projectName} active={tab}
        ready={Boolean(state)} onChange={go} onVisibleTabs={setVisibleTabs}/>
      <div className="lw-selection-summary-host" ref={setSelectionTarget}/>
      {tab==='contract'?<div ref={setContractZoomTarget}/>:displayed&&<WorkbookZoom value={sheetZoom} min={30} step={5} onChange={changeSheetZoom}/>}
    </footer>
    <div className="lw-contract" style={{display:tab==='contract'?'flex':'none'}}><LaborSheetEditor {...props} active={tab==='contract'} isOnlyView={isOnlyView} isPrimaryView={isPrimaryView} initialZoom={initial?.contractZoom}
      draft={contract} formulaReferences={formulaReferences} workbookBusy={workbookBusy} author={author} selectionTarget={tab==='contract'?selectionTarget:null} monthControls={monthControls} zoomTarget={tab==='contract'?contractZoomTarget:null} onSave={saveBoth} onClose={finish} onRequestClose={requestClose} additionalDirty={dirty} onDiscard={()=>dirtySet(false)} onController={value=>{editor.current=value;}}/></div>
    {tab!=='contract'&&displayed&&<section className="lw-main">
      <header className={'sheet-title'+(sheetTools?' lw-title-has-tools':'')}>
        <div className="sheet-title-content"><strong>내역서작성</strong><span>{projectName}</span>
          <div className="sheet-title-actions"><button disabled={busy} onClick={()=>editor.current?.openHistory()}>적용 이력</button>{monthControls}
            {constructionMap&&!history&&props.canCreateBuildingSetup&&Object.keys(buildingConfigs).length>0&&
              <button type="button" aria-haspopup="dialog" disabled={busy} onClick={()=>setBuildingSetupOpen(true)}>골구도 수정</button>}
          </div>
        </div>
        {sheetTools&&<div className="lw-sheet-tools" role="group" aria-label="시트 작업">{sheetTools}</div>}
        <div className="sheet-title-actions lw-title-document-actions">
          {constructionMap&&<button type="button" disabled={busy||!constructionPrintAvailable} onClick={()=>popup.print()}>인쇄</button>}
          <button disabled={!editable} onClick={saveFromWorksheet}>문서 저장</button>
          <button disabled={busy} onClick={()=>action(async()=>{
            if(!monthConfigured)throw Error('상단에서 시작월을 먼저 선택해 주세요.');
            const systemConstruction=history?displayed.systemConstruction:await readConstructionSource(supabase,projectName,buildingConfigs,displayed.month);
            if(!history)sourceRef.current=systemConstruction;
            await downloadLaborWorkbook({...displayed,author,systemConstruction},projectName,popup.document);
          })}>엑셀 다운로드</button>
          <button disabled={busy} onClick={requestClose}>닫기</button>
        </div>
      </header>
      {versions[0]&&displayed.basisVersion!==versions[0].id&&!history&&<WorkbookToast key={'basis:'+viewId+':'+versions[0].id} tone="warning"
        action={<button type="button" disabled={!editable} onClick={()=>action(synchronize)}>최신 계약·실행내역 연결</button>}>
        시스템에 적용된 계약·실행내역과 연결 버전이 다릅니다.
      </WorkbookToast>}

      {constructionMap&&<LaborConstructionSheet author={author} selectionTarget={selectionTarget} pendingPayment={pendingPayment}
        onOpenQuantitySheet={()=>go('quantity')} onOpenPaymentSheet={()=>openSubSheet('payments')} monthlyPayments={monthlyPayments} monthlyRosterTarget={monthlyRosterTarget} onPrintAvailable={setConstructionPrintAvailable} projectName={projectName} buildingConfigs={buildingConfigs} month={monthConfigured?displayed.month:null} history={Boolean(history)} source={history?displayed.systemConstruction:cachedConstruction||savedConstruction} sourceReady={Boolean(cachedConstruction)} loadSource={loadConstruction}
        teams={displayed.teams} assignments={displayed.constructionTeams} assignmentMonths={displayed.constructionAssignmentMonths} payments={displayed.payments} editable={editable&&monthConfigured} documentDirty={dirty}
        processPreferences={processPreferences} processLinks={processLinks} canConnectProcess={editable}
        onProcessChange={setConstructionProcess} onManageTeams={openTeamManager}
        onOpenBuildingSetup={props.canCreateBuildingSetup?()=>setBuildingSetupOpen(true):undefined}
        onAssign={assignConstructionTeams} onCancelAssignments={cancelConstructionAssignments}
        paymentHistory={paymentHistory} onOpenArchivedPaymentSheet={openArchivedPaymentSheet}
        onApplyPayments={applyConstructionPayments} onCancelPayments={cancelConstructionPayments}
        onOpenPaymentLedger={setTeamLaborDialog} popup={popup} zoom={sheetZoom}/>}
      {buildingSetupOpen&&<WorkbookBuildingSetup projectName={projectName} buildingConfigs={buildingConfigs}
        onClose={()=>setBuildingSetupOpen(false)} onSaved={props.onBuildingSetupSaved} onBeforeSave={validateBuildingChanges}/>}
      {view?.unclassifiedExpenses>0&&<WorkbookToast key={'expenses:'+view.unclassifiedExpenses} tone="warning"
        action={<button type="button" disabled={busy} onClick={()=>go('split')}>노임분할표 열기</button>}>
        미분류 경비 {view.unclassifiedExpenses}건이 집계에서 빠져 있습니다. 노임분할표의 [경비] A열을 확인해 주세요.
      </WorkbookToast>}
      {viewId==='quantity'&&!quantitySource&&<WorkbookToast key={'quantity:'+historyMonth+quantityLoadError}
        action={!history&&quantityLoadError&&<button type="button" disabled={busy} onClick={()=>loadConstructionRecords().catch(()=>{})}>다시 불러오기</button>}>
        {history?'이 마감본에 저장된 세대 물량이 없습니다.':quantityLoadError||'세대 물량을 불러오는 중입니다.'}
      </WorkbookToast>}
      {viewId==='quantity'&&quantitySource&&!quantitySheet?.rows.length&&<WorkbookToast>골구도에 등록된 세대가 없습니다.</WorkbookToast>}
      {view&&<LaborWorkbookGrid selectionTarget={selectionTarget} formulaReferences={formulaReferences}
        payrollTotals={payrollTotals}
        cellFeedback={feedbackFor(viewId)} onClearCellFeedback={()=>setCellFeedback(null)}
        reviewCell={closeReviewCell?.sheet===viewId?closeReviewCell:undefined}
        onReviewCellHandled={()=>setCloseReviewCell(null)}
        expenseImport={viewId==='split'&&canManage&&!history&&monthConfigured?{
          onClick:()=>action(importPreviousExpenses),
          disabled:!editable||!previousExpenseMonth||previousExpensesImported,
          title:previousExpensesImported?'전월 경비를 이미 불러왔습니다.':previousExpenseMonth?
            previousExpenseMonth.replace('-','년 ')+'월 경비의 업체·송금 정보를 불러옵니다.':'전월에 저장된 문서가 없습니다.',
        }:undefined}
        onOpenLaborPayments={viewId==='process'?openPaymentReview:undefined}
        onOpenExpenseLedger={viewId==='split'&&!busy?ids=>setDirectLaborDialog({sheet:'expense-ledger',ids}):undefined}
        onOpenDirectLabor={viewId==='payroll'&&!busy?rowId=>setDirectLaborDialog({sheet:'allocation',ids:[rowId]}):undefined}
        laborAllocationTarget={viewId==='payroll'?laborAllocationTarget:undefined}
        onOpenLaborAllocation={canManage&&!history?ids=>setDirectLaborDialog({sheet:'allocation',ids}):undefined}
        onOpenPayrollDeductions={!busy?rowId=>setDirectLaborDialog({sheet:'deductions',rowId}):undefined}
        extraCells={displayed.extraCells?.[viewId]} onExtraCells={editable?cells=>updateExtraCells(viewId,cells):undefined}
        onCellAction={editable&&viewId==='payroll'?(row,col)=>{
          if(col.key!=='workerId'||row._readonly)return false;
          setWorkerTarget(row.id);
          return true;
        }:undefined}
        onDocumentSave={editable?saveFromWorksheet:undefined} onRecalculate={!history?recalculate:undefined} key={viewId+':'+displayed.month+':'+historyMonth} id={viewId} onUndo={editable&&undo.length?()=>restore('undo'):null} onRedo={editable&&redo.length?()=>restore('redo'):null} columns={view.columns} rows={rows} editable={editable&&(viewId!=='quantity'||Boolean(monthConfigured&&records))} onPatch={patch} onAdd={addable?add:null} onAppendRow={viewId==='payments'?appendPayment:null} onRemove={addable?remove:null} formats={displayed.formats} onFormat={(changes,cells)=>updateFormats(viewId,changes,cells)}
        zoom={sheetZoom} onZoom={changeSheetZoom} popup={popup} month={displayed.month} projectName={projectName} author={author}
        sidePanel={processSubtotal?<section className="lw-cost-summary" aria-label="노무비 요약">
          <h3>노무비 요약</h3>
          <dl>
            {[
              ['계약 노무비',processSubtotal.contract],['실행예산',processSubtotal.budget],
              ['누계 집행액',processSubtotal.spent],['실행잔액',processSubtotal.remaining],
              ['계약 대비 집행 차액',processSubtotal.actualDifference],
              ['금월 집행액',processSubtotal.laborPaymentAmount,'lw-cost-summary-current'],
            ].map(([label,value,tone])=><div key={label} className={tone}>
              <dt>{label}</dt><dd data-negative-amount={value<0||undefined}>{formatCell(value,{numberFormat:'comma'})}</dd>
            </div>)}
          </dl>
        </section>:null}/>}
      {teamView&&<WorkbookTeamManager author={author} processLabel={PROCESS_OPTIONS.find(option=>option.value===process)?.label}
        onSave={editable?()=>action(saveAll):null} onClose={closeTeamManager}>
        <LaborWorkbookGrid id="teams" columns={teamView.columns} rows={teamRows} editable={editable}
          cellFeedback={feedbackFor('teams')} onClearCellFeedback={()=>setCellFeedback(null)}
          formulaReferences={formulaReferences} extraCells={displayed.extraCells?.teams} onExtraCells={editable?cells=>updateExtraCells('teams',cells):undefined}
          formats={displayed.formats} onFormat={(changes,cells)=>updateFormats('teams',changes,cells)}
          onPatch={(changes,cells,formats)=>patch(changes,cells,formats,'teams')}
          onAppendRow={editable?()=>addConstructionTeam(teamRows.findLast(team=>team.process===process)):undefined}
          onNewRowProcess={editable?code=>addConstructionTeam(null,code):undefined}
          onRemove={editable?id=>remove(id,'teams'):undefined} onDocumentSave={editable?()=>action(saveAll):undefined}
          onUndo={editable&&undo.length?()=>restore('undo'):null} onRedo={editable&&redo.length?()=>restore('redo'):null}
          onRecalculate={!history?recalculate:undefined} zoom={teamZoom} onZoom={value=>changeSheetZoom(value,'teams')}
          popup={popup} month={displayed.month} projectName={projectName} author={author}/>
      </WorkbookTeamManager>}
      <input ref={file} hidden type="file" accept={viewId==='workers'?'.xlsx,.xlsm':'.xlsx'} onChange={upload} onCancel={discardPreparedWorkerImport}/>
    </section>}
    {saveProgress&&<WorkbookSaveProgress progress={saveProgress} onDismiss={()=>{if(saveProgress.error)setError('');setSaveProgress(null);}}/>}
    {approvalDialog&&state&&!history&&<WorkbookApprovalDialog key={state.month} project={projectName} state={state}
      approval={approval} canManage={canManage} dirty={unsaved} onSubmit={requestApproval} onClose={()=>setApprovalDialog(false)}/>}
    {workerImport&&<WorkbookWorkerImportReview key={workerImport.version} review={workerImport.review} refreshed={workerImport.version>0} error={workerImport.error}
      onApply={applyWorkerImportReview} onClose={()=>setWorkerImport(null)}/>}
    {workerImportProgress&&<WorkbookSaveProgress mode="upload" progress={workerImportProgress} onDismiss={()=>setWorkerImportProgress(null)}/>}
    {workerTarget&&state&&editable&&<LaborWorkerPicker workers={state.workers} payroll={state.payroll} targetId={workerTarget} onClose={()=>setWorkerTarget(null)} onApply={ids=>{const next=insertPayrollWorkers(clone(stateRef.current),ids,workerTarget);edit(()=>next);}} onCreate={draft=>{const next=clone(stateRef.current);const digits=String(draft.residentId||'').replace(/\D/g,'');if(digits&&next.workers.some(w=>String(w.residentId||'').replace(/\D/g,'')===digits))throw Error('같은 식별번호의 근로자가 이미 등록되어 있습니다. 목록에서 선택하세요.');const worker={...draft,name:draft.name.trim(),id:uid()};next.workers.push(worker);insertPayrollWorkers(next,[worker.id],workerTarget);edit(()=>next);}}/>}
    {!closePreview&&!saveProgress?.error&&(error||loadError||viewError)&&<WorkbookWarning key={error?'workbook-action':loadError?'workbook-load':viewId}
      error={error||loadError||viewError} onDismiss={error?()=>setError(''):undefined}/>}
    {toast&&<DashboardToast message={toast} severity="success" onClose={()=>setToast('')}/>}
    {paymentReview&&paymentReview.month===displayed?.month&&<WorkbookMonthlyPayments popup={popup} month={displayed.month}
      groups={monthlyPayments} reportRows={viewId==='process'?view?.rows:undefined} process={paymentReview.process} gap={paymentReview.gap} onClose={()=>setPaymentReview(null)}/>}
    {displayed&&directLaborDialog?.sheet==='deductions'&&<WorkbookPayrollDeductions key={'deductions:'+displayed.month}
      state={displayed} initialRowId={directLaborDialog.rowId} editable={editable} onApply={applyPayrollDeductions} onClose={closeLaborDialog}/>}
    {displayed&&directLaborDialog?.sheet==='cover'&&<WorkbookLaborCover state={displayed} projectName={projectName} onClose={closeLaborDialog}/>}
    {displayed&&teamLaborDialog&&<WorkbookTeamLaborAllocation key={'team:'+displayed.month} state={displayed}
      paymentIds={teamLaborDialog.paymentIds} initialPayrollId={teamLaborDialog.payrollId}
      projectName={projectName} author={author} owner={popup} editable={editable&&!teamLaborDialog.readOnly}
      openLedgerWindow={()=>openWorkbookPopup(popup,'teamLedgerPicker-'+uid(),projectName+' · 내역서 연결')}
      openPayrollWindow={()=>openWorkbookPopup(popup,'teamPayrollPicker-'+uid(),projectName+' · 명세서 인원 선택',{width:880,height:600})}
      onApply={applyTeamPaymentLinks} onClose={()=>setTeamLaborDialog(null)}/>}
    {displayed&&directLaborDialog?.sheet==='allocation'&&<WorkbookLaborAllocation key={'allocation:'+displayed.month}
      state={displayed} ids={directLaborDialog.ids} projectName={projectName} author={author} owner={popup} editable={editable}
      openLedgerWindow={()=>openWorkbookPopup(popup,'laborLedgerPicker-'+uid(),projectName+' · 내역서 연결')}
      onApply={applyLaborAllocation} onUnassign={applyLaborAssignments} onClose={closeLaborDialog} onOpenTeamPayment={openPayrollTeamPayment}/>}
    {displayed&&directLaborDialog?.sheet==='expense-ledger'&&
      <WorkbookExpenseLedgerLink key={directLaborDialog.ids.join(',')} state={displayed}
        expenses={displayed.expenses.filter(row=>directLaborDialog.ids.includes(row.id))} owner={popup} projectName={projectName}
        author={author} editable={editable}
        openLedgerWindow={()=>openWorkbookPopup(popup,'expenseLedgerPicker-'+uid(),projectName+' · 내역서 연결')}
        onApply={applyExpenseLedgerLinks} onClose={closeLaborDialog}/>}
    {displayed&&directLaborDialog?.sheet==='process'&&<WorkbookRelatedLabor records={directLaborRecords(displayed)} month={displayed.month}
      onClose={()=>setDirectLaborDialog(null)}/>}
    {canCloseMonth&&closeSummary&&<WorkbookMonthClosePreview month={state.month} summary={closeSummary} issues={closeIssues} error={error}
      progress={closeProgress} busy={busy} onReviewCell={openCloseReviewCell} onClose={()=>action(closeMonth)} onCancel={()=>{setClosePreview(false);setError('');}}/>}
    {closeResult&&<WorkbookMonthCloseResult {...closeResult} onDismiss={()=>setCloseResult(null)}/>}
    {settings&&displayed&&<div className="sheet-dialog-backdrop"><div className="sheet-dialog lw-rates"><h3>공제율 설정</h3><p>원본 엑셀의 계산값을 초기 기준으로 옮겼습니다. 적용할 요율을 직접 설정할 수 있습니다.</p>{!persisted&&!history&&<label>첫 작성월<input type="month" disabled={!editable} value={displayed.month} onChange={e=>{if(e.target.value)edit(next=>({...next,month:e.target.value}));}}/></label>}<label>작성자<input readOnly value={author||''}/></label>{Object.keys(DEFAULT_RATES).map((k,i)=><label key={k}>{['일당 비과세 기준','소득세 계산율','소득세 최소액','주민세율','국민연금율','건강보험율','장기요양율','고용보험율','보험 적용 공수'][i]}<input type="number" step="any" min="0" disabled={!editable} value={displayed.rates[k]} onChange={e=>edit(next=>({...next,rates:{...next.rates,[k]:e.target.value}}))}/></label>)}<button onClick={()=>setSettings(false)}>닫기</button></div></div>}
    </WorkbookToastRegion>
    </WorkbookSearchProvider>
  </div></WorkbookViewProvider>;
}
