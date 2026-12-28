import {workbookWarningText} from '../utils/workbookWarning';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {WORKER_COLUMNS,PROCESS_OPTIONS} from '../utils/laborWorkbookViews';
import {searchPayrollWorkers} from '../utils/laborWorkbookEntry';
import {newWorkerRegistration,prepareWorkerRegistration,workerRegistrationInput,workerRegistrationPayee,WORKER_FORMATTED_SEPARATORS}
  from '../utils/laborWorkerRegistration';

const registrationColumns=['job','name','english','residentId','phone','nationality','visa','bank','holder','account','holderEnglish']
  .map(key=>WORKER_COLUMNS.find(column=>column.key===key));

function ignoreManualSeparator(event){
  const typedDash=event.key==='-'&&!event.ctrlKey&&!event.metaKey&&!event.altKey;
  if(typedDash||event.data==='-')event.preventDefault();
}

export default function LaborWorkerPicker({workers,payroll,targetId,onApply,onCreate,onClose}){
  const [query,setQuery]=useState(''),[selected,setSelected]=useState([]),[creating,setCreating]=useState(false),[draft,setDraft]=useState(newWorkerRegistration),[error,setError]=useState('');
  const searchInput=useRef(null),pendingCaret=useRef(null),registrationQuery=useRef(null);
  const payee=workerRegistrationPayee(draft);
  useLayoutEffect(()=>{
    const caret=pendingCaret.current;
    pendingCaret.current=null;
    if(caret&&caret.input===caret.input.ownerDocument.activeElement){
      caret.input.setSelectionRange(caret.position,caret.position);
    }
  },[draft]);
  const used=useMemo(()=>new Set(payroll.filter(r=>r.id!==targetId).map(r=>r.workerId)),[payroll,targetId]);
  const results=useMemo(()=>searchPayrollWorkers(workers,query),[workers,query]);
  const apply=()=>{try{onApply(selected);onClose();}catch(e){setError(e.message);}};
  function changeSelection(id,checked){
    setSelected(list=>checked?[...list,id]:list.filter(selectedId=>selectedId!==id));
    if(!checked)return;
    setQuery('');
    searchInput.current?.focus({preventScroll:true});
  }
  function beginRegistration(){
    const search=query.trim();
    if(registrationQuery.current!==search){
      registrationQuery.current=search;
      setDraft(newWorkerRegistration(search));
      setError('');
    }
    setCreating(true);
  }
  function register(){
    try{
      if(!draft.name?.trim())throw Error('성명을 입력하세요.');
      onCreate(prepareWorkerRegistration(draft));onClose();
    }catch(e){setError(e.message);}
  }
  function changeField(key,value){
    setDraft(current=>({...current,[key]:value}));
  }
  function changeText(key,event){
    const input=event.currentTarget;
    if(event.nativeEvent.isComposing){changeField(key,input.value);return;}
    const next=workerRegistrationInput(key,payee[key]??draft[key]??'',input.value,input.selectionStart,event.nativeEvent.inputType);
    if(next.value!==input.value&&next.cursor!=null){
      pendingCaret.current={input,position:next.cursor};
    }
    changeField(key,next.value);
  }
  return <div className="sheet-dialog-backdrop" onKeyDown={e=>{if(e.key==='Escape')onClose();}}><section className="lw-worker-picker" data-registering={creating||undefined} role="dialog" aria-modal="true" aria-labelledby="worker-picker-title">
    <header>
      <h2 id="worker-picker-title">{creating?'신규 근로자 등록':'근로자 선택'}</h2>
      <button aria-label={creating?'근로자 등록창 닫기':'근로자 선택창 닫기'} onClick={onClose}>×</button>
    </header>
    <p className="lw-worker-hint">{creating?'등록하면 선택한 명세서에 바로 추가됩니다.':'성명·초성·생년월일·직종·연락처로 검색하고 여러 명을 선택할 수 있습니다.'}</p>
    {!creating?<><div className="lw-worker-search"><input ref={searchInput} autoFocus aria-label="근로자 검색" placeholder="성명·초성 검색 (예시 ㄱㄷㅁ)" value={query} onChange={e=>setQuery(e.target.value)}/><button onClick={beginRegistration}>＋ 신규 근로자</button></div><div className="lw-worker-results"><table><thead><tr><th>선택</th><th>성명</th><th>생년월일</th><th>직종</th><th>연락처</th><th>등록 상태</th></tr></thead><tbody>{results.map(w=><tr key={w.id} className={selected.includes(w.id)?'chosen':''} onDoubleClick={()=>{try{onApply([w.id]);onClose();}catch(e){setError(e.message);}}}><td><input type="checkbox" aria-label={w.name+' 선택'} checked={selected.includes(w.id)} onChange={event=>changeSelection(w.id,event.currentTarget.checked)}/></td><td><b>{w.name}</b>{w.english&&<small>{w.english}</small>}</td><td>{w.residentId?.replace(/\D/g,'').slice(0,6)||'—'}</td><td>{PROCESS_OPTIONS.find(p=>p.value===w.job)?.label.split(' · ').slice(1).join(' · ')||w.job||'—'}</td><td>{w.phone||'—'}</td><td>{used.has(w.id)?'추가 입력 가능':'선택 가능'}</td></tr>)}</tbody></table>{!results.length&&<div className="lw-worker-empty">{workers.length?'검색 결과가 없습니다.':'등록된 근로자가 없습니다. 신규 등록하거나 근로자DB에서 엑셀 명단을 업로드하세요.'}</div>}</div></>:
      <div className="lw-worker-form">
        {registrationColumns.map(({key,label,options})=>{
          const separatorKeys=WORKER_FORMATTED_SEPARATORS.has(key)?ignoreManualSeparator:undefined;
          return <label key={key}>
            {label}{key==='name'?' *':''}
            {options?<select aria-label={label} value={draft[key]||''} onChange={e=>changeField(key,e.target.value)}>
              {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
            </select>:<input aria-label={label} autoFocus={key==='job'} value={payee[key]??draft[key]??''} maxLength={200}
              inputMode={key==='residentId'?'numeric':key==='phone'?'tel':undefined}
              onKeyDown={separatorKeys} onBeforeInput={separatorKeys}
              onChange={e=>changeText(key,e)} onCompositionEnd={e=>changeText(key,e)}/>}
          </label>;
        })}
      </div>}
    {error&&<div className="sheet-error" role="alert">{workbookWarningText(error)}</div>}
    <footer>
      <span>{creating?'* 성명 필수':results.length+'명 · '+selected.length+'명 선택'}</span>
      {creating&&<button onClick={()=>setCreating(false)}>목록으로</button>}
      <button onClick={onClose}>닫기</button>
      {creating?<button className="primary" onClick={register}>등록하고 명세서에 넣기</button>
        :<button className="primary" disabled={!selected.length} onClick={apply}>선택 근로자 넣기 ({selected.length})</button>}
    </footer>
  </section></div>;
}
