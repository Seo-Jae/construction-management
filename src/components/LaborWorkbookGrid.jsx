import {parseFormula,shiftExpression} from '../utils/workbookExpression';
import {flushSync} from 'react-dom';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cellStyle, cellContentStyle, formatCell } from '../utils/laborSheetFormatting';
import { parseTsv } from '../utils/laborSheetGrid';
import { n } from '../utils/laborWorkbook';
import {CLASSIFICATION_COLUMN_COUNT,excelColumn,workbookLayout,worksheetCellAddress} from '../utils/laborWorkbookLayout';
import LaborWorkbookRibbon from './LaborWorkbookRibbon';
import WorkbookFormulaBar from './WorkbookFormulaBar';
import WorkbookColumnGroup from './WorkbookColumnGroup';
import WorkbookCellFormat,{cellMenuActions,cellMenuAt} from './WorkbookCellMenu';
import {INSERT_OBJECT_LIMIT,MAX_INSERT_COLUMNS,MAX_INSERT_ROWS,insertObjectBytes,parseInsertAddress} from '../utils/laborWorkbookInsert';
import {DimensionEditor,SizeHandle,WorksheetMenu,rowAtOffset,rowOffsets,useWorkbookDimensions} from './WorkbookDimensions';

const rawValue=(row,key)=>row?._formulas?.[key]??row?._inputs?.[key]??row?.[key]??'';
const widths=new Map();
const SPLIT_SECTIONS={__labor:'split',__expenses:'expenses',__adjustments:'adjustments'};
function fittedSize(text,width,size,font,popup){
  const key=font+'|'+size+'|'+text;
  let measured=widths.get(key);
  if(measured==null){const canvas=popup.document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return size;ctx.font=`${size}px ${font}`;measured=ctx.measureText(String(text)).width;if(widths.size>12000)widths.clear();widths.set(key,measured);}
  return measured>width?Math.max(6,size*width/measured):size;
}
export default function LaborWorkbookGrid({id,columns,rows,editable,onPatch,onAdd,onAppendRow,onRemove,formats={},onFormat,zoom=100,onZoom,popup,footer,month='',projectName='',author='',approver='',sidePanel,onCellAction,onUndo,onRedo}) {
  const [collapsed,setCollapsed]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(null),[anchor,setAnchor]=useState(null),[editing,setEditing]=useState(null),[error,setError]=useState(''),[note,setNote]=useState(false),[freeze,setFreeze]=useState(true),[gridlines,setGridlines]=useState(true),[scrollTop,setScrollTop]=useState(0),[height,setHeight]=useState(600),[printing,setPrinting]=useState(false);
  const [cellMenu,setCellMenu]=useState(null),[showFormat,setShowFormat]=useState(false);
  const [paint,setPaint]=useState(null),[sort,setSort]=useState(null);
  const [openSplitSections,setOpenSplitSections]=useState({});
  const [columnFilters,setColumnFilters]=useState({}),[filterMenu,setFilterMenu]=useState(null);
  const [newRowId,setNewRowId]=useState(null);
  const [viewportWidth,setViewportWidth]=useState(0);
  const container=useRef(null),body=useRef(null),formula=useRef(null),committing=useRef(false),composing=useRef(false);
  const lastEnter=useRef(null),pendingColumnJump=useRef(null);
  const layout=useMemo(()=>workbookLayout(id,columns,month,collapsed),[id,columns,month,collapsed]);
  const [dimension,setDimension]=useState(null),[formulaBar,setFormulaBar]=useState(true);
  const {settings,setSize}=useWorkbookDimensions(popup,projectName,id);
  const physical=useMemo(()=>layout.physicalColumns.map(group=>({...group,width:settings.columns[group.keys[0]]??group.width})),[layout,settings.columns]);
  const all=useMemo(()=>physical.flatMap(p=>p.columns),[physical]);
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
  const filtered=useMemo(()=>{
    const filters=Object.entries(columnFilters);
    const result=rows.filter(row=>
      (!emptySplit.ids.has(row.id)||openSplitSections[row._source])
      &&(!query||all.some(col=>String(row[col.key]??'').toLowerCase().includes(query.toLowerCase())))
      &&filters.every(([key,values])=>values.includes(String(row[key]??''))));
    if(!sort)return result;
    const numeric=all.find(c=>c.key===sort.key)?.numeric;
    return [...result].sort((a,b)=>(numeric?n(a[sort.key])-n(b[sort.key]):String(a[sort.key]??'').localeCompare(String(b[sort.key]??''),'ko',{numeric:true}))*(sort.direction==='asc'?1:-1));
  },[rows,all,query,sort,columnFilters,emptySplit,openSplitSections]);
  function toggleEmptySplit(section){
    if(openSplitSections[section]&&emptySplit.ids.has(active?.id)&&rowMap.get(active.id)?._source===section){
      setActive(null);
      setAnchor(null);
    }
    setOpenSplitSections(current=>({...current,[section]:!current[section]}));
  }
  const rowMap=useMemo(()=>new Map(rows.map(r=>[r.id,r])),[rows]);
  const rowIndex=useMemo(()=>new Map(filtered.map((r,i)=>[r.id,i])),[filtered]);
  const columnIndex=useMemo(()=>new Map(all.map((c,i)=>[c.key,i])),[all]);
  const selected=rowMap.get(active?.id),col=all.find(c=>c.key===active?.key),key=active?`${id}:${active.id}:${active.key}`:'',meta=formats[key]||{};
  const rowHeight=layout.rowHeight*(layout.pair?2:1),scale=zoom/100,headerHeight=170;
  const offsets=useMemo(()=>rowOffsets(filtered,row=>(settings.rows[row.id]??layout.rowHeight)*(layout.pair?2:1)),[filtered,settings.rows,layout.rowHeight,layout.pair]);
  const start=printing?0:Math.max(0,rowAtOffset(offsets,scrollTop/scale-headerHeight)-8);
  const end=printing?filtered.length:Math.min(filtered.length,rowAtOffset(offsets,(scrollTop+height)/scale)+20);
  const visible=filtered.slice(start,end);
  const totalWidth=44+physical.reduce((t,p)=>t+p.width,0);
  const canEdit=(row,c)=>editable&&!!row&&!!c&&!row._readonly&&!(id==='payroll'&&row._placeholder)&&!c.readonly&&(!c.canEdit||c.canEdit(row));
  useLayoutEffect(()=>{const observer=new popup.ResizeObserver(([entry])=>{setHeight(entry.contentRect.height);setViewportWidth(entry.target.clientWidth);});if(container.current)observer.observe(container.current);return()=>observer.disconnect();},[popup]);
  useEffect(()=>{const before=()=>flushSync(()=>setPrinting(true)),after=()=>setPrinting(false);popup.addEventListener('beforeprint',before);popup.addEventListener('afterprint',after);return()=>{popup.removeEventListener('beforeprint',before);popup.removeEventListener('afterprint',after);};},[popup]);
  useLayoutEffect(()=>{const input=container.current?.querySelector('input.lw-ime-ready');if(!editing&&!cellMenu&&!showFormat&&input&&input.ownerDocument.activeElement!==input)input.focus({preventScroll:true});},[active,editing===null]);
  useLayoutEffect(()=>{
    if(!newRowId)return;
    const index=rowIndex.get(newRowId);
    if(index==null)return;
    const next={id:newRowId,key:'name'};
    setActive(next);
    setAnchor(next);
    const scroller=container.current;
    if(scroller)scroller.scrollLeft=0;
    const top=(headerHeight+offsets[index])*scale;
    if(scroller&&(headerHeight+offsets[index+1])*scale>scroller.scrollTop+scroller.clientHeight)scroller.scrollTop=Math.max(0,top-headerHeight*scale);
    setNewRowId(null);
  },[newRowId,rowIndex,headerHeight,offsets,scale]);
  function appendRow(){
    lastEnter.current=null;
    const rowId=onAppendRow?.(filtered.at(-1)||rows.at(-1));
    if(!rowId)return;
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
    const values=[...new Set(rows.map(row=>String(row[column.key]??'')))].sort((a,b)=>label(a).localeCompare(label(b),'ko',{numeric:true}));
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
  function printSheet(){flushSync(()=>setPrinting(true));popup.requestAnimationFrame(()=>popup.print());}
  function select(row,c,event){if(!row||!c)return;if(paint&&editable){const k=id+':'+row.id+':'+c.key;onFormat([{key:k,value:{...formats[k],...paint}}]);setPaint(null);}setActive({id:row.id,key:c.key});if(!event?.shiftKey)setAnchor({id:row.id,key:c.key});setNote(false);}
  function startEdit(row,c,value,source='cell'){if(source==='cell'&&onCellAction?.(row,c))return;if(row&&c&&canEdit(row,c)){committing.current=false;setEditing({id:row.id,key:c.key,source,value:value??rawValue(row,c.key)});}}
  function converted(value,c){
    if(c.options){const option=c.options.find(o=>String(o.value)===String(value)||o.label===value);if(value!==''&&!option)throw Error(c.label+': 목록에서 선택하세요.');return option?.value??'';}
    if(c.numeric&&typeof value==='string'&&value.trim().startsWith('=')){parseFormula(value.trim());return value.trim();}
    if(c.numeric&&value!==''){const result=n(value);if(c.min!=null&&result<c.min)throw Error(c.label+': '+c.min+' 이상 입력하세요.');return result;}
    return String(value).slice(0,2000);
  }
  function move(dr,dc,event,{jump=false}={}){
    if(!active||!filtered.length)return;
    let row=rowIndex.get(active.id),column=columnIndex.get(active.key);
    if(row==null||column==null)return;
    const clamp=(value,max)=>Math.max(0,Math.min(max-1,value));
    const inside=(r,c)=>r>=0&&r<filtered.length&&c>=0&&c<all.length;
    const filled=(r,c)=>rawValue(filtered[r],all[c].key)!=='';
    if(layout.pair&&dr&&!jump){
      const group=physical.find(item=>item.keys.includes(active.key));
      const half=group.keys.indexOf(active.key);
      const position=clamp(row*2+half+dr+(group.keys.length===1&&dr>0?1:0),filtered.length*2);
      row=Math.floor(position/2);
      column=columnIndex.get(group.keys[position%2]||group.keys[0]);
    }else if(jump&&inside(row+dr,column+dc)){
      const inBlock=filled(row,column)&&filled(row+dr,column+dc);
      while(inside(row+dr,column+dc)){
        if(inBlock&&!filled(row+dr,column+dc))break;
        row+=dr;
        column+=dc;
        if(!inBlock&&filled(row,column))break;
      }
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
    view?.focus({preventScroll:true});
    select(filtered[row],all[column],event);
    if(!view)return;
    const top=(headerHeight+offsets[row])*scale;
    if(top<view.scrollTop+headerHeight*scale||(headerHeight+offsets[row+1])*scale>view.scrollTop+view.clientHeight){
      view.scrollTop=Math.max(0,top-headerHeight*scale);
    }
    const physicalIndex=physical.findIndex(group=>group.keys.includes(all[column].key));
    if(physicalIndex<0||(freeze&&physicalIndex===0))return;
    const left=(44+physical.slice(0,physicalIndex).reduce((width,group)=>width+group.width,0))*scale;
    const right=left+physical[physicalIndex].width*scale;
    const frozenWidth=(freeze?44+physical[0].width:0)*scale;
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
  function commit(nextMove){
    if(!editing||committing.current||composing.current)return;
    try{
      const c=all.find(c=>c.key===editing.key);
      const value=converted(editing.value,c);
      committing.current=true;
      onPatch([{id:editing.id,key:c.key,value}]);
      setEditing(null);
      setError('');
      if(nextMove?.enter)enter(editing.id,editing.key,nextMove.backwards,false);
      else if(nextMove)move(nextMove[0],nextMove[1]);
      container.current?.focus({preventScroll:true});
    }catch(e){setError(e.message);}
  }
  function selection(){if(!active||!rowIndex.has(active.id))return [];const a=anchor&&rowIndex.has(anchor.id)&&columnIndex.has(anchor.key)?anchor:active;return [Math.min(rowIndex.get(a.id),rowIndex.get(active.id)),Math.max(rowIndex.get(a.id),rowIndex.get(active.id)),Math.min(columnIndex.get(a.key),columnIndex.get(active.key)),Math.max(columnIndex.get(a.key),columnIndex.get(active.key))];}
  function physicalPosition(cell){
    const column=physical.findIndex(group=>group.keys.includes(cell.key));
    return {row:rowIndex.get(cell.id)*2+physical[column].keys.indexOf(cell.key),column};
  }
  function pairedRange(){
    if(!layout.pair||!selection().length)return null;
    const a=physicalPosition(anchor&&rowIndex.has(anchor.id)&&columnIndex.has(anchor.key)?anchor:active);
    const b=physicalPosition(active);
    return [Math.min(a.row,b.row),Math.max(a.row,b.row),Math.min(a.column,b.column),Math.max(a.column,b.column)];
  }
  function eachPairedCell(bounds,visit){
    const [top,bottom,left,right]=bounds;
    for(let r=top;r<=bottom;r++){
      for(let c=left;c<=right;c++)visit(filtered[Math.floor(r/2)],physical[c]?.columns[r%2],r-top,c-left);
    }
  }
  function pasteText(text){if(!active||!editable)return;try{const table=parseTsv(text);
    if(layout.pair){
      const start=physicalPosition(active),width=Math.max(...table.map(row=>row.length));
      if(start.row+table.length>filtered.length*2||start.column+width>physical.length)throw Error('붙여넣을 범위를 초과했습니다.');
      const patches=[];
      eachPairedCell([start.row,start.row+table.length-1,start.column,start.column+width-1],(row,c,r,i)=>{
        if(i<table[r].length&&canEdit(row,c))patches.push({id:row.id,key:c.key,value:converted(table[r][i],c)});
      });
      if(patches.length)onPatch(patches);
      setError('');
      return;
    }
    const r=rowIndex.get(active.id),c=columnIndex.get(active.key);if(table.length+r>filtered.length)throw Error('붙여넣을 행을 먼저 추가해 주세요. 홈의 셀 메뉴에서 행을 추가할 수 있습니다.');const patches=[];table.forEach((values,ri)=>values.forEach((value,ci)=>{const row=filtered[r+ri],column=all[c+ci];if(!column)throw Error('붙여넣을 열 범위를 초과했습니다.');if(canEdit(row,column))patches.push({id:row.id,key:column.key,value:converted(value,column)});}));onPatch(patches);setError('');}catch(e){setError(e.message);}}
  async function copySelection(){
    try{await popup.navigator.clipboard.writeText(selectedText());}
    catch{setError('Ctrl+C로 복사해 주세요.');}
  }
  async function cutSelection(){
    try{await popup.navigator.clipboard.writeText(selectedText());clear();}
    catch{setError('잘라내지 못했습니다. 클립보드 권한을 확인하세요.');}
  }
  async function pasteSelection(){
    try{pasteText(await popup.navigator.clipboard.readText());}
    catch{setError('셀을 선택한 후 Ctrl+V로 붙여넣어 주세요.');}
  }
  function removeSelectedRow(){
    onRemove(active.id);
    setActive(null);
  }
  function openCellMenu(event,row,column,inSelection){
    if(editing||!row||!column)return;
    event.preventDefault();
    if(!inSelection){
      const next={id:row.id,key:column.key};
      setAnchor(next);setActive(next);setNote(false);
    }
    setCellMenu(cellMenuAt(event,container.current.querySelector('td[data-active]')));
  }
  function selectedText(){
    const bounds=pairedRange();
    if(bounds){
      const output=[];
      eachPairedCell(bounds,(row,c,r)=>{(output[r]??=[]).push('"'+String(c?rawValue(row,c.key):'').replaceAll('"','""')+'"');});
      return output.map(row=>row.join('\t')).join('\n');
    }
    const range=selection();if(!range.length)return '';const [r0,r1,c0,c1]=range;return filtered.slice(r0,r1+1).map(r=>all.slice(c0,c1+1).map(c=>'"'+String(rawValue(r,c.key)).replaceAll('"','""')+'"').join('\t')).join('\n');}
  function applyChanges(changes){try{onPatch(changes);setError('');}catch(e){setError(e.message);}}
  function clear(){
    const bounds=pairedRange();
    if(bounds){
      const changes=[];
      eachPairedCell(bounds,(row,c)=>{if(canEdit(row,c))changes.push({id:row.id,key:c.key,value:''});});
      if(changes.length)applyChanges(changes);
      return;
    }
    const range=selection();if(!range.length)return;const [r0,r1,c0,c1]=range;applyChanges(filtered.slice(r0,r1+1).flatMap(row=>all.slice(c0,c1+1).filter(c=>canEdit(row,c)).map(c=>({id:row.id,key:c.key,value:''}))));}
  function fill(){const range=selection();if(!range.length)return;const [r0,r1,c0,c1]=range;applyChanges(filtered.slice(r0+1,r1+1).flatMap(row=>all.slice(c0,c1+1).filter(c=>canEdit(row,c)).map(c=>({id:row.id,key:c.key,value:typeof rawValue(filtered[r0],c.key)==='string'&&rawValue(filtered[r0],c.key).startsWith('=')?shiftExpression(rawValue(filtered[r0],c.key),(rowIndex.get(row.id)-r0)*(layout.pair?2:1),0):rawValue(filtered[r0],c.key)}))));}
  function format(patch){const range=selection();if(!range.length)return;const [r0,r1,c0,c1]=range;onFormat(filtered.slice(r0,r1+1).flatMap(row=>all.slice(c0,c1+1).map(c=>{const k=`${id}:${row.id}:${c.key}`;return {key:k,value:{...formats[k],...patch}};})));}
  const range=selection(),paired=pairedRange(),letter=active?physical.findIndex(p=>p.keys.includes(active.key)):-1;
  const addressedRow=active?rows.findIndex(r=>r.id===active.id):-1;
  const address=active&&physical[letter]&&addressedRow>=0?worksheetCellAddress(layout,physical[letter],addressedRow,active.key):'';
  const groupWidth=id==='ledger'?layout.allPhysicalColumns.slice(0,CLASSIFICATION_COLUMN_COUNT)
    .reduce((width,column)=>width+(settings.columns[column.keys[0]]??column.width),0):0;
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
    if(!position)return false;
    const column=columnIndex.get(position.key);
    if(column==null){
      pendingColumnJump.current=position;
      container.current.scrollLeft=0;
      toggleClassification(false);
    }else selectPosition(position.row,column);
    return true;
  }
  useLayoutEffect(()=>{
    const position=pendingColumnJump.current;
    if(collapsed||!position)return;
    pendingColumnJump.current=null;
    selectPosition(position.row,columnIndex.get(position.key));
  },[collapsed]);
  function toggleClassification(next){
    if(next===collapsed||editing)return;
    if(next){
      const hidden=layout.allPhysicalColumns.slice(0,CLASSIFICATION_COLUMN_COUNT).flatMap(column=>column.keys);
      const firstVisible=layout.allPhysicalColumns[CLASSIFICATION_COLUMN_COUNT].keys[0];
      const keepVisible=position=>position&&hidden.includes(position.key)?{...position,key:firstVisible}:position;
      if(active&&hidden.includes(active.key))setNote(false);
      setActive(keepVisible);
      setAnchor(keepVisible);
    }
    const view=container.current;
    const scrollLeft=view.scrollLeft;
    const offset=groupWidth*scale;
    // Keep the visible columns in place when the group is outside the viewport.
    setCollapsed(next);
    popup.requestAnimationFrame(()=>{
      if(scrollLeft>0)view.scrollLeft=Math.max(0,scrollLeft+(next?-offset:offset));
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
  const [headerMenu,setHeaderMenu]=useState(null);
  function openHeaderMenu(event,axis,key,label,size){
    if(editing||event.target.closest('.lw-size-handle'))return;
    event.preventDefault();
    const isColumn=axis==='columns';
    const name=isColumn?'열 너비':'행 높이';
    setHeaderMenu({x:event.clientX,y:event.clientY,label:label+' 메뉴',
      actions:[{label:name,run:()=>setDimension({axis,ids:[key],label,size})}]});
  }
  function rowHeading(row,label){
    const size=settings.rows[row.id]??layout.rowHeight;
    return <th className="lw-row-number lw-command-heading" style={{height:size}} onContextMenu={event=>openHeaderMenu(event,'rows',row.id,label+'행',size)}>{label}<SizeHandle axis="rows" label={label+'행'} size={size} scale={scale} onSize={value=>setSize('rows',[row.id],value)}/></th>;
  }
  function renderCell(row,c,ri,pi){const cellKey=`${id}:${row.id}:${c.key}`,style={...(id==='payroll'&&pi<7?{align:'center'}:{}),...formats[cellKey]},isActive=active?.id===row.id&&active?.key===c.key,isEditing=editing?.source!=='bar'&&editing?.id===row.id&&editing?.key===c.key,ci=columnIndex.get(c.key);const physicalRow=ri*2+physical[pi].keys.indexOf(c.key);
    const physicalEnd=physicalRow+(physical[pi].keys.length===1?1:0);
    const isSelected=paired?physicalEnd>=paired[0]&&physicalRow<=paired[1]&&pi>=paired[2]&&pi<=paired[3]
      :range.length&&ri>=range[0]&&ri<=range[1]&&ci>=range[2]&&ci<=range[3];const label=c.options?.find(o=>String(o.value)===String(row[c.key]))?.label??formatCell(c.numeric&&String(row[c.key]).startsWith('=')?n(row[c.key]):row[c.key]??'',{...(c.percent?{numberFormat:'percent'}:{}),...style,...(id==='process'&&c.numeric&&!c.percent?{decimals:0}: {})},c.numeric);const font=style.font&&style.font!=='기본 글꼴'?style.font:'맑은 고딕',size=(style.fontSize||11)*4/3,rowSize=settings.rows[row.id]??layout.rowHeight;
    return <td key={c.key} data-active={isActive||undefined} data-cell={address&&isActive?address:undefined} rowSpan={layout.pair&&physical[pi].keys.length===1?2:1} className={[c.numeric?'number':'',!canEdit(row,c)?'computed':'',isSelected?'selected':'',isActive?'active':'',style.note?'has-note':'',style.inserted?'lw-has-insert':'',pi===0&&freeze?'lw-frozen':'',id==='ledger'&&['current','currentAmount'].includes(c.key)?'lw-current-'+c.key:'',id==='cost'&&['합계','소계','차액','누계'].includes(row.group)?'lw-total-row':''].join(' ')} style={{...cellStyle(style,row[c.key]),...(id==='ledger'&&row._hasCurrentInput?{backgroundColor:'#fff0f0'}:{}),height:rowSize*(layout.pair&&physical[pi].keys.length===1?2:1)}} title={String(label)+(style.note?'\n메모: '+style.note:'')+(style.inserted?'\n삽입 항목 있음':'')} onContextMenu={e=>openCellMenu(e,row,c,isSelected)} onMouseDown={e=>{if(!isEditing&&e.button===0){lastEnter.current=null;e.preventDefault();if(editing&&String(editing.value).startsWith('=')){const input=popup.document.activeElement,start=input?.selectionStart??editing.value.length,end=input?.selectionEnd??start,ref=worksheetCellAddress(layout,physical[pi],rows.findIndex(r=>r.id===row.id),c.key);setEditing({...editing,value:editing.value.slice(0,start)+ref+editing.value.slice(end)});return;}if(editing)commit();container.current?.focus();select(row,c,e);if(!paint&&!e.shiftKey)onCellAction?.(row,c);}}} onMouseEnter={e=>{if(e.buttons===1&&!editing&&active)select(row,c,{shiftKey:true});}} onDoubleClick={()=>startEdit(row,c)}>
      {c.options&&isEditing?<select autoFocus aria-label={c.label} value={editing.value} onChange={e=>{onPatch([{id:row.id,key:c.key,value:converted(e.target.value,c)}]);setEditing(null);container.current?.focus();}} onBlur={()=>setEditing(null)}><option value="">선택</option>{c.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:null}
      {!c.options&&(isEditing||(isActive&&canEdit(row,c)))&&<input autoFocus={isEditing} lang="ko" autoComplete="off" spellCheck={false} className={isEditing?'lw-cell-input':'lw-cell-input lw-ime-ready'} aria-label={c.label} value={isEditing?editing.value:''} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={e=>{composing.current=false;startEdit(row,c,e.currentTarget.value,'input');}} onChange={e=>startEdit(row,c,e.target.value,'input')} onBlur={()=>{composing.current=false;if(isEditing)commit();}} onKeyDown={e=>{if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229||composing.current){e.stopPropagation();return;}if(!isEditing)return;e.stopPropagation();if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();if(!e.repeat)commit(e.key==='Enter'?{enter:true,backwards:e.shiftKey}:[0,e.shiftKey?-1:1]);}if(e.key==='Escape'){committing.current=true;setEditing(null);container.current?.focus();}}}/>}
      {!isEditing&&<div className="lw-cell" style={{...cellContentStyle(style),height:rowSize-5,justifyContent:style.align==='center'?'center':style.align==='left'?'flex-start':style.align==='right'?'flex-end':undefined}}><span className="lw-text" style={{maxWidth:style.wrap?'100%':undefined,flexShrink:style.wrap?1:0,wordBreak:'break-word',whiteSpace:style.wrap?'normal':'nowrap',lineHeight:'1.3',fontSize:style.wrap||style.shrink===false?size:fittedSize(label,physical[pi].width-14-(Number(style.indent)||0)*8,size,font,popup)}}>{label}</span></div>}

    </td>;
  }
  return <div className="lw-grid" onPaste={e=>{if(editing||!active)return;e.preventDefault();pasteText(e.clipboardData.getData('text/plain'));}} onCopy={e=>{if(editing||!active)return;e.preventDefault();e.clipboardData.setData('text/plain',selectedText());}}>
    <LaborWorkbookRibbon insertTools={insertTools} onUndo={onUndo} onRedo={onRedo} onDimensions={showDimensions} formulaBar={formulaBar} onFormulaBar={()=>setFormulaBar(value=>!value)} onNormalZoom={()=>onZoom?.(100)} painting={!!paint} onPaint={setPaint} onSort={id==='split'?undefined:direction=>{setSort(direction==='reset'?null:active?{key:active.key,direction}:sort);}} onCut={cutSelection} meta={meta} disabled={!editable||!active||!!editing} readonly={!editable||!!editing} canSelect={!!active} onFormat={format} onNote={()=>setNote(v=>!v)} onAdd={onAppendRow?appendRow:onAdd} onAutoSum={col?.numeric&&canEdit(selected,col)?autoSum:undefined} onRemove={onRemove&&selected&&!selected._placeholder?removeSelectedRow:null} onCopy={copySelection} onPaste={pasteSelection} onClear={clear} onFill={fill} query={query} onSearch={value=>{setQuery(value);setActive(null);container.current.scrollTop=0;}} freeze={freeze} onFreeze={()=>setFreeze(!freeze)} gridlines={gridlines} onGridlines={()=>setGridlines(!gridlines)} onPrint={printSheet} onFit={()=>onZoom?.(Math.max(30,Math.min(150,Math.floor(container.current.clientWidth/totalWidth*100))))} onFormula={()=>{setFormulaBar(true);popup.requestAnimationFrame(()=>formula.current?.focus());}}/>
    {note&&active&&<div className="sheet-note-editor"><span>{address} 셀 메모</span><textarea aria-label="셀 메모 내용" readOnly={!editable} value={meta.note||''} onChange={e=>format({note:e.target.value.slice(0,2000)})}/></div>}
    <WorkbookFormulaBar hidden={!formulaBar} address={address||(physical.length?worksheetCellAddress(layout,physical[0],0):'A1')}
      inputRef={formula} onJump={jumpToAddress} disabled={!canEdit(selected,col)} editing={Boolean(editing)}
      value={editing?.value??(selected?rawValue(selected,active.key):'')} placeholder={col?.formula||'셀을 선택하세요'}
      onChange={value=>startEdit(selected,col,value,'bar')} onCommit={()=>commit()}
      onCancel={()=>{committing.current=true;setEditing(null);container.current?.focus({preventScroll:true});}}/>
    {id==='ledger'&&<WorkbookColumnGroup collapsed={collapsed} onChange={toggleClassification} disabled={Boolean(editing)}
      gutterWidth={44*scale} groupWidth={groupWidth*scale}/>}
    {error&&<div className="sheet-error" role="alert">{error}</div>}
    <div ref={container} className={'lw-grid-scroll '+(!gridlines?'lw-no-grid':'')} tabIndex={0} onScroll={e=>{setScrollTop(e.currentTarget.scrollTop);if(filterMenu)setFilterMenu(null);}} onKeyDown={e=>{
      if(editing||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
      const command=e.ctrlKey||e.metaKey;
      const key=e.key.toLowerCase();
      if(command&&(key==='z'||key==='y')){
        e.preventDefault();
        if(key==='y'||e.shiftKey)onRedo?.();
        else onUndo?.();
        return;
      }
      if(!active)return;
      if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){
        openCellMenu(e,selected,col,true);
        return;
      }
      if(e.key!=='Enter')lastEnter.current=null;
      if(e.key==='Escape')setPaint(null);
      if((e.ctrlKey||e.metaKey)&&['b','i','u'].includes(e.key.toLowerCase())&&editable){e.preventDefault();const k={b:'bold',i:'italic',u:'underline'}[e.key.toLowerCase()];format({[k]:!meta[k]});return;}
      if((e.ctrlKey||e.metaKey)&&e.key==='a'){e.preventDefault();if(filtered.length){setAnchor({id:filtered[0].id,key:all[0].key});setActive({id:filtered.at(-1).id,key:all.at(-1).key});}return;}
      if(e.key==='F2'){e.preventDefault();startEdit(selected,col);return;}
      if(e.key==='Enter'||e.key==='Tab'){
        e.preventDefault();
        if(e.key==='Enter')enter(active.id,active.key,e.shiftKey,e.repeat);
        else move(0,e.shiftKey?-1:1);
        return;
      }
      const arrows={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
      if(arrows[e.key]){
        e.preventDefault();
        move(...arrows[e.key],e,{jump:e.ctrlKey||e.metaKey});
        return;
      }
      if((e.key==='Delete'||e.key==='Backspace')&&editable){e.preventDefault();clear();}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'){e.preventDefault();fill();}
      if(e.target.tagName!=='INPUT'&&e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&canEdit(selected,col)){e.preventDefault();startEdit(selected,col,e.key);}
    }}>
      <div className="lw-paper-layout" style={{zoom:scale}}><div>
      <table className={'lw-table lw-template lw-template-'+id+(freeze?' lw-grid-frozen':'')} style={{width:totalWidth,'--lw-row-height':layout.rowHeight+'px','--lw-header-height':layout.headers.length*28+'px','--lw-title-width':Math.max(0,Math.min(totalWidth-44,viewportWidth/scale-44))+'px'}}><colgroup><col style={{width:44}}/>{physical.map(p=><col key={p.index} style={{width:p.width}}/>)}</colgroup>
        <thead>
          <tr className="lw-letters"><th className="lw-grid-corner"/>{physical.map((p,i)=><th key={p.index} className={i===0?'lw-grid-first-heading lw-command-heading':'lw-command-heading'} onContextMenu={event=>openHeaderMenu(event,'columns',p.keys[0],excelColumn(p.index)+'열',p.width)}>{excelColumn(p.index)}<SizeHandle axis="columns" label={excelColumn(p.index)+'열'} size={p.width} scale={scale} onSize={value=>setSize('columns',[p.keys[0]],value)}/></th>)}</tr>
          <tr className="lw-document-title"><th className="lw-row-number lw-title-numbers">{Array.from({length:layout.firstRow-layout.headers.length-1},(_,i)=><div key={i}>{i+1}</div>)}</th><td colSpan={physical.length}><div className="lw-sheet-title-content"><h2>{layout.title||(id==='teams'?'시공팀 관리':id==='payments'?'노무지급 작성':id)}</h2><div><span>현장명 : {projectName}</span><span>{month} · 작성자 {author||'     '} 결재자 {approver||'     '}</span></div>{['split','expenses','adjustments'].includes(id)&&<div>■ 공 종 명 : 내장공사  ■ 업 체 명 : ㈜욱림건설</div>}</div></td></tr>
          {layout.headers.map((cells,i)=><tr key={i} className="lw-header"><th className="lw-row-number">{layout.firstRow-layout.headers.length+i}</th>{cells.map((c,j)=><th key={j} rowSpan={c.rows} colSpan={c.span} className={[c.tone,j===0&&c.span===1&&(i===0||layout.headers[0][0]?.rows===1)?'lw-grid-first-heading':''].join(' ')}>{c.label}{id==='teams'&&<button type="button" className="lw-team-filter-button"
            aria-label={c.label+' 필터'} aria-expanded={filterMenu?.column.key===physical[j].keys[0]}
            data-filtered={Boolean(columnFilters[physical[j].keys[0]])}
            onClick={event=>openFilter(event,physical[j].columns[0])}>▾</button>}</th>)}</tr>)}
        </thead>
        <tbody ref={body}>
          {start>0&&<tr className="lw-spacer" aria-hidden="true"><td colSpan={physical.length+1} style={{height:offsets[start]}}/></tr>}
          {visible.map((row,i)=>{const ri=start+i,sourceIndex=rows.findIndex(r=>r.id===row.id);if(row._heading)return <tr key={row.id} className="lw-section-row">{rowHeading(row,layout.firstRow+sourceIndex)}<td colSpan={physical.length} style={{height:offsets[ri+1]-offsets[ri]}}>{row._heading}{id==='split'&&emptySplit.counts[SPLIT_SECTIONS[row.id]]>0&&
            <button type="button" className="lw-empty-row-toggle" aria-expanded={Boolean(openSplitSections[SPLIT_SECTIONS[row.id]])}
              onClick={()=>toggleEmptySplit(SPLIT_SECTIONS[row.id])}>
              {openSplitSections[SPLIT_SECTIONS[row.id]]?'빈 행 숨기기':`빈 행 ${emptySplit.counts[SPLIT_SECTIONS[row.id]]}개 펼치기`}
            </button>}</td></tr>;return <Fragment key={row.id}><tr className={row._subtotal?'lw-subtotal-row':''}>{rowHeading(row,layout.firstRow+sourceIndex*(layout.pair?2:1))}{physical.map((p,pi)=>renderCell(row,p.columns[0],ri,pi,0))}</tr>{layout.pair&&<tr>{rowHeading(row,layout.firstRow+sourceIndex*2+1)}{physical.map((p,pi)=>p.columns[1]?renderCell(row,p.columns[1],ri,pi,1):null)}</tr>}</Fragment>;})}
          {end<filtered.length&&<tr className="lw-spacer" aria-hidden="true"><td colSpan={physical.length+1} style={{height:offsets.at(-1)-offsets[end]}}/></tr>}
          {!onAppendRow&&!filtered.length&&Array.from({length:8},(_,i)=><tr className="lw-blank-row" key={i}><th className="lw-row-number">{layout.firstRow+i}</th>{physical.map((p,j)=><td key={j} onDoubleClick={()=>onAdd?.(1)}><div style={{height:rowHeight-7}}/></td>)}</tr>)}
          {editable&&(onAppendRow||onAdd)&&<tr className="lw-team-append"><th/><td colSpan={physical.length}><div className="lw-append-button-position" style={{width:Math.max(42,Math.min(totalWidth-44,viewportWidth/scale-54))}}><button type="button" aria-label={id==='teams'?'시공팀 행 추가':id==='payments'?'노무지급 행 추가':'행 추가'} onClick={onAppendRow?appendRow:()=>onAdd(1)}>+</button></div></td></tr>}
        </tbody>
        {footer&&<tfoot><tr><th>합계</th><td colSpan={physical.length}>{footer}</td></tr></tfoot>}
      </table></div>{sidePanel}</div>
    </div>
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
    {cellMenu&&selected&&<WorksheetMenu popup={popup} menu={{...cellMenu,label:'셀 메뉴',actions:cellMenuActions({
      copy:copySelection,cut:canEdit(selected,col)&&cutSelection,paste:canEdit(selected,col)&&pasteSelection,
      clear:canEdit(selected,col)&&clear,edit:canEdit(selected,col)&&(()=>startEdit(selected,col)),
      remove:editable&&onRemove&&!selected._placeholder&&removeSelectedRow,
      format:editable&&onFormat&&(()=>setShowFormat(true)),note:()=>setNote(true),
    })}} onClose={()=>setCellMenu(null)} returnFocus={()=>(container.current?.querySelector('input.lw-ime-ready')||container.current)?.focus({preventScroll:true})}/>}
    {showFormat&&<WorkbookCellFormat meta={meta} onClose={()=>setShowFormat(false)} onSave={patch=>{
      if(Object.keys(patch).length)format(patch);
      setShowFormat(false);container.current?.focus({preventScroll:true});
    }}/>}
    {headerMenu&&<WorksheetMenu popup={popup} menu={headerMenu} onClose={()=>setHeaderMenu(null)} returnFocus={()=>container.current?.focus({preventScroll:true})}/>}
    {dimension&&<DimensionEditor target={dimension} onClose={()=>setDimension(null)} onSave={size=>{setSize(dimension.axis,dimension.ids,size);setDimension(null);container.current?.focus({preventScroll:true});}}/>}
  </div>;
}
