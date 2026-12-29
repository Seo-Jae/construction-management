import { showNotice } from '../utils/erpFeedback.js';
import {useWorkbookPaste} from './WorkbookPaste';
import WorkbookCellFormat,{PasteOptions} from './WorkbookCellMenu';
import {writeWorkbookCopy,rememberCopy,pasteGrid,clipboardTsv,pastedColumnWidths} from './workbookClipboard';
import {WorksheetMenu,isWorksheetMenuKey} from './WorkbookDimensions';
import {useFormulaPicking} from './useFormulaPicking';
import {WorkbookFindDialog,WorkbookGoToDialog} from './WorkbookFindDialog';
import {useWorkbookSearch} from './WorkbookSearchContext';
import {WorkbookSelectionMark,useWorkbookFill,adjacentFillEnd} from './WorkbookSelection';
import {eachFillCell} from '../utils/workbookFill';
import WorkbookCellInput from './WorkbookCellInput';
import {WorkbookFormulaAlert} from './WorkbookWarning';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {cellStyle,copyFormat,formatCell} from '../utils/laborSheetFormatting';
import {isWorkbookFormulaError,workbookWarningText} from '../utils/workbookWarning';
import {formattedTextStyle,resolveFormatPatch} from '../utils/workbookCellFormat';
import {completeFormula,shiftExpression} from '../utils/workbookExpression';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {ARROW_STEPS,arrowDestination,changeWorksheetAreas,inWorksheetArea,isWorksheetFormula,nextWorksheetAreaCell,packWorksheetAreas,worksheetArea,worksheetEntryArrow,worksheetF2TextMode,worksheetFormatShortcut,worksheetPageKey,worksheetPageViewport,worksheetPageDestination,worksheetPageScroll,worksheetTraversalKey} from '../utils/workbookNavigation';
import {EXTRA_LIMIT,EMPTY_EXTRAS,extraKey,extraExtent,updateExtraCells,extraCellReader,extraAddress,worksheetExtraEntries,worksheetLastCell} from '../utils/workbookExtras';
import {compareWorksheetSearchCells,matchesWorksheetSearchCell,worksheetSearchMatcher} from '../utils/workbookSearch';

const WIDTH=110;
const ROWS_AHEAD=10;
const COLUMNS_AHEAD=4;
export const printExtraRow=offset=>'extra-row:'+offset;
export const printExtraColumn=offset=>'extra-column:'+offset;

function printExtraOffsets(area,prefix,used){
  if(!area)return Array.from({length:used},(_,i)=>i);
  return [...area].flatMap(key=>{
    if(typeof key!=='string'||!key.startsWith(prefix))return [];
    const index=Number(key.slice(prefix.length));
    return Number.isInteger(index)&&index>=0&&index<EXTRA_LIMIT?[index]:[];
  }).sort((a,b)=>a-b);
}

