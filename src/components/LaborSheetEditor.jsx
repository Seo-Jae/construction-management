import LaborStandardsPanel from './LaborStandardsPanel';
import { STANDARD_FIELDS, normalizeStandardRows, standardIssues } from '../config/laborStatementStandards';
import { useEffect, useRef, useState } from 'react';
import { COLUMNS, MAX_ROWS, NUMBER_KEYS, amountFor, createStatementWorkbook, readStatementWorkbook } from '../utils/laborStatementExcel';
import { bounds, copyCells, emptyRow, isAmount, parseTsv, pasteCells } from '../utils/laborSheetGrid';

const widths = COLUMNS.map(([key]) => key === 'specification' ? 260 : key === 'item_name' ? 180 : key === 'note' ? 180 : 110);
const letters = COLUMNS.map((_,i)=>String.fromCharCode(65+i));
function calculate(rows) {
  return rows.map(row => {
    const next={...row};
    for (const prefix of ['contract','execution']) {
      try {
        const normalized={};
        for(const key of NUMBER_KEYS.filter(key=>key.startsWith(prefix))) {
          const text=String(row[key]??'').replaceAll(',','');
          if(!/^\d+(\.\d{1,4})?$/.test(text)) throw new Error('incomplete');
          normalized[key]=Number(text);
        }
        next[prefix+'_amount']=amountFor(normalized,prefix);
      } catch { next[prefix+'_amount']=''; }
    }
    return next;
  });
}

