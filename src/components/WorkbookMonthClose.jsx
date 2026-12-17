import {workbookWarningText} from '../utils/workbookWarning';
import {useId,useLayoutEffect,useRef,useState} from 'react';
import {WorkbookProgressBar} from './WorkbookSaveProgress';
import {MONTH_CLOSE_PAYMENT_MISMATCH,laborCostProcesses,sum} from '../utils/laborWorkbook.js';

const amount=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4})+'원';
const monthLabel=month=>month.slice(0,4)+'년 '+Number(month.slice(5))+'월';

function CloseAmounts({summary}){
  const deductionInClaim=summary.settlementDeductionInClaim??summary.settlementDeduction??0;
  return <dl className="lw-month-close-amounts">
    <div><dt>금회 계약 기성</dt><dd>{amount(summary.contractAmount)}</dd></div>
    <div><dt>계약 외 경비</dt><dd>{amount(summary.outsideAmount)}</dd>
      {summary.outsideExpenses.length>0&&<dd className="lw-month-close-breakdown">{summary.outsideExpenses.map(expense=>expense.category+' '+amount(expense.amount)).join(' · ')}</dd>}
    </div>
    {summary.directLaborAmount>0&&<div><dt>계약 외 노무비</dt><dd>{amount(summary.directLaborAmount)}</dd></div>}
    {summary.settlementDeduction>0&&<div><dt>명세서 공제</dt><dd>−{amount(summary.settlementDeduction)}</dd>
      {summary.settlementDeduction>deductionInClaim&&<dd className="lw-month-close-breakdown">
        시공팀 지급액에 반영된 공제 {amount(summary.settlementDeduction-deductionInClaim)}
      </dd>}
    </div>}
    <div><dt>노임분할표 지급합계</dt><dd>{amount(summary.paymentAmount)}</dd></div>
  </dl>;
}

function CloseIssue({issue,label,busy,children,warning=false}){
  const [expanded,setExpanded]=useState(false);
  const details=useId();
  return <div className={'lw-close-dialog-error'+(warning?' lw-month-close-warning':'')}>
    <div className="lw-month-close-issue-row">
      <span>{issue}</span>
      <button type="button" aria-expanded={expanded} aria-controls={details} disabled={busy}
        onClick={()=>setExpanded(!expanded)}>{label}</button>
    </div>
    <div id={details} className="lw-month-close-issue-details" hidden={!expanded}>{expanded&&children}</div>
  </div>;
}

function PaymentDifference({summary,busy,onReviewCell}){
  const deductionInClaim=summary.settlementDeductionInClaim??summary.settlementDeduction??0;
  const expected=summary.paymentAmount+deductionInClaim-summary.outsideAmount-summary.directLaborAmount;
  const difference=summary.contractAmount-expected;
  return <>
    <dl className="lw-month-close-reconciliation">
      <div><dt>내역서 기성에 맞출 금액</dt><dd>{amount(expected)}</dd></div>
      <div><dt>{difference>0?'금회 기성 초과':'금회 기성 부족'}</dt><dd>{amount(Math.abs(difference))}</dd></div>
    </dl>
    <p>{deductionInClaim>0
      ?'노임분할표 지급합계에 기성에 포함된 공제액을 더하고 계약 외 경비와 계약 외 노무비를 빼면 내역서 기성에 맞출 금액이 됩니다.'
      :'내역서 기성에 맞출 금액은 노임분할표 지급합계에서 계약 외 경비와 계약 외 노무비를 뺀 값입니다.'}</p>
    {summary.directEntries.length>0&&<>
      <h3>노무 원가 지정 · 명세서 {summary.directEntries.length}건</h3>
      <table className="lw-month-close-detail-table">
        <thead><tr><th scope="col">명세서</th><th scope="col">원가 공종</th><th scope="col">관련 공종</th><th scope="col">지급액</th><th scope="col">별도 집행</th></tr></thead>
        <tbody>{summary.directEntries.map(entry=>{
          const {cost,related}=laborCostProcesses(entry);
          return <tr key={entry.payrollId}>
            <td><button type="button" disabled={busy}
              onClick={()=>onReviewCell('payroll',entry.payrollId,'laborAssignment')}>{entry.sheetRow}행 열기</button></td>
            <td>{cost}</td><td>{related||'–'}</td><td>{amount(entry.amount)}</td><td>{amount(entry.outsideAmount)}</td>
          </tr>;
        })}</tbody>
      </table>
    </>}
    {summary.executionOnly.length>0&&<details className="lw-month-close-execution">
      <summary>금회 기성에 포함된 실행 전용 품목 · {amount(sum(summary.executionOnly,'currentAmount'))}</summary>
      <ul>{summary.executionOnly.map(row=><li key={row.id}>
        <span>{row.item_name}</span><strong>{amount(row.currentAmount)}</strong>
        <button type="button" disabled={busy} onClick={()=>onReviewCell('ledger',row.id,'current')}>내역서 열기</button>
      </li>)}</ul>
    </details>}
  </>;
}

