import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { LOCATION_STANDARDS, PROCESS_STANDARDS } from '../src/config/laborStatementStandards.js';
import { populateClaimTemplate, parseStandardClaimWorkbook, writeClaimTemplate } from '../src/utils/progressClaimTemplate.js';
import { applyClaimSheetChanges, claimSheetRows, restoreClaimFormulas, serializeClaimFormulas, startClaimItems } from '../src/utils/claimWorksheet.js';
import { evaluateExpression } from '../src/utils/workbookExpression.js';

const create = (contractRows = [], previousBySourceKey = new Map(), includeCurrent = false) => {
  const workbook = new ExcelJS.Workbook();
  populateClaimTemplate(workbook, {
    projectName: '검증 현장', claimNo: 2, baseMonth: '2026-12', contractVersionLabel: '최초계약',
    contractRows, previousBySourceKey, includeCurrent,
  });
  return workbook;
};
const reopen = async workbook => {
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(await writeClaimTemplate(workbook));
  return saved;
};
const parse = workbook => parseStandardClaimWorkbook(workbook).items;

function checkGuide(sheet, row) {
  assert.equal(sheet.views[0].state, 'frozen');
  assert.equal(sheet.views[0].xSplit, 3);
  assert.equal(sheet.views[0].ySplit, 6);
  for (const [col, items] of [['B', LOCATION_STANDARDS], ['C', PROCESS_STANDARDS]]) {
    const validation = sheet.getCell(col + row).dataValidation;
    assert.equal(validation.showInputMessage, true);
    assert.ok(validation.prompt.length <= 255);
    assert.deepEqual(validation.prompt.split('\n'), items.map(({code, label}) => code + '  ' + label));
  }
  assert.ok(!sheet.getCell('D' + row).dataValidation.showInputMessage);
}

function checkCurrentRange(sheet, lastRow) {
  assert.equal(sheet.rowCount, lastRow);
  function checkEdge(address, side) {
    const edge = sheet.getCell(address).border?.[side];
    assert.equal(edge?.style, 'medium', address + ' ' + side);
    assert.equal(edge?.color?.argb, 'FFE02121', address + ' ' + side);
  }
  checkEdge('U5', 'top');
  checkEdge('U5', 'left');
  for (const col of 'UVWXY') {
    checkEdge(col + lastRow, 'bottom');
  }
  for (let r = 6; r <= lastRow; r++) {
    checkEdge('U' + r, 'left');
    checkEdge('Y' + r, 'right');
    if (r === 6) continue;
    for (const col of 'UVWXY') {
      const cell = sheet.getCell(col + r);
      assert.equal(cell.fill?.pattern, 'solid', cell.address);
      assert.equal(cell.fill?.fgColor?.argb, 'FFFFF2CC', cell.address);
    }
    for (const col of 'TZ') {
      assert.notEqual(sheet.getCell(col + r).fill?.fgColor?.argb, 'FFFFF2CC', col + r);
    }
  }
}

function checkItemLayout(sheet, row) {
  assert.equal(sheet.getRow(row).height, 19.5);
  assert.equal(sheet.getCell('F' + row).alignment.shrinkToFit, true);
  for (let col = 8; col <= 30; col++) {
    assert.equal(sheet.getColumn(col).width, [8, 16, 21, 26].includes(col) ? 13 : 16);
  }
}

const priorItems = count => Array.from({ length: count }, (_, i) => ({
  source_key: 'wall-' + i, item_name: '경량벽체칸막이 ' + i, specification: '100T', unit: 'M2',
  classification: 'L01 / P05', contract_quantity: 100, sort_order: i + 1, cumulative_quantity: 20,
  material_unit_price: 100, labor_unit_price: 200, expense_unit_price: 0,
  cumulative_material_amount: 2000, cumulative_labor_amount: 4000, cumulative_expense_amount: 0,
}));
const edit = (i, value) => ({ id: 'wall-' + i, key: 'current_quantity', value });
const view = items => claimSheetRows(items, () => '');
const reload = items => restoreClaimFormulas(JSON.parse(JSON.stringify(serializeClaimFormulas(items))));

