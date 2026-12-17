import {canFillLaborCurrent,ledgerRows,monthCloseAmounts,n,teamLaborReconciliation} from './laborWorkbook.js';

export const LABOR_ALLOCATION_EPSILON=0.000001;
export const LABOR_ALLOCATION_SHORTFALL='labor-allocation-shortfall';
export function laborAllocationDraft(row){
  const assignment=row.directLabor;
  const links=assignment?.posting==='linked'?(assignment.ledgerLinks??[]):[];
  const amounts=new Map(links.map(({itemId,amount})=>[
    itemId,amount==null||amount===''?(links.length===1?row.payout:0):amount,
  ]));
  return {amounts,outside:assignment?.posting==='outside'||assignment?.posting==='linked'&&Boolean(assignment.outsideRemainder)};
}

function allocationAmount(value){
  try{return Math.max(0,n(value));}catch{return 0;}
}

export function laborAllocationAmountWithRemainder(draft,teamItems,itemId,remainder){
  return Math.max(n(draft.amounts.get(itemId)),teamItems?.get(itemId)??0)+remainder;
}

function teamCoverage(amounts,teamItems){
  let total=0;
  for(const [id,value] of teamItems??[])total+=Math.max(0,value-allocationAmount(amounts.get(id)));
  return total;
}

export function laborAllocationTotals(row,draft,teamItems){
  const direct=[...draft.amounts.values()].reduce((total,value)=>total+allocationAmount(value),0);
  const linked=direct+teamCoverage(draft.amounts,teamItems);
  const outside=draft.outside?Math.max(0,row.payout-direct):0;
  const covered=linked+outside;
  const expected=teamItems?.size&&Math.abs(covered-row.netPayout)<=LABOR_ALLOCATION_EPSILON?row.netPayout:row.payout;
  return {linked,outside,unallocated:expected-covered};
}

export function laborAllocationBalances(state,drafts=new Map()){
  const ledger=ledgerRows(state);
  const {directEntries,outsideEntries,teamAllocation,expenseLinks}=monthCloseAmounts(state,ledger);
  const entries=directEntries.filter(entry=>!drafts.has(entry.payrollId));
  for(const [payrollId,draft] of drafts)entries.push({payrollId,linkedItems:[...draft.amounts].map(
    ([itemId,value])=>({itemId,amount:allocationAmount(value)}))});
  const totals=new Map((drafts.size?teamLaborReconciliation(state,undefined,entries):teamAllocation).amounts);
  function add(itemId,amount){
    totals.set(itemId,(totals.get(itemId)??0)+amount);
  }
  for(const entry of entries){
    for(const {itemId,amount} of entry.linkedItems)add(itemId,amount);
  }
  for(const [itemId,amount] of expenseLinks.contract)add(itemId,amount);
  return new Map(ledger.map(row=>{
    const linked=totals.get(row.id)??0;
    const outsideExpense=outsideEntries.has(row.id);
    return [row.id,{...row,linked,available:row.currentAmount-linked,outsideExpense,
      automaticCurrent:!outsideExpense&&canFillLaborCurrent(state,row)}];
  }));
}

export function fillLaborAllocationBalances(state,workers,drafts,itemIds,teamItemsByWorker=teamLaborReconciliation(state).payrollItems){
  const balances=laborAllocationBalances(state,drafts);
  const available=new Map(itemIds.map(id=>{
    const item=balances.get(id);
    return [id,item?.automaticCurrent?Infinity:item&&!item.outsideExpense?Math.max(0,item.available):0];
  }));
  const result=new Map(drafts);
  for(const row of workers){
    const original=result.get(row.id)??laborAllocationDraft(row);
    const teamItems=teamItemsByWorker.get(row.id);
    let unallocated=laborAllocationTotals(row,original,teamItems).unallocated;
    if(unallocated<=LABOR_ALLOCATION_EPSILON)continue;
    const amounts=new Map(original.amounts);
    for(const id of itemIds){
      const remaining=available.get(id);
      const portion=Math.min(remaining,unallocated);
      if(portion<=LABOR_ALLOCATION_EPSILON)continue;
      amounts.set(id,Math.max(allocationAmount(amounts.get(id)),teamItems?.get(id)??0)+portion);
      available.set(id,remaining-portion);
      unallocated-=portion;
      result.set(row.id,{...original,amounts});
      if(unallocated<=LABOR_ALLOCATION_EPSILON)break;
    }
  }
  return result;
}

export function laborAllocationPosting(row,draft,teamItems){
  const ledgerLinks=[];
  const originalLinks=row.directLabor?.ledgerLinks??[];
  const previous=originalLinks.length===1?originalLinks[0]:null;
  let total=0;
  for(const [itemId,value] of draft.amounts){
    const amount=n(value);
    if(amount<0)throw Error('연결 금액은 0 이상이어야 합니다.');
    if(amount===0)continue;
    total+=amount;
    ledgerLinks.push({itemId,amount});
  }
  const shared=teamCoverage(draft.amounts,teamItems);
  if(total+shared-row.payout>LABOR_ALLOCATION_EPSILON)throw Error('연결 금액 합계가 지급액을 초과합니다.');
  if(draft.outside&&shared>LABOR_ALLOCATION_EPSILON){
    throw Error('이미 시공팀 지급에 연결된 금액이 있습니다. 남은 금액은 내역서 품목에 배분해 주세요.');
  }
  if(!draft.outside&&laborAllocationTotals(row,draft,teamItems).unallocated>LABOR_ALLOCATION_EPSILON){
    throw Object.assign(Error('지급액과 배분액이 일치하지 않습니다.'),{code:LABOR_ALLOCATION_SHORTFALL});
  }
  if(ledgerLinks.length){
    const only=ledgerLinks.length===1?ledgerLinks[0]:null;
    if(only&&previous?.itemId===only.itemId&&(previous.amount==null||previous.amount==='')&&only.amount===row.payout){
      only.amount=null;
    }
    return {posting:'linked',ledgerLinks,outsideRemainder:draft.outside};
  }
  return {posting:draft.outside?'outside':''};
}
