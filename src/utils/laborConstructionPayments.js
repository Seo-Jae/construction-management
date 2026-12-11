import {constructionAssignmentKey,constructionPaymentProcess} from './laborConstructionLayout.js';
import {n,paymentResult,uid} from './laborWorkbook.js';
import {patchWorkbookCells} from './laborWorkbookCells.js';

const entered=value=>value!==''&&value!=null;

export function constructionPaymentKeys(payment){
  return [...new Set([payment.sourceUnit,...(Array.isArray(payment.sourceUnits)?payment.sourceUnits:[])].filter(Boolean))];
}

export function constructionMonthPaymentUnits(source){
  return Object.entries(source?.rowsByProcess||{}).flatMap(([process,rows])=>{
    const code=constructionPaymentProcess(process);
    return code?rows.filter(unit=>unit.status==='current').map(unit=>({
      key:constructionAssignmentKey(unit,process),unit,process,code,
    })):[];
  });
}

function usesQuantity(payment){
  if(!payment||!entered(payment.quantity)||entered(payment.amount)||!payment.unit)return false;
  try{return n(payment.rate)>0;}catch{return false;}
}

export function constructionPaymentScope(monthUnits,selection,teams,assignments,payments){
  const unitsByKey=new Map(monthUnits.map(entry=>[entry.key,entry]));
  const visible=selection?monthUnits.filter(entry=>selection.has(entry.key)):monthUnits;
  const visibleKeys=new Set(visible.map(entry=>entry.key));
  const teamsById=new Map(teams.filter(team=>team.name?.trim()).map(team=>[team.id,team]));
  const existingByKey=new Map();
  for(const payment of payments)for(const key of constructionPaymentKeys(payment)){
    if(!existingByKey.has(key))existingByKey.set(key,payment);
  }
  const groups=new Map();
  let unassigned=0;
  for(const entry of visible){
    const payment=existingByKey.get(entry.key);
    const team=teamsById.get(payment?.team||assignments?.[entry.key]);
    if(!team||team.process!==entry.code){unassigned++;continue;}
    const id=payment?'payment:'+payment.id:'team:'+team.id;
    if(!groups.has(id))groups.set(id,{id,team,payment,entries:[]});
    groups.get(id).entries.push(entry);
  }

  const lines=[...groups.values()].map(group=>{
    const {id,team,payment,entries}=group;
    const keys=payment?constructionPaymentKeys(payment):entries.map(entry=>entry.key);
    const covered=payment?keys.map(key=>unitsByKey.get(key)).filter(Boolean):entries;
    const processes=[...new Set((covered.length?covered:entries).map(entry=>entry.process))];
    const houses=new Set(covered.map(({unit})=>JSON.stringify([unit.building,unit.unit])));
    const amounts=new Map();
    let missing=0;
    for(const {unit} of covered){
      if(unit.quantity==null){missing++;continue;}
      const unitName=unit.measurementUnit||'';
      amounts.set(unitName,(amounts.get(unitName)||0)+Number(unit.quantity));
    }
    const first=covered[0]?.unit;
    const linkedHousehold=first&&String(first.building).replace(/동$/,'')+'동 '+first.unit+'호';
    return {id,team,payment,processes,households:houses.size,linkedHousehold,amounts,missing,
      outside:payment?keys.filter(key=>!visibleKeys.has(key)).length:0,keys,
      editable:!usesQuantity(payment),
      signature:JSON.stringify([team.id,keys,payment?.unit,payment?.amount,payment?.quantity,payment?.rate,payment?.extra,payment?.deduction]),
    };
  });
  lines.sort((a,b)=>a.team.name.localeCompare(b.team.name,'ko-KR')||Number(Boolean(b.payment))-Number(Boolean(a.payment)));
  return {lines,unassigned,eligible:visible.length};
}

function parseConstructionPaymentAmount(value){
  const text=String(value).trim();
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text))throw Error('금액은 0 이상의 원 단위 정수로 입력해 주세요.');
  return n(text);
}

export const MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH=24;

export function constructionPaymentUnit(value){
  const unit=String(value??'').trim();
  if(!unit)throw Error('지급 단위를 입력해 주세요.');
  if(unit.length>MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH)throw Error('지급 단위는 24자 이내로 입력해 주세요.');
  return unit;
}

export function constructionPaymentTotals(line,value){
  if(!line.payment&&value===undefined)return null;
  const row=value===undefined?line.payment:{...line.payment,quantity:'',amount:parseConstructionPaymentAmount(value)};
  return paymentResult(row);
}

export function applyConstructionPaymentAmounts(state,monthUnits,selection,updates){
  const {lines}=constructionPaymentScope(monthUnits,selection,state.teams,state.constructionTeams,state.payments);
  const byId=new Map(lines.map(line=>[line.id,line]));
  const patches=[],created=[];
  const used=new Set();
  for(const {id,signature,amount:inputAmount,unit:inputUnit} of updates){
    const line=byId.get(id);
    if(!line?.editable||line.signature!==signature||used.has(id)){
      throw Error('시공팀 배정 또는 지급 내역이 변경되었습니다. 입력값을 다시 확인해 주세요.');
    }
    used.add(id);
    const {payment,team,keys,processes}=line;
    const unit=constructionPaymentUnit(inputUnit??payment?.unit);
    if(inputAmount===undefined&&!entered(payment?.amount))throw Error('금회금액을 입력해 주세요.');
    const totals=constructionPaymentTotals(line,inputAmount);
    if(totals.net<0)throw Error(team.name+': 공제 후 지급액이 음수입니다.');
    if(payment){
      if(unit!==payment.unit)patches.push({id:payment.id,key:'unit',value:unit});
      if(inputAmount!==undefined){
        patches.push({id:payment.id,key:'amount',value:totals.gross});
        if(entered(payment.quantity))patches.push({id:payment.id,key:'quantity',value:''});
      }
    }else{
      created.push({id:uid(),sourceUnits:keys,process:team.process,team:team.id,name:team.name,unit,
        quantity:'',amount:totals.gross,cut:1,note:processes.join(' · ')+' · '+line.households+'세대'});
    }
  }
  state.payments.push(...created);
  return patches.length?patchWorkbookCells(state,'payments',patches):state;
}
