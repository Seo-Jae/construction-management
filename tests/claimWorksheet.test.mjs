import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyClaimSheetChanges, claimColumns, claimSheetRows, startClaimItems, claimQuantityColumn, claimProcessColumn,
  restoreClaimFormulas, serializeClaimFormulas,
} from '../src/utils/claimWorksheet.js';
import { workbookLayout, positionWorksheetHeaders, worksheetCellAddress, excelColumn } from '../src/utils/laborWorkbookLayout.js';
import { formatCell } from '../src/utils/laborSheetFormatting.js';

const previous = {
  claim_id: 'old', id: 'old-row', classification: '세대', item_name: '벽체', specification: '100T',
  process_type: '경량', unit: 'M2', contract_quantity: 100, material_unit_price: 100,
  labor_unit_price: 200, expense_unit_price: 0, contract_material_amount: 10000,
  contract_labor_amount: 20000, contract_expense_amount: 0, current_quantity: 5,
  cumulative_quantity: 20, cumulative_material_amount: 1999, cumulative_labor_amount: 4000, cumulative_expense_amount: 0,
};
const items = ['a', 'b', 'c'].map(source_key => ({ ...startClaimItems([previous], true)[0], source_key }));
const visible = claimSheetRows([items[2], items[0]], label => label);
const edit = (id, value) => ({ id, key: 'current_quantity', value });

test('기성 시트는 구분 없이 계약 수량과 비용별 단가·금액을 표시하고 금회 수량만 수정한다', () => {
  const layout = workbookLayout('claim', claimColumns, '2026-11', false);
  assert.equal(layout.firstRow, 6);
  assert.equal(layout.allPhysicalColumns.length, 22);
  const headers = positionWorksheetHeaders(layout.headers, 3, claimColumns.map((_, i) => i));
  const covered = new Set();
  for (const cell of headers.flat()) {
    assert.notEqual(cell.label, '구분');
    for (let r = cell.row; r <= cell.lastRow; r++) {
      for (let c = cell.column; c <= cell.lastColumn; c++) covered.add(r + ',' + c);
    }
  }
  assert.equal(covered.size, 22 * 3);
  assert.deepEqual(headers[1].map(cell => [cell.label, cell.column, cell.lastColumn]),
    [['수량', 3, 3], ['재료비', 4, 5], ['노무비', 6, 7], ['경비', 8, 9], ['합계', 10, 11]]);
  assert.deepEqual(headers[2].slice(0, 8).map(cell => cell.label), Array(4).fill(['단가', '금액']).flat());
  assert.deepEqual(claimColumns.filter(c => !c.readonly), [claimColumns[14]]);
  assert.equal(claimQuantityColumn, 'O');
  assert.equal(claimColumns[14].defaultFormat.fill, '#fff4cc');
  assert.equal(claimColumns[15].defaultFormat.fill, claimColumns[14].defaultFormat.fill);
  assert.equal(claimColumns[15].readonly, true);
  assert.equal(claimProcessColumn, 'V');
  assert.equal(claimColumns[21].key, 'processLabel');
  assert.throws(() => applyClaimSheetChanges(items, visible, [{ ...edit('a', 3), key: 'contract_quantity' }]));
});

test('기본 E~J 그룹을 접어도 원본 주소와 병합 머리글을 유지한다', () => {
  const layout = workbookLayout('claim', claimColumns, '2026-11');
  const indices = layout.physicalColumns.map(c => c.index);
  assert.equal(indices.map(excelColumn).join(''), 'ABCDKLMNOPQRSTUV');
  assert.equal(layout.allPhysicalColumns.length, 22);
  assert.equal(worksheetCellAddress(layout, layout.physicalColumns[8], 1), 'O7');
  const headings = positionWorksheetHeaders(layout.headers, 3, indices);
  assert.deepEqual(headings[1].map(c => [c.label,c.column,c.lastColumn]), [['수량',3,3],['합계',10,11]]);
  assert.equal(headings[0].find(c => c.label === '계약내역').span, 3);
  assert.equal(headings[2].find(c => c.tone.includes('lw-current-current')).column, 14);
});

test('금회기성 외곽선은 E~J 그룹을 접고 펼쳐도 O·P 두 열에만 적용된다', () => {
  for (const collapsed of [true, false]) {
    const layout = workbookLayout('claim', claimColumns, '2026-11', collapsed);
    const highlighted = layout.physicalColumns.filter(p => p.columns[0].bodyClass);
    assert.deepEqual(highlighted.map(p => [excelColumn(p.index), p.columns[0].bodyClass]), [
      ['O', 'lw-current-current'], ['P', 'lw-current-currentAmount'],
    ]);
    assert.ok(highlighted.every(p => p.columns[0].defaultFormat.fill === '#fff4cc'));
    assert.equal(layout.headers[0].filter(h => h.tone?.includes('lw-current-heading')).length, 1);
  }
});

