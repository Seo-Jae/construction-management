
import test from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,payrollRows,splitTotals,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {payrollTemplateRows,splitTemplateRows,patchSplitTemplate,insertPayrollWorkers} from '../src/utils/laborWorkbookEntry.js';
import {formatCell} from '../src/utils/laborSheetFormatting.js';
test('comma style preserves blanks, displays zero dash and groups positive/negative numbers',()=>{
 for(const [value,expected] of [[0,'-'],['0','-'],['',''],[1234567,'1,234,567'],[-1234.5,'-1,234.5'],[1.25,'1.25']])assert.equal(formatCell(value,{numberFormat:'comma'},true),expected);
});
test('empty forms retain 20 labor, 20 expense and 10 deduction slots without creating data',()=>{
 const s=blankWorkbook(),r=splitTemplateRows(s);
 assert.equal(payrollTemplateRows(s).length,20);
 for(const [source,count] of [['split',20],['expenses',20],['adjustments',10]])assert.equal(r.filter(x=>x._source===source).length,count);
 assert.deepEqual(s.payroll,[]);assert.deepEqual(s.expenses,[]);assert.deepEqual(validateWorkbook(s),[]);
 assert.equal(r.at(-1).payout,0);
});
test('multiple expense and deduction cells resolve to one stored row each and reconcile',()=>{
 const s=blankWorkbook();patchSplitTemplate(s,[{id:'__blank:expenses:0',key:'process',value:'지게차'},{id:'__blank:expenses:0',key:'amount',value:10000},{id:'__blank:expenses:0',key:'meal',value:1000},{id:'__blank:adjustments:0',key:'amount',value:2000}]);
 assert.equal(s.expenses.length,1);assert.equal(s.expenses[0].category,'지게차');assert.equal(s.adjustments.length,1);
 assert.equal(splitTotals(s).total,7000);assert.equal(splitTemplateRows(s).at(-1).payout,7000);
 const saved=JSON.parse(JSON.stringify(s));assert.equal(splitTemplateRows(saved).at(-1).payout,7000);
 patchSplitTemplate(s,[{id:'__payout',key:'payout',value:99}]);assert.equal(splitTotals(s).total,7000);
});
test('picker inserts multiple workers, links personal data and keeps duplicate failure atomic',()=>{
 const s=blankWorkbook();s.workers=[{id:'w1',name:'시험1',phone:'010-0000-0000',account:'00123',job:'P01'},{id:'w2',name:'시험2'}];
 s.formats['payroll:__blank:payroll:0:rate']={numberFormat:'comma'};
 insertPayrollWorkers(s,['w1','w2'],'__blank:payroll:0');
 assert.equal(s.payroll.length,2);assert.equal(s.payroll[0].process,'P01');assert.equal(payrollRows(s)[0].account,'00123');
 assert.equal(s.formats['payroll:'+s.payroll[0].id+':rate'].numberFormat,'comma');
 assert.deepEqual(validateWorkbook(s),[]);
 const before=JSON.stringify(s);assert.throws(()=>insertPayrollWorkers(s,['w2'],'new'),/이미/);assert.equal(JSON.stringify(s),before);
 assert.equal(splitTemplateRows(s).filter(r=>r._source==='split').length,20);
});
