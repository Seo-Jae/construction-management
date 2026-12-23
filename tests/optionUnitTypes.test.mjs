import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fetchProjectUnitTypes } from '../src/utils/projectUnitTypes.js';
import {
  createSelectionOptionWorkbook, parseSelectionOptionWorkbookFile,
} from '../src/utils/optionSelectionExcel.js';

function mockRegister(getPage) {
  return {
    from(name) { assert.equal(name, 'project_unit_types'); return this; },
    select() { return this; },
    eq(key, name) {
      assert.deepEqual([key, name], ['project_name', '테스트 현장']);
      return this;
    },
    order() { return this; },
    range: getPage,
  };
}

test('동·호수별 타입은 현장별로 마지막 페이지까지 읽고 같은 호수의 다른 동을 구분한다', async () => {
  const data = Array.from({ length: 1275 }, (_, i) => ({
    building: i < 1000 ? ' 101 ' : '102동',
    unit: String(201 + (i % 1000)).padStart(4, '0') + '호',
    unit_type: i < 1000 ? ' 84B ' : '101',
  }));
  const pages = [];
  const client = mockRegister((start, end) => {
    pages.push([start, end]);
    return { data: data.slice(start, end + 1) };
  });
  const types = await fetchProjectUnitTypes(client, '테스트 현장');
  assert.deepEqual(pages, [[0, 999], [1000, 1999]]);
  assert.equal(Object.keys(types).length, 1275);
  assert.equal(types['101동-201'], '84B');
  assert.equal(types['102동-201'], '101');
  assert.equal(types['102동-475'], '101');
});

test('타입 조회에 실패하면 일부 세대만 채운 양식으로 진행하지 않는다', async () => {
  const client = mockRegister(start => start
    ? { error: new Error('조회 실패') }
    : { data: Array(1000).fill({ building: '101동', unit: '201', unit_type: '84A' }) });
  await assert.rejects(fetchProjectUnitTypes(client, '테스트 현장'), /조회 실패/);
});

test('선택옵션 양식에 필로티·병합을 반영하고 C열, 숨김 연결정보, 재업로드 타입을 대조한다', async () => {
  const templateBuffer = await readFile(new URL('../public/templates/selection_option_template.xlsx', import.meta.url));
  const projectName = '테스트 현장';
  const buildingConfigs = {
    '101동': {
      floors: 3, unitsPerFloor: 3, pilotiFloors: [1], aliasUnits: { 2: { 3: 2 } },
      unitTypes: { 2: '68B' }, floorUnitTypes: { 3: { 2: '특수층' } },
    },
    '102동': { floors: 2, unitsPerFloor: 1, pilotiFloors: [1] },
  };
  const unitTypeData = {
    '101동-201': '84B', '101동-202': '84A', '101동-301': '68A', '102동-201': '101',
  };
  const selectionDocument = {
    optionNames: ['중문'],
    units: { '101동-201': { selectedOptions: ['중문'] } },
    unitInfo: {
      '101동-201': { building: '101동', unit: '201', unitType: '미지정' },
      '101동-301': { building: '101동', unit: '301', unitType: '수정한 타입' },
      '102동-201': { building: '102동', unit: '201', unitType: '' },
    },
  };
  const { workbook, rowCount } = await createSelectionOptionWorkbook({
    templateBuffer, projectName, buildingConfigs, selectionDocument, unitTypeData,
  });
  const sheet = workbook.getWorksheet('유상옵션');
  const meta = workbook.getWorksheet('_옵션시스템정보');
  const expected = ['84B', '68B', '수정한 타입', '특수층', '미지정', '101'];
  assert.equal(rowCount, expected.length);
  assert.equal(sheet.getCell('D6').value, '선택');
  assert.deepEqual(expected.map((_, i) => sheet.getCell('C' + (6 + i)).value), expected);
  assert.deepEqual(expected.map((_, i) => meta.getCell('G' + (8 + i)).value), expected);
  const file = new File([await workbook.xlsx.writeBuffer()], '옵션.xlsx');
  const result = await parseSelectionOptionWorkbookFile({ file, projectName, buildingConfigs });
  assert.deepEqual(result.selectionDocument.units, selectionDocument.units);
  assert.equal(result.selectionDocument.unitInfo['102동-201'].unitType, '101');
  assert.equal(result.selectionDocument.unitInfo['101동-201'].unitType, '84B');
});
