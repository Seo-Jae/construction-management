import { COLUMNS, MAX_ROWS } from './laborStatementExcel.js';
import { FORMAT_FIELDS } from './laborSheetFormatting.js';
import { EXTRA_LIMIT } from './workbookExtras.js';
import { cleanInsertedObject } from './laborWorkbookInsert.js';
import { normalizeStandardRows, PROCESS_STANDARD_VERSION, standardIssues, upgradeStatementProcessRow } from '../config/laborStatementStandards.js';
export function restoreSheetSnapshot(snapshot) {
  if(snapshot?.schema!==1||!Array.isArray(snapshot.rows)||!snapshot.rows.length||snapshot.rows.length>MAX_ROWS)throw Error('저장 문서 형식을 확인해 주세요.');
  const rows=normalizeStandardRows(snapshot.rows.map(row=>{
    if(!row||typeof row!=='object'||Array.isArray(row))throw Error('저장된 행 형식이 올바르지 않습니다.');
    const next={_cells:{}};
    for(const [key] of COLUMNS){
      const value=row[key]??'';
      if(!['string','number'].includes(typeof value)||String(value).length>1000)throw Error('저장된 셀 형식이 올바르지 않습니다.');
      next[key]=value;
      const meta=row._cells?.[key];
      if(meta&&typeof meta==='object'&&!Array.isArray(meta)){
        next._cells[key]={};
        const inserted=cleanInsertedObject(meta.inserted);
        if(inserted)next._cells[key].inserted=inserted;
        for(const field of FORMAT_FIELDS){
          if(['string','number','boolean'].includes(typeof meta[field]))next._cells[key][field]=typeof meta[field]==='string'?meta[field].slice(0,field==='note'?2000:100):meta[field];
        }
      }
    }
    return next;
  })).map(row=>snapshot.processStandardVersion===PROCESS_STANDARD_VERSION?
    {...row,processStandardVersion:PROCESS_STANDARD_VERSION}:upgradeStatementProcessRow(row));
  if(rows.some(row=>standardIssues(row,{allowUnrecognizedLocation:true}).length))throw Error('저장 문서에 기준표 밖의 값이 있습니다.');
  const extraCells={};
  for(const [key,entry] of Object.entries(snapshot.extraCells??{})){
    let location;
    try{location=JSON.parse(key);}catch{continue;}
    if(!Array.isArray(location)||location.length!==3||!entry||typeof entry.value!=='string')continue;
    const [side,row,column]=location;
    if(!Number.isInteger(row)||!Number.isInteger(column)||column<0)continue;
    const inRight=side==='right'&&row>=4&&row<rows.length+4&&column<EXTRA_LIMIT;
    const inBottom=side==='bottom'&&row>=0&&row<EXTRA_LIMIT&&column<COLUMNS.length+EXTRA_LIMIT;
    if(!inRight&&!inBottom)continue;
    const format=Object.fromEntries(FORMAT_FIELDS.flatMap(field=>{
      const value=entry.format?.[field];
      if(typeof value==='string')return [[field,value.slice(0,100)]];
      return ['number','boolean'].includes(typeof value)?[[field,value]]:[];
    }));
    extraCells[JSON.stringify(location)]={value:entry.value.slice(0,2000),format};
  }
  return {schema:1,processStandardVersion:PROCESS_STANDARD_VERSION,rows,extraCells,zoom:Number.isFinite(snapshot.zoom)?Math.max(50,Math.min(150,snapshot.zoom)):100};
}
