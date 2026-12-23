import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchWeeklyArchive, mergeWeeklyReports } from '../src/utils/weeklyReportArchive.js';
import { savedWeeklyHighlights } from '../src/utils/weeklyReportForm.js';

const site = '테스트현장';
const report = {
  id: 'w1', project_name: site, status: 'completed', week_start: '2026-07-12',
  display_period: '26.07.12~26.07.25', created_at: '2026-07-16', author_name: '작성자',
  payload: { form: { publicCurrent: ['기성 확인'], progressCurrent: ['현장 점검', '합지석고'] },
    nextWeekHighlights: ['현장 점검', '합지석고', '기성 확인'] },
};

test('이전 주간보고는 보관본으로만 표시하고 원문과 별표 순서를 그대로 유지한다', () => {
  const source = structuredClone(report);
  const [item] = mergeWeeklyReports([], [source], site);
  assert.equal(item.archived, true);
  assert.equal(item.id, 'archive:w1');
  assert.equal(item.author_user_id, undefined);
  assert.equal(item.payload.period.currentWeekStart, report.week_start);
  assert.equal(item.payload.period.display, report.display_period);
  assert.deepEqual(item.payload.form, report.payload.form);
  assert.deepEqual(savedWeeklyHighlights(item.payload), report.payload.nextWeekHighlights);
  assert.deepEqual(source, report);
});

test('같은 현장·주차의 결재 완료 문서가 있으면 보관본을 한 번 더 표시하지 않는다', () => {
  const current = { id: 'd1', project_name: site, status: 'approved', report_key: 'weekly:2026-07-12:d1' };
  const foreign = { ...report, project_name: '다른 현장', week_start: '2026-07-19' };
  const draft = { ...report, status: 'draft', week_start: '2026-07-26' };
  assert.deepEqual(mergeWeeklyReports([current], [report, foreign, draft], site), [current]);
  const withPeriod = { ...current, report_key: 'old', payload: { period: { currentWeekStart: report.week_start } } };
  assert.deepEqual(mergeWeeklyReports([withPeriod], [report], site), [withPeriod]);
  assert.equal(mergeWeeklyReports([{ ...current, status: 'draft' }], [report], site).length, 2);
});

test('현장 열람권한이 없으면 완료본을 조회하지 않는다', async () => {
  const client = { rpc(name, args) {
    assert.equal(name, 'report_user_can_access_project');
    assert.equal(args.p_project_name, site);
    return { data: false };
  } };
  assert.deepEqual(await fetchWeeklyArchive(client, site), []);
});

test('주요보고 0건은 비워 두고 문장 목록이 없는 저장본만 별표 순서로 복원한다', () => {
  const selection = { form: report.payload.form, highlightedLineIds: ['progressCurrent:1', 'publicCurrent:0'] };
  assert.deepEqual(savedWeeklyHighlights(selection), ['합지석고', '기성 확인']);
  assert.deepEqual(savedWeeklyHighlights({ ...selection, nextWeekHighlights: [] }), []);
  assert.deepEqual(savedWeeklyHighlights({}), []);
});
