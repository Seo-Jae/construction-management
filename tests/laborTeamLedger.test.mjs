import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {blankWorkbook,costPosting,currentDirectLabor,ledgerRows,monthCloseAmounts,processRows,rollover,setTeamLedgerLinks,
  laborDeductionCover,payrollRows,setPayrollDeductions,splitRows,splitTotals,syncBasis,teamLaborReconciliation,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells,recalculateWorkbook,removeWorkbookRows,workbookFormulaReferences} from '../src/utils/laborWorkbookCells.js';
import {laborAllocationBalances} from '../src/utils/laborAllocation.js';
import {distributeTeamPayrollLinks,sameTeamPayrollCandidates,teamPayrollJobFilter} from '../src/utils/laborTeamLedger.js';
import {constructionAssignmentKey} from '../src/utils/laborConstructionLayout.js';
import {workbookView} from '../src/utils/laborWorkbookViews.js';
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';

const phases=[['단열',4_620_000],['합지',4_180_000]];
const payrollAmounts=[4_620_000,1_540_000,2_640_000];
const companyItem=(item_name,process)=>({item_name,process,location:'L01',composition:'단독',
  specification:'',unit:'세대',execution_quantity:10,execution_labor:2_000_000});

function workbook(){
  const state=syncBasis(blankWorkbook('2025-08'),[companyItem('먹업세대','P20'),companyItem('합지공사','P04')],'v1');
  state.teams=[{id:'team',name:'합지팀',process:'P04'}];
  state.payments=phases.map(([phase,amount],index)=>({id:'team-'+index,team:'team',process:'P04',name:'합지팀',
    amount,sourceUnits:[constructionAssignmentKey({building:'110',unit:'201'},phase)]}));
  return state;
}
function withPayroll(state,itemId){
  state.workers=payrollAmounts.map((_,index)=>({id:'worker-'+index,name:'근로자 '+index}));
  state.payroll=payrollAmounts.map((rate,index)=>({id:'pay-'+index,workerId:'worker-'+index,process:'P04',rate,days:[1],
    ...(itemId&&{directLabor:{costProcess:'P18',relatedProcess:'P04',reason:'합지 시공',posting:'linked',ledgerLinks:[{itemId}]}})}));
}
function connect(state,index,itemId,people=[]){
  const expected=state.payments[index];
  const payrollLinks=people.map(person=>({payrollId:'pay-'+person,itemId,amount:payrollAmounts[person]}));
  const next=setTeamLedgerLinks(state,{id:expected.id,expected,ledgerLinks:[{itemId,amount:null}],payrollLinks});
  return recalculateWorkbook(next,{linkedItems:new Set([itemId])});
}

