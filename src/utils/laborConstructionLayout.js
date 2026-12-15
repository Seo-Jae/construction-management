import {buildFloorVisualCells} from './buildingUnits.js';
import {canonicalStandard,PROCESS_STANDARDS} from '../config/laborStatementStandards.js';

// Preserve the system floor/line geometry, including non-residential piloti cells.
export function constructionGroups(rows, configs={}) {
  const names=[...new Set(rows.map(r=>r.building))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
  return names.map(name=>{
    const units=rows.filter(r=>r.building===name),byUnit=new Map(units.map(r=>[String(r.unit),r]));
    const config=configs[name]||Object.entries(configs).find(([key])=>key.replace(/동$/,'')===name.replace(/동$/,''))?.[1];
    const maxFloor=Math.max(Number(config?.floors)||0,...units.map(r=>Number(r.floor)));
    const max=Number(config?.unitsPerFloor)||Math.max(...units.map(r=>Number(r.unit)%100));
    const floors=Array.from({length:maxFloor},(_,i)=>{
      const floor=maxFloor-i;
      const cells=buildFloorVisualCells(config||{unitsPerFloor:max},floor).map(cell=>({...cell,record:byUnit.get(cell.unitCode)}));
      return [floor,cells];
    });
    return {name,max,floors};
  });
}

const PAYMENT_PROCESSES = {
  바닥먹:'P01', 허리먹:'P01', 먹매김:'P01', 단열:'P04', 합지:'P04', 합지석고:'P04',
  경량골조:'P05', 경량석고:'P05', 경량벽체:'P05', 세대천정:'P06',
  몰딩:'P11', '1차몰딩':'P11', '2차몰딩':'P11',
  걸레받이:'P12', '1차 걸레받이':'P12', '2차 걸레받이':'P12', 아트월:'P13',
};

const paymentCodes=new Set(PROCESS_STANDARDS.map(item=>item.code));
const gypsumBoardProcess='석고보드 붙이기';

export function constructionPaymentProcess(process,links){
  const standard=Object.hasOwn(PAYMENT_PROCESSES,process)?PAYMENT_PROCESSES[process]:canonicalStandard('process',process);
  if(paymentCodes.has(standard))return standard;
  const linked=links?.get(process);
  if(paymentCodes.has(linked))return linked;
  return /^(?:석고보드|석고)붙이기$/.test(String(process??'').replace(/\s+/g,''))?'P03':'';
}

export function withRequiredConstructionProcesses(source,links){
  if(!source)return source;
  const {processes=[],rowsByProcess={}}=source;
  const codes=new Set(processes.map(name=>constructionPaymentProcess(name,links)));
  const gypsum=constructionPaymentProcess(gypsumBoardProcess,links)==='P03'
    ?gypsumBoardProcess:PROCESS_STANDARDS.find(item=>item.code==='P03').label;
  const missing=[['P02','단열재 붙이기'],['P03',gypsum]]
    .filter(([code])=>!codes.has(code)).map(([,name])=>name);
  for(const step of ['단열','합지'])if(!processes.includes(step))missing.push(step);
  if(!missing.length)return source;
  const siteUnits=Object.values(rowsByProcess).find(rows=>rows.length)??[];
  const rows=siteUnits.map(unit=>({...unit,quantity:null,measurementUnit:'',missing:'연결된 세대별 물량 없음',status:'pending',date:''}));
  return {...source,processes:[...processes,...missing],
    rowsByProcess:{...rowsByProcess,...Object.fromEntries(missing.map(name=>[name,rows]))}};
}

export function constructionProcessGroups(processes,links){
  const groups=PROCESS_STANDARDS.map(item=>({...item,details:[]}));
  const byCode=new Map(groups.map(group=>[group.code,group.details]));
  const unlinked=[];
  for(const process of processes)(byCode.get(constructionPaymentProcess(process,links))??unlinked).push(process);
  return {groups:groups.filter(group=>group.details.length),unlinked};
}
export const constructionAssignmentKey = (unit, process) => JSON.stringify([unit.building, unit.unit, process]);

export function constructionPaymentKeys(payment){
  return [...new Set([payment.sourceUnit,...(Array.isArray(payment.sourceUnits)?payment.sourceUnits:[])].filter(Boolean))];
}
