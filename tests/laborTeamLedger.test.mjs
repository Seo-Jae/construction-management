import assert from 'node:assert/strict';
import test from 'node:test';
import {blankWorkbook,costPosting,ledgerRows,monthCloseAmounts,processRows,rollover,setTeamLedgerLinks,
  splitTotals,syncBasis,teamLaborReconciliation,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells,recalculateWorkbook,removeWorkbookRows} from '../src/utils/laborWorkbookCells.js';
import {laborAllocationBalances} from '../src/utils/laborAllocation.js';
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
      assert.equal(createLaborWorkbook(state,'검증 현장').getWorksheet('3.노임분할표').getCell('M5').value,4_620_000);
      withPayroll(state);
    }
    state=connect(state,0,itemId,[0]);
    state=connect(state,1,itemId,[1,2]);
    assert.equal(ledgerRows(state)[0].currentAmount,8_800_000,order);
    assert.equal(laborAllocationBalances(state).get(itemId).linked,8_800_000,order);
    assert.equal(splitTotals(state).total,8_800_000,order);
    assert.equal(splitTotals(state).team,0,order);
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