export function useWorksheetExtras({viewport,popup,geometry,visibleColumns,visibleRows,pageColumnOffsets,pageRowOffsets,sectionRows,baseRowSpan,baseWidth,rowHeight,scale,printing,printArea,printRowBreaks,printColumnBreaks,editable,fillWidth=true,growColumns=false,compact=false,expandBaseBounds,
  headings,firstSheetRow=1,lastBaseRow=geometry.lastRow,revealBaseRow,columnClass,
  worksheet,searchSheet,getSearchAddress,getSearchAreas,onUndo,readColumnWidth,onPasteWidths,
  cells=EMPTY_EXTRAS,formulaReferences,onUpdate,onClearRange,onClearRanges,onFormatRange,onFormatRanges,onWriteRange,onWriteRanges,onPasteError,readBaseInput,displayBaseInput,displayBaseValue,canEditBase,onEditBase,readBase,readBaseFormat,openBase,repeated,onSave,nextRowChoice,memory}){
  const [active,setActive]=useState(()=>memory?.active??null),[draft,setDraft]=useState(null);
  const [window,setWindow]=useState(()=>memory?.window??{x:0,y:0,columns:12,rows:32,fillColumns:0,fillRows:0});
  const [extent,setExtent]=useState(()=>memory?.extent??{rows:0,columns:0});
  const body=useRef(null),pending=useRef(null),editor=useRef(null),draftRef=useRef(null);
  const focusReady=useRef(false),composing=useRef(false);
  const [pasteOptions,setPasteOptions]=useState(false);
  const [showFormat,setShowFormat]=useState(false);
  const [sheetDialog,setSheetDialog]=useState(null);
  const search=useWorkbookSearch(),searchController=useRef(null);
  const registerSearch=search?.register;
  useLayoutEffect(()=>{
    if(searchSheet&&registerSearch)return registerSearch(searchSheet,searchController);
  },[searchSheet,registerSearch]);
  const [baseAnchor,setBaseAnchor]=useState(()=>memory?.baseAnchor??null);
  const [rangeEnd,setRangeEnd]=useState(()=>memory?.rangeEnd??null);
  const [multi,setMulti]=useState(()=>memory?.multi??null),[selectionMode,setSelectionMode]=useState(null);
  const [multiDraft,setMultiDraft]=useState(null);
  const multiInput=useRef(null),multiCommitting=useRef(false);
  const saveCurrent=useRef(onSave);
  saveCurrent.current=onSave;
  const multiDrag=useRef(null);
  useLayoutEffect(()=>{
    if(memory)Object.assign(memory,{active,window,extent,baseAnchor,rangeEnd,multi});
  },[memory,active,window,extent,baseAnchor,rangeEnd,multi]);
  const visibleRowIndex=useMemo(()=>new Map(visibleRows.map((row,index)=>[row,index])),[visibleRows]);
  const saved=useMemo(()=>extraExtent(cells,geometry.columnCount),[cells,geometry.columnCount]);
  const {usedExtent,rightRows}=useMemo(()=>{
    const used=Object.entries(cells).filter(([,cell])=>String(cell?.value??'').trim()!=='');
    const rightRows=new Set();
    for(const [key] of used){
      if(!key.startsWith('["right",'))continue;
      try{rightRows.add(JSON.parse(key)[1]);}catch{/* Ignore a malformed saved coordinate. */}
    }
    return {usedExtent:extraExtent(Object.fromEntries(used),geometry.columnCount),rightRows};
  },[cells,geometry.columnCount]);
  const printRows=printExtraOffsets(printArea?.rows,'extra-row:',printing?usedExtent.rows:0);
  const printColumns=printExtraOffsets(printArea?.columns,'extra-column:',printing?usedExtent.columns:0);
  const rowCount=printing?printRows.length:Math.min(EXTRA_LIMIT,Math.max(window.fillRows,(printRows.at(-1)??-1)+1,Math.max(saved.rows,extent.rows)+ROWS_AHEAD));
  const scrollColumns=growColumns?window.x+window.columns:0;
  const colCount=compact?0:printing?printColumns.length:Math.min(EXTRA_LIMIT,Math.max(window.fillColumns,scrollColumns,(printColumns.at(-1)??-1)+1,Math.max(saved.columns,extent.columns)+COLUMNS_AHEAD));
  const reader=extraCellReader(cells,geometry,readBase,formulaReferences);
  const position=active&&extraKey(active.row,active.column,geometry)?active:null;
  const key=position&&extraKey(position.row,position.column,geometry);
  const entry=key?cells[key]:null;
  const value=draft?.value??entry?.value??'';

  function measure(){
    const view=viewport.current,section=body.current;
    if(!view||!section)return;
    const bounds=view.getBoundingClientRect();
    const x=Math.max(0,Math.floor((view.scrollLeft/scale-baseWidth)/WIDTH)-3);
    const sectionTop=section.getBoundingClientRect().top-bounds.top;
    const y=Math.max(0,Math.floor(-sectionTop/scale/rowHeight)-8);
    const columns=Math.ceil(view.clientWidth/scale/WIDTH)+7;
    const rows=Math.ceil(view.clientHeight/scale/rowHeight)+18;
    const fillColumns=fillWidth?Math.max(0,Math.ceil((view.clientWidth/scale-baseWidth)/WIDTH)):0;
    const fillRows=Math.max(0,Math.ceil((view.clientHeight-sectionTop-view.scrollTop)/scale/rowHeight));
    setWindow(previous=>previous.x===x&&previous.y===y&&previous.columns===columns&&previous.rows===rows&&
      previous.fillColumns===fillColumns&&previous.fillRows===fillRows
      ?previous:{x,y,columns,rows,fillColumns,fillRows});
  }
  useLayoutEffect(()=>{
    const view=viewport.current;
    if(!view||printing)return;
    measure();
    view.addEventListener('scroll',measure,{passive:true});
    const resize=new popup.ResizeObserver(measure);
    resize.observe(view);
    return ()=>{view.removeEventListener('scroll',measure);resize.disconnect();};
  },[viewport,popup,scale,baseWidth,rowHeight,geometry.lastRow,printing,fillWidth]);

  function accept(changes){
    if(!editable||!changes.length)return false;
    return onUpdate(updateExtraCells(cells,changes))!==false;
  }
  function record(target,text){
    const cellKey=extraKey(target.row,target.column,geometry);
    if(!cellKey)return false;
    const changed=(cells[cellKey]?.value??'')!==text;
    if(changed&&accept([{key:cellKey,value:text}]))repeated.current={kind:'extraValue',value:text,...target};
    return true;
  }
  function setInput(next){
    draftRef.current=next;
    setDraft(next);
  }
  function commit(){
    const current=draftRef.current;
    if(!current)return;
    setInput(null);
    record(current,completeFormula(current.value));
  }
  function clearFocus(){
    commit();
    pending.current=null;
    setExtent(previous=>previous.rows||previous.columns?{rows:0,columns:0}:previous);
    setActive(null);
    setMulti(null);
    setMultiDraft(null);
    setSelectionMode(null);
    multiDrag.current=null;
  }
  function focus(){
    viewport.current?.focus({preventScroll:true});
  }
  function restoreFocus(){
    (multi?viewport.current:editor.current??viewport.current)?.focus({preventScroll:true});
  }
  function select(target,jump=true,keepFocus=false){
    if(target.column>navigation.lastColumn||!extraKey(target.row,target.column,geometry))return false;
    commit();
    setMulti(null);
    setMultiDraft(null);
    setSelectionMode(null);
    setActive(target);setBaseAnchor(null);setRangeEnd(null);
    focusReady.current=true;
    setExtent(previous=>({rows:Math.max(previous.rows,target.row-geometry.lastRow),columns:Math.max(previous.columns,target.column-geometry.columnCount+1)}));
    if(jump)pending.current=target;
    if(!keepFocus)focus();
    return true;
  }
  useLayoutEffect(()=>{
    const target=pending.current,view=viewport.current;
    if(!target||!view)return;
    pending.current=null;
    if(target.page){
      view.scrollLeft=target.page.left;
      view.scrollTop=target.page.top;
      measure();
      return;
    }
    if(target.home){
      view.scrollTop=0;view.scrollLeft=0;
      measure();
      return;
    }
    const viewRect=view.getBoundingClientRect();
    const table=view.querySelector('.sheet-table,.lw-template');
    const frozenTop=table?worksheetPageViewport(view,table).top:0;
    const gutter=view.querySelector('thead tr > th:first-child');
    const leftInset=(gutter?.getBoundingClientRect().width??0)+12;
    const address=extraAddress(target);
    const cell=view.querySelector('[data-extra-address="'+address+'"],[data-note-address="'+address+'"],[data-worksheet-address="'+address+'"]');
    if(cell){
      const rect=cell.getBoundingClientRect();
      if(rect.right>viewRect.right-20||rect.left<viewRect.left+leftInset)view.scrollLeft+=rect.left-viewRect.left-leftInset;
      if(target.row>=geometry.firstRow||geometry.freeColumns){
        const first=rect.top-viewRect.top+view.scrollTop;
        view.scrollTop=worksheetPageScroll(view.scrollTop,0,first,first+rect.height,view.clientHeight,frozenTop);
      }
    }else{
      if(target.column>=geometry.columnCount)view.scrollLeft=Math.max(0,(baseWidth+(target.column-geometry.columnCount)*WIDTH)*scale-leftInset);
      else{
        const heading=view.querySelector('[data-worksheet-column="'+target.column+'"]')?.getBoundingClientRect();
        if(heading&&(heading.right>viewRect.right-20||heading.left<viewRect.left+leftInset))view.scrollLeft+=heading.left-viewRect.left-leftInset;
      }
      if(target.row>geometry.lastRow&&body.current){
        const bodyTop=body.current.getBoundingClientRect().top-viewRect.top+view.scrollTop;
        const first=bodyTop+(target.row-geometry.lastRow-1)*rowHeight*scale;
        view.scrollTop=Math.max(0,first-frozenTop-12);
      }else if(target.row>=geometry.firstRow){
        if(target.edge)revealBaseRow?.(target.row);
        const base=view.querySelector('[data-note-address="'+excelColumn(visibleColumns[0])+target.row+'"]');
        if(!target.edge&&!multi&&!rangeEnd&&!base&&!target.baseJumped){
          openBase(target.row,visibleColumns[0]);
          pending.current={...target,baseJumped:true};
          setActive(target);
        }
      }
    }
    measure();
  });
  useLayoutEffect(()=>{
    if(!active||position||active.column!==nextRowChoice?.column||active.row>geometry.lastRow)return;
    openBase(active.row,active.column);
  },[active,position,geometry.lastRow,nextRowChoice?.column]);
  useLayoutEffect(()=>{
    if(focusReady.current&&position&&!draft&&editor.current){
      focusReady.current=false;editor.current.focus({preventScroll:true});
    }
  });
  useLayoutEffect(()=>{
    if(draft?.source==='cell')editor.current?.focus({preventScroll:true});
  },[draft?.source]);

  useEffect(()=>{
    if(!(draft||multiDraft)||!onSave)return;
    const save=event=>{
      if(!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s')return;
      const target=event.target;
      if(target!==multiInput.current&&target!==editor.current&&!target.matches?.('.sheet-value'))return;
      event.preventDefault();event.stopPropagation();
      if(multiDraft){
        let applied;
        flushSync(()=>{applied=closeMultiDraft(true);});
        if(applied)saveCurrent.current?.();
      }else{commit();saveCurrent.current?.();}
    };
    popup.addEventListener('keydown',save,true);
    return()=>popup.removeEventListener('keydown',save,true);
  },[draft,multiDraft,popup,onSave,cells]);

  function start(source,initial=entry?.value??'',target=position,textMode=false){
    if(target&&editable&&!hasNextRowChoice(target.row,target.column,cells[extraKey(target.row,target.column,geometry)])){
      const current=draftRef.current;
      setInput({...target,source,value:initial,
        textMode:current?.row===target.row&&current.column===target.column?current.textMode:textMode||source==='bar'});
    }
  }
  function move(dr,dc){
    if(!position)return;
    const target=navigation.step(rangeEnd??position,[dr,dc]);
    if(!select(target))returnToBase(target);
  }
  function returnToBase(target){
    if(target.row<geometry.firstRow){selectHeading(target);return;}
    if(target.row>geometry.lastRow||target.column<0||target.column>=geometry.columnCount)return;
    clearFocus();openBase(target.row,target.column);
  }
  function headingAt(row,column){
    if(row>=geometry.firstRow)return null;
    return headings?.find(cell=>row>=cell.row&&row<=cell.lastRow&&column>=cell.column&&column<=cell.lastColumn);
  }
  function normalizePosition({row,column}){
    const heading=headingAt(row,column);
    if(heading)return {row:heading.row,column:heading.column};
    return {row:baseRowSpan?.(row,column)?.start??row,column:mergeInfo(row,column)?.start??column};
  }
  function stepPosition({row,column},[dr,dc]){
    const heading=headingAt(row,column);
    if(dc){
      const merge=mergeInfo(row,column);
      const edge=heading?(dc>0?heading.lastColumn:heading.column):merge?(dc>0?merge.start+merge.width-1:merge.start):column;
      if(dc>0)column=visibleColumns.find(value=>value>edge)??Math.max(geometry.columnCount,edge+1);
      else column=edge>geometry.columnCount?edge-1:visibleColumns.findLast(value=>value<edge)??edge;
      column=Math.min(navigation.lastColumn,column);
      if(heading&&column>=geometry.columnCount&&!geometry.freeColumns)return {row,column:heading.column};
    }else if(dr){
      if(row<geometry.firstRow){
        const next=(dr>0?heading?.lastRow??row:row)+dr;
        row=next>=geometry.firstRow?visibleRows[0]??geometry.lastRow+1:Math.max(firstSheetRow,next);
        return normalizePosition({row,column});
      }
      if(row>geometry.lastRow){
        row=dr<0&&row===geometry.lastRow+1?(visibleRows.at(-1)??row):row+dr;
      }else{
        const span=baseRowSpan?.(row,column);
        const edge=span?(dr>0?span.end:span.start):row;
        const index=visibleRowIndex.get(edge)??visibleRowIndex.get(row);
        row=(index===undefined
          ?(dr>0?visibleRows.find(value=>value>edge):visibleRows.findLast(value=>value<edge))
          :visibleRows[index+dr])??(dr>0?geometry.lastRow+1:row);
      }
      row=Math.min(navigation.lastRow,row);
    }
    return normalizePosition({row,column});
  }
  const navigation={
    lastRow:geometry.lastRow+EXTRA_LIMIT,lastColumn:geometry.columnCount+(compact?0:EXTRA_LIMIT)-1,
    step:stepPosition,
    occupied:({row,column})=>{
      const heading=headingAt(row,column);
      if(heading)return heading.row===row&&heading.column===column&&heading.label!=='';
      const key=extraKey(row,column,geometry);
      const value=key?cells[key]?.value:(readBaseInput?.(row,column)??reader(row,column));
      return value!==undefined&&value!==null&&value!=='';
    }
  };
  const editedCell=draft??multiDraft;
  useFormulaPicking(viewport,popup,editedCell&&extraAddress(editedCell),editedCell?.value,value=>{
    if(draft)setInput({...draft,value});
    else if(multiDraft)setMultiDraft({...multiDraft,value});
  },navigation,editedCell?.textMode);
  const anchor=baseAnchor??position;
  let left=Math.min(anchor?.column,rangeEnd?.column??anchor?.column);
  let right=Math.max(anchor?.column,rangeEnd?.column??anchor?.column);
  let top=Math.min(anchor?.row,rangeEnd?.row??anchor?.row);
  let bottom=Math.max(anchor?.row,rangeEnd?.row??anchor?.row);
  if(position)[top,bottom,left,right]=expandArea([top,bottom,left,right]);
  function expandArea([firstRow,lastRow,firstColumn,lastColumn]){
    let previousLeft,previousRight;
    do{
      previousLeft=firstColumn;
      previousRight=lastColumn;
      for(let row=Math.max(firstRow,geometry.lastRow+1);row<=lastRow;row++){
        const first=mergeInfo(row,firstColumn),last=mergeInfo(row,lastColumn);
        if(first)firstColumn=first.start;
        if(last)lastColumn=last.start+last.width-1;
      }
    }while(firstColumn!==previousLeft||lastColumn!==previousRight);
    const area=[firstRow,lastRow,firstColumn,lastColumn];
    return expandBaseBounds?.(area)??area;
  }
  function mergeInfo(row,column){
    if(row<=geometry.lastRow||column>=geometry.columnCount)return null;
    for(const c of visibleColumns){
      if(c>column)break;
      const span=cells[extraKey(row,c,geometry)]?.format?.mergeWidth;
      if(span>1&&column<c+span)return {start:c,width:span};
    }
    return null;
  }
  const merged=position&&mergeInfo(position.row,position.column);
  const canMerge=editable&&!multi&&position&&top===bottom&&top>geometry.lastRow&&right<geometry.columnCount&&
    (merged||right>left&&Array.from({length:right-left+1},(_,i)=>left+i).every(c=>
      visibleColumns.includes(c)&&!mergeInfo(top,c)&&(c===left||!cells[extraKey(top,c,geometry)]?.value)));
  const bounds=position?[top,bottom,left,right]:null;
  function pointAtPointer(event){
    const td=event.target.closest?.('td[data-extra-address],td[data-note-address]');
    return td?parseInsertAddress(td.dataset.extraAddress||td.dataset.noteAddress):null;
  }
  function primaryArea(getPrimaryBounds){
    return bounds??getPrimaryBounds?.()??null;
  }
  const firstPoint=([row,,column])=>({row,column});
  function selectHeading(target,home=false){
    const point=normalizePosition(target);
    if(!headingAt(point.row,point.column))return false;
    clearFocus();
    setMulti({areas:[worksheetArea(point)],target:point,base:[],start:point,end:point});
    pending.current={...point,edge:true,home};
    focus();
    return true;
  }
  function headerArea(axis,first,last=first){
    const low=Math.min(first,last),high=Math.max(first,last);
    return axis==='rows'
      ?[low,high,visibleColumns[0]??0,Math.max(geometry.columnCount+colCount-1,0)]
      :[visibleRows[0]??geometry.firstRow,Math.max(visibleRows.at(-1)??geometry.lastRow,geometry.lastRow+rowCount),low,high];
  }
  function expandHeaderAreas(areas,axis){
    if(!axis)return areas;
    const side=axis==='rows'?0:2;
    return areas.map(area=>headerArea(axis,area[side],area[side+1]));
  }
  const pickedAreas=multi?expandHeaderAreas(multi.areas,multi.axis):null;
  function pickedHeader(axis,index){
    const side=axis==='rows'?0:2;
    return Boolean(pickedAreas?.some(area=>index>=area[side]&&index<=area[side+1]));
  }
  function setHeaderSelection(axis,areas,index,anchor,earlier,point){
    const row=axis==='rows'?index:point?.row??visibleRows[0]??geometry.firstRow;
    const column=axis==='columns'?index:point?.column??visibleColumns[0]??0;
    const cursor={row,column},target=normalizePosition(cursor);
    setActive(null);setBaseAnchor(null);setRangeEnd(null);
    setMulti({areas,target,base:earlier,start:target,end:target,axis,headerAnchor:anchor,headerPoint:cursor});
    setSelectionMode(null);
    focus();
  }
  function pickHeader(event,axis,index){
    if(draftRef.current||multiDraft||printing||event.target?.closest?.('.lw-size-handle'))return false;
    const previous=multi?.axis===axis?multi:null;
    const extend=event.shiftKey&&previous;
    const add=!extend&&(event.ctrlKey||event.metaKey)&&previous;
    const earlier=extend?expandHeaderAreas(previous.base,axis):add?pickedAreas:[];
    const anchor=extend?previous.headerAnchor:index;
    const area=headerArea(axis,anchor,index);
    const remove=add&&pickedHeader(axis,index);
    const changed=changeWorksheetAreas(earlier,area,remove);
    if(!changed.length)return true;
    const side=axis==='rows'?0:2;
    const cursor=remove?changed.at(-1)[side]:index;
    setHeaderSelection(axis,changed,cursor,remove?cursor:anchor,remove?changed.slice(0,-1):earlier);
    return true;
  }
  function pickHeaderFromKey(event,getPrimaryBounds,getActiveAddress){
    const command=event.ctrlKey||event.metaKey;
    if(event.code!=='Space'||event.altKey||command===event.shiftKey||draftRef.current||multiDraft||printing)return false;
    const axis=command?'columns':'rows',side=command?2:0;
    const primary=primaryArea(getPrimaryBounds);
    const point=multi?.headerPoint??multi?.target??position??parseInsertAddress(getActiveAddress?.()??'')
      ??(primary?firstPoint(primary):{row:visibleRows[0]??geometry.lastRow+1,column:visibleColumns[0]??0});
    const ranges=pickedAreas??(primary?[primary]:[worksheetArea(point)]);
    const areas=ranges.reduce((selected,area)=>changeWorksheetAreas(selected,headerArea(axis,area[side],area[side+1])),[]);
    const index=command?point.column:point.row;
    event.preventDefault();
    setHeaderSelection(axis,areas,index,index,areas.slice(0,-1),point);
    return true;
  }
  function updateMulti(drag,end){
    const closest=normalizePosition(end),area=expandArea(worksheetArea(drag.start,closest));
    const changed=changeWorksheetAreas(drag.before,area,drag.remove);
    const areas=changed.length?changed:drag.before;
    const target=drag.remove&&areas.length?firstPoint(areas.at(-1)):drag.start;
    setMulti({areas,target,base:drag.before,start:drag.start,end:closest,remove:drag.remove});
    setExtent(prev=>closest.row-geometry.lastRow>prev.rows||closest.column-geometry.columnCount+1>prev.columns
      ?{rows:Math.max(prev.rows,closest.row-geometry.lastRow),columns:Math.max(prev.columns,closest.column-geometry.columnCount+1)}
      :prev);
  }
  function multiPointerDown(event,getPrimaryBounds){
    const command=event.ctrlKey||event.metaKey;
    if(!onClearRanges||event.button!==0||draftRef.current||multiDraft||viewport.current?.dataset.filling||
      (!command&&selectionMode===null&&!(multi&&event.shiftKey)))return false;
    const point=pointAtPointer(event);
    if(!point)return false;
    event.preventDefault();event.stopPropagation();
    const target=normalizePosition(point),primary=primaryArea(getPrimaryBounds);
    const extend=!command&&selectionMode!=='add'&&(selectionMode==='extend'||event.shiftKey);
    const before=extend?(multi?.base??[]):(pickedAreas??(primary?[primary]:[]));
    const start=extend?(multi?.start??(primary?firstPoint(primary):target)):target;
    const remove=command&&before.some(area=>inWorksheetArea(area,target));
    const drag={before,start,remove};
    multiDrag.current=drag;
    updateMulti(drag,target);
    setSelectionMode(null);
    focus();
    return true;
  }
  useEffect(()=>{
    const end=()=>{multiDrag.current=null;};
    popup.addEventListener('mouseup',end,true);
    popup.addEventListener('blur',end);
    return ()=>{popup.removeEventListener('mouseup',end,true);popup.removeEventListener('blur',end);};
  },[popup]);
  const multiAreaAt=(address,lastRow)=>{
    const point=typeof address==='string'?parseInsertAddress(address):address;
    return point?pickedAreas?.find(area=>inWorksheetArea(area,point)||lastRow!=null&&
      area[1]>=point.row&&area[0]<=lastRow&&point.column>=area[2]&&point.column<=area[3]):undefined;
  };
  function headingProps(cell){
    const active=multi?.target;
    const selected=pickedAreas?.some(([top,bottom,left,right])=>
      cell.row<=bottom&&cell.lastRow>=top&&cell.column<=right&&cell.lastColumn>=left);
    return {
      'data-worksheet-address':extraAddress(cell),
      'data-worksheet-heading-selected':selected||undefined,
      'data-worksheet-heading-active':active?.row===cell.row&&active.column===cell.column||undefined,
    };
  }
  function visitPickedExtraValues(visit){
    selectedExtraChanges((_,row,column)=>{visit(reader(row,column));return null;},pickedAreas??[]);
  }
  function fillExtras(source,target,alternate){
    const changes=[];
    eachFillCell(source,target,{
      alternate,read:(r,c)=>cells[extraKey(r,c,geometry)]?.value??'',
      shift:(v,r,c,nr,nc)=>typeof v==='string'&&v.startsWith('=')?shiftExpression(v,nr-r,nc-c):v,
      visit:(r,c,v)=>{
        const key=extraKey(r,c,geometry);
        if(key&&!mergeInfo(r,c))changes.push({key,value:String(v)});
      }
    });
    accept(changes);
  }
  const fill=useWorkbookFill({popup,viewport,source:multi?null:bounds,cellSelector:'td[data-extra-address]',onFill:fillExtras,
    onAutoFill:(source,alternate)=>{
      const end=adjacentFillEnd(source,geometry.lastRow+rowCount+1,geometry.columnCount+colCount,reader);
      if(end>source[1])fillExtras(source,[source[0],end,source[2],source[3]],alternate);
    }});
  function toggleMerge(){
    if(!canMerge)return;
    const column=merged?merged.start:left,target={row:top,column},k=extraKey(top,column,geometry);
    const format={...cells[k]?.format};
    if(merged)delete format.mergeWidth;else format.mergeWidth=right-left+1;
    accept([{key:k,format}]);select(target,false);
  }
  function selectedExtraChanges(visit,areas=bounds?[bounds]:[]){
    const changes=[];
    for(const [top,bottom,left,right] of areas)for(let r=top;r<=bottom;r++){
      for(let c=left;c<=right;c++){
        const owner=mergeInfo(r,c);
        if(owner&&owner.start!==c)continue;
        const key=extraKey(r,c,geometry);
        if(!key)continue;
        const change=visit(cells[key],r,c,owner?.width??1,[top,bottom,left,right]);
        if(change)changes.push({key,...change});
      }
    }
    return changes;
  }
  const includesBase=top<=geometry.lastRow&&left<geometry.columnCount;
  function format(patch){
    if(!editable||!(multi||position)||draft)return;
    const changes=selectedExtraChanges((cell,row,column,span,[top,bottom,left,right])=>({
      format:{...cell?.format,...resolveFormatPatch(patch,{
        top:row===top,bottom:row===bottom,left:column===left,right:column+span-1>=right
      })},
    }),pickedAreas??undefined);
    const applied=multi
      ?onFormatRanges(pickedAreas,patch,updateExtraCells(cells,changes))
      :includesBase
      ?onFormatRange(bounds,patch,updateExtraCells(cells,changes))
      :accept(changes);
    if(applied){repeated.current={kind:'format',patch};restoreFocus();}
  }
  function rawAt(row,column){
    const heading=headingAt(row,column);
    if(heading)return heading.row===row&&heading.column===column?heading.label:'';
    const key=extraKey(row,column,geometry);
    return key?cells[key]?.value??'':readBaseInput?.(row,column)??readBase?.(row,column)??'';
  }
  function canWriteAt(row,column){
    const key=extraKey(row,column,geometry);
    return editable&&(key?!hasNextRowChoice(row,column,cells[key]):Boolean(canEditBase?.(row,column)));
  }
  function fillSelection(direction,getPrimaryBounds){
    if(!editable||draftRef.current||multiDraft)return;
    try{
      const primary=primaryArea(getPrimaryBounds);
      const areas=pickedAreas??(primary?[primary]:[]);
      if(areas.length>1)throw Error(multiActionError);
      if(!areas.length)return;
      const [top,bottom,left,right]=areas[0];
      const rows=visibleRows.filter(row=>row>=top&&row<=bottom);
      const columns=visibleColumns.filter(column=>column>=left&&column<=right);
      for(let row=Math.max(top,geometry.lastRow+1);row<=bottom;row++)rows.push(row);
      for(let column=Math.max(left,geometry.columnCount);column<=right;column++)columns.push(column);
      if(!rows.length||!columns.length)return;
      if(rows.length*columns.length>100_000)throw Error('한 번에 채울 수 있는 셀 수를 초과했습니다.');
      const down=direction==='down';
      const single=down?columns.every(column=>normalizePosition({row:rows[0],column}).row===
        normalizePosition({row:rows.at(-1),column}).row):
        rows.every(row=>normalizePosition({row,column:columns[0]}).column===
          normalizePosition({row,column:columns.at(-1)}).column);
      const addressAt=(r,c)=>({row:rows[r],column:columns[c]});
      const block=rows.map((row,r)=>columns.map((column,c)=>{
        const point=normalizePosition({row,column});
        if(row!==point.row||column!==point.column||(!single&&(down?r:c)===0)||!canWriteAt(row,column))return {};
        const source=single?navigation.step(point,down?[-1,0]:[0,-1]):
          normalizePosition({row:down?rows[0]:row,column:down?column:columns[0]});
        if(source.row<geometry.firstRow||source.row===row&&source.column===column)return {};
        const raw=rawAt(source.row,source.column);
        const value=isWorksheetFormula(raw)?shiftExpression(raw,row-source.row,column-source.column):raw;
        return {value,format:copyFormat(formatAt(source))};
      }));
      writePasteBlock(block,addressAt);
    }catch(error){onPasteError?.(error.message);}
    restoreFocus();
  }
  function autoSum(){
    if(!editable||draft)return;
    const single=top===bottom;
    const row=bottom;
    const changes=selectedExtraChanges((_,r,column)=>{
      if(r!==row||rawAt(row,column)!=='')return;
      let first=single?row:top;
      if(single)while(first>geometry.firstRow&&typeof reader(first-1,column)==='number')first--;
      if(first===row||!Array.from({length:row-first},(_,i)=>reader(first+i,column)).some(value=>typeof value==='number'))return;
      const letter=excelColumn(column);
      return {value:'=SUM('+letter+first+':'+letter+(row-1)+')'};
    });
    accept(changes);restoreFocus();
  }
  function clear(){
    if(!editable||!(position||multi))return;
    const changes=selectedExtraChanges(cell=>cell?.value?{value:''}:null,pickedAreas??undefined);
    const next=changes.length?updateExtraCells(cells,changes):cells;
    const applied=multi
      ?onClearRanges(pickedAreas,next)
      :includesBase
      ?onClearRange([top,bottom,left,right],next)
      :changes.length&&onUpdate(next)!==false;
    if(applied){repeated.current={kind:'clear'};restoreFocus();}
  }
  function openMenu(event){
    event.preventDefault();
    setPasteOptions({x:event.clientX,y:event.clientY});
  }
  const openPasteOptions=()=>setPasteOptions(true);
  const openFormat=()=>setShowFormat(true);
  function extendClick(event,getBaseAnchor){
    if(event.button!==0||!event.shiftKey)return false;
    return extendSelection(event,getBaseAnchor);
  }
  function extendDrag(event,getBaseAnchor){
    if(event.buttons!==1||viewport.current?.dataset.filling)return false;
    if(multiDrag.current){
      const target=pointAtPointer(event);
      if(!target)return false;
      event.preventDefault();event.stopPropagation();
      updateMulti(multiDrag.current,target);
      return true;
    }
    return extendSelection(event,getBaseAnchor);
  }
  function extendSelection(event,getBaseAnchor){
    if(draftRef.current)return false;
    const td=event.target.closest?.('td[data-extra-address],td[data-note-address]');
    if(!td||(!position&&!td.dataset.extraAddress))return;
    const target=parseInsertAddress(td.dataset.extraAddress||td.dataset.noteAddress);
    const start=position?anchor:parseInsertAddress(getBaseAnchor());
    if(!target||!start)return;
    event.preventDefault();event.stopPropagation();
    if(!position){
      select(target,false);
      setBaseAnchor(start);
    }
    setRangeEnd(target);
    return true;
  }
  function crossBoundary(event,address,start=address,selectBase){
    const command=event.ctrlKey||event.metaKey;
    if((!event.shiftKey&&!command)||event.altKey)return false;
    const step=ARROW_STEPS[event.key];
    const from=parseInsertAddress(address);
    if(!step||!from)return false;
    const target=arrowDestination(from,step,navigation,command);
    if(select(target)){
      if(event.shiftKey){setBaseAnchor(parseInsertAddress(start)??from);setRangeEnd(target);}
    }else if(!selectBase?.(target))return false;
    event.preventDefault();return true;
  }
  function nextInSelection(areas,point,{across,direction}){
    return nextWorksheetAreaCell(areas,point,across,direction,({row,column})=>{
      if(column<geometry.columnCount&&!visibleColumns.includes(column))return false;
      if(row<geometry.firstRow&&!headingAt(row,column)&&!extraKey(row,column,geometry))return false;
      if(row>=geometry.firstRow&&row<=geometry.lastRow&&(!visibleRowIndex.has(row)||sectionRows?.has(row)))return false;
      const owner=normalizePosition({row,column});
      return owner.row===row&&owner.column===column;
    });
  }
  function advanceSelection(selection,areas,key){
    const target=nextInSelection(areas,selection.target,key);
    setMulti({...selection,target});
    pending.current=target;
    focus();
  }
  function activateSelectedRange(event,getPrimaryBounds,getAnchorAddress){
    if(multi||draftRef.current||multiDraft||printing||!onClearRanges)return false;
    const key=worksheetTraversalKey(event);
    const edit=!event.ctrlKey&&!event.metaKey&&!event.altKey&&
      (event.key==='F2'&&!event.shiftKey||event.key.length===1);
    if(!key&&!edit)return false;
    const primary=primaryArea(getPrimaryBounds);
    if(!primary||primary[0]===primary[1]&&primary[2]===primary[3])return false;
    const area=expandArea(primary);
    const start=normalizePosition(baseAnchor??position??parseInsertAddress(getAnchorAddress?.()||'')??firstPoint(area));
    const selection={areas:[area],target:start,base:[],start,end:{
      row:start.row===area[0]?area[1]:area[0],column:start.column===area[2]?area[3]:area[2],
    }};
    const next=nextInSelection([area],start,key??{across:true,direction:1});
    if(next.row===start.row&&next.column===start.column)return false;
    if(edit&&(extraKey(start.row,start.column,geometry)?!editable:!canEditBase?.(start.row,start.column)))return false;
    event.preventDefault();
    setActive(null);setBaseAnchor(null);setRangeEnd(null);setSelectionMode(null);
    if(key){advanceSelection(selection,[area],key);return true;}
    const value=event.key==='F2'?rawAt(start.row,start.column):event.key;
    setMulti(selection);
    pending.current=start;
    multiCommitting.current=false;
    setMultiDraft({...start,value:String(value),textMode:event.key==='F2'});
    return true;
  }
  function multiKey(event,getPrimaryBounds){
    if(!onClearRanges||event.nativeEvent?.isComposing||event.keyCode===229||draftRef.current||multiDraft)return false;
    const command=event.ctrlKey||event.metaKey,key=event.key.toLowerCase();
    if(event.key==='F8'&&!command&&!event.altKey){
      event.preventDefault();
      const requested=event.shiftKey?'add':'extend';
      if(selectionMode!==requested&&requested==='add'&&multi){
        setMulti({...multi,base:pickedAreas,keyboardAdd:false});
      }
      setSelectionMode(selectionMode===requested?null:requested);
      return true;
    }
    const delta=ARROW_STEPS[event.key];
    if(delta&&selectionMode){
      const primary=primaryArea(getPrimaryBounds),point=multi?.end??(primary?firstPoint(primary):null);
      if(!point)return false;
      event.preventDefault();
      const target=arrowDestination(point,delta,navigation,command);
      if(selectionMode==='extend'||event.shiftKey){
        updateMulti({before:multi?.base??[],start:multi?.start??firstPoint(primary),remove:false},target);
      }else{
        // In add mode the earlier ranges stay selected while the next active cell moves.
        const base=multi?.keyboardAdd?multi.base:pickedAreas??[primary];
        const areas=changeWorksheetAreas(base,expandArea(worksheetArea(target)));
        setMulti({areas,target,base,start:target,end:target,remove:false,keyboardAdd:true});
      }
      pending.current=target;
      focus();
      return true;
    }
    if(!multi)return false;
    if(command&&['z','y','s'].includes(key))return false;
    if(command&&key==='c')return true;
    if(command&&key==='x'){
      event.preventDefault();cutSelection();return true;
    }
    if(command&&key==='v'){
      if(event.altKey){event.preventDefault();setPasteOptions(true);}
      return true;
    }
    const shortcutFormat=worksheetFormatShortcut(event,formatAt(multi.target));
    if(shortcutFormat){event.preventDefault();format(shortcutFormat);return true;}
    if(command&&!event.altKey&&!event.shiftKey&&key==='a')return false;
    if(event.key==='Delete'||event.key==='Backspace'){
      event.preventDefault();clear();return true;
    }
    if(event.key==='Escape'){
      event.preventDefault();setSelectionMode(null);focus();return true;
    }
    if(isWorksheetMenuKey(event)){
      event.preventDefault();
      if(event.repeat)return true;
      const address=extraAddress(multi.target);
      const cell=viewport.current?.querySelector('[data-extra-address="'+address+'"],[data-note-address="'+address+'"]');
      const rect=(cell??viewport.current).getBoundingClientRect();
      setPasteOptions({x:rect.left,y:rect.bottom});return true;
    }
    if(delta){
      event.preventDefault();
      const target=arrowDestination(event.shiftKey?multi.end:multi.target,delta,navigation,command);
      if(event.shiftKey){
        if(multi.axis==='rows'&&delta[0]||multi.axis==='columns'&&delta[1]){
          const index=multi.axis==='rows'?target.row:target.column;
          pickHeader(event,multi.axis,index);
        }else updateMulti({before:multi.base,start:multi.start,remove:false},target);
        pending.current=target;
        setExtent(prev=>({rows:Math.max(prev.rows,target.row-geometry.lastRow),columns:Math.max(prev.columns,target.column-geometry.columnCount+1)}));
      }else if(!select(target))returnToBase(target);
      return true;
    }
    const traversal=worksheetTraversalKey(event);
    if(traversal){
      event.preventDefault();
      advanceSelection(multi,pickedAreas,traversal);
      return true;
    }
    if(event.key==='F2'||!command&&!event.altKey&&event.key.length===1){
      const target=multi.target;
      if(multiEditable){
        const value=event.key==='F2'?rawAt(target.row,target.column):event.key;
        multiCommitting.current=false;
        setMultiDraft({...target,value:String(value),textMode:event.key==='F2'});
      }
      event.preventDefault();
      return true;
    }
    if(command&&!event.altKey&&event.key==='1'){
      event.preventDefault();setShowFormat(true);return true;
    }
    return true;
  }
  function handlePageMove(event,getActiveAddress,getAnchorAddress){
    const key=worksheetPageKey(event);
    if(!key||draftRef.current||multiDraft||printing)return false;
    const view=viewport.current,table=view?.querySelector('.sheet-table,.lw-template');
    if(!table)return false;
    const {horizontal,direction}=key;
    const currentAddress=parseInsertAddress(getActiveAddress?.()||'');
    const firstRow=visibleRows[0]??geometry.lastRow+1;
    const from=(event.shiftKey?(multi?.end??rangeEnd):multi?.target)??position??currentAddress??
      {row:firstRow,column:visibleColumns[0]??0};
    const metrics=worksheetPageViewport(view,table);
    let offsets=horizontal?pageColumnOffsets:pageRowOffsets;
    let indices=horizontal?visibleColumns:visibleRows;
    const bodyTop=table.tBodies[0].getBoundingClientRect().top;
    let rowOrigin=bodyTop;
    if(!horizontal&&!metrics.top){
      // The title and column labels scroll with the rows when the pane is unfrozen.
      const headerRows=Array.from(table.tHead.rows).flatMap(row=>{
        const cell=row.querySelector('[data-worksheet-address]');
        const address=parseInsertAddress(cell?.dataset.worksheetAddress??'');
        return address?[{row:address.row,top:row.getBoundingClientRect().top}]:[];
      });
      if(headerRows.length){
        rowOrigin=headerRows[0].top;
        const lead=(bodyTop-rowOrigin)/scale;
        offsets=[...headerRows.map(({top})=>(top-rowOrigin)/scale),...offsets.map(offset=>offset+lead)];
        indices=[...headerRows.map(({row})=>row),...indices];
      }
    }
    const extraCount=horizontal&&compact?0:EXTRA_LIMIT,extraSize=horizontal?WIDTH:rowHeight;
    const result=worksheetPageDestination(horizontal?from.column:from.row,
      (horizontal?metrics.width:metrics.height)/scale,direction,{
        indices,offsets,extraSize,extraCount,
        extraFirst:horizontal?geometry.columnCount:geometry.lastRow+1,
        skip:index=>{
          const span=horizontal?mergeInfo(from.row,index):baseRowSpan?.(index,from.column);
          return Boolean(span&&span.start!==index||!horizontal&&sectionRows?.has(index));
        },
      });
    if(!result)return false;
    event.preventDefault();

    const destination=horizontal?{row:from.row,column:result.index}:{row:result.index,column:from.column};
    const heading=headingAt(destination.row,destination.column);
    if(horizontal&&destination.row<geometry.firstRow&&(!heading||heading.column===from.column&&result.index!==from.column)){
      destination.row=firstRow;
    }
    const target=normalizePosition(destination);
    const span=horizontal?mergeInfo(target.row,target.column):baseRowSpan?.(target.row,target.column);
    const spanEnd=span?(horizontal?indices.findLastIndex(index=>index<=span.start+span.width-1):indices.indexOf(span.end)):-1;
    const lastOffset=spanEnd>=0?offsets[spanEnd+1]:result.end;
    const bounds=view.getBoundingClientRect();
    const {scrollLeft,scrollTop,clientWidth,clientHeight}=view;
    const origin=horizontal
      ?table.getBoundingClientRect().left-bounds.left+scrollLeft+(baseWidth-offsets.at(-1))*scale
      :rowOrigin-bounds.top+scrollTop;
    const size=horizontal?clientWidth:clientHeight;
    const wanted=worksheetPageScroll(horizontal?scrollLeft:scrollTop,result.delta*scale,
      origin+result.offset*scale,origin+lastOffset*scale,size,horizontal?metrics.left:metrics.top);

    if(event.shiftKey){
      const start=multi?.start??baseAnchor??position??parseInsertAddress(getAnchorAddress?.()||'')??from;
      updateMulti({before:multi?.axis?[]:multi?.base??[],start,remove:false},target);
      focus();
    }else if(!selectHeading(target)&&!select(target,false))returnToBase(target);

    // Render enough empty cells for the remainder of the next viewport.
    const needed=Math.min(extraCount,Math.ceil(((wanted+size-origin)/scale-offsets.at(-1))/extraSize));
    setExtent(previous=>({
      rows:Math.max(previous.rows,extent.rows,horizontal?0:needed-ROWS_AHEAD),
      columns:Math.max(previous.columns,extent.columns,horizontal?needed-COLUMNS_AHEAD:0),
    }));
    pending.current={page:{left:horizontal?wanted:scrollLeft,top:horizontal?scrollTop:wanted}};
    return true;
  }
  function handleSheetEdge(event,getActiveAddress,getAnchorAddress){
    const command=event.ctrlKey||event.metaKey;
    if(event.altKey||draftRef.current||multiDraft||printing||
      (event.key!=='Home'&&!(command&&event.key==='End')))return false;
    const firstColumn=visibleColumns[0]??0,lastColumn=visibleColumns.at(-1)??firstColumn;
    const home=event.key==='Home',origin=home&&command;
    const from=(event.shiftKey?multi?.end??rangeEnd:multi?.target)??position??parseInsertAddress(getActiveAddress?.()||'');
    const destination=home?{row:origin?firstSheetRow:from?.row??visibleRows[0]??geometry.firstRow,column:firstColumn}:worksheetLastCell(
      {row:lastBaseRow,column:lastColumn},cells,geometry,visibleRows,lastColumn,
    );
    destination.column=Math.min(destination.column,navigation.lastColumn);
    const target=normalizePosition(destination);
    event.preventDefault();
    if(event.shiftKey){
      const start=multi?.start??baseAnchor??position??parseInsertAddress(getAnchorAddress?.()||getActiveAddress?.()||'')??target;
      updateMulti({before:multi?.axis?[]:multi?.base??[],start,remove:false},target);
      pending.current={...target,edge:true,home:origin};
      focus();
    }else if(!selectHeading(target,origin)&&!select({...target,edge:true,home:origin})){
      returnToBase(target);
    }
    return true;
  }
  function handleKey(event,getPrimaryBounds,getActiveAddress,getAnchorAddress){
    if(event.nativeEvent?.isComposing||event.keyCode===229)return false;
    const command=event.ctrlKey||event.metaKey;
    const key=event.key.toLowerCase();
    if(!draftRef.current&&!multiDraft&&!event.altKey&&!event.shiftKey){
      if(event.key==='F5'||command&&['f','g','h'].includes(key)){
        event.preventDefault();
        openSheetDialog(event.key==='F5'||key==='g'?'go':key==='h'&&editable?'replace':'find',getActiveAddress);
        return true;
      }
      if(command&&(key==='d'||key==='r')){
        event.preventDefault();fillSelection(key==='d'?'down':'right',getPrimaryBounds);return true;
      }
    }
    if(handlePageMove(event,getActiveAddress,getAnchorAddress)||
      handleSheetEdge(event,getActiveAddress,getAnchorAddress)||
      pickHeaderFromKey(event,getPrimaryBounds,getActiveAddress)||
      activateSelectedRange(event,getPrimaryBounds,getAnchorAddress))return true;
    if(editable&&(position||multi)&&!draftRef.current&&!multiDraft&&pasteShortcut(event,openPasteOptions))return true;
    if(multiKey(event,getPrimaryBounds))return true;
    if(!position)return false;
    const shortcutFormat=worksheetFormatShortcut(event,entry?.format);
    if(shortcutFormat&&editable){event.preventDefault();format(shortcutFormat);return true;}
    if(command&&event.key==='1'&&!event.altKey&&!event.shiftKey){event.preventDefault();if(editable)setShowFormat(true);return true;}
    if(command&&['z','y'].includes(event.key.toLowerCase()))return false;
    if(command&&['c','v','s'].includes(event.key.toLowerCase()))return true;
    if(isWorksheetMenuKey(event)){
      event.preventDefault();
      if(event.repeat)return true;
      const rect=editor.current?.closest('td')?.getBoundingClientRect()??viewport.current.getBoundingClientRect();
      setPasteOptions({x:rect.left,y:rect.bottom});return true;
    }
    if(event.key==='F4'){
      event.preventDefault();
      const previous=repeated.current;
      if(previous?.kind==='format')format(previous.patch);
      if(previous?.kind==='clear')clear();
      if(['value','extraValue'].includes(previous?.kind)){
        const text=String(previous.value);
        const next=text.startsWith('=')?shiftExpression(text,position.row-previous.row,position.column-previous.column):text;
        record(position,next);
      }
      return true;
    }
    const delta=ARROW_STEPS[event.key];
    if(delta&&(command||event.shiftKey)){
      event.preventDefault();
      const from=rangeEnd??position;
      const target=arrowDestination(from,delta,navigation,command);
      if(event.shiftKey){
        setRangeEnd(target);
        setExtent(prev=>({rows:Math.max(prev.rows,target.row-geometry.lastRow),columns:Math.max(prev.columns,target.column-geometry.columnCount+1)}));
        pending.current=target;
      }else if(!select(target))returnToBase(target);
      return true;
    }
    const step=delta??{Tab:[0,event.shiftKey?-1:1],Enter:[event.shiftKey?-1:1,0]}[event.key];
    if(step){event.preventDefault();move(...step);return true;}
    if(event.key==='Escape'){event.preventDefault();setInput(null);select(position,false);return true;}
    if(event.key==='F2'){event.preventDefault();start('cell',undefined,position,true);return true;}
    if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();clear();return true;}
    if(editable&&event.key.length===1&&!command&&!event.altKey&&!event.target.classList.contains('lw-extra-ime-ready')){event.preventDefault();start('cell',event.key);}
    return true;
  }
  function formatAt({row,column}){
    return cells[extraKey(row,column,geometry)]?.format??readBaseFormat?.(row,column)??{};
  }
  function openSheetDialog(mode,getActiveAddress){
    if(mode!=='go'&&searchSheet&&search){search.open(mode);return;}
    setSheetDialog({mode,selection:mode==='go'?undefined:findSelection(),
      address:current?extraAddress(current):getActiveAddress?.()??''});
  }
  function closeSheetDialog(){
    setSheetDialog(null);
    restoreFocus();
  }
  function jumpToPoint(point){
    const target=normalizePosition(point);
    if(selectHeading(target,target.row===firstSheetRow)||select(target))return true;
    if(target.row<geometry.firstRow||target.row>geometry.lastRow||target.column>=geometry.columnCount)return false;
    return openBase(target.row,target.column)!==false;
  }
  function jumpToRange(value){
    const parts=value.replaceAll('$','').split(':').map(part=>parseInsertAddress(part.trim()));
    if(!parts[0]||parts.length>2||parts.some(point=>!point||point.row>navigation.lastRow||point.column>navigation.lastColumn))return false;
    const [first,last]=parts.map(normalizePosition);
    if(!last||first.row===last.row&&first.column===last.column)return jumpToPoint(first);
    clearFocus();
    const area=expandArea(worksheetArea(first,last));
    setMulti({areas:[area],target:first,base:[],start:first,end:last});
    setExtent({rows:Math.max(0,area[1]-geometry.lastRow),columns:Math.max(0,area[3]-geometry.columnCount+1)});
    pending.current=first;
    focus();
    return true;
  }
  function findCells(options){
    const matcher=worksheetSearchMatcher(options),matches=[];
    function search(row,column,heading){
      const point=normalizePosition({row,column});
      if(point.row!==row||point.column!==column)return;
      if(options.areas&&!options.areas.some(area=>inWorksheetArea(area,point)))return;
      const raw=heading??rawAt(row,column);
      const base=row<=geometry.lastRow&&column<geometry.columnCount;
      const format=formatAt(point);
      const displayed=heading??(base?displayBaseValue?.(row,column):undefined);
      const value=displayed??formatCell(reader(row,column),format,false);
      if(matchesWorksheetSearchCell(matcher,options.source,value,raw,format.note)){
        const text=String(options.source==='notes'?format.note:value??raw??'');
        matches.push({...point,text,raw,editable:heading===undefined&&canWriteAt(row,column)&&matcher.test(String(raw??''))});
      }
    }
    for(const cell of headings??[])if(cell.label)search(cell.row,cell.column,cell.label);
    for(const row of visibleRows)if(!sectionRows?.has(row))for(const column of visibleColumns)search(row,column);
    for(const {row,column,entry} of worksheetExtraEntries(cells,geometry)){
      if((entry.value||options.source==='notes'&&entry.format?.note)&&
        (row>geometry.lastRow||visibleRowIndex.has(row)))search(row,column);
    }
    return matches;
  }
  function replaceCells(targets,options,replacement){
    const matcher=worksheetSearchMatcher(options);
    const edits=new Map(),extraChanges=[];
    let top=Infinity,bottom=0,left=Infinity,right=0;
    for(const {row,column,raw} of targets){
      const value=matcher.replace(String(raw??''),replacement);
      if(value===String(raw??''))continue;
      const key=extraKey(row,column,geometry);
      if(key)extraChanges.push({key,value});
      else{
        edits.set(extraAddress({row,column}),{value});
        top=Math.min(top,row);bottom=Math.max(bottom,row);
        left=Math.min(left,column);right=Math.max(right,column);
      }
    }
    if(!edits.size&&!extraChanges.length)return 0;
    const next=extraChanges.length?updateExtraCells(cells,extraChanges):cells;
    const applied=edits.size?onWriteRanges([{bounds:[top,bottom,left,right],
      read:(row,column)=>edits.get(extraAddress({row,column}))??{}}],next):onUpdate(next);
    return applied===false?false:edits.size+extraChanges.length;
  }
  const multiActionError='다중 선택 범위에서 이 작업을 할 수 없습니다.';
  function copy(event){
    if(!(position||multi)||draft)return false;
    event.preventDefault();
    try{
      const copyAreas=multi?.axis?pickedAreas.map(([top,bottom,left,right])=>multi.axis==='rows'
        ?[top,bottom,left,Math.min(right,Math.max(visibleColumns.at(-1)??left,usedExtent.columns?geometry.columnCount+usedExtent.columns-1:left))]
        :[top,Math.min(bottom,Math.max(top,...visibleRows,usedExtent.rows?geometry.lastRow+usedExtent.rows:top)),left,right])
        :pickedAreas??[bounds];
      const packed=packWorksheetAreas(copyAreas);
      if(!packed)throw Error(multiActionError);
      const selectedRows=multi?.axis?packed.rows.filter(row=>row>geometry.lastRow||visibleRowIndex.has(row)):packed.rows;
      const selectedColumns=multi?.axis?packed.columns.filter(column=>column>=geometry.columnCount||visibleColumns.includes(column)):packed.columns;
      if(!selectedRows.length||!selectedColumns.length)throw Error(multiActionError);
      const sourceAt=(r,c)=>{
        const row=selectedRows[r],column=selectedColumns[c];
        const covered=baseRowSpan?.(row,column)?.start<row||mergeInfo(row,column)?.start<column;
        return {row,column,covered};
      };
      const raw=selectedRows.map(row=>selectedColumns.map(column=>rawAt(row,column)));
      const values=selectedRows.map(row=>selectedColumns.map(column=>row<geometry.firstRow?rawAt(row,column):reader(row,column)??''));
      const text=clipboardTsv(raw);
      rememberCopy(viewport.current,text,clipboardTsv(values),{readFormat:(row,column)=>formatAt({row,column}),start:sourceAt(0,0),
        sourceAt,readWidth:column=>readColumnWidth?.(column)??(column>=geometry.columnCount?WIDTH:undefined),worksheet});
      writeWorkbookCopy(popup,event.clipboardData,text);
      return true;
    }catch(error){
      onPasteError?.(error.message);return true;
    }
  }
  function paste(event){
    if(!(position||multi)||draft||multiDraft)return false;
    if(editable)nativePaste(event);
    return true;
  }
  function readPasteCell({row,column}){
    const point=normalizePosition({row,column});
    return {input:rawAt(point.row,point.column),value:reader(point.row,point.column)};
  }
  function pasteBlock(source,mode){
    if(!editable||!(position||multi))return;
    const targets=(pickedAreas??[bounds]).map(([top,bottom,left,right])=>{
      const addressAt=(r,c)=>({row:top+r,column:left+c});
      const height=bottom-top+1,width=right-left+1;
      const block=pasteGrid(source,mode,height,width,addressAt,viewport.current,{readDestination:readPasteCell,worksheet});
      if(pickedAreas?.length>1&&(height>1||width>1)&&(block.length!==height||block[0]?.length!==width)){
        throw Error(multiActionError);
      }
      return {addressAt,block};
    });
    writePasteBlocks(targets);
  }
  function writePasteBlock(block,addressAt){
    writePasteBlocks([{block,addressAt}]);
  }
  function writePasteBlocks(targets){
    if(!editable)throw Error('붙여넣을 범위를 초과했습니다.');
    const changes=[],base=[];
    for(const {block,addressAt} of targets){
      if(!block.length||!block[0]?.length)continue;
      const rowIndexes=new Map(block.map((_,index)=>[addressAt(index,0).row,index]));
      const columnIndexes=new Map(block[0].map((_,index)=>[addressAt(0,index).column,index]));
      const firstRow=Math.min(...rowIndexes.keys()),lastRow=Math.max(...rowIndexes.keys());
      const firstColumn=Math.min(...columnIndexes.keys()),lastColumn=Math.max(...columnIndexes.keys());
      if(lastRow>navigation.lastRow||lastColumn>navigation.lastColumn)throw Error('붙여넣을 범위를 초과했습니다.');
      const read=(row,column)=>block[rowIndexes.get(row)]?.[columnIndexes.get(column)]??{};
      for(const row of rowIndexes.keys())for(const column of columnIndexes.keys()){
        const key=extraKey(row,column,geometry);
        if(!key)continue;
        const owner=mergeInfo(row,column);
        if(owner&&owner.start!==column)continue;
        const {value,format,link}=read(row,column);
        if(value===undefined&&!format)continue;
        if(link&&cells[key]?.format?.numberFormat==='text')throw Error('연결할 셀의 표시 형식을 일반으로 바꿔 주세요.');
        changes.push({key,value,format:format?{...cells[key]?.format,...format}:undefined});
      }
      if(firstRow<=geometry.lastRow&&firstColumn<geometry.columnCount){
        base.push({bounds:[firstRow,lastRow,firstColumn,lastColumn],read});
      }
    }
    const nextExtras=changes.length?updateExtraCells(cells,changes):cells;
    const applied=base.length?(onWriteRanges?onWriteRanges(base,nextExtras,'paste'):onWriteRange(base[0].bounds,base[0].read,nextExtras)):
      (!changes.length||accept(changes));
    if(applied!==false)onPasteWidths?.(pastedColumnWidths(targets));
    return applied;
  }
  const {paste:applyPasteOption,capture:pasteCapture,shortcut:pasteShortcut,nativePaste}=useWorkbookPaste(popup,pasteBlock,onPasteError,restoreFocus);
  function closeMultiDraft(apply,fillSelection=false){
    const current=multiDraft;
    if(!current||multiCommitting.current)return;
    multiCommitting.current=true;
    setMultiDraft(null);
    if(!apply)return;
    try{
      const value=completeFormula(current.value);
      const targets=(fillSelection?pickedAreas:[worksheetArea(current)]).map(([top,bottom,left,right])=>({
        addressAt:(r,c)=>({row:top+r,column:left+c}),
        block:Array.from({length:bottom-top+1},(_,r)=>Array.from({length:right-left+1},(_,c)=>({
          value:value.startsWith('=')?shiftExpression(value,top+r-current.row,left+c-current.column):value
        }))),
      }));
      return writePasteBlocks(targets)!==false;
    }catch(error){onPasteError?.(error.message);return false;}
  }
  const editAddress=multiDraft&&extraAddress(multiDraft);
  const editHost=editAddress&&viewport.current?.querySelector('[data-extra-address="'+editAddress+'"],[data-note-address="'+editAddress+'"]');
  useLayoutEffect(()=>{
    const field=multiInput.current;
    if(!multiDraft||!field)return;
    field.focus({preventScroll:true});
    field.setSelectionRange(field.value.length,field.value.length);
  },[editHost]);
  const c0=printing?0:Math.min(window.x,colCount),c1=printing?colCount:Math.min(colCount,c0+window.columns);
  const r0=printing?0:Math.min(window.y,rowCount),r1=printing?rowCount:Math.min(rowCount,r0+window.rows);
  const visibleExtraColumns=printing?printColumns.map(i=>geometry.columnCount+i):Array.from({length:c1-c0},(_,i)=>geometry.columnCount+c0+i);
  function openExtraHeaderMenu(event,axis,index){
    if(printing)return;
    if(multi?.axis!==axis||!pickedHeader(axis,index))pickHeader(event,axis,index);
    openMenu(event);
  }

  function hasNextRowChoice(row,column,record){
    return editable&&!printing&&nextRowChoice?.column===column&&row===geometry.lastRow+1&&!record?.value&&!mergeInfo(row,column);
  }
  function cell(row,column){
    const owner=mergeInfo(row,column);
    if(owner&&owner.start!==column)return null;
    const point={row,column};
    const area=multi?multiAreaAt(point):position&&inWorksheetArea(bounds,point)?bounds:null;
    const inRange=Boolean(area);
    const cellKey=extraKey(row,column,geometry);
    const record=cells[cellKey];
    const choice=hasNextRowChoice(row,column,record);
    const pointer=multi?.target??position;
    const isActive=pointer?.row===row&&pointer.column===column;
    const isEditing=isActive&&draft?.source==='cell';
    const text=reader(row,column);
    const meta=record?.format??{};
    const formulaProblem=record?.value?.startsWith('=')&&isWorkbookFormulaError(text);
    const address=extraAddress(point),detail=formulaProblem?workbookWarningText(text):undefined;
    const display=formulaProblem?text:typeof text==='number'&&record?.value?.endsWith('%')&&!record.value.startsWith('=')&&!meta.numberFormat
      ?formatCell(text,{numberFormat:'percent'}):formatCell(text,meta);
    return <td key={column} className={['lw-extra-cell',columnClass?.(column),multi&&inRange&&rangeClass(address)].filter(Boolean).join(' ')} colSpan={owner?visibleColumns.filter(c=>c>=column&&c<column+owner.width).length:1} aria-selected={inRange} data-extra-address={address}
      data-extra-row={row} data-extra-column={column} data-extra-selected={isActive||undefined} style={cellStyle(meta,text)}
      data-formula-alert={formulaProblem&&!isEditing||undefined}
      title={detail??(typeof display==='string'?display:undefined)}
      onMouseDown={event=>{if(event.button===0&&!isEditing){event.preventDefault();select({row,column},false);}}}
      onMouseEnter={event=>{if(event.buttons===1&&position&&!multi&&!draftRef.current&&!viewport.current?.dataset.filling)setRangeEnd({row,column});}}
      onContextMenu={event=>{if(!editable||isEditing)return;if(!inRange)select({row,column},false);openMenu(event);}}
      onDoubleClick={()=>start('cell',record?.value??'',{row,column},true)}>
      {choice?<select ref={isActive?editor:null} className="lw-extra-row-choice" value="" aria-label={extraAddress({row,column})+' 공종 선택'}
        onMouseDown={event=>event.stopPropagation()}
        onFocus={()=>{if(!isActive)select({row,column},false,true);}}
        onChange={event=>{if(event.target.value)nextRowChoice.onChoose(event.target.value);}}
        onKeyDown={event=>{
          const key=event.key;
          if(key===' '||(!event.ctrlKey&&!event.metaKey&&key.length===1))event.stopPropagation();
          if(key==='F2'||key==='Enter'||event.altKey&&key==='ArrowDown'){
            event.stopPropagation();
            if(event.currentTarget.showPicker){
              event.preventDefault();
              event.currentTarget.showPicker();
            }
          }
        }}>
        <option value="" disabled>공종 선택</option>
        {nextRowChoice.options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
      </select>:isActive&&!multi&&editable&&<WorkbookCellInput ref={editor} expanded={isEditing} scale={scale} className={'lw-extra-editor'+(isEditing?'':' lw-extra-ime-ready')}
        lang="ko" aria-label={extraAddress({row,column})} autoComplete="off" spellCheck={false}
        value={isEditing?draft.value:''}
        onCompositionStart={()=>{composing.current=true;}}
        onCompositionEnd={event=>{composing.current=false;start('cell',event.currentTarget.value,{row,column});}}
        onChange={event=>start('cell',event.target.value,{row,column})} onBlur={()=>{composing.current=false;if(isEditing)commit();}}
        onCopy={event=>{if(isEditing)event.stopPropagation();}}
        onPaste={event=>{if(isEditing)event.stopPropagation();}}
        onKeyDown={event=>{
          if(composing.current||event.nativeEvent.isComposing||event.keyCode===229){event.stopPropagation();return;}
          if(!isEditing)return;
          event.stopPropagation();
          const arrow=worksheetEntryArrow(event,draft.value,draft.textMode);
          if(arrow||event.key==='Enter'||event.key==='Tab'){
            event.preventDefault();
            if(event.repeat)return;
            commit();
            if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){focusReady.current=true;return;}
            const direction=event.shiftKey?-1:1;
            move(...(arrow??(event.key==='Enter'?[direction,0]:[0,direction])));
          }else if(event.key==='Escape'){
            event.preventDefault();setInput(null);focusReady.current=true;
          }else if(event.key==='F2'){
            event.preventDefault();
            if(!event.repeat)setInput({...draft,textMode:worksheetF2TextMode(draft.value,draft.textMode)});
          }
        }}/>}
      {!choice&&!isEditing&&(formulaProblem?<WorkbookFormulaAlert address={address} value={display} detail={detail}
        onOpen={()=>onPasteError?.(address+' · '+detail)}/>:<span style={{...formattedTextStyle(meta),paddingInlineStart:(Number(meta.indent)||0)*8,
        whiteSpace:meta.wrap||meta.orientation==='vertical'?'normal':undefined,
        overflowWrap:meta.wrap?'anywhere':undefined}}>{display}</span>)}
      {!isEditing&&(area||fill.preview)&&<WorkbookSelectionMark bounds={area} preview={fill.preview} row={row} column={column} lastColumn={column+(owner?.width??1)-1}
        handle={area&&editable&&!multi&&!merged?fill.handle:null}/>}
    </td>;
  }
  function extrasFor(row,kind='body'){
    if(!colCount)return null;
    const Tag=kind==='letters'?'th':'td';
    const gap=span=>span>0&&<Tag className="lw-extra-column-gap" colSpan={span} aria-hidden="true"
      style={{'--lw-extra-column-width':WIDTH+'px'}}/>;
    return <>
      {gap(c0)}
      {visibleExtraColumns.map(column=>kind==='letters'
        ?<th className="lw-extra-letter lw-command-heading" key={column} scope="col" data-heading-selected={pickedHeader('columns',column)||undefined}
          onClick={event=>pickHeader(event,'columns',column)} onContextMenu={event=>openExtraHeaderMenu(event,'columns',column)}>{excelColumn(column)}</th>
        :kind==='header'?<td className="lw-extra-header-cell" key={column} aria-hidden="true" data-preview-unprinted={(printArea?.columns?!printArea.columns.has(printExtraColumn(column-geometry.columnCount)):column>=geometry.columnCount+usedExtent.columns)||undefined}/>:cell(row,column))}
      {gap(colCount-c1)}
    </>;
  }
  const columns=colCount?<>
    {c0>0&&<col span={c0} style={{width:WIDTH}}/>}
    {visibleExtraColumns.map(column=><col key={column} style={{width:WIDTH}} data-print-column-break={printColumnBreaks?.has(printExtraColumn(column-geometry.columnCount))||undefined}/>)}
    {c1<colCount&&<col span={colCount-c1} style={{width:WIDTH}}/>}
  </>:null;
  const padding=(count,key)=>count>0&&<tr key={key} className="lw-extra-row-gap" aria-hidden="true"
    style={{height:rowHeight*count,'--lw-extra-row-height':rowHeight+'px'}}>
    {!compact&&<th className="lw-extra-index"/>}
    {visibleColumns.map(column=><td key={column} className={columnClass?.(column)}/>)}
    {colCount>0&&<td className="lw-extra-column-gap" colSpan={colCount} style={{'--lw-extra-column-width':WIDTH+'px'}}/>}
  </tr>;
  const rows=rowCount>0&&<tbody ref={body} className="lw-extra-body">
    {padding(r0,'before')}
    {Array.from({length:r1-r0},(_,i)=>{
      const offset=printing?printRows[i]:r0+i,row=geometry.lastRow+1+offset;
      return <tr key={row} style={{height:rowHeight}} data-page-break={printRowBreaks?.has(printExtraRow(offset))||undefined}>{!compact&&<th className="lw-extra-index lw-command-heading" scope="row"
        data-heading-selected={pickedHeader('rows',row)||undefined} onClick={event=>pickHeader(event,'rows',row)} onContextMenu={event=>openExtraHeaderMenu(event,'rows',row)}>{row}</th>}
        {visibleColumns.map(column=>cell(row,column))}{extrasFor(row)}</tr>;
    })}
    {padding(rowCount-r1,'after')}
  </tbody>;
  function rangeClass(address,lastRow){
    if(multi)return multiAreaAt(address,lastRow)?'lw-cross-selected'+(address===extraAddress(multi.target)?' lw-range-cursor':''):'';
    if(!position||!rangeEnd)return '';
    const p=parseInsertAddress(address);
    return p&&p.row>=top&&p.row<=bottom&&p.column>=left&&p.column<=right?'lw-cross-selected':'';
  }
  async function copySelection(){
    const data=new popup.DataTransfer();
    copy({preventDefault(){},clipboardData:data});
    if(!data.types.includes('text/plain'))return false;
    try{await popup.navigator.clipboard.writeText(data.getData('text/plain'));return true;}
    catch{showNotice('Ctrl+C로 복사해 주세요.', 'warning', {doc:popup.document});return false;}
    finally{restoreFocus();}
  }
  async function cutSelection(){
    if(pickedAreas?.length>1){onPasteError?.(multiActionError);return;}
    if(await copySelection())clear();
  }
  const current=multi?.target??position;
  const currentMeta=current?formatAt(current):{};
  const activeValue=multiDraft?.value??(multi?(current.row<geometry.firstRow
    ?rawAt(current.row,current.column):displayBaseInput?.(current.row,current.column)??rawAt(current.row,current.column)):value);
  const multiEditable=current&&(extraKey(current.row,current.column,geometry)?editable:current.row>=geometry.firstRow&&Boolean(canEditBase?.(current.row,current.column)));
  const multiEditor=editHost&&createPortal(<WorkbookCellInput ref={multiInput} className="lw-extra-editor lw-multi-input"
    aria-label={editAddress+' 입력'} value={multiDraft.value} scale={scale} spellCheck={false}
    onChange={event=>setMultiDraft({...multiDraft,value:event.target.value})}
    onMouseDown={event=>event.stopPropagation()}
    onCopy={event=>event.stopPropagation()} onPaste={event=>event.stopPropagation()}
    onBlur={()=>closeMultiDraft(true)}
    onKeyDown={event=>{
      event.stopPropagation();
      if(event.nativeEvent.isComposing||event.keyCode===229)return;
      const arrow=worksheetEntryArrow(event,multiDraft.value,multiDraft.textMode);
      if(arrow||event.key==='Enter'||event.key==='Tab'||event.key==='Escape'){
        event.preventDefault();
        if(event.repeat)return;
        const saved=closeMultiDraft(event.key!=='Escape',event.key==='Enter'&&(event.ctrlKey||event.metaKey));
        const traversal=worksheetTraversalKey(event);
        if(saved&&arrow){
          const target=navigation.step(multiDraft,arrow);
          if(!select(target))returnToBase(target);
        }else if(saved&&traversal)advanceSelection(multi,pickedAreas,traversal);
        else focus();
      }else if(event.key==='F2'){
        event.preventDefault();
        if(!event.repeat)setMultiDraft({...multiDraft,textMode:worksheetF2TextMode(multiDraft.value,multiDraft.textMode)});
      }
    }}/>,editHost);
  function editFormulaBar(value){
    if(!multi){start('bar',value);return;}
    if(!multiEditable)return;
    if(select(current,false,true))start('bar',value,current);
    else if(onEditBase){clearFocus();onEditBase(current.row,current.column,value,'bar');}
  }
  function findAddress(){return current?extraAddress(current):getSearchAddress?.()??sheetDialog?.address??'';}
  function findSelection(){
    const areas=pickedAreas??(position&&bounds?[bounds]:getSearchAreas?.()??[]);
    const multiple=areas.length>1||areas.some(([top,bottom,left,right])=>{
      const first=normalizePosition({row:top,column:left}),last=normalizePosition({row:bottom,column:right});
      return first.row!==last.row||first.column!==last.column;
    });
    return {areas,multiple};
  }
  searchController.current={find:findCells,jump:jumpToPoint,address:findAddress,selection:findSelection,
    replace:editable?replaceCells:undefined,undo:onUndo};

  return {pasteCapture,pasteDialog:pasteOptions===true?<PasteOptions onClose={()=>{setPasteOptions(false);focus();}} onPaste={mode=>{setPasteOptions(false);applyPasteOption(mode);focus();}}/>:pasteOptions&&<WorksheetMenu popup={popup} menu={{...pasteOptions,label:'셀 메뉴',searchable:true,
    actions:[{label:'잘라내기',accessKey:'T',shortcut:'Ctrl+X',run:cutSelection,disabled:!editable},
      {label:'복사',accessKey:'C',shortcut:'Ctrl+C',run:copySelection},
      {label:'붙여넣기',run:()=>applyPasteOption(),shortcut:'Ctrl+V',disabled:!editable},
      {label:'선택하여 붙여넣기…',run:openPasteOptions,accessKey:'S',disabled:!editable},
      {label:'내용 지우기',accessKey:'N',shortcut:'Delete',run:clear,disabled:!editable},
      {label:'셀 서식…',accessKey:'F',shortcut:'Ctrl+1',run:()=>setShowFormat(true),disabled:!editable}],
    pasteModes:applyPasteOption
  }} onClose={()=>setPasteOptions(false)} returnFocus={restoreFocus}/>,
    formatDialog:<>{multiEditor}{showFormat&&current&&<WorkbookCellFormat meta={currentMeta} value={reader(current.row,current.column)}
      multipleRows={pickedAreas?pickedAreas.some(area=>area[0]!==area[1]):top!==bottom}
      multipleColumns={pickedAreas?pickedAreas.some(area=>area[2]!==area[3]):left!==right}
      onClose={()=>{setShowFormat(false);focus();}} onSave={patch=>{
        if(Object.keys(patch).length)format(patch);
        setShowFormat(false);focus();
      }}/>}</>,
    sheetDialog:sheetDialog?.mode==='go'?<WorkbookGoToDialog initialAddress={sheetDialog.address} jump={jumpToRange} onClose={closeSheetDialog}/>:
      sheetDialog&&<WorkbookFindDialog popup={popup} request={sheetDialog} activeCell={()=>({address:findAddress()})}
        find={options=>findCells(options).sort((a,b)=>compareWorksheetSearchCells(a,b,options.order))}
        jump={(cell,done)=>{if(!jumpToPoint(cell))return false;popup.requestAnimationFrame(done);return true;}}
        selection={findSelection} replace={editable?replaceCells:undefined} onUndo={onUndo} onClose={closeSheetDialog}/>,
    jumpToRange,openSheetDialog,fillSelection,readPasteCell,
    autoSum:multi?undefined:autoSum,copySelection,cutSelection,applyPasteOption,openPasteOptions,openFormat,openMenu,multiPointerDown,multiAreaAt,multiActive:Boolean(multi),ranges:pickedAreas,visitPickedExtraValues,pickHeader,pickedHeader,headerAxis:multi?.axis,
    extendClick,extendDrag,crossBoundary,rangeClass,baseSelectionBounds:!multi&&rangeEnd?bounds:null,headerCells:extrasFor(0,'header'),active:current,editing:Boolean(editedCell),value:activeValue,meta:currentMeta,canEdit:editable,
    enter:value=>{const target=parseInsertAddress(value);return Boolean(target&&(selectHeading(target,target.row===firstSheetRow)||select(target)));},
    navigation,headingProps,canMerge,toggleMerge,merged:Boolean(merged),clearFocus,clear,format,handleKey,copy,paste,writePasteBlock,columns,rows,extrasFor,colCount,rowCount,usedExtent,rightUsed:row=>rightRows.has(geometry.rowKey(row)),columnWidth:WIDTH,width:colCount*WIDTH,
    formula:{address:current?extraAddress(current):'',disabled:!editable||Boolean(multi&&!multiEditable||position&&hasNextRowChoice(position.row,position.column,entry)),editing:Boolean(draft),value:activeValue,
      onChange:editFormulaBar,
      onF2:()=>draft?setInput({...draft,textMode:worksheetF2TextMode(draft.value,draft.textMode)}):editFormulaBar(String(activeValue??'')),
      onCommit:commit,onCancel:()=>{setInput(null);focus();}}};
}