test('a saved parking deduction appears as other withholding in both sheets without changing the team ledger',async()=>{
  let state=workbook();
  const person='검증 근로자',gross=6_760_000,net=6_730_000,deduction=30_000,itemId=state.basis[0].id;
  state.payments=[{...state.payments[0],name:person,amount:gross}];
  state.workers=[{id:'person',name:person}];
  state.payroll=[{id:'pay',workerId:'person',process:'P04',rate:gross,days:[1]}];
  const report=createLaborWorkbook(state,'검증 현장').getWorksheet('2.일용노무비명세서');

  state.payroll[0].settlementDeductions=[{reason:'주차비',amount:deduction}];
  const [payment]=state.payments;
  state=setTeamLedgerLinks(state,{id:payment.id,expected:payment,ledgerLinks:[{itemId,amount:null}],confirmedPayrollId:'pay'});
  recalculateWorkbook(state,{linkedItems:new Set([itemId])});
  assert.equal(payrollRows(state)[0].gross,gross);
  assert.equal(workbookView(state,'payroll').rows[0].settlementAdjustment,-deduction);
  assert.equal(workbookView(state,'payroll').rows[0].gross,net);
  assert.equal(ledgerRows(state)[0].currentAmount,gross);
  assert.equal(splitRows(state)[0].otherDeduction,deduction);
  assert.equal(splitRows(state)[0].payout,net);
  assert.equal(workbookView(state,'split').rows.find(row=>row.id==='__laborTotal').payout,net);
  assert.equal(teamLaborReconciliation(state).standalone,0);
  assert.equal(costPosting(state)[18],net);
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  const cover=laborDeductionCover(state);
  assert.equal(cover.settlementDeduction,deduction);
  assert.equal(cover.payout,net);
  assert.deepEqual(cover.details.map(({name,reason,amount})=>({name,reason,amount})),[{name:person,reason:'주차비',amount:deduction}]);

  const file=createLaborWorkbook(state,'검증 현장');
  const saved=new ExcelJS.Workbook();
  await saved.xlsx.load(await file.xlsx.writeBuffer());
  const statement=saved.getWorksheet(report.name);
  assert.deepEqual(statement.getRow(4).values,report.getRow(4).values);
  assert.deepEqual(statement.columns.map(column=>column.hidden),report.columns.map(column=>column.hidden));
  const grossCell=report.getColumn('gross').letter+'5';
  const deductionCell=report.getColumn('settlementAdjustment').letter+'5';
  assert.equal(statement.getCell(grossCell).result,net);
  assert.equal(statement.getCell(deductionCell).result,-deduction);
  assert.match(statement.getCell(deductionCell).numFmt,/\[Red\]-/);
  const split=saved.getWorksheet('3.노임분할표');
  assert.equal(split.getCell('I5').result,gross);
  assert.equal(split.getCell('M5').result,deduction);
  assert.equal(split.getCell('N5').result,net);
  assert.equal(saved.getWorksheet('노임현황 갑지'),undefined);
  const next=rollover(state);
  assert.equal(laborDeductionCover(next).payout,0);
  assert.equal(ledgerRows(next)[0].previousAmount,gross);
});

test('a net team payment covers payroll after deductions without counting the deduction again at close',()=>{
  let state=workbook();
  const itemId=state.basis[1].id;
  const grossAmounts=[6_987_000,1_425_600,1_551_000];
  const netAmounts=[6_987_000,1_425_600,1_461_000];
  const teamAmount=9_873_600;
  state.payments=[{...state.payments[1],amount:teamAmount}];
  state.workers=grossAmounts.map((_,index)=>({id:'worker-'+index,name:'검증 근로자 '+index}));
  state.payroll=grossAmounts.map((rate,index)=>({id:'pay-'+index,workerId:'worker-'+index,process:'P04',rate,days:[1]}));
  state.payroll[2].settlementDeductions=[{reason:'주차비',amount:90_000}];
  state.payroll[2].directLabor={costProcess:'P18',relatedProcess:'P04',reason:'합지 시공',posting:'linked',
    ledgerLinks:[{itemId,amount:1_461_000}]};
  const [payment]=state.payments;
  const payrollLinks=netAmounts.map((amount,index)=>({payrollId:'pay-'+index,itemId,amount}));
  state=setTeamLedgerLinks(state,{id:payment.id,expected:payment,ledgerLinks:[{itemId,amount:null}],payrollLinks});
  recalculateWorkbook(state,{linkedItems:new Set([itemId])});
  assert.equal(splitRows(state)[2].payout,1_461_000);
  assert.equal(splitTotals(state).total,teamAmount);
  assert.equal(ledgerRows(state)[1].currentAmount,teamAmount);
  assert.equal(monthCloseAmounts(state).settlementDeduction,90_000);
  assert.equal(monthCloseAmounts(state).settlementDeductionInClaim,0);
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  assert.equal(ledgerRows(rollover(state))[1].previousAmount,teamAmount);

  const shortTeam=structuredClone(state);
  shortTeam.payments[0].payrollLinks[2].amount-=10_000;
  shortTeam.payroll[2].directLabor.ledgerLinks[0].amount-=10_000;
  assert.equal(monthCloseAmounts(shortTeam).settlementDeductionInClaim,90_000);
  assert.notDeepEqual(validateWorkbook(shortTeam,{closing:true}),[]);
});