test('비용 열을 접거나 펼쳐도 기성 단가와 금액, 수량은 각각 같은 기본 너비를 사용한다', () => {
  const sheet = workbookLayout('claim', claimColumns, '2026-11', false);
  assert.equal(sheet.rowHeight, 26);
  const widths = letters => [...letters].map(letter => sheet.allPhysicalColumns[letter.charCodeAt(0) - 65].width);
  assert.deepEqual(new Set(widths('EFGHIJKLNPRT')), new Set([130]));
  assert.deepEqual(new Set(widths('DMOQS')), new Set([95]));
});

test('품명과 규격은 한 줄 고정, D~T는 회계 정수, U는 백분율로 표시한다', () => {
  assert.ok(claimColumns.every(c => !c.autoHeight));
  assert.ok(claimColumns.slice(0, 2).every(c => !c.defaultFormat.wrap && c.defaultFormat.shrink));
  for (const c of claimColumns.slice(3, 20)) {
    assert.equal(c.defaultFormat.numberFormat, 'accounting');
    const show = value => formatCell(value, c.defaultFormat, c.numeric);
    assert.equal(show(0), '-');
    assert.equal(show('0.00'), '-');
    assert.equal(show(''), '');
    assert.equal(show('1,234.56'), '1,235');
    assert.equal(show('혼합'), '혼합');
  }
  assert.equal(formatCell(0, claimColumns[20].defaultFormat, true), '0.00%');
  const result = applyClaimSheetChanges(items, visible, [edit('c', '12.3456')]);
  assert.equal(result[2].current_quantity, 12.3456);
  assert.equal(formatCell(result[2].current_quantity, claimColumns[14].defaultFormat, true), '12');
});

