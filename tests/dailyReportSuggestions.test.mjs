import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyReportSuggestions, dailyWorkerOptions, isDailyReportJob, matchesDailyChoice, processChoices, workerAutocompleteCommitValue,
} from '../src/utils/dailyReportSuggestions.js';

test('history, aliases and site processes cannot expand the company list in A, but C keeps its suggestions', () => {
  const reports = { '26.12.08': { workers: [
    { job: '경량골조', process: '임시공정' }, { job: '목공', process: '직영' }, { job: '단열' },
  ] } };
  const options = dailyWorkerOptions(reports, ['경량석고', '1차몰딩']);
  assert.deepEqual(new Set(options.job), new Set([
    '소장', '관리자', '직영', '먹매김', '단열', '합지', '경량벽체', '세대천정',
    '공용홀천정', '몰딩', '걸레받이', '수장', '외주', '기타', '용역',
  ]));
  assert.ok(options.job.every(isDailyReportJob));
  assert.equal(isDailyReportJob('경량골조'), false);
  assert.equal(isDailyReportJob(''), false);
  const { values } = processChoices('경량벽체', options);
  for (const entry of ['임시공정', '경량석고', '1차몰딩', '목공', '직영']) assert.ok(values.includes(entry));
  assert.equal(reports['26.12.08'].workers[0].job, '경량골조');
});

test('recommendations rank related processes without excluding other work or site names', () => {
  const options = { job: ['경량벽체', '직영'], process: ['특별 작업', '경량골조', '경량석고', '직영'] };
  const { values, suggested } = processChoices('경량벽체', options);
  assert.deepEqual([...suggested], ['경량벽체', '경량골조', '경량석고']);
  assert.deepEqual(values, [...suggested, '특별 작업', '직영']);
  assert.equal(matchesDailyChoice('경량골조', 'ㄱㄹㄱ'), true);
  assert.equal(matchesDailyChoice('특별 작업', '별작'), true);
});

test('historical and uploaded process names are suggested before defaults without duplicates', () => {
  const reports = {
    '26.10.02': { workers: [{ job: '직영', process: ' 경량벽체 ' }, { process: '단열' }] },
    '26.09.01': { workers: [{ job: '경량', process: '경량벽체' }, { process: '추가 공정' }] },
  };
  assert.deepEqual(dailyReportSuggestions(reports, 'process', ['단열', '합지']), ['경량벽체', '추가 공정', '단열', '합지']);
  assert.deepEqual(dailyReportSuggestions(reports, 'job', ['직영'], value => value === '경량' ? '경량벽체' : value), ['경량벽체', '직영']);
  assert.deepEqual(dailyReportSuggestions({}, 'process', ['단열']), ['단열']);
});

test('Tab accepts new Korean text or the explicitly highlighted suggestion', () => {
  const input = { value: ' 신규 공정 ', getAttribute: () => null };
  assert.equal(workerAutocompleteCommitValue(input), '신규 공정');
  const highlighted = { getAttribute: () => 'option', textContent: '경량벽체' };
  const activeInput = { value: '경량', getAttribute: () => 'option-1', ownerDocument: { getElementById: () => highlighted } };
  assert.equal(workerAutocompleteCommitValue(activeInput), '경량벽체');
  assert.equal(workerAutocompleteCommitValue({ ...input, value: '' }), '');
});
