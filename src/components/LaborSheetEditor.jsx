import {useWorkbookPaste} from './WorkbookPaste';
import {writeWorkbookCopy,rememberCopy,pasteGrid,clipboardTsv,pastedColumnWidths} from './workbookClipboard';
import {completeFormula} from '../utils/workbookExpression';
import {useFormulaPicking} from './useFormulaPicking';
import {useWorksheetClipboard,useWorksheetViewMode,useWorksheetSetting} from './WorkbookViewState';
import WorkbookPagePreview from './WorkbookPagePreview';
import WorkbookCellInput from './WorkbookCellInput';
import {createPortal,flushSync} from 'react-dom';
import { CONTRACT_FIRST_DATA_ROW, contractFormulaAddress, evaluateSheet, isFormula, shiftFormula, insertFormulaRows, deleteFormulaRows } from '../utils/laborSheetFormula';
import LaborWorkbookRibbon from './LaborWorkbookRibbon';
import WorkbookFormulaBar from './WorkbookFormulaBar';
import {duplicateItems,fitWorksheetSelection,formulaTrace,SelectionsDialog,WorksheetValueFilter,ZoomDialog} from './WorkbookCommandTabs';
import {useWorksheetPageSettings,useWorksheetPrintGuides,WorkbookPageSetup} from './WorkbookPageLayout';
import WorkbookColumnGroup from './WorkbookColumnGroup';
import {CLASSIFICATION_COLUMN_COUNT,excelColumn,positionWorksheetHeaders} from '../utils/laborWorkbookLayout';
import {worksheetEntryArrow,worksheetF2TextMode,worksheetFormatShortcut,worksheetPageScroll,worksheetPageViewport} from '../utils/workbookNavigation';
import {useWorkbookCellNotes} from './WorkbookCellNote';
import {useWorksheetExtras,printExtraColumn,printExtraRow} from './WorkbookExtras';
import {EMPTY_EXTRAS,hasWorksheetCellContent,moveExtraFormRows} from '../utils/workbookExtras';
import WorkbookSelectionSummary from './WorkbookSelectionSummary';
import WorkbookSaveProgress from './WorkbookSaveProgress';
import WorkbookWarning,{WorkbookFormulaAlert} from './WorkbookWarning';
import WorkbookToast from './WorkbookToast';
import {isWorkbookFormulaError,workbookWarningText} from '../utils/workbookWarning';
import {selectionCellValue,summarizeSelection} from '../utils/workbookSelectionSummary';

import {adjacentFillEnd,useWorkbookFill,WorkbookSelectAll,WorkbookSelectionMark} from './WorkbookSelection';
import {eachFillCell} from '../utils/workbookFill';
import WorkbookCellFormat,{cellMenuActions,cellMenuAt,headerMenuActions,HeaderFormatToolbar,PasteOptions,QuickAnalysis} from './WorkbookCellMenu';
import {INSERT_OBJECT_LIMIT,MAX_INSERT_COLUMNS,MAX_INSERT_ROWS,insertObjectBytes,parseInsertAddress} from '../utils/laborWorkbookInsert';
import {DimensionEditor,SizeHandle,WorkbookZoom,WorksheetMenu,isWorksheetMenuKey,rowAtOffset,rowOffsets,useWorkbookDimensions,useWorksheetVisibility} from './WorkbookDimensions';
import { cellStyle, cellContentStyle, formatCell } from '../utils/laborSheetFormatting';
import {formattedTextStyle,resolveFormatPatch} from '../utils/workbookCellFormat';
import LaborStandardsPanel from './LaborStandardsPanel';
import { STANDARD_FIELDS, classifyStatementRows, normalizeStandardRows, PROCESS_STANDARD_VERSION, setProcessComposition, standardIssues, toggleCompositeProcess } from '../config/laborStatementStandards';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COLUMNS, MAX_ROWS, createStatementWorkbook, readStatementWorkbook, downloadStatement, statementAmountFormula } from '../utils/laborStatementExcel';
import {prepareLaborExcelImport,readStatementFile} from '../utils/laborStatementImport';
import { bounds, emptyRow, isAmount, pasteCells } from '../utils/laborSheetGrid';
import {workbookSignatureLabel} from '../utils/laborWorkbook';

const defaultWidths = COLUMNS.map(([key]) => key === 'specification' ? 260 : key === 'item_name' ? 180 : key === 'note' ? 180 : 110);
const letters = COLUMNS.map((_,i)=>String.fromCharCode(65+i));
const rowNumber = index=>index+CONTRACT_FIRST_DATA_ROW;
const cellAddress = (r,c)=>letters[c]+rowNumber(r);
const visibleFormulaError = error=>error.replace(/^([A-T])(\d+):/,(_,column,row)=>column+rowNumber(Number(row)-1)+':');
const rowGutter = 44;
const defaultRowHeight = 28;
const displayedFormula=value=>contractFormulaAddress(value,true);
const storedFormula=value=>contractFormulaAddress(completeFormula(value),false);
function classificationSummary(rows,previous){
  const locations=rows.filter((row,index)=>row.location&&!previous[index].location).length;
  const processes=rows.filter((row,index)=>row.composition&&!previous[index].composition).length;
  const review=rows.filter(row=>row.item_name&&standardIssues(row,{complete:true}).length).length;
  return [
    locations&&'공사위치 자동 분류 '+locations+'행',
    processes&&'공종 자동 분류 '+processes+'행',
    review&&'확인 필요 '+review+'행',
  ].filter(Boolean).join(' · ');
}
export function useLaborContractDraft(initialRows,initialSnapshot){
  const [rows,setRows]=useState(()=>initialSnapshot?.rows||(initialRows.length?initialRows:Array.from({length:30},emptyRow)));
  const [extraCells,setExtraCells]=useState(()=>initialSnapshot?.extraCells||EMPTY_EXTRAS);
  const extraRef=useRef(extraCells);
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const [undo,setUndo]=useState([]);
  const [redo,setRedo]=useState([]);
  const savedZoom=useRef(initialSnapshot?.zoom||100);
  function startOperation(){
    if(busyRef.current)return false;
    busyRef.current=true;setBusy(true);
    return true;
  }
  function finishOperation(){busyRef.current=false;setBusy(false);}
  return {rows,setRows,extraCells,setExtraCells,extraRef,dirty,setDirty,busy,busyRef,startOperation,finishOperation,undo,setUndo,redo,setRedo,savedZoom};
}

