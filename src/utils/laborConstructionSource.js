import {createHouseholdQuantityDefinitions,createHouseholdQuantityUnitValues,normalizeHouseholdQuantityDocument} from './householdQuantityExcel.js';
import {createSelectionOptionUnitRows,normalizeSelectionOptionDocument} from './optionSelectionExcel.js';

export const QUANTITY_PROCESS_MAP={단열:'단열',합지:'합지',경량골조:'경량벽체',경량석고:'경량벽체',세대천정:'세대천정','1차몰딩':'몰딩','2차몰딩':'몰딩','1차 걸레받이':'걸레받이','2차 걸레받이':'걸레받이'};
export function constructionPeriod(status,date,month){
  if(status!=='작업완료')return status==='작업중'?'working':'pending';
  if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return 'undated';
  const completedMonth=date.slice(0,7);
  return completedMonth<month?'previous':completedMonth===month?'current':'future';
}
export function buildConstructionSource({buildingConfigs,documents,progress,month}){
  const find=category=>documents.find(d=>d.option_category===category)?.unit_values||{};
  const quantity=normalizeHouseholdQuantityDocument(find('household_quantity'));
  const insulation=find('insulation'),selection=normalizeSelectionOptionDocument(find('selection'));
  const definitions=createHouseholdQuantityDefinitions({buildingConfigs,processOptions:[...new Set(['단열','합지','경량벽체','세대천정','몰딩','걸레받이',...quantity.processNames])],insulationData:insulation,selectionDocument:selection,quantityDocument:quantity});
  const quantities=new Map(definitions.processes.map(p=>[p.processName,createHouseholdQuantityUnitValues({buildingConfigs,process:p,insulationData:insulation,selectionDocument:selection,processOptionSelections:definitions.processOptionSelections}).valuesByCellKey]));
  const base=createSelectionOptionUnitRows(buildingConfigs);
  const byProcess=new Map();
  for(const row of progress){if(!byProcess.has(row.process_type))byProcess.set(row.process_type,new Map());byProcess.get(row.process_type).set(`${row.building}-${row.unit}`,row);}
  const processes=[...new Set([...byProcess.keys(),...definitions.processes.map(p=>p.processName).filter(name=>!Object.values(QUANTITY_PROCESS_MAP).includes(name))])].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
  const rowsByProcess={};
  for(const process of processes){const quantityName=QUANTITY_PROCESS_MAP[process]||process,unitQuantities=quantities.get(quantityName)||{},states=byProcess.get(process)||new Map();rowsByProcess[process]=base.map(unit=>{const record=states.get(unit.cellKey),q=unitQuantities[unit.cellKey];return {...unit,id:unit.cellKey,quantity:q?.complete?q.finalQuantity:null,measurementUnit:q?.measurementUnit||'',missing:q?.missingItems?.join(', ')||'세대물량 관리에 연결된 물량 없음',status:constructionPeriod(record?.status,record?.completion_date,month),date:record?.completion_date||''};});}
  return {month,loadedAt:new Date().toISOString(),processes,rowsByProcess,quantityConfigured:documents.some(d=>d.option_category==='household_quantity')};
}
export async function readConstructionSource(client,projectName,buildingConfigs,month){
  const docs=client.from('option_status_documents').select('option_category,unit_values,updated_at').eq('project_name',projectName).in('option_category',['insulation','selection','household_quantity']);
  const read=async()=>{const rows=[];for(let offset=0;;offset+=1000){const result=await client.from('unit_progress').select('id,building,unit,process_type,status,completion_date').eq('project_name',projectName).order('id').range(offset,offset+999);if(result.error)throw result.error;rows.push(...result.data);if(result.data.length<1000)return rows;}};
  const [documentResult,progress]=await Promise.all([docs,read()]);if(documentResult.error)throw documentResult.error;
  return buildConstructionSource({buildingConfigs,documents:documentResult.data||[],progress,month});
}
