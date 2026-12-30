import {useWorkbookPaste} from './WorkbookPaste';
import {writeWorkbookCopy,rememberCopy,pasteGrid,pastedColumnWidths,isTextClipboardTarget} from './workbookClipboard';
import {useFormulaPicking} from './useFormulaPicking';
import {useWorksheetClipboard,useWorksheetMemory,useWorksheetViewMode,useWorksheetSetting} from './WorkbookViewState';
import WorkbookPagePreview from './WorkbookPagePreview';
import WorkbookCellInput from './WorkbookCellInput';
import WorkbookWarning,{WorkbookFormulaAlert} from './WorkbookWarning';
import WorkbookColorMenu from './WorkbookColorMenu';
import {completeFormula,shiftExpression} from '../utils/workbookExpression';
import {createPortal,flushSync} from 'react-dom';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { cellStyle, cellContentStyle, formatCell } from '../utils/laborSheetFormatting';
import {formattedTextStyle,resolveFormatPatch} from '../utils/workbookCellFormat';
import { n, workbookSignatureLabel,LABOR_COST_ASSIGNMENT_LABEL } from '../utils/laborWorkbook';
import {CLASSIFICATION_COLUMN_COUNT,worksheetColumnGroup,LEDGER_PROGRESS_COLUMN_INDEX,LEDGER_ZERO_BALANCE_STYLE,LEDGER_CURRENT_FILL,LEDGER_PROGRESS_EPSILON,
  LEDGER_PROGRESS_OVERRUN_COLOR,isLedgerBalanceColumn,isZeroLedgerBalance,excelColumn,filterWorksheetHeaders,positionWorksheetHeaders,
  workbookLayout,worksheetCellAddress,worksheetExtraGeometry} from '../utils/laborWorkbookLayout';
import LaborWorkbookRibbon from './LaborWorkbookRibbon';
import WorkbookFormulaBar from './WorkbookFormulaBar';
import {duplicateItems,fitWorksheetSelection,formulaTrace,SelectionsDialog,ZoomDialog} from './WorkbookCommandTabs';
import {connectSheetPrint} from '../print/embeddedSheet';
import {useWorksheetPageSettings,useWorksheetPrintGuides,WorkbookPageSetup} from './WorkbookPageLayout';
import WorkbookColumnGroup,{WorkbookOutlineLevels,WorkbookOutlineToggle} from './WorkbookColumnGroup';
import {useWorkbookCellNotes} from './WorkbookCellNote';
import {useWorksheetExtras,printExtraColumn,printExtraRow} from './WorkbookExtras';
import WorkbookSelectionSummary from './WorkbookSelectionSummary';
import {selectionCellValue,summarizeSelection} from '../utils/workbookSelectionSummary';
import {EMPTY_EXTRAS,hasWorksheetCellContent} from '../utils/workbookExtras';
import {ARROW_STEPS,worksheetEntryArrow,worksheetF2TextMode,worksheetFormatShortcut,worksheetPageScroll,worksheetPageViewport} from '../utils/workbookNavigation';

import {adjacentFillEnd,useWorkbookFill,WorkbookSelectAll,WorkbookSelectionMark} from './WorkbookSelection';
import {eachFillCell} from '../utils/workbookFill';
import WorkbookCellFormat,{cellMenuActions,cellMenuAt,headerMenuActions,HeaderFormatToolbar,PasteOptions,QuickAnalysis} from './WorkbookCellMenu';
import {INSERT_OBJECT_LIMIT,MAX_INSERT_COLUMNS,MAX_INSERT_ROWS,insertObjectBytes,parseInsertAddress} from '../utils/laborWorkbookInsert';
import {DimensionEditor,SizeHandle,WorksheetMenu,isWorksheetMenuKey,rowAtOffset,rowOffsets,useWorkbookDimensions,useWorksheetVisibility} from './WorkbookDimensions';