export default function LaborSheetEditor({ popup, projectName, initialRows, canManage, onAccept, onClose }) {
  const [rows,setRows]=useState(()=>calculate(initialRows.length ? initialRows : Array.from({length:30},emptyRow)));
  const [anchor,setAnchor]=useState({r:0,c:0});
  const [end,setEnd]=useState({r:0,c:0});
  const [editing,setEditing]=useState(null);
  const [pickerSearch,setPickerSearch]=useState('');
  const [dirty,setDirty]=useState(false);
  const [errors,setErrors]=useState([]);
  const [busy,setBusy]=useState(false);
  const [top,setTop]=useState(0);
  const [undo,setUndo]=useState([]);
  const [redo,setRedo]=useState([]);
  const viewport=useRef(null);
  const dragging=useRef(false);
  const skipBlur=useRef(false);
  const range=bounds(anchor,end);
  const start=Math.max(0,Math.floor(top/28)-5);
  const stop=Math.min(rows.length,start+65);

  useEffect(()=>{
    const warn=event=>{if(dirty){event.preventDefault();event.returnValue='';}};
    const release=()=>{dragging.current=false;};
    popup.addEventListener('beforeunload',warn); popup.addEventListener('mouseup',release);
    return ()=>{popup.removeEventListener('beforeunload',warn);popup.removeEventListener('mouseup',release);};
  },[popup,dirty]);
  function change(next) {
    if(!canManage || busy) return;
    next=normalizeStandardRows(next);
    const violations=next.flatMap((row,r)=>standardIssues(row).map(issue=>(r+1)+'행: '+issue.message));
    if(violations.length){setErrors(violations.slice(0,10));return false;}
    setUndo(history=>[...history.slice(-19),rows]);setRedo([]);
    setRows(calculate(next));setDirty(true);setErrors([]);return true;
  }
  function history(back) {
    const source=back?undo:redo;
    if(!source.length || !canManage || busy) return;
    (back?setRedo:setUndo)(previous=>[...previous.slice(-19),rows]);
    setRows(source.at(-1)); (back?setUndo:setRedo)(source.slice(0,-1));setDirty(true);setEditing(null);
    setAnchor({r:0,c:0});setEnd({r:0,c:0});setTop(0);viewport.current.scrollTop=0;viewport.current.focus();
  }
  function move(r,c,extend=false) {
    const next={r:Math.max(0,Math.min(rows.length-1,r)),c:Math.max(0,Math.min(19,c))};
    if(!extend)setAnchor(next);setEnd(next);
    const scroller=viewport.current;
    const visibleHeight=scroller.clientHeight-82;
    if(next.r*28<scroller.scrollTop)scroller.scrollTop=next.r*28;
    else if((next.r+1)*28>scroller.scrollTop+visibleHeight)scroller.scrollTop=(next.r+1)*28-visibleHeight;
    const left=48+widths.slice(0,next.c).reduce((a,b)=>a+b,0);
    if(left<scroller.scrollLeft+48)scroller.scrollLeft=left-48;
    else if(left+widths[next.c]>scroller.scrollLeft+scroller.clientWidth)scroller.scrollLeft=left+widths[next.c]-scroller.clientWidth;
    scroller.focus({preventScroll:true});
  }
  function beginEdit(value) {
    if(!canManage||busy||isAmount(end.c))return;
    if(STANDARD_FIELDS[COLUMNS[end.c][0]]){setPickerSearch(value??'');popup.document.querySelector('.standards-search')?.focus();return;}
    skipBlur.current=false;
    setEditing({r:end.r,c:end.c,value:value??String(rows[end.r][COLUMNS[end.c][0]]??'')});
  }
  function commitEdit(dr=0,dc=0) {
    if(!editing)return;
    skipBlur.current=true;
    try { change(pasteCells(rows,editing,[[editing.value]])); } catch(error) { setErrors([error.message]); }
    setEditing(null);
    move(editing.r+dr,editing.c+dc);
  }
  function keyDown(event) {
    if(editing || event.target.tagName==='INPUT')return;
    const ctrl=event.ctrlKey||event.metaKey;
    if(ctrl&&event.key.toLowerCase()==='z'){event.preventDefault();history(!event.shiftKey);return;}
    if(ctrl&&event.key.toLowerCase()==='y'){event.preventDefault();history(false);return;}
    if(ctrl&&event.key.toLowerCase()==='a'){event.preventDefault();setAnchor({r:0,c:0});setEnd({r:rows.length-1,c:19});return;}
    const delta={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],Tab:[0,event.shiftKey?-1:1],Enter:[event.shiftKey?-1:1,0]}[event.key];
    if(delta){event.preventDefault();move(end.r+delta[0],end.c+delta[1],event.shiftKey&&event.key.startsWith('Arrow'));return;}
    if(event.key==='F2'){event.preventDefault();beginEdit();return;}
    if(event.key==='Delete'||event.key==='Backspace') {
      if(!canManage)return;event.preventDefault();
      const next=rows.map((row,r)=>{const copy={...row};if(r>=range.r0&&r<=range.r1)for(let c=range.c0;c<=range.c1;c++)if(!isAmount(c))copy[COLUMNS[c][0]]='';return copy;});change(next);return;
    }
    if(event.key.length===1&&!ctrl&&!event.altKey){event.preventDefault();beginEdit(event.key);}
  }
  async function accept() {
    setBusy(true);setErrors([]);
    try {
      const workbook=await createStatementWorkbook(projectName,rows);
      const result=await readStatementWorkbook(await workbook.xlsx.writeBuffer(),projectName);
      if(result.errors.length){setErrors(result.errors);return;}
      onAccept(result);setDirty(false);onClose();
    } catch(error){setErrors([error.message]);}
    finally{setBusy(false);}
  }
  function selectStandard(code) {
    const key=COLUMNS[end.c][0];
    const next=rows.map((row,r)=>{
      if(r<range.r0||r>range.r1)return row;
      const value={...row,[key]:code};
      if(code&&!value.composition&&key==='process')value.composition='단독';
      if(code&&!value.composition&&key.startsWith('process_'))value.composition='복합';
      return value;
    });
    if(change(next)) { setPickerSearch(''); viewport.current.focus({preventScroll:true}); }
  }
  function close() {if(dirty&&!popup.confirm('작성 중인 변경사항을 버리고 닫을까요?'))return;setDirty(false);onClose();}
  return <div className="sheet-app">
    <header className="sheet-title"><div><strong>계약·실행내역</strong><span>{projectName}</span></div><span>시험모델 {dirty?'· 수정 중':''}</span></header>
    <div className="sheet-toolbar">
      <button disabled={!canManage||busy||rows.length>=MAX_ROWS} onClick={()=>change([...rows,...Array.from({length:Math.min(20,MAX_ROWS-rows.length)},emptyRow)])}>＋ 행 추가</button>
      <button disabled={!canManage||busy} onClick={()=>{change(rows.filter((_,r)=>r<range.r0||r>range.r1).length?rows.filter((_,r)=>r<range.r0||r>range.r1):[emptyRow()]);move(0,0);}}>선택 행 삭제</button>
      <button disabled={!undo.length||busy} onClick={()=>history(true)}>↶ 실행 취소</button>
      <button disabled={!redo.length||busy} onClick={()=>history(false)}>↷ 다시 실행</button>
      <span className="spacer" /><button onClick={close} disabled={busy}>닫기</button>
      <button className="primary" onClick={accept} disabled={!canManage||busy||Boolean(editing)}>{busy?'검토 중…':'검토 반영'}</button>
    </div>
    <div className="sheet-formula"><span className="sheet-address">{letters[end.c]}{end.r+1}</span><span>fx</span><span className="sheet-value">{editing?.value??rows[end.r]?.[COLUMNS[end.c][0]]??''}</span></div>
    {errors.length>0&&<div className="sheet-error" role="alert">{errors.map((error,i)=><div key={i}>{error}</div>)}</div>}
    <div className="sheet-workspace">
    <div ref={viewport} className="sheet-scroll" tabIndex={0} role="grid" aria-label="계약 실행내역 편집" aria-rowcount={rows.length} aria-colcount={20}
      onScroll={event=>setTop(event.currentTarget.scrollTop)} onKeyDown={keyDown}
      onCopy={event=>{if(editing)return;event.preventDefault();event.clipboardData.setData('text/plain',copyCells(rows,range));}}
      onPaste={event=>{if(editing||!canManage||busy)return;event.preventDefault();try{change(pasteCells(rows,{r:range.r0,c:range.c0},parseTsv(event.clipboardData.getData('text/plain'))));}catch(error){setErrors([error.message]);}}}>
      <table className="sheet-table"><colgroup><col style={{width:48}}/>{widths.map((width,i)=><col key={i} style={{width}}/>)}</colgroup>
        <thead><tr><th className="row-number"/>{letters.map(letter=><th key={letter}>{letter}</th>)}</tr>
          <tr><th className="row-number"/><th colSpan={9}>품목 정보</th><th className="contract" colSpan={5}>계약내역</th><th className="execution" colSpan={5}>실행내역</th><th>비고</th></tr>
          <tr><th className="row-number">번호</th>{COLUMNS.map(([key,label],c)=><th key={key} className={c>=9&&c<=13?'contract':c>=14&&c<=18?'execution':''}>{label.replace(/^(계약|실행) /,'')}</th>)}</tr>
        </thead><tbody>
          {start>0&&<tr className="pad"><td colSpan={21} style={{height:start*28}}/></tr>}
          {rows.slice(start,stop).map((row,index)=>{const r=start+index;return <tr key={r}><th className="row-number">{r+1}</th>
            {COLUMNS.map(([key],c)=>{
              const active=end.r===r&&end.c===c;
              const selected=r>=range.r0&&r<=range.r1&&c>=range.c0&&c<=range.c1;
              const edit=editing?.r===r&&editing?.c===c;
              return <td key={key} role="gridcell" aria-selected={selected}
                title={STANDARD_FIELDS[key]?.items.find(item=>item.code===row[key])?.label}
                className={[STANDARD_FIELDS[key]?'standard-cell':'',c>=9&&c<=18?'number':'',isAmount(c)?'calculated':'',selected?'selected':'',active?'active':''].join(' ')}
                onMouseDown={event=>{if(edit)return;setPickerSearch('');event.preventDefault();if(editing)commitEdit();if(!event.shiftKey)setAnchor({r,c});setEnd({r,c});dragging.current=true;viewport.current.focus({preventScroll:true});}}
                onMouseEnter={()=>{if(dragging.current)setEnd({r,c});}}
                onDoubleClick={()=>{if(STANDARD_FIELDS[key]){setPickerSearch('');popup.document.querySelector('.standards-search')?.focus();return;}if(canManage&&!busy&&!isAmount(c)){skipBlur.current=false;setEditing({r,c,value:String(row[key]??'')});}}}>
                {edit?<input autoFocus aria-label={letters[c]+(r+1)} value={editing.value} onChange={event=>setEditing({...editing,value:event.target.value})}
                  onBlur={()=>{if(skipBlur.current){skipBlur.current=false;return;}commitEdit();}} onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();skipBlur.current=true;setEditing(null);viewport.current.focus();}else if(event.key==='Enter'||event.key==='Tab'){event.preventDefault();commitEdit(event.key==='Enter'?(event.shiftKey?-1:1):0,event.key==='Tab'?(event.shiftKey?-1:1):0);}}}/>
                  : typeof row[key]==='number'?row[key].toLocaleString('ko-KR',{maximumFractionDigits:4}):row[key]}
              </td>;
            })}</tr>;})}
          {stop<rows.length&&<tr className="pad"><td colSpan={21} style={{height:(rows.length-stop)*28}}/></tr>}
        </tbody></table>
    </div>
    {STANDARD_FIELDS[COLUMNS[end.c][0]] && <LaborStandardsPanel key={COLUMNS[end.c][0]} fieldKey={COLUMNS[end.c][0]} row={rows[end.r]||{}} cellAddress={letters[end.c]+(end.r+1)}
      selectionCount={range.r1-range.r0+1} canManage={canManage} busy={busy} onSelect={selectStandard} onClear={()=>selectStandard('')}
      query={pickerSearch} onQuery={setPickerSearch} />}
    </div>
    <footer className="sheet-footer"><span className="sheet-tab">계약·실행내역</span><span>{canManage?'편집 가능':'읽기 전용'} · {range.r1-range.r0+1}행 × {range.c1-range.c0+1}열 선택</span></footer>
  </div>;
}
