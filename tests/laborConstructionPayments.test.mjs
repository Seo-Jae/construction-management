import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,paymentResult,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells} from '../src/utils/laborWorkbookCells.js';
import {workbookView} from '../src/utils/laborWorkbookViews.js';
import {constructionAssignmentKey} from '../src/utils/laborConstructionLayout.js';
import {applyConstructionPaymentAmounts,constructionMonthPaymentUnits,constructionPaymentKeys,constructionPaymentScope}
  from '../src/utils/laborConstructionPayments.js';

const record=(unit,status,quantity)=>({building:'101',unit,status,quantity,measurementUnit:'M2'});
const units=constructionMonthPaymentUnits({rowsByProcess:{
  단열:[record('101','current',22),record('102','current',null),record('103','previous',12),record('104','current',17)],
  합지:[record('101','current',35)],
  미등록공정:[record('101','current',90)],
}});
const key=(unit,process='단열')=>constructionAssignmentKey({building:'101',unit},process);
const selected=new Set([key('101'),key('102'),key('103')]);
function setup(){
  const state=blankWorkbook('2026-02');
  state.teams=[{id:'a',process:'P02',name:'단열팀'},{id:'b',process:'P03',name:'합지팀'}];
  state.constructionTeams={[key('101')]:'a',[key('102')]:'a',[key('103')]:'a',[key('101','합지')]:'b'};
  return state;
}
const scope=(state,selection)=>constructionPaymentScope(units,selection,state.teams,state.constructionTeams,state.payments);
const update=(line,amount,unit)=>({id:line.id,signature:line.signature,amount,unit});

test('selection and full month include current supported work with independently grouped teams',()=>{
  const state=setup();
  const {lines,eligible}=scope(state,selected);
  assert.equal(eligible,2);
  assert.deepEqual(lines.map(row=>[row.team.id,row.households,row.missing,[...row.amounts]]),[['a',2,1,[['M2',22]]]]);
  const month=scope(state,null);
  assert.equal(month.eligible,4);
  assert.equal(month.unassigned,1);
  assert.equal(month.lines.length,2);
});

test('one direct team amount covers all selected units once, and subset edits update that same payment',()=>{
  let state=setup();
  state=applyConstructionPaymentAmounts(state,units,selected,[update(scope(state,selected).lines[0],'100,000','세대')]);
  const [payment]=state.payments;
  assert.equal(payment.amount,100000);
  assert.equal(payment.quantity,'');
  assert.equal(payment.unit,'세대');
  assert.deepEqual(constructionPaymentKeys(payment),[key('101'),key('102')]);
  assert.deepEqual(validateWorkbook(state),[]);

  const subset=new Set([key('102')]);
  const [existing]=scope(state,subset).lines;
  assert.equal(existing.outside,1);
  assert.equal(existing.households,2);
  state=applyConstructionPaymentAmounts(state,units,subset,[update(existing,'120000')]);
  assert.equal(state.payments.length,1);
  assert.equal(state.payments[0].id,payment.id);
  assert.equal(paymentResult(state.payments[0]).net,120000);
});

test('a legacy quantity payment is preserved and a separate amount can be written for its unpaid teammate units',()=>{
  let state=setup();
  state.payments=[{id:'legacy',sourceUnit:key('101'),process:'P02',team:'a',name:'단열팀',unit:'M2',quantity:22,rate:1000,amount:'',cut:1}];
  const [legacy,unpaid]=scope(state,selected).lines;
  assert.equal(legacy.editable,false);
  assert.deepEqual(unpaid.keys,[key('102')]);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(legacy,'10000','M2')]),/다시 확인/);
  state=applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,'0','세대')]);
  assert.deepEqual(state.payments.map(r=>paymentResult(r).gross),[22000,0]);
  assert.deepEqual(validateWorkbook(state),[]);
});

test('stale scope and invalid amounts leave every team unchanged',()=>{
  const state=setup();
  const [first,second]=scope(state,null).lines;
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,null,[update(first,'1000','세대'),update(second,'-1','M2')]),/원 단위/);
  assert.deepEqual(state.payments,[]);
  delete state.constructionTeams[key('102')];
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,null,[update(first,'1000','세대')]),/다시 확인/);
  assert.deepEqual(state.payments,[]);
});

test('the payout unit is required and can be changed independently of measured quantities and amount formulas',()=>{
  let state=setup();
  const [unpaid]=scope(state,selected).lines;
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,'1000','  ')]),/지급 단위/);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,undefined,'M2')]),/금회금액/);
  assert.deepEqual(state.payments,[]);
  state=applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,'1000','M2')]);
  const [payment]=state.payments;
  patchWorkbookCells(state,'payments',[{id:payment.id,key:'amount',value:'=600+400'}]);
  const [existing]=scope(state,selected).lines;
  state=applyConstructionPaymentAmounts(state,units,selected,[update(existing,undefined,' 세대 ')]);
  const [saved]=workbookView(state,'payments').rows;
  assert.equal(saved.unit,'세대');
  assert.equal(saved.gross,1000);
  assert.deepEqual([...scope(state,selected).lines[0].amounts],[['M2',22]]);
  assert.equal(state.cellFormulas.entries.find(cell=>cell.sheet==='payments'&&cell.key==='amount').expression,'=600+400');
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(existing,'1200','M2')]),/다시 확인/);
});