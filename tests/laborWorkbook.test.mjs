import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {blankWorkbook,syncBasis,ledgerRows,payrollRows,splitTotals,processRows,monthCloseAmounts,monthCloseQuantityOverrun,directLaborRecords,paymentResult,constructionSummary,costRows,costPosting,costStartMonth,validateWorkbook,serializeExpenseCategories,restoreExpenseCategories,rollover,upgradeWorkbookProcessStandard,setExpenseLedgerLink,setExpenseLedgerLinks} from '../src/utils/laborWorkbook.js';
import {classifyStatementRows,setProcessComposition,standardIssues,toggleCompositeProcess,PROCESS_STANDARD_VERSION,upgradeStatementProcessRow} from '../src/config/laborStatementStandards.js';
import {constructionAssignmentKey,constructionPaymentProcess} from '../src/utils/laborConstructionLayout.js';
import {patchWorkbookCells,recalculateWorkbook,sheetCells,workbookMonths,removeUntouchedPayrollCarryover} from '../src/utils/laborWorkbookCells.js';
import {createLaborWorkbook,createLaborInput,readLaborInput} from '../src/utils/laborWorkbookExcel.js';
import {workbookView,WORKER_COLUMNS} from '../src/utils/laborWorkbookViews.js';
import {formatCell} from '../src/utils/laborSheetFormatting.js';
import {laborPaymentGapDetails} from '../src/utils/laborPaymentReview.js';
import {reviewWorkerImport,applyWorkerImport} from '../src/utils/laborWorkerImportReview.js';
const item={location:'L01',composition:'단독',process:'P01',item_name:'테스트 공사',specification:'시험규격',unit:'M2',contract_quantity:10,contract_material:100,contract_labor:30000,contract_expense:100,execution_quantity:10,execution_material:0,execution_labor:20000,execution_expense:0};
test('quantity overruns remain visible without becoming blocking month-close issues',()=>{
  const state=syncBasis(blankWorkbook('2025-08'),[{...item,item_name:'먹업세대',unit:'세대',execution_quantity:5}],'test');
  const id=state.basis[0].id;
  state.ledger[id]={previous:2,outsidePreviousQuantity:1,current:5};
  const [row]=ledgerRows(state);
  const review=monthCloseQuantityOverrun(row,new Map());
  assert.deepEqual(review,{id,message:'먹업세대: 누계수량이 실행수량을 초과합니다.',specification:'시험규격',
    unit:'세대',execution:5,previous:1,current:5,cumulative:6,excess:1});
  assert.ok(!validateWorkbook(state,{closing:true}).includes(review.message));
  assert.equal(monthCloseQuantityOverrun(row,new Map([[id,{quantity:5,amount:100000}]])),null);
});
function example(){const s=syncBasis(blankWorkbook('2026-02'),[item],'v1');s.workers=[{id:'w1',name:'시험근로자',residentId:'000000-0000000',account:'001-000'}];s.payroll=[{id:'p1',workerId:'w1',process:'P01',rate:200000,days:[1]}];s.ledger[s.basis[0].id]={current:10};return s;}
test('fresh workspace contains no source payroll, workers, construction or history',()=>{const s=blankWorkbook();for(const k of ['workers','payroll','expenses','adjustments','units','teams','payments','specialFloors'])assert.deepEqual(s[k],[]);});
test('ledger uses execution labor and preserves previously recorded amounts',()=>{const s=example();s.ledger[s.basis[0].id]={previous:2,previousAmount:39000,current:3};const r=ledgerRows(s)[0];assert.equal(r.currentAmount,60000);assert.equal(r.cumulativeAmount,99000);assert.equal(r.remainingAmount,101000);assert.equal(r.rate,20000);assert.equal(s.basis[0].contract_labor,30000);});
test('ledger progress weighs executed labor cost and exports the one-decimal U column',async()=>{
  const s=syncBasis(blankWorkbook('2025-11'),[
    {...item,item_name:'완료 품목'},
    {...item,item_name:'진행 품목',execution_quantity:20},
    {...item,item_name:'인써트 설치',execution_quantity:25314,execution_labor:0},
    {...item,item_name:'초과 품목'},
    {...item,item_name:'금회 완료 품목'},
  ],'v1');
  const [completed,started,,overrun,completing]=s.basis.map(row=>row.id);
  s.ledger={[completed]:{previous:10},[started]:{previous:2,current:3},[overrun]:{previous:11},
    [completing]:{previous:4,current:6}};
  const {rows}=workbookView(s,'ledger');
  assert.deepEqual(rows.map(row=>row.progressRate),[1,.25,null,1.1,1,.72]);
  assert.deepEqual(rows.slice(0,3).map(row=>row.remainingAmount),[0,300000,0]);
  assert.equal(rows[2].remaining,25314);
  const cells=sheetCells(s,'ledger');
  assert.equal(cells.addresses.get('U4').key,'progressRate');
  assert.equal(cells.addresses.get('U4').column.readonly,true);
  assert.equal(cells.layout.headers[0].at(-1).label,'진행률');

  const report=createLaborWorkbook(s,'검증 현장');
  const exported=new ExcelJS.Workbook();
  await exported.xlsx.load(await report.xlsx.writeBuffer());
  const sheet=exported.getWorksheet('1.내역서');
  assert.equal(sheet.getCell('U4').value,'진행률');
  assert.equal(sheet.getCell('U5').result,1);
  assert.equal(sheet.getCell('U6').result,.25);
  assert.equal(sheet.getCell('U7').result,'-');
  assert.equal(sheet.getCell('S7').result,25314);
  assert.equal(sheet.getCell('T7').result,0);
  assert.equal(sheet.getCell('U8').result,1.1);
  assert.equal(sheet.getCell('O9').value,6);
  assert.equal(sheet.getCell('P9').result,120000);
  assert.equal(sheet.getCell('S9').result,0);
  assert.equal(sheet.getCell('T9').result,0);
  assert.equal(sheet.getCell('U9').result,1);
  assert.equal(sheet.getCell('U5').numFmt,'00.0%');
  assert.match(sheet.getCell('U5').formula,/\(L5-T5\)\/L5/);
  assert.match(sheet.getCell('S5').numFmt,/;"-"$/);
  const [rowRule,balanceRule,progressRule]=sheet.conditionalFormattings;
  assert.equal(rowRule.ref,'G5:U9');
  const [currentRow,completedRow]=rowRule.rules;
  assert.equal(currentRow.formulae[0],'OR(IF(ISNUMBER($O5),$O5<>0,FALSE),IF(ISNUMBER($P5),$P5<>0,FALSE))');
  assert.equal(currentRow.style.fill.bgColor.argb,'FFFFF0F0');
  assert.match(completedRow.formulae[0],/ISNUMBER\(\$T5\),ABS\(\$T5\)</);
  assert.equal(balanceRule.ref,'S5:T9');
  assert.match(balanceRule.rules[0].formulae[0],/ISNUMBER\(S5\),ABS\(S5\)/);
  assert.equal(progressRule.ref,'U5:U9');
  const [completion,excess]=progressRule.rules;
  assert.match(completion.formulae[0],/ISNUMBER\(U5\).*ABS\(U5-1\)<=/);
  for(const rule of [completedRow,balanceRule.rules[0],completion])
    assert.ok(rule.formulae[0].includes(`NOT(${currentRow.formulae[0]})`));
  assert.deepEqual(completion.style,balanceRule.rules[0].style);
  assert.deepEqual(completion.style,completedRow.style);
  assert.match(excess.formulae[0],/ISNUMBER\(U5\).*U5>1\+/);
  assert.equal(excess.style.font.color.argb,'FFC62828');
  assert.equal(excess.style.fill??null,null);
});
test('original payroll tax rules, zero and manual overrides',()=>{const s=example();let r=payrollRows(s)[0];assert.equal(r.gross,200000);assert.equal(r.income,1350);assert.equal(r.resident,130);assert.equal(r.pension,0);assert.equal(r.employment,1600);s.payroll[0].income=0;assert.equal(payrollRows(s)[0].income,0);s.payroll[0].income='';assert.equal(payrollRows(s)[0].income,1350);s.payroll[0].rate=0;assert.equal(payrollRows(s)[0].gross,0);assert.ok(validateWorkbook(s,{closing:true}).some(x=>x.includes('일당')));});
test('split links gross pay and separate split deductions, not net payroll',()=>{const s=example();s.split.p1={lodging:1000,meal:2000,construction:3000};s.expenses=[{category:'지게차',amount:10000,meal:1000}];s.adjustments=[{amount:2000}];assert.deepEqual(splitTotals(s),{labor:194000,team:0,expenses:9000,adjustments:2000,total:201000,gross:200000});s.payroll[0].rate=210000;assert.equal(splitTotals(s).total,211000);});
test('linked water joins the worker meal amount once and only the cumulative amount rolls forward',()=>{
  let state=syncBasis(blankWorkbook('2025-11'),[
    {...item,item_name:'소장',process:'P20',execution_labor:5_000_000},
    {...item,item_name:'식대',process:'P20',execution_labor:1_248_000},
  ],'v1');
  const [salary,meal]=state.basis.map(row=>row.id);
  state.workers=[{id:'manager',name:'검증 소장'},{id:'worker',name:'검증 근로자'}];
  state.payroll=[
    {id:'manager-pay',workerId:'manager',process:'P18',rate:5_567_000,days:[1],
      directLabor:{costProcess:'P18',reason:'급여와 식대',posting:'linked',
        ledgerLinks:[{itemId:salary,amount:5_000_000},{itemId:meal,amount:567_000}]}},
    {id:'worker-pay',workerId:'worker',process:'P18',rate:4_170_000,days:[1],
      directLabor:{costProcess:'P18',reason:'식대',posting:'linked',ledgerLinks:[{itemId:meal}]}},
  ];
  state.expenses=[{id:'water',category:'생수',amount:337_000}];
  state=recalculateWorkbook(state,{linkedItems:[salary,meal]});
  assert.equal(ledgerRows(state)[1].currentAmount,4_737_000);
  const change={id:'water',expectedItemId:'',expectedAmount:337_000,itemId:meal};
  const manual=structuredClone(state);
  delete manual.ledger[meal].autoLaborCurrent;
  const manualLinked=recalculateWorkbook(setExpenseLedgerLink(manual,change));
  assert.equal(ledgerRows(manualLinked)[1].currentAmount,4_737_000);
  assert.ok(monthCloseAmounts(manualLinked).laborLinkIssues.some(issue=>issue.includes('노무비와 경비 연결액')));

  state=recalculateWorkbook(setExpenseLedgerLink(state,change));
  assert.ok(Math.abs(ledgerRows(state)[1].currentAmount-5_074_000)<0.000001);
  assert.equal(splitTotals(state).total,10_074_000);
  assert.ok(Math.abs(costPosting(state)[19]-4_737_000)<0.000001);
  assert.equal(costPosting(state)[27],337_000);
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  const next=rollover(state);
  assert.ok(Math.abs(ledgerRows(next)[1].previousAmount-5_074_000)<0.000001);
  assert.equal(ledgerRows(next)[1].currentAmount,0);
  assert.deepEqual(next.expenses,[]);
  const resized=structuredClone(state);
  resized.expenses[0].amount=350_000;
  assert.ok(Math.abs(ledgerRows(recalculateWorkbook(resized))[1].currentAmount-5_087_000)<0.000001);
  const unlinked=recalculateWorkbook(setExpenseLedgerLink(state,{...change,expectedItemId:meal,itemId:''}));
  assert.equal(ledgerRows(unlinked)[1].currentAmount,4_737_000);
  assert.throws(()=>setExpenseLedgerLink(state,change),/경비 내역이 변경되었습니다/);
});
test('multiple expenses can share an item and one expense can be split without changing its payout',()=>{
  const state=syncBasis(blankWorkbook('2025-11'),[
    {...item,item_name:'식대',process:'P20',execution_labor:100_000},
    {...item,item_name:'렌탈',process:'P20',execution_labor:100_000},
  ],'v1');
  const [meal,rental]=state.basis.map(row=>row.id);
  state.workers=[{id:'worker',name:'검증 근로자'}];
  state.payroll=[{id:'worker-pay',workerId:'worker',process:'P18',rate:400_000,days:[1],
    directLabor:{costProcess:'P18',reason:'식대',posting:'linked',ledgerLinks:[{itemId:meal}]}}];
  state.expenses=[{id:'first',category:'생수',amount:1_000_000},{id:'second',category:'렌탈',amount:250_000}];
  const first={id:'first',expected:[],expectedAmount:1_000_000,links:[{itemId:meal,amount:300_000},{itemId:rental,amount:700_000}]};
  const second={id:'second',expected:[],expectedAmount:250_000,links:[{itemId:rental,amount:250_000}]};
  assert.throws(()=>setExpenseLedgerLinks(state,[first,{...second,links:[{itemId:rental,amount:249_999}]}]),/일치해야 합니다/);
  assert.equal(state.expenses[0].ledgerLinks,undefined);
  const linked=recalculateWorkbook(setExpenseLedgerLinks(state,[first,second]));
  assert.deepEqual(ledgerRows(linked).map(row=>row.currentAmount),[700_000,950_000]);
  assert.equal(splitTotals(linked).total,1_650_000);
  assert.equal(costPosting(linked)[19],400_000);
  assert.deepEqual(validateWorkbook(linked,{closing:true}),[]);
  const split=workbookView(linked,'split').rows;
  assert.equal(split.find(row=>row.id==='worker-pay')._ledgerStatus,'연결됨');
  assert.equal(split.find(row=>row.id==='expenses:first')._ledgerStatus,'연결됨');
  const changed=structuredClone(linked);
  changed.expenses[0].amount+=10_000;
  assert.equal(workbookView(changed,'split').rows.find(row=>row.id==='expenses:first')._ledgerStatus,'배분 확인');
  assert.ok(validateWorkbook(changed,{closing:true}).some(issue=>issue.includes('품목별 배분액의 합계')));
  assert.deepEqual(ledgerRows(rollover(linked)).map(row=>[row.previousAmount,row.currentAmount]),[[700_000,0],[950_000,0]]);
});
test('an explicit external expense picks one unbudgeted item even if it has no unit rate',()=>{
  let state=syncBasis(blankWorkbook('2025-11'),[
    {...item,item_name:'숙소',process:'P20',execution_quantity:0,execution_labor:0},
    {...item,item_name:'숙소 2',process:'P20',execution_quantity:0,execution_labor:0},
  ],'v1');
  const [first,second]=state.basis.map(row=>row.id);
  state.expenses=[{id:'room',category:'숙소',amount:1_700_000}];
  state=recalculateWorkbook(setExpenseLedgerLink(state,{id:'room',expectedItemId:'',expectedAmount:1_700_000,itemId:second}));
  assert.deepEqual(ledgerRows(state).map(row=>row.currentAmount),[0,1_700_000]);
  const {outsideEntries}=monthCloseAmounts(state);
  assert.equal(outsideEntries.has(first),false);
  assert.deepEqual(outsideEntries.get(second),{id:second,quantity:0,amount:1_700_000});
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  assert.equal(ledgerRows(rollover(state))[1].outsidePreviousAmount,1_700_000);
});
test('unlisted lifting labor posts once to P19 and retains a P02 reference across month close',()=>{
  const state=example();
  const assignment={costProcess:'P19',relatedProcess:'P02',reason:'당사 사유로 단열 양중 지원',posting:'outside'};
  state.payroll.push({id:'lifting',workerId:'w1',process:'단열 양중 지원',rate:100000,days:[1],directLabor:assignment});
  state.split.lifting={lodging:10000};
  const entries=directLaborRecords(state);
  assert.deepEqual(entries,[{month:'2026-02',payrollId:'lifting',sheetRow:7,costProcess:'P19',relatedProcess:'P02',
    reason:assignment.reason,amount:90000,outsideAmount:90000,linkedItems:[]}]);
  assert.equal(processRows(state).find(row=>row.code==='P19').spent,90000);
  assert.equal(processRows(state).find(row=>row.code==='P02').spent,0);
  assert.equal(monthCloseAmounts(state).directLaborAmount,90000);
  assert.equal(workbookView(state,'process').rows.at(-1).spent,290000);
  assert.equal(costPosting(state)[18],290000);
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  const next=rollover(state);
  assert.deepEqual(directLaborRecords(next),entries);
  assert.deepEqual(next.payroll,[]);
  assert.equal(monthCloseAmounts(next).directLaborAmount,0);
  assert.equal(processRows(next).find(row=>row.code==='P19').spent,90000);
  assert.equal(next.costs['2026-02'][18],290000);
  next.payroll.push({id:'direct-next',workerId:'w1',process:'직영',rate:100000,days:[1],
    directLabor:{costProcess:'P18',reason:'현장 공통 직영',posting:'outside'}});
  assert.deepEqual(validateWorkbook(next,{closing:true}),[]);
  const later=rollover(next);
  assert.equal(processRows(later).find(row=>row.code==='P19').spent,90000);
  assert.equal(processRows(later).find(row=>row.code==='P18').spent,100000);
  const report=createLaborWorkbook(state,'검증 현장');
  assert.equal(report.getWorksheet('계약 외 노무비').getCell('C5').value,'P02');
  const deductionAddress=report.getWorksheet('2.일용노무비명세서').getColumn('settlementAdjustment').letter+'6';
  assert.equal(report.getWorksheet('계약 외 노무비').getCell('E5').formula,"'3.노임분할표'!N6-'2.일용노무비명세서'!"+deductionAddress);
  const liftedRow=processRows(state).findIndex(row=>row.code==='P19')+5;
  assert.equal(report.getWorksheet('4.공종별집계표').getCell('E'+liftedRow).result,90000);
  state.ledger[state.basis[0].id].current+=1;
  assert.ok(validateWorkbook(state,{closing:true}).some(issue=>issue.includes('지급합계와 일치하지 않습니다')));
  state.payroll[1].directLabor={...assignment,reason:''};
  assert.ok(validateWorkbook(state).includes('노무 원가 지정 사유를 입력하세요.'));
});
test('labor can link before ledger entry and stays under the ledger trade after posting and rollover',()=>{
  const state=example();
  const itemId=state.basis[0].id;
  state.basis[0].execution_quantity=5;
  state.payroll[0].directLabor={costProcess:'P18',relatedProcess:'P01',reason:'시험',posting:'linked',ledgerLinks:[{itemId,amount:null}]};
  delete state.ledger[itemId];
  assert.deepEqual(validateWorkbook(state),[]);
  assert.ok(validateWorkbook(state,{closing:true}).some(issue=>issue.includes('연결 노무비가 금회 기성을 초과')));
  state.ledger[itemId]={current:10};
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  assert.equal(monthCloseAmounts(state).directLaborAmount,0);
  assert.equal(processRows(state).find(row=>row.code==='P01').spent,200000);
  assert.equal(processRows(state).find(row=>row.code==='P18').spent,0);
  assert.equal(createLaborWorkbook(state,'연결 검증').getWorksheet('연동기준').getCell('E5').result,200000);
  const next=rollover(state);
  assert.equal(next.ledger[itemId].previous,10);
  assert.equal(processRows(next).find(row=>row.code==='P18').spent,0);
  assert.equal(processRows(next).find(row=>row.code==='P01').spent,200000);
  assert.equal(workbookView(next,'process').rows.at(-1).laborPaymentAmount,0);
});

