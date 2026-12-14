import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,paymentResult,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells} from '../src/utils/laborWorkbookCells.js';
import {workbookView} from '../src/utils/laborWorkbookViews.js';
import {constructionAssignmentKey} from '../src/utils/laborConstructionLayout.js';
import {applyConstructionPaymentAmounts,constructionMonthPaymentUnits,constructionOutsidePeriodTeams,constructionPaymentKeys,constructionPaymentScope,constructionPaymentBasis}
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
const update=(line,fields)=>({id:line.id,signature:line.signature,...fields});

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

test('a newly assigned group outside the payment month is visible without entering the current payment scope',()=>{
  const state=setup();
  const rows=Array.from({length:20},(_,index)=>({building:'106',unit:String((6+Math.floor(index/4))*100+index%4+1),
    status:index%2?'pending':'future',quantity:100,measurementUnit:'M2'}));
  const keys=rows.map(unit=>constructionAssignmentKey(unit,'단열'));
  const selection=new Set(keys);
  assert.deepEqual(constructionOutsidePeriodTeams(rows,'단열',selection,state.teams,state.constructionTeams),[]);
  keys.forEach(key=>{state.constructionTeams[key]='a';});
  const [assigned]=constructionOutsidePeriodTeams(rows,'단열',selection,state.teams,state.constructionTeams);
  assert.equal(assigned.team.id,'a');
  assert.equal(assigned.households,20);
  assert.equal(assigned.amounts.get('M2'),2000);
  assert.deepEqual(assigned.keys,keys);
  assert.deepEqual(Object.fromEntries(assigned.statuses),{future:10,pending:10});
  assert.equal(scope(state,selection).eligible,0);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selection,[update(assigned,{rate:'1000'})]),/다시 확인/);
  assert.equal(state.payments.length,0);
  rows[0].status='current';
  const monthUnits=constructionMonthPaymentUnits({rowsByProcess:{단열:rows}});
  assert.equal(constructionPaymentScope(monthUnits,selection,state.teams,state.constructionTeams,[]).lines[0].households,1);
  assert.equal(constructionOutsidePeriodTeams(rows,'단열',selection,state.teams,state.constructionTeams)[0].households,19);
});

test('new payment lines show a default quantity while keeping the payment unit editable',()=>{
  const state=setup();
  const [incomplete]=scope(state,selected).lines;
  assert.deepEqual([constructionPaymentBasis(incomplete).unit,constructionPaymentBasis(incomplete).quantity],['세대',2]);

  const complete=new Set([key('101')]);
  const [measured]=scope(state,complete).lines;
  const defaultBasis=constructionPaymentBasis(measured);
  assert.equal(defaultBasis.unit,'M2');
  assert.equal(defaultBasis.quantity,22);
  assert.equal(constructionPaymentBasis(measured,{unit:'세대'}).quantity,1);
  const paid=applyConstructionPaymentAmounts(state,units,complete,[update(measured,{rate:'1000'})]);
  assert.deepEqual([paid.payments[0].unit,paid.payments[0].quantity,paymentResult(paid.payments[0]).gross],['M2',22,22000]);

  const aliases={...measured,households:2,amounts:new Map([['M2',22],['㎡',0]])};
  assert.equal(constructionPaymentBasis(aliases).quantity,22);
  const mixed={...aliases,amounts:new Map([['M2',22],['EA',5]])};
  assert.deepEqual([constructionPaymentBasis(mixed).unit,constructionPaymentBasis(mixed).quantity],['세대',2]);
});

test('a household rate covers the selected households once and subset edits preserve the saved quantity',()=>{
  let state=setup();
  state=applyConstructionPaymentAmounts(state,units,selected,[update(scope(state,selected).lines[0],{unit:'세대',rate:'50,000'})]);
  const [payment]=state.payments;
  assert.equal(payment.amount,'');
  assert.equal(payment.quantity,2);
  assert.equal(payment.rate,50000);
  assert.equal(payment.unit,'세대');
  assert.equal(paymentResult(payment).gross,100000);
  assert.deepEqual(constructionPaymentKeys(payment),[key('101'),key('102')]);
  assert.deepEqual(validateWorkbook(state),[]);

  const subset=new Set([key('102')]);
  const [existing]=scope(state,subset).lines;
  assert.equal(existing.outside,1);
  assert.equal(existing.households,2);
  state=applyConstructionPaymentAmounts(state,units,subset,[update(existing,{rate:'60,000'})]);
  assert.equal(state.payments.length,1);
  assert.equal(state.payments[0].id,payment.id);
  assert.equal(paymentResult(state.payments[0]).net,120000);
});

