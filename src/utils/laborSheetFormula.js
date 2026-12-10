import {evaluateExpression} from './workbookExpression.js';
import { COLUMNS, MAX_ROWS, amountFor } from './laborStatementExcel.js';

const cellPattern = /^\$?([A-T])\$?([1-9]\d*)$/i;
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
  return value.replace(/"(?:[^"]|"")*"|[A-Z_][A-Z_0-9.]*(?=\s*\()|\$?[A-T]\$?[1-9]\d*/gi, ref => {
    if(ref.startsWith('"')||!cellPattern.test(ref))return ref;
    const m=ref.match(/^(\$?)([A-T])(\$?)(\d+)$/i);
    const c=m[2].toUpperCase().charCodeAt(0)-65+(m[1]?0:dc), r=Number(m[4])+(m[3]?0:dr);
    return c<0||c>19||r<1||r>5000?'#REF!':m[1]+String.fromCharCode(65+c)+m[3]+r;
  });
}
// Stored contract formulas address data rows. The worksheet also has title and heading rows.
export function contractFormulaAddress(value,toWorksheet) {
  if(!isFormula(value))return value;
  const headingRows=CONTRACT_FIRST_DATA_ROW-1;
  return value.replace(/"(?:[^"]|"")*"|(?<![\w.$!])(\$?[A-T]\$?)([1-9]\d*)(?![\w.!])/gi, (ref,column,row)=>{
    if(!column)return ref;
    const number=Number(row)+(toWorksheet?headingRows:-headingRows);
    const limit=MAX_ROWS+(toWorksheet?headingRows:0);
    return number<1||number>limit?'#REF!':column+number;
  });
}
export function insertFormulaRows(value, first, count) {
  if (!isFormula(value)) return value;
  return value.replace(/"(?:[^"]|"")*"|(?<![\w.$!])(\$?[A-T]\$?)([1-9]\d*)(?![\w.!])/gi, (ref, column, row) => {
    if(!column)return ref;
    const index=Number(row)-1;
    if(index<first)return ref;
    return index+count<MAX_ROWS?column+(index+count+1):'#REF!';
  });
}
export function deleteFormulaRows(value, first, last) {
  if (!isFormula(value)) return value;
  return value.replace(/"(?:[^"]|"")*"|[A-Z_][A-Z_0-9.]*(?=\s*\()|\$?[A-T]\$?[1-9]\d*/gi, ref => {
    if(ref.startsWith('"')||!cellPattern.test(ref))return ref;
    const m=ref.match(/^(\$?[A-T]\$?)(\d+)$/i), r=Number(m[2])-1;
    return r>=first&&r<=last?'#REF!':m[1]+(r>last?r-(last-first+1)+1:r+1);
  });
}
export function evaluateSheet(rows) {
  const cache=new Map(), visiting=new Set(), errors=[];
  const coordinates=ref=>{const m=ref.match(cellPattern);if(!m)throw Error('#REF!');const r=Number(m[2])-1,c=m[1].toUpperCase().charCodeAt(0)-65;if(r>=rows.length)throw Error('#REF!');return [r,c];};
  function cell(r,c) {
    const id=r+':'+c;
    if(cache.has(id)){const result=cache.get(id);if(result.error)throw Error(result.error);return result.value;}
    if(visiting.has(id))throw Error('#CYCLE!');
    if(visiting.size>200)throw Error('#LIMIT!');
    visiting.add(id);
    try {
      const key=COLUMNS[c][0], raw=rows[r][key];let value=raw??'';
      if(key.endsWith('_amount')) {
        const prefix=key.split('_')[0],start=c-4,input={};let complete=true,hasInput=false;
        for(let i=start;i<c;i++){const v=cell(r,i);if(v!==''&&v!=null){hasInput=true;if(numeric(v)<0||numeric(v)>1e12)complete=false;}input[COLUMNS[i][0]]=numeric(v);}
        value=complete&&hasInput?amountFor(input,prefix):'';
      } else if(isFormula(raw))value=evaluateExpression(raw,(ref,sheet)=>{if(sheet||ref.includes('!'))throw Error('#REF!');return cell(...coordinates(ref));});
      if(Array.isArray(value)||typeof value==='boolean')value=Array.isArray(value)?(()=>{throw Error('#VALUE!');})():Number(value);
      if(typeof value==='number'&&!Number.isFinite(value))throw Error('#NUM!');
      cache.set(id,{value});return value;
    } catch(error){const message=error.message.startsWith('#')?error.message:'#VALUE!';cache.set(id,{error:message});throw Error(message,{cause:error});}
    finally{visiting.delete(id);}
  }
  const values=rows.map((row,r)=>Object.fromEntries(COLUMNS.map(([key],c)=>{try{return [key,cell(r,c)];}catch(error){errors.push(String.fromCharCode(65+c)+(r+1)+': '+error.message);return [key,error.message];}})));
  return {rows:values,errors};
}
