import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { fileURLToPath } from 'node:url';
import { attendanceCells, reportAttendance } from '../src/utils/dailyReportAttendance.js';

const reports = {
  '26.12.21': { workers: [
    { name: '가', job: '직영', process: '하자보수', day: 1, night: 1 },
    { name: '나', job: '직영' }, { name: '다', job: '목공' },
  ] },
  '26.12.22': { workers: [{ name: '라', job: '도장' }] },
  '26.11.30': { workers: [{ name: '마', job: '철거' }] },
  '26.12.12': { workers: [{ name: '바', job: '경량석고' }] },
  '26.12.01': { workers: [
    { name: '사', job: '경량골조', sequence: 31 }, { name: '아', job: '단열', sequence: 1 },
    ...Array.from({ length: 28 }, (_, i) => ({ name: String(i), job: '직영' })),
  ] },
};

test('월내 최초 출역일과 원본 NO 순서로 집계하고 공수, 세부 공정, 타월, 이후 일자는 제외한다', () => {
  const rows = reportAttendance('26.12.21', reports);
  assert.deepEqual(rows.map(r => [r.job, r.today, r.previous, r.total]), [
    ['소장', 0, 0, 0], ['관리자', 0, 0, 0], ['직영', 2, 28, 30],
    ['단열', 0, 1, 1], ['경량벽체', 0, 2, 2], ['목공', 1, 0, 1],
  ]);
  assert.equal(reports['26.12.01'].workers[0].sequence, 31);
  assert.equal(reportAttendance('26.12.20', reports).length, 5);
  assert.equal(reportAttendance('27.01.01', reports).length, 3);
});

test('일별 양식에 금일, 전일, 누계와 수식을 기록하고 사용하지 않는 기본 공종을 지운다', async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(fileURLToPath(new URL('../public/templates/출력일보.xlsx', import.meta.url)));
  const sheet = book.worksheets[0];
  const summary = attendanceCells(reportAttendance('26.12.21', reports), 57);
  for (const [address, value] of Object.entries(summary)) sheet.getCell(address).value = value;
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(await book.xlsx.writeBuffer());
  const cell = address => reopened.worksheets[0].getCell(address);
  assert.equal(cell('C10').result, 2);
  assert.equal(cell('E10').value, 28);
  assert.equal(cell('F10').result, 30);
  assert.equal(cell('B13').value, '목공');
  assert.equal(cell('H8').value, null);
  assert.match(cell('I8').formula, /IF\(H8="",0,/);
  assert.match(cell('C13').formula, /\$H\$18:\$H\$57/);
});

test('14칸을 넘겨도 화면 집계에는 공종을 모두 유지하고 인쇄용 마지막 칸에는 나머지를 합산한다', () => {
  const workers = Array.from({ length: 11 }, (_, i) => ({ job: '공종' + i, name: String(i) }));
  const rows = reportAttendance('26.12.02', {
    '26.12.01': { workers }, '26.12.02': { workers: [{ name: '가', job: '추가' }, ...workers] },
  });
  assert.equal(rows.length, 15);
  const cells = attendanceCells(rows, 47, ['261201', '261202']);
  assert.equal(cells.H14, '기타(합산)');
  assert.equal(cells.I14.result, 2);
  assert.equal(cells.K14.result, 1);
  assert.equal(cells.L14.result, 3);
});
