import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimAmount, compareClaimItems, getClaimNeighbors, parseClaimQuantity, previousAmountForKeys, updateClaimQuantity,
} from '../src/utils/progressClaimReview.js';

const base = {
  source_key: 'wall1', classification: '세대', item_name: '경량벽체칸막이', specification: '200T', unit: 'M2',
  contract_quantity: 3573, material_unit_price: 11900, labor_unit_price: 8750, expense_unit_price: 350,
  contract_material_amount: 42518700, contract_labor_amount: 31263750, contract_expense_amount: 1250550,
  previous_quantity: 1457, previous_material_amount: 17338300, previous_labor_amount: 12748750, previous_expense_amount: 509950,
  current_quantity: 680, current_material_amount: 8092000, current_labor_amount: 5950000, current_expense_amount: 238000,
};

test('연속되지 않은 회차와 기준월이 같은 회차도 회차 번호로 이동한다', () => {
  const list = [7, 2, 5].map(claim_no => ({claim_no: String(claim_no), base_month: '2026-12'}));
  assert.deepEqual(getClaimNeighbors(list, 5), {older:list[1], newer:list[0]});
  assert.equal(getClaimNeighbors(list, 2).older,null);
  assert.equal(getClaimNeighbors(list, 8).newer,null);
});

test('전회 비교는 전회 누계가 아닌 직전 금회액으로 계산한다', () => {
  const one = { ...base, source_key:'first', current_labor_amount: 520*8750, current_material_amount:520*11900, current_expense_amount:520*350 };
  const lookup = compareClaimItems([base], [one]);
  assert.equal(previousAmountForKeys(lookup, [base.source_key]), 10920000);
  assert.equal(claimAmount(base, 'current') - previousAmountForKeys(lookup, [base.source_key]), 3360000);
  assert.equal(previousAmountForKeys(null, [base.source_key]), null);
});

test('순서가 바뀐 기본·확장 규격을 분리하고 묶어 볼 때 금액을 한 번씩 합한다', () => {
  const expanded = {...base,option_type:'확장',source_key:'wall2',current_labor_amount:100};
  const other = {...base,classification:'지하',source_key:'old'};
  const added = {...base,specification:'150T',source_key:'new'};
  const lookup = compareClaimItems([base,expanded,added], [expanded,other,base]);
  assert.equal(lookup.amounts.get('new'),0);
  assert.equal(lookup.amounts.get('wall2'),8330100);
  assert.equal(previousAmountForKeys(lookup,['wall1','wall2']),22610100);
  assert.deepEqual(lookup.removed,[other]);
  const ambiguous = compareClaimItems([base],[base,base]);
  assert.equal(ambiguous.unmatched,1);
  assert.equal(ambiguous.amounts.get('wall1'),null);
});

test('수량을 고치면 재료비·노무비·경비와 누계율을 재계산하며 원본은 보존한다', () => {
  const edited = updateClaimQuantity(base, 700);
  assert.equal(claimAmount(edited,'current'),14700000);
  assert.equal(claimAmount(edited,'cumulative'),45297000);
  assert.equal(edited.cumulative_quantity,2157);
  assert.equal(edited.cumulative_rate,45297000/75033000);
  assert.equal(base.current_quantity,680);
  assert.equal(updateClaimQuantity(base,680),base);
  assert.equal(claimAmount(updateClaimQuantity(base,0),'cumulative'),claimAmount(base,'previous'));
});

test('계약 수량 초과와 잘못된 입력을 막고 관련 없는 검산 오류를 보존한다', () => {
  assert.equal(parseClaimQuantity('1,200.0625'),1200.0625);
  for(const raw of ['12,12','-1','문자','1.00005'])assert.equal(parseClaimQuantity(raw),null);
  assert.throws(()=>updateClaimQuantity(base,2117),/초과/);
  assert.throws(()=>updateClaimQuantity({...base,expense_unit_price:null},123),/단가/);
  const invalid={...base,validation_errors:['구분 미입력','계약수량 초과']};
  assert.deepEqual(updateClaimQuantity(invalid,2116).validation_errors,['구분 미입력']);
});
