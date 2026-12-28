import {createHouseholdQuantityDefinitions,createHouseholdQuantityUnitValues,normalizeHouseholdQuantityDocument} from './householdQuantityExcel.js';
import {createSelectionOptionUnitRows,normalizeSelectionOptionDocument} from './optionSelectionExcel.js';
import {applyQuantityEdits} from './laborWorkbookQuantities.js';

const unitLookupKey=(building,unit)=>JSON.stringify([building,unit].map((value,index)=>{
  const code=String(value??'').trim().replace(index===0?/동$/u:/호$/u,'').trim();
  return /^\d+$/.test(code)?String(Number(code)):code;
}));
const knownUnitType=value=>{
  const type=String(value??'').trim();
  return type==='미지정'?'':type;
};

export const QUANTITY_PROCESS_MAP={단열:'단열',합지:'합지',경량골조:'경량벽체',경량석고:'경량벽체',세대천정:'세대천정','1차몰딩':'몰딩','2차몰딩':'몰딩','1차 걸레받이':'걸레받이','2차 걸레받이':'걸레받이'};
export function constructionPeriod(status,date,month){
  if(status!=='작업완료')return status==='작업중'?'working':'pending';
  if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return 'undated';
  if(!month)return 'unconfigured';
  const completedMonth=date.slice(0,7);
  return completedMonth<month?'previous':completedMonth===month?'current':'future';
}
export function buildConstructionSource({buildingConfigs,documents,progress,month,unitQuantities=[],projectUnitTypes=[],quantityEdits}){
  const find=category=>documents.find(d=>d.option_category===category)?.unit_values||{};
  const quantity=normalizeHouseholdQuantityDocument(find('household_quantity'));
  const insulation=find('insulation'),selection=normalizeSelectionOptionDocument(find('selection'));
  const definitions=createHouseholdQuantityDefinitions({buildingConfigs,processOptions:[...new Set(['단열','합지','경량벽체','세대천정','몰딩','걸레받이',...quantity.processNames])],insulationData:insulation,selectionDocument:selection,quantityDocument:quantity});
  const quantities=new Map(definitions.processes.map(p=>[p.processName,createHouseholdQuantityUnitValues({buildingConfigs,process:p,insulationData:insulation,selectionDocument:selection,processOptionSelections:definitions.processOptionSelections}).valuesByCellKey]));
  const savedQuantities=new Map();
  for(const row of applyQuantityEdits(unitQuantities,quantityEdits)){
    if(!savedQuantities.has(row.process_type))savedQuantities.set(row.process_type,new Map());
    savedQuantities.get(row.process_type).set(`${row.building}-${row.unit}`,row.quantity);
  }
  const registeredTypes=new Map();
  for(const {building,unit,unit_type} of projectUnitTypes){
    const type=knownUnitType(unit_type);
    if(type)registeredTypes.set(unitLookupKey(building,unit),type);
  }
  const base=createSelectionOptionUnitRows(buildingConfigs).map(unit=>({...unit,
    unitType:knownUnitType(unit.unitType)||registeredTypes.get(unitLookupKey(unit.building,unit.unit))||
      knownUnitType(selection.unitInfo[unit.cellKey]?.unitType),
  }));
  const byProcess=new Map();
  for(const row of progress){if(!byProcess.has(row.process_type))byProcess.set(row.process_type,new Map());byProcess.get(row.process_type).set(`${row.building}-${row.unit}`,row);}
  const knownQuantityNames=[...savedQuantities.keys(),...quantity.processNames];
  const processes=[...new Set([...byProcess.keys(),...knownQuantityNames.flatMap(name=>{
    const aliases=Object.entries(QUANTITY_PROCESS_MAP).filter(([,value])=>value===name).map(([key])=>key);
    return aliases.length?aliases:[name];
  }),...definitions.processes.map(p=>p.processName).filter(name=>!Object.values(QUANTITY_PROCESS_MAP).includes(name))])].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
  if(!processes.length&&base.length)processes.push(...Object.keys(QUANTITY_PROCESS_MAP));
  const quantityProcesses=[...new Set([...processes,...knownQuantityNames])].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
  const rowsByProcess=Object.create(null);
  for(const process of quantityProcesses){const quantityName=Object.hasOwn(QUANTITY_PROCESS_MAP,process)?QUANTITY_PROCESS_MAP[process]:process,unitQuantities=quantities.get(quantityName)||{},states=byProcess.get(process)||new Map();rowsByProcess[process]=base.map(unit=>{const record=states.get(unit.cellKey),q=unitQuantities[unit.cellKey];const saved=savedQuantities.get(process)?.get(unit.cellKey)??savedQuantities.get(quantityName)?.get(unit.cellKey);
    const numeric=saved!==null&&saved!==undefined&&saved!==''&&Number.isFinite(Number(saved))?Number(saved):null;
    const resolved=numeric??(q?.complete?q.finalQuantity:null);
    return {...unit,id:unit.cellKey,quantity:resolved,measurementUnit:numeric!==null?(['몰딩','걸레받이'].includes(quantityName)?'M':'M2'):q?.measurementUnit||'',missing:resolved!==null?'':q?.missingItems?.join(', ')||'연결된 세대별 물량 없음' ,status:constructionPeriod(record?.status,record?.completion_date,month),date:record?.completion_date||''};});}
  return {month,loadedAt:new Date().toISOString(),processes,quantityProcesses,rowsByProcess,quantityConfigured:savedQuantities.size>0||documents.some(d=>d.option_category==='household_quantity')};
}
export class QuantityLoadTimeout extends Error {
  constructor(cause) {
    super('세대 물량 조회 시간이 초과됐습니다. 잠시 후 다시 불러와 주세요.',{cause});
  }
}

