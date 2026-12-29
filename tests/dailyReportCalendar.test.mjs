import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatYYMMDD, reportDay, reportMonth, reportDateFromKey, normalizeDailyReportJob, reportSheetDates,
} from '../src/utils/dailyReportCalendar.js';

test('달력에 표시한 날짜와 업로드 날짜는 현지 연·월·일을 그대로 사용한다', () => {
  for (const key of ['00.01.01', '24.02.29', '26.12.31', '27.01.01', '99.12.31']) {
    assert.equal(formatYYMMDD(reportDateFromKey(key)), key);
  }
  for (const invalid of ['26.02.29', '26.12.32', '26.13.01', '26.01.00', '26.1.1', '', null]) {
    assert.equal(reportDateFromKey(invalid), null);
  }
});

test('일요일부터 토요일까지 한 주로 표시하고 월 앞뒤의 빈칸과 윤일을 구분한다', () => {
  const december = reportMonth(2026, 11, {}).cells;
  assert.equal(december.length, 35);
  assert.deepEqual(december.slice(0, 2), [null, null]);
  assert.equal(december[2].key, '26.12.01');
  assert.equal(december[32].key, '26.12.31');
  assert.deepEqual(december.slice(33), [null, null]);
  const august = reportMonth(2026, 7, {}).cells;
  assert.equal(august.length, 42);
  assert.equal(august[6].num, 1);
  assert.equal(reportMonth(2024, 1, {}).cells.filter(Boolean).length, 29);
  assert.equal(reportMonth(2026, 1, {}).cells.length, 28);
});

test('월 누계는 선택한 달의 날짜별 인원 합계로 연말과 연초에 서로 섞이지 않는다', () => {
  const data = {
    '26.11.30': { workers: [{}] },
    '26.12.01': { workers: [{ name: '가' }] },
    '26.12.31': { workers: [{ name: '가' }, { name: '나', day: 1, night: 1 }] },
    '27.01.01': { workers: [{ name: '다' }] },
  };
  const month = reportMonth(2026, 11, data);
  assert.equal(month.total, 3);
  assert.equal(reportMonth(2027, 0, data).total, 1);
  for (const cell of month.cells.filter(Boolean)) {
    assert.equal(cell.count, reportDay(reportDateFromKey(cell.key), data).rows.length);
  }
});

test('주야간 공수와 인원 수를 구분하고 같은 이름의 서로 다른 행과 수정 대상 순서를 유지한다', () => {
  const workers = Object.freeze([
    Object.freeze({ job: '경량골조', process: '경량골조', name: '김현장', work_content: '조립', day: '1', night: 0.5 }),
    Object.freeze({ job: '경량석고', process: '석고 시공', name: '김현장', day: 0, night: 1 }),
    Object.freeze({ job: '먹메김', name: '이현장', day: 0.5, night: 0 }),
    Object.freeze({ job: '천정', name: '오현장' }),
  ]);
  const result = reportDay(new Date(2026, 11, 23), { '26.12.23': { workers } });
  assert.equal(result.date, '26.12.23');
  assert.equal(result.dayName, '수');
  assert.equal(result.rows.length, 4);
  assert.equal(result.rows[0].workContent, '조립');
  assert.equal(result.rows[1].process, '석고 시공');
  assert.equal(result.dayTotal, 2.5);
  assert.equal(result.nightTotal, 1.5);
  assert.deepEqual(result.jobs, [['경량벽체', 2], ['먹매김', 1], ['세대천정', 1]]);
  assert.equal(normalizeDailyReportJob(' 비규격 '), '비규격');
});

test('빈 일보, 작업 없음, 마감 취소 후 다시 명단이 입력된 날을 구분한다', () => {
  const data = {
    '26.12.01': { workers: [], todayTask: ' 작업없음 ' },
    '26.12.02': { workers: [{ day: 0, night: 1 }], todayTask: '작업없음' },
    '26.12.03': { workers: null },
  };
  const { cells, total } = reportMonth(2026, 11, data);
  assert.deepEqual(cells.filter(Boolean).slice(0, 4).map(c => c.noWork), [true, false, false, false]);
  assert.equal(total, 1);
  const empty = reportDay(new Date(2026, 11, 4), data);
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.dayTotal + empty.nightTotal, 0);
  assert.equal(reportDay(new Date(2026, 11, 1), data).noWork, true);
});

test('daily sheets descend to the first day, using the Korean work date and real month end', () => {
  const today = new Date(2026, 11, 29);
  const days = date => reportSheetDates(date, today).map(item => item.getDate());
  assert.deepEqual(days(new Date(2026, 11, 3)), Array.from({ length: 29 }, (_, i) => 29 - i));
  assert.equal(days(new Date(2024, 1, 1)).length, 29);
  assert.equal(days(new Date(2026, 1, 1)).length, 28);
  assert.equal(days(new Date(2026, 11, 30))[0], 30);
  assert.deepEqual(days(new Date(2027, 0, 1)), [1]);
});
