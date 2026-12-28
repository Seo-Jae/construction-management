import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {extraAddress} from '../utils/workbookExtras';
import {compareWorksheetSearchCells} from '../utils/workbookSearch';

const defaults={term:'',scope:'sheet',source:'input',order:'rows',direction:'down',matchCase:false,whole:false};
const preferences=new WeakMap();
const rowHeight=22;
const collator=new Intl.Collator('ko-KR',{numeric:true});
const hitKey=hit=>JSON.stringify([hit.sheet,hit.row,hit.column]);
const headers=[['sheetLabel','시트'],['address','셀'],['text','검색 결과']];

function nextMatch(cells,active,order,backward){
  const point=parseInsertAddress(active.address);
  const relative=cell=>cell.sheet===active.sheet?(point?compareWorksheetSearchCells(cell,point,order):1)
    :cell.sheetOrder-active.sheetOrder;
  return backward?cells.findLast(cell=>relative(cell)<0)??cells.at(-1):cells.find(cell=>relative(cell)>0)??cells[0];
}

function requestedScope(request,scope){
  if(request.scope)return request.scope;
  if(request.selection?.multiple)return 'selection';
  if(!request.selection&&scope==='selection')return scope;
  return request.mode==='replace'||scope==='selection'?'sheet':scope;
}

