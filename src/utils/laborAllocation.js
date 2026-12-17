import {canFillLaborCurrent,ledgerRows,monthCloseAmounts,n,teamLaborReconciliation} from './laborWorkbook.js';

const EPSILON=0.000001;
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

export function laborAllocationTotals(row,draft){
  const linked=[...draft.amounts.values()].reduce((total,value)=>total+allocationAmount(value),0);
  const balance=row.payout-linked;
  const outside=draft.outside?Math.max(0,balance):0;
  return {linked,outside,unallocated:balance-outside};
}

export function laborAllocationBalances(state,drafts=new Map()){
  const ledger=ledgerRows(state);
  const {directEntries,outsideEntries,teamAllocation}=monthCloseAmounts(state,ledger);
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
  return new Map(ledger.map(row=>{
    const linked=totals.get(row.id)??0;
    const outsideExpense=outsideEntries.has(row.id);
    return [row.id,{...row,linked,available:row.currentAmount-linked,outsideExpense,
      automaticCurrent:!outsideExpense&&canFillLaborCurrent(state,row)}];
  }));
}

export function fillLaborAllocationBalances(state,workers,drafts,itemIds){
  const balances=laborAllocationBalances(state,drafts);
  const available=new Map(itemIds.map(id=>{
    const item=balances.get(id);
    return [id,item?.automaticCurrent?Infinity:item&&!item.outsideExpense?Math.max(0,item.available):0];
  }));
  const result=new Map(drafts);
  for(const row of workers){
    const original=result.get(row.id)??laborAllocationDraft(row);
    let unallocated=laborAllocationTotals(row,original).unallocated;
    if(unallocated<=EPSILON)continue;
    const amounts=new Map(original.amounts);
    for(const id of itemIds){
      const remaining=available.get(id);
      const portion=Math.min(remaining,unallocated);
      if(portion<=EPSILON)continue;
      amounts.set(id,allocationAmount(amounts.get(id))+portion);
      available.set(id,remaining-portion);
      unallocated-=portion;
      result.set(row.id,{...original,amounts});
      if(unallocated<=EPSILON)break;
    }
  }
  return result;
}

export function laborAllocationPosting(row,draft){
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
  if(total-row.payout>EPSILON)throw Error('연결 금액 합계가 지급액을 초과합니다.');
  if(ledgerLinks.length){
    const only=ledgerLinks.length===1?ledgerLinks[0]:null;
    if(only&&previous?.itemId===only.itemId&&(previous.amount==null||previous.amount==='')&&draft.amounts.get(only.itemId)===row.payout){
      only.amount=null;
    }
    return {posting:'linked',ledgerLinks,outsideRemainder:draft.outside};
  }
  return {posting:draft.outside?'outside':''};
}
