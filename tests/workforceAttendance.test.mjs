import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonth, buildCumulative, recentMonths, totalDays, durationGroup,
  workforceCounts, monthlyTotals, attendanceDirectory, reportIdentity, pendingCase } from '../src/utils/workforceAttendance.js';
import { changeWorkerField, editableWorkers, prepareWorkersForSave } from '../src/utils/workerRowEditing.js';

const worker = { name: '김예시', job: '합지' };

test('출역 연결은 선택한 현장·직종·출역일에만 적용하며 기존 식별 정보와 일보는 유지한다', () => {
  const records = ['a', 'b'].map((ref, i) => ({
    site: '가', nm: worker.name, kind: 'db', ref, person: ref, db_no: i + 1,
    matches: i ? [] : [['25.11.04', '합지']],
  }));
  const data = [
    { date: '26.03.05', project_name: '가', workers: [worker, { ...worker, job: '직영' }, { ...worker, workbookWorkerId:'a' }] },
    { date: '25.11.04', project_name: '가', workers: [worker] },
    { date: '26.01.01', project_name: '가', workers: [worker] },
  ];
  const snapshot = structuredClone(data);
  const unresolved = buildCumulative(data, attendanceDirectory({ records })).find(r => !r.person && r.job === '합지');
  const task = pendingCase(unresolved);
  assert.deepEqual(task, { name: worker.name, job: '합지', source: '', days: ['26.01.01','26.03.05'] });
  const links = task.days.map(day => ({ site:'가', nm:worker.name, job:worker.job, day, name:worker.name, person:'b', db_no:2 }));
  const index = attendanceDirectory({ records, links });
  const rows = buildCumulative(data, index);
  assert.equal(workforceCounts(rows).pending, 1);
  assert.equal(totalDays(rows.find(w => w.person === 'b').months), 2);
  assert.equal(rows.find(w => w.person === 'b').reviewed.get('가').size, 2);
  assert.equal(rows.find(w => w.person === 'a').reviewed, undefined);
  assert.equal(totalDays(rows.find(w => w.person === 'a').months), 2);
  assert.deepEqual(data, snapshot);
  const month = { '26.03.05':data[0], '26.03.06':{ workers:[worker] } };
  assert.deepEqual(workforceCounts(buildMonth(2026, 2, month, index, '가').workers),
    { people:2, database:2, contract:0, pending:2, registrations:4 });
  assert.equal(workforceCounts(buildMonth(2026, 2, month, index, '나').workers).people, 0);
  assert.equal(reportIdentity(index,'가',worker).needsChoice, true);
});

test('연결한 근로자의 다른 직종은 실인원 한 명으로 합치고 출역 등록은 구분한다', () => {
  const index = attendanceDirectory({
    records:[{ site:'가', nm:'이예시', ref:'a', person:'a', kind:'db' }],
    links:[{ site:'가', nm:worker.name, job:worker.job, day:'26.03.05', name:'이예시', person:'a', db_no:1 }],
  });
  const rows = buildCumulative([{ date:'26.03.05', project_name:'가',
    workers:[worker,{name:'이예시', job:'직영'}] }], index);
  assert.ok(rows.every(w => w.name === '이예시'));
  assert.deepEqual(monthlyTotals(rows, '2026-03'),
    { people:1, database:1, contract:0, pending:0, registrations:2, days:2 });
});

const folder = attendanceDirectory({ records: [
  { site: '가', nm: '김예시', ref: 'a', person: 'a', kind: 'db', db_no: 1, job: '합지', matches: [['25.11.04','직영']] },
  { site: '가', nm: '김예시', ref: 'b', person: 'b', kind: 'db', db_no: 2, job: '합지' },
  { site: '가', nm: '이예시', ref: 'c', person: 'c', kind: 'contract' },
  { site: '나', nm: '김예시', ref: 'd', person: 'a', kind: 'db' },
] });

test('동명이인의 같은 날 같은 직종도 구분하고 복수 직종은 실인원만 한 번 집계', () => {
  const a = { ...worker, workbookWorkerId:'a' };
  const b = { ...worker, workbookWorkerId:'b' };
  const data = {
    '25.11.01': { workers:[a,b,{...a,id:77}] },
    '25.11.02': { workers:[{...a,job:'직영'}, {job:'합지', name:'이예시'}] },
    '25.11.04': { workers:[{...worker,job:'직영'}] },
  };
  const rows = buildMonth(2025,10,data,folder,'가').workers;
  assert.deepEqual(workforceCounts(rows),{people:3,database:2,contract:1,pending:0,registrations:4});
  assert.equal(new Set(rows.filter(w=>w.name===a.name).map(w=>w.suffix)).size,2);
  assert.deepEqual([...rows.find(w=>w.job==='직영').days],[2,4]);
  const cumulative = buildCumulative(Object.entries(data).map(([date,v])=>({date,...v,project_name:'가'})),folder);
  assert.deepEqual(monthlyTotals(cumulative,'2025-11'),{ ...workforceCounts(rows), days:5 });
  assert.equal(workforceCounts(rows.filter(w=>w.name===worker.name)).people,2);
  assert.equal(monthlyTotals(cumulative,'2025-12').people,0);
});