test('quantity pricing reuses matching measured units and supports manually entered quantities for other units',()=>{
  let state=setup();
  const [line]=scope(state,selected).lines;
  assert.equal(constructionPaymentBasis(line,{unit:'㎡'}).quantity,null,'partial measured totals must not be used');
  const subset=new Set([key('101')]);
  const [unpaid]=scope(state,subset).lines;
  assert.equal(constructionPaymentBasis(unpaid,{unit:'㎡'}).quantity,22);
  assert.equal(constructionPaymentBasis(unpaid,{unit:'EA'}).manualQuantity,true);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,subset,[update(unpaid,{unit:'EA',rate:'100'})]),/지급 수량/);
  state=applyConstructionPaymentAmounts(state,units,subset,[update(unpaid,{unit:'EA',quantity:'1.5',rate:'1,021'})]);
  assert.equal(paymentResult(state.payments[0]).gross,1531);
  assert.deepEqual(validateWorkbook(state),[]);
});

test('a legacy quantity payment is preserved when a separate rate prices the unpaid teammate units',()=>{
  let state=setup();
  state.payments=[{id:'legacy',sourceUnit:key('101'),process:'P02',team:'a',name:'단열팀',unit:'M2',quantity:22,rate:1000,amount:'',cut:1}];
  const [legacy,unpaid]=scope(state,selected).lines;
  assert.equal(legacy.payment.id,'legacy');
  assert.deepEqual(unpaid.keys,[key('102')]);
  state=applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,{unit:'세대',rate:'500'})]);
  assert.deepEqual(state.payments.map(row=>paymentResult(row).gross),[22000,500]);
  assert.deepEqual(validateWorkbook(state),[]);
});

test('stale scope and invalid rates leave every team unchanged',()=>{
  const state=setup();
  const [first,second]=scope(state,null).lines;
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,null,[update(first,{unit:'세대',rate:'1000'}),update(second,{unit:'M2',rate:'-1'})]),/단가/);
  assert.deepEqual(state.payments,[]);
  delete state.constructionTeams[key('102')];
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,null,[update(first,{unit:'세대',rate:'1000'})]),/다시 확인/);
  assert.deepEqual(state.payments,[]);
});

test('unit-only changes preserve legacy totals and formulas until a rate is entered explicitly',()=>{
  let state=setup();
  const [unpaid]=scope(state,selected).lines;
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,{unit:'  ',rate:'1000'})]),/지급 단위/);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,{unit:'세대',rate:''})]),/단가/);
  assert.deepEqual(state.payments,[]);
  state.payments=[{id:'legacy-total',sourceUnits:[key('101'),key('102')],process:'P02',team:'a',name:'단열팀',unit:'M2',quantity:'',amount:1000,cut:1}];
  patchWorkbookCells(state,'payments',[{id:'legacy-total',key:'amount',value:'=600+400'}]);
  const [existing]=scope(state,selected).lines;
  state=applyConstructionPaymentAmounts(state,units,selected,[update(existing,{unit:' 세대 '})]);
  const [saved]=workbookView(state,'payments').rows;
  assert.equal(saved.unit,'세대');
  assert.equal(saved.gross,1000);
  assert.deepEqual([...scope(state,selected).lines[0].amounts],[['M2',22]]);
  assert.equal(state.cellFormulas.entries.find(cell=>cell.sheet==='payments'&&cell.key==='amount').expression,'=600+400');
  const [converted]=scope(state,selected).lines;
  state=applyConstructionPaymentAmounts(state,units,selected,[update(converted,{rate:'1200'})]);
  assert.equal(paymentResult(state.payments[0]).gross,2400);
  assert.equal(state.cellFormulas.entries.filter(cell=>cell.sheet==='payments'&&cell.key==='amount').length,0);
  assert.deepEqual(validateWorkbook(state),[]);
});