const rawValue=(row,key)=>row?._formulas?.[key]??row?._inputs?.[key]??row?.[key]??'';
const printRowKey=row=>row?._printKey??row?.id;
const widths=new Map(),measureContexts=new WeakMap();
const payrollJobFills=['#e9f1fa','#e8f3e9','#fbefde','#f1ebf8','#e5f3f2','#f9e9ee','#f3f0dc','#e9edfa'];
const payrollJobName=row=>String(row.process??'').trim();
const SPLIT_SECTIONS={__labor:'split',__expenses:'expenses',__adjustments:'adjustments'};
const INDIRECT_COST_SECTION={group:'간접비',total:17,all:true};
const COST_ROW_GROUPS=[
  INDIRECT_COST_SECTION,
  {group:'외주비',total:42},
  {group:'기타',total:45},
];
const ROW_OUTLINE_WIDTH=28;
const PAYROLL_ATTENDANCE_HEIGHT=21;
const formatPayrollTotal=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4});
const ledgerPercent=new Intl.NumberFormat('ko-KR',{style:'percent',minimumIntegerDigits:2,minimumFractionDigits:1,maximumFractionDigits:1});
function measuredWidth(text,size,font,popup,weight='normal'){
  const key=weight+'|'+font+'|'+size+'|'+text;
  let measured=widths.get(key);
  if(measured==null){
    let ctx=measureContexts.get(popup);
    if(!ctx){
      ctx=popup.document.createElement('canvas').getContext('2d');
      if(!ctx)return 0;
      measureContexts.set(popup,ctx);
    }
    ctx.font=`${weight} ${size}px ${font}`;
    measured=ctx.measureText(String(text)).width;
    if(widths.size>12000)widths.clear();
    widths.set(key,measured);
  }
  return measured;
}
// Keep Korean composition updates local to the daily input and the formula bar.
// A per-edit draft is discarded on cancellation, navigation or a sheet change.
function dailyDraft(initial){
  let value=initial;
  const listeners=new Set();
  return {
    read:()=>value,
    subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
    write(next){
      if(next===value)return;
      value=next;
      listeners.forEach(listener=>listener());
    },
  };
}
const noDraftSubscription=()=>()=>{};
function DraftField({as:Field,draft,value,...props}){
  const text=useSyncExternalStore(draft?.subscribe??noDraftSubscription,draft?.read??(()=>value));
  return <Field {...props} value={text}/>;
}
function fittedSize(text,width,size,font,popup){
  const measured=measuredWidth(text,size,font,popup);
  return measured>width?Math.max(6,size*width/measured):size;
}
// Measure before virtualization so scroll positions and page breaks use the same heights as the cells.
function wrappedHeight(value,width,style,defaultFont,popup){
  const font=style.font&&style.font!=='기본 글꼴'?style.font:defaultFont;
  const size=(style.fontSize||11)*4/3,available=width-15-(Number(style.indent)||0)*8;
  let lines=1,used=0;
  for(const char of String(value).replace(/\r\n?/g,'\n')){
    if(char==='\n'){lines++;used=0;continue;}
    const advance=measuredWidth(char,size,font,popup,style.bold?'bold':'normal');
    if(used&&used+advance>available){lines++;used=0;}
    used+=advance;
  }
  return Math.ceil(lines*size*1.3)+6;
}
export default function LaborWorkbookGrid({id,columns,rows,editable,onPatch,onAdd,onAppendRow,onNewRowProcess,onRemove,formats={},onFormat,zoom=100,onZoom,onFitZoom,popup,month='',projectName='',author='',documentLabel,documentRows, payrollTotals,expenseImport,onOpenExpenseLedger,reviewCell,onReviewCellHandled,cellFeedback,onClearCellFeedback,sidePanel,onCellAction,rowFilter,onChooseRow,rowHeadingAction,onOpenDirectLabor,laborAllocationTarget,onOpenLaborAllocation,onOpenPayrollDeductions,onOpenLaborPayments,onUndo,onRedo,onRecalculate,onDocumentSave,selectionTarget,formulaReferences,extraCells=EMPTY_EXTRAS,onExtraCells}) {
  const teamManager=id==='teams';
  const memory=useWorksheetMemory(id,month);
  // Household quantities are edited against live records outside the formula snapshot.
  const worksheet=useWorksheetClipboard(id,id==='quantity'?undefined:formulaReferences?.sheetName?.(id));
  const entryProblem=cellFeedback?.formula;
  const issueAt=(row,key)=>entryProblem?.rowId===String(row?.id)&&entryProblem.key===key?entryProblem:undefined;
  const editValue=(row,key)=>issueAt(row,key)?.attemptedExpression??rawValue(row,key);
  const [teamColor,setTeamColor]=useState(null);
  const outline=worksheetColumnGroup(id);
  const [collapsed,setCollapsed]=useWorksheetSetting(id,'collapsed',outline?.collapsed??false);
  const [active,setActive]=useState(()=>memory?.active??null),[anchor,setAnchor]=useState(()=>memory?.anchor??null);
  const [editing,setEditing]=useState(null),[error,setError]=useState('');
  const [freeze,setFreeze]=useWorksheetSetting(id,'freeze',true),[gridlines,setGridlines]=useWorksheetSetting(id,'gridlines',true);
  const [scrollTop,setScrollTop]=useState(()=>memory?.scrollTop??0),[height,setHeight]=useState(600),[printing,setPrinting]=useState(false);
  const [commandDialog,setCommandDialog]=useState(null),[zoomDialog,setZoomDialog]=useState(false);
  const [showFormulas,setShowFormulas]=useState(()=>memory?.showFormulas??false),[viewMode,setViewMode]=useWorksheetViewMode(id);
  const [cellMenu,setCellMenu]=useState(null),[showFormat,setShowFormat]=useState(false),[showPasteOptions,setShowPasteOptions]=useState(false),[headerMenu,setHeaderMenu]=useState(null),[headerAxis,setHeaderAxis]=useState(()=>memory?.headerAxis??null);
  const guides=useWorksheetPrintGuides(id);
  const {printArea,setPrintArea,rows:pageBreaks,columns:columnBreaks,addRowBreak,clearBreaks,hasBreaks}=guides;
  const [headerLines,setHeaderLines]=useState(null);
  const [paint,setPaint]=useState(null),[sort,setSort]=useState(()=>memory?.sort??null);
  const [openSplitSections,setOpenSplitSections]=useState(()=>memory?.openSplitSections??{});
  const [openCostGroups,setOpenCostGroups]=useState(()=>memory?.openCostGroups??{'간접비':true});
  const [columnFilters,setColumnFilters]=useState(()=>memory?.columnFilters??{}),[filterMenu,setFilterMenu]=useState(null);
  const [newRowId,setNewRowId]=useState(null);
  const [viewportWidth,setViewportWidth]=useState(0);
  const container=useRef(null),sheetRoot=useRef(null),body=useRef(null),formula=useRef(null),committing=useRef(false),composing=useRef(false);
  const gridHasFocus=useRef(false),scrollFrame=useRef(null);
  const notes=useWorkbookCellNotes({popup,viewport:container,onApply:applyNote,onDocumentSave});
  const lastEnter=useRef(null),pendingColumnJump=useRef(null),pendingEditMove=useRef(null),headerClipboard=useRef(null);
  const preview=!teamManager&&viewMode==='breaks'&&!printing;
  const paginated=printing;
  const showRowOutline=id==='cost'&&!printing;
  const scale=zoom/100;
  const rowOutlineScale=Math.max(scale,.6);
  const rowOutlineWidth=ROW_OUTLINE_WIDTH/rowOutlineScale;
  const gutter=teamManager?0:(rowHeadingAction?64:44)+(showRowOutline?rowOutlineWidth:0);
  const titleGutter=showRowOutline?gutter:44;
  const printColumns=paginated?printArea?.columns:null;
  const printRows=paginated?printArea?.rows:null;
  const [analysisValues,setAnalysisValues]=useState(null);
  const printOptions=useMemo(()=>({fixedRows:Boolean(guides.breakPositions?.rows)}),[guides.breakPositions]);
  const page=useWorksheetPageSettings({sheet:id,popup,viewport:container,root:sheetRoot,storageKey:'labor-page:'+projectName+':'+id,printing,printOptions});
  const layout=useMemo(()=>workbookLayout(id,columns,month,collapsed,documentRows),[id,columns,month,collapsed,documentRows]);
  const [dimension,setDimension]=useState(null),[formulaBar,setFormulaBar]=useWorksheetSetting(id,'formulaBar',true);
  const {settings,setSize,setSizes}=useWorkbookDimensions(popup,projectName,id);
  const columnKey=index=>layout.allPhysicalColumns[index]?.keys[0];
  const splitProcessMinWidth=id==='split'&&!printing?180:0;
  const readColumnWidth=index=>{
    const key=columnKey(index),width=settings.columns[key]??layout.allPhysicalColumns[index]?.width;
    return key==='process'&&splitProcessMinWidth?Math.max(width,splitProcessMinWidth):width;
  };
  const pasteWidths=sizes=>setSizes('columns',sizes.map(([column,width])=>[columnKey(column),width]).filter(([key])=>key));
  const {hidden,hide,unhide}=useWorksheetVisibility(id);
  // Keep saved formula addresses while the cost month columns are hidden.
  const shownColumns=useMemo(()=>new Set(layout.physicalColumns.flatMap((column,index)=>
    !column.columns[0].hiddenCostMonth&&!hidden.columns.has(column.keys[0])&&
    (!printColumns||printColumns.has(column.keys[0]))?[index]:[])),[layout,hidden.columns,printColumns]);
  const physical=useMemo(()=>layout.physicalColumns.flatMap((group,index)=>{
    if(!shownColumns.has(index))return [];
    const key=group.keys[0],width=settings.columns[key]??group.width;
    return [{...group,width:key==='process'&&splitProcessMinWidth?Math.max(width,splitProcessMinWidth):width}];
  }),[layout,shownColumns,settings.columns,splitProcessMinWidth]);
  const headers=useMemo(()=>filterWorksheetHeaders(layout.headers,shownColumns),[layout,shownColumns]);
  const all=useMemo(()=>physical.flatMap(p=>p.columns),[physical]);
  const attendanceColumns=payrollTotals?physical.filter(({keys:[key]})=>key.startsWith('day')||key==='workDays'):[];
  const emptySplit=useMemo(()=>{
    const ids=new Set(),counts={};
    if(id==='split')for(const row of rows){
      if(!row._source||row._heading||row._subtotal)continue;
      const hasInput=all.some(column=>{
        const cellKey=`split:${row.id}:${column.key}`;
        if(String(formats[cellKey]?.note??'').trim())return true;
        if(column.key==='payout'&&!row._formulas?.payout)return false;
        return String(rawValue(row,column.key)).trim()!=='';
      });
      if(hasInput)continue;
      ids.add(row.id);
      counts[row._source]=(counts[row._source]||0)+1;
    }
    return {ids,counts};
  },[id,rows,all,formats]);
  const costRowGroups=useMemo(()=>{
    if(id!=='cost')return null;
    const inputs=columns.filter(column=>column.numeric&&column.key!=='total'&&column.key!=='remaining');
    const rightCells=Object.entries(extraCells).filter(([key,cell])=>key.startsWith('["right",')&&hasWorksheetCellContent(cell?.value,cell?.format));
    const hasInput=row=>row._customLabel||inputs.some(column=>String(rawValue(row,column.key)).trim()!=='')||
      columns.some(column=>String(formats[`cost:${row.id}:${column.key}`]?.note??'').trim()!=='')||
      rightCells.some(([key])=>key.startsWith(`["right","${row.id}:0",`));
    const hidden=new Set(),controls=new Map();
    for(const section of COST_ROW_GROUPS){
      const members=rows.filter(row=>row.group===section.group);
      const empty=section.all?members:members.filter(row=>!hasInput(row));
      const collapsible=section.all?members:empty.slice(Math.max(0,2-(members.length-empty.length)));
      if(!collapsible.length)continue;
      controls.set(section.total,{...section,rows:collapsible});
      if(!openCostGroups[section.group])collapsible.forEach(row=>hidden.add(row.id));
    }
    return {hidden,controls};
  },[id,columns,rows,extraCells,formats,openCostGroups]);
  const indirectGroup=showRowOutline?costRowGroups?.controls.get(INDIRECT_COST_SECTION.total):null;
  const indirectExpanded=Boolean(openCostGroups[INDIRECT_COST_SECTION.group]);
  const setIndirectCollapsed=collapsed=>setCostGroupExpanded(indirectGroup,!collapsed);
  const filtered=useMemo(()=>{
    const filters=Object.entries(columnFilters);
    const result=rows.filter(row=>
      !hidden.rows.has(row.id)&&(!printRows||printRows.has(printRowKey(row)))
      &&(row._footer||(
        (!paginated||printRows||pageBreaks.has(printRowKey(row))||(!row._placeholder&&(row._heading||row._subtotal||all.some(c=>
          // The daily roster numbers all 500 input slots, even when they are unused.
          (!(id==='daily'&&c.key==='_number')&&String(rawValue(row,c.key)).trim()!=='')||formats[id+':'+row.id+':'+c.key]?.note))))
        &&(!emptySplit.ids.has(row.id)||openSplitSections[row._source])
        &&!costRowGroups?.hidden.has(row.id)
        &&(!rowFilter||rowFilter(row))
        &&filters.every(([key,values])=>values.includes(String(row[key]??'')))
      )));
    if(!sort)return result;
    const numeric=all.find(c=>c.key===sort.key)?.numeric;
    return result.sort((a,b)=>Number(!!a._footer)-Number(!!b._footer)||
      (numeric?n(a[sort.key])-n(b[sort.key]):String(a[sort.key]??'').localeCompare(String(b[sort.key]??''),'ko',{numeric:true}))*(sort.direction==='asc'?1:-1));
  },[rows,all,sort,columnFilters,rowFilter,emptySplit,openSplitSections,costRowGroups,hidden.rows,printRows,paginated,id,formats,pageBreaks]);
  const firstIndirectRow=indirectGroup&&indirectExpanded?filtered.find(row=>row.group===indirectGroup.group):null;
  function toggleEmptySplit(section){
    if(openSplitSections[section]&&emptySplit.ids.has(active?.id)&&rowMap.get(active.id)?._source===section){
      setActive(null);
      setAnchor(null);
    }
    setOpenSplitSections(current=>({...current,[section]:!current[section]}));
  }
  const rowMap=useMemo(()=>new Map(rows.map(r=>[r.id,r])),[rows]);
  const sourceRowIndex=useMemo(()=>new Map(rows.map((row,index)=>[row.id,index])),[rows]);
  const jobFills=useMemo(()=>{
    const colors=new Map();
    if(id==='payroll')for(const row of rows){
      const job=payrollJobName(row);
      if(!row._placeholder&&job&&!colors.has(job))colors.set(job,payrollJobFills[colors.size%payrollJobFills.length]);
    }
    return colors;
  },[id,rows]);
  const rowIndex=useMemo(()=>new Map(filtered.map((r,i)=>[r.id,i])),[filtered]);
  const columnIndex=useMemo(()=>new Map(all.map((c,i)=>[c.key,i])),[all]);
  const selected=rowMap.get(active?.id),col=all.find(c=>c.key===active?.key),meta=cellFormat(selected,col)||{};
  function cellFormat(row,column){
    if(!row||!column)return;
    const stored=formats[`${id}:${row.id}:${column.key}`];
    return column.defaultFormat?{...column.defaultFormat,...stored}:stored;
  }
  const rowHeight=layout.rowHeight*(layout.pair?2:1);
  const headerHeight=teamManager?30:id==='daily'?124+28*layout.headers.reduce((sum,line)=>sum+1+(line[0]?.extraLines??0),0)
    :id==='claim'?114+layout.headers.length*28:170+(attendanceColumns.length?PAYROLL_ATTENDANCE_HEIGHT:0);
  const offsets=useMemo(()=>{
    const fit=physical.filter(p=>p.columns[0].autoHeight);
    return rowOffsets(filtered,row=>{
      let height=settings.rows[row.id]??layout.rowHeight;
      if(settings.rows[row.id]==null&&fit.length){
        for(const {columns:[column],width} of fit){
          if(!row[column.key])continue;
          const style={...column.defaultFormat,...formats[`${id}:${row.id}:${column.key}`]};
          if(style.wrap)height=Math.max(height,wrappedHeight(row[column.key],width,style,page.settings.font,popup));
        }
      }
      return height*(layout.pair?2:1);
    });
  },[filtered,settings.rows,layout.rowHeight,layout.pair,physical,formats,id,page.settings.font,popup]);
  const rowSizeAt=index=>(offsets[index+1]-offsets[index])/(layout.pair?2:1);
  const pageRowOffsets=useMemo(()=>layout.pair?offsets.flatMap((offset,index)=>index<offsets.length-1
    ?[offset,(offset+offsets[index+1])/2]:[offset]):offsets,[layout.pair,offsets]);
  const start=paginated?0:Math.max(0,rowAtOffset(offsets,scrollTop/scale-headerHeight)-8);
  const end=paginated?filtered.length:Math.min(filtered.length,rowAtOffset(offsets,(scrollTop+height)/scale)+10);
  const visible=filtered.slice(start,end);
  const pageColumnOffsets=useMemo(()=>rowOffsets(physical,column=>column.width),[physical]);
  const totalWidth=gutter+pageColumnOffsets.at(-1);
  useLayoutEffect(()=>{
    if(!onFitZoom||!viewportWidth||printing)return;
    // Keep the right print edge inside the scrollable viewport, excluding its vertical scrollbar.
    onFitZoom(Math.max(30,Math.min(100,Math.floor((viewportWidth-4)/totalWidth*20)*5)));
  },[viewportWidth,totalWidth,printing,onFitZoom]);
  const repeated=useRef(null);
  const lineCount=layout.pair?2:1;
  const lastDataRow=layout.firstRow+rows.length*lineCount-1;
  const visibleSheetRows=useMemo(()=>filtered.flatMap(row=>{
    const first=layout.firstRow+sourceRowIndex.get(row.id)*lineCount;
    return layout.pair?[first,first+1]:[first];
  }),[filtered,layout.firstRow,layout.pair,lineCount,sourceRowIndex]);
  const sectionRows=useMemo(()=>new Set(rows.flatMap((row,index)=>row._heading?[layout.firstRow+index*lineCount]:[])),[rows,layout.firstRow,lineCount]);
  const templateColumns=physical.map(column=>column.index);
  const firstHeaderRow=layout.firstRow-layout.headers.length;
  const titleCell={row:1,lastRow:firstHeaderRow-1,column:templateColumns[0]??0,lastColumn:templateColumns.at(-1)??0,
    label:layout.title||(id==='payments'?'노무지급 작성':id)};
  const headingRows=positionWorksheetHeaders(headers,firstHeaderRow,templateColumns);
  const lastBaseRow=useMemo(()=>filtered.reduce((last,row)=>{
    const first=layout.firstRow+sourceRowIndex.get(row.id)*lineCount;
    if(row._heading)return Math.max(last,first);
    for(const group of physical)group.columns.forEach((column,line)=>{
      if(hasWorksheetCellContent(row._placeholder?'':rawValue(row,column.key),formats[id+':'+row.id+':'+column.key])){
        last=Math.max(last,first+(group.columns.length===1?lineCount-1:line));
      }
    });
    return last;
  },layout.firstRow-1),[filtered,layout.firstRow,sourceRowIndex,lineCount,physical,formats,id]);
  const processColumn=onNewRowProcess&&physical.find(column=>column.keys[0]==='process');
  const extras=useWorksheetExtras({viewport:container,popup,geometry:worksheetExtraGeometry(layout,rows),formulaReferences,memory:memory?.extras,
    worksheet,searchSheet:teamManager?undefined:id,getSearchAddress:()=>address,getSearchAreas,onUndo,readColumnWidth,onPasteWidths:pasteWidths,
    visibleColumns:templateColumns,visibleRows:visibleSheetRows,pageColumnOffsets,pageRowOffsets,sectionRows,
    columnClass:index=>layout.allPhysicalColumns[index]?.columns[0]?.bodyClass,
    baseWidth:totalWidth,rowHeight:layout.rowHeight,scale,printing:paginated,printArea,printRowBreaks:pageBreaks,printColumnBreaks:columnBreaks,growColumns:Boolean(sidePanel),compact:teamManager,
    headings:teamManager?headingRows.flat():[titleCell,...headingRows.flat()],firstSheetRow:teamManager?firstHeaderRow:1,lastBaseRow,
    revealBaseRow:row=>{
      const source=rows[Math.floor((row-layout.firstRow)/lineCount)];
      const index=rowIndex.get(source?.id);
      if(index!=null)container.current.scrollTop=offsets[index]*scale;
    },
    baseRowSpan:layout.pair?(row,column)=>{
      if(row<layout.firstRow||row>lastDataRow||layout.allPhysicalColumns[column]?.keys.length!==1)return null;
      const first=row-(row-layout.firstRow)%2;
      return {start:first,end:first+1};
    }:undefined,
    expandBaseBounds:layout.pair?([top,bottom,left,right])=>{
      if(bottom<layout.firstRow||top>lastDataRow||!layout.allPhysicalColumns.slice(left,right+1).some(group=>group.keys.length===1))return [top,bottom,left,right];
      const first=Math.max(top,layout.firstRow),last=Math.min(bottom,lastDataRow);
      return [Math.min(top,first-(first-layout.firstRow)%2),Math.max(bottom,last+1-(last-layout.firstRow)%2),left,right];
    }:undefined,
    editable:editable&&Boolean(onExtraCells),cells:extraCells,onUpdate:onExtraCells,onPasteError:setError,repeated,onSave:onDocumentSave,
    nextRowChoice:processColumn&&{column:processColumn.index,options:processColumn.columns[0].options,
      onChoose:code=>{
        const rowId=onNewRowProcess(code);
        if(!rowId)return;
        extras.clearFocus();
        revealAppendedRow(rowId);
      }},
    onClearRange:(bounds,nextExtras)=>clearBaseAreas([bounds],nextExtras),
    onClearRanges:clearBaseAreas,
    onWriteRange:(bounds,read,nextExtras)=>writeBaseAreas([{bounds,read}],nextExtras),
    onWriteRanges:writeBaseAreas,
    onFormatRange:(bounds,patch,nextExtras)=>formatBaseAreas([bounds],patch,nextExtras),
    onFormatRanges:formatBaseAreas,
    displayBaseInput:(r,c)=>{const {row,column}=baseCell(r,c);return rawValue(row,column?.key);},
    displayBaseValue:(r,c)=>{
      const {row,column}=baseCell(r,c);
      if(row&&column)return cellDisplay(row,column,cellFormat(row,column)).text;
    },
    canEditBase:(r,c)=>{const {row,column}=baseCell(r,c);return canEdit(row,column);},
    onEditBase:(r,c,value,source)=>{
      const {row,column}=baseCell(r,c);
      if(!canEdit(row,column)||!jumpToAddress(excelColumn(c)+r))return false;
      startEdit(row,column,value,source);
      return true;
    },
    readBaseFormat,readBaseInput:(r,c)=>{
      if(id==='payroll'&&c>=layout.physicalColumns.length)return '';
      const offset=r-layout.firstRow,group=layout.allPhysicalColumns[c],row=rows[Math.floor(offset/lineCount)];
      return rawValue(row,group?.keys[offset%lineCount]);
    },
    readBase:(row,column)=>{const offset=row-layout.firstRow,group=layout.allPhysicalColumns[column];
      if(id==='payroll'&&column>=layout.physicalColumns.length)return '';
      return rows[Math.floor(offset/lineCount)]?.[group?.keys[offset%lineCount]];},
    openBase:(row,column)=>jumpToAddress(excelColumn(column)+row),
  });
  const previewColumns=useMemo(()=>preview?[
    ...physical.map(group=>({size:group.width,key:group.keys[0],included:!printArea?.columns||printArea.columns.has(group.keys[0])})),
    ...Array.from({length:extras.colCount},(_,i)=>({
      size:extras.columnWidth,key:printExtraColumn(i),startable:false,
      included:printArea?.columns?printArea.columns.has(printExtraColumn(i)):i<extras.usedExtent.columns,
    })),
  ]:undefined,[preview,physical,printArea,extras.colCount,extras.columnWidth,extras.usedExtent.columns]);
  const previewRows=useMemo(()=>preview?[
    ...filtered.map((row,index)=>{
      const first=layout.firstRow+sourceRowIndex.get(row.id)*lineCount;
      return {
        size:offsets[index+1]-offsets[index],key:printRowKey(row),manual:pageBreaks.has(printRowKey(row)),
        included:printArea?.rows?printArea.rows.has(printRowKey(row)):(id==='daily'&&!!printArea?.columns)||index===0||row._heading||row._subtotal||row._footer||
          extras.rightUsed(first)||lineCount===2&&extras.rightUsed(first+1)||
          !row._placeholder&&all.some(c=>String(rawValue(row,c.key)).trim()!==''||formats[id+':'+row.id+':'+c.key]?.note),
      };
    }),
    ...Array.from({length:extras.rowCount},(_,i)=>({
      size:layout.rowHeight,key:printExtraRow(i),startable:false,manual:pageBreaks.has(printExtraRow(i)),
      included:printArea?.rows?printArea.rows.has(printExtraRow(i)):i<extras.usedExtent.rows,
    })),
  ]:undefined,[preview,filtered,sourceRowIndex,lineCount,layout.firstRow,layout.rowHeight,offsets,
    pageBreaks,printArea,all,formats,id,extraCells,extras.rowCount,extras.usedExtent.rows]);
  function eachBaseCell([top,bottom,left,right],visit){
    for(const row of filtered){
      if(row._heading)continue;
      const first=layout.firstRow+sourceRowIndex.get(row.id)*lineCount;
      if(first>bottom||first+lineCount-1<top)continue;
      for(const group of physical){
        if(group.index<left||group.index>right)continue;
        group.columns.forEach((column,i)=>{
          const start=first+i,end=group.columns.length===1?first+lineCount-1:start;
          if(start<=bottom&&end>=top)visit(row,column,{
            top:start<=top,bottom:end>=bottom,left:group.index===left,right:group.index===right,
          },Math.max(start,top),group.index);
        });
      }
    }
  }
  function canEdit(row,column){
    return editable&&!!row&&!!column&&!row._readonly&&!(id==='payroll'&&row._placeholder)
      &&!column.readonly&&(!column.canEdit||column.canEdit(row));
  }
  function baseCell(row,column){
    const offset=row-layout.firstRow,group=layout.allPhysicalColumns[column];
    return {row:rows[Math.floor(offset/lineCount)],column:group?.columns[offset%lineCount]??group?.columns[0]};
  }
  function clearBaseAreas(areas,nextExtras){
    const changes=new Map();
    for(const bounds of areas)eachBaseCell(bounds,(row,column)=>{
      if(canEdit(row,column))changes.set(row.id+':'+column.key,{id:row.id,key:column.key,value:''});
    });
    return changes.size?onPatch([...changes.values()],nextExtras)!==false:nextExtras!==extraCells&&onExtraCells?.(nextExtras)!==false;
  }
  function formatBaseAreas(areas,patch,nextExtras){
    const updates=new Map();
    for(const bounds of areas)eachBaseCell(bounds,(row,column,edges)=>{
      const key=id+':'+row.id+':'+column.key;
      updates.set(key,{key,value:{...(updates.get(key)?.value??formats[key]),...resolveFormatPatch(patch,edges)}});
    });
    return onFormat([...updates.values()],nextExtras)!==false;
  }
  function writeBaseAreas(ranges,nextExtras,source){
    const changes=new Map(),styles=new Map();
    for(const {bounds,read} of ranges)eachBaseCell(bounds,(row,column,_edges,r,c)=>{
      const {value,format,link}=read(r,c),key=id+':'+row.id+':'+column.key;
      if(value!==undefined&&canEdit(row,column))changes.set(key,{id:row.id,key:column.key,value:converted(value,column,link)});
      if(format)styles.set(key,{key,value:{...(styles.get(key)?.value??formats[key]),...format}});
    });
    return changes.size||styles.size?applyChanges([...changes.values()],nextExtras,[...styles.values()],source):nextExtras!==extraCells&&onExtraCells?.(nextExtras)!==false;
  }
  useLayoutEffect(()=>{const observer=new popup.ResizeObserver(([entry])=>{setHeight(entry.contentRect.height);setViewportWidth(entry.target.clientWidth);});if(container.current)observer.observe(container.current);return()=>observer.disconnect();},[popup]);
  useLayoutEffect(()=>{
    if(memory)Object.assign(memory,{active,anchor,headerAxis,sort,columnFilters,openSplitSections,openCostGroups,showFormulas});
  },[memory,active,anchor,headerAxis,sort,columnFilters,openSplitSections,openCostGroups,showFormulas]);
  useLayoutEffect(()=>{
    const view=container.current;
    if(!memory||!view)return;
    view.scrollLeft=memory.scrollLeft??0;
    view.scrollTop=memory.scrollTop??0;
    return ()=>{memory.scrollLeft=view.scrollLeft;memory.scrollTop=view.scrollTop;};
  },[memory]);
  useEffect(()=>{
    const before=()=>{if(container.current?.getClientRects().length)flushSync(()=>setPrinting(true));};
    const after=()=>setPrinting(false);
    const disconnect=connectSheetPrint(popup,before,after);
    popup.addEventListener('beforeprint',before);
    popup.addEventListener('afterprint',after);
    return ()=>{
      disconnect?.();
      popup.removeEventListener('beforeprint',before);
      popup.removeEventListener('afterprint',after);
    };
  },[popup]);
  function focusGridCell(){
    const view=container.current;
    if(!view)return;
    const target=view.querySelector('input.lw-ime-ready')??view;
    if(view.ownerDocument.activeElement!==target)target.focus({preventScroll:true});
  }
  const showingExtraSelection=Boolean(extras.active);
  const editingCell=Boolean(editing);
  useLayoutEffect(()=>{
    const view=container.current;
    if(!view||!active||showingExtraSelection||editingCell||cellMenu||headerMenu||showFormat||notes.editing)return;
    const document=view.ownerDocument;
    const focused=document.activeElement;
    // The iframe's first click can focus the viewport before React sees focusin.
    if(!gridHasFocus.current&&!(id==='daily'&&focused===view))return;
    if(focused===view||focused===document.body||focused?.matches('input.lw-ime-ready'))focusGridCell();
  },[id,active,start,end,showingExtraSelection,editable,editingCell,cellMenu,headerMenu,showFormat,notes.editing]);
  useEffect(()=>()=>{
    if(scrollFrame.current!==null)popup.cancelAnimationFrame(scrollFrame.current);
  },[popup]);
  function scrollGrid(event){
    const view=event.currentTarget;
    if(id==='claim')sheetRoot.current?.style.setProperty('--claim-scroll-x',view.scrollLeft+'px');
    if(memory){memory.scrollTop=view.scrollTop;memory.scrollLeft=view.scrollLeft;}
    if(scrollFrame.current===null)scrollFrame.current=popup.requestAnimationFrame(()=>{
      scrollFrame.current=null;
      setScrollTop(view.scrollTop);
    });
    if(filterMenu)setFilterMenu(null);
  }
  useLayoutEffect(()=>{
    if(!newRowId)return;
    const index=rowIndex.get(newRowId);
    if(index==null)return;
    const next={id:newRowId,key:'name'};
    setHeaderAxis(null);setActive(next);
    setAnchor(next);
    const scroller=container.current;
    if(scroller)scroller.scrollLeft=0;
    const top=(headerHeight+offsets[index])*scale;
    if(scroller&&(headerHeight+offsets[index+1])*scale>scroller.scrollTop+scroller.clientHeight)scroller.scrollTop=Math.max(0,top-headerHeight*scale);
    setNewRowId(null);
  },[newRowId,rowIndex,headerHeight,offsets,scale]);
  useLayoutEffect(()=>{
    if(!processColumn||!active||rowMap.has(active.id))return;
    setActive(null);
    setAnchor(null);
    setHeaderAxis(null);
    extras.enter(excelColumn(processColumn.index)+(lastDataRow+1));
  },[processColumn,active,rowMap,lastDataRow]);
  function addRow(count=1){
    if(!onAdd)return;
    onAdd(count);
    if(id!=='payroll')repeated.current={kind:'add',count};
  }
  function appendRow(){
    lastEnter.current=null;
    const rowId=onAppendRow?.(filtered.at(-1)||rows.at(-1));
    if(!rowId)return;
    repeated.current={kind:'append'};
    revealAppendedRow(rowId);
  }
  function revealAppendedRow(rowId){
    setColumnFilters({});
    setFilterMenu(null);
    setQuery('');
    setSort(null);
    setNewRowId(rowId);
  }
  function openFilter(event,column){
    if(filterMenu?.column.key===column.key){setFilterMenu(null);return;}
    const box=event.currentTarget.getBoundingClientRect();
    const label=value=>column.options?.find(option=>String(option.value)===value)?.label||(value||'(빈 셀)');
    const values=[...new Set(rows.filter(row=>!row._footer).map(row=>String(row[column.key]??'')))].sort((a,b)=>label(a).localeCompare(label(b),'ko',{numeric:true}));
    setFilterMenu({
      column,values,label,checked:columnFilters[column.key]||values,
      left:Math.max(4,Math.min(box.left,popup.innerWidth-252)),
      top:Math.max(4,Math.min(box.bottom+2,popup.innerHeight-315)),
    });
  }
  function applyFilter(clear=false){
    const {column,values,checked}=filterMenu;
    setColumnFilters(previous=>{
      const next={...previous};
      if(clear||checked.length===values.length)delete next[column.key];
      else next[column.key]=checked;
      return next;
    });
    setActive(null);
    setAnchor(null);
    setFilterMenu(null);
    if(container.current)container.current.scrollTop=0;
  }
  function printSheet(){
    if((printArea?.rows&&!filtered.some(row=>printArea.rows.has(printRowKey(row))))||
      (printArea?.columns&&!physical.some(column=>printArea.columns.has(column.keys[0])))){
      setError('인쇄 영역의 행 또는 열을 표시한 뒤 인쇄해 주세요.');
      return;
    }
    if(popup.frameElement?.hasAttribute('data-erp-workbook')){
      popup.parent.print();
      return;
    }
    flushSync(()=>setPrinting(true));popup.requestAnimationFrame(()=>popup.print());
  }
  function select(row,c,event){if(!row||!c)return;extras.clearFocus();setHeaderAxis(null);if(paint&&editable){const k=id+':'+row.id+':'+c.key;onFormat([{key:k,value:{...formats[k],...paint}}]);setPaint(null);}setActive({id:row.id,key:c.key});if(!event?.shiftKey)setAnchor({id:row.id,key:c.key});notes.close();}
  function openTeamColor(row,button){
    if(!button)return;
    const rect=button.getBoundingClientRect(),width=223,height=323;
    setTeamColor({rowId:row.id,launch:{document:popup.document,focus:container.current,position:{
      left:Math.max(4,Math.min(rect.right-width,popup.innerWidth-width-4)),
      top:Math.max(4,rect.bottom+height>popup.innerHeight&&rect.top>=height?rect.top-height-3:rect.bottom+3)
    }}});
  }
  function startEdit(row,c,value,source='cell'){
    if(source==='cell'&&onCellAction?.(row,c))return;
    if(!canEdit(row,c))return;
    if(teamManager&&c.key==='color'){
      openTeamColor(row,container.current?.querySelector('td[data-active] .lw-team-color'));
      return;
    }
    committing.current=false;
    const local=id==='daily'&&typeof value==='string'&&!value.trimStart().startsWith('=');
    if(local&&editing?.draft&&editing.id===row.id&&editing.key===c.key&&editing.source===source){
      editing.draft.write(value);
      return;
    }
    setEditing(current=>({id:row.id,key:c.key,source,value:value??editValue(row,c.key),draft:local?dailyDraft(value):null,
      textMode:current?.id===row.id&&current.key===c.key?current.textMode:source==='bar'||value===undefined}));
  }
  function converted(value,c,link=false){
    if(c.convertInput)return c.convertInput(value,link);
    if(link&&(!c.numeric||c.options||id==='quantity'))throw Error('연결하여 붙여넣으려면 수식을 저장할 수 있는 셀을 선택하세요.');
    if(teamManager&&c.key==='color'&&/^#[\da-f]{6}$/i.test(value))return value.toLowerCase();
    if(c.options){const option=c.options.find(o=>String(o.value)===String(value)||o.label===value);if(value!==''&&!option)throw Error(c.label+': 목록에서 선택하세요.');return option?.value??'';}
    if(c.numeric&&typeof value==='string'&&value.trim().startsWith('='))return completeFormula(value.trim());
    if(c.numeric&&value!==''){const result=n(value);if(c.min!=null&&result<c.min)throw Error(c.label+': '+c.min+' 이상 입력하세요.');return result;}
    return String(value).slice(0,2000);
  }
  function move(dr,dc,event){
    if(!active||!filtered.length)return;
    let row=rowIndex.get(active.id),column=columnIndex.get(active.key);
    if(row==null||column==null)return;
    const clamp=(value,max)=>Math.max(0,Math.min(max-1,value));
    if(layout.pair&&dr){
      const group=physical.find(item=>item.keys.includes(active.key));
      const half=group.keys.indexOf(active.key);
      const position=clamp(row*2+half+dr+(group.keys.length===1&&dr>0?1:0),filtered.length*2);
      row=Math.floor(position/2);
      column=columnIndex.get(group.keys[position%2]||group.keys[0]);
    }else{
      row=clamp(row+dr,filtered.length);
      if(dc&&event?.key?.startsWith('Arrow')){
        const index=physical.findIndex(group=>group.keys.includes(active.key));
        const current=physical[index],target=physical[clamp(index+dc,physical.length)];
        column=columnIndex.get(target.keys[Math.min(current.keys.indexOf(active.key),target.keys.length-1)]);
      }else column=clamp(column+dc,all.length);
    }
    selectPosition(row,column,event);
  }
  function selectPosition(row,column,event){
    // Keep the keyboard on the grid when the previous cell's input unmounts.
    const view=container.current;
    if(view&&view.ownerDocument.activeElement!==view)view.focus({preventScroll:true});
    select(filtered[row],all[column],event);
    if(!view||!body.current)return;
    const key=all[column].key;
    const physicalIndex=physical.findIndex(group=>group.keys.includes(key));
    if(physicalIndex<0)return;
    const group=physical[physicalIndex];
    const line=row*lineCount+group.keys.indexOf(key);
    const span=group.keys.length===1?lineCount:1;
    const viewportTop=view.getBoundingClientRect().top+view.clientTop;
    const scrollTop=view.scrollTop;
    const cell=body.current.querySelector('td[data-fill-row="'+line+'"][data-fill-column="'+physicalIndex+'"]')?.getBoundingClientRect();
    const bodyTop=body.current.getBoundingClientRect().top-viewportTop+scrollTop;
    const top=cell?cell.top-viewportTop+scrollTop:bodyTop+pageRowOffsets[line]*scale;
    const bottom=cell?top+cell.height:bodyTop+pageRowOffsets[line+span]*scale;
    const frozenTop=worksheetPageViewport(view,body.current.closest('table')).top;
    view.scrollTop=worksheetPageScroll(scrollTop,0,top,bottom,view.clientHeight,frozenTop);
    const left=(gutter+pageColumnOffsets[physicalIndex])*scale;
    const right=left+physical[physicalIndex].width*scale;
    const frozenWidth=gutter*scale;
    if(left<view.scrollLeft+frozenWidth)view.scrollLeft=Math.max(0,left-frozenWidth);
    else if(right>view.scrollLeft+view.clientWidth)view.scrollLeft=right-view.clientWidth;
  }
  function enter(atRow,key,backwards,repeat){
    if(repeat)return;
    if(id==='payments'&&editable&&!backwards&&atRow===filtered.at(-1)?.id&&onAppendRow){
      const now=Date.now(),previous=lastEnter.current;
      if(previous?.row===atRow&&previous.key===key&&now-previous.time<=1000){appendRow();return;}
      lastEnter.current={row:atRow,key,time:now};
      return;
    }
    lastEnter.current=null;
    move(backwards?-1:1,0);
  }
  function commit({key,step,picked}={}){
    if(!editing||committing.current||composing.current)return;
    try{
      const c=all.find(c=>c.key===editing.key);
      const value=converted(picked??editing.draft?.read()??editing.value,c);
      const group=physical.find(item=>item.keys.includes(c.key));
      const sourceRow=sourceRowIndex.get(editing.id);
      const replacesPlaceholder=id==='split'&&editing.id.startsWith('__blank:');
      // Editing a blank split row replaces its ID and renumbers the remaining placeholders.
      const origin=step&&(replacesPlaceholder||key.startsWith('Arrow'))&&
        parseInsertAddress(worksheetCellAddress(layout,group,sourceRow,c.key));
      const destination=origin&&extras.navigation.step(origin,step);
      committing.current=true;
      const unchanged=!(c.choice&&c.key==='process'&&(picked!==undefined||editing.source==='input'))&&Object.is(value,rawValue(rowMap.get(editing.id),c.key));
      const applied=unchanged||onPatch([{id:editing.id,key:c.key,value}])!==false;
      if(applied){
        repeated.current={kind:'value',value,row:layout.firstRow+sourceRow*lineCount+group.keys.indexOf(c.key),column:group.index};
        if(destination)pendingEditMove.current=excelColumn(destination.column)+destination.row;
        else if(key==='Enter')enter(editing.id,editing.key,step[0]<0,false);
        else if(step)move(...step);
      }
      setEditing(null);
      setError('');
      if(step)container.current?.focus({preventScroll:true});
    }catch(e){setError(e.message);}
  }
  function cancelEdit(){
    committing.current=true;
    composing.current=false;
    setEditing(null);
    container.current?.focus({preventScroll:true});
  }
  function toggleEditMode(){
    setEditing(current=>current&&{...current,textMode:worksheetF2TextMode(current.value,current.textMode)});
  }
  function editKeyDown(event){
    if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||composing.current){
      event.stopPropagation();return;
    }
    if(!editing)return;
    event.stopPropagation();
    const {key}=event;
    const arrow=worksheetEntryArrow(event,editing.draft?.read()??editing.value,editing.textMode);
    if(arrow||key==='Enter'||key==='Tab'){
      event.preventDefault();
      if(event.repeat)return;
      if(key==='Enter'&&(event.ctrlKey||event.metaKey)){commit();container.current?.focus({preventScroll:true});return;}
      const direction=event.shiftKey?-1:1;
      commit({key,step:arrow??(key==='Enter'?[direction,0]:[0,direction])});
    }else if(key==='Escape'){
      event.preventDefault();
      cancelEdit();
    }else if(key==='F2'){
      event.preventDefault();
      if(!event.repeat)toggleEditMode();
    }
  }
  function selection(){if(!active||!rowIndex.has(active.id)||!columnIndex.has(active.key))return [];const a=anchor&&rowIndex.has(anchor.id)&&columnIndex.has(anchor.key)?anchor:active;return [Math.min(rowIndex.get(a.id),rowIndex.get(active.id)),Math.max(rowIndex.get(a.id),rowIndex.get(active.id)),Math.min(columnIndex.get(a.key),columnIndex.get(active.key)),Math.max(columnIndex.get(a.key),columnIndex.get(active.key))];}
  function physicalPosition(cell){
    const column=physical.findIndex(group=>group.keys.includes(cell.key));
    return {row:rowIndex.get(cell.id)*2+physical[column].keys.indexOf(cell.key),column};
  }
  function pairedRange(){
    if(!layout.pair||!selection().length)return null;
    const a=physicalPosition(anchor&&rowIndex.has(anchor.id)&&columnIndex.has(anchor.key)?anchor:active);
    const b=physicalPosition(active);
    const lines=headerAxis==='rows'&&headerLines&&headerLines.map(({id,line})=>rowIndex.get(id)*2+line);
    const selectedLines=lines&&lines.every(Number.isFinite);
    const top=selectedLines?Math.min(...lines):Math.min(a.row,b.row);
    const bottom=selectedLines?Math.max(...lines):Math.max(a.row,b.row);
    const left=Math.min(a.column,b.column),right=Math.max(a.column,b.column);
    const fullRows=headerAxis==='columns'||headerAxis==='all'||
      physical.slice(left,right+1).some(group=>group.keys.length===1);
    return [fullRows?top-top%2:top,fullRows?bottom-bottom%2+1:bottom,left,right];
  }
  function eachPairedCell(bounds,visit){
    const [top,bottom,left,right]=bounds;
    for(let r=top;r<=bottom;r++){
      for(let c=left;c<=right;c++)visit(filtered[Math.floor(r/2)],physical[c]?.columns[r%2],r-top,c-left);
    }
  }
  function readBaseFormat(r,c){
    const {row,column}=baseCell(r,c);
    return cellFormat(row,column);
  }
  function gridAddress(row,column){
    const cell=fillCell(row,column);
    return cell.row&&cell.group?{
      row:layout.firstRow+sourceRowIndex.get(cell.row.id)*lineCount+(layout.pair?row%2:0),column:cell.group.index,covered:!cell.column,
    }:null;
  }
  function getPrimaryBounds(){
    const bounds=pairedRange()??selection();
    if(!bounds.length)return null;
    const [top,bottom,left,right]=bounds;
    const first=gridAddress(top,left),last=gridAddress(bottom,right);
    return first&&last?[Math.min(first.row,last.row),Math.max(first.row,last.row),first.column,last.column]:null;
  }
  function getSearchAreas(){
    const bounds=pairedRange()??selection();
    if(!bounds.length)return [];
    const [top,bottom,left,right]=bounds;
    const first=gridAddress(top,left),last=gridAddress(bottom,right);
    if(!first||!last)return [];
    // A sorted selection can map to several separate row ranges in the document.
    const rows=[];
    for(let index=top;index<=bottom;index++){
      const cell=gridAddress(index,left);
      if(cell)rows.push(cell.row);
    }
    const areas=[];
    for(const row of rows.sort((a,b)=>a-b)){
      const previous=areas.at(-1);
      if(previous&&row===previous[1]+1)previous[1]=row;
      else areas.push([row,row,first.column,last.column]);
    }
    return areas;
  }
  function rememberSelection(text,values){
    const bounds=pairedRange()??selection();
    const sourceAt=(r,c)=>gridAddress(bounds[0]+r,bounds[2]+c);
    rememberCopy(container.current,text,values,{readFormat:readBaseFormat,start:sourceAt(0,0),sourceAt,readWidth:readColumnWidth,worksheet});
  }
  async function copySelection(){
    try{
      const text=selectedText();
      headerClipboard.current={text,values:selectedText(true)};rememberSelection(text,headerClipboard.current.values);
      await popup.navigator.clipboard.writeText(text);
    }catch{setError('Ctrl+C로 복사해 주세요.');}
  }
  async function cutSelection(){
    const bounds=pairedRange()??selection();
    if(!bounds.length)return;
    const [start,end,left,right]=bounds;
    const writable=layout.pair
      ?physical.slice(left,right+1).some(group=>group.columns.some(column=>filtered.slice(Math.floor(start/2),Math.floor(end/2)+1).some(row=>canEdit(row,column))))
      :filtered.slice(start,end+1).some(row=>all.slice(left,right+1).some(column=>canEdit(row,column)));
    if(!writable)return;
    try{await popup.navigator.clipboard.writeText(selectedText());headerClipboard.current=null;clear();}
    catch{setError('잘라내지 못했습니다. 클립보드 권한을 확인하세요.');}
  }
  function applyPaste(source,mode){
    const bounds=pairedRange()??selection();
    if(!editable||!bounds.length)return;
    const [top,bottom,start,right]=bounds;
    let left=start;
    const rowCount=filtered.length*lineCount;
    const columnCount=layout.pair?physical.length:all.length;
    const addressAt=(r,c)=>{
      const row=top+r,column=left+c;
      const base=gridAddress(Math.min(row,rowCount-1),Math.min(column,columnCount-1));
      return {
        row:row<rowCount?base.row:lastDataRow+1+row-rowCount,
        column:column<columnCount?base.column:layout.allPhysicalColumns.length+column-columnCount,
      };
    };
    const readBlock=()=>pasteGrid(source,mode,bottom-top+1,right-start+1,addressAt,container.current,{readDestination:extras.readPasteCell,worksheet});
    let block=readBlock();
    // Old rosters begin with a trade, whereas numbered rosters include the protected A column.
    if(id==='daily'&&start===0&&block.some(line=>line[0]?.value!=null&&!/^\d*$/.test(String(line[0].value).trim()))){
      left=1;
      block=readBlock();
    }
    if(id==='claim'){
      const {row,column}=fillCell(top,left);
      if(!canEdit(row,column)||top+block.length>rowCount||block.some(line=>line.length!==1))
        throw Error('금회 수량 열의 표시된 품목 범위에 한 열씩 붙여넣어 주세요.');
    }
    if(top+block.length>rowCount||block.some(line=>left+line.length>columnCount)){
      extras.writePasteBlock(block,addressAt);
      return;
    }
    const changes=[],styles=[];
    block.forEach((line,r)=>line.forEach(({value,format,link},c)=>{
      const {row,column}=fillCell(top+r,left+c);
      if(!row||!column||row._heading)return;
      if(value!==undefined&&canEdit(row,column))changes.push({id:row.id,key:column.key,value:converted(value,column,link)});
      if(format){
        const key=id+':'+row.id+':'+column.key;
        styles.push({key,value:{...formats[key],...format}});
      }
    }));
    if((!changes.length&&!styles.length)||applyChanges(changes,undefined,styles,'paste'))pasteWidths(pastedColumnWidths([{block,addressAt}]));
  }
  const {paste:pasteSelection,capture:pasteCapture,shortcut:pasteShortcut,nativePaste}=useWorkbookPaste(popup,applyPaste,setError,focusGridCell);
  function removeSelectedRow(){
    if(selected&&!selected._readonly&&onRemove(active.id)!==false&&!processColumn)setActive(null);
  }
  function openCellMenu(event,row,column,inSelection){
    if(editing||!row||!column)return;
    if(event.target.closest?.('td.lw-cross-selected'))return extras.openMenu(event);
    extras.clearFocus();
    event.preventDefault();
    if(!inSelection){
      setHeaderAxis(null);
      const next={id:row.id,key:column.key};
      setAnchor(next);setActive(next);notes.close();
    }
    setCellMenu({...cellMenuAt(event,container.current.querySelector('td[data-active]')),target:{id:row.id,key:column.key}});
  }
  function selectedText(valuesOnly=false){
    const value=(row,key)=>valuesOnly?row[key]??'':rawValue(row,key);
    const bounds=pairedRange();
    if(bounds){
      const output=[];
      eachPairedCell(bounds,(row,c,r)=>{(output[r]??=[]).push('"'+String(c?value(row,c.key):'').replaceAll('"','""')+'"');});
      return output.map(row=>row.join('\t')).join('\n');
    }
    const range=selection();if(!range.length)return '';const [r0,r1,c0,c1]=range;return filtered.slice(r0,r1+1).map(r=>all.slice(c0,c1+1).map(c=>'"'+String(value(r,c.key)).replaceAll('"','""')+'"').join('\t')).join('\n');}
  function applyChanges(changes,nextExtras,styles,source){try{const applied=onPatch(changes,nextExtras,styles,id==='daily'?source:undefined);setError('');return applied!==false;}catch(e){setError(e.message);return false;}}
  function clear(){
    if(extras.active)return extras.clear();
    const bounds=pairedRange();
    if(bounds){
      const changes=[];
      eachPairedCell(bounds,(row,column)=>{
        if(canEdit(row,column))changes.push({id:row.id,key:column.key,value:''});
      });
      if(changes.length&&applyChanges(changes))repeated.current={kind:'clear'};
      return;
    }
    const range=selection();
    if(!range.length)return;
    const [r0,r1,c0,c1]=range;
    const changes=filtered.slice(r0,r1+1).flatMap(row=>all.slice(c0,c1+1).filter(c=>canEdit(row,c)).map(c=>({id:row.id,key:c.key,value:''})));
    if(changes.length&&applyChanges(changes))repeated.current={kind:'clear'};
  }
  function format(patch){
    if(extras.active)return extras.format(patch);
    const range=selection();
    if(!range.length)return;
    repeated.current={kind:'format',patch};
    if(layout.pair){
      const bounds=pairedRange();
      const [top,bottom,left,right]=bounds;
      const updates=new Map();
      for(let r=top;r<=bottom;r++){
        for(let c=left;c<=right;c++){
          const row=filtered[Math.floor(r/2)],group=physical[c];
          const column=group.columns[r%2]||(group.columns.length===1?group.columns[0]:null);
          if(!row||!column||row._heading)continue;
          const key=`${id}:${row.id}:${column.key}`;
          const merged=group.columns.length===1;
          if(updates.has(key))continue;
          const edges={top:merged?r-r%2<=top:r===top,bottom:merged?r-r%2+1>=bottom:r===bottom,left:c===left,right:c===right};
          updates.set(key,{key,value:{...formats[key],...resolveFormatPatch(patch,edges)}});
        }
      }
      onFormat([...updates.values()]);
      return;
    }
    const [r0,r1,c0,c1]=range;
    onFormat(filtered.slice(r0,r1+1).flatMap((row,r)=>all.slice(c0,c1+1).map((column,c)=>{
      const key=`${id}:${row.id}:${column.key}`;
      const patchForCell=resolveFormatPatch(patch,{top:r===0,bottom:r===r1-r0,left:c===0,right:c===c1-c0});
      return {key,value:{...formats[key],...patchForCell}};
    })));
  }
  const range=useMemo(selection,[active,anchor,rowIndex,columnIndex]);
  const paired=useMemo(pairedRange,[active,anchor,rowIndex,columnIndex,physical,layout.pair,headerAxis,headerLines]);
  const letter=active?physical.findIndex(p=>p.keys.includes(active.key)):-1;
  const selectionArea=paired??(range.length?range:null);
  const readFill=(r,c)=>{const {row,column}=fillCell(r,c);return rawValue(row,column?.key);};
  const readAdjacent=(r,c)=>{const {row,column,group}=fillCell(r,c);return rawValue(row,(column||group?.columns[0])?.key);};
  const handleFill=useWorkbookFill({popup,viewport:container,source:selectionArea,onFill:fillCells,
    onAutoFill:(source,alternate)=>{
      const last=adjacentFillEnd(source,filtered.length*(layout.pair?2:1),physical.length,readAdjacent);
      if(last>source[1])fillCells(source,[source[0],last,source[2],source[3]],alternate);
    },
  });
  const fillHandle=selectionArea&&editable&&!headerAxis&&!editing&&!printing&&
    selected&&!selected._heading&&!selected._readonly&&!selected._placeholder?handleFill.handle:null;

  function fillCell(r,c){
    return layout.pair?{row:filtered[Math.floor(r/2)],column:physical[c]?.columns[r%2],group:physical[c]}
      :{row:filtered[r],column:all[c],group:physical[c]};
  }
  function fillCells(source,target,alternate){
    const changes=[];
    try{
      eachFillCell(source,target,{
        read:readFill,alternate,copyOnly:(r,c)=>!!fillCell(r,c).column?.options,
        shift:(value,fromRow,fromColumn,row,column)=>{
          if(typeof value!=='string'||!value.startsWith('='))return value;
          const first=fillCell(fromRow,fromColumn),last=fillCell(row,column);
          const dr=(sourceRowIndex.get(last.row.id)-sourceRowIndex.get(first.row.id))*(layout.pair?2:1)
            +(layout.pair?row%2-fromRow%2:0);
          return shiftExpression(value,dr,last.group.index-first.group.index);
        },
        visit:(r,c,value)=>{
          const {row,column}=fillCell(r,c);
          if(!row?._heading&&canEdit(row,column))changes.push({id:row.id,key:column.key,value:converted(value,column)});
        },
      });
      if(!changes.length||!applyChanges(changes))return;
      const point=(r,c)=>{
        const {row,column,group}=fillCell(r,c);
        return {id:row.id,key:(column||group.columns[0]).key};
      };
      setAnchor(point(target[0],target[2]));
      setActive(point(target[1],target[3]));
    }catch(error){setError(error.message);}
  }
  const addressedRow=active?rows.findIndex(r=>r.id===active.id):-1;
  const address=active&&physical[letter]&&addressedRow>=0?worksheetCellAddress(layout,physical[letter],addressedRow,active.key):'';
  useFormulaPicking(container,popup,address,editing?.value,value=>setEditing({...editing,value}),extras.navigation,editing?.textMode);
  function baseAnchorAddress(){
    const group=anchor&&physical.find(p=>p.keys.includes(anchor.key));
    return group?worksheetCellAddress(layout,group,sourceRowIndex.get(anchor.id),anchor.key):address;
  }
  const groupColumns=outline?layout.allPhysicalColumns.slice(outline.start,outline.end):[];
  const groupWidth=groupColumns.reduce((sum,c)=>hidden.columns.has(c.keys[0])?sum:sum+readColumnWidth(c.index),0);
  const groupStart=outline?physical.reduce((sum,c)=>c.index<outline.start?sum+c.width:sum,0):0;
  function autoSum(){
    if(!col?.numeric||!canEdit(selected,col))return;
    const index=rows.findIndex(row=>row.id===active.id);
    let first=index;
    while(first>0){
      const previous=rows[first-1];
      const value=previous[col.key];
      if(previous._heading||previous._subtotal||value===''||value==null||!Number.isFinite(Number(value)))break;
      first--;
    }
    if(first===index){setError('합계를 입력할 셀 바로 위에 숫자가 있어야 합니다.');return;}
    const column=excelColumn(physical[letter].index);
    const step=layout.pair?2:1;
    const offset=layout.firstRow+(layout.pair?physical[letter].keys.indexOf(active.key):0);
    const refs=Array.from({length:index-first},(_,i)=>column+(offset+(first+i)*step));
    const expression=step===1?refs[0]+':'+refs.at(-1):refs.join(',');
    applyChanges([{id:active.id,key:active.key,value:'=SUM('+expression+')'}]);
  }
  function readInsertRange(){
    if(paired){
      const [r0,r1,c0,c1]=paired, limited=[r0,Math.min(r1,r0+MAX_INSERT_ROWS-1),c0,Math.min(c1,c0+MAX_INSERT_COLUMNS-1)];
      const values=[];
      eachPairedCell(limited,(row,column,r,c)=>{(values[r]??=[])[c]=column?row[column.key]??'':'';});
      return {overLimit:r1-r0>=MAX_INSERT_ROWS||c1-c0>=MAX_INSERT_COLUMNS,
        headers:physical.slice(c0,limited[3]+1).map(p=>p.columns[0].label),rows:values};
    }
    if(!range.length)return {headers:[],rows:[]};
    const [r0,r1,c0,c1]=range;
    const selectedColumns=all.slice(c0,Math.min(c1+1,c0+MAX_INSERT_COLUMNS));
    return {overLimit:r1-r0>=MAX_INSERT_ROWS||c1-c0>=MAX_INSERT_COLUMNS,headers:selectedColumns.map(column=>column.label),
      rows:filtered.slice(r0,Math.min(r1+1,r0+MAX_INSERT_ROWS)).map(row=>selectedColumns.map(column=>row[column.key]??''))};
  }
  function resolveInsertPosition(value){
    const position=parseInsertAddress(value);
    if(!position)return null;
    const column=layout.allPhysicalColumns[position.column];
    const source=position.row-layout.firstRow;
    if(source<0||!column)return null;
    const row=rows[layout.pair?Math.floor(source/2):source];
    const key=column.keys[layout.pair?source%2:0]||column.keys[0];
    const index=rowIndex.get(row?.id);
    return index==null||row._heading?null:{row:index,key};
  }
  function jumpToAddress(value){
    const position=resolveInsertPosition(value);
    if(!position)return extras.enter(value);
    extras.clearFocus();
    const column=columnIndex.get(position.key);
    if(column==null){
      const group=layout.allPhysicalColumns.find(item=>item.keys.includes(position.key));
      if(id==='payroll'&&!layout.physicalColumns.includes(group))return false;
      pendingColumnJump.current=position;
      container.current.scrollLeft=0;
      if(hidden.columns.has(group.keys[0]))unhide('columns',[group.keys[0]]);
      if(collapsed&&outline&&group.index>=outline.start&&group.index<outline.end)toggleColumnGroup(false);
    }else selectPosition(position.row,column);
    return true;
  }
  useLayoutEffect(()=>{
    if(!reviewCell)return;
    const index=sourceRowIndex.get(reviewCell.rowId);
    const column=layout.allPhysicalColumns.find(group=>group.keys.includes(reviewCell.key));
    if(index!=null&&column)jumpToAddress(worksheetCellAddress(layout,column,index,reviewCell.key));
    onReviewCellHandled();
  },[reviewCell]);
  useLayoutEffect(()=>{
    if(editing||!pendingEditMove.current)return;
    const target=pendingEditMove.current;
    pendingEditMove.current=null;
    jumpToAddress(target);
  });
  useLayoutEffect(()=>{
    const position=pendingColumnJump.current;
    if(!position||!columnIndex.has(position.key))return;
    pendingColumnJump.current=null;
    selectPosition(position.row,columnIndex.get(position.key));
  },[collapsed,columnIndex]);
  function toggleColumnGroup(next){
    if(!outline||next===collapsed||editing)return;
    if(next){
      const hidden=groupColumns.flatMap(column=>column.keys);
      const firstVisible=(physical.find(c=>c.index>=outline.end)??physical.find(c=>c.index<outline.start))?.keys[0];
      if(!firstVisible)return;
      const keepVisible=position=>position&&hidden.includes(position.key)?{...position,key:firstVisible}:position;
      if(active&&hidden.includes(active.key))notes.close();
      setActive(keepVisible);
      setAnchor(keepVisible);
    }
    const view=container.current;
    const scrollLeft=view.scrollLeft;
    const offset=groupWidth*scale;
    // Keep the visible columns in place when the group is outside the viewport.
    setCollapsed(next);
    popup.requestAnimationFrame(()=>{
      if(scrollLeft>groupStart*scale)view.scrollLeft=Math.max(groupStart*scale,scrollLeft+(next?-offset:offset));
    });
  }
  const canInsert=editable&&!editing&&Boolean(selected)&&!selected._placeholder&&!selected._readonly;
  const canWrite=canInsert&&canEdit(selected,col);
  const insertTools={
    current:meta.inserted,address,canChange:canInsert,
    canWriteFormula:canWrite&&Boolean(col?.numeric),canWriteText:canWrite&&!col?.numeric&&!col?.options,
    readRange:readInsertRange,
    validAddress:value=>Boolean(resolveInsertPosition(value)),
    jump:jumpToAddress,
    writeValue(value){if(!canWrite)return false;onPatch([{id:active.id,key:active.key,value:converted(value,col)}]);return true;},
    writeObject(inserted){
      if(!canInsert)return false;
      const existing=Object.values(formats).map(cell=>cell?.inserted).filter(Boolean);
      if(insertObjectBytes(existing,inserted,meta.inserted)>INSERT_OBJECT_LIMIT)throw Error('삽입 항목의 문서 용량 한도를 초과했습니다.');
      onFormat([{key,value:{...meta,inserted}}]);
      return true;
    },
  };
  function showDimensions(axis){
    if(!active||!range.length)return;
    const [r0,r1,c0,c1]=range;
    const groups=physical.filter(group=>group.keys.some(key=>columnIndex.get(key)>=c0&&columnIndex.get(key)<=c1));
    const resizingColumns=axis==='columns';
    const ids=resizingColumns?groups.map(group=>group.keys[0]):filtered.slice(r0,r1+1).map(row=>row.id);
    if(ids.length)setDimension({axis,ids,label:(resizingColumns?'선택 열':'선택 행')+' 크기',size:resizingColumns?physical[letter].width:settings.rows[active.id]??layout.rowHeight});
  }
  function selectAll(){
    if(editing||!filtered.length||!all.length)return;
    extras.clearFocus();setHeaderAxis('all');setHeaderMenu(null);setCellMenu(null);notes.close();
    setAnchor({id:filtered.at(-1).id,key:all.at(-1).key});
    setActive({id:filtered[0].id,key:all[0].key});
    container.current?.focus({preventScroll:true});
  }

  function selectHeader(event,axis,key,label,size,line=0){
    if(editing||!filtered.length||!all.length||(event.type!=='contextmenu'&&event.target.closest('.lw-size-handle')))return;
    const isColumn=axis==='columns',context=event.type==='contextmenu';
    if(context)event.preventDefault();
    const column=physical.find(group=>group.keys[0]===key);
    const source=filtered[rowIndex.get(key)];
    const index=isColumn?column?.index:layout.firstRow+sourceRowIndex.get(key)*lineCount+line;
    if(!context&&Number.isInteger(index)&&extras.pickHeader(event,axis,index)){
      setHeaderAxis(axis);setHeaderMenu(null);setCellMenu(null);notes.close();
      return;
    }
    if(context&&extras.headerAxis===axis&&extras.pickedHeader(axis,index)){
      setCellMenu(null);notes.close();
      setHeaderMenu({x:event.clientX,y:event.clientY,axis,key,label,size,shared:true});
      return;
    }
    extras.clearFocus();
    const targetColumn=columnIndex.get(key),targetRow=rowIndex.get(key);
    const full=isColumn?range[0]===0&&range[1]===filtered.length-1:range[2]===0&&range[3]===all.length-1;
    const selectedIndex=isColumn?targetColumn:targetRow;
    const paired=pairedRange();
    const rowLine=targetRow*2+line;
    const retain=context&&full&&selectedIndex>=range[isColumn?2:0]&&selectedIndex<=range[isColumn?3:1]
      &&(isColumn||!paired||rowLine>=paired[0]&&rowLine<=paired[1]);
    const extend=event.shiftKey&&headerAxis===axis&&anchor;
    setCellMenu(null);
    if(!retain&&(column||source)){
      setHeaderAxis(axis);
      if(layout.pair&&!isColumn)setHeaderLines([extend&&headerLines?headerLines[0]:{id:key,line},{id:key,line}]);
      if(isColumn){
        const pivot=extend?physical.find(group=>group.keys.includes(anchor.key)):column;
        const left=Math.min(columnIndex.get(pivot.keys[0]),targetColumn);
        const right=Math.max(columnIndex.get(pivot.keys.at(-1)),columnIndex.get(column.keys.at(-1)));
        const movingLeft=extend&&targetColumn<columnIndex.get(pivot.keys[0]);
        setAnchor({id:filtered.at(-1).id,key:all[!extend||movingLeft?right:left].key});
        setActive({id:filtered[0].id,key:all[!extend||movingLeft?left:right].key});
      }else{
        setAnchor({id:extend?anchor.id:source.id,key:all.at(-1).key});
        setActive({id:source.id,key:all[0].key});
      }
      notes.close();
    }
    if(context)setHeaderMenu({x:event.clientX,y:event.clientY,axis,key,label,size});
    else{setHeaderMenu(null);container.current?.focus({preventScroll:true});}
  }
  function headerActions(){
    const {axis,key,label,size,shared}=headerMenu,isColumn=axis==='columns';
    const [r0,r1,c0,c1]=range;
    const selectedRows=shared?(isColumn?filtered:filtered.filter(row=>{
      const first=layout.firstRow+sourceRowIndex.get(row.id)*lineCount;
      return extras.pickedHeader(axis,first)||layout.pair&&extras.pickedHeader(axis,first+1);
    })):range.length?filtered.slice(r0,r1+1):[];
    const selectedColumns=shared?(isColumn?physical.filter(group=>extras.pickedHeader(axis,group.index)).flatMap(group=>group.columns):all):
      range.length?all.slice(c0,c1+1):[];
    const ids=isColumn?physical.filter(group=>group.keys.some(key=>selectedColumns.some(column=>column.key===key))).map(group=>group.keys[0]):
      selectedRows.map(row=>row.id);
    if(!ids.length)ids.push(key);
    const printIds=isColumn?ids:ids.map(id=>printRowKey(rowMap.get(id))??id);
    const canWrite=editable&&selectedRows.some(row=>selectedColumns.some(column=>canEdit(row,column)));
    const canHide=ids.length<(isColumn?physical.length:filtered.length);
    return headerMenuActions({axis,copy:shared?extras.copySelection:range.length?copySelection:null,
      cut:canWrite&&(shared?extras.cutSelection:cutSelection),paste:canWrite&&(shared?()=>extras.applyPasteOption():()=>pasteSelection()),
      pasteOptions:canWrite&&(shared?extras.openPasteOptions:()=>setShowPasteOptions(true)),clear:canWrite&&clear,
      remove:!isColumn&&editable&&onRemove&&selectedRows.length===1&&!selectedRows[0]._placeholder&&!selectedRows[0]._readonly&&
        (()=>{extras.clearFocus();if(shared)onRemove(selectedRows[0].id);else removeSelectedRow();}),
      format:editable&&(shared?extras.openFormat:range.length&&(()=>setShowFormat(true))),
      size:()=>setDimension({axis,ids,label,size}),
      hide:canHide&&(()=>{extras.clearFocus();hide(axis,ids);setActive(null);setAnchor(null);setHeaderAxis(null);notes.close();}),
      unhide:hidden[axis].size>0&&(()=>unhide(axis)),
      pageBreak:!isColumn&&rowIndex.get(ids[0])>0&&(()=>addRowBreak(printIds[0])),
      clearPageBreaks:hasBreaks&&clearBreaks,
      printArea:()=>setPrintArea({[axis]:new Set(printIds)}),clearPrintArea:printArea&&(()=>setPrintArea(null)),print:()=>page.setShowSetup(true),
    });
  }
  function rowHeading(row,label){
    if(teamManager)return null;
    const index=rowIndex.get(row.id);
    const size=rowSizeAt(index);
    const line=layout.pair?label-layout.firstRow-sourceRowIndex.get(row.id)*2:0;
    const visualRow=layout.pair?index*2+line:index;
    const groupDetail=indirectExpanded&&indirectGroup?.rows.includes(row);
    return <th className="lw-row-number lw-command-heading" style={{height:size}}
      data-attendance-warning={cellFeedback?.attendanceRows?.has(String(row.id))||undefined}
      data-heading-selected={(extras.multiActive?extras.pickedHeader('rows',label):selectionArea&&visualRow>=selectionArea[0]&&visualRow<=selectionArea[1])||undefined}
      onClick={event=>selectHeader(event,'rows',row.id,label+'행',size,line)} onContextMenu={event=>selectHeader(event,'rows',row.id,label+'행',size,line)}>
      {groupDetail&&<span className="lw-row-outline-guide" data-first={row===firstIndirectRow||undefined} aria-hidden="true"/>}
      {indirectGroup?.total===row.id&&<span className="lw-row-outline-toggle" data-expanded={indirectExpanded||undefined}>
        <WorkbookOutlineToggle label="간접비 6~16행" collapsed={!indirectExpanded}
          onChange={setIndirectCollapsed} disabled={Boolean(editing)}/>
      </span>}
      {rowHeadingAction?rowHeadingAction(row,label):label}<SizeHandle axis="rows" label={label+'행'} size={size} scale={scale} onSize={value=>setSize('rows',[row.id],value)}/>
    </th>;
  }
  function setCostGroupExpanded(section,expanded){
    if(!section||Boolean(openCostGroups[section.group])===expanded)return;
    if(!expanded){
      const selectedRow=extras.active?baseCell(extras.active.row,extras.active.column).row:selected;
      if(section.rows.includes(selectedRow)){
        extras.clearFocus();setActive(null);setAnchor(null);setHeaderAxis(null);notes.close();
      }
    }
    if(section.all){
      const viewport=container.current,summaryIndex=rowIndex.get(section.total);
      if(viewport&&summaryIndex!=null){
        const scroll=viewport.scrollTop,summaryTop=offsets[summaryIndex]*scale;
        const groupHeight=section.rows.filter(row=>!hidden.rows.has(row.id))
          .reduce((height,row)=>height+(settings.rows[row.id]??layout.rowHeight)*scale,0);
        const shift=expanded?(scroll>summaryTop?groupHeight:0)
          :-Math.min(groupHeight,Math.max(0,scroll-summaryTop+groupHeight));
        if(shift)popup.requestAnimationFrame(()=>{viewport.scrollTop=scroll+shift;});
      }
    }
    setOpenCostGroups(current=>({...current,[section.group]:expanded}));
  }
  function costGroupToggle(section){
    const expanded=Boolean(openCostGroups[section.group]);
    const label=expanded?'빈 행 숨기기':`빈 행 ${section.rows.length}개 펼치기`;
    return <button type="button" className="lw-empty-row-toggle lw-cost-row-toggle" aria-label={section.group+' '+label}
      aria-expanded={expanded} onMouseDown={event=>event.stopPropagation()}
      onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}
      onClick={()=>setCostGroupExpanded(section,!expanded)}>{label}</button>;
  }
  function cellDisplay(row,c,style){
    const value=c.numeric&&String(row[c.key]).startsWith('=')?n(row[c.key]):row[c.key]??'';
    const zeroLedgerBalance=id==='ledger'&&isLedgerBalanceColumn(c.key)&&isZeroLedgerBalance(value);
    const reportLabel=zeroLedgerBalance?'-':c.key==='progressRate'?(value===''?'-':ledgerPercent.format(value)):undefined;
    const text=reportLabel??c.options?.find(o=>String(o.value)===String(row[c.key]))?.label??
      formatCell(value,{...(c.percent?{numberFormat:'percent'}:{}),...style,...(id==='process'&&c.numeric&&!c.percent?{decimals:0}:{})},c.numeric);
    return {value,zeroLedgerBalance,text};
  }
  function renderCell(row,c,ri,pi){const style={...(id==='payroll'&&!c.numeric?{align:'center'}:{}),...cellFormat(row,c)},isActive=!extras.active&&active?.id===row.id&&active?.key===c.key,isEditing=editing?.source!=='bar'&&editing?.id===row.id&&editing?.key===c.key,ci=columnIndex.get(c.key);const physicalRow=ri*2+physical[pi].keys.indexOf(c.key);
    const physicalEnd=physicalRow+(physical[pi].keys.length===1?1:0);
    const isSelected=paired?physicalEnd>=paired[0]&&physicalRow<=paired[1]&&pi>=paired[2]&&pi<=paired[3]
      :range.length&&ri>=range[0]&&ri<=range[1]&&ci>=range[2]&&ci<=range[3];
    const formulaIssue=issueAt(row,c.key),rateIssue=id==='payroll'&&c.key==='gross'?issueAt(row,'rate'):undefined;
    const formulaAlert=!showFormulas&&!printing&&(formulaIssue||rateIssue);
    const expression=formulaIssue?.attemptedExpression??row._formulas?.[c.key];
    const {value,zeroLedgerBalance,text}=cellDisplay(row,c,style);
    const column=physical[pi].index;
    const ledgerItem=id==='ledger'&&!row._footer&&column>=CLASSIFICATION_COLUMN_COUNT&&column<=LEDGER_PROGRESS_COLUMN_INDEX;
    const currentLedgerRow=ledgerItem&&Boolean(row.current||row.currentAmount);
    const noLaborBalance=id==='ledger'&&!row._footer&&isZeroLedgerBalance(row.remainingAmount);
    const itemProgress=c.key==='progressRate'&&!row._footer&&Number.isFinite(value);
    const progressDelta=itemProgress?value-1:0;
    const completedLedgerItem=itemProgress&&Math.abs(progressDelta)<=LEDGER_PROGRESS_EPSILON;
    const grayLedgerCell=!currentLedgerRow&&(zeroLedgerBalance||ledgerItem&&noLaborBalance||completedLedgerItem);
    const progressOverrun=!noLaborBalance&&progressDelta>LEDGER_PROGRESS_EPSILON;
    const label=showFormulas&&expression?expression:formulaAlert?(rateIssue?'단가 확인':formulaIssue.code):text;
    const font=style.font&&style.font!=='기본 글꼴'?style.font:page.settings.font;
    const size=(style.fontSize||(teamManager?9:11))*4/3,rowSize=rowSizeAt(ri);
    const sourceIndex=sourceRowIndex.get(row.id);
    const sheetRow=layout.firstRow+sourceIndex*lineCount+(layout.pair?physicalRow%2:0);
    const noteAddress=worksheetCellAddress(layout,physical[pi],sourceIndex,c.key);
    const formulaDetail=rateIssue?`같은 행의 단가를 확인해 주세요. ${rateIssue.detail}`:formulaIssue?.detail;
    const attendanceWarning=['workDays','rate','gross'].includes(c.key)&&cellFeedback?.attendanceRows?.has(String(row.id));
    const teamColorCell=teamManager&&c.key==='color';
    const noteVisible=!printing&&Boolean(style.note)&&notes.isVisible(noteAddress,style.noteVisible);
    const lastSheetRow=sheetRow+(layout.pair?physicalEnd-physicalRow:0);
    const costGroup=c.key==='label'&&!printing&&row.id!==INDIRECT_COST_SECTION.total?costRowGroups?.controls.get(row.id):null;
    const deductionControl=id==='payroll'&&c.key==='settlementAdjustment'&&row.name&&!printing&&onOpenPayrollDeductions;
    const splitStatusCell=id==='split'&&c.key==='process'&&!row._placeholder&&!showFormulas&&!printing;
    const expenseControl=splitStatusCell&&row._source==='expenses'&&
      (row._ledgerStatus||editable&&row.payout>0)&&onOpenExpenseLedger;
    const splitLaborControl=splitStatusCell&&row._source==='split'&&row.payout>0&&editable&&onOpenLaborAllocation;
    const splitStatus=splitStatusCell&&(row._ledgerStatus||(expenseControl||splitLaborControl?'내역서 연결':''));
    const linkedDeduction=id==='split'&&row.settlementByCategory?.[c.key==='otherDeduction'?'other':c.key]>0;
    const laborControl=onOpenDirectLabor&&id==='payroll'&&c.key==='laborAssignment'&&!printing&&!row._placeholder&&(editable||value)?{
      type:'button', 'aria-haspopup':'dialog',
      onMouseDown:event=>{if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey)event.stopPropagation();},
      onDoubleClick:event=>event.stopPropagation(),
      onKeyDown:event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();},
      onClick:event=>{
        event.stopPropagation();
        if(event.shiftKey||event.ctrlKey||event.metaKey)return;
        if(laborAllocationIds.length>1&&laborAllocationIdSet.has(row.id))onOpenLaborAllocation(laborAllocationIds);
        else onOpenDirectLabor(row.id);
      },
    }:null;
    const paymentReview=(c.key==='laborPaymentAmount'&&row._hasLaborPayments||
      c.key==='constructionPaymentAmount'&&row._hasConstructionPayments||
      c.key==='paymentGap'&&(row.paymentGap!==0||row._hasPaymentGap))&&onOpenLaborPayments&&!printing&&!showFormulas;
    const jobPosting=id==='payroll'&&c.key==='process'&&!printing&&!showFormulas&&!formulaAlert?row._laborPosting:'';
    const displayLabel=jobPosting?[label,jobPosting].filter(Boolean).join(' '):label;
    const claimDescription=id==='claim'&&(c.key==='item_name'||c.key==='specification');
    const compactLabel=costGroup||claimDescription;
    const CellInput=c.InputComponent??WorkbookCellInput;
    const textWidth=physical[pi].width-14-(c.choice&&isActive?22:0)-(Number(style.indent)||0)*8;
    const fitSize=style.wrap||style.shrink===false?size:fittedSize(displayLabel,textWidth-(paymentReview?18:0),size,font,popup);
    const displaySize=claimDescription?Math.max(Math.min(12,size),fitSize):fitSize;
    const laborAction=editable?LABOR_COST_ASSIGNMENT_LABEL:'노무 원가 확인';
    const job=jobFills.size&&c.key==='process'?payrollJobName(row):'';
    const jobFill=job&&!style.fill?jobFills.get(job):undefined;
    const jobStart=job&&ri>0&&job!==payrollJobName(filtered[ri-1]);
    const currentCostMonth=id==='cost'&&c.key===month;
    const redNegative=c.numeric&&!grayLedgerCell&&(id==='process'||style.numberFormat==='accounting'&&style.negativeStyle==='red-minus')&&
      Number(typeof value==='string'?value.replaceAll(',',''):value)<0&&!(showFormulas&&expression);
    return <td key={c.key} data-cost-current={currentCostMonth||undefined}
      data-payroll-job={jobFill?true:undefined} data-payroll-job-start={jobStart?true:undefined}
      data-formula-alert={formulaAlert&&!isEditing?true:undefined} data-attendance-warning={attendanceWarning||undefined}
      data-cost-current-end={currentCostMonth&&ri===filtered.length-1||undefined} data-negative-amount={redNegative||undefined}
      data-active={isActive||undefined} data-selection-anchor={anchor?.id===row.id&&anchor?.key===c.key||undefined} data-fill-row={layout.pair?physicalRow:ri} data-fill-last-row={layout.pair?physicalEnd:ri} data-fill-column={pi} data-cell={address&&isActive?address:undefined} data-note-address={noteAddress} data-note-text={style.note||undefined} data-note-visible={noteVisible||undefined} rowSpan={layout.pair&&physical[pi].keys.length===1?2:1} className={[c.bodyClass,extras.rangeClass(noteAddress,lastSheetRow),c.numeric?'number':'',!canEdit(row,c)?'computed':'',isSelected?'selected':'',isActive?'active':'',style.note?'has-note':'',style.inserted?'lw-has-insert':'',id==='ledger'&&['current','currentAmount'].includes(c.key)?'lw-current-'+c.key:'',id==='cost'&&['합계','소계','차액','누계'].includes(row.group)?'lw-total-row':''].join(' ')}
      style={{...cellStyle(style,row[c.key]),...(teamColorCell&&{backgroundColor:row.color||'#fff'}),
        ...(jobFill&&{'--lw-payroll-job-fill':jobFill}),
        ...(currentLedgerRow&&{backgroundColor:LEDGER_CURRENT_FILL}),
        ...(grayLedgerCell&&{backgroundColor:LEDGER_ZERO_BALANCE_STYLE.fill,color:LEDGER_ZERO_BALANCE_STYLE.color}),
        ...(progressOverrun&&{color:LEDGER_PROGRESS_OVERRUN_COLOR}),
        '--lw-content-row-height':rowSize+'px',height:rowSize*(layout.pair&&physical[pi].keys.length===1?2:1)}}
      title={String(displayLabel)+(linkedDeduction?'\n일용노무비명세서에서 공제 내역을 수정할 수 있습니다.':'')+(style.inserted?'\n삽입 항목 있음':'')}
      onContextMenu={e=>openCellMenu(e,row,c,isSelected)} onMouseDown={e=>{if(!isEditing&&e.button===0){lastEnter.current=null;e.preventDefault();if(editing&&String(editing.value).startsWith('=')){const input=popup.document.activeElement,start=input?.selectionStart??editing.value.length,end=input?.selectionEnd??start,ref=worksheetCellAddress(layout,physical[pi],rows.findIndex(r=>r.id===row.id),c.key);setEditing({...editing,value:editing.value.slice(0,start)+ref+editing.value.slice(end)});return;}if(editing)commit();container.current?.focus({preventScroll:true});select(row,c,e);if(!paint&&!e.shiftKey)onCellAction?.(row,c);}}} onMouseEnter={e=>{if(e.buttons===1&&!editing&&active&&!container.current.dataset.filling&&!extras.extendDrag(e,baseAnchorAddress))select(row,c,{shiftKey:true});}} onDoubleClick={()=>{if(onChooseRow&&!row._footer)onChooseRow(row);else startEdit(row,c);}}>
      {noteVisible&&notes.pinned(noteAddress,style.note)}
      {!printing&&(extras.active
        ?<WorkbookSelectionMark bounds={extras.multiAreaAt(noteAddress,lastSheetRow)??extras.baseSelectionBounds} row={sheetRow}
          lastRow={lastSheetRow} column={physical[pi].index}/>
        :<WorkbookSelectionMark bounds={selectionArea} preview={handleFill.preview} row={layout.pair?physicalRow:ri}
          lastRow={layout.pair?physicalEnd:ri} column={pi} handle={fillHandle}/>)}
      {teamColorCell?<button type="button" className="lw-team-color" aria-label={noteAddress+' 팀 색상 선택'}
        aria-haspopup="dialog" aria-expanded={teamColor?.rowId===row.id}
        title={row.color||'색상 없음'} disabled={!canEdit(row,c)}
        onFocus={()=>select(row,c)}
        onClick={event=>{if(!event.shiftKey)openTeamColor(row,event.currentTarget);}}
        onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}><span aria-hidden="true">▾</span></button>:
      c.options&&isEditing?<select className="lw-cell-input" autoFocus aria-label={c.label} value={editing.value} onChange={e=>{onPatch([{id:row.id,key:c.key,value:converted(e.target.value,c)}]);setEditing(null);container.current?.focus();}} onBlur={()=>setEditing(null)}><option value="">선택</option>{c.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:null}
      {!c.options&&(isEditing||(isActive&&canEdit(row,c)))&&<DraftField as={CellInput} draft={isEditing?editing.draft:null}
        placeholder={isEditing&&!printing?c.placeholder:undefined}
        {...(c.choice&&{choice:c.choice,row,field:c.key,onExpand:()=>startEdit(row,c),
          onPick:(picked,key,step)=>{commit({picked,key,step});container.current?.focus({preventScroll:true});}})}
        list={isEditing?c.suggestions:undefined} expanded={isEditing} scale={scale} style={{fontFamily:font,fontSize:size}} autoFocus={isEditing} lang="ko" autoComplete="off" spellCheck={false} className={isEditing?'lw-cell-input':'lw-cell-input lw-ime-ready'} aria-label={c.label} value={isEditing?editing.value:''} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={e=>{composing.current=false;startEdit(row,c,e.currentTarget.value,'input');}} onChange={e=>startEdit(row,c,e.target.value,'input')} onBlur={()=>{composing.current=false;if(isEditing)commit();}} onKeyDown={isEditing?editKeyDown:e=>{if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229||composing.current)e.stopPropagation();}}/>}
      {!teamColorCell&&!isEditing&&<div className={'lw-cell'+(laborControl?' lw-payroll-cost-cell':'')+(splitStatus?' lw-expense-ledger-cell':'')} style={cellContentStyle(style)}>
        {formulaAlert&&<WorkbookFormulaAlert address={noteAddress} value={label} detail={formulaDetail} style={{fontSize:displaySize}}
          onOpen={()=>setError(noteAddress+' · '+formulaDetail+'\n이 편집은 취소됐습니다. 수식을 수정해 주세요.')}/>}
        {!formulaAlert&&!laborControl&&!paymentReview&&!deductionControl&&<span className="lw-text"
          data-placeholder={c.placeholder&&!printing&&value===''&&canEdit(row,c)?c.placeholder:undefined}
          style={{...formattedTextStyle(style),maxWidth:style.wrap?'100%':undefined,
          flexShrink:style.wrap||compactLabel||splitStatus?1:0,overflow:compactLabel||splitStatus?'hidden':undefined,
          textOverflow:compactLabel||splitStatus?'ellipsis':undefined,
          wordBreak:'break-word',whiteSpace:style.wrap||style.orientation==='vertical'?'normal':'nowrap',lineHeight:'1.3',
          ...(c.autoHeight&&style.wrap&&{whiteSpace:'pre-wrap',lineBreak:'anywhere'}),
          fontSize:displaySize}}>{label}{jobPosting&&<small className="lw-payroll-job-posting">{label?' ':''}{jobPosting}</small>}</span>}
        {paymentReview&&<button type="button" className="lw-payment-cell-review" aria-haspopup="dialog" style={{fontSize:displaySize}}
          aria-label={(row.code||'전체 공종')+' '+c.label+' 상세 '+label}
          onClick={event=>{if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey)onOpenLaborPayments(row.code||'',c.key==='paymentGap');}}
          onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}>
          <span>{label}</span><span aria-hidden="true">▼</span>
        </button>}
        {laborControl&&<button className="lw-direct-labor-badge" {...laborControl}
          title={label||laborAction} aria-label={sheetRow+'행 '+laborAction}><span>{label||'지정'}</span></button>}
        {!!splitStatus&&(expenseControl||splitLaborControl?<button type="button" className="lw-direct-labor-badge lw-expense-ledger-action"
          data-link-status={splitStatus} aria-haspopup="dialog"
          aria-label={sheetRow+'행 '+label+(expenseControl?' 경비':' 노임')+' 내역서 연결'} title={splitStatus}
          onMouseDown={event=>event.stopPropagation()} onDoubleClick={event=>event.stopPropagation()}
          onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}
          onClick={event=>{
            event.stopPropagation();
            if(expenseControl)onOpenExpenseLedger(expenseAllocationIds.includes(row._sourceId)?expenseAllocationIds:[row._sourceId]);
            else onOpenLaborAllocation(laborAllocationIdSet.has(row.id)?laborAllocationIds:[row.id]);
          }}>
          {splitStatus}
        </button>:<span className="lw-direct-labor-badge lw-expense-ledger-status" data-link-status={splitStatus}>{splitStatus}</span>)}
        {deductionControl&&<button type="button" className="lw-payroll-deduction-cell" data-deduction={value<0||undefined}
          aria-haspopup="dialog" aria-label={sheetRow+'행 공제 내역'} title="공제 내역" style={{fontSize:displaySize}}
          onClick={event=>{if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey)onOpenPayrollDeductions(row.id);}}
          onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}>
          {label||'-'}
        </button>}
        {costGroup&&costGroupToggle(costGroup)}
      </div>}

    </td>;
  }
  function setSelectedPrintArea(){
    if(extras.headerAxis){
      const axis=extras.headerAxis;
      const ids=axis==='columns'?physical.filter(group=>extras.pickedHeader(axis,group.index)).map(group=>group.keys[0]):
        filtered.filter(row=>{
          const first=layout.firstRow+sourceRowIndex.get(row.id)*lineCount;
          return extras.pickedHeader(axis,first)||layout.pair&&extras.pickedHeader(axis,first+1);
        }).map(printRowKey);
      if(ids.length)setPrintArea({[axis]:new Set(ids)});
      return;
    }
    const [r0,r1,c0,c1]=range;
    const selectedColumns=new Set(all.slice(c0,c1+1).map(column=>column.key));
    setPrintArea({rows:new Set(filtered.slice(r0,r1+1).map(printRowKey)),
      columns:new Set(physical.filter(group=>group.keys.some(key=>selectedColumns.has(key))).map(group=>group.keys[0]))});
  }
  function visitSelection(visit){
    if(extras.multiActive){
      const picked=new Set();
      for(const bounds of extras.ranges??[])eachBaseCell(bounds,(row,column)=>{
        const key=row.id+':'+column.key;
        if(picked.has(key))return;
        picked.add(key);
        visit(selectionCellValue(row._placeholder?'':row[column.key],column.numeric));
      });
      extras.visitPickedExtraValues(visit);
      return;
    }
    if(!range.length)return;
    function visitCell(row,column){
      if(!column||row._heading)return;
      visit(selectionCellValue(row._placeholder?'':row[column.key],column.numeric));
    }
    if(paired)eachPairedCell(paired,visitCell);
    else{
      const [r0,r1,c0,c1]=range;
      const columns=all.slice(c0,c1+1);
      for(let r=r0;r<=r1;r++){
        for(const column of columns)visitCell(filtered[r],column);
      }
    }
  }
  const selectionSummary=useMemo(()=>(!extras.active||extras.multiActive)&&selectionTarget&&!printing?summarizeSelection(visitSelection):null,
    [extras.active,extras.multiActive,extras.ranges,extraCells,selectionTarget,printing,range,paired,filtered,all,physical]);
  function selectedAllocationRows(){
    if(!editable||editing||extras.editing)return [];
    const axis=extras.active?extras.headerAxis:headerAxis;
    if(axis==='columns'||axis==='all')return [];

    const areas=extras.ranges??(extras.baseSelectionBounds?[extras.baseSelectionBounds]:null);
    if(!areas)return !extras.active&&range.length?filtered.slice(range[0],range[1]+1):[];
    const baseAreas=areas.filter(([, ,left,right])=>templateColumns.some(column=>column>=left&&column<=right));
    return filtered.filter(row=>{
      const first=layout.firstRow+sourceRowIndex.get(row.id)*lineCount;
      return baseAreas.some(([top,bottom])=>first<=bottom&&first+lineCount-1>=top);
    });
  }
  const allocationRows=(id==='payroll'&&onOpenLaborAllocation||id==='split'&&(onOpenLaborAllocation||onOpenExpenseLedger))?
    selectedAllocationRows():[];
  const laborAllocationIds=allocationRows.filter(row=>row.workerId&&!row._placeholder&&!row._readonly).map(row=>row.id);
  const expenseAllocationIds=allocationRows.filter(row=>row._source==='expenses'&&!row._placeholder&&
    (row.payout>0||row._ledgerStatus)).map(row=>row._sourceId);
  const laborAllocationIdSet=new Set(laborAllocationIds);
  function analyzeSelection(){
    const values=[];
    visitSelection(value=>values.push(value));
    setAnalysisValues(values);
  }
  const pageLayout={...page,gridlines,onGridlines:()=>setGridlines(value=>!value),
    setArea:range.length>0&&setSelectedPrintArea,clearArea:printArea&&(()=>setPrintArea(null)),
    addBreak:range[0]>0&&(()=>addRowBreak(printRowKey(filtered[range[0]]))),
    clearBreaks:hasBreaks&&clearBreaks,openSetup:()=>page.setShowSetup(true),
  };
  function sheetFormulas(){
    return rows.flatMap((row,index)=>layout.allPhysicalColumns.flatMap(column=>column.keys.flatMap(key=>{
      const value=row._formulas?.[key];
      return value?[{address:worksheetCellAddress(layout,column,index,key),value}]:[];
    })));
  }
  function showTrace(direction){
    const title=direction==='precedents'?'참조되는 셀 추적':'참조하는 셀 추적';
    const items=formulaTrace({expression:selected?rawValue(selected,active.key):'',address,
      formulas:direction==='dependents'?sheetFormulas():[],getAddress:insertTools.validAddress,jump:jumpToAddress,direction});
    setCommandDialog({title,items,summary:items.length?address+' 기준으로 확인한 참조입니다.':'이 시트에서 표시할 참조가 없습니다.'});
  }
  function applyNote(target,value,visible){
    const formatKey=id+':'+target.id+':'+target.key;
    const meta={...formats[formatKey],note:value};
    if(!value)delete meta.noteVisible;
    else if(visible!==undefined)meta.noteVisible=visible;
    onFormat([{key:formatKey,value:meta}]);
  }
  function cellNote(target){
    if(!target||!rowMap.has(target.id))return null;
    const column=physical.find(group=>group.keys.includes(target.key));
    if(!column)return null;
    const meta=formats[id+':'+target.id+':'+target.key];
    return {address:worksheetCellAddress(layout,column,sourceRowIndex.get(target.id),target.key),
      target,text:meta?.note||'',visible:meta?.noteVisible,editable:editable&&Boolean(onFormat)};
  }
  function openNoteAt(target=active){
    notes.open(cellNote(target));
  }
  function noteItems(){
    return filtered.flatMap(row=>physical.flatMap(column=>column.keys.flatMap(key=>{
      const text=formats[id+':'+row.id+':'+key]?.note;
      if(!text)return [];
      const target=worksheetCellAddress(layout,column,rows.findIndex(item=>item.id===row.id),key);
      return [{label:target,value:text,action:()=>{jumpToAddress(target);openNoteAt({id:row.id,key});}}];
    })));
  }
  function nextNote(direction){
    const items=noteItems();
    if(!items.length){setError('표시된 셀에 메모가 없습니다.');return;}
    const index=items.findIndex(item=>item.label===address);
    items[(index<0?(direction<0?items.length-1:0):index+direction+items.length)%items.length].action();
  }
  function sheetStatistics(){
    const items=[['표시 행',filtered.length*(layout.pair?2:1)],['표시 열',physical.length],['수식',sheetFormulas().length],['표시된 메모',noteItems().length]];
    setCommandDialog({title:'시트 통계',items:items.map(([label,value])=>({label,value:String(value)}))});
  }
  function showErrors(){
    const formulas=sheetFormulas();
    const items=rows.flatMap((row,index)=>layout.allPhysicalColumns.flatMap(column=>column.columns.flatMap(c=>{
      const value=row[c.key],label=worksheetCellAddress(layout,column,index,c.key);
      return c.numeric&&typeof value==='string'&&/^#(?:REF!|DIV\/0!|VALUE!|NAME\?|NUM!|CYCLE!|FORMULA!|LIMIT!)/.test(value)?
        [{label,value,action:insertTools.validAddress(label)?()=>jumpToAddress(label):null}]:[];
    }))).slice(0,200);
    setCommandDialog({title:'오류 검사',items,summary:items.length?'계산 결과에 표시된 오류입니다.':formulas.length+'개 수식의 계산 결과에 표시된 오류가 없습니다.'});
  }
  function fitSelection(){
    const [r0,r1,c0,c1]=range;
    const width=physical.filter(group=>group.keys.some(key=>columnIndex.get(key)>=c0&&columnIndex.get(key)<=c1)).reduce((sum,group)=>sum+group.width,44);
    onZoom?.(fitWorksheetSelection(container.current,width,offsets[r1+1]-offsets[r0]+headerHeight));
  }
  const commands={
    formula:{precedents:address&&(()=>showTrace('precedents')),dependents:address&&(()=>showTrace('dependents')),
      toggle:()=>setShowFormulas(value=>!value),shown:showFormulas,audit:showErrors,recalculate:onRecalculate},
    data:{filter:col&&(event=>openFilter(event,col)),clearFilter:Object.keys(columnFilters).length>0&&(()=>{setColumnFilters({});setFilterMenu(null);}),
      duplicates:col&&(()=>{const items=duplicateItems(filtered.filter(row=>!row._footer).map(row=>row[col.key]));setCommandDialog({title:'중복값 확인',items,summary:items.length?col.label+' 열의 중복값입니다.':'표시된 행에 중복값이 없습니다.'});}),
      expand:outline&&collapsed&&(()=>toggleColumnGroup(false)),collapse:outline&&!collapsed&&(()=>toggleColumnGroup(true))},
    review:{add:editable&&active&&(()=>openNoteAt()),addLabel:meta.note?'메모 편집':'새 메모',remove:editable&&meta.note&&(()=>{applyNote(active,'');notes.close();}),
      previous:()=>nextNote(-1),next:()=>nextNote(1),list:()=>{const items=noteItems();setCommandDialog({title:'메모 모두 보기',items,summary:items.length?'셀 주소를 누르면 해당 메모를 엽니다.':'표시된 셀에 메모가 없습니다.'});},statistics:sheetStatistics},
    view:{mode:viewMode,setMode:setViewMode,zoom:onZoom&&(()=>setZoomDialog(true)),fitSelection:range.length&&onZoom&&fitSelection},
  };
  return <div ref={sheetRoot} className="lw-grid lw-page-sheet" data-width-fits={onFitZoom&&totalWidth*scale<=viewportWidth||undefined} data-view-mode={teamManager?undefined:viewMode} {...page.sheetData} style={page.sheetStyle}
    onPaste={event=>{
      if(event.defaultPrevented||isTextClipboardTarget(event.target))return;
      if(!extras.paste(event)&&!editing&&active&&editable)nativePaste(event);
    }}
    onCopy={event=>{
      if(event.defaultPrevented||isTextClipboardTarget(event.target)||extras.copy(event)||editing||!active)return;
      event.preventDefault();
      const text=selectedText();
      headerClipboard.current={text,values:selectedText(true)};
      rememberSelection(text,headerClipboard.current.values);
      writeWorkbookCopy(popup,event.clipboardData,text);
    }}>
    {teamManager?<div className="lw-team-actions">
      <button type="button" onClick={appendRow} disabled={!onAppendRow}>팀 추가</button>
      <button type="button" onClick={removeSelectedRow} disabled={!onRemove||extras.active||!selected}>선택 팀 삭제</button>
      <span/>
      <button type="button" onClick={onUndo} disabled={!onUndo}>실행 취소</button>
      <button type="button" onClick={onRedo} disabled={!onRedo}>다시 실행</button>
    </div>:<LaborWorkbookRibbon initiallyFolded={id==='daily'||(id==='claim'&&popup.innerHeight<570)} mergeTools={extras.active?extras:null} insertTools={extras.active?undefined:insertTools} commands={extras.active?{view:commands.view}:commands} pageLayout={pageLayout} onUndo={onUndo} onRedo={onRedo} onDimensions={showDimensions} formulaBar={formulaBar} onFormulaBar={()=>setFormulaBar(value=>!value)} onNormalZoom={()=>onZoom?.(100)} painting={!!paint} onPaint={extras.active?undefined:setPaint} onSort={extras.active||id==='split'?undefined:direction=>{setSort(direction==='reset'?null:active?{key:active.key,direction}:sort);}} onCut={extras.active?extras.cutSelection:cutSelection} meta={extras.active?extras.meta:meta} disabled={extras.active?!extras.canEdit||extras.editing:!editable||!active||!!editing} readonly={!editable||!!editing} canSelect={Boolean(extras.active||active)} onFormat={format} onNote={extras.active?undefined:()=>openNoteAt()} onAdd={extras.active?undefined:onAppendRow?appendRow:onAdd?addRow:undefined} onAutoSum={extras.active?extras.autoSum:col?.numeric&&canEdit(selected,col)?autoSum:undefined} onRemove={!extras.active&&onRemove&&selected&&!selected._placeholder?removeSelectedRow:null} onCopy={extras.active?extras.copySelection:copySelection} onPaste={extras.active?extras.applyPasteOption:()=>pasteSelection()} onClear={clear} onFill={direction=>extras.fillSelection(direction,getPrimaryBounds)} onFind={()=>extras.openSheetDialog('find',()=>address)} freeze={freeze} onFreeze={()=>setFreeze(!freeze)} gridlines={gridlines} onGridlines={()=>setGridlines(!gridlines)} onPrint={printSheet} onFit={()=>onZoom?.(Math.max(30,Math.min(150,Math.floor(container.current.clientWidth/totalWidth*100))))} onFormula={()=>{setFormulaBar(true);popup.requestAnimationFrame(()=>formula.current?.focus());}}/>}
    {notes.overlay}
    <WorkbookSelectionSummary target={selectionTarget} summary={selectionSummary}/>
    {laborAllocationTarget&&!printing&&createPortal(<>
      {onOpenLaborAllocation&&<button type="button" aria-haspopup="dialog" disabled={!laborAllocationIds.length}
        title={laborAllocationIds.length?laborAllocationIds.length+'명 선택':'근로자가 입력된 행 번호나 셀을 선택하세요.'}
        onClick={()=>onOpenLaborAllocation(laborAllocationIds)}>선택 인원 원가 지정{laborAllocationIds.length>0&&' ('+laborAllocationIds.length+'명)'}</button>}
    </>,laborAllocationTarget)}
    {!teamManager&&<DraftField as={WorkbookFormulaBar} draft={editing?.draft} hidden={!formulaBar} address={address||(physical.length?worksheetCellAddress(layout,physical[0],0):'A1')}
      inputRef={formula} onJump={value=>value.includes(':')?extras.jumpToRange(value):jumpToAddress(value)} disabled={!canEdit(selected,col)} editing={Boolean(editing)}
      value={editing?.value??(selected?editValue(selected,active.key):'')} placeholder={col?.formula||'셀을 선택하세요'}
      onChange={value=>startEdit(selected,col,value,'bar')}
      onF2={()=>editing?toggleEditMode():startEdit(selected,col,undefined,'bar')} onCommit={()=>commit()}
      onCancel={()=>{cancelEdit();onClearCellFeedback?.();}} {...(extras.active?extras.formula:{})}/>}
    {outline&&<WorkbookColumnGroup range={excelColumn(outline.start)+'~'+excelColumn(outline.end-1)}
      collapsed={collapsed} onChange={toggleColumnGroup} disabled={Boolean(editing)}
      gutterWidth={(gutter+groupStart)*scale} groupWidth={groupWidth*scale}/>}
    {error&&<WorkbookWarning error={error} onDismiss={()=>setError('')}/>}
    <div className={'lw-grid-content'+(sidePanel?' lw-grid-with-summary':'')}>
    <div ref={container} onFocusCapture={()=>{gridHasFocus.current=true;}}
      onBlurCapture={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))gridHasFocus.current=false;}}
      onMouseDownCapture={e=>{
      if(editing||(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.target.closest?.('.lw-direct-labor-badge')))return;
      if(extras.multiPointerDown(e,getPrimaryBounds))return;
      extras.extendClick(e,baseAnchorAddress);
    }}
      onMouseOverCapture={e=>{
        if(!editing&&(extras.multiActive||!extras.active&&e.target.closest?.('td[data-extra-address]')))extras.extendDrag(e,baseAnchorAddress);
      }}
      onMouseOver={e=>{if(!editing&&e.target.closest('td[data-extra-address]'))extras.extendDrag(e,baseAnchorAddress);}} className={'lw-grid-scroll'+(!gridlines?' lw-no-grid':'')+(extras.active?' lw-extra-active':'')} tabIndex={0} onScroll={scrollGrid} onKeyDown={e=>{
      if(!editing&&!extras.editing&&(e.ctrlKey||e.metaKey)&&e.shiftKey&&!e.altKey&&e.code==='Space'){
        e.preventDefault();selectAll();return;
      }
      if(!editing&&active&&col?.choice&&e.altKey&&e.key==='ArrowDown'){
        e.preventDefault();startEdit(selected,col);return;
      }
      if(!editing&&extras.handleKey(e,getPrimaryBounds,()=>active?address:'',baseAnchorAddress))return;
      if(editing||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
      const command=e.ctrlKey||e.metaKey;
      if(command&&!e.shiftKey&&!e.altKey&&e.key==='1'&&active&&editable){e.preventDefault();setShowFormat(true);return;}
      const key=e.key.toLowerCase();
      if(editable&&active&&pasteShortcut(e,()=>setShowPasteOptions(true)))return;
      if(command&&(key==='z'||key==='y')){
        e.preventDefault();
        if(key==='y'||e.shiftKey)onRedo?.();
        else onUndo?.();
        return;
      }
      if(command&&key==='a'){e.preventDefault();selectAll();return;}
      if(!active||!range.length){
        if(ARROW_STEPS[e.key]&&filtered.length&&all.length){
          e.preventDefault();
          const firstVisible=rowAtOffset(offsets,Math.max(0,container.current.scrollTop/scale-headerHeight));
          selectPosition(Math.min(firstVisible,filtered.length-1),0);
        }
        return;
      }
      const anchorGroup=anchor&&physical.find(group=>group.keys.includes(anchor.key));
      const anchorAddress=anchorGroup&&worksheetCellAddress(layout,anchorGroup,sourceRowIndex.get(anchor.id),anchor.key);
      if(extras.crossBoundary(e,address,anchorAddress||address,target=>{
        const offset=target.row-layout.firstRow,group=layout.allPhysicalColumns[target.column];
        const row=rowIndex.get(rows[Math.floor(offset/lineCount)]?.id);
        const column=columnIndex.get(group?.keys[offset%lineCount]??group?.keys[0]);
        if(row===undefined||column===undefined)return false;
        selectPosition(row,column,e);
        return true;
      }))return;
      if(onChooseRow&&selected&&!selected._footer&&e.key==='Enter'&&!e.shiftKey&&!command&&!e.altKey){
        e.preventDefault();onChooseRow(selected);return;
      }
      if(e.key==='F4'&&editable){
        e.preventDefault();
        const previous=repeated.current;
        if(previous?.kind==='format')format(previous.patch);
        if(previous?.kind==='clear')clear();
        if(previous?.kind==='add')addRow(previous.count);
        if(previous?.kind==='append')appendRow();
        if(previous?.kind==='value'&&canEdit(selected,col)){
          try{
            const group=physical[letter],row=layout.firstRow+sourceRowIndex.get(active.id)*lineCount+group.keys.indexOf(active.key);
            const value=typeof previous.value==='string'&&previous.value.startsWith('=')
              ?shiftExpression(previous.value,row-previous.row,group.index-previous.column):previous.value;
            applyChanges([{id:active.id,key:active.key,value:converted(value,col)}]);
          }catch(error){setError(error.message);}
        }
        return;
      }
      if(!e.shiftKey&&!command&&!e.altKey){
        const offset=sourceRowIndex.get(active.id)*lineCount+physical[letter].keys.indexOf(active.key);
        const row=layout.firstRow+offset;
        const next=e.key==='ArrowRight'&&letter===physical.length-1?excelColumn(layout.allPhysicalColumns.length)+row:
          e.key==='ArrowDown'&&rowIndex.get(active.id)===filtered.length-1&&(!layout.pair||physical[letter].keys.length===1||offset%2===1)?excelColumn(physical[letter].index)+(lastDataRow+1):'';
        if(next&&extras.enter(next)){e.preventDefault();return;}
      }
      if(isWorksheetMenuKey(e)){
        e.preventDefault();
        if(!e.repeat)openCellMenu(e,selected,col,true);
        return;
      }
      if(e.key!=='Enter')lastEnter.current=null;
      if(e.key==='Escape'){
        if(!onChooseRow)e.preventDefault();
        setPaint(null);
        onClearCellFeedback?.();
        focusGridCell();
        return;
      }
      const shortcutFormat=worksheetFormatShortcut(e,meta);
      if(shortcutFormat&&editable){e.preventDefault();format(shortcutFormat);return;}
      if(e.key==='F2'){
        e.preventDefault();
        if(e.shiftKey&&editable)openNoteAt();
        else startEdit(selected,col);
        return;
      }
      if(e.altKey&&(e.code==='Equal'||e.key==='=')){e.preventDefault();autoSum();return;}
      if(e.key==='Enter'||e.key==='Tab'){
        e.preventDefault();
        if(e.key==='Enter')enter(active.id,active.key,e.shiftKey,e.repeat);
        else move(0,e.shiftKey?-1:1);
        return;
      }
      if(ARROW_STEPS[e.key]){
        e.preventDefault();
        move(...ARROW_STEPS[e.key],e);
        return;
      }
      if((e.key==='Delete'||e.key==='Backspace')&&editable){e.preventDefault();clear();}
      if(e.target.tagName!=='INPUT'&&e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&canEdit(selected,col)){e.preventDefault();startEdit(selected,col,e.key);}
    }}>
      <div className="lw-paper-layout" style={{zoom:scale,'--lw-grid-scale':scale}}><div className={preview?'lw-preview-frame':undefined}>
      <table className={'lw-table lw-template lw-template-'+id+(freeze?' lw-grid-frozen':'')+(showRowOutline?' lw-template-row-outline':'')} style={{width:totalWidth+extras.width,'--lw-row-height':layout.rowHeight+'px','--lw-header-height':layout.headers.length*28+'px','--lw-title-width':Math.max(0,Math.min(totalWidth-titleGutter,viewportWidth/scale-titleGutter))+'px',...(showRowOutline&&{'--lw-row-outline-width':rowOutlineWidth+'px','--lw-row-outline-scale':rowOutlineScale})}}><colgroup>{!teamManager&&<col style={{width:gutter}}/>}{physical.map(p=><col key={p.index} style={{width:p.width}} data-print-column-break={columnBreaks.has(p.keys[0])||undefined}/>)}{extras.columns}</colgroup>
        <thead>
          {attendanceColumns.length>0&&<tr className="lw-payroll-attendance" aria-label="출역 인원" style={{height:PAYROLL_ATTENDANCE_HEIGHT}}>
            <td className="lw-payroll-attendance-gap" aria-hidden="true"/>
            {physical.map(({keys:[key],index})=>{
              const total=key==='workDays';
              if(!total&&!/^day\d+$/.test(key))return <td key={key} className="lw-payroll-attendance-gap" aria-hidden="true"/>;
              const day=Number(key.slice(3));
              const count=(total?payrollTotals.totalAttendance:payrollTotals.attendance[day])??0;
              return <td key={key} data-attendance-column={excelColumn(index)} data-attendance-total={total||undefined}
                aria-label={total?'출역 인원 합계 '+count+'명':(day+1)+'일 출역 인원 '+count+'명'}>{count?count.toLocaleString('ko-KR'):'-'}</td>;
            })}
            {extras.headerCells}
          </tr>}
          {!teamManager&&<tr className="lw-letters"><th className="lw-grid-corner">
            {indirectGroup&&<WorkbookOutlineLevels label="간접비 6~16행" collapsed={!indirectExpanded} onChange={setIndirectCollapsed}
              disabled={Boolean(editing)}/>}
            <WorkbookSelectAll onSelect={selectAll} pressed={headerAxis==='all'}/>
          </th>{physical.map(p=><th key={p.index} className="lw-command-heading" data-worksheet-column={p.index}
            data-heading-selected={(extras.multiActive?extras.pickedHeader('columns',p.index):p.keys.some(key=>columnIndex.get(key)>=range[2]&&columnIndex.get(key)<=range[3]))||undefined} onClick={event=>selectHeader(event,'columns',p.keys[0],excelColumn(p.index)+'열',p.width)} onContextMenu={event=>selectHeader(event,'columns',p.keys[0],excelColumn(p.index)+'열',p.width)}>{excelColumn(p.index)}<SizeHandle axis="columns" label={excelColumn(p.index)+'열'} size={p.width} scale={scale} onSize={value=>setSize('columns',[p.keys[0]],value)}/></th>)}{extras.extrasFor(0,'letters')}</tr>}
          {!teamManager&&<tr className="lw-document-title"><th rowSpan={layout.freeColumns?2:1} className="lw-row-number lw-title-numbers">{Array.from({length:firstHeaderRow-1},(_,i)=><div key={i}>{i+1}</div>)}</th><td rowSpan={layout.freeColumns?2:1} colSpan={physical.length} {...extras.headingProps(titleCell)}><div className="lw-sheet-title-content"><h2>{titleCell.label}</h2><div><span>현장명 : {projectName}</span>
            {payrollTotals&&<span className="lw-payroll-document-totals"><span>총 공수 <b>{formatPayrollTotal(payrollTotals.workDays)}</b></span><span>총액 <b>{formatPayrollTotal(payrollTotals.statementTotal)}원</b></span></span>}
            <span>{month} · {documentLabel??workbookSignatureLabel({author})}</span></div>{['split','expenses','adjustments'].includes(id)&&<div>■ 공 종 명 : 내장공사  ■ 업 체 명 : ㈜욱림건설</div>}</div></td>{layout.freeColumns?extras.extrasFor(1):extras.headerCells}</tr>}
          {layout.freeColumns&&<tr className="daily-title-end">{extras.extrasFor(2)}</tr>}
          {headingRows.map((cells,i)=><tr key={i} className="lw-header">{!teamManager&&<th className="lw-row-number">{firstHeaderRow+i}</th>}{cells.map((c,j)=><th key={j} rowSpan={c.rows} colSpan={c.span} className={c.tone} {...extras.headingProps(c)}>
            {teamManager?<div className="lw-team-column-heading"><span>{c.label}</span><button type="button" className="lw-team-filter-button"
            aria-label={c.label+' 필터'} aria-expanded={filterMenu?.column.key===physical[j].keys[0]}
            data-filtered={Boolean(columnFilters[physical[j].keys[0]])}
            onClick={event=>openFilter(event,physical[j].columns[0])}>▾</button></div>:(c.content??c.label)}
          </th>)}{layout.freeColumns?extras.extrasFor(firstHeaderRow+i):extras.headerCells}</tr>)}
        </thead>
        <tbody ref={body}>
          {start>0&&<tr className="lw-spacer" aria-hidden="true"><td colSpan={physical.length+(teamManager?0:1)} style={{height:offsets[start]}}/></tr>}
          {visible.map((row,i)=>{const ri=start+i,sourceIndex=sourceRowIndex.get(row.id);if(row._heading)return <tr key={row.id} className="lw-section-row" data-page-break={pageBreaks.has(printRowKey(row))||undefined}>{rowHeading(row,layout.firstRow+sourceIndex)}<td colSpan={physical.length} style={{height:offsets[ri+1]-offsets[ri]}}>{row._heading}{id==='split'&&emptySplit.counts[SPLIT_SECTIONS[row.id]]>0&&
            <button type="button" className="lw-empty-row-toggle" aria-expanded={Boolean(openSplitSections[SPLIT_SECTIONS[row.id]])}
              onClick={()=>toggleEmptySplit(SPLIT_SECTIONS[row.id])}>
              {openSplitSections[SPLIT_SECTIONS[row.id]]?'빈 행 숨기기':`빈 행 ${emptySplit.counts[SPLIT_SECTIONS[row.id]]}개 펼치기`}
            </button>}
            {id==='split'&&row.id==='__expenses'&&!printing&&expenseImport&&<button type="button" className="lw-empty-row-toggle"
              disabled={expenseImport.disabled} title={expenseImport.title} onClick={expenseImport.onClick}
              onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}>전월 경비 불러오기</button>}
            {id==='split'&&row.id==='__expenses'&&editable&&!printing&&onOpenExpenseLedger&&
              <button type="button" className="lw-empty-row-toggle" disabled={!expenseAllocationIds.length}
                onClick={()=>onOpenExpenseLedger(expenseAllocationIds)}
                onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}>
                선택 경비 내역서 연결{expenseAllocationIds.length>0&&' ('+expenseAllocationIds.length+'건)'}
              </button>}
          </td>{extras.extrasFor(layout.firstRow+sourceIndex)}</tr>;return <Fragment key={row.id}><tr className={row._footer?'lw-form-total':row._subtotal?'lw-subtotal-row':''} data-page-break={pageBreaks.has(printRowKey(row))||undefined}>{rowHeading(row,layout.firstRow+sourceIndex*(layout.pair?2:1))}{physical.map((p,pi)=>renderCell(row,p.columns[0],ri,pi,0))}{extras.extrasFor(layout.firstRow+sourceIndex*lineCount)}</tr>{layout.pair&&<tr>{rowHeading(row,layout.firstRow+sourceIndex*2+1)}{physical.map((p,pi)=>p.columns[1]?renderCell(row,p.columns[1],ri,pi,1):null)}{extras.extrasFor(layout.firstRow+sourceIndex*lineCount+1)}</tr>}</Fragment>;})}
          {end<filtered.length&&<tr className="lw-spacer" aria-hidden="true"><td colSpan={physical.length+(teamManager?0:1)} style={{height:offsets.at(-1)-offsets[end]}}/></tr>}
          {!paginated&&!extras.rows&&!onAppendRow&&!filtered.length&&Array.from({length:8},(_,i)=><tr className="lw-blank-row" key={i}><th className="lw-row-number">{layout.firstRow+i}</th>{physical.map((p,j)=><td key={j} className={p.columns[0].bodyClass} onDoubleClick={()=>onAdd?.(1)}><div style={{height:rowHeight-7}}/></td>)}</tr>)}
        </tbody>{extras.rows}
      </table>{preview&&<WorkbookPagePreview settings={page.settings} columns={previewColumns} rows={previewRows} breakPositions={guides.breakPositions}
        onAreaChange={guides.onAreaChange} onBreakChange={guides.onBreakChange}/>}</div></div>
    </div>
    {sidePanel&&<aside className="lw-grid-summary-panel">{sidePanel}</aside>}
    </div>
    {teamColor&&<WorkbookColorMenu label="팀 색상" value={rowMap.get(teamColor.rowId)?.color}
      fallback="#2563eb" resetLabel="색상 없음" compact launch={teamColor.launch}
      onDismiss={()=>setTeamColor(null)}
      onChange={value=>applyChanges([{id:teamColor.rowId,key:'color',value:value.toLowerCase()}])}/>}
    {filterMenu&&<div className="lw-team-filter-menu" role="dialog" aria-label={filterMenu.column.label+' 필터'} style={{left:filterMenu.left,top:filterMenu.top}}
      onKeyDown={event=>{if(event.key==='Escape')setFilterMenu(null);}}>
      <strong>{filterMenu.column.label} 필터</strong>
      <div className="lw-team-filter-values">
        <label><input type="checkbox" checked={filterMenu.values.length===filterMenu.checked.length}
          onChange={event=>setFilterMenu({...filterMenu,checked:event.target.checked?filterMenu.values:[]})}/>(모두 선택)</label>
        {filterMenu.values.map(value=><label key={value}><input type="checkbox" checked={filterMenu.checked.includes(value)}
          onChange={event=>setFilterMenu({...filterMenu,checked:event.target.checked?[...filterMenu.checked,value]:filterMenu.checked.filter(item=>item!==value)})}/>{filterMenu.label(value)}</label>)}
      </div>
      <footer><button onClick={()=>applyFilter(true)}>필터 해제</button><button onClick={()=>setFilterMenu(null)}>취소</button><button onClick={()=>applyFilter()}>적용</button></footer>
    </div>}
    {cellMenu&&selected&&<WorksheetMenu popup={popup} menu={{...cellMenu,pasteModes:pasteSelection,label:'셀 메뉴',searchable:true,toolbar:<HeaderFormatToolbar meta={meta} onFormat={editable&&onFormat?format:null}/>,actions:cellMenuActions({
      copy:copySelection,cut:canEdit(selected,col)&&cutSelection,paste:canEdit(selected,col)&&(()=>pasteSelection()),
      clear:canEdit(selected,col)&&clear,edit:canEdit(selected,col)&&(()=>startEdit(selected,col)),
      remove:editable&&onRemove&&!selected._placeholder&&!selected._readonly&&removeSelectedRow,
      format:editable&&onFormat&&(()=>setShowFormat(true)),
      ...notes.contextMenu(cellNote(cellMenu.target)),
      pasteOptions:canEdit(selected,col)&&(()=>setShowPasteOptions(true)),analyze:analyzeSelection,
      pageBreak:pageLayout.addBreak,clearPageBreaks:pageLayout.clearBreaks,
      printArea:pageLayout.setArea,clearPrintArea:pageLayout.clearArea,print:pageLayout.openSetup,
    })}} onClose={()=>setCellMenu(null)} returnFocus={()=>(container.current?.querySelector('input.lw-ime-ready')||container.current)?.focus({preventScroll:true})}/>}
    {commandDialog&&<SelectionsDialog {...commandDialog} onClose={()=>setCommandDialog(null)}/>}
    {zoomDialog&&<ZoomDialog current={zoom} min={30} onApply={onZoom} onClose={()=>setZoomDialog(false)}/>}
    {analysisValues&&<QuickAnalysis values={analysisValues} onClose={()=>setAnalysisValues(null)}/>}
    {page.showSetup&&<WorkbookPageSetup settings={page.settings} update={page.update} onClose={()=>page.setShowSetup(false)} onPrint={printSheet}/>}
    {showFormat&&<WorkbookCellFormat meta={meta} value={selected?.[active?.key]}
      multipleRows={selectionArea?.[0]!==selectionArea?.[1]} multipleColumns={selectionArea?.[2]!==selectionArea?.[3]} onClose={()=>{setShowFormat(false);focusGridCell();}} onSave={patch=>{
      if(Object.keys(patch).length)format(patch);
      setShowFormat(false);container.current?.focus({preventScroll:true});
    }}/>}
    {pasteCapture}
    {extras.pasteCapture}
    {extras.pasteDialog}
    {extras.formatDialog}
    {extras.sheetDialog}
    {showPasteOptions&&<PasteOptions onClose={()=>{setShowPasteOptions(false);focusGridCell();}} onPaste={values=>{setShowPasteOptions(false);pasteSelection(values);}}/>}
    {headerMenu&&<WorksheetMenu popup={popup} menu={{...headerMenu,pasteModes:headerMenu.shared?extras.applyPasteOption:pasteSelection,label:headerMenu.label+' 메뉴',actions:headerActions(),
      toolbar:<HeaderFormatToolbar meta={meta} onFormat={editable&&range.length?format:null}/>}} onClose={()=>setHeaderMenu(null)} returnFocus={()=>container.current?.focus({preventScroll:true})}/>}
    {dimension&&<DimensionEditor target={dimension} onClose={()=>setDimension(null)} onSave={size=>{setSize(dimension.axis,dimension.ids,size);setDimension(null);container.current?.focus({preventScroll:true});}}/>}
  </div>;
}