test('closing validates explicit outside remainders and pays shared links exactly once',()=>{
  const state=example(), itemId=state.basis[0].id;
  state.payroll[0].rate=150000;
  state.payroll[0].directLabor={costProcess:'P18',reason:'시험',posting:'linked',ledgerLinks:[{itemId,amount:120000}],outsideRemainder:true};
  state.payroll.push({id:'second',workerId:'w1',rate:80000,days:[1],
    directLabor:{costProcess:'P19',reason:'시험',posting:'linked',ledgerLinks:[{itemId,amount:null}]}});
  assert.equal(monthCloseAmounts(state).directLaborAmount,30000);
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  assert.equal(processRows(state).find(row=>row.code==='P01').spent,200000);
  assert.equal(processRows(state).find(row=>row.code==='P18').spent,30000);
  assert.equal(processRows(state).find(row=>row.code==='P19').spent,0);
  state.payroll[0].directLabor.outsideRemainder=false;
  assert.ok(validateWorkbook(state,{closing:true}).some(issue=>issue.includes('합계가 지급액과 일치')));
  state.payroll[0].directLabor={costProcess:'P18',reason:'미확인'};
  assert.ok(validateWorkbook(state,{closing:true}).some(issue=>issue.includes('내역서 연결 또는 별도 집행')));
});

