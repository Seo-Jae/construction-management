import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {formatLaborPaymentAmount as won,formatLaborPaymentInput as inputAmount} from '../utils/laborPaymentReview';
import {n} from '../utils/laborWorkbook';
import {workbookWarningText} from '../utils/workbookWarning';

const EPSILON=0.000001;

function parseAmount(value){
  try{return n(value);}catch{return NaN;}
}

export default function WorkbookTeamPayrollPicker({
  popup,projectName,month,payment,rows,jobFilter,allocated,currentAmounts,initialPayrollId,onApply,onClose,
}){
  const initialRow=!currentAmounts.size&&rows.find(row=>row.id===initialPayrollId&&row.limit>0);
  const [filtered,setFiltered]=useState(Boolean(jobFilter.label)&&(!initialRow||jobFilter.matches(initialRow)));
  const [selected,setSelected]=useState(()=>new Map(initialRow?
    [[initialRow.id,inputAmount(Math.abs(initialRow.limit-allocated)<=EPSILON?initialRow.limit:initialRow.available||initialRow.limit)]]:
    [...currentAmounts].map(([id,amount])=>[id,inputAmount(amount)])));
  const [error,setError]=useState('');
  const visible=useMemo(()=>filtered?rows.filter(jobFilter.matches):rows,[filtered,rows,jobFilter]);
  const selectable=useMemo(()=>visible.filter(row=>row.limit>0),[visible]);
  const selectAll=useRef(null);
  const selectedCount=selectable.filter(row=>selected.has(row.id)).length;
  const allSelected=selectable.length>0&&selectedCount===selectable.length;
  const byId=useMemo(()=>new Map(rows.map(row=>[row.id,row])),[rows]);
  const amounts=new Map(),invalid=new Set();
  let total=0;
  for(const [id,value] of selected){
    const amount=parseAmount(value),row=byId.get(id);
    if(!(amount>0)||!row||amount-row.limit>EPSILON)invalid.add(id);
    else amounts.set(id,amount);
    if(amount>0)total+=amount;
  }
  const difference=payment.net-total;
  const excess=total-allocated>EPSILON;
  const hidden=selected.size-visible.filter(row=>selected.has(row.id)).length;
  const issue=error||(invalid.size?'각 행의 배분액을 0원보다 크고 배분 한도 이하로 입력해 주세요.':
    excess?'명세서 배분액이 내역서 품목 배분액을 초과합니다.':'');

  useLayoutEffect(()=>{
    selectAll.current.indeterminate=selectedCount>0&&!allSelected;
  },[selectedCount,allSelected]);

  useEffect(()=>{
    function dismiss(event){
      if(event.key!=='Escape'||event.defaultPrevented)return;
      event.preventDefault();
      onClose();
    }
    popup.addEventListener('keydown',dismiss);
    return ()=>popup.removeEventListener('keydown',dismiss);
  },[popup,onClose]);

  function choose(id,value){
    setSelected(current=>{
      const next=new Map(current);
      if(value===null)next.delete(id);
      else next.set(id,inputAmount(value));
      return next;
    });
    setError('');
  }
  function chooseAll(checked){
    setSelected(current=>{
      const next=new Map(current);
      const newRows=selectable.filter(row=>!current.has(row.id));
      const grossTotal=[...amounts.values()].reduce((sum,amount)=>sum+amount,0)+newRows.reduce((sum,row)=>sum+row.limit,0);
      const exactGross=Math.abs(grossTotal-allocated)<=EPSILON;
      for(const {id,available,limit} of selectable){
        if(!checked)next.delete(id);
        else if(!next.has(id))next.set(id,inputAmount(exactGross?limit:available||limit));
      }
      return next;
    });
    setError('');
  }
  function apply(event){
    event.preventDefault();
    if(invalid.size||excess||!selected.size&&!currentAmounts.size)return;
    try{onApply(amounts);}catch(problem){setError(problem.message);}
  }

  return <div className="lw-workspace lw-team-payroll-picker">
    <form className="lw-main" onSubmit={apply}>
      <header className={'sheet-title'+(jobFilter.label?' lw-title-has-tools':'')}>
        <div className="sheet-title-content"><strong>명세서 인원 선택</strong><span>{projectName} · {month}</span></div>
        {jobFilter.label&&<div className="lw-sheet-tools">
          <label className="lw-labor-ledger-picker-filter">
            <input type="checkbox" checked={filtered} onChange={event=>setFiltered(event.target.checked)}/>
            {jobFilter.label} 직종만 보기
          </label>
        </div>}
        <div className="sheet-title-actions lw-title-document-actions"><button type="button" onClick={onClose}>닫기</button></div>
      </header>
      <div className="lw-team-payroll-fields">
        <p className="lw-team-payroll-payment" title={payment.context}>{payment.context}</p>
        <dl className="lw-team-ledger-totals">
          <div><dt>팀 지급액</dt><dd>{won(payment.net)}</dd></div>
          <div><dt>내역서 품목 배분액</dt><dd>{won(allocated)}</dd></div>
          <div><dt>명세서 인원 배분액</dt><dd>{won(total)}</dd></div>
          <div data-excess={difference< -EPSILON||undefined}>
            <dt>{difference< -EPSILON?'팀 지급액 초과':'남은 금액'}</dt>
            <dd>{won(Math.abs(difference)<=EPSILON?0:Math.abs(difference))}</dd>
          </div>
        </dl>
        <div className="lw-team-payroll-list">
          <table aria-label="일용노무비명세서 지급 인원">
            <thead><tr>
              <th scope="col"><input type="checkbox" ref={selectAll} aria-label="전체 선택"
                title="현재 목록의 선택 가능한 행을 모두 선택하거나 해제합니다." checked={allSelected}
                disabled={!selectable.length} onChange={event=>chooseAll(event.target.checked)}/></th>
              <th scope="col">명세서 행</th><th scope="col">성명</th><th scope="col">직종</th>
              <th scope="col">공제 전 지급액</th><th scope="col">실지급액</th><th scope="col">배분 한도</th><th scope="col">배분액</th>
            </tr></thead>
            <tbody>{visible.map(row=>{
              const checked=selected.has(row.id),name=row.sheetRow+'행 '+row.name;
              return <tr key={row.id} data-selected={checked||undefined}>
                <td><input type="checkbox" aria-label={name+' 선택'} checked={checked} disabled={!checked&&row.limit<=0}
                  onChange={event=>choose(row.id,event.target.checked?row.available||row.limit:null)}/></td>
                <td>{row.sheetRow}행</td><td>{row.name}</td><td>{row.jobLabel||'–'}</td>
                <td>{won(row.payout)}</td><td>{won(row.netPayout)}</td><td>{won(row.limit)}</td>
                <td>{checked?<input type="text" inputMode="decimal" aria-label={name+' 배분액'} aria-invalid={invalid.has(row.id)||undefined}
                  value={selected.get(row.id)} onChange={event=>choose(row.id,event.target.value)}/>:'–'}</td>
              </tr>;
            })}</tbody>
          </table>
          {!visible.length&&<p className="lw-team-payroll-empty">
            {rows.length?'해당 직종의 지급 행이 없습니다. 필터를 풀면 전체 인원을 볼 수 있습니다.':'이 달 명세서에 배분할 지급 행이 없습니다.'}
          </p>}
        </div>
        {issue&&<p className="lw-team-payroll-error" role="alert">{workbookWarningText(issue)}</p>}
      </div>
      <footer className="lw-team-payroll-footer">
        <span role="status">{visible.length}행 표시 · {selected.size}행 선택{hidden>0?' (필터 밖 '+hidden+'행 포함)':''}</span>
        <button type="button" onClick={onClose}>취소</button>
        <button type="submit" className="lw-team-payroll-primary"
          disabled={invalid.size>0||excess||!selected.size&&!currentAmounts.size}>배분 반영</button>
      </footer>
    </form>
  </div>;
}