test('직종이나 이름만으로 동명이인 추측 금지, 근거 불충분 시 미확인 출역 보존', () => {
  const rows = buildMonth(2025,10,{ '25.11.05':{workers:[worker,{name:'미등록',job:'직영'}]} },folder,'가').workers;
  assert.deepEqual(workforceCounts(rows),{people:0,database:0,contract:0,registrations:2,pending:2});
  assert.equal(rows.reduce((s,w)=>s+w.days.size,0),2);
  const [stale]=buildCumulative([{project_name:'나',date:'25.11.01',workers:[{...worker,workbookWorkerId:'b'}]}],folder);
  assert.equal(stale.person,null);
});

test('근로자DB 선택은 명단 복사에 유지되고 성명을 바꾸면 해제된다', () => {
  assert.equal(reportIdentity(folder,'가',worker).needsChoice,true);
  const linked=changeWorkerField(worker,'workbookWorkerId','b');
  const [saved]=prepareWorkersForSave(editableWorkers([linked],true));
  assert.equal(reportIdentity(folder,'가',saved).ref,'b');
  assert.equal(changeWorkerField(saved,'name','다른사람').workbookWorkerId,undefined);
  assert.equal(reportIdentity(folder,'나',worker).ref,'d');
});

test('여러 현장의 동일 근로자 식별키는 통합하고 같은 날을 중복 계산하지 않는다',()=>{
  const rows=buildCumulative([
    {date:'25.11.01',project_name:'가',workers:[{...worker,workbookWorkerId:'a'}]},
    {date:'25.11.01',project_name:'나',workers:[{...worker,workbookWorkerId:'d'}]},
  ],folder);
  assert.equal(rows.length,1);
  assert.equal(rows[0].sites.size,2);
  assert.equal(monthlyTotals(rows,'2025-11').days,1);
});

test('월간 출역표와 달력은 같은 일자를 한 번만 집계하고 윤년과 직종을 구분한다', () => {
  const month = buildMonth(2024, 1, {
    '24.02.01': { workers: [worker, { ...worker, night: 1 }, { ...worker, job: '직영' }] },
    '24.02.29': { workers: [worker, { name: ' ' }] },
    '24.03.01': { workers: [worker] },
  });
  assert.equal(month.days.length, 29);
  assert.equal(month.days[0].weekDay, 4);
  assert.equal(month.days.at(-1).key, '24.02.29');
  assert.equal(month.workers.length, 2);
  assert.deepEqual([...month.workers.find(w => w.job === '합지').days], [1, 29]);
  assert.equal(month.workers.reduce((n, w) => n + w.days.size, 0), 3);
  assert.equal(buildMonth(2025, 1, {}).days.length, 28);
});

test('누계 조회의 월별 일수와 전체 개월 수는 중복 일보와 같은 날의 여러 현장을 한 번만 센다', () => {
  const [row] = buildCumulative([
    { date: '2026-12-01', workers: [worker, worker], project_name: '가' },
    { date: '26.12.01', workers: [worker], project_name: '나' },
    { date: '2026.12.23', workers: JSON.stringify([worker]), project_name: '나' },
    { date: '26.11.01', workers: [worker], project_name: '가' },
    { date: '26.02.31', workers: [worker], project_name: '가' },
    { date: '24.01.03', workers: [worker], project_name: '가' },
  ]);
  assert.equal(row.latestSite, '나');
  assert.equal(row.sites.size, 2);
  assert.equal(row.months.get('2026-12').size, 2);
  assert.equal(row.months.size, 3);
  assert.equal(totalDays(row.months), 4);
  assert.equal(totalDays(row.sites.get('가')), 3);
  assert.equal(totalDays(row.sites.get('나')), 2);
});

test('19개월 표시 구간이 이동해도 전체 개월 수와 10·11·12개월 및 초과자 기준을 유지한다', () => {
  const months = recentMonths(2026, 11);
  assert.equal(months.length, 19);
  assert.equal(months[0], '2025-06');
  assert.equal(months.at(-1), '2026-12');
  assert.equal(recentMonths(2027, 0)[0], '2025-07');
  const rows = buildCumulative(months.map((key, i) => ({
    date: key + '-01', project_name: '가',
    workers: [9, 10, 11, 12, 13].filter(n => i < n).map(n => ({ ...worker, name: '작업자' + n })),
  })));
  assert.deepEqual(rows.map(w => durationGroup(w.months.size)), ['over', '12', '11', '10', '']);
});