test('monthly trade totals use ledger trades, separate remaining costs, and never add construction detail twice',()=>{
  const state=syncBasis(blankWorkbook('2025-08'),[
    {...item,item_name:'먹매김',process:'P01'},
    {...item,item_name:'실행 기타',process:'P20',contract_quantity:0},
    {...item,item_name:'숙소',process:'P20',contract_quantity:0,execution_quantity:0},
  ],'test');
  const [marking,other,lodging]=state.basis.map(row=>row.id);
  state.ledger={[marking]:{previous:5,current:10},[other]:{current:4}};
  state.workers=[{id:'w1',name:'검증 근로자'}];
  state.payroll=[
    {id:'p1',workerId:'w1',rate:210000,days:[1],directLabor:{
      costProcess:'P18',relatedProcess:'P01',reason:'품목별 배분',posting:'linked',outsideRemainder:true,
      ledgerLinks:[{itemId:marking,amount:130000},{itemId:other,amount:60000}],
    }},
    {id:'p2',workerId:'w1',rate:90000,days:[1]},
  ];
  state.expenses=[{id:'exp',category:'숙소',amount:50000}];
  state.payments=[{id:'construction-payment',name:'먹매김팀',process:'P01',amount:70000}];
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  const summary=monthCloseAmounts(state);
  const archived=structuredClone(state);
  archived.monthClose={directLaborEntries:summary.directEntries,directLaborAmount:summary.directLaborAmount};
  archived.ledger[lodging]={current:2.5,outsideCurrentAmount:50000};
  for(const document of [state,archived]){
    const view=workbookView(document,'process');
    const byCode=new Map(view.rows.map(row=>[row.code,row]));
    assert.deepEqual(['P01','P20','P18','계약 외'].map(code=>byCode.get(code).laborPaymentAmount),[200000,80000,20000,50000]);
    assert.equal(byCode.get('P01').spent,300000);
    assert.equal(byCode.get('P20').spent,80000);
    assert.equal(byCode.get('P01').currentDetails[0].linkedAmount,130000);
    assert.equal(byCode.get('P20').currentDetails[0].linkedAmount,60000);
    assert.deepEqual(byCode.get('P20').currentDetails[0].links,[{payrollId:'p1',costProcess:'P18',relatedProcess:'P01',reason:'품목별 배분',amount:60000}]);
    assert.equal(view.rows.at(-1).constructionPaymentAmount,70000);
    assert.equal(view.rows.at(-1).laborPaymentAmount,splitTotals(state).total);
    assert.equal(view.rows.at(-1).spent,450000);
    assert.equal(byCode.get('P01').paymentGap,130000);
    assert.equal(view.rows.at(-1).paymentGap,280000);
    const markingGap=laborPaymentGapDetails(view.rows,'P01');
    assert.equal(markingGap.amount,130000);
    assert.deepEqual(markingGap.directLinks.map(({link})=>link.amount),[130000,60000]);
    assert.deepEqual(markingGap.otherTradeLinks.map(({item,link})=>[item.label,link.amount]),[['실행 기타',60000]]);
    assert.deepEqual(markingGap.outsideExpenses,[]);
    const landing=laborPaymentGapDetails(view.rows,'P20');
    assert.deepEqual(landing.directLinks,[]);
    assert.equal(landing.otherTradeLinks[0].link.relatedProcess,'P01');
    const totalGap=laborPaymentGapDetails(view.rows);
    assert.equal(totalGap.otherTradeLinks.length,1);
    assert.deepEqual(totalGap.outsideExpenses.map(({label,amount})=>[label,amount]),[['숙소',50000]]);
    assert.equal(laborPaymentGapDetails(view.rows,'계약 외').amount,50000);
    const sheet=createLaborWorkbook(document,'검증 현장').getWorksheet('4.공종별집계표');
    const markingRow=view.rows.indexOf(byCode.get('P01'))+5;
    assert.equal(sheet.getCell('K'+markingRow).result,200000);
    assert.match(sheet.getCell('K'+markingRow).formula,/'연동기준'!\$F\$5:/);
    assert.equal(sheet.lastRow.getCell('K').result,350000);
    assert.equal(sheet.lastRow.getCell('L').result,70000);
    assert.equal(sheet.getCell('M4').value,'집행·지급 차액');
    assert.equal(sheet.getCell('M'+markingRow).formula,`K${markingRow}-L${markingRow}`);
    assert.equal(sheet.getCell('M'+markingRow).result,130000);
    assert.equal(sheet.lastRow.getCell('M').result,280000);
  }
  const next=rollover(state);
  assert.deepEqual(laborPaymentGapDetails(workbookView(next,'process').rows),{
    ledgerTotal:0,constructionTotal:0,amount:0,directLinks:[],otherTradeLinks:[],outsideExpenses:[],
  });
  assert.equal(workbookView(next,'process').rows.at(-1).laborPaymentAmount,0);
  assert.equal(workbookView(next,'process').rows.at(-1).spent,450000);
});

