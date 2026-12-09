export const MAX_INSERT_ROWS=100;
export const MAX_INSERT_COLUMNS=12;
export const MAX_INSERT_IMAGE_BYTES=192*1024;
export const INSERT_OBJECT_LIMIT=5_000_000;
export const SHAPES=['사각형','타원','화살표'];
export const RANGE_KINDS=['table','pivot','pivotChart','bar','line','pie','sparkLine','sparkColumn','sparkWin'];
const TEXT_KINDS=['text','wordArt','shape','diagram','link'];

export function cleanInsertedObject(value){
  if(!value||typeof value!=='object')return null;
  const {kind}=value;
  const title=typeof value.title==='string'?value.title.slice(0,100):'';
  if(RANGE_KINDS.includes(kind)){
    if(!Array.isArray(value.rows)||!value.rows.length)return null;
    const rows=value.rows.slice(0,MAX_INSERT_ROWS).map(row=>Array.isArray(row)?row.slice(0,MAX_INSERT_COLUMNS)
      .map(cell=>typeof cell==='number'&&Number.isFinite(cell)?cell:typeof cell==='string'?cell.slice(0,200):''):[]);
    const headers=Array.isArray(value.headers)?value.headers.slice(0,MAX_INSERT_COLUMNS).map(h=>String(h).slice(0,100)):[];
    return {kind,title,rows,headers};
  }
  if(kind==='image'){
    const maxLength=Math.ceil(MAX_INSERT_IMAGE_BYTES*4/3)+80;
    if(typeof value.data!=='string'||value.data.length>maxLength||!/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(value.data))return null;
    return {kind,title,data:value.data};
  }
  if(!TEXT_KINDS.includes(kind)||typeof value.text!=='string')return null;
  let content=value.text.trim().slice(0,1000);
  if(kind==='link'){
    content=content.toUpperCase();
    if(!parseInsertAddress(content))return null;
  }
  return {kind,title,text:content,...(kind==='shape'?{shape:SHAPES.includes(value.shape)?value.shape:SHAPES[0]}:{})};
}

export function parseInsertAddress(value){
  const match=/^([A-Z]{1,3})([1-9]\d{0,5})$/.exec(String(value??'').trim().toUpperCase());
  if(!match)return null;
  const column=[...match[1]].reduce((n,letter)=>n*26+letter.charCodeAt(0)-64,0)-1;
  return {column,row:Number(match[2])};
}

export function insertObjectBytes(objects,next,previous){
  const length=value=>value?new TextEncoder().encode(JSON.stringify(value)).length:0;
  return objects.reduce((size,object)=>size+length(object),0)-length(previous)+length(next);
}

export function seriesFromRows(rows){
  function number(value){
    if(typeof value==='number')return Number.isFinite(value)?value:null;
    if(typeof value!=='string'||!/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(value.trim()))return null;
    const parsed=Number(value.replaceAll(',',''));
    return Number.isFinite(parsed)?parsed:null;
  }
  if(!rows.length)return [];
  if(rows.length===1)return rows[0].map((cell,index)=>({label:String(index+1),value:number(cell)})).filter(point=>point.value!==null);
  const column=rows[0].findIndex((_,index)=>rows.some(row=>number(row[index])!==null));
  if(column<0)return [];
  return rows.map((row,index)=>({label:String(row.find(cell=>typeof cell==='string'&&cell.trim()&&number(cell)===null)||index+1),
    value:number(row[column])})).filter(point=>point.value!==null);
}

export function summarizeInsertedRows(rows,groupField,valueField,operation){
  const groups=new Map();
  for(const row of rows){
    const key=String(row[groupField]??'');
    const total=groups.get(key)??{label:key||'(빈 셀)',count:0,total:0};
    const value=row[valueField];
    if(operation==='count'||(value!==''&&value!=null&&Number.isFinite(Number(String(value).replaceAll(',',''))))){
      total.count++;
      if(operation!=='count')total.total+=Number(String(value).replaceAll(',',''));
    }
    groups.set(key,total);
  }
  return [...groups.values()].map(({label,count,total})=>({label,
    value:operation==='count'?count:operation==='average'?(count?total/count:0):total}));
}
