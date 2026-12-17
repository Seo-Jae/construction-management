import { normalizeStandardRows, standardIssues } from '../config/laborStatementStandards.js';
import { COLUMNS, MAX_ROWS } from './laborStatementExcel.js';
import { CONTRACT_FIRST_DATA_ROW } from './laborSheetFormula.js';
export const isAmount = col => COLUMNS[col][0].endsWith('_amount');
export const emptyRow = () => Object.fromEntries(COLUMNS.map(([key]) => [key, '']));
export const bounds = (a, b) => ({ r0: Math.min(a.r,b.r), r1: Math.max(a.r,b.r), c0: Math.min(a.c,b.c), c1: Math.max(a.c,b.c) });
export function parseTsv(text,{keepTrailingEmptyRow=false}={}) {
  const rows = [[]]; let value = '', quoted = false;
  for (let i=0; i<text.length; i++) {
    const ch=text[i];
    if (ch === '"') {
      if (quoted && text[i+1] === '"') { value += '"'; i++; }
      else if (quoted || value === '') quoted = !quoted;
      else value += ch;
    } else if (!quoted && (ch === '\t' || ch === '\n' || ch === '\r')) {
      rows.at(-1).push(value); value='';
      if (ch !== '\t') { if(ch==='\r' && text[i+1]==='\n') i++; rows.push([]); }
    } else value += ch;
  }
  rows.at(-1).push(value);
  if (!keepTrailingEmptyRow && rows.length>1 && rows.at(-1).length===1 && rows.at(-1)[0]==='') rows.pop();
  return rows;
}
export function pasteCells(rows, start, matrix) {
  if (start.r + matrix.length > MAX_ROWS || matrix.some(row => start.c+row.length > COLUMNS.length)) throw new Error('붙여넣기 범위를 초과했습니다.');
  const next=rows.map(row=>({...row}));
  while(next.length<start.r+matrix.length) next.push(emptyRow());
  matrix.forEach((row,r)=>row.forEach((value,c)=>{
    if (value!==undefined&&!isAmount(start.c+c)) next[start.r+r][COLUMNS[start.c+c][0]]=value;
  }));
  const normalized=normalizeStandardRows(next);
  const errors=normalized.flatMap((row,r)=>r>=start.r&&r<start.r+matrix.length?standardIssues(row).map(issue=>(r+CONTRACT_FIRST_DATA_ROW)+'행: '+issue.message):[]);
  if(errors.length)throw new Error(errors.slice(0,5).join('\n'));
  return normalized;
}
export function copyCells(rows, range, display=value=>value) {
  const escape = value => /[\t\n\r"]/.test(String(value ?? '')) ? '"' + String(value ?? '').replaceAll('"','""') + '"' : String(value ?? '');
  return rows.slice(range.r0,range.r1+1).map(row=>COLUMNS.slice(range.c0,range.c1+1).map(([key])=>escape(display(row[key]))).join('\t')).join('\r\n');
}
