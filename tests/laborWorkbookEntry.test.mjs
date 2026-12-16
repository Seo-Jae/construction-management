
import test from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,monthCloseAmounts,payrollRows,rollover,splitRows,splitTotals,syncBasis,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {payrollTemplateRows,splitTemplateRows,patchSplitTemplate,searchPayrollWorkers,insertPayrollWorkers,previousExpenseRows} from '../src/utils/laborWorkbookEntry.js';
import {formatCell} from '../src/utils/laborSheetFormatting.js';
import {laborAllocationBalances,laborAllocationDraft,laborAllocationPosting,laborAllocationTotals,fillLaborAllocationBalances} from '../src/utils/laborAllocation.js';

test('payroll worker search accepts Hangul initials and keeps ordinary field matches',()=>{
 const workers=[
   {id:'w1',name:'김도민',english:'KIM DOMIN',job:'직영',phone:'010-0000-1111',residentId:'000101-3000000'},
   {id:'w2',name:'고다미',phone:'010-0000-2222'},
   {id:'w3',name:'박쏘아'.normalize('NFD')},
   {id:'w4',name:'김 도민'},
 ];
 const found=query=>searchPayrollWorkers(workers,query).map(worker=>worker.id);
 assert.deepEqual(found('ㄱㄷㅁ'),['w1','w2','w4']);
 assert.deepEqual(found('ㄷ ㅁ'),['w1','w2','w4']);
 assert.deepEqual(found('ᄀᄃᄆ'),['w1','w2','w4']);
 assert.deepEqual(found('ㅂㅆㅇ'),['w3']);
 assert.deepEqual(found('ㅂㅅㅇ'),[]);
 for(const query of ['김도민','kim domin','직영','000101','01000001111']){
   assert.deepEqual(found(query),['w1']);
 }
 assert.equal(searchPayrollWorkers(workers,' '),workers);
});