test('520개 품목 저장·재조회·회차 이동 후 금회 수식과 누계 및 마지막 행 서식을 내보낸다', async () => {
  const prior = priorItems(520);
  const rows = startClaimItems(prior, true).map((row, i) => ({ ...row, source_key: prior[i].source_key }));
  const changes = rows.map((_, i) => edit(i, '=$O$6+' + i % 5));
  changes[0] = edit(0, '=SUM(E6,G6,I6)/100');
  changes[499] = edit(499, '=$O$6+2');
  changes[519] = edit(519, '=SUM(O6:O7)+O505');
  const draft = reload(applyClaimSheetChanges(rows, view(rows), changes));
  const saved = reload(applyClaimSheetChanges(draft, view(draft), [edit(0, 5)]));
  const reopened = reload(applyClaimSheetChanges(saved, view(saved), [edit(0, 10)]));
  const next = startClaimItems(reopened, true);
  const payload = serializeClaimFormulas(reopened);
  const wb = await reopen(create(payload, new Map(), true));
  const sheet = wb.getWorksheet('기성입력양식');
  checkCurrentRange(sheet, 526);
  assert.equal(sheet.getCell('AF526').value, 'wall-519');
  assert.equal(sheet.getCell('U7').value, 10);
  assert.match(sheet.getCell('U8').formula, /\$U\$7/);
  assert.match(sheet.getCell('U526').formula, /SUM\(U7:U8\)\+U506/);
  const imported = parse(wb);
  assert.equal(imported.length, 520);
  for (let i = 0; i < 520; i++) {
    const r = i + 7;
    const qty = i === 519 ? 33 : i === 499 ? 12 : 10 + i % 5;
    assert.equal(next[i].previous_quantity, 20 + qty);
    assert.equal(next[i].current_quantity, 0);
    assert.equal(imported[i].current_quantity, qty);
    assert.equal(sheet.getCell('P' + r).value, 20);
    assert.equal(sheet.getCell('Y' + r).result, qty * 300);
    assert.equal(sheet.getCell('AD' + r).result, (20 + qty) * 300);
    assert.equal(sheet.getCell('AE' + r).result, (20 + qty) / 100);
    if (i) {
      assert.equal(payload[i].quantity_formula.text, changes[i].value);
      const f = sheet.getCell('U' + r).formula;
      assert.equal(evaluateExpression('=' + f, ref => {
        const cell = sheet.getCell(ref.replaceAll('$', ''));
        return cell.result ?? cell.value;
      }), qty, 'U' + r);
    }
  }
  assert.equal(imported.reduce((sum, x) => sum + x.current_labor_amount + x.current_material_amount, 0), 1877100);
});

