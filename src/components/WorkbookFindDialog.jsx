import {useRef,useState} from 'react';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {extraAddress} from '../utils/workbookExtras';

const displayLimit=200;
const defaults={term:'',source:'values',matchCase:false,whole:false};
const lastSearch=new WeakMap();

export function WorkbookFindDialog({popup,initialMode,activeAddress,find,jump,replace,onClose}){
  const [mode,setMode]=useState(initialMode);
  const [options,setOptions]=useState(()=>{
    const previous=lastSearch.get(popup);
    return {...defaults,...previous?.options,source:initialMode==='replace'?'input':
      previous?.mode==='find'?previous.options.source:'values'};
  });
  const [replacement,setReplacement]=useState('');
  const [results,setResults]=useState(null),[message,setMessage]=useState('');
  const field=useRef(null);
  const current=useRef(activeAddress);
  function change(patch){
    setOptions({...options,...patch});setResults(null);setMessage('');
  }
  function matches(){
    lastSearch.set(popup,{options,mode});
    return options.term?find(options):[];
  }
  function open(cell){
    jump(cell);
    current.current=extraAddress(cell);
    field.current?.focus({preventScroll:true});
  }
  function next(cells,after=current.current,backward=false){
    const point=parseInsertAddress(after);
    if(!point)return backward?cells.at(-1):cells[0];
    const following=cell=>cell.row-point.row||cell.column-point.column;
    return backward?cells.findLast(cell=>following(cell)<0)??cells.at(-1)
      :cells.find(cell=>following(cell)>0)??cells[0];
  }
  function navigate(backward=false){
    const cells=matches(),cell=next(cells,current.current,backward);
    if(cell){open(cell);setMessage('');}
    else setMessage('일치하는 셀이 없습니다.');
  }
  function replaceMatches(all){
    const cells=matches();
    const editable=cells.filter(cell=>cell.editable);
    if(!editable.length){setMessage(cells.length?'바꿀 수 있는 셀이 없습니다.':'일치하는 셀이 없습니다.');return;}
    const targets=all?editable:[editable.find(cell=>extraAddress(cell)===current.current)??next(editable)];
    try{
      const count=replace(targets,options,replacement);
      if(count===false){onClose();return;}
      setResults(null);
      setMessage(count.toLocaleString('ko-KR')+'개 셀을 바꿨습니다.');
      if(!all)open(targets[0]);
    }catch(error){setMessage(error.message);}
  }
  return <div className="sheet-dialog-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form className="sheet-dialog lw-find-dialog" role="dialog" aria-modal="true" aria-label="찾기 및 바꾸기"
      onSubmit={event=>{event.preventDefault();navigate();}} onKeyDown={event=>{
        if(event.nativeEvent.isComposing)return;
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}
        if(event.key==='Enter'&&event.shiftKey){event.preventDefault();navigate(true);}
      }}>
      <header><h3>찾기 및 바꾸기</h3></header>
      {replace&&<div className="lw-find-modes" role="group" aria-label="검색 모드">
        <button type="button" aria-pressed={mode==='find'} onClick={()=>{setMode('find');change({source:'values'});}}>찾기</button>
        <button type="button" aria-pressed={mode==='replace'} onClick={()=>{setMode('replace');change({source:'input'});}}>바꾸기</button>
      </div>}
      <label>찾을 내용<input ref={field} autoFocus maxLength={255} value={options.term}
        onFocus={event=>{if(event.target.value===lastSearch.get(popup)?.options.term)event.target.select();}}
        onChange={event=>change({term:event.target.value})}/></label>
      {mode==='replace'&&<label>바꿀 내용<input value={replacement} maxLength={1000} onChange={event=>setReplacement(event.target.value)}/></label>}
      <div className="lw-find-options">
        <label><input type="checkbox" checked={options.matchCase} onChange={event=>change({matchCase:event.target.checked})}/> 대/소문자 구분</label>
        <label><input type="checkbox" checked={options.whole} onChange={event=>change({whole:event.target.checked})}/> 셀 내용 전체 일치</label>
        {mode==='find'&&<label>찾는 위치 <select value={options.source} onChange={event=>change({source:event.target.value})}>
          <option value="values">값</option><option value="input">수식과 입력값</option>
        </select></label>}
      </div>
      <div className="lw-find-results" aria-label="검색 결과">
        {results?.slice(0,displayLimit).map(cell=><button key={extraAddress(cell)} type="button" onClick={()=>open(cell)}>
          <strong>{extraAddress(cell)}</strong><span>{cell.text}</span>
        </button>)}
      </div>
      <output role="status">{message}</output>
      <footer>{mode==='replace'?<>
        <button type="button" disabled={!options.term} onClick={()=>replaceMatches(false)}>바꾸기</button>
        <button type="button" disabled={!options.term} onClick={()=>replaceMatches(true)}>모두 바꾸기</button>
      </>:<button type="button" disabled={!options.term} onClick={()=>{
        const cells=matches();setResults(cells);
        setMessage(cells.length>displayLimit?cells.length.toLocaleString('ko-KR')+'개 중 '+displayLimit+'개를 표시합니다.':cells.length+'개 셀이 일치합니다.');
      }}>모두 찾기</button>}
        <button type="submit" className="primary" disabled={!options.term}>다음 찾기</button>
        <button type="button" onClick={onClose}>닫기</button>
      </footer>
    </form>
  </div>;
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
