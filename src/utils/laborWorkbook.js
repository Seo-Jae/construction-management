import { PAYROLL_FIRST_ROW,PAYROLL_LAYOUT_VERSION,PROCESS_REPORT_LAYOUT_VERSION,LEDGER_LAYOUT_VERSION,SPLIT_LAYOUT_VERSION } from './laborWorkbookLayout.js';
import { evaluateNumericExpression } from './laborWorkbookFormula.js';
import { PROCESS_STANDARDS, PROCESS_STANDARD_VERSION, upgradeStatementProcessRow } from '../config/laborStatementStandards.js';
import {hasTeamLaborLinks,reconcileTeamLabor,sameTeamPayrollCandidates,teamLedgerLinkAmount} from './laborTeamLedger.js';

// The original XLSM's six business sheets, rewritten without executing VBA.
// Historical payroll, people, teams and construction records are intentionally not seeded.
export const uid = () => globalThis.crypto.randomUUID();
export const n = value => {
  if (value === '' || value == null) return 0;
  const result = typeof value==='number'?value+0:
    typeof value==='string'&&value.trim().startsWith('=')?evaluateNumericExpression(value.trim()):Number(String(value).replaceAll(',', ''));
  if (!Number.isFinite(result) || Math.abs(result) > 1e15) throw Error('유효한 숫자를 입력해 주세요.');
  return result;
};
export const sum = (rows, key) => rows.reduce((total, row) => total + n(row[key]), 0);
export const trunc = (value, unit = 1) => {
  const scaled=value/unit, integer=Math.round(scaled);
  // Allow floating-point noise at an integer boundary without moving a real decimal across it.
  const tolerance=Number.EPSILON*Math.abs(scaled);
  return (Math.abs(scaled-integer)<=tolerance?integer:Math.trunc(scaled))*unit;
};
export const monthDays = month => new Date(Number(month.slice(0,4)), Number(month.slice(5)), 0).getDate();
export const nextMonth = month => { const d = new Date(Number(month.slice(0,4)), Number(month.slice(5)), 1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; };
export const currentMonth = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'}).format(new Date());
const hasMonthlyCosts=rows=>Object.values(rows??{}).some(value=>value!==''&&value!=null);
export function costStartMonth(state,savedMonths=[]){
  const recorded=Object.entries(state.costs).flatMap(([month,rows])=>hasMonthlyCosts(rows)?[month]:[]);
  return [state.month,...savedMonths,...recorded].filter(month=>/^\d{4}-(0[1-9]|1[0-2])$/.test(month)).sort()[0]??state.month;
}
export function visibleCostMonths(state,months,startMonth=costStartMonth(state)){
  const firstYearEnd=startMonth.slice(0,4)+'-12';
  const endMonth=state.month>firstYearEnd?state.month:firstYearEnd;
  return months.filter(month=>month>=startMonth&&(month<=endMonth||hasMonthlyCosts(state.costs[month])));
}
export const workbookSignatureLabel = ({author}) => `작성자 ${author||'–'}`;
export const DEFAULT_RATES = {exempt:150000,income:0.027,minIncome:1000,resident:0.1,pension:0.045,health:0.0343,care:0.1152,employment:0.008,insuranceDays:8};
export const COST_LINES = [
  [5,'직접비_A','직접비'],[6,'간접비','안전관리비'],[7,'간접비','고용보험료'],[8,'간접비','국민연금'],[9,'간접비','건강보험료'],[10,'간접비','노인장기요양보험료'],[11,'간접비','매입부가세'],[12,'간접비','건설기계대금지급보증'],[13,'간접비','퇴직공제부금'],[14,'간접비','일반관리비 및 이윤 / 제잡비'],[15,'간접비','보증보험수수료'],[16,'간접비','환경관리비'],[17,'합계','총 공사비'],
  [18,'노무비','순수 작업노임'],[19,'노무비','식대'],[20,'소계','노무비 소계'],[21,'자재비','건자재 및 각종 (VAT 별도)'],[22,'자재비','안전관리비 환불'],[23,'자재비','기타 자재비'],[24,'소계','자재비 소계'],[25,'경비','지게차'],[26,'경비','숙소'],[27,'경비','생수'],[28,'경비','렌탈'],[29,'소계','경비 소계'],
  ...Array.from({length:12},(_,i)=>[30+i,'외주비',`외주 ${i+1}`]),[42,'소계','외주비 소계'],[43,'기타','기타 1'],[44,'기타','기타 2'],[45,'소계','기타 소계'],[46,'합계','총 투입비_B'],[48,'차액','기성대비투입비 (A-B)'],[49,'누계','누계 차액'],
];
export const COST_COMPUTED = new Set([17,20,24,29,42,45,46,48,49]);
export const COST_POSTED = new Set([18,19,25,26,27,28]);
export function blankWorkbook(month = currentMonth()) {
  return {schema:1,payrollLayoutVersion:PAYROLL_LAYOUT_VERSION,processReportLayoutVersion:PROCESS_REPORT_LAYOUT_VERSION,ledgerLayoutVersion:LEDGER_LAYOUT_VERSION,splitLayoutVersion:SPLIT_LAYOUT_VERSION,processStandardVersion:PROCESS_STANDARD_VERSION,month,basis:[],basisVersion:null,workers:[],payroll:[],split:{},expenses:[],adjustments:[],ledger:{},allocations:{},units:[],specialFloors:[],teams:[],payments:[],costs:{},costPlan:{initial:{},changed:{}},costLabels:{},rates:{...DEFAULT_RATES},formats:{},zoom:100,author:'',approver:''};
}

function isLaminatedSource(key){
  try{
    const parsed=JSON.parse(key);
    return Array.isArray(parsed)&&['합지','합지석고'].includes(parsed[2]);
  }catch{return false;}
}

export function upgradeWorkbookProcessStandard(state){
  if(state.processStandardVersion===PROCESS_STANDARD_VERSION)return state;
  const laminateTeams=new Set(Object.entries(state.constructionTeams??{}).filter(([key])=>isLaminatedSource(key)).map(([,team])=>team));
  for(const payment of state.payments){
    const keys=Array.isArray(payment.sourceUnits)?payment.sourceUnits:[];
    if([payment.sourceUnit,...keys].some(isLaminatedSource))laminateTeams.add(payment.team);
  }
  const moveWallCode=code=>code==='P04'?'P05':code;
  const movePaymentCode=row=>({...row,process:row.process==='P03'&&laminateTeams.has(row.team??row.id)?'P04':moveWallCode(row.process)});
  function mergeWallFields(fields){
    if(!fields||!Object.hasOwn(fields,'P04'))return fields;
    const {P04:legacyWall,...rest}=fields;
    return {...rest,P05:rest.P05===''?legacyWall:rest.P05??legacyWall};
  }
  return {...state,processStandardVersion:PROCESS_STANDARD_VERSION,basis:state.basis.map(upgradeStatementProcessRow),
    teams:state.teams.map(movePaymentCode),payments:state.payments.map(movePaymentCode),
    payroll:state.payroll.map(row=>({...row,process:moveWallCode(row.process)})),
    units:state.units.map(unit=>({...unit,quantities:mergeWallFields(unit.quantities),status:mergeWallFields(unit.status),teams:mergeWallFields(unit.teams)})),
  };
}

export function constructionTeamIdsInUse(state){
  const ids=new Set(Object.values(state.constructionTeams??{}));
  for(const unit of state.units)for(const id of Object.values(unit.teams??{}))ids.add(id);
  for(const payment of state.payments)ids.add(payment.team);
  return ids;
}
const basisItemKey=row=>JSON.stringify([row.item_name,row.specification,row.unit]);
const basisAmountInputs=[
  'contract_quantity','contract_material','contract_labor','contract_expense',
  'execution_quantity','execution_material','execution_labor','execution_expense',
];
export function contractBasis(rows) {
  const counts = new Map();
  return rows.map(row=>{
    const identity=JSON.stringify([row.location,row.item_name,row.specification,row.unit]);
    const occurrence=(counts.get(identity)||0)+1;counts.set(identity,occurrence);
    return {...row,id:identity+'#'+occurrence};
  });
}
export function syncBasis(state, rows, version) {
  const incoming=contractBasis(rows);
  const previousByPositionKey=new Map(contractBasis(state.basis).map((row,index)=>[row.id,state.basis[index]]));
  const previousByItem=new Map();
  for(const row of state.basis){
    const key=basisItemKey(row);
    previousByItem.set(key,previousByItem.has(key)?null:row);
  }
  const incomingCounts=new Map();
  for(const row of incoming){
    const key=basisItemKey(row);
    incomingCounts.set(key,(incomingCounts.get(key)??0)+1);
  }
  const previousIds=new Set([...state.basis.map(row=>row.id),...Object.keys(state.ledger)]);
  const occupiedIds=new Set([...previousIds,...incoming.map(row=>row.id)]);
  const basis=incoming.map(row=>{
    const exact=previousByPositionKey.get(row.id);
    if(exact)return {...row,id:exact.id};
    const key=basisItemKey(row),previous=previousByItem.get(key);
    // A location-only correction can keep its ledger and payment links when the item is unique.
    if(previous&&incomingCounts.get(key)===1&&basisAmountInputs.every(field=>n(previous[field])===n(row[field]))){
      return {...row,id:previous.id};
    }
    if(!previousIds.has(row.id))return row;
    const base=row.id.slice(0,row.id.lastIndexOf('#'));
    let occurrence=1;
    while(occupiedIds.has(base+'#'+occurrence))occurrence++;
    const id=base+'#'+occurrence;
    occupiedIds.add(id);
    return {...row,id};
  });
  const ids=new Set(basis.map(row=>row.id));
  const linkedItems=new Set(state.payroll.flatMap(row=>row.directLabor?.ledgerLinks?.map(link=>link.itemId)??[]));
  for(const payment of state.payments)for(const link of payment.ledgerLinks??[])linkedItems.add(link.itemId);
  for(const expense of state.expenses)for(const link of expenseLedgerItems(expense))linkedItems.add(link.itemId);
  const lost=state.basis.filter(row=>!ids.has(row.id)&&
    (linkedItems.has(row.id)||Object.values(state.ledger[row.id]||{}).some(value=>n(value)!==0)));
  if(lost.length)throw Error('기성 입력이 있는 '+lost.length+'개 품목이 변경되거나 삭제되었습니다. 해당 품목의 기성을 먼저 정리해 주세요.');
  const contractTotal=basis.reduce((total,row)=>total+(row.contract_amount==null?n(row.contract_quantity)*(n(row.contract_material)+n(row.contract_labor)+n(row.contract_expense)):n(row.contract_amount)),0);
  const costPlan={initial:{5:contractTotal,...state.costPlan?.initial},changed:{...state.costPlan?.changed,5:contractTotal}};
  return {...state,basis,basisVersion:version,costPlan};
}
export const ledgerProgressRate=(budget,remainingAmount)=>budget?(budget-remainingAmount)/budget:null;

export function ledgerRows(state) {
  const expenseOutside=expenseLedgerLinks(state).outside;
  return state.basis.map(item=>{
    const input=state.ledger[item.id]||{}, rate=n(item.execution_labor), quantity=n(item.execution_quantity);
    const linkedOutside=expenseOutside.get(item.id)??0;
    const outsideCurrentAmount=n(input.outsideCurrentAmount)||linkedOutside;
    const previous=n(input.previous), current=input.outsideCurrentAmount||rate<=0?n(input.current):
      n(input.current)||linkedOutside/rate;
    const cumulative=previous+current;
    const previousAmount=input.previousAmount==null?previous*rate:n(input.previousAmount);
    const outsidePreviousQuantity=n(input.outsidePreviousQuantity),outsidePreviousAmount=n(input.outsidePreviousAmount);
    const currentAmount=outsideCurrentAmount||current*rate;
    const budget=trunc(quantity*rate);
    const remainingAmount=budget-previousAmount-currentAmount+outsidePreviousAmount+outsideCurrentAmount;
    return {...item,_hasCurrentInput:input.current!=null&&String(input.current).trim()!=='',quantity,rate,budget,previous,previousAmount,
      outsidePreviousQuantity,outsidePreviousAmount,outsideCurrentAmount,current,currentAmount,cumulative,cumulativeAmount:previousAmount+currentAmount,
      remaining:quantity-cumulative+outsidePreviousQuantity+(outsideCurrentAmount?current:0),
      remainingAmount,progressRate:ledgerProgressRate(budget,remainingAmount)};
  });
}
// Match the original WorkerSearch VBA; explicit DB values always take priority.
export function workerDetails(worker) {
  const text=value=>String(value??'').trim();
  const digit=text(worker.residentId).replace(/\D/g,'')[6];
  const nationality=text(worker.nationality)||(text(worker.visa)?'외국인':/[1-4]/.test(digit||'')?'내국인':/[5-8]/.test(digit||'')?'외국인':'');
  const sameHolder=text(worker.name)&&text(worker.name).toLocaleLowerCase()===text(worker.holder).toLocaleLowerCase();
  return {...worker,nationality,holderEnglish:text(worker.holderEnglish)||(sameHolder?text(worker.english):'')};
}
export function payrollWorkDays(row,daysInMonth){
  let days=0;
  const count=Math.min(row.days?.length??0,daysInMonth);
  for(let i=0;i<count;i++)days+=n(row.days[i]);
  return days;
}
export const PAYROLL_DEDUCTION_CATEGORIES={
  lodging:'숙박 공제',meal:'식대 공제',construction:'시공 공제',other:'기타 공제',
};
export const payrollDeductionCategory=entry=>entry.category??'other';
function payrollDeductionsByCategory(entries){
  const amounts={lodging:0,meal:0,construction:0,other:0};
  for(const entry of entries??[]){
    const key=payrollDeductionCategory(entry);
    if(Object.hasOwn(amounts,key))amounts[key]+=n(entry.amount);
    else throw Error('공제 분류를 확인해 주세요.');
  }
  return amounts;
}
export function payrollRows(state) {
  const people=new Map(state.workers.map(row=>[row.id,row]));
  const rates=state.rates,daysInMonth=monthDays(state.month);
  return state.payroll.map(row=>{
    const worker=workerDetails(people.get(row.workerId)||{});
    const days=payrollWorkDays(row,daysInMonth);
    const rate=n(row.rate), gross=days*rate;
    const settlementByCategory=payrollDeductionsByCategory(row.settlementDeductions);
    const settlementDeduction=Object.values(settlementByCategory).reduce((total,amount)=>total+amount,0);
    const incomeRaw=trunc(Math.max(0,rate-n(rates.exempt))*days*n(rates.income),10);
    const autoIncome=incomeRaw>n(rates.minIncome)?incomeRaw:0;
    const value=(key,auto)=>row[key]===''||row[key]==null?auto:n(row[key]);
    const income=value('income',autoIncome),resident=value('resident',trunc(income*n(rates.resident),10));
    const pension=value('pension',days>=n(rates.insuranceDays)?trunc(gross*n(rates.pension),10):0);
    const health=value('health',days>=n(rates.insuranceDays)?trunc(gross*n(rates.health),10):0);
    const care=value('care',trunc(health*n(rates.care),10)),employment=value('employment',trunc(gross*n(rates.employment),10));
    const deduction=income+resident+pension+health+care+employment+n(row.meal)+n(row.construction);
    return {...worker,...row,_inputs:row,process:processLabels.get(row.process)||row.process||'',name:worker.name||'',english:worker.english||'',phone:worker.phone||'',bank:worker.bank||'',account:worker.account||'',holder:worker.holder||'',holderEnglish:worker.holderEnglish||'',residentId:worker.residentId||'',nationality:worker.nationality||'',visa:worker.visa||'',workDays:days,gross,
      settlementByCategory,settlementDeduction,settlementAdjustment:settlementDeduction?-settlementDeduction:0,statementTotal:gross-settlementDeduction,
      income,resident,pension,health,care,employment,deduction,net:gross-deduction};
  });
}
export function payrollSummary(state) {
  const workersByDay=Array.from({length:monthDays(state.month)},()=>new Set());
  let workDays=0,gross=0,settlementDeduction=0;
  for(const row of state.payroll){
    const rate=n(row.rate);
    settlementDeduction+=sum(row.settlementDeductions??[],'amount');
    for(let i=0;i<workersByDay.length;i++){
      const days=n(row.days?.[i]);
      workDays+=days;
      gross+=days*rate;
      if(row.workerId&&days>0)workersByDay[i].add(row.workerId);
    }
  }
  const attendance=workersByDay.map(workers=>workers.size);
  const totalAttendance=attendance.reduce((total,count)=>total+count,0);
  return {workDays,gross,attendance,totalAttendance,statementTotal:gross-settlementDeduction};
}
export function splitRows(state) {
  return payrollRows(state).map(row=>{
    const input=state.split[row.id]||{};
    const {settlementByCategory,settlementDeduction}=row;
    const deduction=key=>settlementByCategory[key]?n(input[key])+settlementByCategory[key]:input[key];
    const payoutBeforeDeduction=row.gross-n(input.lodging)-n(input.meal)-n(input.construction);
    return {...row,...input,_inputs:undefined,amount:row.gross,payoutBeforeDeduction,settlementDeduction,settlementByCategory,
      lodging:deduction('lodging'),meal:deduction('meal'),construction:deduction('construction'),otherDeduction:settlementByCategory.other,
      payout:payoutBeforeDeduction-settlementDeduction};
  });
}
// Ledger and team links cover the same earned labor when its cash payout is reduced by a deduction.
export const payrollAllocationAmount=row=>row.payoutBeforeDeduction??row.payout;
export function payrollAllocationRows(state){
  return splitRows(state).map(row=>({...row,netPayout:row.payout,payout:payrollAllocationAmount(row)}));
}
function readSettlementDeductions(entries){
  if(!Array.isArray(entries))throw Error('공제 내역을 확인해 주세요.');
  return entries.map(entry=>{
    const reason=typeof entry?.reason==='string'?entry.reason.trim():'';
    if(!reason)throw Error('공제 사유를 입력해 주세요.');
    const category=payrollDeductionCategory(entry);
    if(!Object.hasOwn(PAYROLL_DEDUCTION_CATEGORIES,category))throw Error('공제 분류를 확인해 주세요.');
    const raw=entry.amount;
    const amount=typeof raw==='number'||typeof raw==='string'&&/^[\d,]+$/.test(raw.trim())?n(raw):NaN;
    if(!Number.isSafeInteger(amount)||amount<=0)throw Error('공제액은 1원 이상의 정수로 입력해 주세요.');
    return {category,reason,amount};
  });
}
export function setPayrollDeductions(state,id,expected,entries){
  const row=state.payroll.find(row=>row.id===id);
  if(!row||JSON.stringify(row.settlementDeductions??[])!==JSON.stringify(expected)){
    throw Error('명세서 행의 공제 내역이 변경되었습니다. 공제 내역을 다시 열어 주세요.');
  }
  const deductions=readSettlementDeductions(entries);
  const next={...row};
  if(deductions.length){
    const payout=splitRows(state).find(row=>row.id===id).payoutBeforeDeduction;
    if(sum(deductions,'amount')>payout)throw Error('공제액이 공제 전 지급액을 초과합니다.');
    next.settlementDeductions=deductions;
  }else delete next.settlementDeductions;
  return {...state,payroll:state.payroll.map(item=>item===row?next:item)};
}
export const LABOR_COVER_AMOUNTS=[
  ['gross','총 노임'],['legacyDeduction','분할표 공제'],['settlementDeduction','명세서 공제'],['payout','실지급액'],
];
export function laborDeductionCover(state){
  const rows=splitRows(state);
  const team=teamLaborReconciliation(state,rows).standalone;
  const details=rows.flatMap((row,index)=>(row.settlementDeductions??[]).map(entry=>({
    payrollId:row.id,sheetRow:PAYROLL_FIRST_ROW+index*2,name:row.name,category:payrollDeductionCategory(entry),reason:entry.reason,amount:entry.amount,
  })));
  return {
    gross:sum(rows,'amount')+team,
    legacyDeduction:sum(rows,'amount')-sum(rows,'payoutBeforeDeduction'),
    settlementDeduction:sum(details,'amount'),
    payout:sum(rows,'payout')+team,
    details,
  };
}
export const otherPayout = row => n(row.amount)-n(row.lodging)-n(row.meal)-n(row.construction);
export function splitTotals(state) {
  const rows=splitRows(state), labor=sum(rows,'payout'), expenses=state.expenses.reduce((v,r)=>v+otherPayout(r),0),adjustments=state.adjustments.reduce((v,r)=>v+otherPayout(r),0);
  const team=teamLaborReconciliation(state,rows).standalone;
  return {labor,team,expenses,adjustments,total:labor+team+expenses-adjustments,gross:sum(rows,'amount')};
}
const processLabels=new Map(PROCESS_STANDARDS.map(process=>[process.code,process.label]));
export const DIRECT_LABOR_CODES=['P18','P19'];
export const LABOR_COST_ASSIGNMENT_LABEL='노무 원가 지정';
export function laborCostProcesses(assignment){
  return {cost:processLabels.get(assignment?.costProcess),related:processLabels.get(assignment?.relatedProcess)};
}
export function combinedLaborProcess(assignment){
  const {cost,related}=laborCostProcesses(assignment);
  return cost&&related?cost+'('+related+')':'';
}
export function directLaborAssignmentIssue({costProcess,relatedProcess,reason,posting,ledgerLinks}){
  if(!DIRECT_LABOR_CODES.includes(costProcess))return '원가 공종으로 직영 또는 양중을 선택하세요.';
  if(relatedProcess&&(!processLabels.has(relatedProcess)||relatedProcess===costProcess))return '관련 공종을 확인하세요.';
  if(!String(reason??'').trim())return '노무 원가 지정 사유를 입력하세요.';
  if(posting&&posting!=='outside'&&posting!=='linked')return '내역서 반영 방식을 확인하세요.';
  if(posting==='linked'){
    if(!Array.isArray(ledgerLinks)||!ledgerLinks.length)return '내역서 품목을 하나 이상 연결하세요.';
    const ids=new Set();
    for(const link of ledgerLinks){
      if(typeof link?.itemId!=='string'||!link.itemId||ids.has(link.itemId))return '내역서 연결 품목을 확인하세요.';
      ids.add(link.itemId);
      try{if(n(link.amount)<0)return '연결 금액은 0 이상이어야 합니다.';}catch{return '연결 금액을 숫자로 입력하세요.';}
    }
  }
  return '';
}
export function laborLedgerMatches(row,process){
  if(!process)return true;
  return row.composition==='복합'?[row.process_a,row.process_b,row.process_c].includes(process):row.process===process;
}
export function currentDirectLabor(state,payroll){
  if(!state.payroll.some(row=>row.directLabor))return [];
  return (payroll??splitRows(state)).flatMap((row,index)=>{
    const {id,directLabor}=row,payout=payrollAllocationAmount(row);
    if(!directLabor||directLaborAssignmentIssue(directLabor)||!(payout>0))return [];
    const {costProcess,relatedProcess,reason,posting,ledgerLinks=[],outsideRemainder}=directLabor;
    const linkedItems=posting==='linked'?ledgerLinks.map(({itemId,amount})=>({
      itemId,amount:amount==null||amount===''?(ledgerLinks.length===1?payout:0):n(amount),
    })):[];
    const linked=sum(linkedItems,'amount');
    const outside=posting==='outside'?payout:posting==='linked'&&outsideRemainder?Math.max(0,payout-linked):0;
    return [{month:state.month,payrollId:id,sheetRow:PAYROLL_FIRST_ROW+2*index,costProcess,
      relatedProcess:relatedProcess||'',reason:String(reason).trim(),amount:payout,outsideAmount:outside,linkedItems}];
  });
}

export function teamLaborReconciliation(state,payroll,directEntries){
  if(!state.payments.some(hasTeamLaborLinks))return reconcileTeamLabor([],[],[]);
  const rows=payroll??splitRows(state);
  return reconcileTeamLabor(state.payments,rows,directEntries??currentDirectLabor(state,rows));
}

export function setTeamLedgerLinks(state,{id,expected,ledgerLinks,payrollLinks,confirmedPayrollId}){
  const payment=state.payments.find(row=>row.id===id);
  if(!payment||JSON.stringify(payment)!==JSON.stringify(expected)){
    throw Error('시공팀 지급 내역이 변경되었습니다. 연결 창을 다시 열어 주세요.');
  }
  const combined=monthCloseAmounts(state);
  const ledgerById=new Map(ledgerRows(state).map(row=>[row.id,row]));
  for(const {itemId} of ledgerLinks){
    const item=ledgerById.get(itemId);
    if(!item)throw Error('변경되거나 삭제된 내역서 품목입니다. 품목을 다시 선택해 주세요.');
    if(item.rate<=0||combined.outsideEntries.has(itemId)||item.outsideCurrentAmount){
      throw Error(item.item_name+': 노무비 실행단가가 있는 내역서 품목을 선택해 주세요.');
    }
  }
  const confirmedLinks=confirmedPayrollId
    ? confirmedTeamPayrollLinks(state,payment,ledgerLinks,confirmedPayrollId)
    : payrollLinks;
  const nextPayment={...payment};
  if(ledgerLinks.length)nextPayment.ledgerLinks=ledgerLinks;
  else delete nextPayment.ledgerLinks;
  if(confirmedLinks.length)nextPayment.payrollLinks=confirmedLinks;
  else delete nextPayment.payrollLinks;
  const next={...state,payments:state.payments.map(row=>row===payment?nextPayment:row)};
  const issue=teamLaborReconciliation(next).issues.find(message=>!combined.teamAllocation.issues.includes(message));
  if(issue)throw Error(issue);
  return next;
}

function confirmedTeamPayrollLinks(state,payment,ledgerLinks,payrollId){
  const net=paymentResult(payment).net;
  const links=ledgerLinks.map(link=>({payrollId,itemId:link.itemId,amount:teamLedgerLinkAmount(ledgerLinks,link,net)}));
  const candidates=sameTeamPayrollCandidates({...payment,net},splitRows(state),state.payments,sum(links,'amount'));
  if(!candidates.some(row=>row.id===payrollId&&row.canMatch)){
    throw Error('명세서 행의 성명, 지급액 또는 연결액이 변경되었습니다. 연결할 행을 확인해 주세요.');
  }
  return links;
}

function monthCloseLaborLinkIssues(entries,ledger,outsideEntries,team,expenses){
  const ledgerById=new Map(ledger.map(row=>[row.id,row]));
  const totals=new Map(team.amounts),issues=[...team.issues,...team.unallocated,...expenses.issues];
  for(const entry of entries){
    const {sheetRow,amount,outsideAmount,linkedItems}=entry;
    const rowLabel='일용노무비명세서 '+sheetRow+'행';
    const teamCoverage=team.payrollCoverage.get(entry.payrollId)??0;
    const expected=amount-(team.netPayrollDeductions.get(entry.payrollId)??0);
    if(!outsideAmount&&!linkedItems.length&&!teamCoverage){
      issues.push(rowLabel+'의 내역서 연결 또는 별도 집행을 확인하세요.');
      continue;
    }
    if(linkedItems.some(item=>!(item.amount>0))||Math.abs(sum(linkedItems,'amount')+outsideAmount+teamCoverage-expected)>0.000001)
      issues.push(rowLabel+'의 연결 금액과 별도 집행액의 합계가 지급액과 일치해야 합니다.');
    for(const item of linkedItems)totals.set(item.itemId,(totals.get(item.itemId)||0)+item.amount);
  }
  for(const [itemId,total] of totals){
    const row=ledgerById.get(itemId);
    if(!row)issues.push('노무비에 삭제되거나 변경된 내역서 품목 연결이 있습니다.');
    else if(outsideEntries.has(itemId))issues.push(row.item_name+': 계약 외 경비에는 노무비를 연결할 수 없습니다.');
    else if(total-row.currentAmount>0.000001)issues.push(row.item_name+': 연결 노무비가 금회 기성을 초과합니다.');
  }
  for(const [itemId,amount] of expenses.contract){
    const row=ledgerById.get(itemId);
    if(amount+(totals.get(itemId)??0)-row.currentAmount>0.000001)
      issues.push(row.item_name+': 노무비와 경비 연결액의 합계가 금회 기성을 초과합니다.');
  }
  return issues;
}
export function directLaborRecords(state){
  return [...(state.directLaborCarry??[]),...(state.monthClose?.directLaborEntries??currentDirectLabor(state))];
}
export const OUTSIDE_EXPENSE_PROCESS={code:'계약 외',label:'계약 외 경비'};
export function laborCostAttribution(state,ledger=ledgerRows(state),summary=monthCloseAmounts(state,ledger)){
  // Linked payouts are already included in the destination ledger items.
  const records=[...(state.directLaborCarry??[]),...(state.monthClose?.directLaborEntries??summary.directEntries)].map(entry=>({
    ...entry,recognizedAmount:n(entry.outsideAmount??(entry.linkedItems?0:entry.amount)),
  }));
  return {records,outsideEntries:summary.outsideEntries,teamAmounts:summary.teamAllocation.amounts};
}
export function processExecutionEntries(state,ledger=ledgerRows(state),attribution=laborCostAttribution(state,ledger)) {
  return ledger.map(row=>{
    const composite=row.composition==='복합';
    const assigned=composite?[row.process_a,row.process_b,row.process_c].filter(Boolean):[row.process];
    const codes=[...new Set(assigned)].sort();
    const classified=codes.length>=(composite?2:1)&&codes.every(code=>processLabels.has(code));
    const code=classified?codes.join('+'):'미분류';
    const label=classified?codes.map(code=>processLabels.get(code)).join(' + '):'공종 미분류';
    const outside=attribution.outsideEntries.get(row.id);
    const currentExcluded=outside?row.currentAmount:row.outsideCurrentAmount;
    const excludedAmount=row.outsidePreviousAmount+currentExcluded;
    return {id:row.id,code,label,itemName:row.item_name,location:row.location,specification:row.specification,
      contract:n(row.contract_quantity)*n(row.contract_labor),budget:row.quantity*row.rate,
      spent:row.cumulativeAmount-excludedAmount,currentAmount:row.currentAmount-currentExcluded,excludedAmount,currentExcluded,
      outsideSpent:row.outsidePreviousAmount+(outside?.amount??row.outsideCurrentAmount),
      outsideCurrentAmount:outside?.amount??row.outsideCurrentAmount};
  });
}
export function processRows(state) {
  const emptyGroup=(code,label)=>({code,label,contract:0,budget:0,spent:0,currentAmount:0,currentDetails:[]});
  const groups=new Map(PROCESS_STANDARDS.map(({code,label})=>[code,emptyGroup(code,label)]));
  const outside=emptyGroup(OUTSIDE_EXPENSE_PROCESS.code,OUTSIDE_EXPENSE_PROCESS.label);
  const ledger=ledgerRows(state),attribution=laborCostAttribution(state,ledger);
  const linkedByItem=new Map();
  for(const entry of attribution.records){
    if(entry.month!==state.month)continue;
    for(const {itemId,amount} of entry.linkedItems??[]){
      if(!n(amount))continue;
      if(!linkedByItem.has(itemId))linkedByItem.set(itemId,[]);
      linkedByItem.get(itemId).push({payrollId:entry.payrollId,costProcess:entry.costProcess,relatedProcess:entry.relatedProcess,reason:entry.reason,amount:n(amount)});
    }
  }
  for(const entry of processExecutionEntries(state,ledger,attribution)){
    if(!groups.has(entry.code))groups.set(entry.code,emptyGroup(entry.code,entry.label));
    const group=groups.get(entry.code);
    group.contract+=entry.contract;
    group.budget+=entry.budget;
    group.spent+=entry.spent;
    group.currentAmount+=entry.currentAmount;
    outside.spent+=entry.outsideSpent;
    outside.currentAmount+=entry.outsideCurrentAmount;
    const description=[entry.location,entry.specification].filter(Boolean).join(' · ');
    if(entry.currentAmount){
      const links=linkedByItem.get(entry.id)??[];
      group.currentDetails.push({id:entry.id,label:entry.itemName,description,amount:entry.currentAmount,
        linkedAmount:sum(links,'amount'),teamLinkedAmount:attribution.teamAmounts.get(entry.id)??0,links});
    }
    if(entry.outsideCurrentAmount)outside.currentDetails.push({id:entry.id,label:entry.itemName,description,amount:entry.outsideCurrentAmount});
  }
  const workersById=new Map(state.workers.map(worker=>[worker.id,worker.name]));
  const namesByPayroll=new Map(state.payroll.map(row=>[row.id,workersById.get(row.workerId)]));
  for(const entry of attribution.records){
    const group=groups.get(entry.costProcess);
    group.spent+=entry.recognizedAmount;
    if(!entry.recognizedAmount||entry.month!==state.month)continue;
    group.currentAmount+=entry.recognizedAmount;
    group.currentDetails.push({id:entry.payrollId,label:namesByPayroll.get(entry.payrollId)||group.label,
      description:entry.reason,amount:entry.recognizedAmount});
  }
  if(outside.spent||outside.currentAmount)groups.set(outside.code,outside);
  return [...groups.values()].map(row=>{
    const remaining=row.budget-row.spent;
    const status=row.code===OUTSIDE_EXPENSE_PROCESS.code?'계약 외 경비':!row.budget?(row.spent?'예산 외 집행':'미배정'):
      !row.spent?'미집행':remaining< -0.000001?'초과집행':remaining<=0.000001?'예산소진':'집행중';
    return {...row,difference:row.contract-row.budget,remaining,actualDifference:row.contract-row.spent,
      ratio:row.budget?row.spent/row.budget:null,status};
  });
}
export function paymentResult(row) {
  const hasQuantity=row.quantity!==''&&row.quantity!=null, hasAmount=row.amount!==''&&row.amount!=null;
  const rate=n(row.rate), cut=n(row.cut)||1;
  if(![1,10,100,1000,10000].includes(cut))throw Error('절사단위는 1, 10, 100, 1000, 10000 중 선택하세요.');
  if(hasQuantity&&hasAmount)throw Error('수량과 금액 중 하나만 입력하세요.');
  const gross=hasAmount?n(row.amount):hasQuantity?trunc(n(row.quantity)*rate,cut):0;
  const pricedQuantity=hasAmount&&row.amountBasis?.unit===row.unit?row.amountBasis?.quantity:null;
  return {...row,settled:hasQuantity?n(row.quantity):pricedQuantity!=null?n(pricedQuantity):rate>0?gross/rate:null,
    gross,net:gross+n(row.extra)-n(row.deduction)};
}
export function constructionRows(state, process) {
  return state.units.map(unit=>({...unit,quantity:n(unit.quantities?.[process]),status:n(unit.status?.[process]),team:unit.teams?.[process]||''}));
}
export function constructionSummary(state,process) {
  const rows=constructionRows(state,process);
  const total=sum(rows,'quantity'),previous=sum(rows.filter(r=>r.status===1),'quantity'),current=sum(rows.filter(r=>r.status===2),'quantity');
  return {total,previous,current,remaining:total-previous-current};
}
const EXPENSE_COST_LINES={지게차:25,숙소:26,생수:27,렌탈:28};
// Bottled water is already included in the ledger's meal allowance.
const OUTSIDE_CONTRACT_CATEGORIES=['지게차','숙소','렌탈'];
const noExecutionBudget=row=>!row.quantity||(row.execution_amount==null||row.execution_amount===''
  ?row.quantity*(n(row.execution_material)+row.rate+n(row.execution_expense))
  :n(row.execution_amount))===0;
export function expenseCategory(label){
  return /^(지게차|숙소|생수|렌탈)(?:\s*(?:\d+|\([^()]+\)))?$/.exec(String(label??'').normalize('NFKC').trim())?.[1]??'';
}
export function isOutsideExpenseItem(item){
  return item.composition!=='복합'&&OUTSIDE_CONTRACT_CATEGORIES.includes(expenseCategory(item.item_name))&&
    noExecutionBudget({...item,quantity:n(item.execution_quantity),rate:n(item.execution_labor)});
}
export function expenseLedgerLinkIssue(expense,item){
  if(!item)return '변경되거나 삭제된 내역서 품목입니다. 품목을 다시 선택해 주세요.';
  if(isOutsideExpenseItem(item))return expenseCategory(item.item_name)===expenseCategory(expense.category)?'':
    '계약 외 경비 품목에는 같은 분류의 경비를 연결해 주세요.';
  return n(item.execution_labor)>0?'':'노무 실행단가가 있는 품목을 선택해 주세요.';
}
export function expenseLedgerItems(expense){
  return expense.ledgerLinks??(expense.ledgerItemId?[{itemId:expense.ledgerItemId,amount:null}]:[]);
}
export function expenseLedgerAllocations(expense){
  const links=expenseLedgerItems(expense);
  if(!Array.isArray(links))throw Error('경비의 내역서 품목 배분을 확인해 주세요.');
  const seen=new Set();
  return links.map(link=>{
    if(typeof link?.itemId!=='string'||!link.itemId||seen.has(link.itemId))
      throw Error('경비의 내역서 품목 배분을 확인해 주세요.');
    seen.add(link.itemId);
    const whole=links.length===1&&(link.amount==null||link.amount==='');
    const amount=whole?otherPayout(expense):n(link.amount);
    if(!whole&&amount<=0)throw Error('품목별 경비 배분액은 0원보다 커야 합니다.');
    return {itemId:link.itemId,amount};
  });
}
export function expenseLedgerLinks(state){
  const contract=new Map(),outside=new Map(),issues=[];
  const linked=state.expenses.filter(row=>row.ledgerItemId||row.ledgerLinks!=null);
  if(!linked.length)return {contract,outside,issues};
  const basis=new Map(state.basis.map(row=>[row.id,row]));
  for(const expense of linked){
    try{
      const allocations=expenseLedgerAllocations(expense);
      if(allocations.length&&Math.abs(sum(allocations,'amount')-otherPayout(expense))>0.000001)
        issues.push('노임분할표 '+expense.category+' 경비: 지급금액과 품목별 배분액의 합계가 일치해야 합니다.');
      for(const {itemId} of allocations){
        const issue=expenseLedgerLinkIssue(expense,basis.get(itemId));
        if(issue)throw Error(issue);
      }
      for(const {itemId,amount} of allocations){
        const item=basis.get(itemId);
        if(amount<=0)continue;
        const totals=isOutsideExpenseItem(item)?outside:contract;
        totals.set(itemId,(totals.get(itemId)??0)+amount);
      }
    }catch(error){issues.push('노임분할표 '+expense.category+' 경비: '+error.message);}
  }
  for(const [id,amount] of outside){
    const category=expenseCategory(basis.get(id).item_name);
    if(state.basis.filter(item=>expenseCategory(item.item_name)===category).length!==1)continue;
    const unlinked=state.expenses.filter(row=>!expenseLedgerItems(row).length&&expenseCategory(row.category)===category);
    const remaining=unlinked.reduce((total,row)=>total+otherPayout(row),0);
    if(remaining>0)outside.set(id,amount+remaining);
  }
  return {contract,outside,issues};
}
export function setExpenseLedgerLink(state,{id,expectedItemId,expectedAmount,itemId}){
  return setExpenseLedgerLinks(state,[{id,expectedAmount,
    expected:expectedItemId?[{itemId:expectedItemId,amount:null}]:[],links:itemId?[{itemId,amount:expectedAmount}]:[]}]);
}
export function setExpenseLedgerLinks(state,changes){
  const expenses=new Map(state.expenses.map(row=>[row.id,row]));
  const basis=new Map(state.basis.map(row=>[row.id,row]));
  for(const {id,expected,expectedAmount,links} of changes){
    const expense=expenses.get(id);
    if(!expense||JSON.stringify(expenseLedgerItems(expense))!==JSON.stringify(expected)||otherPayout(expense)!==expectedAmount)
      throw Error('경비 내역이 변경되었습니다. 연결 창을 다시 열어 주세요.');
    const allocations=expenseLedgerAllocations({...expense,ledgerLinks:links});
    if(allocations.length&&Math.abs(sum(allocations,'amount')-expectedAmount)>0.000001)
      throw Error(expense.category+' 경비의 지급금액과 배분액이 일치해야 합니다.');
    for(const {itemId} of allocations){
      const issue=expenseLedgerLinkIssue(expense,basis.get(itemId));
      if(issue)throw Error(issue);
    }
    const next={...expense};
    delete next.ledgerItemId;
    delete next.ledgerLinks;
    if(allocations.length===1)next.ledgerItemId=allocations[0].itemId;
    if(allocations.length>1)next.ledgerLinks=allocations;
    expenses.set(id,next);
  }
  return {...state,expenses:[...expenses.values()]};
}
const ownsLaborCurrent=entry=>entry?.autoLaborCurrent!==undefined&&entry.current===entry.autoLaborCurrent;

export function canFillLaborCurrent(state,row){
  const entry=state.ledger[row.id];
  const outsideExpense=isOutsideExpenseItem(row);
  const hasFormula=state.cellFormulas?.month===state.month&&state.cellFormulas.entries?.some(
    formula=>formula.sheet==='ledger'&&formula.row===row.id&&formula.key==='current');
  return row.rate>0&&!row.outsideCurrentAmount&&!outsideExpense&&!hasFormula&&(!row._hasCurrentInput||ownsLaborCurrent(entry));
}

export function syncLinkedLaborCurrent(state,linkedItems){
  const {contract:expenses}=expenseLedgerLinks(state);
  const targets=new Set(linkedItems);
  for(const id of expenses.keys())targets.add(id);
  for(const [id,entry] of Object.entries(state.ledger))if(ownsLaborCurrent(entry))targets.add(id);
  if(!targets.size)return false;

  const hasTeamPayments=state.payments.some(hasTeamLaborLinks);
  const payroll=hasTeamPayments?splitRows(state):undefined;
  const workingState=hasTeamPayments?state:{...state,payroll:state.payroll.filter(row=>
    row.directLabor?.posting==='linked'&&row.directLabor.ledgerLinks?.some(link=>targets.has(link.itemId)))};
  const directEntries=currentDirectLabor(workingState,payroll);
  const {amounts}=teamLaborReconciliation(state,payroll,directEntries);
  const withLinks=new Set([
    ...state.payroll.flatMap(row=>row.directLabor?.posting==='linked'?row.directLabor.ledgerLinks??[]:[]),
    ...state.payments.flatMap(row=>row.ledgerLinks??[]),
  ].map(link=>link.itemId));
  for(const [id,amount] of expenses){
    withLinks.add(id);
    amounts.set(id,(amounts.get(id)??0)+amount);
  }
  for(const {linkedItems:links} of directEntries){
    for(const {itemId,amount} of links){
      if(targets.has(itemId))amounts.set(itemId,(amounts.get(itemId)??0)+amount);
    }
  }

  let changed=false;
  for(const row of ledgerRows(state)){
    if(!targets.has(row.id))continue;
    const entry=state.ledger[row.id];
    if(!withLinks.has(row.id)||!canFillLaborCurrent(state,row)){
      if(ownsLaborCurrent(entry)){
        if(entry.current!=='')changed=true;
        entry.current='';
        if(!withLinks.has(row.id))delete entry.autoLaborCurrent;
        else entry.autoLaborCurrent='';
      }
      continue;
    }
    const amount=amounts.get(row.id)??0;
    const current=amount>0?amount/row.rate:'';
    if(typeof current==='number'&&(!Number.isFinite(current)||current>1e15)){
      throw Error(row.item_name+' 품목의 실행단가로 연결액을 금회기성 수량으로 환산할 수 없습니다.');
    }
    if((entry?.current??'')!==current)changed=true;
    if(entry?.autoLaborCurrent!==current)state.ledger[row.id]={...entry,current,autoLaborCurrent:current};
  }
  return changed;
}

export function serializeExpenseCategories(state){
  // Month closing reads the standard category from the saved document.
  const expenses=state.expenses.map(row=>{
    const category=expenseCategory(row.category);
    return category&&category!==row.category?{...row,category,categoryLabel:row.category}:row;
  });
  return expenses.some((row,i)=>row!==state.expenses[i])?{...state,expenses}:state;
}
export function restoreExpenseCategories(state){
  if(!state.expenses.some(row=>row.categoryLabel!=null))return state;
  return {...state,expenses:state.expenses.map(row=>{
    const {categoryLabel,...fields}=row;
    return categoryLabel!=null?{...fields,category:categoryLabel}:row;
  })};
}

export function monthCloseAmounts(state,ledger=ledgerRows(state)){
  const expenseLinks=expenseLedgerLinks(state);
  const expensesByCategory=new Map();
  for(const expense of state.expenses){
    const category=expenseCategory(expense.category);
    if(!expenseLedgerItems(expense).length&&OUTSIDE_CONTRACT_CATEGORIES.includes(category))
      expensesByCategory.set(category,(expensesByCategory.get(category)||0)+otherPayout(expense));
  }
  const outsideExpenses=[],outsideEntries=new Map(),explicitByCategory=new Map();
  for(const row of ledger){
    if(!expenseLinks.outside.has(row.id))continue;
    const category=expenseCategory(row.item_name);
    const item={id:row.id,quantity:row.current,amount:row.currentAmount};
    const items=explicitByCategory.get(category)??[];
    items.push(item);
    explicitByCategory.set(category,items);
    outsideEntries.set(row.id,item);
  }
  for(const [category,items] of explicitByCategory)outsideExpenses.push({category,amount:sum(items,'amount'),items});
  for(const [category,amount] of expensesByCategory){
    if(amount<=0)continue;
    const rows=ledger.filter(row=>!outsideEntries.has(row.id)&&expenseCategory(row.item_name)===category);
    if(!rows.length||rows.some(row=>row.composition==='복합'||!noExecutionBudget(row)))continue;
    const entered=rows.filter(row=>row.current!==0||row.outsideCurrentAmount!==0);
    if(entered.some(row=>row.current<0||row.currentAmount<0))continue;
    const ledgerAmount=sum(entered,'currentAmount');
    let items;
    if(entered.length&&entered.every(row=>row.currentAmount>0)&&Math.abs(ledgerAmount-amount)<=0.000001){
      items=entered.map(row=>({id:row.id,quantity:row.current,amount:entered.length===1?amount:row.currentAmount}));
    }else if(entered.length===1&&ledgerAmount===0){
      items=[{id:entered[0].id,quantity:entered[0].current,amount}];
    }else if(!entered.length&&rows.length===1){
      const [row]=rows;
      items=[{id:row.id,quantity:row.rate>0?amount/row.rate:0,amount}];
    }else continue;
    for(const item of items)outsideEntries.set(item.id,item);
    outsideExpenses.push({category,amount,items});
  }
  const directEntries=currentDirectLabor(state);
  const teamAllocation=teamLaborReconciliation(state,undefined,directEntries);
  const settlementDeduction=state.payroll.reduce((total,row)=>total+sum(row.settlementDeductions??[],'amount'),0);
  const netTeamDeduction=[...teamAllocation.netPayrollDeductions.values()].reduce((total,amount)=>total+amount,0);
  return {
    contractAmount:sum(ledger.filter(row=>!outsideEntries.has(row.id)),'currentAmount'),
    outsideAmount:sum(outsideExpenses,'amount'),
    settlementDeduction,
    settlementDeductionInClaim:settlementDeduction-netTeamDeduction,
    directLaborAmount:state.monthClose?.directLaborAmount??sum(directEntries,'outsideAmount'),
    directEntries,
    teamAllocation,
    laborLinkIssues:monthCloseLaborLinkIssues(directEntries,ledger,outsideEntries,teamAllocation,expenseLinks),
    expenseLinks,
    outsideExpenses,
    outsideEntries,
  };
}

export function costPosting(state,{onUnclassified}={}) {
  const split=splitTotals(state);
  const posting={18:0,19:0,25:0,26:0,27:0,28:0};
  const mealItems=new Set(state.basis.filter(row=>row.item_name.replaceAll(' ','')==='식대').map(row=>row.id));
  let unclassified=0,mealExpenses=0;
  for(const row of state.expenses){
    const payout=otherPayout(row);
    if(!payout)continue;
    const line=EXPENSE_COST_LINES[expenseCategory(row.category)];
    if(line)posting[line]+=payout;
    else unclassified++;
    const links=expenseLedgerAllocations(row);
    if(links.length)mealExpenses+=sum(links.filter(link=>mealItems.has(link.itemId)),'amount');
    else if(line===27)mealExpenses+=payout;
  }
  if(unclassified){
    if(!onUnclassified)throw Error('경비의 분류를 지게차·숙소·생수·렌탈 중 선택해 주세요.');
    onUnclassified(unclassified);
  }
  const meal=ledgerRows(state).filter(r=>r.item_name.replaceAll(' ','')==='식대').reduce((v,r)=>v+r.currentAmount,0);
  const netMeal=meal-mealExpenses;
  if(netMeal<-0.000001)throw Error('금회 식대가 식대에 반영할 경비보다 작습니다. 내역서의 식대를 확인하세요.');
  posting[19]=Math.max(0,netMeal);posting[18]=split.labor+split.team-split.adjustments-posting[19];
  return posting;
}
export function costRows(state, months, archiveCosts={}, postingOptions) {
  const posting=costPosting(state,postingOptions), all={...archiveCosts,...state.costs};
  const monthMap={};
  for(const month of months){const values={...(all[month]||{}),...(month===state.month?posting:{})};const add=(start,end)=>Array.from({length:end-start+1},(_,i)=>n(values[start+i])).reduce((a,b)=>a+b,0);
    values[17]=add(5,16);values[20]=add(18,19);values[24]=add(21,23);values[29]=add(25,28);values[42]=add(30,41);values[45]=add(43,44);values[46]=values[20]+values[24]+values[29]+values[42]+values[45];values[48]=n(values[5])-values[46];monthMap[month]=values;
  }
  let cumulative=0;for(const month of months){cumulative+=monthMap[month][48];monthMap[month][49]=cumulative;}
  const plans={};for(const key of ['initial','changed']){const v={...(state.costPlan?.[key]||{})};for(const [target,start,end] of [[17,5,16],[20,18,19],[24,21,23],[29,25,28],[42,30,41],[45,43,44]])v[target]=Array.from({length:end-start+1},(_,i)=>n(v[start+i])).reduce((a,b)=>a+b,0);v[46]=[20,24,29,42,45].reduce((a,k)=>a+n(v[k]),0);v[48]=n(v[5])-v[46];plans[key]=v;}
  return COST_LINES.map(([id,group,label])=>{
    const total=id===49?cumulative:months.reduce((v,m)=>v+n(monthMap[m][id]),0);
    const displayLabel=state.costLabels[id]||label;
    return {id,group,label:displayLabel,_customLabel:displayLabel!==label,initial:plans.initial[id]??'',changed:plans.changed[id]??'',
      ...Object.fromEntries(months.map(m=>[m,monthMap[m][id]??''])),total,remaining:id===49?'':n(plans.changed[id])-total};
  });
}
export const MONTH_CLOSE_PAYMENT_MISMATCH='금회 기성·계약 외 경비·계약 외 노무비의 합계가 노임분할표 지급합계와 일치하지 않습니다.';

export function monthCloseQuantityOverrun(row,outsideEntries){
  const previous=row.previous-row.outsidePreviousQuantity;
  const current=outsideEntries.has(row.id)?0:row.current;
  const cumulative=previous+current;
  const excess=cumulative-row.quantity;
  if(excess<=0.00001)return null;
  return {id:row.id,message:row.item_name+': 누계수량이 실행수량을 초과합니다.',
    specification:row.specification,unit:row.unit,execution:row.quantity,previous,current,cumulative,excess};
}

export function validateWorkbook(state,{closing=false}={}) {
  const errors=[];const attempt=fn=>{try{fn();}catch(e){errors.push(e.message);}};
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(state.month||''))errors.push('작성월을 확인하세요.');
  const ids=new Set(), people=new Set(state.workers.map(w=>w.id)), processes=new Set(PROCESS_STANDARDS.map(p=>p.code));
  attempt(()=>{for(const [key,value] of Object.entries(state.rates))if(n(value)<0)throw Error('공제율 설정은 음수일 수 없습니다: '+key);});
  for(const row of state.teams){if(!row.name?.trim()||!processes.has(row.process))errors.push('시공팀의 공종과 팀명을 입력하세요.');if(row.color&&!/^#[0-9a-f]{6}$/i.test(row.color))errors.push('시공팀 색상을 목록에서 선택하세요.');}
  for(const [id,values] of Object.entries(state.ledger))attempt(()=>{for(const value of Object.values(values))if(n(value)<0)throw Error('기성수량과 전회금액은 음수일 수 없습니다.');if(!state.basis.some(r=>r.id===id)&&Object.values(values).some(v=>n(v)))throw Error('기성의 연결 품목을 찾을 수 없습니다.');});
  for(const row of [...state.expenses,...state.adjustments])attempt(()=>{for(const key of ['amount','lodging','meal','construction'])if(n(row[key])<0)throw Error('분할표의 금액과 공제는 0 이상이어야 합니다.');if(otherPayout(row)<0)throw Error('분할표의 지급금액이 음수입니다.');});
  attempt(()=>{for(const row of splitRows(state)){
    if(row.settlementDeduction>0&&row.payout<-0.000001)throw Error(row.name+': 공제액이 공제 전 지급액을 초과합니다.');
    if(!row.settlementDeduction&&row.payout<0)throw Error('노임분할표의 공제액이 총 노임보다 큽니다.');
  }});
  for(const worker of state.workers){if(!worker.name?.trim())errors.push('근로자 성명을 입력하세요.');if(ids.has(worker.id))errors.push('근로자 ID가 중복되었습니다.');ids.add(worker.id);}
  for(const row of state.payroll)attempt(()=>{
    if(!people.has(row.workerId))throw Error('일용명세서의 근로자를 등록된 명단에서 선택하세요.');
    if(row.settlementDeductions!==undefined)readSettlementDeductions(row.settlementDeductions);
    if(row.directLabor){
      const issue=directLaborAssignmentIssue(row.directLabor);
      if(issue)throw Error(issue);
    }
    for(let i=0;i<31;i++){if(n(row.days?.[i])<0)throw Error('공수는 0 이상이어야 합니다.');if(i>=monthDays(state.month)&&n(row.days?.[i]))throw Error('해당 월에 없는 날짜의 출역값이 있습니다.');}
    for(const key of ['rate','income','resident','pension','health','care','employment','meal','construction'])if(n(row[key])<0)throw Error('일당과 공제액은 0 이상이어야 합니다.');
  });
  attempt(()=>{for(const r of payrollRows(state)){if(closing&&r.workDays>0&&n(r.rate)<=0)errors.push(r.name+': 출역이 있으나 일당이 없습니다.');if(r.net<0)errors.push(r.name+': 공제액이 총 노임보다 큽니다.');}});
  for(const row of state.payments)attempt(()=>{
    if(!row.name?.trim()||!processes.has(row.process))throw Error('노무지급 작성의 성명과 공종을 입력하세요.');
    const q=row.quantity!==''&&row.quantity!=null,a=row.amount!==''&&row.amount!=null;
    if(q===a)throw Error('노무지급 작성은 수량 또는 금액 중 하나만 입력하세요.');
    if(q&&(n(row.rate)<=0||!row.unit))throw Error('수량으로 지급할 때는 단위와 양수 단가가 필요합니다.');
    for(const key of ['quantity','amount','rate','extra','deduction'])if(n(row[key])<0)throw Error('노무지급 금액과 수량은 음수일 수 없습니다.');
    if(row.team&&!state.teams.some(t=>t.id===row.team&&t.process===row.process))throw Error('노무지급의 시공팀이 해당 공종에 없습니다.');
    if(paymentResult(row).net<0)throw Error('노무지급액이 음수입니다.');
  });
  const unitIds=new Set();for(const unit of state.units)attempt(()=>{if(!unit.building||!unit.unit)throw Error('물량DB에 동과 호를 입력하세요.');const key=unit.building+'|'+unit.unit;if(unitIds.has(key))throw Error('동·호가 중복되었습니다: '+key);unitIds.add(key);for(const code of processes){if(n(unit.quantities?.[code])<0)throw Error('세대 물량은 0 이상이어야 합니다.');if(![0,1,2].includes(n(unit.status?.[code])))throw Error('시공상태가 올바르지 않습니다.');const team=unit.teams?.[code];if(team&&!state.teams.some(t=>t.id===team&&t.process===code))throw Error('세대에 등록되지 않은 시공팀이 지정되었습니다.');}});
  if(!closing)attempt(()=>{errors.push(...teamLaborReconciliation(state).issues);});
  if(closing)attempt(()=>{
    const ledger=ledgerRows(state),split=splitTotals(state);
    const {contractAmount,outsideAmount,directLaborAmount,laborLinkIssues,settlementDeductionInClaim}=monthCloseAmounts(state,ledger);
    if(!state.basis.length)errors.push('계약·실행내역을 먼저 시스템에 적용하세요.');
    if(!state.payroll.length&&!state.expenses.some(row=>n(row.amount))&&!ledger.some(r=>r.current))errors.push('이번 달 입력된 노임 또는 기성이 없습니다.');
    errors.push(...laborLinkIssues);
    if(Math.abs(contractAmount+outsideAmount+directLaborAmount-split.total-settlementDeductionInClaim)>0.000001)errors.push(MONTH_CLOSE_PAYMENT_MISMATCH);
    for(const row of ledger){
      if(row.current<0||row.previous<0)errors.push(row.item_name+': 기성수량은 음수일 수 없습니다.');
      if(row.outsidePreviousQuantity<0||row.outsidePreviousQuantity>row.previous+0.00001||
        row.outsidePreviousAmount<0||row.outsidePreviousAmount>row.previousAmount+0.000001)
        errors.push(row.item_name+': 계약 외 경비의 전회기성을 확인하세요.');
    }
    costPosting(state);
  });
  return [...new Set(errors)];
}
export function rollover(state) {
  const issues=validateWorkbook(state,{closing:true});if(issues.length)throw Error(issues.join('\n'));
  const rows=ledgerRows(state),{outsideEntries}=monthCloseAmounts(state,rows);
  const ledger=Object.fromEntries(rows.map(row=>{
    const outside=outsideEntries.get(row.id);
    const outsidePreviousQuantity=row.outsidePreviousQuantity+(outside?.quantity??0);
    const outsidePreviousAmount=row.outsidePreviousAmount+(outside?.amount??0);
    return [row.id,{previous:row.previous+(outside?.quantity??row.current),previousAmount:row.previousAmount+(outside?.amount??row.currentAmount),
      current:'',...(outsidePreviousQuantity||outsidePreviousAmount?{outsidePreviousQuantity,outsidePreviousAmount}:{})}];
  }));
  const used=new Set(state.payroll.map(r=>r.workerId));
  const workers=state.workers.map(w=>used.has(w.id)?{...w,firstMonth:w.firstMonth||state.month,lastMonth:state.month,recordCount:n(w.recordCount)+1}:w);
  return {...state,workers,month:nextMonth(state.month),ledger,extraCells:{},directLaborCarry:directLaborRecords(state),payroll:[],split:{},expenses:[],adjustments:[],payments:[],units:state.units.map(u=>({...u,status:Object.fromEntries(Object.entries(u.status||{}).map(([k,v])=>[k,v===2?1:v]))})),costs:{...state.costs,[state.month]:{...state.costs[state.month],...costPosting(state)}}};
}
