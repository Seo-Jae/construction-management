import {constructionAssignmentKey,constructionPaymentKeys,constructionPaymentProcess} from './laborConstructionLayout.js';
import {n,paymentResult,uid} from './laborWorkbook.js';
import {patchWorkbookCells,removeWorkbookRows} from './laborWorkbookCells.js';

const normalizedUnit=value=>String(value??'').trim().toLowerCase()
  .replaceAll('㎡','m2').replaceAll('²','2').replaceAll('^','');
const entered=value=>value!==''&&value!=null;

export {constructionPaymentKeys};

export function closedConstructionPayments(archives,month){
  const paidKeys=new Set(),byKey=new Map();
  for(const archive of archives.filter(entry=>entry.month<=month).sort((a,b)=>b.month.localeCompare(a.month))){
    for(const payment of archive.payments??[]){
      const keys=constructionPaymentKeys(payment);
      if(!keys.length)continue;
      let result;
      try{result=paymentResult(payment);}catch{continue;}
      if(result.gross<=0&&result.net<=0)continue;
      const item={month:archive.month,id:payment.id,team:payment.name,amount:result.net,shared:keys.length>1};
      for(const key of keys){
        let parts;
        try{parts=JSON.parse(key);}catch{continue;}
        if(!Array.isArray(parts)||parts.length!==3||parts.some(part=>part==null||part===''))continue;
        paidKeys.add(key);
        if(!byKey.has(key))byKey.set(key,[]);
        byKey.get(key).push(item);
      }
    }
  }
  return {paidKeys,byKey};
}

export function constructionPaymentUnits(source,links){
  const rowsByProcess=source?.rowsByProcess??{};
  return (source?.processes??Object.keys(rowsByProcess)).flatMap(process=>{
    const rows=rowsByProcess[process]??[];
    const code=constructionPaymentProcess(process,links);
    return code?rows.map(unit=>({
      key:constructionAssignmentKey(unit,process),unit,process,code,
    })):[];
  });
}

function paymentCoverage(entries){
  const houses=new Set(),amounts=new Map();
  let missing=0;
  for(const {unit} of entries){
    houses.add(JSON.stringify([unit.building,unit.unit]));
    if(unit.quantity==null){missing++;continue;}
    const measure=unit.measurementUnit||'';
    amounts.set(measure,(amounts.get(measure)||0)+Number(unit.quantity));
  }
  return {households:houses.size,amounts,missing};
}

function paymentGroup(payment){
  try{
    const rate=n(payment.rate),unit=normalizedUnit(payment.unit);
    if(rate>0&&unit)return 'pricing:'+JSON.stringify([payment.team,unit,rate]);
  }catch{/* Keep malformed legacy records separate so they can be corrected. */}
  return 'payment:'+payment.id;
}

export function setConstructionTeam(state,key,team,month){
  if(team)(state.constructionTeams??={})[key]=team;
  else if(state.constructionTeams)delete state.constructionTeams[key];
  if(team&&month)(state.constructionAssignmentMonths??={})[key]=month;
  else if(state.constructionAssignmentMonths)delete state.constructionAssignmentMonths[key];
}