export function WorkbookMonthClosePreview({month,summary,issues,error,progress,busy,onClose,onCancel,onReviewCell}){
  const dialog=useRef(null),title=useId();
  useLayoutEffect(()=>{
    const element=dialog.current;
    element.showModal();
    return ()=>{if(element.open)element.close();};
  },[]);
  return <dialog ref={dialog} className="lw-close-dialog lw-month-close" aria-labelledby={title}
    onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
      <div className="lw-close-dialog-content">
        <h2 id={title}>{monthLabel(month)} 월마감</h2>
        <p>현재 월을 마감본으로 보관하고 계약 기성과 시공현황을 다음 달로 이월합니다.</p>
        <CloseAmounts summary={summary}/>
        {summary.outsideAmount>0&&<p>계약 외 경비의 수량과 금액도 다음 달로 이월합니다.</p>}
        {[...new Set(summary.overruns.map(row=>row.message))].map(issue=>{
          const rows=summary.overruns.filter(row=>row.message===issue);
          return <CloseIssue key={issue} issue={issue} label="수량 확인" busy={busy} warning>
            <ul className="lw-month-close-quantities">
              {rows.map(row=>{
                const qty=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4})+(row.unit?' '+row.unit:'');
                return <li key={row.id}>
                  <div>{row.specification&&<strong>{row.specification}</strong>}
                    <p>실행 {qty(row.execution)} · 누계 {qty(row.cumulative)} · 초과 {qty(row.excess)}</p>
                    <p>전회 {qty(row.previous)} · 금회 {qty(row.current)}</p>
                  </div>
                  <button type="button" disabled={busy} onClick={()=>onReviewCell('ledger',row.id,'current')}>내역서 열기</button>
                </li>;
              })}
            </ul>
          </CloseIssue>;
        })}
        {issues.map(issue=>{
          if(issue===MONTH_CLOSE_PAYMENT_MISMATCH)return <CloseIssue key={issue} issue={issue} label="차이 확인" busy={busy}>
            <PaymentDifference summary={summary} busy={busy} onReviewCell={onReviewCell}/>
          </CloseIssue>;
          const sheetRow=Number(/^일용노무비명세서 (\d+)행/.exec(issue)?.[1]);
          const entry=summary.directEntries.find(item=>item.sheetRow===sheetRow);
          if(entry)return <div key={issue} className="lw-close-dialog-error lw-month-close-issue-row">
            <span>{issue}</span><button type="button" disabled={busy}
              onClick={()=>onReviewCell('payroll',entry.payrollId,'laborAssignment')}>명세서 열기</button>
          </div>;
          return <p className="lw-close-dialog-error" key={issue}>{issue}</p>;
        })}
        {error&&<p role="alert" className="lw-close-dialog-error">{workbookWarningText(error)}</p>}
      </div>
      {progress&&<div className="lw-month-close-progress">
        <p role="status">{progress.detail}</p>
        <WorkbookProgressBar percent={progress.percent} label="월마감 및 이월 진행률"/>
      </div>}
      <div className="lw-close-dialog-actions">
        <button type="button" autoFocus disabled={busy} onClick={onCancel}>취소</button>
        <button type="button" className="lw-close-save" disabled={busy||issues.length>0} onClick={onClose}>{busy?'마감 처리 중…':'마감 및 다음 달 이월'}</button>
      </div>
  </dialog>;
}

export function WorkbookMonthCloseResult({month,nextMonth,summary,onDismiss}){
  const dialog=useRef(null),title=useId();
  useLayoutEffect(()=>{
    if(!dialog.current.open)dialog.current.showModal();
  },[]);
  function dismiss(){
    dialog.current.close();
    onDismiss();
  }
  return <dialog ref={dialog} className="lw-close-dialog lw-month-close" aria-labelledby={title}
    onCancel={event=>{event.preventDefault();dismiss();}}>
    <div className="lw-close-dialog-content">
      <h2 id={title}>{monthLabel(month)} 마감 완료</h2>
      <p><strong>{monthLabel(nextMonth)}</strong> 작성 문서를 열었습니다.</p>
      <CloseAmounts summary={summary}/>
      <p>누계기성과 시공현황을 이월하고, 마감본을 연월 목록에 보관했습니다.</p>
    </div>
    <div className="lw-close-dialog-actions">
      <button type="button" autoFocus className="lw-close-save" onClick={dismiss}>확인</button>
    </div>
  </dialog>;
}
