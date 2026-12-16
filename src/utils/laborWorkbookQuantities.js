import {withRequiredConstructionProcesses} from './laborConstructionLayout.js';

export const QUANTITY_SHEET_NAME='세대물량DB';
const quantityPrefix='quantity:';
export const quantityKey=process=>quantityPrefix+process;
const quantityCellKey=({building,unit,process_type})=>JSON.stringify([building,unit,process_type]);
const entryNumber=value=>value===null||value===undefined||value===''?null:Number(value);

export function workbookQuantitySheet(source){
  const configured=withRequiredConstructionProcesses(source);
  const processes=[...new Set([...(configured?.quantityProcesses??[]),...(configured?.processes??[])])];
  const columns=[
    {key:'building',label:'동',width:76,readonly:true},
    {key:'floor',label:'층',width:65,numeric:true,readonly:true},
    {key:'unit',label:'호',width:79,readonly:true},
    {key:'unitType',label:'타입',width:94,readonly:true},
    ...processes.map(process=>({
      key:quantityKey(process),label:process,width:130,numeric:true,min:0,
    })),
  ];
  const reference=Object.values(configured?.rowsByProcess??{}).find(rows=>rows.length)??[];
  const rows=reference.map(({id,building,floor,unit,unitType})=>({id,building,floor,unit,unitType}));
  const byId=new Map(rows.map(row=>[row.id,row]));
  for(const process of processes)for(const entry of configured.rowsByProcess[process]??[]){
    const row=byId.get(entry.id);
    if(row)row[quantityKey(process)]=entry.quantity??'';
  }
  return {columns,rows};
}

export function updateQuantityEdits(sheet,base,edits,changes){
  const index=new Map(base.map(row=>[quantityCellKey(row),entryNumber(row.quantity)]));
  const rows=new Map(sheet.rows.map(row=>[row.id,row]));
  const keys=new Set(sheet.columns.filter(column=>!column.readonly).map(column=>column.key));
  const next={...edits};
  for(const {id,key,value} of changes){
    const row=rows.get(id);
    if(!row||!keys.has(key))throw Error('세대물량DB의 동·호 또는 공정을 확인해 주세요.');
    const quantity=entryNumber(value);
    if(quantity!==null&&(!Number.isFinite(quantity)||quantity<0||quantity>1e15)){
      throw Error(`${row.building} ${row.unit}호: 물량은 0 이상의 숫자로 입력해 주세요.`);
    }
    const cell={building:row.building,unit:row.unit,process_type:key.slice(quantityPrefix.length)};
    const token=quantityCellKey(cell);
    const previous=index.get(token)??null;
    const rounded=quantity===null?null:Number(quantity.toFixed(4));
    const displayed=entryNumber(row[key]);
    if(rounded!==null&&displayed!==null&&Number(displayed.toFixed(4))===rounded)continue;
    if(previous===rounded)delete next[token];
    else next[token]={...cell,previous,quantity:rounded};
  }
  return next;
}

export function applyQuantityEdits(rows,edits){
  if(!edits||!Object.keys(edits).length)return rows;
  const values=new Map(rows.map(row=>[quantityCellKey(row),row]));
  for(const [token,edit] of Object.entries(edits))values.set(token,{...values.get(token),...edit});
  return [...values.values()];
}

export function rebaseQuantityEdits(edits,saved){
  const next={...edits};
  for(const [token,entry] of Object.entries(saved)){
    const desired=Object.hasOwn(next,token)?next[token].quantity:entry.previous;
    if(desired===entry.quantity)delete next[token];
    else next[token]={...entry,previous:entry.quantity,quantity:desired};
  }
  return next;
}
