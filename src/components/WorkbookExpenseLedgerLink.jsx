import {useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {DirectLaborDialog,useLaborLinkWindow} from './WorkbookDirectLabor';
import WorkbookLaborLedgerPicker from './WorkbookLaborLedgerPicker';
import {expenseCategory,expenseLedgerLinkIssue,expenseLedgerLinks,otherPayout} from '../utils/laborWorkbook.js';
import {laborAllocationBalances} from '../utils/laborAllocation.js';
import {formatLaborPaymentAmount as won} from '../utils/laborPaymentReview.js';

export default function WorkbookExpenseLedgerLink({
  state,expense,owner,projectName,author,editable,openLedgerWindow,onApply,onClose,
}){
  const [baseline]=useState(()=>({id:expense.id,expectedItemId:expense.ledgerItemId??'',expectedAmount:otherPayout(expense)}));
  const [itemId,setItemId]=useState(()=>{
    if(expense.ledgerItemId)return expense.ledgerItemId;
    const category=expenseCategory(expense.category);
    const suggested=state.basis.filter(item=>(category==='생수'?item.item_name.replaceAll(' ','')==='식대':
      category&&expenseCategory(item.item_name)===category)&&!expenseLedgerLinkIssue(expense,item));
    return suggested.length===1?suggested[0].id:'';
  });
  const [error,setError]=useState('');
  const {picker,open,close}=useLaborLinkWindow(owner,openLedgerWindow);
  const balances=useMemo(()=>laborAllocationBalances(state),[state]);
  const expenseLinks=useMemo(()=>expenseLedgerLinks(state),[state]);
  const amount=otherPayout(expense);
  const item=balances.get(itemId);
  const existingExpenses=(expenseLinks.contract.get(itemId)??0)+(expenseLinks.outside.get(itemId)??0);
  const otherExpenses=existingExpenses-(expense.ledgerItemId===itemId?amount:0);
  const labor=(item?.linked??0)-(expenseLinks.contract.get(itemId)??0);
  const combined=labor+otherExpenses+amount;

  function choose(row){
    const issue=expenseLedgerLinkIssue(expense,row);
    if(!issue)setItemId(row.id);
    setError(issue);
    close();
  }
  function apply(target){
    try{onApply({...baseline,itemId:target});}
    catch(problem){setError(problem.message);}
  }

  return <>
    <DirectLaborDialog title="경비 · 내역서 연결" className="lw-expense-ledger-dialog" onClose={onClose}
      warning={error} onDismissWarning={()=>setError('')}>
      <form onSubmit={event=>{event.preventDefault();if(editable&&itemId&&amount>0)apply(itemId);}}>
        <div className="lw-direct-labor-fields lw-expense-ledger-fields">
          <p>{[expense.category,expense.name].filter(Boolean).join(' · ')} <strong>{won(amount)}</strong></p>
          <div className="lw-expense-ledger-target">
            <div><span>내역서 품목</span><strong>{item?[item.item_name,item.specification,item.location].filter(Boolean).join(' · '):
              itemId?'연결한 품목을 확인해 주세요.':'품목을 선택하세요.'}</strong></div>
            {editable&&<button type="button" disabled={amount<=0} onClick={()=>{
              if(!open({}))setError('내역서 연결 창을 열 수 없습니다. 팝업 허용 설정을 확인해 주세요.');
            }}>{item?'품목 변경':'품목 선택'}</button>}
          </div>
          {item&&<dl className="lw-team-ledger-totals" aria-label="품목 연결액">
            <div><dt>노무비 연결액</dt><dd>{won(labor)}</dd></div>
            <div><dt>경비 연결액</dt><dd>{won(otherExpenses+amount)}</dd></div>
            <div><dt>전체 연결액</dt><dd>{won(combined)}</dd></div>
          </dl>}
          {item&&!item.automaticCurrent&&item.currentAmount>0&&combined-item.currentAmount>0.000001&&
            <p className="lw-team-ledger-guide">금회기성 {won(item.currentAmount)} · 부족 {won(combined-item.currentAmount)}</p>}
        </div>
        <footer>
          {editable&&expense.ledgerItemId&&<button type="button" className="lw-expense-ledger-remove" onClick={()=>apply('')}>연결 해제</button>}
          <button type="button" onClick={onClose}>{editable?'취소':'닫기'}</button>
          {editable&&<button type="submit" className="lw-direct-labor-primary" disabled={!item||amount<=0}>문서에 반영</button>}
        </footer>
      </form>
    </DirectLaborDialog>
    {picker&&createPortal(<WorkbookLaborLedgerPicker popup={picker.popup} state={state} projectName={projectName}
      author={author} onChoose={choose} onClose={close}/>,picker.container)}
  </>;
}
