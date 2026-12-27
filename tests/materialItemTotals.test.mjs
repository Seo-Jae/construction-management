import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateItemRows, buildExecutionPlans, buildWallExecutionPlans, comparisonStartMonth, comparisonValues, monthsBetween } from '../src/utils/materialItemTotals.js';

const base = { raw_item_name: '일반 석고보드', raw_specification: '9.5T', raw_unit: '장',
  supplier: '가', arrival_date_status: 'confirmed', quantity: 2, supply_amount: 1000, vat_amount: 100 };
const records = [
  { ...base, arrival_date: '2025-10-21' },
  { ...base, arrival_date: '2025-11-01', calculated_total_amount: 900, amount_mismatch: true },
  { ...base, arrival_date: '2025-11-19', supplier: '나', quantity: 1.5 },
  { ...base, arrival_date: '2026-01-10', include_in_amount: false },
  { ...base, source_year: 2026, source_month: 1, quantity: -1, supply_amount: -100, vat_amount: -10 },
  { ...base, arrival_date: '2026-02-01' },
  { ...base, arrival_date: null, source_month: 13 },
];
const startMonth = '2025-11', endMonth = '2026-01';
const months = monthsBetween(startMonth, endMonth);
const aggregate = records => aggregateItemRows({ records, startMonth, endMonth });

test('month selector spans years, fills gaps and preserves explicit periods', () => {
  assert.deepEqual(months, ['2025-11', '2025-12', '2026-01']);
  assert.equal(comparisonStartMonth(endMonth, endMonth), '2025-08');
  assert.equal(comparisonStartMonth(startMonth, endMonth), startMonth);
});

test('period, cumulative, excluded amounts and corrections reconcile with monthly columns', () => {
  const [row] = aggregate(records);
  assert.deepEqual(comparisonValues(row, months, 'quantity'), [3.5, 0, 1, 4.5, 6.5]);
  assert.deepEqual(comparisonValues(row, months, 'amount'), [2200, 0, -110, 2090, 3190]);
  assert.equal(row.excludedAmountCount, 1);
  assert.equal(row.mismatchCount, 1);
  assert.equal(row.cumulativeCount, 5);
  assert.equal(row.latestArrivalDate, '2026-01-10');
});

test('different specs and units stay separate, repeated names are normalized', () => {
  const rows = aggregate([records[1], { ...records[1], raw_item_name: '일반  석고보드 ' },
    { ...records[1], raw_specification: '12.5T' }, { ...records[1], raw_unit: '㎡' }]);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(row => row.monthlyCount === 2).monthlyAmount, 2200);
  assert.deepEqual(aggregate([]), []);
});

test('a unique site plan uses cumulative quantity, including earlier receipts and returns', () => {
  const master = { id: 1, standard_name: '일반  석고보드', specification: '9.5T', unit: '장' };
  const plan = { material_id: 1, execution_quantity: '5' };
  const match = (plans, items) => aggregateItemRows({
    records, startMonth, endMonth, plans: buildExecutionPlans(plans, items),
  })[0];
  const row = match([plan], [master]);
  assert.equal(row.planned, 5);
  assert.equal(row.rate, 1.3);
  assert.equal(row.remaining, -1.5);
  assert.equal(match([plan, { ...plan, material_id: 2 }], [master, { ...master, id: 2 }]).rate, null);
  assert.equal(match([plan], [{ ...master, unit: '매' }]).planned, null);
  assert.equal(match([plan], [{ ...master, specification: '12.5T' }]).rate, null);
  assert.equal(match([{ ...plan, execution_quantity: 0 }], [master]).rate, null);
  assert.equal(match([{ ...plan, is_excluded: true }], [master]).rate, null);
  assert.equal(aggregate(records)[0].rate, null);
});

test('a filtered supplier contributes only its own receipts, including stored-only totals', () => {
  const [row] = aggregate(records.filter(r => r.supplier === '나')
    .map(r => ({ ...r, supply_amount: null, vat_amount: null, calculated_total_amount: 900 })));
  assert.equal(row.supplierText, '나');
  assert.deepEqual(comparisonValues(row, months, 'amount'), [900, 0, 0, 900, 900]);
});

test('wall plans appear once before receipts, exclude changed lengths and preserve monthly values', () => {
  const masters = [{id:1,standard_name:'RUNNER 50형',specification:'0.8T 52*40',unit:'EA'},
    {id:2,standard_name:'STUD 50형',specification:'0.8T 50*45',unit:'EA'}];
  const sitePlans = [{material_id:1,execution_quantity:'509',wall_stock_mm:3000},
    {material_id:2,execution_quantity:'1980',wall_stock_mm:2600}];
  const plans = buildExecutionPlans(sitePlans,masters);
  const wallPlans = buildWallExecutionPlans(sitePlans,masters);
  const raw = [['런너','50형*L:3000',90],['런너','50형 * L:3000',5],['런너','50형*L:2600->L3000',2440],
    ['런너','50형*L:2600',12320],['스터드','50형*L:2610',35710],['DL-스터드(문틀보강)','50형*L:2600',10],
    ['RUNNER 50형','0.8T 52*40',-1]].map(([raw_item_name,raw_specification,quantity])=>
    ({...records[1],raw_item_name,raw_specification,quantity,raw_unit:'EA'}));
  const rows = aggregateItemRows({records:raw,plans,wallPlans,startMonth,endMonth});
  assert.equal(plans.size,0);
  assert.deepEqual(rows.filter(r=>r.planned).map(r=>[r.planned,r.cumulativeQuantity,r.remaining]),
    [[509,94,415],[1980,0,1980]]);
  assert.equal(rows.reduce((n,r)=>n+r.monthlyAmount,0),raw.length*1100);
  assert.equal(rows.reduce((n,r)=>n+r.monthlyQuantity,0),raw.reduce((n,r)=>n+r.quantity,0));
  assert.equal(aggregateItemRows({records:[],wallPlans,startMonth,endMonth}).length,2);
  assert.deepEqual(buildWallExecutionPlans(sitePlans.map(row=>({...row,is_excluded:true})),masters),[]);
  assert.deepEqual(buildWallExecutionPlans([...sitePlans,...sitePlans],masters),[]);
});