test('batch labor allocation keeps one monthly balance and splits the final worker across items in order',()=>{
 const state=syncBasis(blankWorkbook('2025-08'),[
   {item_name:'먹매김 1',process:'P01',unit:'식',execution_quantity:1,execution_labor:5300000},
   {item_name:'먹매김 2',process:'P01',unit:'식',execution_quantity:1,execution_labor:2500000},
 ],'test');
 const [first,second]=state.basis.map(row=>row.id);
 state.ledger={[first]:{current:1},[second]:{current:1}};
 const classification={costProcess:'P18',relatedProcess:'P01',reason:'시험 직영'};
 state.workers=['A','B','C','D','E','F','G'].map(id=>({id,name:id}));
 state.payroll=state.workers.map(({id})=>({id,workerId:id,days:[1],rate:id==='F'?3000000:1000000}));
 for(const row of state.payroll.slice(0,5)){
   row.directLabor={...classification,posting:'linked',ledgerLinks:[{itemId:first,amount:null}]};
 }
 state.payroll[6].directLabor={...classification,posting:'outside'};
 const workers=splitRows(state),last=workers[5];
 const drafts=fillLaborAllocationBalances(state,workers.slice(3),new Map(),[first,second]);
 assert.equal(laborAllocationBalances(state).get(first).available,300000);
 assert.deepEqual([...drafts.keys()],['F']);
 assert.deepEqual([...drafts.get('F').amounts],[[first,300000],[second,2500000]]);
 assert.equal(laborAllocationTotals(last,drafts.get('F')).unallocated,200000);
 assert.equal(laborAllocationBalances(state,drafts).get(first).linked,5300000);
 assert.equal(laborAllocationBalances(state,drafts).get(second).available,0);
 assert.equal(laborAllocationDraft(workers[3]).amounts.get(first),1000000);
 assert.deepEqual(laborAllocationPosting(last,{...drafts.get('F'),outside:true}),{
   posting:'linked',ledgerLinks:[{itemId:first,amount:300000},{itemId:second,amount:2500000}],outsideRemainder:true,
 });
 state.ledger[second].current=1.08;
 const full=fillLaborAllocationBalances(state,workers.slice(3),new Map(),[first,second]);
 assert.ok(Math.abs(full.get('F').amounts.get(second)-2700000)<0.000001);
 assert.ok(Math.abs(laborAllocationTotals(last,full.get('F')).unallocated)<0.000001);
 assert.equal(last.directLabor,undefined);
 assert.throws(()=>laborAllocationPosting(last,{amounts:new Map([[first,3100000]])}),/지급액을 초과/);
 assert.equal(laborAllocationPosting(workers[0],laborAllocationDraft(workers[0])).ledgerLinks[0].amount,null);
 state.payroll[5].directLabor={...classification,...laborAllocationPosting(last,full.get('F'))};
 const close=monthCloseAmounts(state);
 assert.equal(close.contractAmount,8000000);
 assert.equal(close.directLaborAmount,1000000);
 assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
 const next=rollover(state);
 assert.deepEqual(next.directLaborCarry.find(row=>row.payrollId==='F').linkedItems,close.directEntries[5].linkedItems);
 assert.equal(monthCloseAmounts(next).directEntries.length,0);
});
test('comma style preserves blanks, displays zero dash and groups positive/negative numbers',()=>{
 for(const [value,expected] of [[0,'-'],['0','-'],['',''],[1234567,'1,234,567'],[-1234.5,'-1,235'],[1.25,'1']])assert.equal(formatCell(value,{numberFormat:'comma'},true),expected);
 assert.equal(formatCell(-1234.5,{numberFormat:'comma',decimals:2},true),'-1,234.50');
});
test('empty forms retain 200 payroll and 20 split labor, 20 expense and 10 deduction slots without creating data',()=>{
 const s=blankWorkbook(),r=splitTemplateRows(s);
 assert.equal(payrollTemplateRows(s).length,200);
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
test('previous expenses copy recipients and remittance details without old money, preserving repeated entries and current edits',()=>{
 const current={id:'current',category:'숙소 1',name:'현재 업체',amount:55000};
 const previous=[
  {id:'first',category:'숙소',categoryLabel:'숙소 1',name:'A업체',phone:'010-0000-0000',english:'COMPANY A',
   residentId:'000-00-00000',bank:'은행 A',holder:'예금주 A',account:'000-000-000',amount:100000,lodging:15000,meal:2000,construction:1000,note:'전월 정산'},
  {id:'second',category:'렌탈',name:'B업체',amount:20000},
  {id:'third',category:'렌탈',name:'B업체',amount:30000},
  {id:'empty'},
 ];
 const existing={id:'existing',category:'렌탈',name:'B업체',amount:40000};
 const before=structuredClone(previous);
 const additions=previousExpenseRows([current,existing],previous);
 assert.equal(additions.length,2);
 assert.deepEqual(Object.fromEntries(Object.entries(additions[0]).filter(([key])=>key!=='id')),
  {category:'숙소 1',name:'A업체',phone:'010-0000-0000',english:'COMPANY A',residentId:'000-00-00000',bank:'은행 A',holder:'예금주 A',account:'000-000-000'});
 assert.equal(additions[1].name,'B업체');
 assert.notEqual(additions[0].id,previous[0].id);
 assert.deepEqual(previous,before);
 const month=blankWorkbook('2025-08');
 month.expenses=[current,existing,...additions];
 assert.equal(splitTotals(month).expenses,95000);
 assert.deepEqual(previousExpenseRows(month.expenses,previous),[]);
 patchSplitTemplate(month,[{id:'expenses:'+additions[0].id,key:'name',value:'이번 달 업체'},
  {id:'expenses:'+additions[0].id,key:'account',value:'001-002'},{id:'expenses:'+additions[0].id,key:'amount',value:125000}]);
 assert.equal(splitTotals(month).expenses,220000);
 assert.equal(additions[0].account,'001-002');
 assert.equal(previous[0].account,'000-000-000');
});

test('carried expense details alone do not count as monthly entries for closing',()=>{
 const month=blankWorkbook('2025-08');
 month.expenses=previousExpenseRows([],[{id:'previous',category:'숙소',name:'A업체',amount:100000}]);
 assert.ok(validateWorkbook(month,{closing:true}).includes('이번 달 입력된 노임 또는 기성이 없습니다.'));
});

test('picker inserts repeated workers as independent rows and rejects unknown identities atomically',()=>{
 const s=blankWorkbook();s.workers=[{id:'w1',name:'시험1',phone:'010-0000-0000',account:'00123',job:'P01'},{id:'w2',name:'시험2'}];
 s.formats['payroll:__blank:payroll:0:rate']={numberFormat:'comma'};
 insertPayrollWorkers(s,['w1','w2'],'__blank:payroll:0');
 assert.equal(s.payroll.length,2);assert.equal(s.payroll[0].process,'먹매김');assert.equal(payrollRows(s)[0].account,'00123');
 assert.equal(s.formats['payroll:'+s.payroll[0].id+':rate'].numberFormat,'comma');
 assert.deepEqual(validateWorkbook(s),[]);
 insertPayrollWorkers(s,['w1'],'new');assert.equal(s.payroll.length,3);assert.notEqual(s.payroll[0].id,s.payroll[2].id);s.payroll[2].process='직영';s.payroll[0].rate=100000;s.payroll[0].days=[1];s.payroll[2].rate=200000;s.payroll[2].days=[1];assert.equal(splitTotals(s).gross,300000);assert.deepEqual(validateWorkbook(s),[]);const saved=JSON.parse(JSON.stringify(s));assert.equal(saved.payroll.filter(r=>r.workerId==='w1').length,2);const before=JSON.stringify(s);assert.throws(()=>insertPayrollWorkers(s,['w2','missing'],'new'),/등록된/);assert.equal(JSON.stringify(s),before);
 assert.equal(splitTemplateRows(s).filter(r=>r._source==='split').length,20);
});