export function constructionPaymentScope(monthUnits,selection,{
  month,teams,payments,constructionTeams:assignments,constructionAssignmentMonths:assignmentMonths,
},printSelection=null,process=null,closedPayments){
  const unitsByKey=new Map(monthUnits.map(entry=>[entry.key,entry]));
  const teamsById=new Map(teams.filter(team=>team.name?.trim()).map(team=>[team.id,team]));
  const existingByKey=new Map();
  for(const payment of payments){
    const record={payment,grouping:paymentGroup(payment)};
    for(const key of constructionPaymentKeys(payment)){
      if(!existingByKey.has(key))existingByKey.set(key,record);
    }
  }
  const assignedThisMonth=key=>Boolean(month&&assignmentMonths?.[key]===month);
  const visible=monthUnits.filter(({key,unit,process:siteProcess})=>(process==null||siteProcess===process)&&
    (!printSelection||printSelection.has(key))&&
    (!closedPayments?.has(key)||existingByKey.has(key))&&
    (selection?selection.has(key):unit.status==='current'||assignedThisMonth(key)||existingByKey.has(key)));
  const visibleKeys=new Set(visible.map(entry=>entry.key));
  const groups=new Map();
  let unassigned=0;
  for(const entry of visible){
    const saved=existingByKey.get(entry.key),payment=saved?.payment;
    const team=teamsById.get(payment?.team||assignments?.[entry.key]);
    if(!team||team.process!==entry.code){unassigned++;continue;}
    if(!selection&&!saved&&!assignedThisMonth(entry.key))continue;
    const closed=Boolean(payment&&constructionPaymentKeys(payment).some(key=>closedPayments?.has(key)));
    const grouping=closed?'closed:'+payment.id:saved?.grouping??'team:'+team.id;
    if(!groups.has(grouping))groups.set(grouping,{team,payments:new Map(),entries:[],closed});
    const group=groups.get(grouping);
    if(payment)group.payments.set(payment.id,payment);
    group.entries.push(entry);
  }

  const lines=[...groups.values()].map(group=>{
    const {team,entries}=group;
    const saved=[...group.payments.values()].sort((a,b)=>String(a.id).localeCompare(String(b.id)));
    const payment=saved[0],id=payment?'payment:'+payment.id:'team:'+team.id;
    const members=saved.map(record=>{
      const keys=constructionPaymentKeys(record),covered=keys.map(key=>unitsByKey.get(key)).filter(Boolean);
      return {payment:record,keys,...paymentCoverage(covered),incompleteCoverage:covered.length<keys.length};
    });
    const keys=payment?[...new Set(members.flatMap(member=>member.keys))]:entries.map(entry=>entry.key);
    const covered=payment?keys.map(key=>unitsByKey.get(key)).filter(Boolean):entries;
    const processes=[...new Set((covered.length?covered:entries).map(entry=>entry.process))];
    const first=covered[0]?.unit;
    const linkedHousehold=first&&String(first.building).replace(/동$/,'')+'동 '+first.unit+'호';
    return {id,team,payment,members,processes,linkedHousehold,closed:group.closed,...paymentCoverage(covered),
      outside:payment?keys.filter(key=>!visibleKeys.has(key)).length:0,keys,
      outsideCompletionMonth:covered.filter(({unit})=>unit.status!=='current').length,
      incompleteCoverage:covered.length<keys.length,
      signature:JSON.stringify([team.id,keys,members.map(({payment:p,keys})=>
        [p.id,keys,p.unit,p.amount,p.amountBasis,p.quantity,p.rate,p.cut,p.extra,p.deduction])]),
    };
  });
  lines.sort((a,b)=>a.team.name.localeCompare(b.team.name,'ko-KR')||Number(Boolean(b.payment))-Number(Boolean(a.payment)));
  return {lines,unassigned};
}

export const MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH=24;

export function constructionPaymentUnit(value){
  const unit=String(value??'').trim();
  if(!unit)throw Error('지급 단위를 입력해 주세요.');
  if(unit.length>MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH)throw Error('지급 단위는 24자 이내로 입력해 주세요.');
  return unit;
}

function measuredPaymentQuantity(line,unit){
  if(!unit||line.incompleteCoverage)return null;
  if(unit==='세대'||unit==='호')return line.households;
  if(line.missing>0)return null;
  const values=[...line.amounts].filter(([measure])=>normalizedUnit(measure)===unit);
  return values.length?values.reduce((total,[,value])=>total+value,0):null;
}

function defaultPaymentUnit(line){
  const measures=[...line.amounts.keys()];
  const first=measures[0],normalized=normalizedUnit(first);
  return !line.missing&&normalized&&measures.every(unit=>normalizedUnit(unit)===normalized)?first:'세대';
}

