import {flushSync} from 'react-dom';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cellStyle, cellContentStyle, formatCell } from '../utils/laborSheetFormatting';
import { parseTsv } from '../utils/laborSheetGrid';
import { n } from '../utils/laborWorkbook';
import {excelColumn,workbookLayout} from '../utils/laborWorkbookLayout';
import LaborWorkbookRibbon from './LaborWorkbookRibbon';

const rawValue=(row,key)=>row?._inputs?.[key]??row?.[key]??'';
const widths=new Map();
function fittedSize(text,width,size,font,popup){
  const key=font+'|'+size+'|'+text;
  let measured=widths.get(key);
  if(measured==null){const canvas=popup.document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return size;ctx.font=`${size}px ${font}`;measured=ctx.measureText(String(text)).width;if(widths.size>12000)widths.clear();widths.set(key,measured);}
  return measured>width?Math.max(6,size*width/measured):size;
}
export default function LaborWorkbookGrid({id,columns,rows,editable,onPatch,onAdd,onRemove,formats={},onFormat,zoom=100,onZoom,popup,footer,month='',projectName='',author='',approver='',sidePanel,onCellAction}) {
  const [collapsed,setCollapsed]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(null),[anchor,setAnchor]=useState(null),[editing,setEditing]=useState(null),[error,setError]=useState(''),[note,setNote]=useState(false),[freeze,setFreeze]=useState(true),[gridlines,setGridlines]=useState(true),[scrollTop,setScrollTop]=useState(0),[height,setHeight]=useState(600),[printing,setPrinting]=useState(false);
  const [paint,setPaint]=useState(null),[sort,setSort]=useState(null);
  const container=useRef(null),body=useRef(null),formula=useRef(null),committing=useRef(false);
  const layout=useMemo(()=>workbookLayout(id,columns,month,collapsed),[id,columns,month,collapsed]);
  const physical=layout.physicalColumns,all=useMemo(()=>physical.flatMap(p=>p.columns),[physical]);
  const filtered=useMemo(()=>{const result=query?rows.filter(row=>all.some(col=>String(row[col.key]??'').toLowerCase().includes(query.toLowerCase()))):rows;if(!sort)return result;const numeric=all.find(c=>c.key===sort.key)?.numeric;return [...result].sort((a,b)=>(numeric?n(a[sort.key])-n(b[sort.key]):String(a[sort.key]??'').localeCompare(String(b[sort.key]??''),'ko',{numeric:true}))*(sort.direction==='asc'?1:-1));},[rows,all,query,sort]);
  const rowMap=useMemo(()=>new Map(rows.map(r=>[r.id,r])),[rows]);
  const rowIndex=useMemo(()=>new Map(filtered.map((r,i)=>[r.id,i])),[filtered]);
  const columnIndex=useMemo(()=>new Map(all.map((c,i)=>[c.key,i])),[all]);
  const selected=rowMap.get(active?.id),col=all.find(c=>c.key===active?.key),key=active?`${id}:${active.id}:${active.key}`:'',meta=formats[key]||{};
  const rowHeight=layout.rowHeight*(layout.pair?2:1),scale=zoom/100,headerHeight=170;
  const start=printing?0:Math.max(0,Math.min(Math.max(0,filtered.length-1),Math.floor(Math.max(0,scrollTop/scale-headerHeight)/rowHeight)-8));
  const end=printing?filtered.length:Math.min(filtered.length,start+Math.ceil(height/(scale*rowHeight))+20);
  const visible=filtered.slice(start,end);
  const totalWidth=44+physical.reduce((t,p)=>t+p.width,0);
  const canEdit=(row,c)=>editable&&!!row&&!!c&&!row._readonly&&!(id==='payroll'&&row._placeholder)&&!c.readonly&&(!c.canEdit||c.canEdit(row));
  useLayoutEffect(()=>{const observer=new popup.ResizeObserver(entries=>setHeight(entries[0].contentRect.height));if(container.current)observer.observe(container.current);return()=>observer.disconnect();},[popup]);
  useEffect(()=>{const before=()=>flushSync(()=>setPrinting(true)),after=()=>setPrinting(false);popup.addEventListener('beforeprint',before);popup.addEventListener('afterprint',after);return()=>{popup.removeEventListener('beforeprint',before);popup.removeEventListener('afterprint',after);};},[popup]);
  function printSheet(){flushSync(()=>setPrinting(true));popup.requestAnimationFrame(()=>popup.print());}
  function select(row,c,event){if(!row||!c)return;if(paint&&editable){const k=id+':'+row.id+':'+c.key;onFormat([{key:k,value:{...formats[k],...paint}}]);setPaint(null);}setActive({id:row.id,key:c.key});if(!event?.shiftKey)setAnchor({id:row.id,key:c.key});setNote(false);}
  function startEdit(row,c,value,source='cell'){if(source==='cell'&&onCellAction?.(row,c))return;if(row&&c&&canEdit(row,c)){committing.current=false;setEditing({id:row.id,key:c.key,source,value:value??rawValue(row,c.key)});}}
  function converted(value,c){
    if(c.options){const option=c.options.find(o=>String(o.value)===String(value)||o.label===value);if(value!==''&&!option)throw Error(c.label+': 목록에서 선택하세요.');return option?.value??'';}
    if(c.numeric&&value!==''){const result=n(value);if(c.min!=null&&result<c.min)throw Error(c.label+': '+c.min+' 이상 입력하세요.');return id==='payroll'&&String(value).trim().startsWith('=')?String(value).trim():result;}
    return String(value).slice(0,2000);
  }
  function move(dr,dc,event){if(!active||!filtered.length)return;const r=Math.max(0,Math.min(filtered.length-1,rowIndex.get(active.id)+dr)),c=Math.max(0,Math.min(all.length-1,columnIndex.get(active.key)+dc));select(filtered[r],all[c],event);const top=(headerHeight+r*rowHeight)*scale,view=container.current;if(view&&(top<view.scrollTop+headerHeight*scale||top+rowHeight*scale>view.scrollTop+view.clientHeight))view.scrollTop=Math.max(0,top-headerHeight*scale);popup.requestAnimationFrame(()=>{container.current?.querySelector('[data-active="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});});}
  function commit(nextMove){if(!editing||committing.current)return;try{const c=all.find(c=>c.key===editing.key);const value=converted(editing.value,c);committing.current=true;onPatch([{id:editing.id,key:c.key,value}]);setEditing(null);setError('');if(nextMove)move(nextMove[0],nextMove[1]);container.current?.focus();}catch(e){setError(e.message);}}
  function selection(){if(!active||!rowIndex.has(active.id))return [];const a=anchor&&rowIndex.has(anchor.id)&&columnIndex.has(anchor.key)?anchor:active;return [Math.min(rowIndex.get(a.id),rowIndex.get(active.id)),Math.max(rowIndex.get(a.id),rowIndex.get(active.id)),Math.min(columnIndex.get(a.key),columnIndex.get(active.key)),Math.max(columnIndex.get(a.key),columnIndex.get(active.key))];}
  function pasteText(text){if(!active||!editable)return;try{const table=parseTsv(text),r=rowIndex.get(active.id),c=columnIndex.get(active.key);if(table.length+r>filtered.length)throw Error('붙여넣을 행을 먼저 추가해 주세요. 삽입 메뉴에서 여러 행을 추가할 수 있습니다.');const patches=[];table.forEach((values,ri)=>values.forEach((value,ci)=>{const row=filtered[r+ri],column=all[c+ci];if(!column)throw Error('붙여넣을 열 범위를 초과했습니다.');if(canEdit(row,column))patches.push({id:row.id,key:column.key,value:converted(value,column)});}));onPatch(patches);setError('');}catch(e){setError(e.message);}}
  function selectedText(){const range=selection();if(!range.length)return '';const [r0,r1,c0,c1]=range;return filtered.slice(r0,r1+1).map(r=>all.slice(c0,c1+1).map(c=>'"'+String(rawValue(r,c.key)).replaceAll('"','""')+'"').join('\t')).join('\n');}
  function clear(){const range=selection();if(!range.length)return;const [r0,r1,c0,c1]=range;onPatch(filtered.slice(r0,r1+1).flatMap(row=>all.slice(c0,c1+1).filter(c=>canEdit(row,c)).map(c=>({id:row.id,key:c.key,value:''}))));}
  function fill(){const range=selection();if(!range.length)return;const [r0,r1,c0,c1]=range;onPatch(filtered.slice(r0+1,r1+1).flatMap(row=>all.slice(c0,c1+1).filter(c=>canEdit(row,c)).map(c=>({id:row.id,key:c.key,value:rawValue(filtered[r0],c.key)}))));}
  function format(patch){const range=selection();if(!range.length)return;const [r0,r1,c0,c1]=range;onFormat(filtered.slice(r0,r1+1).flatMap(row=>all.slice(c0,c1+1).map(c=>{const k=`${id}:${row.id}:${c.key}`;return {key:k,value:{...formats[k],...patch}};})));}
  const range=selection(),letter=active?physical.findIndex(p=>p.keys.includes(active.key)):-1;
  const address=active?excelColumn(Math.max(0,letter)+(id==='ledger'&&collapsed?6:0))+((rowIndex.get(active.id)??0)*(layout.pair?2:1)+layout.firstRow+(layout.pair&&physical[letter]?.keys.indexOf(active.key)===1?1:0)):'';
  const status=(()=>{if(!range.length)return '';const [r0,r1,c0,c1]=range;const numbers=filtered.slice(r0,r1+1).flatMap(r=>all.slice(c0,c1+1).filter(c=>c.numeric&&r[c.key]!==''&&r[c.key]!=null).map(c=>n(r[c.key]))).filter(Number.isFinite);return numbers.length?'개수 '+numbers.length+'   합계 '+formatCell(numbers.reduce((a,b)=>a+b,0))+'   평균 '+formatCell(numbers.reduce((a,b)=>a+b,0)/numbers.length):'';})();
  function renderCell(row,c,ri,pi){const cellKey=`${id}:${row.id}:${c.key}`,style={...(id==='payroll'&&pi<7?{align:'center'}:{}),...formats[cellKey]},isActive=active?.id===row.id&&active?.key===c.key,isEditing=editing?.source!=='bar'&&editing?.id===row.id&&editing?.key===c.key,ci=columnIndex.get(c.key);const isSelected=range.length&&ri>=range[0]&&ri<=range[1]&&ci>=range[2]&&ci<=range[3];const label=c.options?.find(o=>String(o.value)===String(row[c.key]))?.label??formatCell(c.numeric&&String(row[c.key]).startsWith('=')?n(row[c.key]):row[c.key]??'',{...(c.percent?{numberFormat:'percent'}:{}),...style},c.numeric);const font=style.font&&style.font!=='기본 글꼴'?style.font:'맑은 고딕',size=style.fontSize||12;
    return <td key={c.key} data-active={isActive||undefined} data-cell={address&&isActive?address:undefined} rowSpan={layout.pair&&physical[pi].keys.length===1?2:1} className={[c.numeric?'number':'',!canEdit(row,c)?'computed':'',isSelected?'selected':'',isActive?'active':'',style.note?'has-note':'',pi===0&&freeze?'lw-frozen':'',id==='cost'&&['합계','소계','차액','누계'].includes(row.group)?'lw-total-row':''].join(' ')} style={{...cellStyle(style,row[c.key]),height:layout.rowHeight*(layout.pair&&physical[pi].keys.length===1?2:1)}} title={String(label)+(style.note?'\n메모: '+style.note:'')} onMouseDown={e=>{if(!isEditing){e.preventDefault();if(editing)commit();container.current?.focus();select(row,c,e);if(!paint&&!e.shiftKey)onCellAction?.(row,c);}}} onMouseEnter={e=>{if(e.buttons===1&&!editing&&active)select(row,c,{shiftKey:true});}} onDoubleClick={()=>startEdit(row,c)}>
      {isEditing?(c.options?<select autoFocus aria-label={c.label} value={editing.value} onChange={e=>{onPatch([{id:row.id,key:c.key,value:converted(e.target.value,c)}]);setEditing(null);container.current?.focus();}} onBlur={()=>setEditing(null)}><option value="">선택</option>{c.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input autoFocus aria-label={c.label} value={editing.value} onChange={e=>setEditing({...editing,value:e.target.value})} onBlur={()=>commit()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();commit(e.key==='Enter'?[e.shiftKey?-1:1,0]:[0,e.shiftKey?-1:1]);}if(e.key==='Escape'){committing.current=true;setEditing(null);container.current?.focus();}}}/>):<div className="lw-cell" style={{...cellContentStyle(style),height:layout.rowHeight-5,justifyContent:style.align==='center'?'center':style.align==='left'?'flex-start':style.align==='right'?'flex-end':undefined}}><span className="lw-text" style={{maxWidth:style.wrap?'100%':undefined,flexShrink:style.wrap?1:0,wordBreak:'break-word',whiteSpace:style.wrap?'normal':'nowrap',lineHeight:'1.3',fontSize:style.wrap||style.shrink===false?size:fittedSize(label,physical[pi].width-14-(Number(style.indent)||0)*8,size,font,popup)}}>{label}</span></div>}
    </td>;
  }
  return <div className="lw-grid" onPaste={e=>{if(editing||!active)return;e.preventDefault();pasteText(e.clipboardData.getData('text/plain'));}} onCopy={e=>{if(editing||!active)return;e.preventDefault();e.clipboardData.setData('text/plain',selectedText());}}>
    <LaborWorkbookRibbon painting={!!paint} onPaint={setPaint} onSort={id==='split'?undefined:direction=>{setSort(direction==='reset'?null:active?{key:active.key,direction}:sort);}} onCut={async()=>{try{await popup.navigator.clipboard.writeText(selectedText());clear();}catch{setError('잘라내지 못했습니다. 클립보드 권한을 확인하세요.');}}} meta={meta} disabled={!editable||!active||!!editing} readonly={!editable} canSelect={!!active} onFormat={format} onNote={()=>setNote(v=>!v)} onAdd={onAdd} onRemove={onRemove&&selected&&!selected._placeholder?()=>{onRemove(active.id);setActive(null);}:null} onCopy={async()=>{try{await popup.navigator.clipboard.writeText(selectedText());}catch{setError('Ctrl+C로 복사해 주세요.');}}} onPaste={async()=>{try{pasteText(await popup.navigator.clipboard.readText());}catch{setError('셀을 선택한 후 Ctrl+V로 붙여넣어 주세요.');}}} onClear={clear} onFill={fill} query={query} onSearch={value=>{setQuery(value);setActive(null);container.current.scrollTop=0;}} freeze={freeze} onFreeze={()=>setFreeze(!freeze)} gridlines={gridlines} onGridlines={()=>setGridlines(!gridlines)} onPrint={printSheet} onFit={()=>onZoom?.(Math.max(30,Math.min(150,Math.floor(container.current.clientWidth/totalWidth*100))))} onFormula={()=>formula.current?.focus()}/>
    {note&&active&&<div className="sheet-note-editor"><span>{address} 셀 메모</span><textarea aria-label="셀 메모 내용" readOnly={!editable} value={meta.note||''} onChange={e=>format({note:e.target.value.slice(0,2000)})}/></div>}
    <div className="sheet-formula"><span className="sheet-address">{address||'A1'}</span><span>fx</span><input ref={formula} aria-label="선택 셀 값 또는 계산식" readOnly={!selected||!col||!canEdit(selected,col)} value={editing?.value??(selected?rawValue(selected,active.key):'')} placeholder={col?.formula||'셀을 선택하세요'} onChange={e=>startEdit(selected,col,e.target.value,'bar')} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commit();}}} onBlur={()=>commit()}/>{col?.formula&&<span className="lw-formula-caption" title={col.formula}>{col.formula}</span>}</div>
    {id==='ledger'&&<div className="lw-outline"><button aria-label="A~F열 접기" onClick={()=>{setCollapsed(true);setActive(null);}}>1</button><button aria-label="A~F열 펼치기" onClick={()=>{setCollapsed(false);setActive(null);}}>2</button><button onClick={()=>{setCollapsed(v=>!v);setActive(null);}}>{collapsed?'＋':'−'}</button><span>A~F · 공사위치·공종</span></div>}
    {error&&<div className="sheet-error" role="alert">{error}</div>}
    <div ref={container} className={'lw-grid-scroll '+(!gridlines?'lw-no-grid':'')} tabIndex={0} onScroll={e=>setScrollTop(e.currentTarget.scrollTop)} onKeyDown={e=>{
      if(editing||!active)return;
      if(e.key==='Escape')setPaint(null);
      if((e.ctrlKey||e.metaKey)&&['b','i','u'].includes(e.key.toLowerCase())&&editable){e.preventDefault();const k={b:'bold',i:'italic',u:'underline'}[e.key.toLowerCase()];format({[k]:!meta[k]});return;}
      if((e.ctrlKey||e.metaKey)&&e.key==='a'){e.preventDefault();if(filtered.length){setAnchor({id:filtered[0].id,key:all[0].key});setActive({id:filtered.at(-1).id,key:all.at(-1).key});}return;}
      if(e.key==='Enter'||e.key==='F2'){e.preventDefault();startEdit(selected,col);}
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Tab'].includes(e.key)){e.preventDefault();move(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0,e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:e.key==='Tab'?(e.shiftKey?-1:1):0,e);}
      if((e.key==='Delete'||e.key==='Backspace')&&editable){e.preventDefault();clear();}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'){e.preventDefault();fill();}
      if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&canEdit(selected,col)){e.preventDefault();startEdit(selected,col,e.key);}
    }}>
      <div className="lw-paper-layout" style={{zoom:scale}}><div>
      <table className={'lw-table lw-template lw-template-'+id} style={{width:totalWidth,'--lw-border-width':Math.max(1,Math.ceil(1/scale))+'px','--lw-row-height':layout.rowHeight+'px','--lw-header-height':layout.headers.length*28+'px'}}><colgroup><col style={{width:44}}/>{physical.map((p,i)=><col key={i} style={{width:p.width}}/>)}</colgroup>
        <thead>
          <tr className="lw-letters"><th></th>{physical.map((p,i)=><th key={i}>{excelColumn(i+(id==='ledger'&&collapsed?6:0))}</th>)}</tr>
          <tr className="lw-document-title"><th></th><td colSpan={physical.length}><h2>{layout.title||id}</h2><div><span>현장명 : {projectName}</span><span>{month} · 작성자 {author||'     '} 결재자 {approver||'     '}</span></div>{['split','expenses','adjustments'].includes(id)&&<div>■ 공 종 명 : 내장공사  ■ 업 체 명 : ㈜욱림건설</div>}</td></tr>
          {layout.headers.map((cells,i)=><tr key={i} className="lw-header" style={{'--header-top':(24+i*28)+'px'}}>{i===0&&<th rowSpan={layout.headers.length}>순번</th>}{cells.map((c,j)=><th key={j} rowSpan={c.rows} colSpan={c.span} className={c.tone}>{c.label}</th>)}</tr>)}
        </thead>
        <tbody ref={body}>
          {start>0&&<tr className="lw-spacer" aria-hidden="true"><td colSpan={physical.length+1} style={{height:start*rowHeight}}/></tr>}
          {visible.map((row,i)=>{const ri=start+i;if(row._heading)return <tr key={row.id} className="lw-section-row"><th/><td colSpan={physical.length} style={{height:rowHeight}}>{row._heading}</td></tr>;return <Fragment key={row.id}><tr className={id==='payroll'?'lw-worker-start':row._subtotal?'lw-subtotal-row':''}><th rowSpan={layout.pair?2:1}>{row._subtotal?'':id==='split'?rows.slice(0,ri+1).filter(r=>!r._heading&&!r._subtotal&&r._source===row._source).length:ri+1}</th>{physical.map((p,pi)=>renderCell(row,p.columns[0],ri,pi,0))}</tr>{layout.pair&&<tr>{physical.map((p,pi)=>p.columns[1]?renderCell(row,p.columns[1],ri,pi,1):null)}</tr>}</Fragment>;})}
          {end<filtered.length&&<tr className="lw-spacer" aria-hidden="true"><td colSpan={physical.length+1} style={{height:(filtered.length-end)*rowHeight}}/></tr>}
          {!filtered.length&&Array.from({length:8},(_,i)=><tr className="lw-blank-row" key={i}><th>{i+1}</th>{physical.map((p,j)=><td key={j} onDoubleClick={()=>onAdd?.(1)}><div style={{height:rowHeight-7}}/></td>)}</tr>)}
        </tbody>
        {footer&&<tfoot><tr><th>합계</th><td colSpan={physical.length}>{footer}</td></tr></tfoot>}
      </table></div>{sidePanel}</div>
    </div><div className="lw-selection-status"><span>{filtered.length.toLocaleString()}행 {active?address+' 선택':'준비'} {query?' · 검색 결과':''}</span><span>{status}</span>{onAdd&&<button disabled={!editable} onClick={()=>onAdd(1)}>＋ 행 추가</button>}</div>
  </div>;
}