test('계약 합계 단가와 금액은 각각 더하며 기존 원 단위 조정과 구분 정보는 보존한다', () => {
  const item = { ...items[0], material_unit_price: '100.25', expense_unit_price: '20',
    contract_material_amount: 10024, contract_expense_amount: 2000 };
  const [row] = claimSheetRows([item], label => label);
  assert.deepEqual(claimColumns.slice(4, 12).map(column => row[column.key]),
    ['100.25', 10024, 200, 20000, '20', 2000, 320.25, 32024]);
  assert.equal(row.original.classification, '세대');
  assert.equal(row.original.contractUnitPrice, undefined);
  assert.equal(applyClaimSheetChanges([item], [row], [edit('a', '=K6-E6-G6')])[0].current_quantity, 20);
  assert.equal(claimSheetRows([{ ...item, labor_unit_price: '혼합' }], label => label)[0].contractUnitPrice, '혼합');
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

test('동일 품목 필터 후 붙여넣기와 수식 계산은 원래 행에 반영하고 전회 누계와 금회 금액을 구분한다', () => {
  const result = applyClaimSheetChanges(items, visible, [edit('c', '=D6-$M$6'), edit('a', '=O6/4')]);
  assert.equal(result[0].current_quantity, 20);
  assert.equal(result[1], items[1]);
  assert.equal(result[2].current_quantity, 80);
  assert.equal(result[2].cumulative_quantity, 100);
  const shown = claimSheetRows(result, label => label);
  const [row] = shown;
  assert.equal(row.previous, 5999);
  assert.equal(row.current, 6000);
  assert.equal(row.remaining, 18001);
  assert.equal(row.cumulative_rate, 11999 / 30000);
  assert.equal(applyClaimSheetChanges(result, shown, [edit('b', '=P6/K6')])[1].current_quantity, 20);
  assert.equal(applyClaimSheetChanges(result, [row], [edit('a', '')])[0].current_quantity, 0);
});

test('접힌 비용 열과 절대참조·범위·금회 금액 수식이 연쇄 계산되고 계약 원본에는 수식이 섞이지 않는다', () => {
  const view = list => claimSheetRows(list, x => x);
  const first = applyClaimSheetChanges(items, view(items), [
    edit('c', '=SUM(O6:O7)'), edit('b', '=P6/$K$6+1'), edit('a', '=SUM(E6,G6,I6)/100'),
  ]);
  assert.deepEqual(first.map(i => i.current_quantity), [3, 4, 7]);
  const second = applyClaimSheetChanges(first, view([first[0]]), [edit('a', '=2*(4+1)')]);
  assert.deepEqual(second.map(i => i.current_quantity), [10, 11, 21]);
  assert.equal(view(second)[2].current, 6300);
  assert.equal(view(second)[1]._formulas.current_quantity, '=P6/$K$6+1');
  assert.doesNotMatch(JSON.stringify(second), /SUM|rowIds|_formulas/);
  assert.throws(() => applyClaimSheetChanges(second, view(second), [edit('a', '=O8')]), /순환 참조/);
  assert.throws(() => applyClaimSheetChanges(second, view(second), [edit('a', 45)]), /계약 수량/);
  const replaced = applyClaimSheetChanges(second, view(second), [edit('b', '11'), edit('a', '1')]);
  assert.deepEqual(replaced.map(i => i.current_quantity), [1, 11, 12]);
  assert.equal(view(replaced)[1]._formulas, undefined);
});

const save = list => JSON.parse(JSON.stringify(serializeClaimFormulas(list)));
const view = list => claimSheetRows(list, x => x);

test('기성 회차와 임시본을 JSON으로 재조회한 후 수식·범위·금액이 다시 계산된다', () => {
  const saved = save(applyClaimSheetChanges(items, view(items), [
    edit('a', '=SUM(E6,G6,I6)/100'), edit('b', '=P6/$K$6+1'), edit('c', '=SUM(O6:O7)'),
  ]));
  assert.deepEqual(saved[1].quantity_formula, { text: '=P6/$K$6+1', bindings: { 6: 'a' } });
  assert.deepEqual(saved.map(i => i.current_quantity), [3, 4, 7]);
  const loaded = restoreClaimFormulas(saved);
  assert.deepEqual(view(loaded).map(r => r._formulas.current_quantity), saved.map(i => i.quantity_formula.text));
  assert.throws(() => applyClaimSheetChanges(loaded, view(loaded), [edit('a', '=O8')]), /순환 참조/);
  const edited = applyClaimSheetChanges(loaded, view(loaded), [edit('a', 10)]);
  const reopened = restoreClaimFormulas(save(edited));
  assert.equal(view(reopened)[0]._formulas, undefined);
  assert.deepEqual(reopened.map(i => i.current_quantity), [10, 11, 21]);
  assert.equal(view(reopened)[2].current, 6300);
  assert.equal(view(reopened)[2].cumulative, 12299);
  assert.equal(view(reopened)[2].remaining, 17701);
  assert.equal(view(reopened)[2].cumulative_rate, 12299 / 30000);
  assert.ok(startClaimItems(saved, true).every(i => i.current_quantity === 0 && !i.quantity_formula));
  assert.deepEqual(restoreClaimFormulas(items.map(i => ({ ...i, quantity_formula: null }))), items);
});

test('필터에서 입력한 참조는 품목 키 정규화와 정렬 후에도 원래 품목을 가리킨다', () => {
  const edited = applyClaimSheetChanges(items, visible, [edit('c', 5), edit('a', '=$O$6*2')]);
  assert.throws(() => serializeClaimFormulas(edited.slice(0, 2)), /제외되는 품목/);
  const saved = save(edited);
  assert.throws(() => restoreClaimFormulas(saved.slice(0, 2)), /참조할 품목/);
  const loaded = restoreClaimFormulas(saved.map(i => ({ ...i, source_key: 'new-' + i.source_key })), saved);
  assert.equal(view(loaded)[0]._formulas.current_quantity, '=$O$8*2');
  assert.equal(view([loaded[2], loaded[0]])[1]._formulas.current_quantity, '=$O$6*2');
  assert.equal(view([loaded[0]])[0]._formulas, undefined);
  const next = applyClaimSheetChanges(loaded, view(loaded), [edit('new-c', 11)]);
  assert.deepEqual(next.map(i => i.current_quantity), [22, 0, 11]);
});

test('기성 수식은 필터 변경 후에도 다른 품목으로 바뀌지 않는다', () => {
  const first = applyClaimSheetChanges(items, visible, [edit('c', 5), edit('a', '=O6*2')]);
  const second = applyClaimSheetChanges(first, claimSheetRows(first, x => x), [edit('c', 8)]);
  assert.deepEqual(second.map(i => i.current_quantity), [16, 0, 8]);
});

test('한도 초과, 잘못된 붙여넣기, 순환 수식은 부분 반영하지 않는다', () => {
  for (const bad of ['81', '1,2', '1.23456', '-3', '=O7', '=1/0', '=D50', '=W6', '=AA6', '=AD6']) {
    assert.throws(() => applyClaimSheetChanges(items, visible, [edit('c', '7'), edit('a', bad)]), /O7/);
    assert.equal(items[2].current_quantity, 0);
  }
  assert.throws(() => applyClaimSheetChanges(items, visible, [edit('b', '3')]));
});
