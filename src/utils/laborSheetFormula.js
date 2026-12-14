import {evaluateExpression,shiftExpression} from './workbookExpression.js';
import { COLUMNS, MAX_ROWS, NUMBER_KEYS, amountFor } from './laborStatementExcel.js';

const cellPattern = /^\$?([A-T])\$?([1-9]\d*)$/i;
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
  return shiftExpression(value,dr,dc,{maxRow:MAX_ROWS,maxColumn:COLUMNS.length-1});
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
  const coordinates=ref=>{const m=ref.match(cellPattern);if(!m)throw Error('#REF!');const r=Number(m[2])-1,c=m[1].toUpperCase().charCodeAt(0)-65;if(r>=MAX_ROWS)throw Error('#REF!');return [r,c];};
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
      } else if(isFormula(raw))value=evaluateExpression(raw,(ref,sheet)=>{if(sheet||ref.includes('!'))throw Error('#REF!');return cell(...coordinates(ref));},{
        scalar:true,columnRangeEnd:sheet=>{if(sheet)throw Error('#REF!');return Math.max(1,rows.length);},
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
