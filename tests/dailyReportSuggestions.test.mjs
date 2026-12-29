import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyReportSuggestions, dailyWorkerOptions, isDailyReportJob, matchesDailyChoice, processChoices, workerAutocompleteCommitValue,
} from '../src/utils/dailyReportSuggestions.js';

const standardProcesses = [
  '소장', '관리자', '직영', '바닥먹', '허리먹', '단열', '합지', '경량골조', '경량석고',
  '세대천정', '공용홀천정', '1차몰딩', '2차몰딩', '1차 걸레받이', '2차 걸레받이',
  '수장', '그라스크로스', '양중', '신호수', '외주', '용역', '기타',
];

test('history, aliases and site processes cannot expand the 17 jobs in A or 22 suggestions in C', () => {
  const reports = { '26.12.08': { workers: [
    { job: '경량골조', process: '임시공정' }, { job: '목공', process: '직영' }, { job: '단열' },
    ...['먹매김', '경량벽체', '몰딩', '걸레받이'].map(job => ({ job, process: job })),
  ] } };
  const before = structuredClone(reports);
  const options = dailyWorkerOptions(reports, ['현장별 추가 공정', '경량벽체']);
  assert.deepEqual(new Set(options.job), new Set([
    '소장', '관리자', '직영', '먹매김', '단열', '합지', 'CRC', '아트월', '경량벽체', '세대천정',
    '공용홀천정', '몰딩', '걸레받이', '수장', '외주', '기타', '용역',
  ]));
  assert.ok(options.job.every(isDailyReportJob));
  assert.equal(isDailyReportJob('경량골조'), false);
  assert.equal(isDailyReportJob(''), false);
  assert.deepEqual(options.process, standardProcesses);
  assert.deepEqual(dailyWorkerOptions({}).process, standardProcesses);
  for (const job of ['', ...options.job, '목공', '경량']) {
    const { values } = processChoices(job, options);
    assert.equal(values.length, 22);
    assert.deepEqual(new Set(values), new Set(standardProcesses));
  }
  assert.deepEqual(reports, before);
});

test('A keeps 합지, CRC and 아트월 together regardless of their order in previous reports', () => {
  for (const history of [
    [], ['CRC', '단열'], ['CRC', '합지', '직영', 'CRC'], ['단열', '합지', '경량벽체', 'CRC'],
    [' 아트월 ', '단열', 'CRC', '직영', '합지', '아트월'], ['아트월', '합지', '경량벽체'],
  ]) {
    const { job, process } = dailyWorkerOptions({ '26.12.29': { workers: history.map(job => ({ job })) } });
    const start = job.indexOf('합지');
    assert.deepEqual(job.slice(start, start + 3), ['합지', 'CRC', '아트월']);
    assert.equal(job.length, 17);
    assert.equal(new Set(job).size, 17);
    assert.deepEqual(process, standardProcesses);
  }
  assert.equal(matchesDailyChoice('CRC', 'crc'), true);
  assert.equal(matchesDailyChoice('아트월', 'ㅇㅌㅇ'), true);
});

test('the four broad jobs recommend their two detailed processes first and retain all other choices', () => {
  const options = dailyWorkerOptions({});
  for (const [job, expected] of [
    ['먹매김', ['바닥먹', '허리먹']], ['경량벽체', ['경량골조', '경량석고']],
    ['몰딩', ['1차몰딩', '2차몰딩']], ['걸레받이', ['1차 걸레받이', '2차 걸레받이']],
  ]) {
    const { values, suggested } = processChoices(job, options);
    assert.deepEqual([...suggested], expected);
    assert.deepEqual(values, [...expected, ...standardProcesses.filter(x => !expected.includes(x))]);
  }
  assert.equal(matchesDailyChoice('경량골조', 'ㄱㄹㄱ'), true);
  assert.equal(matchesDailyChoice('특별 작업', '별작'), true);
});

test('raw history is deduplicated by date independently of the fixed C options', () => {
  const reports = {
    '26.10.02': { workers: [{ job: '직영', process: ' 경량벽체 ' }, { process: '단열' }] },
    '26.09.01': { workers: [{ job: '경량', process: '경량벽체' }, { process: '추가 공정' }] },
  };
  assert.deepEqual(dailyReportSuggestions(reports, 'process', ['단열', '합지']), ['경량벽체', '추가 공정', '단열', '합지']);
  assert.deepEqual(dailyReportSuggestions(reports, 'job', ['직영'], value => value === '경량' ? '경량벽체' : value), ['경량벽체', '직영']);
  assert.deepEqual(dailyReportSuggestions({}, 'process', ['단열']), ['단열']);
  assert.deepEqual(dailyWorkerOptions(reports).process, standardProcesses);
});

test('Tab accepts new Korean text or the explicitly highlighted suggestion', () => {
  const input = { value: ' 신규 공정 ', getAttribute: () => null };
  assert.equal(workerAutocompleteCommitValue(input), '신규 공정');
  const highlighted = { getAttribute: () => 'option', textContent: '경량벽체' };
  const activeInput = { value: '경량', getAttribute: () => 'option-1', ownerDocument: { getElementById: () => highlighted } };
  assert.equal(workerAutocompleteCommitValue(activeInput), '경량벽체');
  assert.equal(workerAutocompleteCommitValue({ ...input, value: '' }), '');
});
