import {useId,useLayoutEffect,useRef} from 'react';
import {MONTH_CLOSE_ALLOCATION_ISSUE} from '../utils/laborWorkbook';

const amount=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4})+'원';
const monthLabel=month=>month.slice(0,4)+'년 '+Number(month.slice(5))+'월';

function CloseAmounts({summary}){
  return <dl className="lw-month-close-amounts">
    <div><dt>금회 계약 기성</dt><dd>{amount(summary.contractAmount)}</dd></div>
    <div><dt>계약 외 경비</dt><dd>{amount(summary.outsideAmount)}</dd>
      {summary.outsideExpenses.length>0&&<dd className="lw-month-close-breakdown">{summary.outsideExpenses.map(expense=>expense.category+' '+amount(expense.amount)).join(' · ')}</dd>}
    </div>
    <div><dt>노임분할표 지급합계</dt><dd>{amount(summary.paymentAmount)}</dd></div>
  </dl>;
}

export function WorkbookMonthClosePreview({month,summary,issues,error,busy,onAllocations,onClose,onCancel}){
  const title=useId();
  return <div className="sheet-dialog-backdrop">
    <section className="sheet-dialog lw-close-preview lw-month-close" role="dialog" aria-modal="true" aria-labelledby={title}>
      <div className="lw-close-dialog-content">
        <h2 id={title}>{monthLabel(month)} 월마감</h2>
        <p>현재 월을 마감본으로 보관하고 계약 기성과 시공현황을 다음 달로 이월합니다.</p>
        <CloseAmounts summary={summary}/>
        {summary.outsideAmount>0&&<p>계약 외 경비는 이번 달 투입비에 따로 집계하고, 내역서 수량과 금액은 다음 달 전회기성에 반영합니다.</p>}
        {issues.map(issue=><p className={'lw-close-dialog-error'+(issue===MONTH_CLOSE_ALLOCATION_ISSUE?' lw-close-issue-action':'')} key={issue}>
          <span>{issue}</span>
          {issue===MONTH_CLOSE_ALLOCATION_ISSUE&&<button type="button" disabled={busy} onClick={onAllocations}>복합공종 배분 열기</button>}
        </p>)}
        {error&&<p role="alert" className="lw-close-dialog-error">{error}</p>}
      </div>
      <div className="lw-close-dialog-actions">
        <button type="button" disabled={busy} onClick={onCancel}>취소</button>
        <button type="button" className="lw-close-save" disabled={busy||issues.length>0} onClick={onClose}>{busy?'마감 처리 중…':'마감 및 다음 달 이월'}</button>
      </div>
    </section>
  </div>;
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
