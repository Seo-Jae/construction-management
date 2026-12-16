import {evaluateExpression,mapWorksheetReferences,shiftExpression,splitReference} from './workbookExpression.js';
import { COLUMNS, MAX_ROWS, NUMBER_KEYS, amountFor } from './laborStatementExcel.js';
import {EMPTY_EXTRAS,EXTRA_LIMIT,extraCellReader,extraExtent} from './workbookExtras.js';
import {parseInsertAddress} from './laborWorkbookInsert.js';
import {isWorkbookFormulaError} from './workbookWarning.js';

const numericKeys = new Set(NUMBER_KEYS);
const numeric = value => {
  if (value === '' || value == null) return 0;
  if (typeof value === 'boolean') return Number(value);
  const n = typeof value === 'number' ? value : Number(String(value).replaceAll(',', ''));
  if (!Number.isFinite(n)) throw Error('#VALUE!');
  return n;
};
export const CONTRACT_FIRST_DATA_ROW = 4;
export const isFormula = value => typeof value === 'string' && value.startsWith('=');
export function shiftFormula(value, dr, dc) {
  if (!isFormula(value)) return value;
  return shiftExpression(value,dr,dc);
}
// Stored contract formulas address data rows. The worksheet also has title and heading rows.
export function contractFormulaAddress(value,toWorksheet) {
  if(!isFormula(value))return value;
  const headingRows=CONTRACT_FIRST_DATA_ROW-1;
  return mapWorksheetReferences(value,ref=>ref.sheet?ref:{...ref,row:ref.row+(toWorksheet?headingRows:-headingRows)});
}
export function insertFormulaRows(value, first, count) {
  if (!isFormula(value)) return value;
  return mapWorksheetReferences(value,ref=>{
    if(ref.sheet||ref.row<=first)return ref;
    return {...ref,row:ref.row+count<=MAX_ROWS?ref.row+count:0};
  });
}
export function deleteFormulaRows(value, first, last) {
  if (!isFormula(value)) return value;
  return mapWorksheetReferences(value,ref=>{
    if(ref.sheet||ref.row<=first)return ref;
    return {...ref,row:ref.row<=last+1?0:ref.row-(last-first+1)};
  });
}
export function evaluateSheet(rows,{extras=EMPTY_EXTRAS,references}={}) {
  const cache=new Map(), visiting=new Set(), errors=[];
  const firstRow=CONTRACT_FIRST_DATA_ROW, columnCount=COLUMNS.length;
  const geometry={firstRow,lastRow:firstRow+rows.length-1,columnCount,rowKey:row=>row};
  const lastRow=Math.max(1,rows.length+extraExtent(extras,columnCount).rows);
  const readExtra=extraCellReader(extras,geometry,(row,column)=>cell(row-firstRow,column),references);
  function read(reference,sheet){
    const parsed=splitReference(reference), name=sheet||parsed.sheet;
    if(name){
      if(!references)throw Error('#REF!');
      return references.read(name,parsed.address);
    }
    const point=parseInsertAddress(parsed.address);
    if(!point||point.row>Math.max(MAX_ROWS,lastRow)||point.column>=columnCount+EXTRA_LIMIT)throw Error('#REF!');
    if(point.row<=rows.length&&point.column<columnCount)return cell(point.row-1,point.column);
    const value=readExtra(point.row+firstRow-1,point.column);
    if(isWorkbookFormulaError(value))throw Error(value);
    return value===''?null:value;
  }
  function cell(r,c) {
    if(r>=rows.length)return null;
    const id=r+':'+c;
    if(cache.has(id)){const result=cache.get(id);if(result.error)throw Error(result.error);return result.value;}
    if(visiting.has(id))throw Error('#CYCLE!');
    if(visiting.size>200)throw Error('#LIMIT!');
    visiting.add(id);
    try {
      const item=rows[r],key=COLUMNS[c][0],raw=item[key];let value=raw===''?null:raw??null;
      if(key.endsWith('_amount')) {
        const prefix=key.split('_')[0],start=c-4,input={};let complete=true,hasInput=false;
        for(let i=start;i<c;i++){const v=cell(r,i);if(v!==''&&v!=null){hasInput=true;if(numeric(v)<0||numeric(v)>1e12)complete=false;}input[COLUMNS[i][0]]=numeric(v);}
        value=complete&&hasInput?amountFor(input,prefix):null;
      } else if(isFormula(raw))value=evaluateExpression(raw,read,{
        scalar:true,columnRangeEnd:sheet=>sheet?references?.lastRow(sheet):lastRow,
      });
      // Contract edit/paste stores numeric input as text in the row model.
      else if(typeof raw==='string'&&numericKeys.has(key)){
        const trimmed=raw.trim();
        if(trimmed.startsWith("'"))value=trimmed.slice(1);
        else if(item._cells?.[key]?.numberFormat!=='text'&&/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(trimmed)){
          const parsed=Number(trimmed.replace(/[,%]/g,''))/(trimmed.endsWith('%')?100:1);
          if(Number.isFinite(parsed))value=parsed;
        }
      }
      if(typeof value==='number'&&!Number.isFinite(value))throw Error('#NUM!');
      cache.set(id,{value});return value;
    } catch(error){const message=error.message.startsWith('#')?error.message:'#VALUE!';cache.set(id,{error:message});throw Error(message,{cause:error});}
    finally{visiting.delete(id);}
  }
  const values=rows.map((row,r)=>Object.fromEntries(COLUMNS.map(([key],c)=>{
    try{
      const value=cell(r,c);
      return [key,typeof value==='boolean'?(numericKeys.has(key)?Number(value):value?'TRUE':'FALSE'):value??''];
    }catch(error){errors.push(String.fromCharCode(65+c)+(r+1)+': '+error.message);return [key,error.message];}
  })));
  return {rows:values,errors};
}