test('the four categories coexist with saved split deductions and are subtracted once',()=>{
  let state=workbook();
  state.payments=[];
  const [item]=state.basis;
  state.workers=[{id:'person',name:'검증 근로자'}];
  state.payroll=[{id:'pay',workerId:'person',process:'P18',rate:100_000,days:[1],
    directLabor:{costProcess:'P18',reason:'직영 배분',posting:'linked',ledgerLinks:[{itemId:item.id}]}}];
  patchWorkbookCells(state,'split',[{id:'pay',key:'meal',value:'=2500*2'}]);
  const entries=[
    {category:'lodging',reason:'숙소비',amount:4000},
    {category:'meal',reason:'식대',amount:3000},
    {category:'construction',reason:'시공 공제',amount:2000},
    {category:'other',reason:'주차비',amount:6000},
  ];
  state=setPayrollDeductions(state,'pay',[],entries);
  recalculateWorkbook(state,{linkedItems:new Set([item.id])});
  assert.equal(currentDirectLabor(state)[0].linkedItems[0].amount,95_000);
  assert.equal(ledgerRows(state)[0].currentAmount,95_000);
  assert.equal(splitTotals(state).total,80_000);
  const row=splitRows(state)[0];
  assert.deepEqual([row.lodging,row.meal,row.construction,row.otherDeduction],[4000,8000,2000,6000]);
  assert.equal(workbookView(state,'payroll').rows[0].gross,85_000);
  assert.equal(workbookFormulaReferences(state).read('split','K9'),8000);
  const split=createLaborWorkbook(state,'검증 현장').getWorksheet('3.노임분할표');
  assert.match(split.getCell('K5').formula,/2500\*2.*\+'계산기준'!\$E\$5$/);
  assert.equal(split.getCell('K5').result,8000);
  assert.equal(split.getCell('N5').result,80_000);
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
  assert.throws(()=>setPayrollDeductions(state,'pay',[],[]),/변경되었습니다/);
  assert.throws(()=>setPayrollDeductions(state,'pay',entries,[{reason:'주차비',amount:95_001}]),/초과합니다/);
  state=setPayrollDeductions(state,'pay',entries,[]);
  assert.equal(splitRows(state)[0].payout,95_000);
  assert.equal(laborDeductionCover(state).legacyDeduction,5000);
  assert.equal(laborDeductionCover(state).details.length,0);
  assert.deepEqual(validateWorkbook(state,{closing:true}),[]);
});

test('P04 phase payouts and their selected payroll rows post once in either writing order',()=>{
  for(const order of ['payroll','team']){
    let state=workbook();
    const itemId=state.basis[0].id;
    if(order==='payroll'){
      withPayroll(state,itemId);
      recalculateWorkbook(state,{linkedItems:new Set([itemId])});
    }else{
      state=connect(state,0,itemId);
      state=connect(state,1,itemId);
      assert.equal(splitTotals(state).team,8_800_000);
      assert.equal(ledgerRows(state)[0].currentAmount,8_800_000);
      assert.equal(createLaborWorkbook(state,'검증 현장').getWorksheet('3.노임분할표').getCell('N5').value,4_620_000);
      withPayroll(state);
    }
    state=connect(state,0,itemId,[0]);
    state=connect(state,1,itemId,[1,2]);
    assert.equal(ledgerRows(state)[0].currentAmount,8_800_000,order);
    assert.equal(laborAllocationBalances(state).get(itemId).linked,8_800_000,order);
    assert.equal(splitTotals(state).total,8_800_000,order);
    assert.equal(splitTotals(state).team,0,order);
    const payrollView=workbookView(state,'payroll').rows;
    assert.deepEqual(payrollView.slice(0,3).map(row=>row._laborPosting),['연결됨','연결됨','연결됨']);
    const job=order==='payroll'?'직영':'합지(단열+석고)';
    assert.equal(payrollView[0].process,job);
    assert.equal(createLaborWorkbook(state,'검증 현장').getWorksheet('2.일용노무비명세서').getCell('B5').value,job);
    assert.equal(costPosting(state)[18],8_800_000,order);
    assert.deepEqual(validateWorkbook(state,{closing:true}),[],order);
    assert.equal(processRows(state).find(row=>row.code==='P20').currentAmount,8_800_000);
    const report=workbookView(state,'process').rows;
    assert.equal(report.find(row=>row.code==='P04').constructionPaymentAmount,8_800_000);
    const next=rollover(state);
    assert.equal(ledgerRows(next)[0].previousAmount,8_800_000);
    assert.equal(workbookView(next,'process').rows.at(-1).laborPaymentAmount,0);
    assert.equal(workbookView(next,'process').rows.at(-1).constructionPaymentAmount,0);
  }
});

