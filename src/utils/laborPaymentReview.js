import {PROCESS_STANDARDS} from '../config/laborStatementStandards.js';
import {constructionPaymentKeys} from './laborConstructionLayout.js';
import {OUTSIDE_EXPENSE_PROCESS,paymentResult,sum} from './laborWorkbook.js';
import {getCellKey} from './buildingUnits.js';

const paymentNumber=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
export const formatLaborPaymentAmount=value=>paymentNumber.format(value)+'원';
export function formatLaborPaymentInput(value){
  const text=String(value??'').replaceAll(',','');
  if(!/^\d+(?:\.\d*)?$/.test(text))return text;
  const [whole,fraction]=text.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction===undefined?'':'.'+fraction);
}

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
    if(!group.phases.has(phase))group.phases.set(phase,{id:phase,label:names.join(' · ')||'직접 입력',total:0,records:[]});
    const detail=group.phases.get(phase);
    const households=[...new Map(units.map(({building,unit})=>[JSON.stringify([building,unit]),{building,unit}])).values()];
    const teamKey=payment.team?'team:'+payment.team:'name:'+String(payment.name??'').trim();
    detail.records.push({id:payment.id,name:payment.name,teamKey,teamId:payment.team,households,coverage:units,net});
    detail.total+=net;
    group.total+=net;
  }
  return [...groups.values()].filter(group=>group.phases.size).map(group=>({
    ...group,phases:[...group.phases.values()].sort((a,b)=>a.label.localeCompare(b.label,'ko')),
  }));
}

export function laborPaymentGapDetails(rows,process=''){
  const directLinks=[],otherTradeLinks=[],outsideExpenses=[];
  const selected=rows.filter(row=>!row._footer&&(!process||row.code===process));
  const ledgerTotal=sum(selected,'laborPaymentAmount');
  const constructionTotal=sum(selected,'constructionPaymentAmount');
  for(const row of rows){
    if(row._footer)continue;
    if(row.code===OUTSIDE_EXPENSE_PROCESS.code){
      if(!process||process===row.code)outsideExpenses.push(...row.currentDetails);
      continue;
    }
    const destinationCodes=row.code.split('+');
    for(const item of row.currentDetails){
      for(const link of item.links??[]){
        const workCode=link.relatedProcess||row.code;
        const crossTrade=Boolean(link.relatedProcess&&!destinationCodes.includes(workCode));
        const record={item,trade:row.code+' '+row.label,link};
        if(link.costProcess==='P18'&&(!process||workCode===process||row.code===process&&!crossTrade)){
          directLinks.push(record);
        }
        if(crossTrade&&(!process||workCode===process||row.code===process)){
          otherTradeLinks.push(record);
        }
      }
    }
  }
  return {ledgerTotal,constructionTotal,amount:ledgerTotal-constructionTotal,directLinks,otherTradeLinks,outsideExpenses};
}

export function monthlyLaborPaymentTargets(groups,{process='',teamKey=''}={}){
  const households=new Map();
  for(const group of groups){
    if(process&&group.code!==process)continue;
    for(const phase of group.phases)for(const record of phase.records){
      if(teamKey&&record.teamKey!==teamKey)continue;
      for(const {building,unit,phase:stage} of record.coverage){
        const key=getCellKey(building,unit);
        if(!households.has(key))households.set(key,new Map());
        households.get(key).set(JSON.stringify([stage,record.teamKey]),{
          phase:stage,name:record.name,teamId:record.teamId,
        });
      }
    }
  }
  return new Map(Array.from(households,([key,entries])=>[key,[...entries.values()]]));
}

export function monthlyLaborPaymentMap(rowsByProcess,activePhase,targets){
  const activeRows=rowsByProcess?.[activePhase]??[];
  const byPhase=new Map();
  function indexPhase(phase){
    if(!byPhase.has(phase)){
      byPhase.set(phase,new Map((rowsByProcess?.[phase]??[]).map(unit=>[getCellKey(unit.building,unit.unit),unit])));
    }
    return byPhase.get(phase);
  }
  const matches=new Map();
  const buildings=new Set();
  let preferredPhase;
  for(const [key,payments] of targets){
    const mapped=payments.map(payment=>({payment,unit:indexPhase(payment.phase).get(key)})).filter(match=>match.unit);
    const matched=mapped.find(({payment})=>payment.phase===activePhase)??mapped[0];
    const entry=matched?.payment??payments[0];
    const unit=matched?.unit??indexPhase(activePhase).get(key);
    if(!unit)continue;
    if(matched&&(preferredPhase===undefined||entry.phase===activePhase))preferredPhase=entry.phase;
    matches.set(key,{entry,payments,unit:matched?unit:{...unit,quantity:null,measurementUnit:'',status:'pending',date:''}});
    buildings.add(unit.building);
  }
  const contextRows=rowsByProcess?.[preferredPhase]??activeRows;
  const shown=new Map(contextRows.filter(unit=>buildings.has(unit.building)).map(unit=>[getCellKey(unit.building,unit.unit),unit]));
  for(const [key,{unit}] of matches)shown.set(key,unit);
  return {shown:[...shown.values()],buildings,matches,phase:preferredPhase??activePhase};
}
