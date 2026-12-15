import {PROCESS_STANDARDS} from '../config/laborStatementStandards.js';
import {constructionPaymentKeys} from './laborConstructionLayout.js';
import {paymentResult} from './laborWorkbook.js';

const paymentNumber=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
export const formatLaborPaymentAmount=value=>paymentNumber.format(value)+'원';

function paymentHouseholds(payment){
  return constructionPaymentKeys(payment).flatMap(key=>{
    try{
      const [building,unit,phase]=JSON.parse(key);
      return building&&unit&&typeof phase==='string'&&phase.trim()?[{building,unit,phase}]:[];
    }catch{return [];}
  });
}

export function monthlyLaborPaymentGroups(payments=[]){
  const groups=new Map(PROCESS_STANDARDS.map(({code,label})=>[code,{code,label,total:0,phases:new Map()}]));
  for(const payment of payments){
    const group=groups.get(payment.process);
    if(!group||(payment.quantity==null||payment.quantity==='')&&(payment.amount==null||payment.amount===''))continue;
    let net;
    try{net=paymentResult(payment).net;}catch{continue;}
    const units=paymentHouseholds(payment);
    const names=[...new Set(units.map(unit=>unit.phase))].sort((a,b)=>a.localeCompare(b,'ko'));
    // A recorded payment covering several stages has one amount.
    const phase=JSON.stringify(names);
    if(!group.phases.has(phase))group.phases.set(phase,{label:names.join(' · ')||'직접 입력',total:0,records:[]});
    const detail=group.phases.get(phase);
    const households=[...new Map(units.map(({building,unit})=>[JSON.stringify([building,unit]),{building,unit}])).values()];
    detail.records.push({id:payment.id,name:payment.name,households,net});
    detail.total+=net;
    group.total+=net;
  }
  return [...groups.values()].filter(group=>group.phases.size).map(group=>({
    ...group,phases:[...group.phases.values()].sort((a,b)=>a.label.localeCompare(b.label,'ko')),
  }));
}