test('manual progress and its signed allocation balance survive linking and cancelling a team payment',()=>{
  let state=workbook();
  const id=state.basis[0].id;
  state.ledger[id]={current:5};
  state=connect(state,0,id);
  const item=laborAllocationBalances(state).get(id);
  assert.equal(item.currentAmount,10_000_000);
  assert.equal(item.linked,4_620_000);
  assert.equal(item.available,5_380_000);
  assert.equal(state.ledger[id].autoLaborCurrent,undefined);
  recalculateWorkbook(removeWorkbookRows(state,'payments',new Set(['team-0'])));
  assert.equal(ledgerRows(state)[0].currentAmount,10_000_000);
  assert.equal(splitTotals(state).team,0);
});

test('same-dollar payouts need an explicit match and an already allocated payroll share must stay on the same item',()=>{
  const state=workbook();
  const [ledgerId,otherId]=state.basis.map(row=>row.id);
  withPayroll(state,ledgerId);
  const independent=connect(state,0,ledgerId);
  assert.equal(splitTotals(independent).total,13_420_000);
  assert.equal(ledgerRows(independent)[0].currentAmount,13_420_000);
  assert.throws(()=>connect(independent,0,otherId,[0]),/품목이나 연결액/);
  assert.equal(ledgerRows(independent)[1].currentAmount,0);
  const matched=connect(independent,0,ledgerId,[0]);
  assert.equal(splitTotals(matched).total,8_800_000);
  assert.equal(ledgerRows(matched)[0].currentAmount,8_800_000);
});

test('partial matches count only the unmatched portion from the team',()=>{
  let state=workbook();
  const itemId=state.basis[0].id;
  withPayroll(state,itemId);
  const expected=state.payments[0];
  state=setTeamLedgerLinks(state,{id:expected.id,expected,ledgerLinks:[{itemId}],
    payrollLinks:[{payrollId:'pay-0',itemId,amount:1_620_000}]});
  recalculateWorkbook(state,{linkedItems:[itemId]});
  assert.equal(teamLaborReconciliation(state).standalone,3_000_000);
  assert.equal(splitTotals(state).total,11_800_000);
  assert.equal(ledgerRows(state)[0].currentAmount,11_800_000);
  assert.equal(monthCloseAmounts(state).laborLinkIssues.length,0);
  const manual=patchWorkbookCells(state,'ledger',[{id:itemId,key:'current',value:'=7'}]);
  assert.equal(ledgerRows(manual)[0].currentAmount,14_000_000);
  assert.equal(laborAllocationBalances(manual).get(itemId).available,2_200_000);
});

test('same name and actual payout are both required for a suggested match',()=>{
  const state=workbook(),[team,other]=state.payments;
  withPayroll(state);
  const [first,second]=state.workers;
  first.name=' 합지팀 ';
  second.name='합지팀';
  state.payroll[1].rate=4_620_000;
  state.split['pay-1']={meal:10_000};
  state.payroll[2].rate=4_620_000;
  const payment={...team,net:4_620_000};
  const suggested=()=>sameTeamPayrollCandidates(payment,splitRows(state),state.payments,payment.net)
    .map(({id,canMatch})=>[id,canMatch]);
  assert.deepEqual(suggested(),[['pay-0',true]]);
  other.payrollLinks=[{payrollId:'pay-0',itemId:state.basis[0].id,amount:100_000}];
  assert.deepEqual(suggested(),[['pay-0',false]]);
});