test('필터에서 입력한 범위, 단가 합계, 잔여수량, 조정액과 0원 수식을 보존한다', async () => {
  const prior = priorItems(5);
  const rows = startClaimItems(prior, true).map((row, i) => ({ ...row, source_key: prior[i].source_key }));
  const visible = view([rows[0], rows[2], rows[3], rows[4]]);
  const changed = applyClaimSheetChanges(rows, visible, [
    edit(0, 3), edit(2, '=P6/K6+1'), edit(3, '=SUM(O6:O7)+S6/10'), edit(4, '=COLUMN(O6)-15'),
  ]);
  changed[1].current_labor_amount = 1;
  changed[1].cumulative_labor_amount = 4001;
  const wb = await reopen(create(serializeClaimFormulas(reload(changed)), new Map(), true));
  const sheet = wb.getWorksheet('기성입력양식');
  assert.equal(sheet.getCell('U9').result, 4);
  assert.match(sheet.getCell('U9').formula, /Y7\/\(I7\+J7\+K7\)/);
  assert.equal(sheet.getCell('U10').result, 14.7);
  assert.doesNotMatch(sheet.getCell('U10').formula, /STACK|#REF!/);
  assert.match(sheet.getCell('U10').formula, /_SYSTEM/);
  assert.equal(sheet.getCell('U11').result, 0);
  assert.equal(sheet.getCell('Y11').result, 0);
  assert.equal(sheet.getCell('W8').result, 1);
  assert.match(sheet.getCell('W8').formula, /IF\(AND\(U8=0,J8=200\),1,U8\*J8\)/);
  assert.equal(sheet.getCell('AD8').result, 6001);
});

test('최초계약 L/P 코드 선택, 수식, 옵션, 품목 키를 보존하고 유효하지 않은 구분을 거부한다', async () => {
  const wb = await reopen(create());
  const sheet = wb.getWorksheet('기성입력양식');
  assert.equal(sheet.getColumn('AF').hidden, true);
  assert.equal(sheet.getCell('B8').dataValidation.formulae[0], '"L01,L02,L03,L04,L05,L06"');
  assert.match(sheet.getCell('C507').dataValidation.formulae[0], /P19,P20"/);
  assert.deepEqual(wb.worksheets.filter(s => s.state === 'visible').map(s => s.name), ['기성입력양식']);
  assert.deepEqual(['A5','H5','P5','U5','Z5'].map(ref => sheet.getCell(ref).value),
    ['품목정보','계약내역','전회누계','금회기성','누계기성']);
  checkCurrentRange(sheet, 507);
  for (const r of [8, 256, 507]) {
    checkGuide(sheet, r);
    checkItemLayout(sheet, r);
    const row = sheet.getRow(r);
    for (const [col, formula] of Object.entries({
      L: 'H#*I#', M: 'H#*J#', N: 'H#*K#', O: 'SUM(L#:N#)', T: 'SUM(Q#:S#)',
      V: 'U#*I#', W: 'U#*J#', X: 'U#*K#', Y: 'SUM(V#:X#)', Z: 'P#+U#',
      AA: 'Q#+V#', AB: 'R#+W#', AC: 'S#+X#', AD: 'SUM(AA#:AC#)', AE: 'IF(O#=0,0,AD#/O#)',
    })) assert.equal(row.getCell(col).formula, formula.replaceAll('#', String(r)));
  }
  const row = sheet.getRow(8);
  ['L01', 'P05', '확장', '경량벽체칸막이', '100T', 'M2', 100, 101, 202, 30]
    .forEach((v, i) => { row.getCell(2 + i).value = v; });
  row.getCell('U').value = 12.5;
  const [item] = parse(await reopen(wb));
  assert.equal(item.classification, 'L01 / P05');
  assert.equal(item.option_type, '확장');
  assert.equal(item.specification, '100T');
  assert.equal(item.unit, 'M2');
  assert.equal(item.process_type, '');
  assert.equal(item.source_key, row.getCell('AF').value);
  assert.equal(item.contract_material_amount, 10100);
  assert.equal(item.current_quantity, 12.5);
  assert.equal(item.current_labor_amount, 2525);
  assert.equal(item.cumulative_rate, 0.125);
  row.getCell('C').value = 'P21';
  assert.throws(() => parse(wb), /8행 C열/);
  row.getCell('C').value = 'P04';
  row.getCell('B').value = '';
  assert.throws(() => parse(wb), /8행 B열/);
  sheet.getCell('B6').value = '구분';
  assert.throws(() => parse(wb), /열 순서/);
});

test('기존 타입 및 원 단위 조정액을 유지하고 전회 누계와 금회 기성을 한 번씩만 합산한다', async () => {
  const item = { source_key: 'a', classification: '84A', item_name: '합지공사', specification: '90T', unit: 'M2',
    contract_quantity: 100, material_unit_price: 100, labor_unit_price: 200, expense_unit_price: 30,
    contract_material_amount: 9999, process_type: '단열 + 합지' };
  const prior = { cumulative_quantity: 20, cumulative_material_amount: 1999, cumulative_labor_amount: 4000, cumulative_expense_amount: 600 };
  const wb = await reopen(create([item, { ...item, source_key: 'b', classification: 'L03 / P05' },
    { ...item, source_key: 'c', classification: '부속동', item_name: '기존 특수품목' }], new Map([['a', prior]])));
  const sheet = wb.getWorksheet('기성입력양식');
  assert.deepEqual(sheet.getRow(7).values.slice(2, 4), ['L01', 'P04']);
  checkCurrentRange(sheet, 9);
  checkItemLayout(sheet, 7);
  checkGuide(sheet, 7);
  assert.deepEqual(sheet.getRow(8).values.slice(2, 4), ['L03', 'P05']);
  sheet.getCell('U7').value = 5;
  const [a, b, c] = parse(await reopen(wb));
  assert.equal(a.classification, '84A');
  assert.equal(a.contract_material_amount, 9999);
  assert.equal(a.previous_quantity, 20);
  assert.equal(a.cumulative_quantity, 25);
  assert.equal(a.cumulative_material_amount, 2499);
  assert.equal(a.cumulative_labor_amount, 5000);
  assert.equal(a.cumulative_expense_amount, 750);
  assert.equal(a.cumulative_rate, 8249 / 32999);
  assert.equal(b.classification, 'L03 / P05');
  assert.equal(b.previous_quantity, 0);
  assert.equal(c.classification, '부속동');
  sheet.getCell('C7').value = 'P03';
  assert.equal(parse(wb)[0].classification, 'L01 / P03 · 84A');
});

test('구 버전 기성파일은 B열 구분과 T열 금회수량, AE열 품목 키를 읽는다', async () => {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('기성입력양식');
  wb.addWorksheet('_SYSTEM').addRows([['template_id', 'CM_PROGRESS_CLAIM_TEMPLATE'], ['template_version', '1']]);
  sheet.getRow(7).values = [1, '공용', '기본', '먹매김', '마감', 'M2', 100, 20, 40, 10];
  sheet.getCell('O7').value = 11;
  sheet.getCell('T7').value = 6;
  sheet.getCell('AE7').value = 'existing';
  const [item] = parse(await reopen(wb));
  assert.equal(item.classification, '공용');
  assert.equal(item.source_key, 'existing');
  assert.equal(item.current_quantity, 6);
  assert.equal(item.cumulative_quantity, 17);
  assert.equal(item.current_material_amount, 120);
});