test('formulas referencing the gap resolve both current ledger and construction payment values',()=>{
  const state=example();
  const id=state.basis[0].id;
  state.payments=[{id:'pay',process:'P01',name:'검증팀',amount:0}];
  patchWorkbookCells(state,'payroll',[{id:'p1',key:'rate',value:"='공종별집계표'!M8"}]);
  patchWorkbookCells(state,'payments',[{id:'pay',key:'amount',value:'=40000+30000'}]);
  patchWorkbookCells(state,'ledger',[{id,key:'current',value:'=4+3'}]);
  assert.equal(workbookView(state,'process').rows[0].paymentGap,70000);
  assert.equal(state.payroll[0].rate,70000);
});

test('gap details keep compound item membership and independent lifting costs',()=>{
  const rows=[
    {code:'P02+P03',label:'복합',laborPaymentAmount:120,constructionPaymentAmount:0,currentDetails:[
      {id:'inside',label:'복합 품목',links:[{payrollId:'r1',costProcess:'P18',relatedProcess:'P02',amount:70}]},
    ]},
    {code:'P20',label:'기타',laborPaymentAmount:30,constructionPaymentAmount:0,currentDetails:[
      {id:'cross',label:'양중 연결',links:[{payrollId:'r2',costProcess:'P19',relatedProcess:'P02',amount:30}]},
    ]},
    {code:'P02',label:'단열재 붙이기',laborPaymentAmount:0,constructionPaymentAmount:100,currentDetails:[]},
  ];
  const gap=laborPaymentGapDetails(rows,'P02');
  assert.equal(gap.amount,-100);
  assert.deepEqual(gap.directLinks.map(({item})=>item.id),['inside']);
  assert.deepEqual(gap.otherTradeLinks.map(({item})=>item.id),['cross']);
  assert.deepEqual(laborPaymentGapDetails(rows,'P02+P03').otherTradeLinks,[]);
});

test('composite items close and report execution once regardless of legacy allocations or code order',()=>{
  const composite={...item,composition:'복합',process:'',process_a:'P01',process_b:'P02'};
  const additional={...composite,item_name:'추가 복합공사',process_a:'P02',process_b:'P01',
    contract_quantity:4,contract_labor:50000,execution_quantity:4,execution_labor:25000};
  const state=syncBasis(example(),[composite,additional],'v2');
  state.ledger[state.basis[1].id]={current:2};
  state.allocations[state.basis[0].id]={P01:5000};
  state.payroll[0].rate=250000;
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  const rows=processRows(state);
  assert.equal(rows[0].spent,0);
  assert.equal(rows[1].spent,0);
  const groups=rows.filter(row=>row.code.includes('+'));
  assert.equal(groups.length,1);
  const [{currentDetails,...group}]=groups;
  assert.equal(currentDetails.length,2);
  assert.deepEqual(group,{code:'P01+P02',label:'먹매김 + 단열재 붙이기',
    contract:500000,budget:300000,spent:250000,currentAmount:250000,difference:200000,remaining:50000,
    actualDifference:250000,ratio:5/6,status:'집행중'});
  const exported=createLaborWorkbook(state,'검증 현장');
  const report=exported.getWorksheet('4.공종별집계표');
  const groupRow=rows.indexOf(groups[0])+5;
  assert.equal(report.getCell('A'+groupRow).value,'P01+P02');
  assert.equal(report.getCell('E'+groupRow).value.result,250000);
  assert.equal(report.getCell('G'+groupRow).value.result,50000);
  assert.equal(report.getCell('J'+groupRow).value.formula,`C${groupRow}-E${groupRow}`);
  assert.equal(report.getCell('J'+groupRow).value.result,250000);
  assert.equal(exported.getWorksheet('복합공종 배분'),undefined);
  state.payroll[0].rate=249999;
  assert.ok(validateWorkbook(state,{closing:true}).some(issue=>issue.includes('일치하지 않습니다')));
});
test('pay calculation honors exclusive input and truncation unit',()=>{assert.deepEqual(paymentResult({quantity:3.333,rate:1000,cut:100,extra:10,deduction:5}).net,3305);assert.equal(paymentResult({amount:10000,rate:2000}).settled,5);assert.equal(paymentResult({amount:0}).net,0);assert.throws(()=>paymentResult({quantity:1,amount:100,rate:100}),/하나만/);assert.throws(()=>paymentResult({quantity:1,cut:7}),/절사단위/);});
test('month close starts new payroll with a blank roster and retains workers and construction history',()=>{
  const state=example();
  state.units=[{id:'u1',building:'101',unit:'101',quantities:{P01:50},status:{P01:2},teams:{}}];
  assert.deepEqual(constructionSummary(state,'P01'),{total:50,previous:0,current:50,remaining:0});
  const next=rollover(state);
  assert.equal(next.month,'2026-03');
  assert.deepEqual(next.payroll,[]);
  assert.equal(next.workers[0].id,'w1');
  assert.equal(next.workers[0].lastMonth,'2026-02');
  assert.equal(next.units[0].status.P01,1);
  assert.equal(next.ledger[state.basis[0].id].previous,10);
  assert.equal(state.units[0].status.P01,2);
  assert.equal(state.payroll[0].days[0],1);
  assert.equal(next.costs['2026-02'][18],200000);
});
test('loading a legacy next-month roster removes untouched copies and keeps current-month input',()=>{
  const prior=example();
  const ids=['copied','attendance','rate-change','classification','note','split','formula'];
  prior.payroll=ids.map(id=>({...prior.payroll[0],id}));
  prior.formats={'payroll:copied:process':{fontSize:9}};
  const current={...blankWorkbook('2026-03'),workers:prior.workers,formats:{...prior.formats,'payroll:note:process':{note:'이번 달 메모'}},
    payroll:prior.payroll.map(row=>({...row,days:[]}))};
  current.payroll[1].days=[0];
  current.payroll[2].rate=210000;
  current.payroll[3].directLabor={costProcess:'P19',relatedProcess:'P02',reason:'이번 달 작업'};
  current.payroll.push({...current.payroll[0],id:'new'});
  current.split.split={meal:0};
  current.cellFormulas={month:current.month,entries:[{sheet:'payroll',row:'formula',key:'rate',expression:'=100000*2'}]};
  const cleaned=removeUntouchedPayrollCarryover(current,prior);
  assert.deepEqual(cleaned.payroll.map(row=>row.id),[...ids.slice(1),'new']);
  assert.equal(cleaned.workers,prior.workers);
  assert.deepEqual(prior.payroll[0].days,[1]);
  assert.equal(current.payroll[0].id,'copied');
  assert.equal(removeUntouchedPayrollCarryover(cleaned,prior),cleaned);
});
test('closing blocks mismatched totals and impossible dates; failed close leaves input intact',()=>{const s=example();s.ledger[s.basis[0].id].current=9;const original=JSON.stringify(s);assert.throws(()=>rollover(s),/일치/);assert.equal(JSON.stringify(s),original);s.payroll[0].days[30]=1;assert.ok(validateWorkbook(s).some(e=>e.includes('없는 날짜')));});
test('cost rows reconcile monthly posting and carry prior costs once',()=>{const s=example();s.costs={'2026-01':{18:100,5:200},'2026-02':{5:300000}};const rows=costRows(s,['2026-01','2026-02']);assert.equal(rows.find(r=>r.id===18).total,200100);assert.equal(rows.find(r=>r.id===46)['2026-02'],200000);assert.equal(rows.find(r=>r.id===49).total,100100);assert.equal(costPosting(s)[18],200000);});

