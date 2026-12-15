import {useId,useLayoutEffect,useRef,useState} from 'react';
import {DIRECT_LABOR_CODES,LABOR_COST_ASSIGNMENT_LABEL,directLaborAssignmentIssue} from '../utils/laborWorkbook';
import {PROCESS_OPTIONS} from '../utils/laborWorkbookViews';
import {formatSelectionNumber} from '../utils/workbookSelectionSummary';

const emptyAssignment={costProcess:'',relatedProcess:'',reason:''};
const processName=code=>PROCESS_OPTIONS.find(option=>option.value===code)?.label??'—';
const won=value=>formatSelectionNumber(value)+'원';

function DirectLaborDialog({title,onClose,children}){
  const dialog=useRef(null),heading=useId();
  useLayoutEffect(()=>{if(!dialog.current.open)dialog.current.showModal();},[]);
  return <dialog className="lw-direct-labor-dialog" ref={dialog} aria-labelledby={heading}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header><h2 id={heading}>{title}</h2><button type="button" onClick={onClose} aria-label="닫기">×</button></header>
    {children}
  </dialog>;
}

export function WorkbookDirectLaborEditor({rows,initialRowId,editable,onApply,onClose}){
  const [rowId,setRowId]=useState(initialRowId??rows[0]?.id??'');
  const row=rows.find(item=>item.id===rowId);
  const [draft,setDraft]=useState(row?.directLabor??emptyAssignment);
  const [error,setError]=useState('');
  function selectRow(event){
    const id=event.target.value;
    setRowId(id);
    setDraft(rows.find(item=>item.id===id)?.directLabor??emptyAssignment);
    setError('');
  }
  function change(key,value){
    setDraft(previous=>({...previous,[key]:value,
      ...(key==='costProcess'&&previous.relatedProcess===value?{relatedProcess:''}:{})}));
    setError('');
  }
  function apply(event){
    event.preventDefault();
    const issue=directLaborAssignmentIssue(draft);
    if(issue){setError(issue);return;}
    onApply(row.id,{...draft,reason:draft.reason.trim()});
  }
  return <DirectLaborDialog title={LABOR_COST_ASSIGNMENT_LABEL} onClose={onClose}>
    <form onSubmit={apply}>
      <div className="lw-direct-labor-fields">
        {rows.length>0?<><label>명세서 행
          <select value={rowId} onChange={selectRow}>
            {rows.map((item,index)=><option value={item.id} key={item.id}>
              {5+index*2}행 · {item.name} · {item.process||'직종 미입력'}{item.directLabor?' · 지정됨':''}
            </option>)}
          </select>
        </label>
        {row&&<>
          <p>이 행의 노임분할표 지급액 <strong>{won(row.payout)}</strong>을 반영합니다. 여러 작업의 지급액이 섞여 있으면 명세서 행을 나눠 입력해 주세요.</p>
          <div className="lw-direct-labor-process-fields">
            <label>원가 공종
              <select value={draft.costProcess} disabled={!editable} onChange={event=>change('costProcess',event.target.value)}>
                <option value="">선택</option>
                {PROCESS_OPTIONS.filter(option=>DIRECT_LABOR_CODES.includes(option.value)).map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label>관련 공종
              <select value={draft.relatedProcess} disabled={!editable} onChange={event=>change('relatedProcess',event.target.value)}>
                <option value="">없음</option>
                {PROCESS_OPTIONS.filter(option=>option.value!==draft.costProcess).map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>
          <label>사유
            <textarea value={draft.reason} rows={3} disabled={!editable} onChange={event=>change('reason',event.target.value)}/>
          </label>
        </>}</>:<p>일용노무비명세서에 근로자와 지급 내역을 입력해 주세요.</p>}
        {error&&<p className="lw-direct-labor-error" role="alert">{error}</p>}
      </div>
      <footer>
        {editable&&row?.directLabor&&<button className="lw-direct-labor-unassign" type="button" onClick={()=>onApply(row.id,null)}>지정 해제</button>}
        <button type="button" onClick={onClose}>{editable?'취소':'닫기'}</button>
        {editable&&<button className="lw-direct-labor-primary" disabled={!row} type="submit">명세서에 반영</button>}
      </footer>
    </form>
  </DirectLaborDialog>;
}

export function WorkbookRelatedLabor({records,month,onClose}){
  const [relatedProcess,setRelatedProcess]=useState('');
  const filtered=records.filter(entry=>!relatedProcess||entry.relatedProcess===relatedProcess);
  const total=filtered.reduce((sum,entry)=>sum+entry.amount,0);
  const current=filtered.reduce((sum,entry)=>sum+(entry.month===month?entry.amount:0),0);
  return <DirectLaborDialog title="공종별 관련 노무비" onClose={onClose}>
    <div className="lw-related-labor-controls">
      <label>관련 공종
        <select value={relatedProcess} onChange={event=>setRelatedProcess(event.target.value)}>
          <option value="">전체</option>
          {PROCESS_OPTIONS.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <div aria-live="polite">금월 <strong>{won(current)}</strong> · 누계 <strong>{won(total)}</strong></div>
    </div>
    <div className="lw-related-labor-list">
      {filtered.length>0?<table>
        <thead><tr><th>발생월</th><th>원가 공종</th><th>관련 공종</th><th>사유</th><th>지급액</th></tr></thead>
        <tbody>{filtered.map(entry=><tr key={entry.month+':'+entry.payrollId}>
          <td>{entry.month}</td><td>{processName(entry.costProcess)}</td><td>{processName(entry.relatedProcess)}</td>
          <td>{entry.reason}</td><td>{won(entry.amount)}</td>
        </tr>)}</tbody>
      </table>:<p>조회할 계약 외 노무비가 없습니다.</p>}
    </div>
    <footer><button type="button" onClick={onClose}>닫기</button></footer>
  </DirectLaborDialog>;
}
