import test from 'node:test';
import assert from 'node:assert/strict';
import { registeredProjectNames, dashboardProjectOptions } from '../src/utils/dashboardProjects.js';
import { readMemberProjects } from '../src/utils/memberProjects.js';
import { changedBuildingRows, formatFloorUnits, parseFloorUnits } from '../src/utils/projectRegistration.js';
import { countUniqueUnits } from '../src/utils/buildingUnits.js';

test('삭제 후 현장 등록부 기준으로만 전체·배정 현장을 표시한다', () => {
  const registry = registeredProjectNames([{project_name:'A'}, {project_name:'B'}, {project_name:' A '}]);
  assert.deepEqual(dashboardProjectOptions(registry, [], true), ['A','B']);
  assert.deepEqual(dashboardProjectOptions(registry, ['삭제됨','B'], false), ['B']);
  assert.deepEqual(dashboardProjectOptions(registry, ['삭제됨'], false), []);
  assert.deepEqual(dashboardProjectOptions([], ['A'], true), []);
});

test('신청 현장은 승인 대기 중에만 초기 선택값으로 사용한다', () => {
  const account = { requested_project_name:'신청현장', account_status:'pending', role:'담당자' };
  assert.deepEqual(readMemberProjects(account, null, '현장').projectNames, ['신청현장']);
  for (const account_status of ['active','disabled','rejected']) {
    assert.deepEqual(readMemberProjects({...account,account_status},null,'현장').projectNames, []);
  }
  const approved = {...account, account_status:'active',project_name:'B',project_names:['B','A']};
  assert.deepEqual(readMemberProjects(approved,null,'현장').projectNames,['B','A']);
});

test('구형 필로티 빈 예외층과 일부 호수만 있는 층이 왕복 후에도 동일하다', () => {
  const empty = parseFloorUnits(formatFloorUnits([]));
  const partial = parseFloorUnits(formatFloorUnits([1,3,5]));
  assert.deepEqual(empty, []);
  assert.deepEqual(partial, [1,3,5]);
  const floor = units => ({floors:2,unitsPerFloor:5,pilotiFloors:[1],exceptions:{1:{units}}});
  assert.equal(countUniqueUnits(floor(empty)), 5);
  assert.equal(countUniqueUnits(floor(partial)), 8);
  for (const text of ['', '0', '잘못된 값', '-1', '1,없음']) assert.throws(() => parseFloorUnits(text));
});

test('기간만 저장하면 구형 및 신형 골구도 검증이나 덮어쓰기를 하지 않는다', () => {
  const saved = [
    {clientId:'a',buildingName:'101동',exceptionsText:'1=없음',rawConfig:{exceptions:{1:{units:[]}}}},
    {clientId:'b',buildingName:'102동',rawConfig:{initialSetupDraft:{lines:[{}]}}},
  ];
  const draft = structuredClone(saved);
  const invalid = () => { throw Error('골구도 검증'); };
  assert.deepEqual(changedBuildingRows(saved,draft,invalid),[]);
  draft[0].floors = '30';
  assert.throws(() => changedBuildingRows(saved,draft,invalid), /골구도 검증/);
  const build = row => ({floors:Number(row.floors)});
  assert.deepEqual(changedBuildingRows(saved,draft,build),[{building_name:'101동',config_json:{floors:30}}]);
  draft.push({clientId:'c',buildingName:'103동',floors:'5'});
  assert.equal(changedBuildingRows(saved,draft,build).length,2);
  draft[2].buildingName = '102동';
  assert.throws(() => changedBuildingRows(saved,draft,build), /중복/);
});
