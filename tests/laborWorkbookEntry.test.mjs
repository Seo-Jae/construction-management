
import test from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,ledgerRows,monthCloseAmounts,payrollRows,processRows,rollover,splitRows,splitTotals,syncBasis,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells,recalculateWorkbook} from '../src/utils/laborWorkbookCells.js';
import {payrollTemplateRows,splitTemplateRows,patchSplitTemplate,searchPayrollWorkers,insertPayrollWorkers,previousExpenseRows} from '../src/utils/laborWorkbookEntry.js';
import {formatCell} from '../src/utils/laborSheetFormatting.js';
import {LABOR_ALLOCATION_SHORTFALL,laborAllocationBalances,laborAllocationDraft,laborAllocationPosting,
 laborAllocationTotals,fillLaborAllocationBalances,laborAllocationAmountWithRemainder} from '../src/utils/laborAllocation.js';
import {reconcileTeamLabor} from '../src/utils/laborTeamLedger.js';
import {normalizePayrollPrintRows,payrollPrintNeedsArchive,payrollPrintRowKey} from '../src/utils/laborWorksheetPrint.js';

test('the inherited payroll print range covers the title rows and the first inserted workers',()=>{
 const state=blankWorkbook('2025-12');
 const archive=Array.from({length:61},(_,index)=>({id:'nov-'+index}));
 const originalRange=[
   ...archive.slice(0,9).map(row=>row.id),
   ...Array.from({length:11},(_,index)=>'__blank:payroll:'+index),
 ];
 state.sheetSettings={payroll:{mode:'breaks',printArea:{rows:originalRange,columns:['workerId','rate']},
   pageBreaks:['nov-4'],printBreakPositions:{rows:['__blank:payroll:2'],columns:['rate']}}};
 state.workers=Array.from({length:8},(_,index)=>({id:'worker-'+index,name:'검증 근로자 '+index}));
 assert.equal(payrollPrintNeedsArchive(state),true);
 const migrated=normalizePayrollPrintRows(state,archive);
 const settings=migrated.sheetSettings.payroll;
 assert.deepEqual(settings.printArea.rows,Array.from({length:20},(_,index)=>payrollPrintRowKey(index)));
 assert.deepEqual(settings.printArea.columns,['workerId','rate']);
 assert.deepEqual(settings.pageBreaks,[payrollPrintRowKey(4)]);
 assert.deepEqual(settings.printBreakPositions,{rows:[payrollPrintRowKey(11)],columns:['rate']});
 assert.equal(payrollPrintNeedsArchive(migrated),false);
 assert.equal(normalizePayrollPrintRows(migrated),migrated);
 const before=payrollTemplateRows(migrated).slice(0,20).map(row=>row._printKey);
 insertPayrollWorkers(migrated,migrated.workers.slice(0,7).map(row=>row.id),'__blank:payroll:0');
 insertPayrollWorkers(migrated,['worker-7'],'__blank:payroll:0');
 const after=payrollTemplateRows(migrated);
 assert.deepEqual(after.slice(0,20).map(row=>row._printKey),before);
 assert.ok(after.slice(0,8).every(row=>!row._placeholder&&settings.printArea.rows.includes(row._printKey)));
 assert.equal(after[8].id,'__blank:payroll:0');
 assert.equal(after[8]._printKey,payrollPrintRowKey(8));
 assert.equal(after[20]._printKey,payrollPrintRowKey(20));
});

