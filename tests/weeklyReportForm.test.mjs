import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import {
  readWeeklyForm, readHighlights, visibleLineCount, WEEKLY_SECTIONS, writeWeeklyForm,
} from '../src/utils/weeklyReportForm.js';

test('기존 보고서는 금주 또는 차주의 마지막 입력 줄까지 펼치고 빈 줄 위치를 유지한다', () => {
  const saved = { publicNext: ['', '', '차주 기성 제출'], specialCurrent: ['', '', '', '', '안전 확인'] };
  const form = readWeeklyForm(saved);
  assert.deepEqual(WEEKLY_SECTIONS.map(s => visibleLineCount(form, s)), [3, 1, 1, 1, 1, 5]);
  assert.deepEqual(form.publicNext, saved.publicNext);
  assert.equal(form.specialCurrent[4], '안전 확인');
  form.publicNext[2] = '수정';
  assert.equal(saved.publicNext[2], '차주 기성 제출');
});

test('금주·차주 별표 선택 순서와 10건 제한을 지키고 삭제한 내용은 표시하지 않는다', () => {
  const form = readWeeklyForm();
  const ids = Object.keys(form).reverse().map(key => {
    form[key][0] = key;
    return key + ':0';
  });
  assert.deepEqual(readHighlights(form, ids).map(h => h.id), ids.slice(0, 10));
  form.specialNext[0] = '   ';
  form.specialCurrent[0] = '안전 점검';
  assert.deepEqual(readHighlights(form, ['missing:0', ...ids.slice(0, 3), ids[1]]), [
    { id: 'specialCurrent:0', text: '안전 점검' },
    { id: 'materialNext:0', text: 'materialNext' },
  ]);
});

test('주간업무보고 엑셀 원본의 B·E열 40칸과 주요보고 E8~E17을 저장 후 대조한다', async () => {
  const workbook = new ExcelJS.Workbook();
  const template = await readFile(new URL('../public/templates/주간업무보고.xlsx', import.meta.url));
  await workbook.xlsx.load(template);
  const form = readWeeklyForm();
  const expected = {};
  for (const [key, start] of Object.entries({ public: 19, progress: 23, meeting: 27, directive: 31, material: 35, special: 39 })) {
    for (const [suffix, col] of [['Current','B'], ['Next','E']]) {
      for (let i = 0; i < (key === 'special' ? 5 : 3); i++) {
        const text = key + suffix + i;
        form[key + suffix][i] = text;
        expected[col + (start + i)] = text;
      }
    }
  }
  const selected = Object.values(expected).reverse().slice(0, 10);
  writeWeeklyForm(workbook.worksheets[0], form, selected);
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(await workbook.xlsx.writeBuffer());
  const sheet = reopened.worksheets[0];
  for (const [cell, value] of Object.entries(expected)) assert.equal(sheet.getCell(cell).value, value, cell);
  selected.forEach((value, i) => assert.equal(sheet.getCell('E' + (i + 8)).value, value));
  writeWeeklyForm(sheet, {}, []);
  assert.equal(sheet.getCell('E17').value, '');
  assert.equal(sheet.getCell('B43').value, '');
});
