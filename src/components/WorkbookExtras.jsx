import {useWorkbookPaste} from './WorkbookPaste';
import WorkbookCellFormat,{PasteOptions} from './WorkbookCellMenu';
import {writeWorkbookCopy,readWorkbookCopy,rememberCopy,pasteGrid,clipboardTsv} from './workbookClipboard';
import {WorksheetMenu} from './WorkbookDimensions';
import {useFormulaPicking} from './useFormulaPicking';
import {WorkbookSelectionMark,useWorkbookFill,adjacentFillEnd} from './WorkbookSelection';
import {eachFillCell} from '../utils/workbookFill';
import WorkbookCellInput from './WorkbookCellInput';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {cellStyle,formatCell} from '../utils/laborSheetFormatting';
import {formattedTextStyle,resolveFormatPatch} from '../utils/workbookCellFormat';
import {completeFormula,shiftExpression} from '../utils/workbookExpression';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {ARROW_STEPS,arrowDestination} from '../utils/workbookNavigation';
import {EXTRA_LIMIT,EMPTY_EXTRAS,extraKey,extraExtent,updateExtraCells,extraCellReader,extraAddress} from '../utils/workbookExtras';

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

export function useWorksheetExtras({viewport,popup,geometry,visibleColumns,visibleRows,baseRowSpan,baseWidth,rowHeight,scale,printing,printArea,printRowBreaks,printColumnBreaks,editable,fillWidth=true,growColumns=false,compact=false,expandBaseBounds,
  cells=EMPTY_EXTRAS,onUpdate,onClearRange,onFormatRange,onWriteRange,onPasteError,readBaseInput,readBase,readBaseFormat,openBase,repeated,onSave,nextRowChoice}){
  const [active,setActive]=useState(null),[draft,setDraft]=useState(null),[window,setWindow]=useState({x:0,y:0,columns:12,rows:32,fillColumns:0,fillRows:0});
  const [extent,setExtent]=useState({rows:0,columns:0});
  const body=useRef(null),pending=useRef(null),editor=useRef(null),draftRef=useRef(null);
  const focusReady=useRef(false),composing=useRef(false);
  const [pasteOptions,setPasteOptions]=useState(false);
  const [showFormat,setShowFormat]=useState(false);
  const [baseAnchor,setBaseAnchor]=useState(null);
  const [rangeEnd,setRangeEnd]=useState(null);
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
  const reader=extraCellReader(cells,geometry,readBase);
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
  }
  function focus(){
    viewport.current?.focus({preventScroll:true});
  }
  function restoreFocus(){
    (editor.current??viewport.current)?.focus({preventScroll:true});
  }
  function select(target,jump=true,keepFocus=false){
    if(target.column>navigation.lastColumn||!extraKey(target.row,target.column,geometry))return false;
    commit();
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
    const viewRect=view.getBoundingClientRect();
    const gutter=view.querySelector('thead tr > th:first-child');
    const leftInset=(gutter?.getBoundingClientRect().width??0)+12;
    const cell=view.querySelector('[data-extra-address="'+extraAddress(target)+'"],[data-note-address="'+extraAddress(target)+'"]');
    if(cell){
      const rect=cell.getBoundingClientRect();
      if(rect.right>viewRect.right-20||rect.left<viewRect.left+leftInset)view.scrollLeft+=rect.left-viewRect.left-leftInset;
      if(rect.bottom>viewRect.bottom-20||rect.top<viewRect.top+100)view.scrollTop+=rect.top-viewRect.top-155;
    }else{
      if(target.column>=geometry.columnCount)view.scrollLeft=Math.max(0,(baseWidth+(target.column-geometry.columnCount)*WIDTH)*scale-leftInset);
      else if(target.row>geometry.lastRow)view.scrollLeft=0;
      if(target.row>geometry.lastRow&&body.current){
        const bodyTop=body.current.getBoundingClientRect().top-viewRect.top+view.scrollTop;
        view.scrollTop=Math.max(0,bodyTop+(target.row-geometry.lastRow-1)*rowHeight*scale-165);
      }else if(target.row<=geometry.lastRow){
        const base=view.querySelector('[data-note-address="'+excelColumn(visibleColumns[0])+target.row+'"]');
        if(!rangeEnd&&!base&&!target.baseJumped){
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
    if(!draft||!onSave)return;
    const save=event=>{
      if(!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s')return;
      const target=event.target;
      if(target!==editor.current&&!target.matches?.('.sheet-value'))return;
      event.preventDefault();event.stopPropagation();
      commit();onSave();
    };
    popup.addEventListener('keydown',save,true);
    return()=>popup.removeEventListener('keydown',save,true);
  },[draft,popup,onSave,cells]);

  function start(source,initial=entry?.value??'',target=position){
    if(target&&editable&&!hasNextRowChoice(target.row,target.column,cells[extraKey(target.row,target.column,geometry)]))
      setInput({...target,source,value:initial});
  }
  function move(dr,dc){
    if(!position)return;
    const target=navigation.step(rangeEnd??position,[dr,dc]);
    if(!select(target))returnToBase(target);
  }
  function returnToBase(target){
    if(target.row<geometry.firstRow||target.row>geometry.lastRow||target.column<0||target.column>=geometry.columnCount)return;
    clearFocus();openBase(target.row,target.column);
  }
  function normalizePosition({row,column}){
    return {row:baseRowSpan?.(row,column)?.start??row,column:mergeInfo(row,column)?.start??column};
  }
  function stepPosition({row,column},[dr,dc]){
    if(dc){
      const merge=mergeInfo(row,column);
      const edge=merge?(dc>0?merge.start+merge.width-1:merge.start):column;
      if(dc>0)column=visibleColumns.find(value=>value>edge)??Math.max(geometry.columnCount,edge+1);
      else column=edge>geometry.columnCount?edge-1:visibleColumns.findLast(value=>value<edge)??edge;
      column=Math.min(navigation.lastColumn,column);
    }else if(dr){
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
      const key=extraKey(row,column,geometry);
      const value=key?cells[key]?.value:(readBaseInput?.(row,column)??reader(row,column));
      return value!==undefined&&value!==null&&value!=='';
    }
  };
  useFormulaPicking(viewport,popup,draft&&extraAddress(draft),draft?.value,value=>setInput({...draft,value}),navigation);
  const anchor=baseAnchor??position;
  let left=Math.min(anchor?.column,rangeEnd?.column??anchor?.column);
  let right=Math.max(anchor?.column,rangeEnd?.column??anchor?.column);
  let top=Math.min(anchor?.row,rangeEnd?.row??anchor?.row);
  let bottom=Math.max(anchor?.row,rangeEnd?.row??anchor?.row);
  if(position){
    // An edge crossing a merged cell must include the entire span.
    let previousLeft,previousRight;
    do{
      previousLeft=left;
      previousRight=right;
      for(let row=Math.max(top,geometry.lastRow+1);row<=bottom;row++){
        const first=mergeInfo(row,left),last=mergeInfo(row,right);
        if(first)left=first.start;
        if(last)right=last.start+last.width-1;
      }
    }while(left!==previousLeft||right!==previousRight);
    if(expandBaseBounds)[top,bottom,left,right]=expandBaseBounds([top,bottom,left,right]);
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
  const canMerge=editable&&position&&top===bottom&&top>geometry.lastRow&&right<geometry.columnCount&&
    (merged||right>left&&Array.from({length:right-left+1},(_,i)=>left+i).every(c=>
      visibleColumns.includes(c)&&!mergeInfo(top,c)&&(c===left||!cells[extraKey(top,c,geometry)]?.value)));
  const bounds=position?[top,bottom,left,right]:null;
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
  const fill=useWorkbookFill({popup,viewport,source:bounds,cellSelector:'td[data-extra-address]',onFill:fillExtras,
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
  function selectedExtraChanges(visit){
    const changes=[];
    for(let r=top;r<=bottom;r++){
      for(let c=left;c<=right;c++){
        const owner=mergeInfo(r,c);
        if(owner&&owner.start!==c)continue;
        const key=extraKey(r,c,geometry);
        if(!key)continue;
        const change=visit(cells[key],r,c,owner?.width??1);
        if(change)changes.push({key,...change});
      }
    }
    return changes;
  }
  const includesBase=top<=geometry.lastRow&&left<geometry.columnCount;
  function format(patch){
    if(!editable||!position||draft)return;
    const changes=selectedExtraChanges((cell,row,column,span)=>({
      format:{...cell?.format,...resolveFormatPatch(patch,{
        top:row===top,bottom:row===bottom,left:column===left,right:column+span-1>=right
      })},
    }));
    const applied=includesBase
      ?onFormatRange(bounds,patch,updateExtraCells(cells,changes))
      :accept(changes);
    if(applied){repeated.current={kind:'format',patch};restoreFocus();}
  }
  function rawAt(row,column){
    const key=extraKey(row,column,geometry);
    return key?cells[key]?.value??'':readBaseInput(row,column)??'';
  }
  function fillDown(){
    if(!editable||draft||top===bottom)return;
    const read=(row,column)=>{
      const value=rawAt(top,column);
      return typeof value==='string'&&value.startsWith('=')?shiftExpression(value,row-top,0):value;
    };
    const changes=selectedExtraChanges((_,row,column)=>row>top?{value:read(row,column)}:null);
    if(top<geometry.lastRow&&left<geometry.columnCount)onWriteRange([top+1,bottom,left,right],(r,c)=>({value:read(r,c)}),updateExtraCells(cells,changes));
    else accept(changes);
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
    if(!editable||!position)return;
    const changes=selectedExtraChanges(cell=>cell?.value?{value:''}:null);
    const next=changes.length?updateExtraCells(cells,changes):cells;
    const applied=includesBase
      ?onClearRange([top,bottom,left,right],next)
      :changes.length&&onUpdate(next)!==false;
    if(applied){repeated.current={kind:'clear'};restoreFocus();}
  }
  function openMenu(event){
    event.preventDefault();
    setPasteOptions({x:event.clientX,y:event.clientY});
  }
  function extendClick(event,getBaseAnchor){
    if(event.button!==0||!event.shiftKey)return false;
    return extendSelection(event,getBaseAnchor);
  }
  function extendDrag(event,getBaseAnchor){
    if(event.buttons!==1||viewport.current?.dataset.filling)return false;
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
  function handleKey(event){
    if(!position)return false;
    if(event.nativeEvent?.isComposing||event.keyCode===229)return true;
    const command=event.ctrlKey||event.metaKey;
    const formatKey=command&&!event.altKey&&!event.shiftKey&&{b:'bold',i:'italic',u:'underline'}[event.key.toLowerCase()];
    if(formatKey&&editable){event.preventDefault();format({[formatKey]:!entry?.format?.[formatKey]});return true;}
    if(command&&event.altKey&&event.key.toLowerCase()==='v'&&editable&&!draft){
      event.preventDefault();setPasteOptions(true);return true;
    }
    if(command&&event.key==='1'&&!event.altKey&&!event.shiftKey){event.preventDefault();event.stopPropagation();toggleMerge();return true;}
    if(command&&!event.altKey&&event.key.toLowerCase()==='d'){event.preventDefault();fillDown();return true;}
    if(command&&['z','y'].includes(event.key.toLowerCase()))return false;
    if(command&&['c','v','s'].includes(event.key.toLowerCase()))return true;
    if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){
      const rect=editor.current?.closest('td')?.getBoundingClientRect()??viewport.current.getBoundingClientRect();
      event.preventDefault();setPasteOptions({x:rect.left,y:rect.bottom});return true;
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
    if(event.key==='F2'){event.preventDefault();start('cell');return true;}
    if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();clear();return true;}
    if(editable&&event.key.length===1&&!command&&!event.altKey&&!event.target.classList.contains('lw-extra-ime-ready')){event.preventDefault();start('cell',event.key);}
    return true;
  }
  function copy(event){
    if(!position||draft)return false;
    event.preventDefault();
    const raw=[],values=[];
    for(let r=top;r<=bottom;r++){
      const formulas=[],results=[];
      for(let c=left;c<=right;c++){
        const v=reader(r,c)??'';
        results.push(v);formulas.push(rawAt(r,c));
      }
      values.push(results);raw.push(formulas);
    }
    const text=clipboardTsv(raw);
    rememberCopy(viewport.current,text,clipboardTsv(values),(r,c)=>cells[extraKey(r,c,geometry)]?.format??readBaseFormat?.(r,c),{row:top,column:left});
    writeWorkbookCopy(popup,event.clipboardData,text);
    return true;
  }
  function paste(event){
    if(!position||draft)return false;
    event.preventDefault();
    applyPasteOption('all',readWorkbookCopy(popup,event.clipboardData));
    return true;
  }
  function pasteBlock(source,mode){
    if(!editable||!position)return;
    const addressAt=(r,c)=>({row:top+r,column:left+c});
    const block=pasteGrid(source,mode,bottom-top+1,right-left+1,addressAt,viewport.current);
    writePasteBlock(block,addressAt);
  }
  function writePasteBlock(block,addressAt){
    if(!editable)throw Error('붙여넣을 범위를 초과했습니다.');
    const rowIndexes=new Map(block.map((_,index)=>[addressAt(index,0).row,index]));
    const columnIndexes=new Map(block[0].map((_,index)=>[addressAt(0,index).column,index]));
    const firstRow=Math.min(...rowIndexes.keys()),lastRow=Math.max(...rowIndexes.keys());
    const firstColumn=Math.min(...columnIndexes.keys()),lastColumn=Math.max(...columnIndexes.keys());
    if(lastRow>navigation.lastRow||lastColumn>navigation.lastColumn)throw Error('붙여넣을 범위를 초과했습니다.');
    const read=(row,column)=>block[rowIndexes.get(row)]?.[columnIndexes.get(column)]??{};
    const changes=[];
    for(const row of rowIndexes.keys()){
      for(const column of columnIndexes.keys()){
        const key=extraKey(row,column,geometry);
        if(!key)continue;
        const owner=mergeInfo(row,column);
        if(owner&&owner.start!==column)continue;
        const {value,format}=read(row,column);
        changes.push({key,value,format:format?{...cells[key]?.format,...format}:undefined});
      }
    }
    if(firstRow<=geometry.lastRow&&firstColumn<geometry.columnCount){
      onWriteRange([firstRow,lastRow,firstColumn,lastColumn],read,updateExtraCells(cells,changes));
    }
    else accept(changes);
  }
  const {paste:applyPasteOption,capture:pasteCapture}=useWorkbookPaste(popup,pasteBlock,onPasteError,restoreFocus);
  const c0=printing?0:Math.min(window.x,colCount),c1=printing?colCount:Math.min(colCount,c0+window.columns);
  const r0=printing?0:Math.min(window.y,rowCount),r1=printing?rowCount:Math.min(rowCount,r0+window.rows);
  const visibleExtraColumns=printing?printColumns.map(i=>geometry.columnCount+i):Array.from({length:c1-c0},(_,i)=>geometry.columnCount+c0+i);

  function hasNextRowChoice(row,column,record){
    return editable&&!printing&&nextRowChoice?.column===column&&row===geometry.lastRow+1&&!record?.value&&!mergeInfo(row,column);
  }
  function cell(row,column){
    const owner=mergeInfo(row,column);
    if(owner&&owner.start!==column)return null;
    const inRange=position&&row>=top&&row<=bottom&&column>=left&&column<=right;
    const cellKey=extraKey(row,column,geometry);
    const record=cells[cellKey];
    const choice=hasNextRowChoice(row,column,record);
    const isActive=position?.row===row&&position.column===column;
    const isEditing=isActive&&draft?.source==='cell';
    const text=reader(row,column);
    const meta=record?.format??{};
    const display=typeof text==='number'&&record?.value?.endsWith('%')&&!record.value.startsWith('=')&&!meta.numberFormat
      ?formatCell(text,{numberFormat:'percent'}):formatCell(text,meta);
    return <td key={column} className="lw-extra-cell" colSpan={owner?visibleColumns.filter(c=>c>=column&&c<column+owner.width).length:1} aria-selected={!!inRange} data-extra-address={extraAddress({row,column})}
      data-extra-row={row} data-extra-column={column} data-extra-selected={isActive||undefined} style={cellStyle(meta,text)}
      title={typeof display==='string'?display:undefined}
      onMouseDown={event=>{if(event.button===0&&!isEditing){event.preventDefault();select({row,column},false);}}}
      onMouseEnter={event=>{if(event.buttons===1&&position&&!draftRef.current&&!viewport.current?.dataset.filling)setRangeEnd({row,column});}}
      onContextMenu={event=>{if(!editable||isEditing)return;if(!inRange)select({row,column},false);openMenu(event);}}
      onDoubleClick={()=>start('cell',record?.value??'',{row,column})}>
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
      </select>:isActive&&editable&&<WorkbookCellInput ref={editor} expanded={isEditing} scale={scale} className={'lw-extra-editor'+(isEditing?'':' lw-extra-ime-ready')}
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
          if(event.key==='Escape'){event.preventDefault();setInput(null);focusReady.current=true;}
          if(event.key==='Enter'||event.key==='Tab'){
            event.preventDefault();commit();
            move(event.key==='Enter'?(event.shiftKey?-1:1):0,event.key==='Tab'?(event.shiftKey?-1:1):0);
          }
        }}/>}
      {!choice&&!isEditing&&<span style={{...formattedTextStyle(meta),paddingInlineStart:(Number(meta.indent)||0)*8,
        whiteSpace:meta.wrap||meta.orientation==='vertical'?'normal':undefined,
        overflowWrap:meta.wrap?'anywhere':undefined}}>{display}</span>}
      {!isEditing&&bounds&&<WorkbookSelectionMark bounds={bounds} preview={fill.preview} row={row} column={column} lastColumn={column+(owner?.width??1)-1}
        handle={editable&&!merged?fill.handle:null}/>}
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
        ?<th className="lw-extra-letter" key={column}>{excelColumn(column)}</th>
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
    {visibleColumns.map(column=><td key={column}/>)}
    {colCount>0&&<td className="lw-extra-column-gap" colSpan={colCount} style={{'--lw-extra-column-width':WIDTH+'px'}}/>}
  </tr>;
  const rows=rowCount>0&&<tbody ref={body} className="lw-extra-body">
    {padding(r0,'before')}
    {Array.from({length:r1-r0},(_,i)=>{
      const offset=printing?printRows[i]:r0+i,row=geometry.lastRow+1+offset;
      return <tr key={row} style={{height:rowHeight}} data-page-break={printRowBreaks?.has(printExtraRow(offset))||undefined}>{!compact&&<th className="lw-extra-index">{row}</th>}
        {visibleColumns.map(column=>cell(row,column))}{extrasFor(row)}</tr>;
    })}
    {padding(rowCount-r1,'after')}
  </tbody>;
  function rangeClass(address){
    if(!position||!rangeEnd)return '';
    const p=parseInsertAddress(address);
    return p&&p.row>=top&&p.row<=bottom&&p.column>=left&&p.column<=right?'lw-cross-selected':'';
  }
  async function copySelection(){
    const data=new popup.DataTransfer();
    copy({preventDefault(){},clipboardData:data});
    try{await popup.navigator.clipboard.writeText(data.getData('text/plain'));return true;}
    catch{popup.alert('Ctrl+C로 복사해 주세요.');return false;}
    finally{restoreFocus();}
  }
  async function cutSelection(){
    if(await copySelection())clear();
  }
  return {pasteCapture,pasteDialog:pasteOptions===true?<PasteOptions onClose={()=>{setPasteOptions(false);focus();}} onPaste={mode=>{setPasteOptions(false);applyPasteOption(mode);focus();}}/>:pasteOptions&&<WorksheetMenu popup={popup} menu={{...pasteOptions,label:'셀 메뉴',searchable:true,
    actions:[{label:'잘라내기',accessKey:'T',run:cutSelection,disabled:!editable},
      {label:'복사',accessKey:'C',run:copySelection},
      {label:'붙여넣기',run:()=>applyPasteOption(),disabled:!editable},
      {label:'내용 지우기',accessKey:'N',run:clear,disabled:!editable},
      {label:'셀 서식…',accessKey:'F',run:()=>setShowFormat(true),disabled:!editable}],
    pasteModes:applyPasteOption
  }} onClose={()=>setPasteOptions(false)} returnFocus={restoreFocus}/>,
    formatDialog:showFormat&&position&&<WorkbookCellFormat meta={entry?.format} value={reader(position.row,position.column)}
      multipleRows={top!==bottom} multipleColumns={left!==right}
      onClose={()=>{setShowFormat(false);focus();}} onSave={patch=>{
        if(Object.keys(patch).length)format(patch);
        setShowFormat(false);focus();
      }}/>,
    fillDown:top!==bottom?fillDown:undefined,autoSum,copySelection,cutSelection,applyPasteOption,openMenu,extendClick,extendDrag,crossBoundary,rangeClass,baseSelectionBounds:rangeEnd?bounds:null,headerCells:extrasFor(0,'header'),active:position,editing:Boolean(draft),value,meta:entry?.format??{},canEdit:editable,
    enter:value=>{const target=parseInsertAddress(value);return Boolean(target&&select(target));},
    navigation,canMerge,toggleMerge,merged:Boolean(merged),clearFocus,clear,format,handleKey,copy,paste,writePasteBlock,columns,rows,extrasFor,colCount,rowCount,usedExtent,rightUsed:row=>rightRows.has(geometry.rowKey(row)),columnWidth:WIDTH,width:colCount*WIDTH,
    formula:{address:position?extraAddress(position):'',disabled:!editable||Boolean(position&&hasNextRowChoice(position.row,position.column,entry)),editing:Boolean(draft),value,
      onChange:value=>start('bar',value),onCommit:commit,onCancel:()=>{setInput(null);focus();}}};
}