// Only retry the failed read. Never replay a workbook save or other pages.
async function readPage(request) {
  for (let attempt=0; ;attempt++) {
    try {
      const result=await request();
      if(result.error)throw result.error;
      return result;
    } catch(error) {
      if(!/statement timeout/i.test(error?.message||''))throw error;
      if(attempt)throw new QuantityLoadTimeout(error);
      await new Promise(resolve=>setTimeout(resolve,350));
    }
  }
}

export async function readConstructionRecords(client,projectName){
  const docs=readPage(()=>client.from('option_status_documents').select('option_category,unit_values,updated_at').eq('project_name',projectName).in('option_category',['insulation','selection','household_quantity']));
  async function readPages(table,columns){
    const size=1000;
    const page=(offset,count=false)=>readPage(()=>{
      const query=client.from(table);
      return (count?query.select(columns,{count:'exact'}):query.select(columns))
        .eq('project_name',projectName).order('id').range(offset,offset+size-1);
    });
    const first=await page(0,true);
    const rows=[...first.data];
    if(rows.length<size)return rows;
    if(Number.isInteger(first.count)){
      for(let offset=size;offset<first.count;offset+=size*4){
        const offsets=Array.from({length:4},(_,i)=>offset+i*size).filter(start=>start<first.count);
        const results=await Promise.all(offsets.map(start=>page(start)));
        for(const result of results){
          rows.push(...result.data);
        }
      }
      return rows;
    }
    for(let offset=size;;offset+=size){
      const result=await page(offset);
      rows.push(...result.data);
      if(result.data.length<size)return rows;
    }
  }
  const [documentResult,progress,unitQuantities,projectUnitTypes]=await Promise.all([docs,
    readPages('unit_progress','building,unit,process_type,status,completion_date'),
    readPages('labor_unit_quantities','process_type,building,unit,quantity'),
    readPages('project_unit_types','building,unit,unit_type'),
  ]);
  return {documents:documentResult.data||[],progress,unitQuantities,projectUnitTypes};
}
export async function readConstructionSource(client,projectName,buildingConfigs,month){
  const records=await readConstructionRecords(client,projectName);
  return buildConstructionSource({...records,buildingConfigs,month});
}