export function WorkbookFindDialog({popup,request,find,jump,activeSheet,activeCell,selection,replace,onUndo,allowWorkbook=false,onClose}){
  const saved=preferences.get(popup);
  const [mode,setMode]=useState(request.mode);
  const [options,setOptions]=useState(()=>({...defaults,...saved?.options,
    scope:requestedScope(request,allowWorkbook?saved?.options.scope??'sheet':'sheet')}));
  const [range,setRange]=useState(request.selection);
  const [more,setMore]=useState(saved?.more??true);
  const [replacement,setReplacement]=useState('');
  const [results,setResults]=useState(null),[message,setMessage]=useState(''),[selected,setSelected]=useState('');
  const [sort,setSort]=useState(null),[scrollTop,setScrollTop]=useState(0),[position,setPosition]=useState(null);
  const field=useRef(null),panel=useRef(null),drag=useRef(null),resultsViewport=useRef(null);
  const replacing=mode==='replace'&&Boolean(replace);

  function resetResults(){
    setResults(null);
    setSelected('');
    setSort(null);
    setMessage('');
    setScrollTop(0);
    if(resultsViewport.current)resultsViewport.current.scrollTop=0;
  }
  function focusInput(){
    field.current?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    setMode(request.mode);
    if(request.selection)setRange(request.selection);
    setOptions(current=>{
      const scope=requestedScope(request,current.scope);
      return scope===current.scope?current:{...current,scope};
    });
    resetResults();
    focusInput();
    field.current?.select();
  },[request]);

  useEffect(()=>{
    const keepInView=()=>setPosition(current=>current&&boundedPosition(current.x,current.y));
    popup.addEventListener('resize',keepInView);
    return ()=>popup.removeEventListener('resize',keepInView);
  },[popup]);

  function change(patch){
    if(patch.scope==='selection'){
      const selectedRange=selection();
      if(!selectedRange.areas?.length){
        setMessage('먼저 시트에서 범위를 선택해 주세요.');
        return;
      }
      setRange(selectedRange);
    }
    setOptions(current=>({...current,...patch}));
    resetResults();
  }
  function switchMode(next){
    if(next!==mode){
      setMode(next);
      if(next==='replace'&&options.scope==='workbook')change({scope:'sheet'});
      else resetResults();
    }
    focusInput();
  }
  function matches(){
    const scope=replacing&&options.scope==='workbook'?'sheet':options.scope;
    if(scope==='selection'&&(!range?.areas?.length||range.sheet!==activeSheet)){
      setMessage('현재 시트에서 범위를 다시 선택해 주세요.');
      return null;
    }
    preferences.set(popup,{options,more});
    return options.term?find({...options,scope,areas:scope==='selection'?range.areas:undefined,
      source:replacing?'input':options.source}):[];
  }
  async function openCell(cell){
    if(!await jump(cell,focusInput)){
      setMessage('현재 표시 범위에서 셀을 선택할 수 없습니다.');
      return false;
    }
    setSelected(hitKey(cell));
    return true;
  }
  function navigate(reverse=false){
    const backward=(options.direction==='up')!==reverse;
    const cells=matches();
    if(!cells)return;
    const cell=nextMatch(cells,activeCell(),options.order,backward);
    if(cell)showMatch(cell);
    else setMessage('일치하는 셀이 없습니다.');
  }
  async function showMatch(cell){
    if(await openCell(cell))setMessage((cell.sheetLabel?cell.sheetLabel+' · ':'')+extraAddress(cell));
  }
  function findAll(){
    const cells=matches();
    if(!cells)return;
    resetResults();
    setResults(cells);
    if(cells.length)setMore(false);
    setMessage(cells.length?cells.length.toLocaleString('ko-KR')+'개 셀을 찾았습니다.':'일치하는 셀이 없습니다.');
  }
  function replaceMatches(all){
    const cells=matches();
    if(!cells)return;
    const editable=cells.filter(cell=>cell.editable);
    if(!editable.length){setMessage(cells.length?'바꿀 수 있는 셀이 없습니다.':'일치하는 셀이 없습니다.');return;}
    const active=activeCell();
    const current=editable.find(cell=>cell.sheet===active.sheet&&extraAddress(cell)===active.address);
    if(!all&&!current){
      showMatch(nextMatch(editable,active,options.order,options.direction==='up'));
      return;
    }
    try{
      const count=replace(all?editable:[current],options,replacement);
      if(count===false){onClose();return;}
      resetResults();
      setMessage((count??0).toLocaleString('ko-KR')+'개 셀을 바꿨습니다.');
      if(!all&&editable.length>1){
        openCell(nextMatch(editable.filter(cell=>cell!==current),active,options.order,options.direction==='up'));
      }
    }catch(error){setMessage(error.message);}
  }
  function boundedPosition(x,y){
    const rect=panel.current?.getBoundingClientRect();
    if(!rect)return {x,y};
    return {x:Math.max(8,Math.min(popup.innerWidth-rect.width-8,x)),
      y:Math.max(8,Math.min(popup.innerHeight-rect.height-8,y))};
  }
  function beginDrag(event){
    if(event.button!==0||event.target.closest('button'))return;
    event.preventDefault();
    focusInput();
    const rect=panel.current.getBoundingClientRect();
    drag.current={pointer:event.pointerId,x:event.clientX-rect.left,y:event.clientY-rect.top};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePanel(event){
    if(drag.current?.pointer!==event.pointerId)return;
    setPosition(boundedPosition(event.clientX-drag.current.x,event.clientY-drag.current.y));
  }

  const sorted=useMemo(()=>{
    if(!results||!sort)return results;
    return [...results].sort((a,b)=>{
      const order=sort.key==='address'?compareWorksheetSearchCells(a,b):
        collator.compare(a[sort.key]??'',b[sort.key]??'');
      return order*sort.direction;
    });
  },[results,sort]);
  const start=Math.max(0,Math.floor((scrollTop-rowHeight)/rowHeight)-6);
  const stop=Math.min(sorted?.length??0,start+30);
  const tableRows=sorted?.slice(start,stop)??[];
  function sortBy(key){
    setSort(previous=>({key,direction:previous?.key===key?-previous.direction:1}));
    setScrollTop(0);
    if(resultsViewport.current)resultsViewport.current.scrollTop=0;
  }

  return <form ref={panel} className="lw-find-dialog" role="dialog" aria-label="찾기 및 바꾸기"
    style={position?{inset:'auto',left:position.x,top:position.y,margin:0}:undefined}
    onSubmit={event=>{event.preventDefault();if(options.term)navigate();}}
    onKeyDown={event=>{
      if(event.nativeEvent.isComposing||event.keyCode===229)return;
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();return;}
      if(onUndo&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&
        (event.code==='KeyZ'||event.key.toLowerCase()==='z')&&!event.target.closest('input,textarea,[contenteditable]')){
        if(!event.repeat&&onUndo()===false)return;
        event.preventDefault();event.stopPropagation();
        if(event.repeat)return;
        resetResults();
        setMessage('마지막 편집을 실행 취소했습니다.');
        return;
      }
      if(event.key==='Enter'&&event.shiftKey&&options.term){event.preventDefault();navigate(true);}
    }}>
    <header onPointerDown={beginDrag} onPointerMove={movePanel} onLostPointerCapture={()=>{drag.current=null;}}>
      <h3>찾기 및 바꾸기</h3><button type="button" aria-label="검색 창 닫기" onClick={onClose}>×</button>
    </header>
    <div className="lw-find-body">
      <div className="lw-find-modes" role="tablist" aria-label="검색 모드">
        <button type="button" role="tab" aria-selected={!replacing} onClick={()=>switchMode('find')}>찾기</button>
        {replace&&<button type="button" role="tab" aria-selected={replacing} onClick={()=>switchMode('replace')}>바꾸기</button>}
      </div>
      <label className="lw-find-field">찾을 내용<input ref={field} maxLength={255} value={options.term}
        onChange={event=>change({term:event.target.value})}/></label>
      {replacing&&<label className="lw-find-field">바꿀 내용<input value={replacement} maxLength={1000}
        onChange={event=>setReplacement(event.target.value)}/></label>}
      {more&&<div className="lw-find-options">
        <div>
          <label>범위 <select aria-label="범위" value={replacing&&options.scope==='workbook'?'sheet':options.scope}
            onChange={event=>change({scope:event.target.value})}>
            <option value="sheet">시트</option>
            <option value="selection">선택 범위</option>
            {allowWorkbook&&!replacing&&<option value="workbook">통합 문서</option>}
          </select></label>
          <label>검색 순서 <select aria-label="검색 순서" value={options.order} onChange={event=>change({order:event.target.value})}>
            <option value="rows">행 우선</option><option value="columns">열 우선</option>
          </select></label>
          {!replacing&&<label>찾는 위치 <select aria-label="찾는 위치" value={options.source} onChange={event=>change({source:event.target.value})}>
            <option value="input">수식</option><option value="values">표시값</option><option value="notes">메모</option>
          </select></label>}
        </div>
        <div>
          <label className="lw-find-check"><input type="checkbox" checked={options.matchCase}
            onChange={event=>change({matchCase:event.target.checked})}/> 대/소문자 구분</label>
          <label className="lw-find-check"><input type="checkbox" checked={options.whole}
            onChange={event=>change({whole:event.target.checked})}/> 셀 내용 전체 일치</label>
          <label>검색 방향 <select aria-label="검색 방향" value={options.direction} onChange={event=>change({direction:event.target.value})}>
            <option value="down">아래</option><option value="up">위</option>
          </select></label>
        </div>
      </div>}
      {!more&&Boolean(sorted?.length)&&<div ref={resultsViewport} className="lw-find-results"
        onScroll={event=>setScrollTop(event.currentTarget.scrollTop)}>
        <table aria-label="검색 결과">
          <thead><tr>{headers.map(([key,label])=><th key={key} scope="col"
            aria-sort={sort?.key===key?(sort.direction===1?'ascending':'descending'):'none'}>
            <button type="button" onClick={()=>sortBy(key)}>{label}{sort?.key===key?(sort.direction===1?' ↑':' ↓'):''}</button>
          </th>)}</tr></thead>
          <tbody>
            {start>0&&<tr aria-hidden="true" style={{height:start*rowHeight}}><td colSpan={3}/></tr>}
            {tableRows.map(cell=><tr key={hitKey(cell)} data-selected={selected===hitKey(cell)||undefined}
              onClick={()=>openCell(cell)}>
              <td>{cell.sheetLabel}</td>
              <td><button type="button" onClick={event=>{event.stopPropagation();openCell(cell);}}
                aria-label={[cell.sheetLabel,extraAddress(cell),cell.text].filter(Boolean).join(' ')}>
                {extraAddress(cell)}</button></td>
              <td title={cell.text}>{cell.text}</td>
            </tr>)}
            {stop<sorted.length&&<tr aria-hidden="true" style={{height:(sorted.length-stop)*rowHeight}}><td colSpan={3}/></tr>}
          </tbody>
        </table>
      </div>}
      <output role="status">{message||(!more&&options.scope==='selection'?'선택 범위에 적용합니다.':'')}</output>
    </div>
    <footer>
      <button className="lw-find-expand" type="button" aria-expanded={more}
        onClick={()=>{setMore(open=>!open);setScrollTop(0);}}>검색 옵션 {more?'▴':'▾'}</button>
      {replacing?<>
      <button type="button" disabled={!options.term} onClick={()=>replaceMatches(true)}>모두 바꾸기</button>
      <button type="button" disabled={!options.term} onClick={()=>replaceMatches(false)}>바꾸기</button>
    </>:<button type="button" disabled={!options.term} onClick={findAll}>모두 찾기</button>}
      <button type="submit" className="primary" disabled={!options.term}>다음 찾기</button>
      <button type="button" onClick={onClose}>닫기</button>
    </footer>
  </form>;
}

export function WorkbookGoToDialog({initialAddress,jump,onClose}){
  const [address,setAddress]=useState(initialAddress),[error,setError]=useState('');
  return <div className="sheet-dialog-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form className="sheet-dialog lw-go-to-dialog" role="dialog" aria-modal="true" aria-label="이동"
      onSubmit={event=>{
        event.preventDefault();
        if(jump(address.trim())===false)setError('셀 주소를 확인해 주세요. 예를 들어 A5 또는 A5:D10을 입력하세요.');
        else onClose();
      }} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}}}>
      <header><h3>이동</h3></header>
      <label>셀 주소 또는 범위<input autoFocus value={address} maxLength={100} onFocus={event=>event.target.select()}
        onChange={event=>{setAddress(event.target.value);setError('');}}/></label>
      <output role="status">{error}</output>
      <footer><button type="submit" className="primary" disabled={!address.trim()}>확인</button><button type="button" onClick={onClose}>취소</button></footer>
    </form>
  </div>;
}