test('unbudgeted lodging posts separately and carries quantity and amount into the next month',()=>{
  const lodging={...item,item_name:'숙소（2）',unit:'개월',contract_quantity:0,execution_quantity:0,execution_labor:1600000};
  const forklift={...item,item_name:'지게차',unit:'회',execution_quantity:21,execution_labor:2000000};
  const state=syncBasis(example(),[item,lodging,forklift],'v2');
  const [,lodgingId,forkliftId]=state.basis.map(row=>row.id);
  state.ledger[lodgingId]={current:0.6375};
  state.ledger[forkliftId]={current:0.105};
  state.expenses=[{category:'숙소(1)',amount:600000},{category:'숙소 2',amount:420000},{category:'지게차',amount:210000}];
  const summary=monthCloseAmounts(state);
  assert.equal(summary.contractAmount,410000);
  assert.equal(summary.outsideAmount,1020000);
  assert.deepEqual([...summary.outsideEntries.keys()],[lodgingId]);
  assert.equal(processRows(state)[0].spent,410000);
  assert.equal(processRows(state).find(row=>row.code==='계약 외').spent,1020000);
  assert.equal(processRows(state).reduce((total,row)=>total+row.spent,0),1430000);
  const processView=workbookView(state,'process');
  const [outside,subtotal]=processView.rows.slice(-2);
  assert.equal(outside.code,'계약 외');
  for(const key of ['contract','budget','difference']){
    const column=processView.columns.find(column=>column.key===key);
    assert.equal(formatCell(outside[key],column.defaultFormat,true),'−');
  }
  assert.equal(subtotal.label,'소계');
  assert.equal(subtotal.spent,1430000);
  const processSheet=createLaborWorkbook(state,'검증 현장').getWorksheet('4.공종별집계표');
  const subtotalRow=processSheet.lastRow;
  const outsideRow=processSheet.getRow(subtotalRow.number-1);
  assert.equal(outsideRow.getCell('C').numFmt,'#,##0;[Red]-#,##0;"-"');
  assert.equal(outsideRow.getCell('G').result,-1020000);
  assert.equal(processSheet.conditionalFormattings[0].ref,`C5:M${subtotalRow.number}`);
  assert.equal(processSheet.conditionalFormattings[0].rules[0].operator,'lessThan');
  assert.equal(subtotalRow.getCell('E').result,1430000);
  assert.equal(subtotalRow.getCell('E').formula,`SUM(E5:E${subtotalRow.number-1})`);
  assert.equal(subtotalRow.getCell('E').font.size,9);
  assert.equal(subtotalRow.getCell('E').font.bold,true);
  assert.equal(subtotalRow.getCell('E').fill.fgColor.argb,'FFFFF2CC');
  assert.equal(subtotalRow.getCell('I').alignment.horizontal,'right');
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  delete state.ledger[lodgingId];
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  state.ledger[lodgingId]={current:0.6375};
  const next=rollover(state);
  assert.deepEqual(next.ledger[lodgingId],{previous:0.6375,previousAmount:1020000,current:'',
    outsidePreviousQuantity:0.6375,outsidePreviousAmount:1020000});
  assert.equal(next.ledger[forkliftId].previous,0.105);
  assert.equal(next.costs[state.month][26],1020000);
  assert.deepEqual(next.expenses,[]);
  next.ledger[forkliftId].current=0.05;
  next.expenses=[{category:'지게차',amount:100000}];
  assert.deepEqual(validateWorkbook(next,{closing:true}),[]);
  next.expenses.push({category:'숙소',amount:800000});
  assert.deepEqual(validateWorkbook(next,{closing:true}),[]);
  assert.equal(rollover(next).ledger[lodgingId].previous,1.1375);
  state.expenses[0].amount=610000;
  assert.ok(monthCloseQuantityOverrun(ledgerRows(state)[1],monthCloseAmounts(state).outsideEntries));
  state.expenses[0].amount=600000;
  state.basis[1].contract_quantity=1;
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  state.basis[1].execution_quantity=0.5;
  assert.ok(monthCloseQuantityOverrun(ledgerRows(state)[1],monthCloseAmounts(state).outsideEntries));
});

test('one outside-expense row can record actual quantity and payment even without an execution price',()=>{
  const lodging={...item,item_name:'숙소',unit:'개월',execution_quantity:1,execution_labor:0,execution_amount:0};
  const state=syncBasis(blankWorkbook('2025-07'),[lodging],'v1');
  const [row]=state.basis;
  state.ledger[row.id]={current:0.75};
  state.expenses=[{category:'숙소',amount:200000}];
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  const carried=rollover(state);
  const [result]=ledgerRows(carried);
  assert.equal(result.previous,0.75);
  assert.equal(result.previousAmount,200000);
  assert.equal(result.cumulativeAmount,200000);
  assert.equal(processRows(carried)[0].spent,0);
});

test('initial classification uses confirmed matches and known item families while preserving locations and overrides',()=>{
  const known={item_name:'품목 X',specification:'규격 1',unit:'M2',location:'L04',composition:'복합',process_a:'P02',process_b:'P03',processStandardVersion:PROCESS_STANDARD_VERSION};
  const manual={item_name:'먹메김',composition:'단독',process:'P20',location:'L02'};
  const input=[{...known,location:'',composition:'',process_a:'',process_b:''},
    {item_name:'경량벽체칸막이',specification:'석고 12.5',location:'L01'},
    {item_name:'단열재 붙이기',location:'L03'},{item_name:'판재',specification:'가공'},manual];
  const result=classifyStatementRows(input,[known]);
  assert.deepEqual(result.map(row=>[row.composition,row.process,row.process_a,row.process_b,row.location]),[
    ['복합','','P02','P03','L04'],['단독','P05','','','L01'],['단독','P02','','','L03'],
    [undefined,undefined,undefined,undefined,undefined],['단독','P20',undefined,undefined,'L02'],
  ]);
  assert.equal(result[4],manual);
  const conflict=classifyStatementRows([input[0]],[known,{...known,location:'L03',composition:'단독',process:'P08',process_a:'',process_b:''}]);
  assert.equal(conflict[0],input[0]);
});

test('location inference uses explicit standard labels or a unique verified item match',()=>{
  const standard={...item,location:'L04',processStandardVersion:PROCESS_STANDARD_VERSION};
  const blank={...standard,location:''};
  const [confirmed,ambiguous,fresh,conflictingHints,changed,invalid]=classifyStatementRows([
    blank,{...blank,specification:'달라진 규격'},
    {...blank,item_name:'단열재 붙이기',specification:'PF보드 <지하주차장>'},
    {...blank,item_name:'[공용부] 경량벽체',specification:'PF보드 <지하주차장>'},
    {...standard,location:'L05'},
    {...standard,location:'외부 별관'},
  ],[standard]);
  assert.equal(confirmed.location,'L04');
  assert.equal(ambiguous.location,'');
  assert.equal(fresh.location,'L03');
  assert.equal(conflictingHints.location,'');
  assert.equal(changed.location,'L05');
  assert.equal(invalid.location,'외부 별관');
  assert.deepEqual(standardIssues(ambiguous,{complete:true}).map(issue=>issue.key),['location']);
  assert.deepEqual(standardIssues(changed,{complete:true}),[]);
});

test('standalone insulation, gypsum, laminated gypsum and lightweight walls use distinct company codes',()=>{
  const classified=classifyStatementRows([
    {item_name:'단열재 붙이기',specification:'90T 경질우레탄'},
    {item_name:'석고보드 붙이기',specification:'석고 12.5T'},
    {item_name:'합지판 붙이기',specification:'GB9.5T · 경질우레탄'},
    {item_name:'경량벽체칸막이',specification:'100T · 석고 12.5T'},
  ]);
  assert.deepEqual(classified.map(row=>[row.composition,row.process]),[
    ['단독','P02'],['단독','P03'],['단독','P04'],['단독','P05'],
  ]);
  const work={item_name:'합지판 붙이기',specification:'GB9.5T · 경질우레탄'};
  const previous={...work,composition:'단독',process:'P20',processStandardVersion:PROCESS_STANDARD_VERSION};
  assert.equal(classifyStatementRows([work],[previous])[0].process,'P04');
  assert.equal(classifyStatementRows([previous])[0],previous);
  const newer={item_name:'별도 복합 작업',composition:'복합',process_a:'P04',process_b:'P05',processStandardVersion:PROCESS_STANDARD_VERSION};
  assert.equal(upgradeStatementProcessRow(newer),newer);
});

test('legacy process standards upgrade without renaming ledger identities or losing payment links',()=>{
  const old=['합지공사','경량벽체칸막이'].map((name,index)=>({...item,item_name:name,composition:'복합',process:'',
    process_a:index?'P04':'P02',process_b:index?'P05':'P03'}));
  const state=syncBasis(blankWorkbook('2025-07'),old,'old');
  delete state.processStandardVersion;
  const [laminate,wall]=state.basis;
  state.ledger[laminate.id]={previous:3,previousAmount:60000,current:1};
  const key=constructionAssignmentKey({building:'101',unit:'201'},'합지');
  state.teams=[{id:'laminate',process:'P03'},{id:'gypsum',process:'P03'},{id:'wall',process:'P04'}];
  state.constructionTeams={[key]:'laminate'};
  state.payments=[{id:'pay',team:'laminate',process:'P03',sourceUnits:[key]}];
  const upgraded=upgradeWorkbookProcessStandard(state);
  assert.deepEqual(upgraded.basis.map(row=>[row.id,row.composition,row.process]),[[laminate.id,'단독','P04'],[wall.id,'단독','P05']]);
  assert.equal(upgraded.ledger[laminate.id].previousAmount,60000);
  assert.deepEqual(upgraded.teams.map(team=>team.process),['P04','P03','P05']);
  assert.deepEqual(upgraded.payments[0].sourceUnits,[key]);
  assert.equal(upgraded.payments[0].process,constructionPaymentProcess('합지'));
  assert.equal(upgradeWorkbookProcessStandard(upgraded),upgraded);
});