const wholeWon=value=>/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(String(value??'').trim());
const partsOf=line=>line.members?.length?line.members:[line];

function availableQuantity(part,unit){
  const payment=part.payment;
  if(unit===normalizedUnit(payment?.unit)){
    if(entered(payment?.quantity))return n(payment.quantity);
    if(payment?.amountBasis?.unit===payment?.unit&&entered(payment?.amountBasis?.quantity))return n(payment.amountBasis.quantity);
  }
  return measuredPaymentQuantity(part,unit);
}

function calculatedRate(amount,quantity){
  const divisor=Number(String(quantity??'').replaceAll(',',''));
  return wholeWon(amount)&&divisor>0?Math.round(Number(String(amount).replaceAll(',',''))/divisor):'';
}

export function constructionPaymentBasis(line,draft){
  const payment=line.payment;
  const unit=draft?.unit??(payment?payment.unit??'':defaultPaymentUnit(line));
  const normalized=normalizedUnit(unit),parts=partsOf(line);
  const quantities=parts.map(part=>availableQuantity(part,normalized));
  const quantity=draft?.quantity??(quantities.some(value=>value===null)?null:quantities.reduce((sum,value)=>sum+value,0));
  const directAmount=draft?.amount!==undefined||draft?.rate===undefined&&parts.every(part=>entered(part.payment?.amount));
  const savedRate=payment?.rate;
  const rate=draft?.rate??(draft?.amount!==undefined?calculatedRate(draft.amount,quantity):
    directAmount&&!entered(savedRate)?calculatedRate(payment.amount,quantity):savedRate??'');
  return {unit,directAmount,quantity,rate,manualQuantity:!!normalized&&parts.some(part=>measuredPaymentQuantity(part,normalized)===null)};
}

function splitTotal(total,weights,integer=false){
  const weight=weights.reduce((sum,value)=>sum+value,0);
  let usedWeight=0,usedTotal=0;
  return weights.map((value,index)=>{
    usedWeight+=value;
    const portion=weight?usedWeight/weight:(index+1)/weights.length;
    const accumulated=index===weights.length-1?total:integer?Math.round(total*portion):total*portion;
    const piece=accumulated-usedTotal;
    usedTotal=accumulated;
    return piece;
  });
}

function parseQuantity(value){
  if(value==null||typeof value!=='number'&&!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(String(value).trim())||n(value)<0){
    throw Error('지급 수량을 확인해 주세요.');
  }
  return n(value);
}

function totalPayments(records){
  const amounts=records.map(paymentResult);
  if(amounts.some(row=>n(row.net)<0))throw Error('공제 후 지급액이 음수입니다.');
  return {records,gross:amounts.reduce((sum,row)=>sum+n(row.gross),0),net:amounts.reduce((sum,row)=>sum+n(row.net),0)};
}