test('confirming a payroll row shares each ledger allocation, and separate payout remains explicit',()=>{
  const state=workbook();
  withPayroll(state);
  state.workers[0].name='합지팀';
  const [first,second]=state.basis.map(item=>item.id),expected=state.payments[0];
  const change={id:expected.id,expected,ledgerLinks:[
    {itemId:first,amount:3_000_000},
    {itemId:second,amount:1_620_000},
  ],payrollLinks:[]};
  const matched=recalculateWorkbook(setTeamLedgerLinks(state,{...change,confirmedPayrollId:'pay-0'}),{linkedItems:[first,second]});
  assert.deepEqual(matched.payments[0].payrollLinks,change.ledgerLinks.map(link=>({...link,payrollId:'pay-0'})));
  assert.deepEqual(ledgerRows(matched).map(item=>item.currentAmount),[3_000_000,1_620_000]);
  assert.equal(splitTotals(matched).total,8_800_000);
  assert.equal(splitTotals(setTeamLedgerLinks(state,change)).total,13_420_000);
  state.workers[0].name='다른 이름';
  assert.throws(()=>setTeamLedgerLinks(state,{...change,confirmedPayrollId:'pay-0'}),/성명, 지급액 또는 연결액이 변경/);
});

test('the payroll picker keeps P04 stage jobs distinct and uses the company trade for floor layout work',()=>{
  const rows=[{process:'단열'},{process:'합지'},{process:'단열재 붙이기'},{process:'합지(단열+석고)'}];
  const insulation=teamPayrollJobFilter('P04','단열');
  assert.equal(insulation.label,'단열');
  assert.deepEqual(rows.filter(insulation.matches),[rows[0]]);
  assert.deepEqual(rows.filter(teamPayrollJobFilter('P04','합지').matches),[rows[1]]);
  assert.deepEqual(rows.filter(teamPayrollJobFilter('P02','단열재 붙이기').matches),[rows[2]]);
  const layout=teamPayrollJobFilter('P01','바닥먹');
  assert.equal(layout.label,'먹매김');
  assert.equal(layout.matches({process:'먹매김'}),true);
  assert.equal(layout.matches({process:'직영',directLabor:{relatedProcess:'P01'}}),true);
});

test('one team leader payout is distributed across payroll rows and ledger items without a second expense',()=>{
  const state=workbook();
  withPayroll(state);
  const [mockup,gypsum]=state.basis.map(item=>item.id),expected=state.payments[1];
  state.payroll[1].directLabor={costProcess:'P18',relatedProcess:'P04',reason:'합지 시공',posting:'linked',ledgerLinks:[{itemId:gypsum}]};
  const ledgerLinks=[{itemId:mockup,amount:2_400_000},{itemId:gypsum,amount:1_780_000}];
  const selected=new Map([['pay-2',2_640_000],['pay-1',1_540_000]]);
  const distribute=(selection,existing=[])=>distributeTeamPayrollLinks(ledgerLinks,selection,existing,currentDirectLabor(state),[]);
  const payrollLinks=distribute(selected);
  assert.deepEqual(payrollLinks,[
    {payrollId:'pay-1',itemId:gypsum,amount:1_540_000},
    {payrollId:'pay-2',itemId:mockup,amount:2_400_000},
    {payrollId:'pay-2',itemId:gypsum,amount:240_000},
  ]);
  assert.deepEqual(distribute(new Map([...selected].reverse()),payrollLinks),payrollLinks);
  assert.throws(()=>distribute(new Map([['pay-2',4_180_001]])),/품목 배분액을 초과/);
  const saved=recalculateWorkbook(setTeamLedgerLinks(state,{id:expected.id,expected,ledgerLinks,payrollLinks}),{linkedItems:[mockup,gypsum]});
  assert.deepEqual(ledgerRows(saved).map(item=>item.currentAmount),[2_400_000,1_780_000]);
  assert.equal(splitTotals(saved).team,0);
  assert.equal(splitTotals(saved).total,8_800_000);
  assert.equal(saved.teams.length,1);
  assert.deepEqual(workbookView(saved,'payroll').rows.slice(1,3).map(row=>row._laborPosting),['연결됨','연결됨']);
});