test('a legacy print range first set on a blank payroll keeps its worksheet positions after workers exist',()=>{
 const state=blankWorkbook('2025-12');
 state.payroll=[{id:'payroll-A',workerId:'worker-A'},{id:'payroll-B',workerId:'worker-B'}];
 state.sheetSettings={payroll:{printArea:{rows:['__blank:payroll:0','__blank:payroll:1','__blank:payroll:2']}}};
 const migrated=normalizePayrollPrintRows(state);
 assert.deepEqual(migrated.sheetSettings.payroll.printArea.rows,[0,1,2].map(payrollPrintRowKey));
});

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
test('linked labor fills an unentered finish item once and tracks edits until a manual quantity is entered',()=>{
 const state=syncBasis(blankWorkbook('2025-11'),[
   {item_name:'먹업세대',process:'P20',composition:'단독',unit:'세대',execution_quantity:5,execution_labor:2_800_000},
   {item_name:'합지공사',process:'P04',composition:'단독',unit:'M2',execution_quantity:10,execution_labor:100_000},
 ],'test');
 const [mockup,laminate]=state.basis.map(row=>row.id);
 state.ledger[laminate]={current:1};
 state.workers=['a','b','c'].map(id=>({id,name:id}));
 state.payroll=[
   {id:'a',workerId:'a',days:[1],rate:4_620_000},
   {id:'b',workerId:'b',days:[1],rate:4_180_000},
   {id:'c',workerId:'c',days:[1],rate:100_000},
 ];
 const assign=(row,itemId)=>{row.directLabor={costProcess:'P18',relatedProcess:'P04',reason:'시험',
   posting:'linked',ledgerLinks:[{itemId,amount:null}]};};
 assign(state.payroll[0],mockup);
 recalculateWorkbook(state,{linkedItems:[mockup]});
 assert.equal(ledgerRows(state)[0].currentAmount,4_620_000);

 assign(state.payroll[1],mockup);
 assign(state.payroll[2],laminate);
 recalculateWorkbook(state,{linkedItems:[mockup,laminate]});
 recalculateWorkbook(state,{linkedItems:[mockup,laminate]});
 assert.equal(ledgerRows(state)[0].currentAmount,8_800_000);
 assert.deepEqual(state.ledger[laminate],{current:1});
 const tradeTotals=processRows(state);
 assert.equal(tradeTotals.find(row=>row.code==='P20').currentAmount,8_800_000);
 assert.equal(tradeTotals.find(row=>row.code==='P18').currentAmount,0);
 assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
 const next=rollover(state);
 assert.equal(ledgerRows(next)[0].previousAmount,8_800_000);
 assert.equal(ledgerRows(next)[0].currentAmount,0);
 assert.equal(next.ledger[mockup].autoLaborCurrent,undefined);

 patchWorkbookCells(state,'payroll',[{id:'a',key:'rate',value:5_600_000}]);
 assert.equal(ledgerRows(state)[0].currentAmount,9_780_000);
 delete state.payroll[1].directLabor;
 recalculateWorkbook(state,{linkedItems:[mockup]});
 assert.equal(ledgerRows(state)[0].currentAmount,5_600_000);
 patchWorkbookCells(state,'ledger',[{id:mockup,key:'current',value:0}]);
 patchWorkbookCells(state,'payroll',[{id:'a',key:'rate',value:4_620_000}]);
 assert.equal(ledgerRows(state)[0].currentAmount,0);
 assert.equal(state.ledger[mockup].autoLaborCurrent,undefined);
});

test('requires the entire payroll payout to be allocated and saves the salary and meal as independent items',()=>{
 const state=syncBasis(blankWorkbook('2025-11'),[
   {item_name:'소장',process:'P20',unit:'개월',execution_quantity:1,execution_labor:5_000_000},
   {item_name:'식대',process:'P20',unit:'개월',execution_quantity:1,execution_labor:567_000},
 ],'test');
 const [salary,meal]=state.basis.map(row=>row.id);
 state.workers=[{id:'w',name:'가상 소장'}];
 const classification={costProcess:'P18',relatedProcess:'P20',reason:'급여 및 식대'};
 state.payroll=[{id:'p',workerId:'w',days:[1],rate:5_567_000,
   directLabor:{...classification,posting:'linked',ledgerLinks:[{itemId:salary,amount:null}]}}];
 recalculateWorkbook(state,{linkedItems:[salary]});
 assert.equal(ledgerRows(state)[0].currentAmount,5_567_000);
 const row=splitRows(state)[0], draft={amounts:new Map([[salary,'5,000,000']]),outside:false};
 const {unallocated}=laborAllocationTotals(row,draft);
 assert.equal(unallocated,567_000);
 assert.throws(()=>laborAllocationPosting(row,draft),{code:LABOR_ALLOCATION_SHORTFALL});
 draft.amounts.set(meal,laborAllocationAmountWithRemainder(draft,null,meal,unallocated));
 const assignment={...classification,...laborAllocationPosting(row,draft)};
 assert.deepEqual(assignment.ledgerLinks,[{itemId:salary,amount:5_000_000},{itemId:meal,amount:567_000}]);
 state.payroll[0].directLabor=assignment;
 recalculateWorkbook(state,{linkedItems:[salary,meal]});
 assert.deepEqual(ledgerRows(state).map(row=>row.currentAmount),[5_000_000,567_000]);
 assert.equal(splitTotals(state).total,5_567_000);
 assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
});

