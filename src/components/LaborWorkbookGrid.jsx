import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import LaborSheetFormatting from './LaborSheetFormatting';
import { cellStyle, formatCell } from '../utils/laborSheetFormatting';
import { parseTsv } from '../utils/laborSheetGrid';
import { n } from '../utils/laborWorkbook';

export default function LaborWorkbookGrid({id,columns:allColumns,rows,editable,onPatch,onAdd,onRemove,formats={},onFormat,zoom=100,popup,footer}) {
  const [collapsed,setCollapsed]=useState(false);
  const columns=id==='ledger'&&collapsed?allColumns.slice(6):allColumns;
  const [page,setPage]=useState(0),[query,setQuery]=useState(''),[active,setActive]=useState(null),[anchor,setAnchor]=useState(null),[editing,setEditing]=useState(null),[error,setError]=useState(''),[note,setNote]=useState(false);
  const container=useRef(null), skipBlur=useRef(false);
  const filtered=useMemo(()=>query?rows.filter(row=>columns.some(col=>String(row[col.key]??'').toLowerCase().includes(query.toLowerCase()))):rows,[rows,columns,query]);
  const pages=Math.max(1,Math.ceil(filtered.length/60)),currentPage=Math.min(page,pages-1),visible=filtered.slice(currentPage*60,(currentPage+1)*60);
  const selected=active?rows.find(row=>row.id===active.id):null;
  const key=active?`${id}:${active.id}:${active.key}`:'';
  const meta=formats[key]||{};
  const col=columns.find(c=>c.key===active?.key);
  const canEdit=(row,c)=>editable&&!c.readonly&&(!c.canEdit||c.canEdit(row));
  useLayoutEffect(()=>{
    const spans=Array.from(container.current?.querySelectorAll('.lw-text')||[]);
    spans.forEach(s=>s.style.fontSize='');
    const sizes=spans.map(s=>{const available=s.parentElement.clientWidth,actual=s.scrollWidth;return actual>available&&available?parseFloat(popup.getComputedStyle(s).fontSize)*available/actual*0.98:null;});
    spans.forEach((s,i)=>{if(sizes[i])s.style.fontSize=sizes[i]+'px';});
  },[visible,formats,zoom,popup]);
  function select(row,c,event){setActive({id:row.id,key:c.key});if(!event?.shiftKey)setAnchor({id:row.id,key:c.key});setNote(false);}
  function start(row,c){if(canEdit(row,c))setEditing({id:row.id,key:c.key,value:row[c.key]??''});}
  function converted(value,c){
    if(c.options){const option=c.options.find(o=>String(o.value)===String(value)||o.label===value);if(value!==''&&!option)throw Error(c.label+': 목록에서 선택하세요.');return option?.value??'';}
    if(c.numeric&&value!==''){const result=n(value);if(c.min!=null&&result<c.min)throw Error(c.label+': '+c.min+' 이상 입력하세요.');return result;}
    return String(value).slice(0,2000);
  }
  function commit(){if(!editing)return;try{const c=columns.find(c=>c.key===editing.key);onPatch([{id:editing.id,key:c.key,value:converted(editing.value,c)}]);setEditing(null);setError('');}catch(e){setError(e.message);}}
  function selection(){if(!active)return [];const a=anchor||active,r0=filtered.findIndex(r=>r.id===a.id),r1=filtered.findIndex(r=>r.id===active.id),c0=columns.findIndex(c=>c.key===a.key),c1=columns.findIndex(c=>c.key===active.key);return [Math.min(r0,r1),Math.max(r0,r1),Math.min(c0,c1),Math.max(c0,c1)];}
  function paste(event){if(editing||!active||!editable)return;const text=event.clipboardData?.getData('text/plain');if(!text)return;event.preventDefault();try{const table=parseTsv(text),r=filtered.findIndex(row=>row.id===active.id),c=columns.findIndex(col=>col.key===active.key);if(table.length+r>filtered.length)throw Error('붙여넣을 행을 먼저 추가해 주세요.');const patches=[];table.forEach((values,ri)=>values.forEach((value,ci)=>{const row=filtered[r+ri],column=columns[c+ci];if(!column)throw Error('붙여넣을 열 범위를 초과했습니다.');if(canEdit(row,column))patches.push({id:row.id,key:column.key,value:converted(value,column)});}));onPatch(patches);setError('');}catch(e){setError(e.message);}}
  function copy(event){if(editing||!active)return;const [r0,r1,c0,c1]=selection();event.clipboardData.setData('text/plain',filtered.slice(r0,r1+1).map(r=>columns.slice(c0,c1+1).map(c=>r[c.key]??'').join('\t')).join('\n'));event.preventDefault();}
  const range=selection();
  return <div className="lw-grid" onPaste={paste} onCopy={copy}>
    <div className="sheet-toolbar"><input aria-label="표 검색" placeholder="검색" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setActive(null);}}/>
      {onAdd&&<button disabled={!editable} onClick={onAdd}>＋ 행 추가</button>}{onRemove&&<button disabled={!editable||!active} onClick={()=>{onRemove(active.id);setActive(null);}}>선택 행 삭제</button>}
      {id==='ledger'&&<><button aria-label="A~F열 접기" onClick={()=>{setCollapsed(true);setActive(null);}}>1</button><button aria-label="A~F열 펼치기" onClick={()=>{setCollapsed(false);setActive(null);}}>2</button><button onClick={()=>{setCollapsed(v=>!v);setActive(null);}}>{collapsed?'＋':'−'} A~F 공사위치·공종</button></>}
      <span className="spacer"/><span>{filtered.length.toLocaleString()}행</span><button disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>이전</button><span>{currentPage+1} / {pages}</span><button disabled={currentPage>=pages-1} onClick={()=>setPage(currentPage+1)}>다음</button>
    </div>
    <div className="lw-format"><LaborSheetFormatting meta={meta} disabled={!editable||!active} onFormat={patch=>onFormat(key,{...meta,...patch})} onNote={()=>setNote(v=>!v)}/></div>
    {note&&active&&<div className="sheet-note-editor"><span>셀 메모</span><textarea aria-label="셀 메모 내용" readOnly={!editable} value={meta.note||''} onChange={e=>onFormat(key,{...meta,note:e.target.value.slice(0,2000)})}/></div>}
    <div className="sheet-formula"><span className="sheet-address">{col?.label||'셀 선택'}</span><span className="sheet-value">{col?.formula|| (selected?String(selected[active.key]??''):'')}</span>{col?.readonly&&<span className="sheet-save-hint">자동 연동</span>}</div>
    {error&&<div className="sheet-error" role="alert">{error}</div>}
    <div ref={container} className="lw-grid-scroll" tabIndex={0} onKeyDown={e=>{
      if(editing)return;if(!active)return;
      if(e.key==='Enter'||e.key==='F2'){e.preventDefault();start(selected,col);}
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Tab'].includes(e.key)){e.preventDefault();let r=filtered.findIndex(row=>row.id===active.id),c=columns.findIndex(col=>col.key===active.key);if(e.key==='ArrowLeft')c--;if(e.key==='ArrowRight'||e.key==='Tab')c++;if(e.key==='ArrowUp')r--;if(e.key==='ArrowDown')r++;r=Math.max(0,Math.min(filtered.length-1,r));c=Math.max(0,Math.min(columns.length-1,c));select(filtered[r],columns[c],e);setPage(Math.floor(r/60));}
      if((e.key==='Delete'||e.key==='Backspace')&&editable){e.preventDefault();const [r0,r1,c0,c1]=selection();onPatch(filtered.slice(r0,r1+1).flatMap(row=>columns.slice(c0,c1+1).filter(c=>canEdit(row,c)).map(c=>({id:row.id,key:c.key,value:''}))));}
    }}>
      <table className="lw-table" style={{width:44+columns.reduce((total,c)=>total+(c.width||120),0),zoom:zoom/100}}><colgroup><col style={{width:44}}/>{columns.map(c=><col key={c.key} style={{width:c.width||120}}/>)}</colgroup>
        <thead><tr><th>번호</th>{columns.map(c=><th key={c.key} title={c.formula||c.label}>{c.label}</th>)}</tr></thead>
        <tbody>{visible.map((row,ri)=><tr key={row.id}><th>{currentPage*60+ri+1}</th>{columns.map((c,ci)=>{
          const cellKey=`${id}:${row.id}:${c.key}`,style=formats[cellKey]||{},isActive=active?.id===row.id&&active?.key===c.key,isEditing=editing?.id===row.id&&editing?.key===c.key;
          const isSelected=range.length&&currentPage*60+ri>=range[0]&&currentPage*60+ri<=range[1]&&ci>=range[2]&&ci<=range[3];
          const label=c.options?.find(o=>String(o.value)===String(row[c.key]))?.label??formatCell(row[c.key]??'',{...(c.percent?{numberFormat:'percent'}:{}),...style},c.numeric);
          return <td key={c.key} className={[c.numeric?'number':'',!canEdit(row,c)?'computed':'',isSelected?'selected':'',isActive?'active':'',style.note?'has-note':''].join(' ')} style={cellStyle(style)} title={String(label)+(style.note?'\n메모: '+style.note:'')} onMouseDown={e=>{if(!isEditing){e.preventDefault();container.current?.focus();select(row,c,e);}}} onDoubleClick={()=>start(row,c)}>
            {isEditing?(c.options?<select autoFocus aria-label={c.label} value={editing.value} onChange={e=>{onPatch([{id:row.id,key:c.key,value:converted(e.target.value,c)}]);setEditing(null);}} onBlur={()=>setEditing(null)}><option value="">선택</option>{c.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input autoFocus aria-label={c.label} value={editing.value} onChange={e=>setEditing({...editing,value:e.target.value})} onBlur={()=>{if(skipBlur.current){skipBlur.current=false;return;}commit();}} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();skipBlur.current=true;commit();}if(e.key==='Escape'){skipBlur.current=true;setEditing(null);}}}/>):<div className="lw-cell" style={{justifyContent:style.align==='center'?'center':style.align==='left'?'flex-start':style.align==='right'?'flex-end':undefined}}><span className="lw-text">{label}</span></div>}
          </td>;
        })}</tr>)}</tbody>
      </table>{!rows.length&&<div className="lw-empty">입력된 자료가 없습니다.{onAdd?' 행 추가로 작성을 시작하세요.':''}</div>}
    </div>{footer&&<div className="lw-totals">{footer}</div>}
  </div>;
}
