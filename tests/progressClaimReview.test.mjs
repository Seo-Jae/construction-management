import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimAmount, claimRoundOptions, compareClaimItems, getClaimNeighbors, parseClaimQuantity, previousAmountForKeys, updateClaimQuantity,
} from '../src/utils/progressClaimReview.js';

test('상단 회차 선택은 누락된 번호를 건너뛰고 마지막 저장본에서 새 회차로 이동한다', () => {
  const saved = [
    {id:'dec',claim_no:7,base_month:'2026-12-01',status:'completed'},
    {id:'oct',claim_no:5,base_month:'2026-10-01',status:'draft'},
  ];
  const draft = {number:8,month:'2027-01',status:'작성 중'};
  const last = claimRoundOptions(saved,'dec',{number:7,month:'2026-12',status:'작성완료'},draft);
  assert.deepEqual(last.options.map(row=>row.number),[5,7,8]);
  assert.equal(last.previous.id,'oct');
  assert.equal(last.next.id,'new');
  assert.equal(last.next.month,'2027-01');
  const current = claimRoundOptions(saved,null,draft,draft);
  assert.equal(current.previous.status,'작성완료');
  assert.equal(current.next,undefined);
  assert.equal(claimRoundOptions([],null,draft,draft).options.length,1);
});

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

const insertLine = (zone, current, total) => ({
  source_key: 'old-' + zone, contract_item_id: 'insert-' + zone,
  classification: '68A_' + zone + '공구', item_name: '인써트설치', unit: 'EA',
  current_material_amount: current * 10, cumulative_quantity: total,
  cumulative_material_amount: total * 10, cumulative_labor_amount: 0, cumulative_expense_amount: 0,
});

test('동일 규격의 공구별 전회 금액은 계약 품목 번호로 찾고 7회차 증감액을 계산한다', () => {
  const prior = [insertLine(1, 980, 3954), insertLine(2, 450, 2100)];
  const items = prior.map((row, i) => ({
    ...row, classification: '68A', source_key: 'new-' + i,
    current_material_amount: i ? 3000 : 15560,
  }));
  const before = structuredClone([items, prior]);
  const comparison = compareClaimItems(items, [...prior].reverse());
  assert.equal(comparison.amounts.get('new-0'), 9800);
  assert.equal(claimAmount(items[0], 'current') - comparison.amounts.get('new-0'), 5760);
  assert.equal(previousAmountForKeys(comparison, ['new-0', 'new-1']), 14300);
  assert.equal(comparison.unmatched, 0);
  assert.deepEqual(comparison.removed, []);
  assert.deepEqual([items, prior], before);
});

test('변경계약에서 공구가 생략되어도 유일하게 일치하는 이월 내역만 연결한다', () => {
  const prior = [insertLine(1, 1242, 6752), insertLine(2, 629, 3417)];
  const current = [3417, 0, 6752].map((qty, i) => ({
    source_key: 'new-' + i, contract_item_id: 'changed-' + i, classification: '68A',
    item_name: '인써트설치', unit: 'EA', previous_quantity: String(qty),
    previous_material_amount: qty * 10, previous_labor_amount: '0.00', previous_expense_amount: 0,
  }));
  const result = compareClaimItems(current, prior);
  assert.deepEqual([...result.amounts.keys()].sort().map(k => result.amounts.get(k)), [6290, 0, 12420]);
  assert.equal(result.unmatched, 0);
  assert.deepEqual(result.removed, []);
  const duplicate = compareClaimItems([current[0], {...current[0],source_key:'extra'}], prior);
  assert.equal(duplicate.unmatched, 2);
  assert.equal(duplicate.amounts.get('extra'), null);
  const conflict = compareClaimItems([{...current[0], previous_labor_amount: 1}], prior);
  assert.equal(conflict.amounts.get('new-0'), null);
  const deleted = compareClaimItems([current[0]], prior);
  assert.deepEqual(deleted.removed,[prior[0]]);
});

test('공구가 명시되어 다르면 같은 금액이라도 연결하지 않는다', () => {
  const old = insertLine(1, 1242, 6752);
  const row = {...insertLine(2, 50, 6802), previous_quantity: 6752,
    previous_material_amount: 67520, previous_labor_amount: 0, previous_expense_amount: 0};
  const comparison = compareClaimItems([row], [old]);
  assert.equal(comparison.amounts.get(row.source_key), null);
  assert.equal(comparison.unmatched, 1);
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
