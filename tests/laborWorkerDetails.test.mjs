import test from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,workerDetails,payrollRows} from '../src/utils/laborWorkbook.js';
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';

test('original worker VBA rules derive nationality and holder English without guessing third party names',()=>{
  assert.equal(workerDetails({visa:'F-5'}).nationality,'외국인');
  assert.equal(workerDetails({residentId:'000000-1000000'}).nationality,'내국인');
  assert.equal(workerDetails({residentId:'000000-5000000'}).nationality,'외국인');
  assert.equal(workerDetails({residentId:''}).nationality,'');
  assert.equal(workerDetails({name:'시험',holder:'시험',english:'TEST'}).holderEnglish,'TEST');
  assert.equal(workerDetails({name:'시험',holder:'다른 예금주',english:'TEST'}).holderEnglish,'');
  assert.equal(workerDetails({name:'시험',holder:'다른 예금주',holderEnglish:'OTHER'}).holderEnglish,'OTHER');
  assert.equal(workerDetails({visa:'F-5',nationality:'내국인'}).nationality,'내국인');
});
test('existing payroll picks up derived details and export centers identity cells',()=>{
  const s=blankWorkbook('2025-07');s.workers=[{id:'w',name:'시험',holder:'시험',english:'TEST',visa:'F-5'}];s.payroll=[{id:'p',workerId:'w',days:[],holderEnglish:''}];
  assert.equal(payrollRows(s)[0].holderEnglish,'TEST');
  assert.equal(payrollRows(s)[0].nationality,'외국인');
  const sheet=createLaborWorkbook(s,'시험현장').getWorksheet('2.일용노무비명세서');
  const headings=sheet.getRow(4).values;
  for(const label of ['근로자','내·외국인','예금주 영문'])assert.equal(sheet.getCell(5,headings.indexOf(label)).alignment.horizontal,'center');
  assert.equal(sheet.getCell(5,headings.indexOf('예금주 영문')).value,'TEST');
});