test('changing composition keeps the first process and the picker caps composite choices at three',()=>{
  let row=setProcessComposition(item,'복합');
  assert.equal(row.process,'');
  assert.equal(row.process_a,'P01');
  row=toggleCompositeProcess(toggleCompositeProcess(row,'P02'),'P03');
  assert.deepEqual(standardIssues(row,{complete:true}),[]);
  assert.equal(toggleCompositeProcess(row,'P04'),row);
  row=toggleCompositeProcess(row,'P02');
  assert.deepEqual([row.process_a,row.process_b,row.process_c],['P01','P03','']);
  row=setProcessComposition(row,'단독');
  assert.deepEqual([row.process,row.process_a,row.process_b,row.process_c],['P01','','','']);
});
test('draft cost sheet stays open with unclassified expenses while export and month close require classification',()=>{
  const state=example();
  state.expenses=[{category:'지게차',amount:75000},{category:'숙소(1)',amount:50000},{amount:30000},{category:'경비 메모'}];
  const issue=/경비의 분류를/;
  const view=workbookView(state,'cost');
  const current=(sheet,id)=>sheet.rows.find(row=>row.id===id)[state.month];
  assert.equal(view.unclassifiedExpenses,1);
  assert.equal(current(view,25),75000);
  assert.equal(current(view,26),50000);
  assert.equal(current(view,29),125000);
  assert.equal(splitTotals(state).expenses,155000);
  assert.deepEqual(validateWorkbook(state),[]);
  assert.ok(validateWorkbook(state,{closing:true}).some(message=>issue.test(message)));
  assert.throws(()=>createLaborWorkbook(state,'시험현장'),issue);

  state.expenses[2].category='숙소';
  const classified=workbookView(state,'cost');
  assert.equal(classified.unclassifiedExpenses,0);
  assert.equal(current(classified,26),80000);
  assert.equal(costPosting(state)[26],80000);
});
test('numbered lodging and forklift rows keep their labels through save and sum in the screen and report',()=>{
  const state=example();
  state.expenses=[
    {category:'숙소(1)',amount:40000},
    {category:'숙소（2）',amount:80000,lodging:5000},
    {category:'지게차 1',amount:210000},
    {category:'지게차(추가)',amount:90000},
    {category:'숙소(3)'},
  ];
  const saved=serializeExpenseCategories(state);
  assert.deepEqual(saved.expenses.map(row=>row.category),['숙소','숙소','지게차','지게차','숙소']);
  assert.equal(serializeExpenseCategories(saved),saved);
  assert.deepEqual(restoreExpenseCategories(saved),state);
  assert.equal(costPosting(saved)[25],300000);
  assert.equal(costPosting(saved)[26],115000);
  const view=workbookView(state,'cost');
  const format=view.columns.find(column=>column.key===state.month).defaultFormat;
  assert.equal(formatCell(view.rows.find(row=>row.id===28)[state.month],format,true),'−');
  assert.equal(formatCell(-1000,format,true),'-1,000');
  const report=createLaborWorkbook(state,'시험현장').getWorksheet('5.매입매출투입현황');
  assert.equal(report.getCell('E25').result,300000);
  assert.match(report.getCell('E25').formula,/\+/);
  assert.equal(report.getCell('E26').result,115000);
  assert.equal(report.getCell('E28').numFmt,'#,##0;[Red]-#,##0;"-"');
});
test('closed cost months show dashes for missing amounts without filling the underlying cells',()=>{
  const state=blankWorkbook('2025-09');
  state.costs={'2025-08':{18:61820000,28:0}};
  const months=workbookMonths(state),closedCostMonths=new Set(['2025-08']);
  const view=workbookView(state,'cost',months,{closedCostMonths});
  const valueAt=(id,key)=>view.rows.find(row=>row.id===id)[key];
  const textAt=(id,key)=>formatCell(valueAt(id,key),view.columns.find(column=>column.key===key).defaultFormat,true);

  for(const id of [5,6,16,21,23,30,41,43,44]){
    assert.equal(valueAt(id,'2025-08'),'');
    assert.equal(textAt(id,'2025-08'),'−');
  }
  assert.equal(textAt(18,'2025-08'),'61,820,000');
  assert.equal(textAt(28,'2025-08'),'−');
  assert.equal(valueAt(46,'2025-08'),61820000);
  for(const key of ['initial','changed','2025-07','2025-09','2025-10'])assert.equal(textAt(5,key),'');
  assert.deepEqual(state.costs,{'2025-08':{18:61820000,28:0}});
});
test('cost view begins at the first recorded month and preserves saved cell references',()=>{
  const state={...example(),month:'2025-07',costs:{'2025-01':{},'2025-07':{5:300000}}};
  const months=workbookMonths(state);
  const visibleMonths=(workbook,options)=>workbookView(workbook,'cost',workbookMonths(workbook),options)
    .columns.filter(column=>months.includes(column.key)&&!column.hiddenCostMonth).map(column=>column.key);
  assert.deepEqual(visibleMonths(state),months.slice(6));
  assert.equal(costStartMonth({...state,costs:{},month:'2025-08'},['2025-07']), '2025-07');
  assert.equal(visibleMonths({...state,costs:{},month:'2025-08'},{firstCostMonth:'2025-07'})[0],'2025-07');
  assert.equal(visibleMonths({...state,costs:{'2025-05':{21:50000}}})[0],'2025-05');
  assert.equal(sheetCells(state,'cost').addresses.get('K5').key,'2025-07');
  patchWorkbookCells(state,'cost',[{id:21,key:'2025-07',value:'=K5/10'}]);
  assert.equal(state.costs['2025-07'][21],30000);

  const report=createLaborWorkbook(state,'시험현장').getWorksheet('5.매입매출투입현황');
  assert.equal(report.getCell('E4').value,'2025-07');
  assert.match(report.getCell('E21').formula,/!E5/);
  assert.equal(report.getCell('E21').result,30000);
  assert.equal(report.getCell('E4').border.top.color.argb,'FFD32F2F');
  assert.equal(report.getCell('E4').border.top.style,'thick');
  assert.equal(report.getCell('E21').border.left.color.argb,'FFD32F2F');
  assert.equal(report.getCell(report.rowCount,5).border.bottom.color.argb,'FFD32F2F');
  assert.equal(report.properties.outlineLevelRow,1);
  assert.deepEqual(Array.from({length:13},(_,index)=>report.getRow(index+5).outlineLevel),
    [0,1,1,1,1,1,1,1,1,1,1,1,0]);
});
test('cost columns across the year boundary appear one closing month at a time',()=>{
  const december=example();
  december.month='2025-12';
  december.basis[0].execution_quantity=40;
  const initialMonths=['2025-07','2025-08','2025-09','2025-10','2025-11','2025-12'];
  december.costs=Object.fromEntries(initialMonths.slice(0,-1).map(month=>[month,{5:300000,18:20000}]));
  december.costs['2025-12']={5:400000};
  const costView=state=>workbookView(state,'cost',workbookMonths(state));
  const displayedMonths=state=>costView(state).columns
    .filter(column=>/^\d{4}-\d{2}$/.test(column.key)&&!column.hiddenCostMonth).map(column=>column.key);
  assert.deepEqual(displayedMonths(december),initialMonths);

  const january=rollover(december);
  january.costs['2026-03']={};
  assert.equal(january.month,'2026-01');
  assert.deepEqual(displayedMonths(january),[...initialMonths,'2026-01']);
  assert.equal(costView(january).rows.find(row=>row.id===18).total,300000);
  assert.equal(sheetCells(january,'cost').addresses.get('W5').key,'total');
  const report=createLaborWorkbook(january,'시험현장').getWorksheet('5.매입매출투입현황');
  assert.deepEqual(report.getRow(4).values.filter(value=>/^\d{4}-\d{2}$/.test(value)),
    [...initialMonths,'2026-01']);

  january.payroll=structuredClone(december.payroll);
  january.ledger[january.basis[0].id].current=10;
  const february=rollover(january);
  assert.equal(february.month,'2026-02');
  assert.deepEqual(displayedMonths(february),[...initialMonths,'2026-01','2026-02']);
  assert.equal(costView(february).rows.find(row=>row.id===18).total,500000);
});
test('reports display the author and preserve formulas using current or previous sheet labels',()=>{
  const state=example();
  state.author='검증 작성자';
  state.approver='이전 결재자';
  state.costs={'2026-02':{5:200000}};
  patchWorkbookCells(state,'payroll',[
    {id:'p1',key:'day1',value:"=IF('매입매출투입현황'!F5='5.매입매출투입현황'!F5,1,0)"},
  ]);
  assert.equal(state.payroll[0].days[1],1);

  const report=createLaborWorkbook(state,'시험현장');
  for(const sheet of report.worksheets.filter(sheet=>sheet.state==='visible')){
    assert.match(sheet.getCell('A1').value,/작성자 검증 작성자/);
    assert.doesNotMatch(sheet.getCell('A1').value,/결재자/);
  }
  const payroll=report.getWorksheet('2.일용노무비명세서');
  const secondDay=payroll.getCell(5,payroll.getColumn('day1').number);
  assert.equal(secondDay.result,1);
  assert.equal([...secondDay.formula.matchAll(/'5\.매입매출투입현황'!E5/g)].length,2);
});
test('sync never drops entered progress when a source item identity changes',()=>{const s=example();assert.throws(()=>syncBasis(s,[{...item,item_name:'다른 품목'}],'v2'),/기성 입력/);const s2=syncBasis(s,[{...item,execution_labor:25000}],'v2');assert.equal(s2.ledger[s.basis[0].id].current,10);assert.equal(s2.basisVersion,'v2');});
test('sync preserves the ledger and labor links after a unique item location correction',()=>{
  const state=example();
  const id=state.basis[0].id;
  state.payroll[0].directLabor={costProcess:'P18',relatedProcess:'P01',reason:'분류 수정 확인',
    posting:'linked',ledgerLinks:[{itemId:id,amount:200000}]};
  const corrected={...item,location:'L02'};
  const next=syncBasis(state,[corrected],'v2');
  assert.equal(next.basis[0].id,id);
  assert.equal(ledgerRows(next)[0].location,'L02');
  assert.equal(ledgerRows(next)[0].currentAmount,200000);
  assert.equal(directLaborRecords(next)[0].linkedItems[0].itemId,id);
  const withAnotherLocation=syncBasis(next,[item,corrected],'v3');
  assert.ok(withAnotherLocation.basis[0].id!==id);
  assert.deepEqual(ledgerRows(withAnotherLocation).map(row=>row.currentAmount),[0,200000]);
  assert.deepEqual(syncBasis(withAnotherLocation,[item,corrected],'v4').basis,withAnotherLocation.basis);
});
test('all sheets open for a fresh empty month',()=>{const s=blankWorkbook();for(const id of ['ledger','payroll','split','expenses','adjustments','process','allocations','cost','workers','units','specialFloors','teams','payments','construction:P01'])assert.ok(workbookView(s,id).columns.length);});
test('Excel report round trip preserves formulas, totals, numeric and text values',async()=>{const s=example();const workbook=createLaborWorkbook(s,'시험현장');const bytes=await workbook.xlsx.writeBuffer();const read=new ExcelJS.Workbook();await read.xlsx.load(bytes);assert.equal(read.getWorksheet('1.내역서').getCell('P5').result,200000);assert.ok(read.getWorksheet('1.내역서').getCell('P5').formula);assert.equal(read.getWorksheet('3.노임분할표').getCell('I5').result,200000);assert.equal(read.getWorksheet('00.근로자DB').getCell('I5').value,'001-000');assert.equal(read.getWorksheet('5.매입매출투입현황').getCell('E18').result,200000);assert.ok(read.worksheets.every(w=>!/^([A-D]\.|골구도_Setup)/.test(w.name)));});
async function uploadWorkerSheet(workbook){
  const bytes=await workbook.xlsx.writeBuffer();
  return readLaborInput({size:bytes.length,arrayBuffer:async()=>bytes},'workers');
}
test('both labor classifications display in payroll and split exports without replacing the original job on import',async()=>{
  const state=example();
  state.payroll[0].directLabor={costProcess:'P19',relatedProcess:'P02',reason:'단열 양중'};
  state.payroll.push(
    {id:'onsite',workerId:'w1',process:'현장 정리',rate:100000,days:[1],directLabor:{costProcess:'P18',reason:'현장 정리'}},
    {id:'regular',workerId:'w1',process:'기존 직종',rate:100000,days:[1]},
  );
  const exported=createLaborWorkbook(state,'검증 현장');
  const payroll=exported.getWorksheet('2.일용노무비명세서');
  const split=exported.getWorksheet('3.노임분할표');
  assert.deepEqual(payroll.getRow(4).values.slice(1,3),['노무 원가 지정','직종']);
  assert.equal(payroll.getCell('A5').value,'양중(단열재 붙이기)');
  assert.equal(payroll.getCell('B5').value,'양중');
  assert.equal(payroll.getCell('A6').value,'직영');
  assert.equal(payroll.getCell('B6').value,'직영');
  assert.equal(payroll.getCell('B7').value,'기존 직종');
  assert.equal(payroll.getCell('A7').text,'');
  assert.equal(split.getCell('A5').result,'양중(단열재 붙이기)');
  assert.equal(split.getCell('A6').result,'현장 정리');
  const savedJobColumn=payroll.getRow(4).values.indexOf('원본 직종');
  assert.equal(payroll.getColumn(savedJobColumn).hidden,true);
  assert.equal(payroll.getCell(5,savedJobColumn).value,'먹매김');
  assert.match(split.getCell('A6').formula,new RegExp(payroll.getColumn(savedJobColumn).letter+'6'));
  assert.equal(payroll.getCell('A2').fill.fgColor.argb,'FFE5E7EB');
  assert.equal(payroll.getCell('A2').border.bottom.style,'thin');
  const workers=await uploadWorkerSheet(exported);
  assert.deepEqual(workers.map(row=>row.job),['먹매김','현장 정리','기존 직종']);
  assert.equal(state.payroll[0].process,'P01');

  const legacy=new ExcelJS.Workbook().addWorksheet('2.일용노무비명세서');
  for(const row of [4,5]){
    const [job,name,...values]=payroll.getRow(row).values.slice(2);
    legacy.getRow(row).values=[name,job,...values];
  }
  const originalJobColumn=legacy.getRow(4).cellCount+2;
  legacy.getCell(4,originalJobColumn).value='원본 직종';
  legacy.getCell(5,originalJobColumn).value='먹매김';
  legacy.getCell('B5').value='원가 양중\n관련 단열재 붙이기';
  assert.equal((await uploadWorkerSheet(legacy.workbook))[0].job,'먹매김');

  const twoColumns=new ExcelJS.Workbook().addWorksheet('2.일용노무비명세서');
  for(const [row,classification] of [[4,['원가','관련']],[5,['양중','단열재 붙이기']]]){
    const [job,name,...values]=payroll.getRow(row).values.slice(2);
    twoColumns.getRow(row).values=[...classification,name,row===5?'먹매김':job,...values];
  }
  assert.equal((await uploadWorkerSheet(twoColumns.workbook))[0].job,'먹매김');
});
test('worker registration downloads the payroll A:H layout and imports both rows of each worker',async()=>{
  const workbook=createLaborInput('workers');
  const sheet=workbook.getWorksheet('근로자');
  assert.equal(sheet.getCell('B3').value,'직 종');
  assert.equal(sheet.getCell('F3').value,'인적사항');
  assert.equal(sheet.getCell('H3').master.address,'F3');
  assert.equal(sheet.getCell('E4').value,'연락처');
  for(const column of ['A','B','F','H'])assert.equal(sheet.getCell(column+'6').master.address,column+'5');
  assert.equal(sheet.getCell('C6').isMerged,false);
  assert.equal(sheet.getCell('E5').numFmt,'@');
  assert.equal(sheet.getCell('H5').numFmt,'@');
  assert.deepEqual(await uploadWorkerSheet(workbook),[]);
  sheet.getRow(5).values=[1,'직영','시험근로자','외국인','001231-5123456','시험은행','시험예금주','001-000'];
  sheet.getCell('C6').value='TEST WORKER';
  sheet.getCell('D6').value='F-5';
  sheet.getCell('E6').value='010.0000.0001';
  sheet.getCell('G6').value='TEST HOLDER';
  sheet.getCell('C9').value='추가 시험근로자';
  sheet.getCell('H9').value=42;
  sheet.getCell('H9').numFmt='000"-"000';
  const rows=await uploadWorkerSheet(workbook);
  assert.equal(rows.length,2);
  const {id,...first}=rows[0];
  assert.ok(id);
  assert.deepEqual(first,{job:'직영',name:'시험근로자',english:'TEST WORKER',nationality:'외국인',visa:'F-5',
    residentId:'001231-5123456',phone:'010.0000.0001',bank:'시험은행',holder:'시험예금주',holderEnglish:'TEST HOLDER',account:'001-000'});
  assert.equal(rows[1].account,'000-042');
  const existing=[{id:'registered',residentId:'0012315123456',note:'기존 메모'}];
  const review=reviewWorkerImport(existing,[...rows,{...rows[0],id:'same-worker-other-trade',job:'양중'}]);
  const workers=applyWorkerImport(existing,review,new Map([['registered',{job:'양중'}]]));
  assert.equal(workers.length,2);
  assert.equal(workers[0].id,'registered');
  assert.equal(workers[0].note,'기존 메모');
  assert.equal(workers[0].job,'양중');
});
test('worker upload accepts a paired statement without sequence and the previous flat registration file',async()=>{
  const paired=new ExcelJS.Workbook(),statement=paired.addWorksheet('7월 일용노무비');
  statement.getRow(3).values=['직 종','성 명','내·외국인','주민등록번호','인적사항'];
  statement.getRow(4).values=[null,null,null,'연락처','은행명','예금주','계좌번호'];
  statement.getRow(5).values=['양중','시험근로자','내국인','001231-1123456','시험은행','시험예금주','000-001'];
  statement.mergeCells('B5:B6');
  statement.mergeCells('B7:G8');
  statement.getCell('B7').value='소 계';
  const rows=await uploadWorkerSheet(paired);
  assert.equal(rows.length,1);
  assert.equal(rows[0].job,'양중');
  assert.equal(rows[0].english,undefined);
  assert.equal(rows[0].account,'000-001');

  const flat=new ExcelJS.Workbook(),sheet=flat.addWorksheet('근로자');
  sheet.getRow(4).values=WORKER_COLUMNS.map(column=>column.label);
  sheet.getCell('A5').value='이전 양식 근로자';
  sheet.getCell('I5').value='001-000';
  assert.equal((await uploadWorkerSheet(flat))[0].account,'001-000');
  sheet.getCell('A4').value='다른 양식';
  await assert.rejects(()=>uploadWorkerSheet(flat),/열 이름/);
});
test('imports only worker details from all visible paired statements in an existing workbook',async()=>{
  const workbook=createLaborInput('workers');
  const july=workbook.getWorksheet('근로자');
  july.name='7월 일용노무비명세서';
  workbook.addWorksheet('근로자').getCell('A4').value='직접 관리한 참고표';
  const august=workbook.addWorksheet('8월 일용노무비명세서');
  august.getRow(3).values=['직종','성명','내외국인','주민등록번호','인적사항'];
  august.getRow(4).values=[null,null,null,'연락처','은행명','예금주','계좌번호'];
  july.getRow(5).values=[1,'직영','시험근로자','외국인','001231-5123456','시험은행','시험근로자','000-012'];
  july.getCell('C6').value='TEST WORKER';
  july.getCell('D6').value='F-5';
  july.getCell('E6').value='010-0000-0012';
  july.getCell('I5').value={formula:'1/0',result:{error:'#DIV/0!'}};
  july.mergeCells('I5:I6');
  july.getCell('H5').value={formula:'12',result:12};
  july.getCell('H5').numFmt='000"-"000';
  august.getRow(5).values=['양중','시험근로자','외국인','００１２３１－５１２３４５６'];
  august.getCell('H5').value={formula:'1/0',result:{error:'#DIV/0!'}};
  august.getRow(7).values=['단열','신규 근로자','내국인','000000-1123456'];
  const hidden=workbook.addWorksheet('숨김 자료',{state:'hidden'});
  hidden.getRow(3).values=august.getRow(3).values;
  hidden.getRow(4).values=august.getRow(4).values;
  hidden.getRow(5).values=['양중','숨김 근로자','내국인','000000-1123457'];
  const imported=await uploadWorkerSheet(workbook);
  assert.equal(imported.length,3);
  const existing=[{id:'existing',residentId:'001231 5123456',address:'기존 주소'}];
  const review=reviewWorkerImport(existing,imported);
  const selected=new Map([['existing',{job:'양중',english:'TEST WORKER',phone:'010-0000-0012',account:'000-012'}]]);
  const workers=applyWorkerImport(existing,review,selected);
  assert.equal(workers.length,2);
  assert.equal(workers[0].id,'existing');
  assert.equal(workers[0].job,'양중');
  assert.equal(workers[0].english,'TEST WORKER');
  assert.equal(workers[0].residentId,'001231 5123456');
  assert.equal(workers[0].phone,'010-0000-0012');
  assert.equal(workers[0].account,'000-012');
  assert.equal(workers[0].address,'기존 주소');
  assert.equal(workers[1].name,'신규 근로자');
  assert.equal(workers.some(worker=>Object.hasOwn(worker,'days')||Object.hasOwn(worker,'rate')),false);
  assert.equal(reviewWorkerImport(workers,imported).registrations.length,0);
});
test('worker upload preview counts each action and applies only chosen fields across duplicate rows',()=>{
  const old={id:'old',name:'기존 근로자',residentId:'000000-4123456',phone:'010-0000-1001',account:'000-001',bank:'기존 은행'};
  const same={id:'same',name:'변경 없는 근로자',residentId:'000000-4123457',phone:'010.0000.1002'};
  const ambiguous={id:'ambiguous-a',name:'기등록 중복',residentId:'000000-4123458'};
  const existing=[old,same,ambiguous,{...ambiguous,id:'ambiguous-b'}];
  const imported=[
    {id:'x1',name:old.name,residentId:'００００００－４１２３４５６',phone:'010-0000-1002',account:'000-002',bank:'엑셀 은행'},
    {id:'x2',name:old.name,residentId:'000000 4123456',phone:'010-0000-1003',account:'000-003'},
    {id:'x3',name:same.name,residentId:'0000004123457',phone:'010-0000-1002'},
    {id:'new',name:'신규 근로자',residentId:'000000-4123459',account:'000-004'},
    {id:'x4',name:'신규 근로자',residentId:'0000004123459',account:'000-005'},
    {id:'x5',name:ambiguous.name,residentId:ambiguous.residentId,phone:'010-0000-1004'},
  ];
  const review=reviewWorkerImport(existing,imported);
  assert.equal(review.registrations.length,1);
  assert.equal(review.updates,1);
  assert.equal(review.duplicates,4);
  assert.deepEqual([review.repeated,review.unchanged,review.ambiguous],[2,1,1]);
  const oldReview=review.comparisons.find(entry=>entry.id==='old');
  assert.deepEqual(oldReview.fields.find(field=>field.key==='phone').candidates,['010-0000-1002','010-0000-1003']);
  assert.deepEqual(review.comparisons.find(entry=>entry.id==='new').fields[0].candidates,['000-004','000-005']);
  assert.equal(applyWorkerImport(existing,review,new Map())[0],old);
  assert.equal(applyWorkerImport(existing,review,new Map()).at(-1).account,undefined);
  const workers=applyWorkerImport(existing,review,new Map([
    ['old',{phone:'010-0000-1003',account:'000-000',residentId:'000000-4123450'}],
    ['new',{account:'000-005'}],
  ]));
  assert.deepEqual(workers[0],{...old,phone:'010-0000-1003'});
  assert.equal(workers[1],same);
  assert.equal(workers[2],ambiguous);
  assert.equal(workers.at(-1).account,'000-005');
  assert.equal(old.phone,'010-0000-1001');
});
test('directly imports the payroll sheet from a full ERP export without importing other sheets',async()=>{
  const state=example();
  Object.assign(state.workers[0],{english:'TEST WORKER',visa:'F-5',phone:'010-0000-0007'});
  state.workers.push({id:'database-only',name:'DB에만 등록된 근로자'});
  const exported=createLaborWorkbook(state,'시험현장');
  const sheet=exported.getWorksheet('2.일용노무비명세서');
  sheet.getCell(5,sheet.getColumn('day0').number).value={formula:'1/0',result:{error:'#DIV/0!'}};
  const [{id,...worker}]=await uploadWorkerSheet(exported);
  assert.ok(id);
  assert.deepEqual(worker,{name:'시험근로자',job:'먹매김',english:'TEST WORKER',residentId:'000000-0000000',
    phone:'010-0000-0007',nationality:'외국인',visa:'F-5',account:'001-000'});
});
