import {constructionAssignmentKey,constructionPaymentProcess} from './laborConstructionLayout.js';
import {n,paymentResult,uid} from './laborWorkbook.js';
import {patchWorkbookCells} from './laborWorkbookCells.js';

const normalizedUnit=value=>String(value??'').trim().toLowerCase()
  .replaceAll('㎡','m2').replaceAll('²','2').replaceAll('^','');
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

export function constructionOutsidePeriodTeams(rows,process,selection,teams,assignments){
  const code=constructionPaymentProcess(process);
  if(!code||!selection?.size)return [];
  const entries=rows.flatMap(unit=>{
    if(unit.status==='current')return [];
    const key=constructionAssignmentKey(unit,process);
    return selection.has(key)&&assignments?.[key]?[{key,unit,process,code}]:[];
  });
  const statusByKey=new Map(entries.map(({key,unit})=>[key,unit.status]));
  return constructionPaymentScope(entries,null,teams,assignments,[]).lines.map(line=>{
    const statuses=new Map();
    for(const key of line.keys){
      const status=statusByKey.get(key);
      statuses.set(status,(statuses.get(status)||0)+1);
    }
    return {...line,statuses};
  });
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
      incompleteCoverage:covered.length<keys.length,
      signature:JSON.stringify([team.id,keys,payment?.unit,payment?.amount,payment?.quantity,payment?.rate,payment?.cut,payment?.extra,payment?.deduction]),
    };
  });
  lines.sort((a,b)=>a.team.name.localeCompare(b.team.name,'ko-KR')||Number(Boolean(b.payment))-Number(Boolean(a.payment)));
  return {lines,unassigned,eligible:visible.length};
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

export function constructionPaymentBasis(line,draft){
  const payment=line.payment;
  const unit=draft?.unit??(payment?payment.unit??'':defaultPaymentUnit(line));
  const normalized=normalizedUnit(unit);
  const measured=measuredPaymentQuantity(line,normalized);
  const sameUnit=normalized===normalizedUnit(payment?.unit);
  const directAmount=entered(payment?.amount)&&draft?.rate===undefined&&draft?.quantity===undefined;
  const savedQuantity=sameUnit&&entered(payment?.quantity)?payment.quantity:null;
  return {unit,directAmount,quantity:draft?.quantity??savedQuantity??measured,
    manualQuantity:!!normalized&&measured===null,
    rate:draft?.rate??(directAmount?'':payment?.rate??'')};
}

export function constructionPaymentTotals(line,draft){
  if(!draft)return line.payment?paymentResult(line.payment):null;
  const basis=constructionPaymentBasis(line,draft);
  const unit=constructionPaymentUnit(basis.unit);
  const row={...line.payment,unit};
  if(!basis.directAmount){
    const rateText=String(basis.rate).trim();
    if(!rateText||(draft.rate!==undefined&&!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(rateText))||n(rateText)<=0){
      throw Error('단가를 1원 이상의 정수로 입력해 주세요.');
    }
    const quantityText=String(basis.quantity??'').trim();
    if(typeof basis.quantity!=='number'&&!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(quantityText))throw Error('지급 수량을 확인해 주세요.');
    const quantity=n(typeof basis.quantity==='number'?basis.quantity:quantityText);
    if(quantity<0)throw Error('지급 수량을 확인해 주세요.');
    Object.assign(row,{quantity,rate:n(rateText),amount:''});
  }
  const result=paymentResult(row);
  n(result.gross);
  if(n(result.net)<0)throw Error('공제 후 지급액이 음수입니다.');
  return result;
}

export function applyConstructionPaymentAmounts(state,monthUnits,selection,updates){
  const {lines}=constructionPaymentScope(monthUnits,selection,state.teams,state.constructionTeams,state.payments);
  const byId=new Map(lines.map(line=>[line.id,line]));
  const patches=[],created=[];
  const used=new Set();
  for(const draft of updates){
    const {id,signature}=draft;
    const line=byId.get(id);
    if(!line||line.signature!==signature||used.has(id)){
      throw Error('시공팀 배정 또는 지급 내역이 변경되었습니다. 입력값을 다시 확인해 주세요.');
    }
    used.add(id);
    const {payment,team,keys,processes}=line;
    const {unit,quantity,rate,amount}=constructionPaymentTotals(line,draft);
    if(payment){
      if(unit!==payment.unit)patches.push({id:payment.id,key:'unit',value:unit});
      if(!entered(amount)){
        if(draft.rate!==undefined)patches.push({id:payment.id,key:'rate',value:rate});
        if(!entered(payment.quantity)||n(payment.quantity)!==quantity){
          patches.push({id:payment.id,key:'quantity',value:quantity});
        }
        if(entered(payment.amount))patches.push({id:payment.id,key:'amount',value:''});
      }
    }else{
      created.push({id:uid(),sourceUnits:keys,process:team.process,team:team.id,name:team.name,unit,
        quantity,rate,amount:'',cut:1,note:processes.join(' · ')+' · '+line.households+'세대'});
    }
  }
  state.payments.push(...created);
  return patches.length?patchWorkbookCells(state,'payments',patches):state;
}
