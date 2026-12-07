import test from 'node:test';
import assert from 'node:assert/strict';
import {n,blankWorkbook,payrollRows,validateWorkbook,splitTotals} from '../src/utils/laborWorkbook.js';
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';
const formula='=((5000000)+(7000*3*26))/26';
test('payroll arithmetic persists and drives payroll, deductions and export',()=>{
 const state=blankWorkbook('2025-07');
 state.workers=[{id:'w',name:'test'}];
 state.payroll=[{id:'p',workerId:'w',rate:formula,days:Array(26).fill(1),income:'=1000*2'}];
 const saved=JSON.parse(JSON.stringify(state));
 const row=payrollRows(saved)[0];
 assert.equal(saved.payroll[0].rate,formula);
 assert.equal(n(row.rate),5546000/26);
 assert.equal(row.gross,5546000);
 assert.equal(row.income,2000);
 assert.equal(row._inputs.income,'=1000*2');
 assert.equal(splitTotals(saved).gross,5546000);
 assert.deepEqual(validateWorkbook(saved),[]);
 const sheet=createLaborWorkbook(saved,'test').getWorksheet('2.일용노무비명세서');
 assert.ok(sheet.getRows(5,1)[0].values.some(v=>v?.formula===formula.slice(1)&&v.result===5546000/26));
});
test('arithmetic handles parentheses and rejects invalid or executable input',()=>{
 assert.equal(n('=500000*3'),1500000);
 assert.equal(n('=ROUND(10/3,2)'),3.33);
 for(const value of ['=1/0','=1+','=alert(1)','=AN5*2','=1e999'])assert.throws(()=>n(value));
});
