import {useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {DirectLaborDialog,useLaborLinkWindow} from './WorkbookDirectLabor';
import WorkbookLaborLedgerPicker from './WorkbookLaborLedgerPicker';
import {expenseCategory,expenseLedgerAllocations,expenseLedgerItems,expenseLedgerLinkIssue,
  expenseLedgerLinks,isOutsideExpenseItem,n,otherPayout,sum} from '../utils/laborWorkbook.js';
import {LABOR_ALLOCATION_EPSILON,laborAllocationBalances} from '../utils/laborAllocation.js';
import {formatLaborPaymentAmount as won,formatLaborPaymentInput as inputAmount} from '../utils/laborPaymentReview.js';

const emptyItems=new Set();
const expenseLabel=row=>[row.category,row.name].filter(Boolean).join(' · ');
function positiveAmount(value){
  try{return Math.max(0,n(value));}catch{return 0;}
}
function draftLinks(amounts,readAmount=positiveAmount){
  return [...amounts].map(([itemId,value])=>({itemId,amount:readAmount(value)})).filter(link=>link.amount!==0);
}
function initialAmounts(state,row,editable){
  const existing=expenseLedgerAllocations(row);
  if(existing.length||!editable||otherPayout(row)<=0)return new Map(existing.map(link=>[link.itemId,link.amount]));
  const category=expenseCategory(row.category);
  const suggestions=state.basis.filter(item=>(category==='생수'?item.item_name.replaceAll(' ','')==='식대':
    category&&expenseCategory(item.item_name)===category)&&!expenseLedgerLinkIssue(row,item));
  return suggestions.length===1?new Map([[suggestions[0].id,otherPayout(row)]]):new Map();
}

export default function WorkbookExpenseLedgerLink({
  state,expenses,owner,projectName,author,editable,openLedgerWindow,onApply,onClose,
}){
  const [baseline]=useState(()=>new Map(expenses.map(row=>[row.id,{
    id:row.id,expected:expenseLedgerItems(row),expectedAmount:otherPayout(row),
  }])));
  const [drafts,setDrafts]=useState(()=>new Map(expenses.map(row=>[row.id,initialAmounts(state,row,editable)])));
  const [activeId,setActiveId]=useState(expenses[0]?.id);
  const [error,setError]=useState('');
  const {picker,open,close}=useLaborLinkWindow(owner,openLedgerWindow);
  const balances=useMemo(()=>laborAllocationBalances(state),[state]);
  const savedLinks=useMemo(()=>expenseLedgerLinks(state),[state]);
  const previewLinks=useMemo(()=>expenseLedgerLinks({...state,expenses:state.expenses.map(row=>drafts.has(row.id)?
    {...row,ledgerItemId:undefined,ledgerLinks:draftLinks(drafts.get(row.id))}:row)}),[state,drafts]);
  const active=expenses.find(row=>row.id===activeId);
  const amounts=drafts.get(activeId)??new Map();
  const totals=expenses.map(expense=>{
    const amount=otherPayout(expense),allocated=sum(draftLinks(drafts.get(expense.id)),'amount');
    return {...expense,amount,allocated,remaining:amount-allocated};
  });
  const allocatedTotal=sum(totals,'allocated');

  function itemTotals(itemId){
    const item=balances.get(itemId);
    const labor=(item?.linked??0)-(savedLinks.contract.get(itemId)??0);
    const expense=(previewLinks.contract.get(itemId)??0)+(previewLinks.outside.get(itemId)??0);
    return {item,labor,expense,total:labor+expense};
  }
  function openItems(all){
    setError(open({ids:all?expenses.filter(row=>otherPayout(row)>0).map(row=>row.id):[activeId]})?
      '':'내역서 연결 창을 열 수 없습니다. 팝업 허용 설정을 확인해 주세요.');
  }
  function fill(ids,items){
    const chosen=expenses.filter(row=>ids.includes(row.id));
    for(const item of items){
      const row=chosen.find(expense=>expenseLedgerLinkIssue(expense,item));
      if(row){setError(expenseLabel(row)+' · '+expenseLedgerLinkIssue(row,item));return;}
    }
    const available=new Map(items.map(item=>{
      const totals=itemTotals(item.id);
      return [item.id,totals.item?.automaticCurrent||isOutsideExpenseItem(item)?Infinity:
        Math.max(0,(totals.item?.currentAmount??0)-totals.total)];
    }));
    const next=new Map(drafts);
    for(const row of chosen){
      const current=new Map(drafts.get(row.id));
      let remaining=Math.max(0,otherPayout(row)-sum(draftLinks(current),'amount'));
      for(const {id} of items){
        const capacity=available.get(id),amount=Math.min(remaining,capacity);
        const previous=positiveAmount(current.get(id));
        if(!current.has(id)||amount>LABOR_ALLOCATION_EPSILON)current.set(id,previous+amount);
        remaining-=amount;
        available.set(id,capacity-amount);
      }
      next.set(row.id,current);
    }
    setDrafts(next);
    setError('');
  }
  function choose(items){
    fill(picker.ids,items);
    close();
  }
  function changeItems(change){
    setDrafts(previous=>{
      const next=new Map(previous),current=new Map(next.get(activeId));
      change(current);
      next.set(activeId,current);
      return next;
    });
    setError('');
  }
  function apply(event){
    event.preventDefault();
    try{
      const changes=expenses.flatMap(row=>{
        const draft=drafts.get(row.id),links=draftLinks(draft,n);
        if(JSON.stringify(links)===JSON.stringify(expenseLedgerAllocations(row)))return [];
        if(draft.size&&Math.abs(sum(links,'amount')-otherPayout(row))>LABOR_ALLOCATION_EPSILON)
          throw Error(expenseLabel(row)+'의 지급금액과 배분액이 일치해야 합니다.');
        return [{...baseline.get(row.id),links}];
      });
      if(changes.length)onApply(changes);
      else onClose();
    }catch(problem){setError(problem.message);}
  }

  return <>
    <DirectLaborDialog title="경비 · 내역서 연결" className="lw-labor-allocation lw-expense-ledger-dialog" onClose={onClose}
      warning={error} onDismissWarning={()=>setError('')}>
      <form onSubmit={apply}>
        <div className="lw-labor-allocation-body">
          <section aria-label="선택 경비">
            <h3>선택 경비 {expenses.length}건</h3>
            <div className="lw-labor-allocation-scroll">
              <table aria-label="경비별 배분">
                <thead><tr><th scope="col">경비 / 업체</th><th scope="col">지급금액</th><th scope="col">연결액</th><th scope="col">미배분액</th></tr></thead>
                <tbody>{totals.map(row=><tr key={row.id} data-active={activeId===row.id||undefined}>
                  <th scope="row"><button type="button" className="lw-labor-allocation-person" aria-pressed={activeId===row.id}
                    onClick={()=>{setActiveId(row.id);setError('');}}>{expenseLabel(row)}</button></th>
                  <td>{won(row.amount)}</td><td>{won(row.allocated)}</td>
                  <td data-unallocated={Math.abs(row.remaining)>LABOR_ALLOCATION_EPSILON||undefined}>{won(row.remaining)}</td>
                </tr>)}</tbody>
                <tfoot><tr><th scope="row">소계</th><td>{won(sum(totals,'amount'))}</td><td>{won(allocatedTotal)}</td>
                  <td>{won(sum(totals,'remaining'))}</td></tr></tfoot>
              </table>
            </div>
            {editable&&expenses.length>1&&<div className="lw-payment-ledger-action lw-labor-allocation-team">
              <button type="button" aria-haspopup="dialog" disabled={!expenses.some(row=>otherPayout(row)>0)}
                onClick={()=>openItems(true)}>선택 경비 모두에 품목 추가</button>
            </div>}
          </section>
          <section aria-label="내역서 배분">
            <div className="lw-labor-allocation-toolbar">
              <h3>품목별 잔액</h3>
              {editable&&<>
                <button type="button" aria-haspopup="dialog" disabled={!active||otherPayout(active)<=0}
                  onClick={()=>openItems(false)}>내역서 품목 추가</button>
                <button type="button" disabled={!amounts.size} onClick={()=>fill([activeId],
                  [...amounts.keys()].map(itemId=>balances.get(itemId)).filter(Boolean))}>잔액 순서대로 채우기</button>
              </>}
            </div>
            <div className="lw-labor-allocation-scroll">
              {amounts.size?<table aria-label="품목별 연결액과 잔액">
                <thead><tr><th scope="col">내역서 품목</th><th scope="col">금회 기성</th><th scope="col">전체 연결액</th>
                  <th scope="col">품목 잔액</th><th scope="col">{active?.category} 배분액</th></tr></thead>
                <tbody>{[...amounts].map(([itemId,value])=>{
                  const {item,labor,expense,total}=itemTotals(itemId);
                  const name=item?.item_name??'변경되거나 삭제된 품목';
                  const automatic=item&&(item.automaticCurrent||isOutsideExpenseItem(item));
                  return <tr key={itemId}>
                    <th scope="row"><div className="lw-labor-allocation-item">
                      <div><strong>{name}</strong>{item&&<small>{[item.location,item.specification].filter(Boolean).join(' · ')}</small>}</div>
                      {editable&&<button type="button" aria-label={name+' 연결 제거'} onClick={()=>changeItems(map=>map.delete(itemId))}>제거</button>}
                    </div></th>
                    <td>{item?won(item.currentAmount):'–'}</td>
                    <td title={'노무비 '+won(labor)+' · 경비 '+won(expense)}>{won(total)}</td>
                    <td data-unallocated={item&&!automatic&&item.currentAmount-total<-LABOR_ALLOCATION_EPSILON||undefined}>
                      {automatic?'자동 반영':item?won(item.currentAmount-total):'–'}</td>
                    <td>{editable?<input type="text" inputMode="decimal" autoComplete="off" aria-label={name+' 경비 배분액'}
                      value={inputAmount(value)} onChange={event=>{
                        const input=event.currentTarget.value;
                        changeItems(map=>map.set(itemId,input));
                      }}/>:won(positiveAmount(value))}</td>
                  </tr>;
                })}</tbody>
              </table>:<p className="lw-labor-allocation-empty">배분할 내역서 품목을 추가해 주세요.</p>}
            </div>
          </section>
        </div>
        <footer>
          {editable&&amounts.size>0&&<button type="button" className="lw-direct-labor-unassign"
            onClick={()=>changeItems(map=>map.clear())}>이 경비 연결 해제</button>}
          <button type="button" onClick={onClose}>{editable?'취소':'닫기'}</button>
          {editable&&<button type="submit" className="lw-direct-labor-primary">{expenses.length>1?'한 번에 반영':'문서에 반영'}</button>}
        </footer>
      </form>
    </DirectLaborDialog>
    {picker&&createPortal(<WorkbookLaborLedgerPicker popup={picker.popup} state={state} projectName={projectName}
      author={author} onChooseItems={choose} linkedItemIds={emptyItems} onClose={close}/>,picker.container)}
  </>;
}
