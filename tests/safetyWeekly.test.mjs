import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import ExcelJS from 'exceljs';
import {mergeTeam,preserveOffice,repairDates,scoreCriteria,weekForm,callWeekly} from '../src/utils/safetyWeekly.js';
import {legacy,serialize,reportDate} from '../src/utils/weeklyDirector.js';
import {weeklyWorkbook} from '../src/utils/weeklyDirectorExcel.js';

const week='2026-12-27';
const doc=legacy({officeRows:{safety:['기존 안전'],repair:['기존 하자'],accounts:['경리']},scheduleValues:['기존 월']});
const final={safety:'본사 안전\n관리 계획',repair:'하자 특이사항',schedule:['월 A','화 B','','','','','일 C']};
test('only a paired release appears in the director report, never a draft or carryover',()=>{
  assert.equal(mergeTeam(doc,{managed:false}),doc);
  const pending=mergeTeam(doc,{managed:true,edit:final});
  assert.equal(pending.office.safety,'');
  assert.equal(pending.office.repair,'');
  assert.ok(pending.schedule.every(v=>!v));
  const team={managed:true,final};
  const result=mergeTeam(doc,team);
  assert.equal(result.office.safety,final.safety);
  assert.equal(result.office.accounts,'경리');
  assert.equal(result.office.repair,final.repair);
  assert.deepEqual(result.schedule,final.schedule);
  assert.deepEqual(serialize(preserveOffice(result,team,doc)),serialize(doc));
  assert.equal(doc.office.safety,'기존 안전');
});
test('the safety writer only submits the safety text and a conflict is visible',async()=>{
  assert.deepEqual(weekForm({body:'본문',edit:final}),{safety:'본문'});
  assert.deepEqual(weekForm({lead:true,edit:final}),final);
  await assert.rejects(callWeekly({rpc:async()=>({error:{code:'40001',message:'최신본 확인'}})},'submit',week),/최신본 확인/);
});
test('director Excel gets both release fields and the same seven dates across year boundary',async()=>{
  const docOut=mergeTeam(doc,{managed:true,final});
  assert.equal(repairDates(week)[0],'01/04 (월)');
  assert.equal(repairDates(week)[6],'01/10 (일)');
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await weeklyWorkbook(readFileSync('public/templates/weekly-director.xlsx'),docOut,reportDate(week)));
  const at=k=>book.worksheets[0].getCell(k).text;
  assert.equal(at('C50'),final.safety);
  assert.match(at('C47'),/하자 특이사항/);
  assert.equal(at('D46'),'월 A');assert.equal(at('K46'),'일 C');
});
test('draft site score weights total 100',()=>assert.equal(scoreCriteria.reduce((n,r)=>n+r[1],0),100));