export default function LaborSheetEditor({ popup, projectName, initialRows, onSave, canManage, onAccept, onClose, onRequestClose, versions=[], onReadVersion, onController, additionalDirty=false, onDiscard, monthControls, zoomTarget, selectionTarget, author, draft, workbookBusy, isOnlyView, isPrimaryView, initialZoom, formulaReferences, active=true }) {
  const {rows,setRows,extraCells,setExtraCells,extraRef,dirty,setDirty,undo,setUndo,redo,setRedo,savedZoom}=draft;
  const worksheet=useWorksheetClipboard('contract');
  const busy=workbookBusy||draft.busy;
  const repeated=useRef(null);
  const [zoom,setZoom]=useState(initialZoom??savedZoom.current);
  function changeZoom(value){
    setZoom(value);
    if(isPrimaryView())savedZoom.current=value;
  }
  const [classificationCollapsed,setClassificationCollapsed]=useWorksheetSetting('contract','classificationCollapsed',false);
  const [showPasteOptions,setShowPasteOptions]=useState(false),[printing,setPrinting]=useState(false);
  const guides=useWorksheetPrintGuides('contract');
  const {printArea,setPrintArea,rows:pageBreaks,columns:columnBreaks,addRowBreak,clearBreaks,hasBreaks}=guides;
  const [columnFilters,setColumnFilters]=useState({}),[filterColumn,setFilterColumn]=useState(null);
  const [commandDialog,setCommandDialog]=useState(null),[zoomDialog,setZoomDialog]=useState(false);
  const [showFormulas,setShowFormulas]=useState(false),[viewMode,setViewMode]=useWorksheetViewMode('contract'),[freeze,setFreeze]=useWorksheetSetting('contract','freeze',true);
  const linkedSheets=active?formulaReferences:undefined;
  const evaluated=useMemo(()=>evaluateSheet(rows,{extras:extraCells,references:linkedSheets}),[rows,extraCells,linkedSheets]);
  const {hidden,hide,unhide}=useWorksheetVisibility('contract');
  const preview=viewMode==='breaks'&&!printing;
  const paginated=printing;
  const printColumns=paginated?printArea?.columns:null;
  const printRows=paginated?printArea?.rows:null;
  const firstGroupColumn=classificationCollapsed?CLASSIFICATION_COLUMN_COUNT:0;
  const visibleColumns=useMemo(()=>COLUMNS.flatMap(([key,label],c)=>c>=firstGroupColumn&&
    !hidden.columns.has(c)&&(!printColumns||printColumns.has(c))?[{key,label,c}]:[]),[firstGroupColumn,hidden.columns,printColumns]);
  const firstColumn=visibleColumns[0]?.c??firstGroupColumn,lastColumn=visibleColumns.at(-1)?.c??firstColumn;
  const reviewColumn=visibleColumns.find(({key})=>key==='item_name')?.key??visibleColumns[0]?.key;
  const visibleRows=useMemo(()=>{
    const filters=Object.entries(columnFilters).map(([key,values])=>[key,new Set(values)]);
    return evaluated.rows.flatMap((row,r)=>(!paginated||printRows||pageBreaks.has(r)||COLUMNS.some(([key])=>String(rows[r]?.[key]??'').trim()!==''||rows[r]?._cells?.[key]?.note||rows[r]?._cells?.[key]?.formula))&&!hidden.rows.has(r)&&(!printRows||printRows.has(r))&&
      filters.every(([key,values])=>values.has(String(row[key]??'')))?[r]:[]);
  },[evaluated,rows,paginated,hidden.rows,printRows,columnFilters,pageBreaks]);
  const visibleRowIndex=useMemo(()=>new Map(visibleRows.map((row,index)=>[row,index])),[visibleRows]);
  const [showHistory,setShowHistory]=useState(false);
  const [historyView,setHistoryView]=useState(null);
  const [toast,setToast]=useState('');
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),3000);return ()=>clearTimeout(timer);},[toast]);
  const [closing,setClosing]=useState(false);
  const [paint,setPaint]=useState(null);
  const fileInput=useRef(null);
  const uploading=useRef(false);
  const preparedImport=useRef(null);
  const [uploadProgress,setUploadProgress]=useState(null);
  useEffect(()=>{
    const input=fileInput.current;
    const dispose=()=>{
      preparedImport.current?.worker.terminate();
      preparedImport.current=null;
    };
    input.addEventListener('cancel',dispose);
    return ()=>{input.removeEventListener('cancel',dispose);dispose();};
  },[]);
  const [anchor,setAnchor]=useState({r:0,c:0});
  const [end,setEnd]=useState({r:0,c:0});
  const [editing,setEditing]=useState(null);
  const [pickerSearch,setPickerSearch]=useState('');
  const [errors,setErrors]=useState([]);
  const [top,setTop]=useState(0),[viewportWidth,setViewportWidth]=useState(0);
  const viewport=useRef(null),sheetRoot=useRef(null);
  const dragging=useRef(false);
  const skipBlur=useRef(false);
  const composing=useRef(false),gridHasFocus=useRef(false),scrollFrame=useRef(null);
  const approvedClose=useRef(false);
  const range=bounds(anchor,end);
  const [dimension,setDimension]=useState(null),[formulaBar,setFormulaBar]=useWorksheetSetting('contract','formulaBar',true),[gridlines,setGridlines]=useWorksheetSetting('contract','gridlines',true);
  const [analysisValues,setAnalysisValues]=useState(null);
  const printOptions=useMemo(()=>({fixedRows:Boolean(guides.breakPositions?.rows)}),[guides.breakPositions]);
  const page=useWorksheetPageSettings({sheet:'contract',popup,viewport,root:sheetRoot,storageKey:'labor-page:'+projectName+':contract',printing,printOptions});
  const {settings,setSize,setSizes}=useWorkbookDimensions(popup,projectName,'contract');
  const widths=useMemo(()=>defaultWidths.map((width,index)=>settings.columns[index]??width),[settings.columns]);
  const readColumnWidth=column=>widths[column];
  const pasteWidths=sizes=>setSizes('columns',sizes.filter(([column])=>column<COLUMNS.length));
  const offsets=useMemo(()=>rowOffsets(visibleRows,r=>settings.rows[r]??defaultRowHeight),[visibleRows,settings.rows]);
  const scale=zoom/100;
  const start=paginated?0:Math.max(0,rowAtOffset(offsets,top/scale)-5);
  const stop=paginated?visibleRows.length:Math.min(visibleRows.length,rowAtOffset(offsets,(top+popup.innerHeight)/scale)+13);
  const [headerAxis,setHeaderAxis]=useState(null);
  const [headerMenu,setHeaderMenu]=useState(null),[cellMenu,setCellMenu]=useState(null),[showFormat,setShowFormat]=useState(false);
  const notes=useWorkbookCellNotes({popup,viewport,onApply:applyNote,onDocumentSave:()=>{if(canManage&&!busy)save();}});
  const hasSelection=visibleRowIndex.has(end.r)&&visibleColumns.some(column=>column.c===end.c);
  const currentPhysicalRange=()=>hasSelection?[rowNumber(range.r0),rowNumber(range.r1),range.c0,range.c1]:null;
  const undoAvailable=canManage&&!busy&&!editing&&undo.length?()=>history(true):null;
  const pageColumnOffsets=useMemo(()=>rowOffsets(visibleColumns,({c})=>widths[c]),[visibleColumns,widths]);
  const formWidth=rowGutter+pageColumnOffsets.at(-1);
  const visibleSheetRows=useMemo(()=>visibleRows.map(rowNumber),[visibleRows]);
  const templateColumns=visibleColumns.map(({c})=>c);
  const titleCell={row:1,lastRow:1,column:templateColumns[0]??0,lastColumn:templateColumns.at(-1)??0,label:'계약·실행내역'};
  const headingRows=positionWorksheetHeaders([
    [[0,9,'품목 정보',''],[9,14,'계약내역','contract'],[14,19,'실행내역','execution'],[19,20,'비고','']]
      .map(([from,to,label,tone])=>({label,tone,rows:1,span:templateColumns.filter(c=>c>=from&&c<to).length})).filter(cell=>cell.span),
    visibleColumns.map(({label,c})=>({label:label.replace(/^(계약|실행) /,''),tone:c>=9&&c<=13?'contract':c>=14&&c<=18?'execution':'',rows:1,span:1})),
  ],2,templateColumns);
  const lastBaseRow=useMemo(()=>visibleRows.reduce((last,r)=>visibleColumns.some(({key})=>hasWorksheetCellContent(rows[r]?.[key],rows[r]?._cells?.[key]))
    ?Math.max(last,rowNumber(r)):last,CONTRACT_FIRST_DATA_ROW-1),[rows,visibleRows,visibleColumns]);
  const extras=useWorksheetExtras({viewport,popup,geometry:{firstRow:CONTRACT_FIRST_DATA_ROW,
    lastRow:rowNumber(rows.length-1),columnCount:COLUMNS.length,rowKey:row=>row},
    worksheet,searchSheet:'contract',getSearchAddress:()=>cellAddress(end.r,end.c),
    getSearchAreas:()=>hasSelection?[currentPhysicalRange()]:[],onUndo:undoAvailable,readColumnWidth,onPasteWidths:pasteWidths,
    visibleColumns:templateColumns,visibleRows:visibleSheetRows,pageColumnOffsets,pageRowOffsets:offsets,
    baseWidth:formWidth,rowHeight:defaultRowHeight,scale,printing:paginated,printArea,printRowBreaks:pageBreaks,printColumnBreaks:columnBreaks,
    headings:[titleCell,...headingRows.flat()],lastBaseRow,revealBaseRow:row=>{
      const index=visibleRowIndex.get(row-CONTRACT_FIRST_DATA_ROW);
      if(index!=null)viewport.current.scrollTop=offsets[index]*scale;
    },
    editable:canManage&&!busy,cells:extraCells,formulaReferences:linkedSheets,onUpdate:next=>change(rows,next),onPasteError:message=>setErrors([message]),repeated,onSave:save,
    onClearRange:(area,nextExtras)=>clearPhysicalRanges([area],nextExtras),
    onClearRanges:clearPhysicalRanges,
    onWriteRange:(bounds,read,nextExtras)=>writePhysicalRanges([{bounds,read}],nextExtras),
    onWriteRanges:writePhysicalRanges,
    onFormatRange:(area,patch,nextExtras)=>formatPhysicalRanges([area],patch,nextExtras),
    onFormatRanges:formatPhysicalRanges,
    displayBaseInput:(row,column)=>row<=rowNumber(rows.length-1)&&column<COLUMNS.length
      ?formulaBarValue(row-CONTRACT_FIRST_DATA_ROW,column):undefined,
    canEditBase:(row,column)=>canManage&&!busy&&column>=0&&column<COLUMNS.length&&visibleRowIndex.has(row-CONTRACT_FIRST_DATA_ROW)&&
      !isAmount(column)&&!STANDARD_FIELDS[COLUMNS[column][0]],
    onEditBase:(row,column,initial,source)=>{
      const r=row-CONTRACT_FIRST_DATA_ROW;
      if(!jumpToAddress(cellAddress(r,column)))return;
      skipBlur.current=false;
      setEditing({r,c:column,value:initial??String(formulaBarValue(r,column)),source,textMode:source==='bar'||initial===undefined});
    },
    readBaseFormat,readBaseInput:(row,column)=>readClipboardCell(row,column),
    readBase:(row,column)=>readClipboardCell(row,column,true),
    openBase:(row,column)=>jumpToAddress(cellAddress(row-CONTRACT_FIRST_DATA_ROW,column)),
  });
  const previewColumns=preview?[
    ...visibleColumns.map(({c})=>({size:widths[c],key:c,included:!printArea?.columns||printArea.columns.has(c)})),
    ...Array.from({length:extras.colCount},(_,i)=>({
      size:extras.columnWidth,key:printExtraColumn(i),startable:false,
      included:printArea?.columns?printArea.columns.has(printExtraColumn(i)):i<extras.usedExtent.columns,
    })),
  ]:undefined;
  const previewRows=preview?[
    ...visibleRows.map((r,index)=>({
      size:offsets[index+1]-offsets[index],key:r,manual:pageBreaks.has(r),
      included:printArea?.rows?printArea.rows.has(r):index===0||extras.rightUsed(rowNumber(r))||
        COLUMNS.some(([key])=>String(rows[r]?.[key]??'').trim()!==''||rows[r]?._cells?.[key]?.note),
    })),
    ...Array.from({length:extras.rowCount},(_,i)=>({
      size:defaultRowHeight,key:printExtraRow(i),startable:false,manual:pageBreaks.has(printExtraRow(i)),
      included:printArea?.rows?printArea.rows.has(printExtraRow(i)):i<extras.usedExtent.rows,
    })),
  ]:undefined;
  const fillColumns=visibleColumns.map(({c})=>c);
  const fillSource=hasSelection&&[
    visibleRows.findIndex(r=>r>=range.r0),visibleRows.findLastIndex(r=>r<=range.r1),
    fillColumns.findIndex(c=>c>=range.c0),fillColumns.findLastIndex(c=>c<=range.c1),
  ];
  const readFill=(r,c)=>rows[visibleRows[r]][COLUMNS[fillColumns[c]][0]]??'';
  const fill=useWorkbookFill({popup,viewport,source:fillSource,onFill:fillCells,
    onAutoFill:(source,alternate)=>{
      const last=adjacentFillEnd(source,visibleRows.length,fillColumns.length,readFill);
      if(last>source[1])fillCells(source,[source[0],last,source[2],source[3]],alternate);
    },
  });
  const fillHandle=fillSource&&canManage&&!busy&&!editing&&!printing&&!headerAxis&&
    fillColumns.slice(fillSource[2],fillSource[3]+1).some(c=>!isAmount(c))?fill.handle:null;

  function fillCells(source,target,alternate){
    const next=[...rows];
    const changed=new Set();
    eachFillCell(source,target,{
      read:readFill,alternate,
      copyOnly:(_,c)=>Boolean(STANDARD_FIELDS[COLUMNS[fillColumns[c]][0]]),
      shift:(value,fromRow,fromColumn,row,column)=>shiftFormula(value,
        visibleRows[row]-visibleRows[fromRow],fillColumns[column]-fillColumns[fromColumn]),
      visit:(row,column,value)=>{
        const r=visibleRows[row],c=fillColumns[column],key=COLUMNS[c][0];
        if(isAmount(c)||next[r][key]===value)return;
        if(!changed.has(r))next[r]={...next[r]};
        changed.add(r);
        next[r][key]=value;
      },
    });
    if(changed.size&&change(next)){
      setAnchor({r:visibleRows[target[0]],c:fillColumns[target[2]]});
      setEnd({r:visibleRows[target[1]],c:fillColumns[target[3]]});
    }
  }
  useLayoutEffect(()=>{
    if(printing||!visibleRows.length||visibleRowIndex.has(end.r))return;
    const next={r:visibleRows[0],c:end.c};
    setAnchor(next);setEnd(next);notes.close();viewport.current.scrollTop=0;
  },[visibleRows,visibleRowIndex,end.r,end.c,printing]);
  const showDimensions=(axis,selection=range,chosen)=>{
    const columns=axis==='columns',first=columns?selection.c0:selection.r0,last=columns?selection.c1:selection.r1;
    const ids=chosen??Array.from({length:last-first+1},(_,index)=>first+index);
    const label=columns?letters[first]+(first===last?'':':'+letters[last])+'열':rowNumber(first)+(first===last?'':':'+rowNumber(last))+'행';
    setDimension({axis,ids,label,size:columns?widths[first]:settings.rows[first]??defaultRowHeight});
  };

  useEffect(()=>{
    const before=()=>{if(viewport.current?.getClientRects().length)flushSync(()=>setPrinting(true));},after=()=>setPrinting(false);
    popup.addEventListener('beforeprint',before);popup.addEventListener('afterprint',after);
    return ()=>{popup.removeEventListener('beforeprint',before);popup.removeEventListener('afterprint',after);};
  },[popup]);
  function printSheet(){
    if((printArea?.rows&&!visibleRows.some(r=>printArea.rows.has(r)))||
      (printArea?.columns&&!visibleColumns.some(column=>printArea.columns.has(column.c)))){
      setErrors(['인쇄 영역의 행 또는 열을 표시한 뒤 인쇄해 주세요.']);
      return;
    }
    flushSync(()=>setPrinting(true));popup.requestAnimationFrame(()=>popup.print());
  }
  useEffect(()=>{
    const warn=event=>{if(dirty&&isOnlyView()&&!approvedClose.current){event.preventDefault();event.returnValue='';}};
    const release=()=>{dragging.current=false;};
    popup.addEventListener('beforeunload',warn); popup.addEventListener('mouseup',release);
    return ()=>{popup.removeEventListener('beforeunload',warn);popup.removeEventListener('mouseup',release);};
  },[popup,dirty,isOnlyView]);
  useEffect(()=>{
    const element=viewport.current;
    const wheel=event=>{if(event.ctrlKey){event.preventDefault();if(busy)return;changeZoom(Math.max(50,Math.min(150,zoom+(event.deltaY<0?10:-10))));}};
    element.addEventListener('wheel',wheel,{passive:false});
    return ()=>element.removeEventListener('wheel',wheel);
  },[busy,zoom]);
  useLayoutEffect(()=>{
    const element=viewport.current;
    const observer=new popup.ResizeObserver(()=>setViewportWidth(element.clientWidth));
    observer.observe(element);
    return ()=>observer.disconnect();
  },[popup]);
  useLayoutEffect(()=>{
    const fit=()=>{
      const spans=Array.from(viewport.current?.querySelectorAll('.sheet-cell-text')||[]);
      // Reset, measure, then apply together: avoid a layout pass per cell while scrolling.
      spans.forEach(span=>{span.style.fontSize='';});
      const sizes=spans.map(span=>{
        if(span.dataset.shrink==='false'||span.dataset.wrap==='true')return null;
        const available=span.parentElement.getBoundingClientRect().width;
        const actual=span.getBoundingClientRect().width;
        const base=parseFloat(popup.getComputedStyle(span).fontSize);
        return actual>available&&available>0?base*(available/actual)*0.98:null;
      });
      spans.forEach((span,i)=>{if(sizes[i]!==null)span.style.fontSize=sizes[i]+'px';});
    };
    fit();
    popup.document.fonts?.addEventListener('loadingdone',fit);
    return ()=>popup.document.fonts?.removeEventListener('loadingdone',fit);
  },[rows,start,stop,zoom,classificationCollapsed,editing,popup,widths,page.settings.font,showFormulas]);
  function insertRows(selection=range){
    const {r0,r1}=selection;
    const count=r1-r0+1;
    if(rows.length+count>MAX_ROWS){
      setErrors(['최대 '+MAX_ROWS.toLocaleString('ko-KR')+'행까지 사용할 수 있습니다.']);
      return;
    }
    const next=rows.map(row=>{
      const shifted={...row};
      for(const [key] of COLUMNS){
        shifted[key]=insertFormulaRows(row[key],r0,count);
        const meta=row._cells?.[key], link=meta?.inserted;
        if(link?.kind==='link'){
          const address=insertFormulaRows('='+link.text,r0,count).slice(1);
          shifted._cells={...shifted._cells,[key]:{...meta,inserted:address==='#REF!'?null:{...link,text:address}}};
        }
      }
      return shifted;
    });
    next.splice(r0,0,...Array.from({length:count},emptyRow));
    if(change(next,moveExtraFormRows(extraRef.current,rowNumber(r0),0,count))){
      repeated.current={kind:'insert',count};move(r0,selection.c0);
    }
  }

  function selectAll(){
    if(editing||!visibleRows.length||!visibleColumns.length)return;
    extras.clearFocus();setHeaderAxis('all');setHeaderMenu(null);setCellMenu(null);notes.close();
    setAnchor({r:visibleRows.at(-1),c:lastColumn});
    setEnd({r:visibleRows[0],c:firstColumn});
    viewport.current?.focus({preventScroll:true});
  }

  function selectHeader(event,axis,index){
    if(editing||!visibleRows.length||!visibleColumns.length||(event.type!=='contextmenu'&&event.target.closest('.lw-size-handle')))return;
    const isColumn=axis==='columns',context=event.type==='contextmenu';
    if(context)event.preventDefault();
    const physicalIndex=isColumn?index:rowNumber(index);
    if(!context&&extras.pickHeader(event,axis,physicalIndex)){
      setHeaderAxis(axis);setHeaderMenu(null);setCellMenu(null);notes.close();
      return;
    }
    if(context&&extras.headerAxis===axis&&extras.pickedHeader(axis,physicalIndex)){
      setCellMenu(null);notes.close();
      setHeaderMenu({x:event.clientX,y:event.clientY,axis,selection:range,shared:true,label:isColumn?'열 메뉴':'행 메뉴'});
      return;
    }
    const full=isColumn?range.r0===visibleRows[0]&&range.r1===visibleRows.at(-1):range.c0===firstColumn&&range.c1===lastColumn;
    const first=isColumn?range.c0:range.r0,last=isColumn?range.c1:range.r1;
    const retain=context&&full&&index>=first&&index<=last;
    const start=event.shiftKey&&headerAxis===axis?(isColumn?anchor.c:anchor.r):index;
    const a=isColumn?{r:visibleRows.at(-1),c:start}:{r:start,c:lastColumn};
    const b=isColumn?{r:visibleRows[0],c:index}:{r:index,c:firstColumn};
    const selection=retain?range:bounds(a,b);
    extras.clearFocus();setHeaderAxis(axis);setCellMenu(null);notes.close();
    if(!retain){setAnchor(a);setEnd(b);}
    viewport.current.focus({preventScroll:true});
    if(!context){setHeaderMenu(null);return;}
    setHeaderMenu({x:event.clientX,y:event.clientY,axis,selection,label:isColumn?'열 메뉴':'행 메뉴'});
  }
  function headerActions(){
    const {axis,selection,shared}=headerMenu,isColumn=axis==='columns';
    const ids=isColumn?visibleColumns.map(column=>column.c).filter(c=>shared?extras.pickedHeader(axis,c):c>=selection.c0&&c<=selection.c1):
      visibleRows.filter(r=>shared?extras.pickedHeader(axis,rowNumber(r)):r>=selection.r0&&r<=selection.r1);
    const editable=canManage&&!busy&&!editing;
    const canHide=ids.length<(isColumn?visibleColumns.length:visibleRows.length);
    const first=ids[0],last=ids.at(-1),contiguous=ids.length===last-first+1;
    const selected=isColumn?{...selection,c0:first,c1:last}:{...selection,r0:first,r1:last};
    return headerMenuActions({axis,copy:shared?extras.copySelection:copySelection,cut:editable&&(shared?extras.cutSelection:cutSelection),
      paste:editable&&(shared?()=>extras.applyPasteOption():()=>pasteSelection()),
      pasteOptions:editable&&(shared?extras.openPasteOptions:()=>setShowPasteOptions(true)),clear:editable&&clearCells,
      format:editable&&(shared?extras.openFormat:()=>setShowFormat(true)),
      insert:!isColumn&&editable&&contiguous&&rows.length+ids.length<=MAX_ROWS&&(()=>{extras.clearFocus();insertRows(selected);}),
      remove:!isColumn&&editable&&contiguous&&(()=>{extras.clearFocus();removeRows(selected);}),
      size:ids.length>0&&(()=>showDimensions(axis,selected,ids)),
      hide:canHide&&(()=>{
        const r=isColumn?end.r:visibleRows.find(row=>!ids.includes(row));
        const c=isColumn?visibleColumns.find(column=>!ids.includes(column.c)).c:end.c;
        setEnd({r,c});setAnchor({r,c});setPickerSearch('');notes.close();
        extras.clearFocus();
        hide(axis,ids);
      }),
      unhide:hidden[axis].size>0&&(()=>unhide(axis)),
      pageBreak:!isColumn&&ids[0]>visibleRows[0]&&(()=>addRowBreak(ids[0])),
      clearPageBreaks:hasBreaks&&clearBreaks,
      printArea:ids.length>0&&(()=>setPrintArea({[axis]:new Set(ids)})),clearPrintArea:printArea&&(()=>setPrintArea(null)),print:()=>page.setShowSetup(true),
    });
  }

  async function downloadTemplate(){
    if(!draft.startOperation())return;
    setErrors([]);
    try{await downloadStatement(projectName,[],popup.document);}catch(error){setErrors([error.message]);}finally{draft.finishOperation();}
  }
  function chooseUploadFile(){
    preparedImport.current?.worker.terminate();
    preparedImport.current=prepareLaborExcelImport();
    fileInput.current?.click();
  }
  async function upload(event){
    const file=event.target.files?.[0];event.target.value='';
    if(!file||!canManage||busy||uploading.current)return;
    if(!draft.startOperation())return;
    uploading.current=true;
    const report=(percent,detail)=>setUploadProgress({percent,detail});
    flushSync(()=>{
      setErrors([]);setToast('');
      report(5,'업로드할 엑셀을 확인하고 있습니다.');
    });
    let failed=false;
    try{
      if(!/\.xlsx$/i.test(file.name))throw Error('배포 양식으로 작성한 .xlsx 파일을 선택해 주세요.');
      if(file.size>10*1024*1024)throw Error('10MB 이하 파일을 업로드해 주세요.');
      const prepared=preparedImport.current;
      preparedImport.current=null;
      const parsed=await readStatementFile(file,projectName,report,prepared||undefined);
      if(popup.closed)return;
      if(parsed.errors.length)throw Error(parsed.errors.slice(0,20).join('\n'));
      report(85,'불러온 품목을 시트에 반영하고 있습니다.');
      if((dirty||rows.some(row=>COLUMNS.some(([key])=>row[key]!==''&&row[key]!=null)))&&!popup.confirm('현재 팝업 내용을 업로드한 내역으로 바꿀까요? 기존 편집 내용과 메모가 교체됩니다.'))return;
      const classified=classifyStatementRows(parsed.rows,initialRows);
      commitRows(classified,EMPTY_EXTRAS);
      skipBlur.current=true;setEditing(null);notes.close();setPickerSearch('');extras.clearFocus();
      setAnchor({r:0,c:firstColumn});setEnd({r:0,c:firstColumn});setTop(0);viewport.current.scrollTop=0;viewport.current.scrollLeft=0;
      const summary=classificationSummary(classified,parsed.rows);
      setToast(classified.length+'개 품목 불러옴'+(summary?' · '+summary:''));
    }catch(error){
      failed=true;
      setUploadProgress(current=>({percent:current?.percent??0,detail:'파일과 양식을 확인해 주세요.',error:error.message||String(error)}));
    }finally{
      preparedImport.current?.worker.terminate();
      preparedImport.current=null;
      uploading.current=false;
      draft.finishOperation();
      if(!failed)setUploadProgress(null);
    }
  }
  function snapshot(currentRows=rows){return {schema:1,processStandardVersion:PROCESS_STANDARD_VERSION,rows:currentRows,
    zoom:savedZoom.current,extraCells:extraRef.current};}
  async function save({showProgress=true}={}){
    if(!draft.startOperation())return false;
    setErrors([]);
    try{const currentRows=editing?pasteCells(rows,editing,[[storedFormula(editing.value)]]):rows;await onSave(snapshot(currentRows),{showProgress});if(editing){skipBlur.current=true;setRows(currentRows);setEditing(null);}setDirty(false);return true;}
    catch(error){setErrors([error.message]);return false;}finally{draft.finishOperation();}
  }
  function format(patch){
    if(extras.active)return extras.format(patch);
    if(change(rows.map((row,r)=>{
    if(r<range.r0||r>range.r1)return row;
    const cells={...row._cells};
    for(let c=range.c0;c<=range.c1;c++){const key=COLUMNS[c][0];cells[key]={...cells[key],...resolveFormatPatch(patch,{top:r===range.r0,bottom:r===range.r1,left:c===range.c0,right:c===range.c1})};}
    return {...row,_cells:cells};
    })))repeated.current={kind:'format',patch};
  }
  function applyNote({r,c},value,visible){
    const key=COLUMNS[c][0];
    const meta={...rows[r]?._cells?.[key],note:value};
    if(!value)delete meta.noteVisible;
    else if(visible!==undefined)meta.noteVisible=visible;
    change(rows.map((row,index)=>index===r?{...row,_cells:{...row._cells,[key]:meta}}:row));
  }
  function cellNote(r,c){
    if(!rows[r])return null;
    const meta=rows[r]._cells?.[COLUMNS[c][0]];
    return {address:cellAddress(r,c),target:{r,c},text:meta?.note||'',visible:meta?.noteVisible,editable:canManage&&!busy};
  }
  function openNoteAt(r=end.r,c=end.c){
    if(!busy)notes.open(cellNote(r,c));
  }
  function removeRows(selection=range){
    const next=rows.filter((_,r)=>r<selection.r0||r>selection.r1).map(row=>{
      const next={...row};for(const [key] of COLUMNS)next[key]=deleteFormulaRows(next[key],selection.r0,selection.r1);return next;
    });
    if(change(next.length?next:[emptyRow()],moveExtraFormRows(extraRef.current,rowNumber(selection.r0),selection.r1-selection.r0+1,0))){
      unhide('rows');
      clearBreaks();
      if(printArea?.rows)setPrintArea(current=>({...current,rows:null}));
      setAnchor({r:0,c:firstColumn});setEnd({r:0,c:firstColumn});
      viewport.current.scrollTop=0;viewport.current.focus({preventScroll:true});
    }
  }
  function change(next,nextExtras=extraRef.current) {
    if(!canManage || busy) return;
    next=normalizeStandardRows(next);
    const violations=next.flatMap((row,r)=>standardIssues(row,{allowUnrecognizedLocation:true})
      .map(issue=>rowNumber(r)+'행: '+issue.message));
    if(violations.length){setErrors(violations.slice(0,10));return false;}
    commitRows(next,nextExtras);
    return true;
  }
  function commitRows(next,nextExtras){
    const previous={rows,extraCells:extraRef.current};setUndo(history=>[...history.slice(-19),previous]);setRedo([]);
    setRows(next);extraRef.current=nextExtras;setExtraCells(nextExtras);setDirty(true);setErrors([]);
  }
  function history(back) {
    const source=back?undo:redo;
    if(!source.length || !canManage || busy) return;
    const present={rows,extraCells:extraRef.current};
    (back?setRedo:setUndo)(previous=>[...previous.slice(-19),present]);
    const last=source.at(-1);
    setRows(last.rows);extraRef.current=last.extraCells;setExtraCells(last.extraCells); (back?setUndo:setRedo)(source.slice(0,-1));setDirty(true);setEditing(null);
    if(!extras.active){
      setAnchor({r:0,c:firstColumn});setEnd({r:0,c:firstColumn});setTop(0);viewport.current.scrollTop=0;viewport.current.focus();
    }
  }
  function move(r,c,extend=false) {
    const visibleRow=visibleRowIndex.has(r)?r:(r<end.r?[...visibleRows].reverse().find(row=>row<=r):visibleRows.find(row=>row>=r));
    const visibleColumn=visibleColumns.some(column=>column.c===c)?c:
      (c<end.c?[...visibleColumns].reverse().find(column=>column.c<=c):visibleColumns.find(column=>column.c>=c))?.c;
    const next={r:visibleRow??(r<end.r?visibleRows[0]:visibleRows.at(-1))??0,c:visibleColumn??(c<end.c?firstColumn:lastColumn)};
    setHeaderAxis(null);
    if(!extend)setAnchor(next);setEnd(next);
    const scroller=viewport.current,index=visibleRowIndex.get(next.r),table=scroller.querySelector('.sheet-table');
    if(index!=null&&table?.tBodies[0]){
      const location=scroller.getBoundingClientRect(),scroll=scroller.scrollTop;
      const start=table.tBodies[0].getBoundingClientRect().top-location.top-scroller.clientTop+scroll;
      scroller.scrollTop=worksheetPageScroll(scroll,0,start+offsets[index]*scale,
        start+offsets[index+1]*scale,scroller.clientHeight,worksheetPageViewport(scroller,table).top);
    }
    const left=(rowGutter+visibleColumns.filter(column=>column.c<next.c).reduce((sum,column)=>sum+widths[column.c],0))*scale;
    const gutter=rowGutter*scale;
    if(left<scroller.scrollLeft+gutter)scroller.scrollLeft=left-gutter;
    else if(left+widths[next.c]*scale>scroller.scrollLeft+scroller.clientWidth)scroller.scrollLeft=left+widths[next.c]*scale-scroller.clientWidth;
    scroller.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    const view=viewport.current;
    if(!view||!active||!gridHasFocus.current||extras.active||editing||notes.editing)return;
    const field=view.querySelector('input.lw-ime-ready');
    const focused=view.ownerDocument.activeElement;
    if(field&&focused!==field&&(focused===view||focused===view.ownerDocument.body||focused?.matches('input.lw-ime-ready'))){
      field.focus({preventScroll:true});
    }
  },[end,start,stop,active,busy,Boolean(extras.active),editing===null,notes.editing]);
  useEffect(()=>()=>{if(scrollFrame.current!==null)popup.cancelAnimationFrame(scrollFrame.current);},[popup]);
  function gridScroll(event){
    if(scrollFrame.current!==null)return;
    const view=event.currentTarget;
    scrollFrame.current=popup.requestAnimationFrame(()=>{scrollFrame.current=null;setTop(view.scrollTop);});
  }
  function toggleClassification(collapsed) {
    if(busy||editing||collapsed===classificationCollapsed)return;
    const scroll=viewport.current.scrollLeft;
    const groupWidth=widths.slice(0,CLASSIFICATION_COLUMN_COUNT).reduce((sum,width)=>sum+width,0)*scale;
    const firstRemaining=visibleColumns.find(column=>column.c>=CLASSIFICATION_COLUMN_COUNT);
    if(collapsed&&!firstRemaining)return;
    setClassificationCollapsed(collapsed);
    if(collapsed){
      const keepVisible=position=>position.c<CLASSIFICATION_COLUMN_COUNT?{...position,c:firstRemaining.c}:position;
      setAnchor(keepVisible);
      setEnd(keepVisible);
      if(end.c<CLASSIFICATION_COLUMN_COUNT){setPickerSearch('');notes.close();}
    }
    dragging.current=false;
    popup.requestAnimationFrame(()=>{
      if(scroll>0)viewport.current.scrollLeft=Math.max(0,scroll+(collapsed?-groupWidth:groupWidth));
    });
  }
  function beginEdit(value) {
    if(!canManage||busy||!hasSelection||isAmount(end.c))return;
    if(STANDARD_FIELDS[COLUMNS[end.c][0]]){setPickerSearch(value??'');popup.document.querySelector('.standards-search')?.focus();return;}
    skipBlur.current=false;
    setEditing({r:end.r,c:end.c,value:value??String(displayedFormula(rows[end.r][COLUMNS[end.c][0]])??''),textMode:value===undefined});
  }
  function editFormulaBar(value){
    skipBlur.current=false;
    setEditing(current=>({r:end.r,c:end.c,value,source:'bar',
      textMode:current?.r===end.r&&current.c===end.c?current.textMode:true}));
  }
  function toggleEditMode(){
    setEditing(current=>current&&{...current,textMode:worksheetF2TextMode(current.value,current.textMode)});
  }
  useFormulaPicking(viewport,popup,editing&&cellAddress(editing.r,editing.c),editing?.value,value=>setEditing({...editing,value}),extras.navigation,editing?.textMode);
  function commitEdit(dr=0,dc=0,entryArrow) {
    if(!editing||composing.current)return;
    skipBlur.current=true;
    try {
      if(change(pasteCells(rows,editing,[[storedFormula(editing.value)]])))repeated.current={
        kind:'value',value:editing.value,row:rowNumber(editing.r),column:editing.c,
      };
    } catch(error) { setErrors([error.message]); }
    setEditing(null);
    if(entryArrow){
      const target=extras.navigation.step(parseInsertAddress(cellAddress(editing.r,editing.c)),entryArrow);
      jumpToAddress(excelColumn(target.column)+target.row);
    }else move(editing.r+dr,editing.c+dc);
  }
  function editKeyDown(event){
    event.stopPropagation();
    if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||composing.current)return;
    const arrow=worksheetEntryArrow(event,editing.value,editing.textMode);
    if(arrow||event.key==='Enter'||event.key==='Tab'){
      event.preventDefault();
      if(event.repeat)return;
      const direction=event.shiftKey?-1:1;
      const stay=event.key==='Enter'&&(event.ctrlKey||event.metaKey);
      commitEdit(event.key==='Enter'&&!stay?direction:0,event.key==='Tab'?direction:0,arrow);
    }else if(event.key==='Escape'){
      event.preventDefault();
      cancelEdit();
    }else if(event.key==='F2'){
      event.preventDefault();
      if(!event.repeat)toggleEditMode();
    }
  }
  function cancelEdit(){
    skipBlur.current=true;
    composing.current=false;
    setEditing(null);
    viewport.current.focus({preventScroll:true});
  }
  function autoSum(){
    if(!canManage||busy||end.c<9||end.c>17||isAmount(end.c)){setErrors(['수량 또는 단가의 빈 셀을 선택하세요.']);return;}
    if(rows[end.r]?.[COLUMNS[end.c][0]]!==''||end.r===0){setErrors(['합계를 표시할 빈 셀을 선택하세요. 위쪽 연속 숫자 셀을 합산합니다.']);return;}
    let first=end.r-1;while(first>0&&rows[first-1][COLUMNS[end.c][0]]!=='')first--;
    change(pasteCells(rows,end,[['=SUM('+letters[end.c]+(first+1)+':'+letters[end.c]+end.r+')']]));
  }
  function clearCells(){
    if(extras.active)return extras.clear();
    const area=currentPhysicalRange();
    if(area&&clearPhysicalRanges([area]))repeated.current={kind:'clear'};
  }
  function clearPhysicalRanges(areas,nextExtras=extraRef.current){
    let changed=false;
    const next=rows.map((row,index)=>{
      const physicalRow=rowNumber(index);
      let edited=row;
      for(const [top,bottom,left,right] of areas){
        if(physicalRow<top||physicalRow>bottom)continue;
        for(let c=Math.max(0,left);c<=Math.min(COLUMNS.length-1,right);c++){
          const key=COLUMNS[c][0];
          if(isAmount(c)||edited[key]==='')continue;
          if(edited===row)edited={...row};
          edited[key]='';
          changed=true;
        }
      }
      return edited;
    });
    if(!changed&&nextExtras===extraRef.current)return false;
    return change(next,nextExtras);
  }
  function formatPhysicalRanges(areas,patch,nextExtras){
    return change(rows.map((row,index)=>{
      const r=rowNumber(index);
      let cells;
      for(const [top,bottom,left,right] of areas){
        if(r<top||r>bottom)continue;
        for(const {c,key} of visibleColumns){
          if(c<left||c>right)continue;
          cells??={...row._cells};
          cells[key]={...cells[key],...resolveFormatPatch(patch,{
            top:r===top,bottom:r===bottom,left:c===left,right:c===right,
          })};
        }
      }
      return cells?{...row,_cells:cells}:row;
    }),nextExtras);
  }
  function writePhysicalRanges(areas,nextExtras){
    let changed=false;
    const next=rows.map((row,index)=>{
      const r=rowNumber(index);
      let edited=row;
      for(const {bounds:[top,bottom,left,right],read} of areas){
        if(r<top||r>bottom)continue;
        for(const {c,key} of visibleColumns){
          if(c<left||c>right)continue;
          const {value,format}=read(r,c);
          if((value===undefined||isAmount(c))&&!format)continue;
          if(edited===row)edited={...row,_cells:{...row._cells}};
          if(value!==undefined&&!isAmount(c))edited[key]=storedFormula(value);
          if(format)edited._cells[key]={...edited._cells[key],...format};
          changed=true;
        }
      }
      return edited;
    });
    if(!changed&&nextExtras===extraRef.current)return false;
    return change(next,nextExtras);
  }
  function readBaseFormat(r,c){return rows[r-CONTRACT_FIRST_DATA_ROW]?._cells?.[COLUMNS[c]?.[0]];}
  function formulaBarValue(r,c){
    const key=COLUMNS[c]?.[0];
    return key&&isAmount(c)?'='+statementAmountFormula(rowNumber(r),key.startsWith('contract')?'contract':'execution'):
      displayedFormula(rows[r]?.[key])??'';
  }
  function readClipboardCell(r,c,values=false){
    const key=COLUMNS[c]?.[0],index=r-CONTRACT_FIRST_DATA_ROW;
    if(!key)return '';
    if(values||isAmount(c))return evaluated.rows[index]?.[key]??'';
    return displayedFormula(rows[index]?.[key])??'';
  }
  function clipboardText(values=false){
    const {r0,r1,c0,c1}=range;
    return clipboardTsv(Array.from({length:r1-r0+1},(_,r)=>Array.from({length:c1-c0+1},(_,c)=>
      readClipboardCell(rowNumber(r0+r),c0+c,values))));
  }
  function rememberContractCopy(){
    const text=clipboardText();
    rememberCopy(viewport.current,text,clipboardText(true),{readFormat:readBaseFormat,start:{row:rowNumber(range.r0),column:range.c0},
      readWidth:readColumnWidth,worksheet});
    return text;
  }
  async function copySelection(){
    try{
      await popup.navigator.clipboard.writeText(rememberContractCopy());
    }catch{setErrors(['Ctrl+C로 복사해 주세요.']);}
  }
  async function cutSelection(){
    try{
      if(range.c0===range.c1&&isAmount(range.c0))return;
      await popup.navigator.clipboard.writeText(clipboardText());
      clearCells();
    }catch{setErrors(['잘라내지 못했습니다. 클립보드 권한을 확인하세요.']);}
  }
  function applyPaste(source,mode){
    if(!canManage||busy||!hasSelection)return;
    const {r0,r1,c0,c1}=range;
    const addressAt=(r,c)=>({row:rowNumber(r0+r),column:c0+c});
    const block=pasteGrid(source,mode,r1-r0+1,c1-c0+1,addressAt,viewport.current,{readDestination:extras.readPasteCell,worksheet});
    if(c0+block[0].length>COLUMNS.length){
      extras.writePasteBlock(block,addressAt);
      return;
    }
    const sizes=pastedColumnWidths([{block,addressAt}]);
    if(!block.some(line=>line.some(({value,format},i)=>format||(value!==undefined&&!isAmount(c0+i))))){
      pasteWidths(sizes);
      return;
    }
    const storesValues=block.some(line=>line.some(cell=>cell.value!==undefined));
    const updated=!storesValues?rows:pasteCells(rows,{r:r0,c:c0},
      block.map(line=>line.map(({value})=>value===undefined?undefined:storedFormula(value))));
    const next=updated.map((row,r)=>{
      const line=block[r-r0];
      if(!line?.some(cell=>cell.format))return row;
      const cells={...row._cells};
      line.forEach(({format},i)=>{
        const key=COLUMNS[c0+i][0];
        if(format)cells[key]={...cells[key],...format};
      });
      return {...row,_cells:cells};
    });
    if(change(next))pasteWidths(sizes);
  }
  const {paste:pasteSelection,capture:pasteCapture,shortcut:pasteShortcut,nativePaste}=useWorkbookPaste(popup,applyPaste,
    message=>setErrors([message]),()=>viewport.current?.focus({preventScroll:true}));
  function openCellMenu(event,r,c,selected){
    if(editing||!rows[r])return;
    if(event.target.closest?.('td.lw-cross-selected'))return extras.openMenu(event);
    extras.clearFocus();
    event.preventDefault();
    if(!selected){setHeaderAxis(null);setAnchor({r,c});setEnd({r,c});setPickerSearch('');}
    setCellMenu({...cellMenuAt(event,viewport.current.querySelector('td.active')),r,c});
  }
  function keyDown(event) {
    if(composing.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
    if(!editing&&!extras.editing&&(event.ctrlKey||event.metaKey)&&event.shiftKey&&!event.altKey&&event.code==='Space'){
      event.preventDefault();selectAll();return;
    }
    if(!editing&&extras.handleKey(event,currentPhysicalRange,()=>hasSelection?cellAddress(end.r,end.c):'',
      ()=>hasSelection?cellAddress(anchor.r,anchor.c):''))return;
    if(editing||event.target.matches('input:not(.lw-ime-ready),textarea,select'))return;
    const ctrl=event.ctrlKey||event.metaKey;
    if(canInsert&&pasteShortcut(event,()=>setShowPasteOptions(true)))return;
    if(ctrl&&!event.shiftKey&&!event.altKey&&event.key==='1'&&canInsert){event.preventDefault();setShowFormat(true);return;}
    const shortcutFormat=worksheetFormatShortcut(event,insertionMeta);
    if(canInsert&&shortcutFormat){event.preventDefault();format(shortcutFormat);return;}
    if(isWorksheetMenuKey(event)){
      event.preventDefault();
      if(!event.repeat)openCellMenu(event,end.r,end.c,true);
      return;
    }
    if(event.key==='Escape')setPaint(null);
    if(ctrl&&event.key.toLowerCase()==='z'){event.preventDefault();history(!event.shiftKey);return;}
    if(ctrl&&event.key.toLowerCase()==='y'){event.preventDefault();history(false);return;}
    if(ctrl&&event.key.toLowerCase()==='a'){event.preventDefault();selectAll();return;}
    if(!hasSelection)return;
    if(extras.crossBoundary(event,cellAddress(end.r,end.c),cellAddress(anchor.r,anchor.c),target=>{
      move(target.row-CONTRACT_FIRST_DATA_ROW,target.column,event.shiftKey);
      return true;
    }))return;
    if(event.key==='F4'&&canManage&&!busy){
      event.preventDefault();
      const previous=repeated.current;
      if(previous?.kind==='format')format(previous.patch);
      if(previous?.kind==='clear')clearCells();
      if(previous?.kind==='insert')insertRows({r0:end.r,r1:end.r+previous.count-1,c0:end.c});
      if(previous?.kind==='value'&&!isAmount(end.c)&&!STANDARD_FIELDS[COLUMNS[end.c][0]]){
        try{change(pasteCells(rows,end,[[shiftFormula(storedFormula(previous.value),rowNumber(end.r)-previous.row,end.c-previous.column)]]));}
        catch(error){setErrors([error.message]);}
      }
      return;
    }
    if(!event.shiftKey&&!ctrl&&!event.altKey&&
      ((event.key==='ArrowRight'&&end.c===lastColumn)||(event.key==='ArrowDown'&&end.r===visibleRows.at(-1)))){
      const address=event.key==='ArrowRight'?'U'+rowNumber(end.r):letters[end.c]+rowNumber(rows.length);
      if(extras.enter(address)){event.preventDefault();return;}
    }
    const delta={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],Tab:[0,event.shiftKey?-1:1],Enter:[event.shiftKey?-1:1,0]}[event.key];
    if(delta){event.preventDefault();move(end.r+delta[0],end.c+delta[1],event.shiftKey&&event.key.startsWith('Arrow'));return;}
    if(event.key==='F2'){
      event.preventDefault();
      if(event.shiftKey&&canInsert)openNoteAt();
      else beginEdit();
      return;
    }
    if(event.altKey&&(event.code==='Equal'||event.key==='=')){event.preventDefault();autoSum();return;}
    if(event.key==='Delete'||event.key==='Backspace') {
      if(!canManage)return;event.preventDefault();
      clearCells();return;
    }
    if(event.key.length===1&&!ctrl&&!event.altKey&&!event.target.matches('.lw-ime-ready')){
      event.preventDefault();beginEdit(event.key);
    }
  }
  async function inspectVersion(version,download=false) {
    if(!draft.startOperation())return;
    setErrors([]);
    try {
      const items=await onReadVersion(version.id);
      if(download)await downloadStatement(projectName,items,popup.document);
      else setHistoryView({version,items});
    } catch(error){setErrors([error.message]);}
    finally{draft.finishOperation();}
  }
  const summary=useMemo(()=>{
    if(evaluated.errors.length)return null;
    const sums={contract:0,execution:0};
    for(const row of evaluated.rows)for(const key of ['contract','execution']) {
      const n=Number(row[key+'_amount']||0);
      if(!Number.isFinite(n))return null;
      sums[key]+=n;
      if(!Number.isSafeInteger(sums[key]))return null;
    }
    return sums;
  },[evaluated]);
  async function accept() {
    if(!draft.startOperation())return;
    setErrors([]);
    try {
      if(evaluated.errors.length){
        setErrors(evaluated.errors.slice(0,10).map(visibleFormulaError));
        return;
      }
      const classified=classifyStatementRows(evaluated.rows,initialRows);
      const workbook=await createStatementWorkbook(projectName,classified);
      const result=await readStatementWorkbook(await workbook.xlsx.writeBuffer(),projectName);
      if(result.errors.length){setErrors(result.errors);return;}
      const nextRows=classifyStatementRows(rows,initialRows);
      const editor={...snapshot(),rows:nextRows};const applied=await onAccept({...result,editor});
      setRows(nextRows);setDirty(false);setToast('계약·실행내역 '+applied.revision+'차 버전을 적용했습니다.');
    } catch(error){setErrors([error.message]);}
    finally{draft.finishOperation();}
  }
  function selectStandard(code) {
    const key=COLUMNS[end.c][0];
    const next=rows.map((row,r)=>{
      if(r<range.r0||r>range.r1)return row;
      if(key==='composition')return setProcessComposition(row,code);
      const value={...row,[key]:code};
      if(code&&!value.composition&&key==='process')value.composition='단독';
      if(code&&!value.composition&&key.startsWith('process_'))value.composition='복합';
      return value;
    });
    if(change(next)) { setPickerSearch(''); viewport.current.focus({preventScroll:true}); }
  }
  function selectCompositeProcess(code){
    change(rows.map((row,index)=>index===end.r?toggleCompositeProcess(row,code):row));
  }
  function classifyRows(){
    const next=classifyStatementRows(rows,initialRows);
    if(next.some((row,index)=>row!==rows[index])&&!change(next))return;
    setToast(classificationSummary(next,rows)||'자동 분류할 항목이 없습니다.');
  }
  function finishClose() {
    // React state/effect cleanup may run after window.close(). Bypass the stale
    // beforeunload guard synchronously only after save or explicit discard.
    approvedClose.current=true;
    onClose();
  }
  function close({pendingPayment=false}={}){
    if(dirty||additionalDirty||pendingPayment){setClosing({pendingPayment});return;}
    finishClose();
  }
  useLayoutEffect(()=>{onController?.({save,close,dirty,busy:draft.busy,closing,zoom,openHistory:()=>setShowHistory(true)});});
  const closeDialog=useRef(null),closeTitleId=useId(),closeDescriptionId=useId();
  useLayoutEffect(()=>{
    if(closing&&!closeDialog.current.open)closeDialog.current.showModal();
  },[closing]);
  function cancelClose(){
    closeDialog.current.close();
    setClosing(false);
  }
  function validAddress(value){
    const position=parseInsertAddress(value);
    return Boolean(position&&position.column<COLUMNS.length&&position.row>=CONTRACT_FIRST_DATA_ROW&&position.row<rows.length+CONTRACT_FIRST_DATA_ROW&&
      visibleRowIndex.has(position.row-CONTRACT_FIRST_DATA_ROW)&&!hidden.columns.has(position.column));
  }
  function jumpToAddress(value){
    if(!validAddress(value))return extras.enter(value);
    extras.clearFocus();
    const {row,column}=parseInsertAddress(value);
    const index=row-CONTRACT_FIRST_DATA_ROW;
    if(column<firstColumn){
      setClassificationCollapsed(false);
      move(index,column);
      setAnchor({r:index,c:column});setEnd({r:index,c:column});viewport.current.scrollLeft=0;
    }else move(index,column);
    return true;
  }
  function linkAddress(object,translate){
    return object?.kind==='link'?{...object,text:translate('='+object.text).slice(1)}:object;
  }
  const insertionMeta=rows[end.r]?._cells?.[COLUMNS[end.c][0]]||{};
  const canInsert=canManage&&!busy&&!editing&&hasSelection;
  const canWrite=canInsert&&!isAmount(end.c)&&!STANDARD_FIELDS[COLUMNS[end.c][0]];
  const insertTools={
    current:linkAddress(insertionMeta.inserted,displayedFormula),address:cellAddress(end.r,end.c),canChange:canInsert,
    canWriteFormula:canWrite&&end.c>=9&&end.c<=18,canWriteText:canWrite&&(end.c<9||end.c>18),
    readRange:()=>({
      overLimit:range.r1-range.r0>=MAX_INSERT_ROWS||range.c1-range.c0>=MAX_INSERT_COLUMNS,
      headers:COLUMNS.slice(range.c0,Math.min(range.c1+1,range.c0+MAX_INSERT_COLUMNS)).map(([,label])=>label),
      rows:evaluated.rows.slice(range.r0,Math.min(range.r1+1,range.r0+MAX_INSERT_ROWS)).map(row=>
        COLUMNS.slice(range.c0,Math.min(range.c1+1,range.c0+MAX_INSERT_COLUMNS)).map(([key])=>row[key]??'')),
    }),
    validAddress,
    jump:jumpToAddress,
    writeValue(value){return canWrite&&change(pasteCells(rows,end,[[storedFormula(value)]]));},
    writeObject(inserted){
      if(!canInsert)return false;
      const existing=rows.flatMap(row=>Object.values(row._cells||{}).map(cell=>cell.inserted).filter(Boolean));
      if(insertObjectBytes(existing,inserted,insertionMeta.inserted)>INSERT_OBJECT_LIMIT)throw Error('삽입 항목의 문서 용량 한도를 초과했습니다.');
      return change(rows.map((row,index)=>index===end.r?{...row,_cells:{...row._cells,[COLUMNS[end.c][0]]:{...insertionMeta,inserted:linkAddress(inserted,storedFormula)}}}:row));
    },
  };
  function setSelectedPrintArea(){
    if(extras.headerAxis){
      const axis=extras.headerAxis;
      const ids=axis==='columns'?visibleColumns.map(column=>column.c).filter(c=>extras.pickedHeader(axis,c)):
        visibleRows.filter(r=>extras.pickedHeader(axis,rowNumber(r)));
      if(ids.length)setPrintArea({[axis]:new Set(ids)});
      return;
    }
    setPrintArea({
      rows:new Set(visibleRows.filter(r=>r>=range.r0&&r<=range.r1)),
      columns:new Set(visibleColumns.filter(column=>column.c>=range.c0&&column.c<=range.c1).map(column=>column.c)),
    });
  }
  function visitSelection(visit){
    const areas=extras.ranges??[currentPhysicalRange()].filter(Boolean);
    for(const r of visibleRows){
      const physicalRow=rowNumber(r);
      const intersections=areas.filter(([top,bottom])=>physicalRow>=top&&physicalRow<=bottom);
      if(!intersections.length)continue;
      for(const {c,key} of visibleColumns)if(intersections.some(([, ,left,right])=>c>=left&&c<=right))
        visit(selectionCellValue(evaluated.rows[r][key],c>=9&&c<=18));
    }
    if(extras.multiActive)extras.visitPickedExtraValues?.(visit);
  }
  const selectionSummary=selectionTarget&&(!extras.active&&hasSelection||extras.multiActive)&&!printing?summarizeSelection(visitSelection):null;
  const pickedRows=r=>extras.multiActive?extras.ranges.some(([top,bottom])=>rowNumber(r)>=top&&rowNumber(r)<=bottom):
    hasSelection&&r>=range.r0&&r<=range.r1;
  const pickedColumns=c=>extras.multiActive?extras.ranges.some(([, ,left,right])=>c>=left&&c<=right):
    hasSelection&&c>=range.c0&&c<=range.c1;
  function analyzeSelection(){
    const values=[];
    visitSelection(value=>values.push(value));
    setAnalysisValues(values);
  }
  const pageLayout={...page,gridlines,onGridlines:()=>setGridlines(value=>!value),
    setArea:!editing&&setSelectedPrintArea,clearArea:printArea&&(()=>setPrintArea(null)),
    addBreak:range.r0>visibleRows[0]&&(()=>addRowBreak(range.r0)),
    clearBreaks:hasBreaks&&clearBreaks,openSetup:()=>page.setShowSetup(true),
  };
  function sheetFormulas(){
    return rows.flatMap((row,r)=>COLUMNS.flatMap(([key],c)=>isFormula(row[key])?[{
      address:cellAddress(r,c),value:displayedFormula(row[key]),
    }]:[]));
  }
  function showTrace(direction){
    const address=cellAddress(end.r,end.c);
    const items=formulaTrace({expression:displayedFormula(rows[end.r]?.[COLUMNS[end.c][0]]),address,
      formulas:direction==='dependents'?sheetFormulas():[],getAddress:validAddress,jump:jumpToAddress,direction});
    setCommandDialog({title:direction==='precedents'?'참조되는 셀 추적':'참조하는 셀 추적',items,
      summary:items.length?address+' 기준으로 확인한 참조입니다.':'이 시트에서 표시할 참조가 없습니다.'});
  }
  function noteItems(){
    return visibleRows.flatMap(r=>visibleColumns.flatMap(({key,c})=>{
      const text=rows[r]?._cells?.[key]?.note;
      const label=cellAddress(r,c);
      return text?[{label,value:text,action:()=>{jumpToAddress(label);openNoteAt(r,c);}}]:[];
    }));
  }
  function nextNote(direction){
    const items=noteItems();
    if(!items.length){setErrors(['표시된 셀에 메모가 없습니다.']);return;}
    const index=items.findIndex(item=>item.label===cellAddress(end.r,end.c));
    items[(index<0?(direction<0?items.length-1:0):index+direction+items.length)%items.length].action();
  }
  function showErrors(){
    const items=evaluated.errors.slice(0,200).map(error=>{
      const match=/^([A-T])([1-9]\d*): (.*)$/.exec(error);
      if(!match)return {label:error};
      const label=match[1]+rowNumber(Number(match[2])-1);
      return {label,value:match[3],action:validAddress(label)?()=>jumpToAddress(label):null};
    });
    setCommandDialog({title:'오류 검사',items,summary:items.length?'계산 결과에 표시된 오류입니다.':'계산 결과에 표시된 오류가 없습니다.'});
  }
  function fitSelection(){
    const width=visibleColumns.filter(column=>column.c>=range.c0&&column.c<=range.c1).reduce((sum,column)=>sum+widths[column.c],rowGutter);
    const height=visibleRows.filter(r=>r>=range.r0&&r<=range.r1).reduce((sum,r)=>sum+(settings.rows[r]??defaultRowHeight),
      viewport.current.querySelector('thead').offsetHeight);
    changeZoom(fitWorksheetSelection(viewport.current,width,height,50));
  }
  function applyColumnFilter(values){
    const key=filterColumn;
    setColumnFilters(current=>{
      const next={...current};
      if(values===null)delete next[key];
      else next[key]=values;
      return next;
    });
    setFilterColumn(null);
    viewport.current.scrollTop=0;
  }
  const activeKey=COLUMNS[end.c][0];
  const commands={
    formula:{precedents:hasSelection&&(()=>showTrace('precedents')),dependents:hasSelection&&(()=>showTrace('dependents')),
      toggle:()=>setShowFormulas(value=>!value),shown:showFormulas,audit:showErrors,
      recalculate:()=>{setRows(current=>[...current]);setToast('이 시트의 수식을 다시 계산했습니다.');}},
    data:{filter:()=>setFilterColumn(activeKey),clearFilter:Object.keys(columnFilters).length>0&&(()=>setColumnFilters({})),
      duplicates:hasSelection&&(()=>{const items=duplicateItems(visibleRows.map(r=>evaluated.rows[r][activeKey]));
        setCommandDialog({title:'중복값 확인',items,summary:items.length?COLUMNS[end.c][1]+' 열의 중복값입니다.':'표시된 행에 중복값이 없습니다.'});}),
      expand:classificationCollapsed&&(()=>toggleClassification(false)),collapse:!classificationCollapsed&&(()=>toggleClassification(true))},
    review:{add:canInsert&&(()=>openNoteAt()),addLabel:insertionMeta.note?'메모 편집':'새 메모',remove:canInsert&&insertionMeta.note&&(()=>{applyNote(end,'');notes.close();}),
      previous:()=>nextNote(-1),next:()=>nextNote(1),list:()=>{const items=noteItems();setCommandDialog({title:'메모 모두 보기',items,summary:items.length?'셀 주소를 누르면 해당 메모를 엽니다.':'표시된 셀에 메모가 없습니다.'});},
      statistics:()=>setCommandDialog({title:'시트 통계',items:[
        {label:'표시 행',value:visibleRows.length},{label:'표시 열',value:visibleColumns.length},
        {label:'수식',value:sheetFormulas().length},{label:'표시된 메모',value:noteItems().length},
      ]})},
    view:{mode:viewMode,setMode:setViewMode,zoom:()=>setZoomDialog(true),fitSelection:hasSelection&&fitSelection},
  };
  const filterValues=filterColumn?[...new Set(evaluated.rows.map(row=>String(row[filterColumn]??'')))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})):[];
  const historyButton=<button disabled={busy||Boolean(editing)} onClick={()=>setShowHistory(true)}>적용 이력</button>;
  return <div ref={sheetRoot} className="sheet-app lw-page-sheet" data-view-mode={viewMode} data-freeze={freeze} {...page.sheetData} style={page.sheetStyle} onKeyDownCapture={event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();event.stopPropagation();if(canManage&&!busy&&!closing)save();}}}>
    <header className="sheet-title">
      <div className="sheet-title-content"><strong>내역서작성</strong><span>{projectName}</span>
        <div className="sheet-title-actions">
          <button disabled={busy} onClick={downloadTemplate}>양식 다운로드</button>
          <button disabled={!canManage||busy||Boolean(editing)} onClick={chooseUploadFile}>엑셀 업로드</button>
          <button disabled={!canManage||busy||Boolean(editing)} onClick={classifyRows}>공사위치·공종 자동 분류</button>
          <input ref={fileInput} type="file" accept=".xlsx" hidden onChange={upload}/>
          {historyButton}{monthControls}
        </div>
      </div>
      <div className="sheet-title-actions lw-title-document-actions">
        <button disabled={!canManage||busy||Boolean(editing)} onClick={async event=>{
          const button=event.currentTarget;
          await save();
          const focused=popup.document.activeElement;
          if(active&&(focused===popup.document.body||focused===button))viewport.current?.focus({preventScroll:true});
        }}>문서 저장</button>
        <button onClick={onRequestClose??close} disabled={busy}>닫기</button>
        <button className="primary" onClick={accept} disabled={!canManage||busy||Boolean(editing)}>{busy?'처리 중…':'시스템 적용'}</button>
      </div>
    </header>
    <LaborWorkbookRibbon mergeTools={extras.active?extras:null} insertTools={extras.active?undefined:insertTools} commands={extras.active?{view:commands.view}:commands} freeze={freeze} onFreeze={()=>setFreeze(value=>!value)} pageLayout={pageLayout} onPrint={printSheet} onDimensions={showDimensions} gridlines={gridlines} onGridlines={()=>setGridlines(value=>!value)} formulaBar={formulaBar} onFormulaBar={()=>setFormulaBar(value=>!value)} onUndo={canManage&&!busy&&!editing&&undo.length?()=>history(true):null} onRedo={canManage&&!busy&&!editing&&redo.length?()=>history(false):null} onNormalZoom={()=>changeZoom(100)} painting={!!paint} onPaint={extras.active?undefined:setPaint} onFind={()=>extras.openSheetDialog('find',()=>cellAddress(end.r,end.c))} onAutoSum={extras.active?extras.autoSum:autoSum} onCut={extras.active?extras.cutSelection:cutSelection} meta={extras.active?extras.meta:insertionMeta} disabled={extras.active?!extras.canEdit||extras.editing:!canInsert} readonly={!canManage||busy||Boolean(editing)} canSelect={Boolean(extras.active)||hasSelection} onFormat={format} onNote={extras.active?undefined:()=>openNoteAt()} onAdd={!extras.active&&rows.length<MAX_ROWS?()=>insertRows():null} onRemove={extras.active?null:()=>removeRows()}
      onCopy={extras.active?extras.copySelection:copySelection} onPaste={extras.active?extras.applyPasteOption:()=>pasteSelection()} onClear={clearCells}
      onFill={direction=>extras.fillSelection(direction,currentPhysicalRange)}
      onFormula={()=>{setFormulaBar(true);popup.requestAnimationFrame(()=>viewport.current?.closest('.sheet-app')?.querySelector('.sheet-value')?.focus());}} onFit={()=>changeZoom(Math.max(30,Math.min(150,Math.floor(viewport.current.clientWidth/(rowGutter+visibleColumns.reduce((sum,{c})=>sum+widths[c],0))*100))))}/>

    {notes.overlay}
    <WorkbookSelectionSummary target={selectionTarget} summary={selectionSummary} meta={insertionMeta}/>
    <WorkbookFormulaBar hidden={!formulaBar} address={cellAddress(end.r,end.c)} onJump={value=>value.includes(':')?extras.jumpToRange(value):jumpToAddress(value)}
      disabled={!canManage||busy||!hasSelection||Boolean(STANDARD_FIELDS[COLUMNS[end.c][0]])||isAmount(end.c)}
      value={editing?.value??formulaBarValue(end.r,end.c)} editing={Boolean(editing)}
      onChange={editFormulaBar}
      onF2={()=>editing?toggleEditMode():editFormulaBar(String(formulaBarValue(end.r,end.c)))}
      onCommit={()=>{if(skipBlur.current){skipBlur.current=false;return;}commitEdit();}} onCancel={cancelEdit} {...(extras.active?extras.formula:{})}/>
    <WorkbookColumnGroup collapsed={classificationCollapsed} onChange={toggleClassification} disabled={busy||Boolean(editing)}
      gutterWidth={rowGutter*scale} groupWidth={widths.slice(0,CLASSIFICATION_COLUMN_COUNT).reduce((sum,width)=>sum+width,0)*scale}>
      <div className="sheet-totals"><span>{versions[0]?versions[0].revision+'차 적용':'등록 전'} · 편집 중 금액</span><span>계약 <b>{summary?summary.contract.toLocaleString('ko-KR')+'원':'계산 확인 필요'}</b></span><span>실행 <b>{summary?summary.execution.toLocaleString('ko-KR')+'원':'계산 확인 필요'}</b></span><span>차액 <b>{summary?(summary.contract-summary.execution).toLocaleString('ko-KR')+'원':'—'}</b></span></div>
    </WorkbookColumnGroup>
    <div className="sheet-workspace">
    <div ref={viewport} onFocusCapture={()=>{gridHasFocus.current=true;}}
      onBlurCapture={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))gridHasFocus.current=false;}}
      onMouseDownCapture={e=>{
      if(editing)return;
      if(extras.multiPointerDown(e,currentPhysicalRange)){notes.close();setHeaderAxis(null);setCellMenu(null);return;}
      extras.extendClick(e,()=>cellAddress(anchor.r,anchor.c));
    }}
      onMouseOverCapture={e=>{if(!editing&&!extras.active&&e.target.closest?.('td[data-extra-address]'))extras.extendDrag(e,()=>cellAddress(anchor.r,anchor.c));}}
      onMouseOver={e=>{if(!editing&&e.target.closest('td[data-extra-address]'))extras.extendDrag(e,()=>cellAddress(anchor.r,anchor.c));}} className={'sheet-scroll'+(gridlines?'':' lw-no-grid')+(extras.active?' lw-extra-active':'')} tabIndex={0} role="grid" aria-label="계약 실행내역 편집" aria-rowcount={rowNumber(rows.length-1)} aria-colcount={20}
      onScroll={gridScroll} onKeyDown={keyDown}
      onCopy={event=>{if(extras.copy(event)||editing||!hasSelection)return;event.preventDefault();writeWorkbookCopy(popup,event.clipboardData,rememberContractCopy());}}
      onPaste={event=>{if(!extras.paste(event)&&!editing&&canManage&&!busy&&hasSelection)nativePaste(event);}}>
      <div className={preview?"lw-preview-frame":undefined} style={preview?{zoom:scale}:{display:"contents"}}><table className="sheet-table" style={{zoom:preview?1:scale,'--lw-grid-scale':scale,width:formWidth+extras.width,'--contract-title-width':Math.max(0,viewportWidth/scale-rowGutter)+'px'}}><colgroup><col style={{width:rowGutter}}/>{visibleColumns.map(({c})=><col key={c} style={{width:widths[c]}} data-print-column-break={columnBreaks.has(c)||undefined}/>)}{extras.columns}</colgroup>
        <thead><tr className="lw-contract-letters"><th className="row-number lw-contract-corner"><WorkbookSelectAll onSelect={selectAll} pressed={headerAxis==='all'}/></th>{visibleColumns.map(({c})=><th key={c} className="lw-command-heading" data-worksheet-column={c} data-heading-selected={pickedColumns(c)||undefined} onClick={event=>selectHeader(event,'columns',c)} onContextMenu={event=>selectHeader(event,'columns',c)}>{letters[c]}<SizeHandle axis="columns" label={letters[c]+'열'} size={widths[c]} scale={scale} onSize={size=>setSize('columns',[c],size)}/></th>)}{extras.extrasFor(0,'letters')}</tr>
          <tr className="lw-document-title" aria-rowindex={1}><th className="row-number" aria-label="1행">1</th><td colSpan={visibleColumns.length} {...extras.headingProps(titleCell)}>
            <div className="lw-sheet-title-content"><h2>계약·실행내역</h2><div><span>현장명 : {projectName}</span><span>{workbookSignatureLabel({author})}</span></div></div>
          </td>{extras.headerCells}</tr>
          {headingRows.map((cells,i)=><tr key={i} aria-rowindex={i+2}><th className="row-number">{i+2}</th>
            {cells.map(cell=><th key={cell.column} className={cell.tone} colSpan={cell.span} {...extras.headingProps(cell)}>{cell.label}</th>)}
            {extras.headerCells}</tr>)}
        </thead><tbody>
          {start>0&&<tr className="pad"><td colSpan={visibleColumns.length+1} style={{height:offsets[start]}}/></tr>}
          {visibleRows.slice(start,stop).map(r=>{
            const row=rows[r];
            const review=!printing&&row.item_name?standardIssues(row,{complete:true}):[];
            return <tr key={r} aria-rowindex={rowNumber(r)} data-page-break={pageBreaks.has(r)||undefined} style={{'--sheet-row-height':(settings.rows[r]??defaultRowHeight)+'px'}}><th className="row-number lw-command-heading" data-heading-selected={pickedRows(r)||undefined} onClick={event=>selectHeader(event,'rows',r)} onContextMenu={event=>selectHeader(event,'rows',r)}>{rowNumber(r)}<SizeHandle axis="rows" label={rowNumber(r)+'행'} size={settings.rows[r]??defaultRowHeight} scale={scale} onSize={size=>setSize('rows',[r],size)}/></th>
            {visibleColumns.map(({key,c},column)=>{
              const address=cellAddress(r,c);
              const crossClass=extras.rangeClass(address);
              const multiArea=extras.multiAreaAt?.(address);
              const active=extras.active?extras.active.row===rowNumber(r)&&extras.active.column===c:end.r===r&&end.c===c;
              const selected=extras.active?!!crossClass:r>=range.r0&&r<=range.r1&&c>=range.c0&&c<=range.c1;
              const edit=editing?.r===r&&editing?.c===c&&editing.source!=='bar';
              const value=evaluated.rows[r]?.[key],meta=row._cells?.[key];
              const formulaProblem=(isAmount(c)||isFormula(row[key]))&&isWorkbookFormulaError(value);
              const formatted=formulaProblem?(isAmount(c)?'수식 확인':value):formatCell(value,meta,c>=9&&c<=18);
              const formulaAlert=formulaProblem&&!showFormulas&&!printing;
              const detail=formulaAlert?workbookWarningText(value):undefined;
              const cellText=showFormulas&&(isAmount(c)||isFormula(row[key]))?formulaBarValue(r,c):formatted;
              const style=cellStyle(meta,value);
              const noteVisible=!printing&&Boolean(meta?.note)&&notes.isVisible(address,meta.noteVisible);
               const showReview=key===reviewColumn&&review.length>0&&!edit;
               const fieldIssues=showReview?review:review.filter(issue=>issue.key===key);
               return <td key={key} role="gridcell" aria-selected={selected} aria-readonly={isAmount(c)||undefined} data-formula-alert={formulaAlert&&!edit||undefined} data-classification-issue={fieldIssues.length>0||undefined} data-fill-row={visibleRowIndex.get(r)} data-fill-column={column} data-selection-anchor={anchor.r===r&&anchor.c===c||undefined} data-note-address={address} data-note-text={meta?.note||undefined} data-note-visible={noteVisible||undefined}
                 style={{...style,fontSize:style.fontSize?style.fontSize+'pt':undefined}} title={[formulaProblem?workbookWarningText(value):formatted,row._cells?.[key]?.inserted?'삽입 항목 있음':'',STANDARD_FIELDS[key]?.items.find(item=>item.code===row[key])?.label,isFormula(row[key])?displayedFormula(row[key]):'',...fieldIssues.map(issue=>issue.message)].filter(Boolean).join(' · ')}
                className={[crossClass,row._cells?.[key]?.note?'has-note':'',row._cells?.[key]?.inserted?'lw-has-insert':'',formulaProblem?'formula-error':'',STANDARD_FIELDS[key]?'standard-cell':'',c>=9&&c<=18?'number':'',isAmount(c)?'calculated':'',selected?'selected':'',active?'active':''].join(' ')}
                onContextMenu={event=>openCellMenu(event,r,c,selected)}
                onMouseDown={event=>{if(edit||event.button!==0)return;if(paint&&canManage&&!busy){change(rows.map((row,i)=>i===r?{...row,_cells:{...row._cells,[key]:{...row._cells?.[key],...paint}}}:row));setPaint(null);}extras.clearFocus();setPickerSearch('');setHeaderAxis(null);event.preventDefault();if(editing)commitEdit();if(!event.shiftKey)setAnchor({r,c});setEnd({r,c});dragging.current=true;viewport.current.focus({preventScroll:true});}}
                onMouseEnter={event=>{if(!editing&&extras.extendDrag(event,()=>cellAddress(anchor.r,anchor.c)))return;if(dragging.current&&!viewport.current.dataset.filling)setEnd({r,c});}}
                onDoubleClick={event=>{if(event.ctrlKey||event.metaKey||extras.multiActive)return;if(STANDARD_FIELDS[key]){setPickerSearch('');popup.document.querySelector('.standards-search')?.focus();return;}if(canManage&&!busy&&!isAmount(c)){skipBlur.current=false;setEditing({r,c,value:String(displayedFormula(row[key])??''),textMode:true});}}}>
                {(edit||active&&canManage&&!busy&&!isAmount(c)&&!STANDARD_FIELDS[key])&&
                  <WorkbookCellInput expanded={edit} scale={scale} className={edit?'lw-cell-input':'lw-cell-input lw-ime-ready'}
                    autoFocus={edit} lang="ko" autoComplete="off" spellCheck={false} aria-label={cellAddress(r,c)}
                    value={edit?editing.value:''}
                    onCompositionStart={()=>{composing.current=true;}}
                    onCompositionEnd={event=>{composing.current=false;if(!edit)beginEdit(event.currentTarget.value);}}
                    onChange={event=>edit?setEditing({...editing,value:event.target.value}):beginEdit(event.target.value)}
                    onBlur={()=>{composing.current=false;if(edit&&!skipBlur.current)commitEdit();skipBlur.current=false;}}
                    onKeyDown={edit?editKeyDown:undefined}/>}
                 {!edit&&<span className={'sheet-cell-content'+(showReview?' sheet-cell-with-review':'')} style={cellContentStyle(meta)}>{formulaAlert
                    ?<WorkbookFormulaAlert address={address} value={cellText} detail={detail} onOpen={()=>setErrors([address+' · '+detail])}/>
                     :<span className="sheet-cell-text" data-shrink={meta?.shrink} data-wrap={!!meta?.wrap} style={{...formattedTextStyle(meta),maxWidth:meta?.wrap?'100%':undefined,flexShrink:showReview||meta?.wrap?1:0,wordBreak:'break-word',whiteSpace:meta?.wrap||meta?.orientation==='vertical'?'normal':'nowrap',lineHeight:'1.3'}}>{cellText}</span>}
                   {showReview&&<span className="sheet-classification-review">확인 필요</span>}
                 </span>}
                {noteVisible&&notes.pinned(address,meta.note)}
                {!printing&&(multiArea
                  ?<span className="lw-multi-selection-mark"><WorkbookSelectionMark bounds={multiArea} row={rowNumber(r)} column={c}/></span>
                  :<WorkbookSelectionMark bounds={fillSource} preview={fill.preview} row={visibleRowIndex.get(r)} column={column} handle={fillHandle}/>)}
              </td>;
            })}{extras.extrasFor(rowNumber(r))}</tr>;})}
          {stop<visibleRows.length&&<tr className="pad"><td colSpan={visibleColumns.length+1} style={{height:offsets.at(-1)-offsets[stop]}}/></tr>}
        </tbody>{extras.rows}</table>{preview&&<WorkbookPagePreview settings={page.settings} columns={previewColumns} rows={previewRows} breakPositions={guides.breakPositions}
        onAreaChange={guides.onAreaChange} onBreakChange={guides.onBreakChange}/>}</div>
    </div>
    {headerAxis!=='all'&&!extras.active&&STANDARD_FIELDS[COLUMNS[end.c][0]] && <LaborStandardsPanel key={COLUMNS[end.c][0]} fieldKey={COLUMNS[end.c][0]} row={rows[end.r]||{}} cellAddress={cellAddress(end.r,end.c)}
      canManage={canManage} busy={busy} onSelect={selectStandard} onClear={()=>selectStandard('')}
      onToggleComposite={range.r0===range.r1?selectCompositeProcess:null}
      query={pickerSearch} onQuery={setPickerSearch} />}
    </div>
    {toast&&active&&<WorkbookToast tone="success" onDismiss={()=>setToast('')}>{toast}</WorkbookToast>}
    {uploadProgress&&<WorkbookSaveProgress mode="upload" progress={uploadProgress} onDismiss={()=>setUploadProgress(null)}/>}
    {showHistory&&createPortal(<div className="sheet-dialog-backdrop"><section className="sheet-history" role="dialog" aria-modal="true" aria-label="적용 이력"><header><strong>{historyView?historyView.version.revision+'차 내역 · 읽기 전용':'적용 이력'}</strong><div>{historyView&&<button disabled={busy} onClick={()=>setHistoryView(null)}>이력 목록</button>}<button disabled={busy} onClick={()=>{setShowHistory(false);setHistoryView(null);}}>닫기</button></div></header>
      <div className="sheet-history-body">{historyView?<table><thead><tr><th>번호</th>{COLUMNS.map(([key,label])=><th key={key}>{label}</th>)}</tr></thead><tbody>{historyView.items.map((row,i)=><tr key={i}><td>{i+1}</td>{COLUMNS.map(([key],c)=><td key={key}>{formatCell(row[key],{},c>=9&&c<=18)}</td>)}</tr>)}</tbody></table>:<table><thead><tr><th>버전</th><th>적용일시</th><th>품목</th><th>계약금액</th><th>실행금액</th><th>확인</th></tr></thead><tbody>{versions.map((v,i)=><tr key={v.id}><td>{v.revision}차 {i===0?'(현재 적용)':''}</td><td>{new Date(v.created_at).toLocaleString('ko-KR')}</td><td>{v.item_count}</td><td>{Number(v.contract_total).toLocaleString('ko-KR')}원</td><td>{Number(v.execution_total).toLocaleString('ko-KR')}원</td><td><button disabled={busy} onClick={()=>inspectVersion(v)}>내역 보기</button> <button disabled={busy} onClick={()=>inspectVersion(v,true)}>다운로드</button></td></tr>)}</tbody></table>}{!versions.length&&<p>적용 이력이 없습니다.</p>}</div>
    </section></div>,viewport.current?.closest('.lw-workspace')||popup.document.body)}
    {errors.length>0&&<WorkbookWarning error={errors} onDismiss={()=>setErrors([])}/>}
    {zoomTarget&&createPortal(<WorkbookZoom value={zoom} min={50} step={10} disabled={busy}
      onChange={changeZoom}/>,zoomTarget)}
    {cellMenu&&<WorksheetMenu popup={popup} menu={{...cellMenu,pasteModes:pasteSelection,label:'셀 메뉴',searchable:true,toolbar:<HeaderFormatToolbar meta={insertionMeta} onFormat={canInsert?format:null}/>,actions:cellMenuActions({
      copy:copySelection,cut:canInsert&&cutSelection,paste:canInsert&&(()=>pasteSelection()),clear:canInsert&&clearCells,
      edit:canInsert&&!isAmount(end.c)&&(()=>beginEdit()),format:canInsert&&(()=>setShowFormat(true)),
      ...notes.contextMenu(cellNote(cellMenu.r,cellMenu.c)),
      insert:canInsert&&rows.length+range.r1-range.r0+1<=MAX_ROWS&&(()=>insertRows()),remove:canInsert&&(()=>removeRows()),
      pasteOptions:canInsert&&(()=>setShowPasteOptions(true)),analyze:analyzeSelection,
      pageBreak:pageLayout.addBreak,clearPageBreaks:pageLayout.clearBreaks,
      printArea:pageLayout.setArea,clearPrintArea:pageLayout.clearArea,print:pageLayout.openSetup,
    })}} onClose={()=>setCellMenu(null)} returnFocus={()=>viewport.current?.focus({preventScroll:true})}/>}
    {commandDialog&&<SelectionsDialog {...commandDialog} onClose={()=>setCommandDialog(null)}/>}
    {zoomDialog&&<ZoomDialog current={zoom} min={50} onApply={changeZoom} onClose={()=>setZoomDialog(false)}/>}
    {filterColumn&&<WorksheetValueFilter key={filterColumn} label={COLUMNS.find(([key])=>key===filterColumn)[1]}
      values={filterValues} checked={columnFilters[filterColumn]} onApply={applyColumnFilter} onClose={()=>setFilterColumn(null)}/>}
    {analysisValues&&<QuickAnalysis values={analysisValues} onClose={()=>setAnalysisValues(null)}/>}
    {page.showSetup&&<WorkbookPageSetup settings={page.settings} update={page.update} onClose={()=>page.setShowSetup(false)} onPrint={printSheet}/>}
    {showFormat&&<WorkbookCellFormat meta={insertionMeta} value={evaluated.rows[end.r]?.[COLUMNS[end.c][0]]}
      multipleRows={range.r0!==range.r1} multipleColumns={range.c0!==range.c1} onClose={()=>{setShowFormat(false);viewport.current?.focus({preventScroll:true});}} onSave={patch=>{
      if(Object.keys(patch).length)format(patch);
      setShowFormat(false);viewport.current?.focus({preventScroll:true});
    }}/>}
    {pasteCapture}
    {extras.pasteCapture}
    {extras.pasteDialog}
    {extras.formatDialog}
    {extras.sheetDialog}
    {showPasteOptions&&<PasteOptions onClose={()=>{setShowPasteOptions(false);viewport.current?.focus({preventScroll:true});}}
      onPaste={values=>{setShowPasteOptions(false);pasteSelection(values);}}/>}
    {headerMenu&&<WorksheetMenu popup={popup} menu={{...headerMenu,pasteModes:headerMenu.shared?extras.applyPasteOption:pasteSelection,actions:headerActions(),
      toolbar:<HeaderFormatToolbar meta={insertionMeta} onFormat={canInsert?format:null}/>}} onClose={()=>setHeaderMenu(null)} returnFocus={()=>viewport.current?.focus({preventScroll:true})}/>}
    {dimension&&<DimensionEditor target={dimension} onClose={()=>setDimension(null)} onSave={size=>{setSize(dimension.axis,dimension.ids,size);setDimension(null);viewport.current?.focus({preventScroll:true});}}/>}
    {closing&&createPortal(<dialog ref={closeDialog} className="lw-close-dialog"
      aria-labelledby={closeTitleId} aria-describedby={closeDescriptionId}
      onCancel={event=>{event.preventDefault();if(!busy)cancelClose();}}>
      <div className="lw-close-dialog-content">
        <h2 id={closeTitleId}>변경 내용을 저장할까요?</h2>
        <p id={closeDescriptionId}>셀 내용, 수식, 서식, 메모를 문서에 저장합니다. 시스템 적용은 별도로 진행됩니다.</p>
        {closing.pendingPayment&&<p className="lw-close-dialog-notice">노무지급 입력을 저장하려면 취소한 뒤 ‘문서에 반영’을 눌러 주세요.</p>}
        {errors.length>0&&<p className="lw-close-dialog-error" role="alert">{errors[0]}</p>}
      </div>
      <div className="lw-close-dialog-actions" aria-busy={busy}>
        <button type="button" disabled={busy} onClick={cancelClose}>취소</button>
        <button type="button" className="lw-close-discard" disabled={busy}
          onClick={()=>{onDiscard?.();setDirty(false);finishClose();}}>저장하지 않고 닫기</button>
        <button type="button" className="lw-close-save" disabled={busy||closing.pendingPayment}
          onClick={async()=>{if(await save({showProgress:false}))finishClose();}}>{busy?'저장 중…':'저장 후 닫기'}</button>
      </div>
    </dialog>,popup.document.body)}
  </div>;
}