test('counts a matched team allocation toward the payroll payout once',()=>{
 const row={id:'p',payout:5_567_000};
 const draft={amounts:new Map([['salary',2_000_000]]),outside:false};
 const payment={id:'team-pay',team:'team',amount:5_000_000,ledgerLinks:[{itemId:'salary',amount:null}],
   payrollLinks:[{payrollId:'p',itemId:'salary',amount:5_000_000}]};
 const teamItems=reconcileTeamLabor([payment],[row],[]).payrollItems.get(row.id);
 assert.equal(laborAllocationTotals(row,draft,teamItems).linked,5_000_000);
 assert.throws(()=>laborAllocationPosting(row,draft,teamItems),{code:LABOR_ALLOCATION_SHORTFALL});
 assert.equal(laborAllocationAmountWithRemainder(draft,teamItems,'salary',567_000),5_567_000);
 draft.amounts.set('meal',567_000);
 assert.equal(laborAllocationTotals(row,draft,teamItems).unallocated,0);
 assert.deepEqual(laborAllocationPosting(row,draft,teamItems).ledgerLinks,[
   {itemId:'salary',amount:2_000_000},{itemId:'meal',amount:567_000},
 ]);
});

test('allocation uses entered balances first and can fill a blank priced item after them',()=>{
 const state=syncBasis(blankWorkbook('2025-11'),[
   {item_name:'먹매김',unit:'식',process:'P01',composition:'단독',execution_quantity:1,execution_labor:300_000},
   {item_name:'가상 지원',unit:'식',process:'P20',composition:'단독',execution_quantity:1,execution_labor:3_000_000},
   {item_name:'실행단가 없음',unit:'식',process:'P20',composition:'단독',execution_quantity:1,execution_labor:0},
 ],'test');
 const [entered,blank,unpriced]=state.basis.map(row=>row.id);
 state.ledger[entered]={current:1};
 state.workers=[{id:'w',name:'가상 근로자'}];
 state.payroll=[{id:'p',workerId:'w',days:[1],rate:3_000_000}];
 const drafts=fillLaborAllocationBalances(state,splitRows(state),new Map(),[unpriced,entered,blank]);
 assert.deepEqual([...drafts.get('p').amounts],[[entered,300_000],[blank,2_700_000]]);
 state.payroll[0].directLabor={costProcess:'P18',relatedProcess:'P01',reason:'시험',
   ...laborAllocationPosting(splitRows(state)[0],drafts.get('p'))};
 recalculateWorkbook(state,{linkedItems:[entered,blank,unpriced]});
 assert.equal(ledgerRows(state)[1].currentAmount,2_700_000);
 delete state.payroll[0].directLabor;
 recalculateWorkbook(state,{linkedItems:[entered,blank]});
 assert.equal(state.ledger[blank].current,'');
 assert.equal(state.ledger[blank].autoLaborCurrent,undefined);
 assert.equal(ledgerRows(state)[0].currentAmount,300_000);
 assert.equal(state.ledger[unpriced],undefined);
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
