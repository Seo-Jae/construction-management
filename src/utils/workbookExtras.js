import {excelColumn} from './laborWorkbookLayout.js';
import {parseInsertAddress} from './laborWorkbookInsert.js';
import {evaluateExpression,splitReference} from './workbookExpression.js';

export const EXTRA_LIMIT=1000;
export const EMPTY_EXTRAS=Object.freeze({});
const FORMULA_ERROR=/^#(?:N\/A|[A-Z0-9/]+[!?])/;

export function hasWorksheetCellContent(value,format){
  return value!=null&&value!==''||Object.values(format??{}).some(item=>item!=null&&item!==''&&item!==false);
}

// The Excel endpoint combines the lowest used row and the rightmost used column.
export function worksheetLastCell(base,cells,geometry,visibleRows,lastVisibleColumn){
  let {row,column}=base;
  const rowByKey=new Map(visibleRows.map(index=>[geometry.rowKey(index),index]));
  for(const [key,cell] of Object.entries(cells)){
    if(!hasWorksheetCellContent(cell?.value,cell?.format))continue;
    let entry;
    try{entry=JSON.parse(key);}catch{continue;}
    if(!Array.isArray(entry)||!Number.isInteger(entry[2])||entry[2]<0)continue;
    const [side,offset,index]=entry;
    if(side==='bottom'&&Number.isInteger(offset)&&offset>=0&&offset<EXTRA_LIMIT&&index<geometry.columnCount+EXTRA_LIMIT){
      row=Math.max(row,geometry.lastRow+offset+1);
      if(index>lastVisibleColumn&&index<geometry.columnCount)continue;
      column=Math.max(column,index);
    }else if(side==='right'&&rowByKey.has(offset)&&index<EXTRA_LIMIT){
      row=Math.max(row,rowByKey.get(offset));
      column=Math.max(column,geometry.columnCount+index);
    }
  }
  return {row,column};
}

export function extraKey(row,column,{firstRow,lastRow,columnCount,rowKey,freeColumns}){
  if(row<(freeColumns&&column>=columnCount?1:firstRow)||row>lastRow+EXTRA_LIMIT||column<0||column>=columnCount+EXTRA_LIMIT)return null;
  if(row>lastRow)return JSON.stringify(['bottom',row-lastRow-1,column]);
  if(column<columnCount)return null;
  const key=rowKey(row);
  return key==null?null:JSON.stringify(['right',key,column-columnCount]);
}

export function extraExtent(cells,columnCount){
  let rows=0,columns=0;
  for(const key of Object.keys(cells)){
    let entry;
    try{entry=JSON.parse(key);}catch{continue;}
    if(!Array.isArray(entry)||!Number.isInteger(entry[2])||entry[2]<0)continue;
    const [side,index,column]=entry;
    if(side==='bottom'&&Number.isInteger(index)&&index>=0){
      rows=Math.max(rows,index+1);
      columns=Math.max(columns,column-columnCount+1);
    }else if(side==='right')columns=Math.max(columns,column+1);
  }
  return {rows:Math.min(EXTRA_LIMIT,rows),columns:Math.min(EXTRA_LIMIT,columns)};
}

export function worksheetExtraEntries(cells,geometry){
  const saved=Object.entries(cells??{});
  if(!saved.length)return [];
  const rowsByKey=new Map();
  for(let row=geometry.firstRow;row<=geometry.lastRow;row++)rowsByKey.set(geometry.rowKey(row),row);
  return saved.flatMap(([key,entry])=>{
    if(!hasWorksheetCellContent(entry?.value,entry?.format))return [];
    let parts;
    try{parts=JSON.parse(key);}catch{return [];}
    if(!Array.isArray(parts)||!Number.isInteger(parts[2])||parts[2]<0)return [];
    const [side,index,offset]=parts;
    const row=side==='bottom'&&Number.isInteger(index)?geometry.lastRow+index+1:rowsByKey.get(index);
    const column=side==='bottom'?offset:geometry.columnCount+offset;
    if(!Number.isInteger(row)||extraKey(row,column,geometry)!==key)return [];
    return [{row,column,entry}];
  }).sort((a,b)=>a.row-b.row||a.column-b.column);
}

export function updateExtraCells(cells,changes){
  const next={...cells};
  for(const {key,value,format} of changes){
    if(!key)continue;
    const current=next[key]||{};
    const entry={value:value===undefined?current.value??'':String(value).slice(0,2000),
      format:format===undefined?current.format:format};
    if(entry.value===''&&!Object.values(entry.format??{}).some(value=>value!==''&&value!=null))delete next[key];
    else next[key]=entry;
  }
  return next;
}

export function moveExtraFormRows(cells,from,removed,added){
  const next={};
  for(const [key,value] of Object.entries(cells)){
    let entry;
    try{entry=JSON.parse(key);}catch{continue;}
    if(!Array.isArray(entry))continue;
    const [side,row,column]=entry;
    if(side!=='right'||!Number.isInteger(row)||row<from)next[key]=value;
    else if(row>=from+removed)next[JSON.stringify([side,row+added-removed,column])]=value;
  }
  return next;
}

export function extraInputValue(entry){
  const value=entry?.value??'';
  if(value==='')return null;
  if(value.startsWith("'"))return value.slice(1);
  if(entry?.format?.numberFormat==='text')return value;
  const trimmed=value.trim();
  if(/^[+-]?(?:\d+\.?\d*|\.\d+)%$/.test(trimmed))return Number(trimmed.slice(0,-1))/100;
  if(/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(trimmed))return Number(trimmed.replaceAll(',',''));
  return value;
}

export function extraCellReader(cells,geometry,readBase,references){
  const memo=new Map();
  const visiting=new Set();
  function read(row,column){
    const key=extraKey(row,column,geometry);
    if(!key)return row>=geometry.firstRow&&row<=geometry.lastRow&&column>=0&&column<geometry.columnCount
      ?readBase(row,column)??'':'';
    if(memo.has(key))return memo.get(key);
    const value=cells[key]?.value??'';
    if(value.startsWith('=')&&cells[key]?.format?.numberFormat!=='text'){
      if(visiting.has(key))return '#CYCLE!';
      if(visiting.size>=100)return '#LIMIT!';
      visiting.add(key);
      let result;
      try{
        const lastRow=()=>Math.max(1,geometry.lastRow+extraExtent(cells,geometry.columnCount).rows);
        result=evaluateExpression(value,(reference,sheet)=>{
          const parsed=splitReference(reference),name=sheet||parsed.sheet;
          if(name){
            if(!references)throw Error('#REF!');
            return references.read(name,parsed.address);
          }
          const cell=parseInsertAddress(parsed.address);
          if(!cell||cell.row>geometry.lastRow+EXTRA_LIMIT||cell.column>=geometry.columnCount+EXTRA_LIMIT)throw Error('#REF!');
          const next=read(cell.row,cell.column);
          if(typeof next==='string'&&FORMULA_ERROR.test(next))throw Error(next);
          return next;
        },{scalar:true,columnRangeEnd:sheet=>sheet?references?.lastRow(sheet):lastRow()});
      }catch(error){result=FORMULA_ERROR.test(error.message)?error.message:'#FORMULA!';}
      visiting.delete(key);
      memo.set(key,result);
      return result;
    }
    return extraInputValue(cells[key])??'';
  }
  return read;
}

export const extraAddress=({row,column})=>excelColumn(column)+row;
