import test from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,payrollRows,splitTotals,ledgerRows} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells,recalculateWorkbook,sheetCells,cellFormula,withCellFormulas,pruneEmptyConstructionTeams} from '../src/utils/laborWorkbookCells.js';
import {evaluateExpression,shiftExpression} from '../src/utils/workbookExpression.js';
import {isWorkbookFormulaError,workbookWarningText} from '../src/utils/workbookWarning.js';
import {PAYROLL_LAYOUT_VERSION,SPLIT_LAYOUT_VERSION} from '../src/utils/laborWorkbookLayout.js';
function example(){const s=blankWorkbook('2025-07');s.workers=[{id:'w',name:'test'}];s.payroll=[{id:'p1',workerId:'w',rate:100,days:[1,2]},{id:'p2',workerId:'w',rate:200,days:[1]}];return s;}
const patch=(s,sheet,id,key,value)=>patchWorkbookCells(s,sheet,[{id,key,value}]);
test('cleared team rows release their addresses and referenced teams remain',()=>{
 const s=blankWorkbook('2025-07');
 s.teams=[
  {id:'cleared',process:'',name:' ',color:'#2563eb'},
  {id:'map',process:'P01',name:'지도 배정'},
  {id:'legacy',process:'P02',name:'기존 배정'},
  {id:'payment',process:'',name:''},
 ];
 s.constructionTeams={'["101","401","먹매김"]':'map'};
 s.units=[{id:'unit',teams:{P02:'legacy'}}];
 s.payments=[{team:'payment'}];
 pruneEmptyConstructionTeams(s);
 assert.deepEqual(s.teams.map(team=>team.id),['map','legacy','payment']);
 const {addresses}=sheetCells(s,'teams');
 assert.equal(addresses.get('A4').row,'map');
 assert.equal(addresses.get('A6').row,'payment');
 assert.equal(addresses.has('A7'),false);
 s.teams.push({id:'draft',process:'P01',name:''});
 pruneEmptyConstructionTeams(s);
 assert.equal(sheetCells(s,'teams').addresses.get('A7').row,'draft');
});
test('physical payroll addresses use two rows and merged lower halves stay blank',()=>{
 const s=example(),cells=sheetCells(s,'payroll');
 assert.equal(cells.addresses.get('A5').key,'laborAssignment');assert.equal(cells.addresses.get('B5').key,'process');
 assert.equal(cells.addresses.get('I5').key,'day0');assert.equal(cells.addresses.has('A6'),false);
 assert.equal(cells.addresses.get('AO5').row,'p1');assert.equal(cells.addresses.get('AO7').row,'p2');assert.equal(cells.addresses.has('AO6'),false);
 assert.equal(cells.addresses.get('AP5').key,'settlementAdjustment');assert.equal(cells.addresses.get('AQ5').key,'gross');
 assert.equal(cells.addresses.get('AR5').key,'income');assert.equal(cells.addresses.get('AR6').key,'resident');
 patch(s,'payroll','p1','rate','=((5000000)+(7000*3*AN5))/AN5');assert.equal(s.payroll[0].rate,(5000000+7000*3*3)/3);
 patch(s,'payroll','p1','day0',2);assert.equal(s.payroll[0].rate,(5000000+7000*3*4)/4);
 assert.equal(payrollRows(s)[0].gross,5084000);
});
test('formulas recalculate chains, range sums, absolute references and second row deductions after reopening',()=>{
 const s=example();patch(s,'payroll','p2','rate','=$AO$5*2');patch(s,'payroll','p1','rate','=SUM(I5:AM5)*100');
 assert.equal(s.payroll[1].rate,600);patch(s,'payroll','p1','income','=100');patch(s,'payroll','p1','resident','=AR5/10');
 assert.equal(s.payroll[0].resident,10);const saved=recalculateWorkbook(JSON.parse(JSON.stringify(s)));
 assert.equal(cellFormula(saved,'payroll','p2','rate'),'=$AO$5*2');
 assert.equal(withCellFormulas(saved,'payroll',payrollRows(saved))[1]._formulas.rate,'=$AO$5*2');
 patch(saved,'payroll','p1','day0',3);assert.equal(saved.payroll[1].rate,1000);
 assert.equal(shiftExpression('=$AO$5+AO7',2,0),'=$AO$5+AO9');
});
test('other sheets retain expressions and cross-sheet dependencies',()=>{
 const s=example();s.expenses=[{id:'e',category:'지게차',amount:100}];
 patch(s,'expenses','e','amount',"='2.일용노무비명세서'!AO5*2");assert.equal(s.expenses[0].amount,200);
 patch(s,'payroll','p1','rate',300);assert.equal(s.expenses[0].amount,600);
 const amountAddress=[...sheetCells(s,'split').addresses].find(([,b])=>b.row==='expenses:e'&&b.key==='amount')[0];
 patch(s,'split','expenses:e','meal','='+amountAddress+'/10');assert.equal(s.expenses[0].meal,60);
 patch(s,'payroll','p1','rate',400);assert.equal(s.expenses[0].meal,80);
});
test('clearing the last payroll attendance is blocked while the row retains a rate',()=>{
 const s=example();
 patch(s,'payroll','p1','rate','=5400000/AN5');
 const clearFirst=Array.from({length:31},(_,i)=>({id:'p1',key:'day'+i,value:''}));
 const clearSecond={id:'p2',key:'day0',value:''};
 assert.throws(()=>patchWorkbookCells(structuredClone(s),'payroll',[...clearFirst,clearSecond]),error=>{
   assert.match(error.message,/5~6행, 7~8행.*단가/);
   assert.deepEqual(error.attendanceRows,new Set(['p1','p2']));
   return true;
 });
 assert.throws(()=>patchWorkbookCells(structuredClone(s),'payroll',[clearFirst[0],{...clearFirst[1],value:'=0'}]),/5~6행.*단가/);

 const partial=patchWorkbookCells(structuredClone(s),'payroll',clearFirst.slice(1));
 assert.equal(payrollRows(partial)[0].workDays,1);
 assert.equal(payrollRows(partial)[0].gross,5400000);
 assert.equal(cellFormula(partial,'payroll','p1','rate'),'=5400000/AN5');

 const moved=patchWorkbookCells(structuredClone(s),'payroll',[clearFirst[0],clearFirst[1],{...clearFirst[2],value:'=1'}]);
 assert.equal(payrollRows(moved)[0].workDays,1);
 assert.equal(payrollRows(moved)[0].gross,5400000);

 const cleared=patchWorkbookCells(structuredClone(s),'payroll',[...clearFirst,{id:'p1',key:'rate',value:''}]);
 assert.equal(payrollRows(cleared)[0].workDays,0);
 assert.equal(payrollRows(cleared)[0].gross,0);
 assert.equal(cellFormula(cleared,'payroll','p1','rate'),undefined);
 const unpriced=example();
 unpriced.payroll[1].rate='';
 assert.equal(payrollRows(patchWorkbookCells(unpriced,'payroll',[clearSecond]))[1].workDays,0);
});
test('a rejected formula identifies its source cell and explains a zero attendance reference',()=>{
 const s=example();
 s.payroll[0].days=[];
 assert.throws(()=>patch(structuredClone(s),'payroll','p1','rate','=5400000/AN5'),error=>{
   assert.deepEqual(error.workbookCell,{sheet:'payroll',rowId:'p1',key:'rate',code:'#DIV/0!',
     expression:'=5400000/AN5',detail:'출역 합계가 0이라 단가를 계산할 수 없습니다.'});
   return true;
 });
 assert.throws(()=>patch(structuredClone(s),'payroll','p1','rate','=1/0'),error=>{
   assert.match(error.workbookCell.detail,/나누는 값이 0이거나 비어 있습니다/);
   return true;
 });
 assert.equal(payrollRows(patch(s,'payroll','p1','rate','=IF(AN5=0,0,5400000/AN5)'))[0].gross,0);
});
test('worksheet warnings explain formula problems and keep the cell address',()=>{
 assert.match(workbookWarningText('AO79: #DIV/0!'),/^AO79 · .*0이거나 비어 있습니다/);
 assert.equal(workbookWarningText('#CYCLE! 순환 참조입니다.'),'순환 참조입니다.');
 assert.equal(workbookWarningText('입력값을 확인해 주세요.'),'입력값을 확인해 주세요.');
 assert.equal(isWorkbookFormulaError('#VALUE!'),true);
 assert.equal(isWorkbookFormulaError('#안내'),false);
});
test('reject direct and indirect cycles, including references to own computed gross',()=>{
 for(const formula of ['=AO5','=AQ5/3','=AO7']){const s=example();if(formula==='=AO7')patch(s,'payroll','p2','rate','=AO5');assert.throws(()=>patch(s,'payroll','p1','rate',formula),/CYCLE/);}
 const s=example();assert.throws(()=>patch(s,'payroll','p1','rate','=1/0'),/DIV/);
});
test('old payroll formulas and extra cells retain their meaning after adding the assignment column',()=>{
 const s=example();
 delete s.payrollLayoutVersion;
 s.expenses=[{id:'e',category:'지게차',amount:100}];
 const legacyRange="=SUM('2.일용노무비명세서'!$H5:AL5)+SUM('일용노무비명세서'!$H:$AL)+IF(\"AN5\"=\"AN5\",AN5+100,0)";
 s.cellFormulas={month:s.month,entries:[
  {sheet:'payroll',row:'p2',key:'rate',expression:'=$AN$5*2'},
  {sheet:'expenses',row:'e',key:'amount',expression:legacyRange},
 ]};
 s.extraCells={payroll:{'["bottom",0,7]':{value:'=SUM($H5:AL5)'},'["right","p1:0",0]':{value:'=$AN$5'}}};
 recalculateWorkbook(s);
 assert.equal(s.expenses[0].amount,107);
 assert.equal(s.payroll[1].rate,200);
 assert.equal(cellFormula(s,'payroll','p2','rate'),'=$AO$5*2');
 const upgradedRange="=SUM('2.일용노무비명세서'!$I5:AM5)+SUM('일용노무비명세서'!$I:$AM)+IF(\"AN5\"=\"AN5\",AN5+100,0)";
 assert.equal(cellFormula(s,'expenses','e','amount'),upgradedRange);
 assert.deepEqual(s.extraCells.payroll,{'["bottom",0,8]':{value:'=SUM($I5:AM5)'},'["right","p1:0",0]':{value:'=$AO$5'}});
 recalculateWorkbook(s);
 assert.equal(cellFormula(s,'expenses','e','amount'),upgradedRange);
});
test('documents from the two-column payroll layout keep entered amounts, assignments and extra cells',()=>{
 const s=example();
 s.payrollLayoutVersion=2;
 s.payroll[0].directLabor={costProcess:'P19',relatedProcess:'P02',reason:'단열 양중'};
 s.expenses=[{id:'e',category:'지게차',amount:100}];
 s.cellFormulas={month:s.month,entries:[
  {sheet:'payroll',row:'p2',key:'rate',expression:'=$AP$5*2'},
  {sheet:'expenses',row:'e',key:'amount',expression:"=IF('2.일용노무비명세서'!A5=\"양중\",100,0)+IF('2.일용노무비명세서'!B5=\"단열재 붙이기\",50,0)+SUM('2.일용노무비명세서'!J5:AN5)"},
 ]};
 s.extraCells={payroll:{'["bottom",0,0]':{value:'첫 값'},'["bottom",0,1]':{value:'둘째 값'},
   '["bottom",0,9]':{value:'=SUM($J5:AN5)'},'["right","p1:0",0]':{value:'=$AP$5'}}};
 recalculateWorkbook(s);
 assert.equal(s.payrollLayoutVersion,PAYROLL_LAYOUT_VERSION);
 assert.equal(s.expenses[0].amount,153);
 assert.equal(s.payroll[1].rate,200);
 assert.equal(cellFormula(s,'payroll','p2','rate'),'=$AO$5*2');
 assert.equal(s.payroll[0].directLabor.relatedProcess,'P02');
 assert.deepEqual(s.extraCells.payroll,{'["bottom",0,0]':{value:'첫 값'},'["bottom",0,1]':{value:'둘째 값'},
   '["bottom",0,9]':{value:'=SUM($I5:AM5)'},'["right","p1:0",0]':{value:'=$AO$5'}});
 const expression=cellFormula(s,'expenses','e','amount');
 recalculateWorkbook(s);
 assert.equal(cellFormula(s,'expenses','e','amount'),expression);
});
test('deduction columns shift the former total and payout in formulas and below-form cells',()=>{
 const s=example();
 s.payrollLayoutVersion=3;
 delete s.splitLayoutVersion;
 s.payroll[0].settlementDeductions=[{reason:'주차비',amount:20}];
 s.expenses=[{id:'e',category:'지게차',amount:0}];
 s.cellFormulas={month:s.month,entries:[{sheet:'expenses',row:'e',key:'amount',
   expression:"='일용노무비명세서'!$AP$5+'3.노임분할표'!M9"}]};
 s.extraCells={
   payroll:{'["bottom",0,41]':{value:'=AP5'}},
   split:{'["bottom",0,12]':{value:'=M9'}},
 };
 recalculateWorkbook(s);
 assert.equal(s.payrollLayoutVersion,PAYROLL_LAYOUT_VERSION);
 assert.equal(s.splitLayoutVersion,SPLIT_LAYOUT_VERSION);
 assert.equal(cellFormula(s,'expenses','e','amount'),"='일용노무비명세서'!$AQ$5+'3.노임분할표'!N9");
 assert.equal(s.expenses[0].amount,560);
 assert.deepEqual(s.extraCells.payroll,{'["bottom",0,42]':{value:'=AQ5'}});
 assert.deepEqual(s.extraCells.split,{'["bottom",0,13]':{value:'=N9'}});
 recalculateWorkbook(s);
 assert.equal(s.expenses[0].amount,560);
});
test('inserting ledger progress preserves references and custom cells to the right of the form',()=>{
 const s=example();
 delete s.ledgerLayoutVersion;
 s.basis=[{id:'item',item_name:'노무 품목',execution_quantity:10,execution_labor:20}];
 s.ledger.item={current:5};
 s.expenses=[{id:'e',category:'숙소',amount:0}];
 s.cellFormulas={month:s.month,entries:[{sheet:'expenses',row:'e',key:'amount',
   expression:"='1.내역서'!$T4+SUM('내역서'!$U4:V4)"}]};
 s.extraCells={ledger:{'["right","item:0",0]':{value:'사용자 값'},
   '["bottom",0,20]':{value:'=$U4'},'["bottom",1,19]':{value:'메모',format:{mergeWidth:2}}}};

 recalculateWorkbook(s);
 const shifted="='1.내역서'!$T4+SUM('내역서'!$V4:W4)";
 assert.equal(cellFormula(s,'expenses','e','amount'),shifted);
 assert.equal(s.expenses[0].amount,100);
 assert.deepEqual(s.extraCells.ledger,{'["right","item:0",0]':{value:'사용자 값'},
   '["bottom",0,21]':{value:'=$V4'},'["bottom",1,19]':{value:'메모',format:{mergeWidth:3}}});
 patch(s,'payroll','p1','day0',"='내역서'!U4*2");
 assert.equal(s.payroll[0].days[0],1);
 patch(s,'ledger','item','current',10);
 assert.equal(s.payroll[0].days[0],2);
 assert.equal(cellFormula(s,'expenses','e','amount'),shifted);
});
test('payroll job references follow the assigned cost process and restore the original job on removal',()=>{
 const s=example();
 s.payroll[0].process='먹매김';
 const job=()=>sheetCells(s,'payroll').addresses.get('B5');
 patch(s,'payroll','p2','rate','=IF(B5="직영",200,100)');
 assert.equal(s.payroll[1].rate,100);
 s.payroll[0].directLabor={costProcess:'P18',relatedProcess:'P01',reason:'먹매김 직영'};
 recalculateWorkbook(s);
 assert.equal(job().display.process,'직영');
 assert.equal(job().display._inputs.process,'직영');
 assert.equal(job().column.canEdit(job().display),false);
 assert.equal(s.payroll[1].rate,200);
 assert.equal(s.payroll[0].process,'먹매김');
 delete s.payroll[0].directLabor;
 recalculateWorkbook(s);
 assert.equal(job().display.process,'먹매김');
 assert.equal(job().column.canEdit(job().display),true);
 assert.equal(s.payroll[1].rate,100);
});
test('arithmetic formulas migrate to numeric business snapshot and a new month does not reuse old formulas',()=>{
 const s=example();s.payroll[0].rate='=5000000/26';recalculateWorkbook(s);assert.equal(typeof s.payroll[0].rate,'number');assert.equal(cellFormula(s,'payroll','p1','rate'),'=5000000/26');
 s.month='2025-08';s.payroll=[];recalculateWorkbook(s);assert.equal(s.cellFormulas.entries.length,0);
});