export function constructionPaymentTotals(line,draft){
  const parts=partsOf(line);
  if(!draft)return line.payment?totalPayments(parts.map(part=>part.payment)):null;
  const basis=constructionPaymentBasis(line,draft);
  const unit=constructionPaymentUnit(basis.unit);
  const originalQuantities=parts.map(part=>availableQuantity(part,normalizedUnit(unit)));
  const quantities=draft.quantity===undefined?originalQuantities:splitTotal(parseQuantity(draft.quantity),
    parts.map((part,index)=>Math.max(0,originalQuantities[index]??part.households)));
  const rateEntered=draft.rate!==undefined,amountEntered=draft.amount!==undefined;
  if(rateEntered&&(!wholeWon(draft.rate)||n(draft.rate)<=0))throw Error('단가를 1원 이상의 정수로 입력해 주세요.');
  if(amountEntered&&!wholeWon(draft.amount))throw Error('금회금액을 0원 이상의 정수로 입력해 주세요.');
  const totalQuantity=amountEntered?parseQuantity(basis.quantity):null;
  if(amountEntered&&!totalQuantity)throw Error('단가를 계산할 지급 수량을 0보다 크게 입력해 주세요.');
  const amountParts=amountEntered?splitTotal(n(draft.amount),quantities.map(parseQuantity),true):null;
  const records=parts.map(({payment},index)=>{
    const quantity=quantities[index],row={...payment,unit};
    if(!amountEntered&&(rateEntered||!entered(payment?.amount))){
      const rate=n(rateEntered?draft.rate:payment?.rate);
      if(rate<=0)throw Error('단가를 1원 이상의 정수로 입력해 주세요.');
      return {...row,quantity:parseQuantity(quantity),rate,amount:'',amountBasis:null};
    }
    const amount=amountEntered?amountParts[index]:payment.amount;
    if(amountEntered||draft.quantity!==undefined||normalizedUnit(unit)!==normalizedUnit(payment.unit)){
      const rate=amountEntered?calculatedRate(draft.amount,totalQuantity):calculatedRate(amount,quantity);
      return {...row,quantity:'',rate:rate===''?payment?.rate??'':rate,amount,
        amountBasis:quantity==null?null:{unit,quantity}};
    }
    return {...row,amountBasis:row.amountBasis?{...row.amountBasis,unit}:null};
  });
  return totalPayments(records);
}

export function removeConstructionPayments(state,monthUnits,selection,requests,process,closedPayments){
  const {lines}=constructionPaymentScope(monthUnits,selection,state,null,process,closedPayments);
  const byId=new Map(lines.map(line=>[line.id,line]));
  const ids=new Set(),keys=new Set();
  for(const {id,signature} of requests){
    const line=byId.get(id);
    if(!line?.payment||line.signature!==signature){
      throw Error('지급 내역이 변경되었습니다. 취소할 내역을 다시 확인해 주세요.');
    }
    if(line.outside||line.incompleteCoverage){
      throw Error('지급에 포함된 세대를 모두 확인한 뒤 취소해 주세요.');
    }
    for(const {payment} of line.members)ids.add(String(payment.id));
    for(const key of line.keys)keys.add(key);
  }
  if(!ids.size)throw Error('펼쳐진 지급 내역을 확인해 주세요.');
  removeWorkbookRows(state,'payments',ids);
  return [...keys].filter(key=>!closedPayments?.has(key));
}

export function applyConstructionPaymentAmounts(state,monthUnits,selection,updates,process,closedPayments){
  const {lines}=constructionPaymentScope(monthUnits,selection,state,null,process,closedPayments);
  const byId=new Map(lines.map(line=>[line.id,line]));
  const patches=[],created=[];
  const used=new Set();
  for(const draft of updates){
    const {id,signature}=draft;
    const line=byId.get(id);
    if(!line||line.signature!==signature||used.has(id)){
      throw Error('시공팀 배정 또는 지급 내역이 변경되었습니다. 입력값을 다시 확인해 주세요.');
    }
    if(line.closed)throw Error('이전 월에 지급이 확정된 세대가 포함되어 있습니다. 지급 내역을 확인해 주세요.');
    used.add(id);
    const {payment,team,keys,processes}=line;
    const {records}=constructionPaymentTotals(line,draft);
    if(payment){
      for(const [index,record] of records.entries()){
        const original=line.members[index].payment;
        for(const key of ['unit','quantity','rate','amount','amountBasis']){
          if(draft[key]!==undefined||JSON.stringify(record[key]??null)!==JSON.stringify(original[key]??null)){
            patches.push({id:original.id,key,value:record[key]});
          }
        }
      }
    }else{
      created.push({...records[0],id:uid(),sourceUnits:keys,process:team.process,team:team.id,name:team.name,
        cut:1,note:processes.join(' · ')+' · '+line.households+'세대'});
    }
  }
  state.payments.push(...created);
  return patches.length?patchWorkbookCells(state,'payments',patches):state;
}
