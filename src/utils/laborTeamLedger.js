import {n,paymentResult,payrollAllocationAmount} from './laborWorkbook.js';
import {PAYROLL_FIRST_ROW} from './laborWorkbookLayout.js';
import {constructionPaymentProcess} from './laborConstructionLayout.js';
import {PROCESS_STANDARDS} from '../config/laborStatementStandards.js';

const EPSILON=0.000001;
const add=(map,id,amount)=>map.set(id,(map.get(id)??0)+amount);
const sumAmounts=map=>[...map.values()].reduce((total,amount)=>total+amount,0);
export const hasTeamLaborLinks=payment=>payment.ledgerLinks!=null||payment.payrollLinks!=null;
export const teamPayrollNetAmount=row=>row.netPayout??row.payout;
const normalizedName=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();

export function teamPayrollJobFilter(process,phase){
  const stage=process==='P04'&&['단열','합지'].includes(phase)?phase:'';
  const label=stage||PROCESS_STANDARDS.find(item=>item.code===process)?.label;
  return {label,matches(row){
    const job=String(row.process||row.job||'').normalize('NFKC').trim();
    if(stage)return job.replace(/\s+/gu,'')===stage;
    const code=job==='경량'?'P05':constructionPaymentProcess(job);
    return code===process||row.directLabor?.relatedProcess===process;
  }};
}

export function teamPayrollLinkTotals(links){
  const totals=new Map();
  for(const {payrollId,amount} of links)add(totals,payrollId,n(amount));
  return totals;
}

export function distributeTeamPayrollLinks(ledgerLinks,selected,currentLinks,directEntries,otherLinks){
  const itemCapacity=new Map(ledgerLinks.map(({itemId,amount})=>[itemId,amount]));
  const unpaid=new Map(selected),assignments=new Map();
  const elsewhere=new Map();
  for(const {payrollId,itemId,amount} of otherLinks){
    if(!unpaid.has(payrollId))continue;
    if(!elsewhere.has(payrollId))elsewhere.set(payrollId,new Map());
    add(elsewhere.get(payrollId),itemId,n(amount));
  }

  function assign(payrollId,itemId,limit){
    const needed=unpaid.get(payrollId)??0,capacity=itemCapacity.get(itemId)??0;
    const amount=Math.min(needed,capacity,limit);
    if(amount<=0)return;
    if(!assignments.has(payrollId))assignments.set(payrollId,new Map());
    add(assignments.get(payrollId),itemId,amount);
    unpaid.set(payrollId,needed-amount);
    itemCapacity.set(itemId,capacity-amount);
  }

  // Preserve existing item choices, then match direct labor already posted to the same item.
  for(const {payrollId,itemId,amount} of currentLinks)assign(payrollId,itemId,n(amount));
  for(const {payrollId,linkedItems} of directEntries){
    for(const {itemId,amount} of linkedItems){
      const matched=(assignments.get(payrollId)?.get(itemId)??0)+(elsewhere.get(payrollId)?.get(itemId)??0);
      assign(payrollId,itemId,amount-matched);
    }
  }
  for(const payrollId of unpaid.keys()){
    for(const itemId of itemCapacity.keys()){
      if(unpaid.get(payrollId)<=0)break;
      assign(payrollId,itemId,Infinity);
    }
  }
  if(sumAmounts(unpaid)>EPSILON)throw Error('명세서 배분액이 내역서 품목 배분액을 초과합니다.');
  return [...assignments].flatMap(([payrollId,items])=>[...items].map(([itemId,amount])=>({payrollId,itemId,amount})));
}

export function sameTeamPayrollCandidates(payment,payroll,payments,allocated){
  const name=normalizedName(payment.name);
  if(!name||!(allocated>0)||allocated-payment.net>EPSILON)return [];
  const candidates=payroll.filter(row=>normalizedName(row.name)===name&&
    [teamPayrollNetAmount(row),payrollAllocationAmount(row)].some(amount=>Math.abs(amount-payment.net)<=EPSILON));
  if(!candidates.length)return [];

  const ids=new Set(candidates.map(row=>row.id)),shared=new Map();
  for(const other of payments){
    if(other.id===payment.id)continue;
    for(const link of other.payrollLinks??[]){
      if(ids.has(link.payrollId))add(shared,link.payrollId,n(link.amount));
    }
  }
  return candidates.map(row=>({...row,canMatch:allocated+(shared.get(row.id)??0)-payrollAllocationAmount(row)<=EPSILON}));
}

export function teamLedgerLinkAmount(links,link,payout){
  return links.length===1&&(link.amount==null||link.amount==='')?payout:n(link.amount);
}