test('ledger and cost formulas persist, recompute totals and keep business inputs numeric',()=>{
 const s=example();s.basis=[{id:'b',item_name:'시험',execution_labor:100,execution_quantity:10}];
 patch(s,'ledger','b','previous','=1+2');patch(s,'ledger','b','current','=M4*2');assert.equal(ledgerRows(s)[0].current,6);
 patch(s,'ledger','b','previous',2);assert.equal(ledgerRows(s)[0].current,4);
 patch(s,'cost',5,'2025-07','=100*3');patch(s,'cost',5,'initial','=K5*2');assert.equal(s.costPlan.initial[5],600);
 patch(s,'cost',5,'2025-07',400);assert.equal(s.costPlan.initial[5],800);
 assert.equal(cellFormula(JSON.parse(JSON.stringify(s)),'cost',5,'initial'),'=K5*2');
});
test('worksheet totals are protected numeric cells and recalculate references from other sheets',()=>{
 const s=example();
 s.basis=[
  {id:'b1',item_name:'시험 1',execution_labor:100,execution_quantity:10},
  {id:'b2',item_name:'시험 2',execution_labor:200,execution_quantity:10},
 ];
 s.expenses=[{id:'e',category:'지게차',amount:0}];
 patch(s,'ledger','b1','current','=2+1');
 patch(s,'ledger','b2','current',2);
 const ledger=sheetCells(s,'ledger');
 assert.equal(ledger.addresses.get('G6').display.item_name,'합계');
 assert.equal(ledger.addresses.get('P6').display.currentAmount,700);
 assert.equal(ledger.addresses.get('P6').display._readonly,true);
 patch(s,'expenses','e','amount',"='1.내역서'!P6");
 assert.equal(s.expenses[0].amount,700);
 patch(s,'ledger','b2','current','=3+1');
 assert.equal(s.expenses[0].amount,1100);
 patch(s,'ledger','print-footer','currentAmount','');
 assert.equal(s.ledger['print-footer'],undefined);
 assert.equal(sheetCells(s,'ledger').addresses.get('P6').display.currentAmount,1100);
 const split=sheetCells(s,'split'),payoutAddress='N'+split.lastRow;
 assert.equal(split.addresses.get(payoutAddress).display.payout,splitTotals(s).total);
 patch(s,'cost',5,'changed',"='3.노임분할표'!"+payoutAddress);
 assert.equal(s.costPlan.changed[5],splitTotals(s).total);
});
test('split placeholder paste creates one row and retains its formula context',()=>{
 const s=example();patchWorkbookCells(s,'split',[{id:'__blank:expenses:0',key:'name',value:'시험경비'},{id:'__blank:expenses:0',key:'amount',value:'=100*3'},{id:'__blank:expenses:0',key:'meal',value:10}]);
 assert.equal(s.expenses.length,1);assert.equal(s.expenses[0].amount,300);assert.equal(s.expenses[0].meal,10);assert.equal(cellFormula(s,'split','expenses:'+s.expenses[0].id,'amount'),'=100*3');
});
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';
test('Excel report retains formulas translated from paired screen addresses',()=>{
 const s=example();patch(s,'payroll','p2','rate','=$AO$5*2');s.expenses=[{id:'e',category:'지게차',amount:100}];patch(s,'expenses','e','amount',"='2.일용노무비명세서'!AQ7");
 const file=createLaborWorkbook(s,'시험'),payroll=file.getWorksheet('2.일용노무비명세서'),expenses=file.getWorksheet('노임분할표_경비');
 const rateCol=payroll.getRow(4).values.indexOf('일당');const grossCol=payroll.getRow(4).values.indexOf('총액');
 assert.ok(payroll.getCell(6,rateCol).formula.includes('$'+payroll.getColumn(rateCol).letter+'$5'));
 assert.equal(payroll.getCell(6,rateCol).result,200);
 const amountCol=expenses.getRow(4).values.indexOf('금액');assert.ok(expenses.getCell(5,amountCol).formula.includes(payroll.getColumn(grossCol).letter+'6'));assert.equal(expenses.getCell(5,amountCol).result,200);
});
test('200 workers recalculate using physical row numbers without changing identities',()=>{
 const s=example();s.payroll=Array.from({length:200},(_,i)=>({id:'p'+i,workerId:'w',rate:100,days:[1,1]}));
 const changes=s.payroll.map((r,i)=>({id:r.id,key:'rate',value:'=1000/AN'+(5+i*2)}));patchWorkbookCells(s,'payroll',changes);
 assert.equal(s.payroll.length,200);assert.ok(s.payroll.every(r=>r.rate===500));assert.equal(s.cellFormulas.entries.length,200);
});
