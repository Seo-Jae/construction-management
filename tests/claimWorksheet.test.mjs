import test from 'node:test';
import assert from 'node:assert/strict';
import { applyClaimSheetChanges, claimColumns, claimSheetRows, startClaimItems } from '../src/utils/claimWorksheet.js';
import { workbookLayout } from '../src/utils/laborWorkbookLayout.js';

const previous = {
  claim_id: 'old', id: 'old-row', classification: '세대', item_name: '벽체', specification: '100T',
  process_type: '경량', unit: 'M2', contract_quantity: 100, material_unit_price: 100,
  labor_unit_price: 200, expense_unit_price: 0, contract_material_amount: 10000,
  contract_labor_amount: 20000, contract_expense_amount: 0, current_quantity: 5,
  cumulative_quantity: 20, cumulative_material_amount: 1999, cumulative_labor_amount: 4000, cumulative_expense_amount: 0,
};
const items = ['a', 'b', 'c'].map(source_key => ({ ...startClaimItems([previous], true)[0], source_key }));
const visible = claimSheetRows([items[2], items[0]], { amounts: new Map([['a', 1300], ['c', 2000]]) }, label => label);
const edit = (id, value) => ({ id, key: 'current_quantity', value });

test('기성 시트의 수량 열만 입력 가능하고 A:Z 헤더가 일치한다', () => {
  const layout = workbookLayout('claim', claimColumns, '2026-11');
  assert.equal(layout.firstRow, 5);
  assert.equal(layout.headers[0].reduce((n, cell) => n + cell.span, 0), 26);
  assert.equal(layout.allPhysicalColumns.length, 26);
  assert.deepEqual(claimColumns.filter(c => !c.readonly), [claimColumns[8]]);
  assert.equal(claimColumns[15].key, 'processLabel');
  assert.throws(() => applyClaimSheetChanges(items, visible, [{ ...edit('a', 3), key: 'contract_quantity' }]));
});

test('전회 누계의 개별 금액과 공정은 유지하고 이전 회차 ID와 금회 기성은 이월하지 않는다', () => {
  const row = items[0];
  assert.equal(row.previous_material_amount, 1999);
  assert.equal(row.cumulative_labor_amount, 4000);
  assert.equal(row.previous_quantity, 20);
  assert.equal(row.current_quantity, 0);
  assert.equal(row.current_material_amount, 0);
  assert.equal(row.process_type, '경량');
  assert.ok(!('id' in row || 'claim_id' in row));
  assert.equal(previous.current_quantity, 5);
  assert.equal(startClaimItems([previous], false)[0].previous_quantity, 0);
  assert.throws(() => startClaimItems([{ ...previous, cumulative_quantity: null }], true));
  assert.throws(() => startClaimItems([], true));
});

test('동일 품목 필터 후 붙여넣기와 수식 계산은 원래 행에 반영하고 전회 대비 금액을 구분한다', () => {
  const result = applyClaimSheetChanges(items, visible, [edit('c', '=E5-$G$5'), edit('a', '=I5/4')]);
  assert.equal(result[0].current_quantity, 20);
  assert.equal(result[1], items[1]);
  assert.equal(result[2].current_quantity, 80);
  assert.equal(result[2].cumulative_quantity, 100);
  const [row] = claimSheetRows(result, { amounts: new Map([['a', 1300]]) }, label => label);
  assert.equal(row.previous, 5999);
  assert.equal(row.current, 6000);
  assert.equal(row.delta, 4700);
  assert.equal(row.remaining, 18001);
  assert.equal(row.cumulative_rate, 11999 / 30000);
  assert.equal(applyClaimSheetChanges(result, [row], [edit('a', '')])[0].current_quantity, 0);
});

test('한도 초과, 잘못된 붙여넣기, 순환 수식은 부분 반영하지 않는다', () => {
  for (const bad of ['81', '1,2', '1.23456', '-3', '=I6', '=1/0', '=E50']) {
    assert.throws(() => applyClaimSheetChanges(items, visible, [edit('c', '7'), edit('a', bad)]), /I6/);
    assert.equal(items[2].current_quantity, 0);
  }
  assert.throws(() => applyClaimSheetChanges(items, visible, [edit('b', '3')]));
});