export function reconcileTeamLabor(payments,payroll,directEntries){
  const entries=[],issues=[],unallocated=[],amounts=new Map(),payrollCoverage=new Map();
  const payrollItems=new Map(),netPayrollDeductions=new Map();
  const result={entries,issues,unallocated,amounts,payrollCoverage,payrollItems,netPayrollDeductions,standalone:0};
  const linkedPayments=payments.filter(hasTeamLaborLinks);
  if(!linkedPayments.length)return result;

  const byWorker=new Map(payroll.map((row,index)=>[row.id,{
    payout:payrollAllocationAmount(row),net:teamPayrollNetAmount(row),sheetRow:PAYROLL_FIRST_ROW+2*index,
  }]));
  const directByPayroll=new Map(directEntries.map(entry=>[entry.payrollId,entry]));
  for(const payment of linkedPayments){
    const label=payment.name||'시공팀 지급';
    const linked=new Map(),seen=new Map(),matchedByItem=new Map();
    let payout,shared=0;
    try{
      payout=paymentResult(payment).net;
      if(payout<=0||!payment.team)throw Error('팀과 지급액을 확인해 주세요.');
      if(!Array.isArray(payment.ledgerLinks)||!payment.ledgerLinks.length||
         payment.payrollLinks!=null&&!Array.isArray(payment.payrollLinks))throw Error('내역서 연결 품목을 확인해 주세요.');
      const links=payment.ledgerLinks;
      for(const link of links){
        const {itemId}=link;
        const amount=teamLedgerLinkAmount(links,link,payout);
        if(typeof itemId!=='string'||!itemId||linked.has(itemId)||amount<=0)throw Error('품목별 배분액을 확인해 주세요.');
        linked.set(itemId,amount);
      }
      if(sumAmounts(linked)-payout>EPSILON)throw Error('배분액이 팀 지급액을 초과합니다.');
      for(const {payrollId,itemId,amount:value} of payment.payrollLinks??[]){
        const amount=n(value),parts=seen.get(payrollId)??new Map();
        if(!byWorker.has(payrollId)||!linked.has(itemId)||parts.has(itemId)||amount<=0){
          throw Error('같은 지급으로 연결한 명세서 행과 품목을 확인해 주세요.');
        }
        parts.set(itemId,amount);
        seen.set(payrollId,parts);
        add(matchedByItem,itemId,amount);
        shared+=amount;
      }
      for(const [itemId,amount] of matchedByItem){
        if(amount-linked.get(itemId)>EPSILON)throw Error('같은 지급으로 연결한 금액이 품목 배분액을 초과합니다.');
      }
    }catch(error){
      issues.push(label+': '+error.message);
      continue;
    }
    const allocated=sumAmounts(linked),standalone=Math.max(0,allocated-shared);
    result.standalone+=standalone;
    entries.push({paymentId:payment.id,name:label,process:payment.process,payout,allocated,shared,standalone});
    if(payout-allocated>EPSILON)unallocated.push(label+': 내역서에 배분할 지급액이 남아 있습니다.');
    for(const [itemId,amount] of linked)add(amounts,itemId,amount);
    for(const [payrollId,items] of seen){
      const totals=payrollItems.get(payrollId)??new Map();
      for(const [itemId,amount] of items)add(totals,itemId,amount);
      payrollItems.set(payrollId,totals);
    }
  }

  for(const [payrollId,items] of payrollItems){
    const worker=byWorker.get(payrollId),direct=directByPayroll.get(payrollId);
    const directAmounts=new Map(direct?.linkedItems.map(({itemId,amount})=>[itemId,amount]));
    let overlap=0;
    for(const [itemId,amount] of items){
      const shared=Math.min(amount,Math.max(0,directAmounts.get(itemId)??0));
      add(amounts,itemId,-shared);
      overlap+=shared;
    }
    const matched=sumAmounts(items);
    const coverage=matched-overlap;
    const covered=sumAmounts(directAmounts)+(direct?.outsideAmount??0)+coverage;
    payrollCoverage.set(payrollId,coverage);
    if(matched-worker.payout>EPSILON||covered-worker.payout>EPSILON){
      issues.push('일용노무비명세서 '+worker.sheetRow+'행: 같은 지급의 품목이나 연결액이 지급액과 맞지 않습니다.');
    }else if(worker.payout-worker.net>EPSILON&&Math.abs(covered-worker.net)<=EPSILON){
      netPayrollDeductions.set(payrollId,worker.payout-worker.net);
    }
  }
  return result;
}
