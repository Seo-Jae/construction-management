import test from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,workerDetails,payrollRows} from '../src/utils/laborWorkbook.js';
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';
import {formatWorkerRegistrationField,newWorkerRegistration,prepareWorkerRegistration,workerRegistrationInput,workerRegistrationPayee}
  from '../src/utils/laborWorkerRegistration.js';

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

test('worker registration formats English names, visa codes and pasted numbers before insertion',()=>{
  const draft={job:'직영',name:'검증',english:"lee o'neill",holderEnglish:'kim soo',
    visa:'e74',residentId:'000000--1234567',phone:'010.0000.0000',account:'001-0000'};
  assert.deepEqual(prepareWorkerRegistration(draft),{...draft,holder:'검증',english:"LEE O'NEILL",holderEnglish:'KIM SOO',
    visa:'E-7-4',residentId:'000000-1234567',phone:'010-0000-0000'});
  assert.equal(formatWorkerRegistrationField('visa','f5'),'F-5');
  assert.equal(formatWorkerRegistrationField('phone','021234567'),'02-123-4567');
  assert.equal(formatWorkerRegistrationField('phone','0311234567'),'031-123-4567');
  assert.equal(formatWorkerRegistrationField('phone','050712345678'),'0507-1234-5678');
  assert.deepEqual(prepareWorkerRegistration({residentId:'000000-',phone:'010-'}),{holder:'',holderEnglish:'',residentId:'000000',phone:'010'});
});

test('new worker uses a searched name but does not promote a phone or birth date to the name field',()=>{
  assert.deepEqual(newWorkerRegistration('  검증 근로자  '),{nationality:'내국인',name:'검증 근로자'});
  assert.equal(newWorkerRegistration('Marie-Claire').name,'Marie-Claire');
  assert.equal(newWorkerRegistration('010-0000-0000').name,'');
  assert.equal(newWorkerRegistration('2000-01-01').name,'');
});

test('payee defaults follow the worker name while explicit payee details take precedence',()=>{
  const draft={...newWorkerRegistration('검증 근로자'),english:'test worker'};
  assert.deepEqual(prepareWorkerRegistration(draft),{...draft,english:'TEST WORKER',
    holder:'검증 근로자',holderEnglish:'TEST WORKER'});
  assert.deepEqual(workerRegistrationPayee({...draft,name:'수정 성명'}),{holder:'수정 성명',holderEnglish:'test worker'});
  assert.deepEqual(workerRegistrationPayee({...draft,holder:'다른 예금주'}),{holder:'다른 예금주',holderEnglish:''});
  assert.deepEqual(workerRegistrationPayee({...draft,holder:'다른 예금주',holderEnglish:'OTHER'}),
    {holder:'다른 예금주',holderEnglish:'OTHER'});
});

test('an automatic separator does not stop adjacent deletion or move a middle edit to the end',()=>{
  assert.deepEqual(workerRegistrationInput('residentId','00000','000000',6,'insertText'),{value:'000000-',cursor:7});
  assert.deepEqual(workerRegistrationInput('residentId','000000-','000000',6,'deleteContentBackward'),{value:'00000',cursor:5});
  assert.deepEqual(workerRegistrationInput('phone','010-0000-0000','0100000-0000',3,'deleteContentForward'),
    {value:'010-0000-000',cursor:4});
  assert.deepEqual(workerRegistrationInput('phone','010-0000-0000','010-09000-0000',6,'insertText'),
    {value:'010-0900-00000',cursor:6});
});
