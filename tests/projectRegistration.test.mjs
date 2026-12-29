import test from 'node:test';
import assert from 'node:assert/strict';
import { registrationDetails, registrationParams } from '../src/utils/projectRegistration.js';
import { signupMetadata } from '../src/utils/signupRequest.js';
import { stageSetupBuilding, restoreSetupBuilding, createSetupSaveChanges } from '../src/utils/buildingSetupPersistence.js';
import { countUniqueUnits } from '../src/utils/buildingUnits.js';

const form = { contractor: '  가상건설 ', site: ' A 단지 ', later: true, start: '2027-04-01', end: '2028-03-30' };
const line = (floors, piloti = '', type = '', specialFloors = []) => ({ floors, piloti, type, specialFloors });

test('신규현장 신청과 최고관리자 개설은 이름과 선택 기간을 동일하게 조합한다', () => {
  for (const dates of [{}, { later: false }, { later: false, end: '' }, { later: false, start: '' }]) {
    const draft = { ...form, ...dates };
    const signup = signupMetadata({ ...draft, kind: 'new', managerName: '가상', positionTitle: '담당자',
      projectName: '', password: 'example1', passwordConfirm: 'example1' });
    const params = registrationParams(draft, []);
    assert.equal(params.p_project_name, '가상건설 A 단지');
    assert.equal(params.p_project_name, signup.requested_project_name);
    assert.equal(params.p_start_date, signup.start_date);
    assert.equal(params.p_end_date, signup.end_date);
    assert.equal(params.p_start_date, draft.later ? null : draft.start || null);
    assert.equal(params.p_end_date, draft.later ? null : draft.end || null);
    assert.deepEqual(params.p_buildings, []);
    assert.equal(params.p_original_project_name, null);
  }
});

test('공백, 이미 등록된 이름, 예약 명칭, 기간 역전은 개설 전에 차단한다', () => {
  for (const key of ['contractor', 'site']) {
    assert.throws(() => registrationDetails({ ...form, [key]: ' ' }, []), /건설사명과 현장명/);
  }
  assert.throws(() => registrationDetails(form, [{ projectName: '가상 건설 a단지' }]), /이미 등록/);
  assert.throws(() => registrationDetails({ ...form, contractor: '전체', site: '현장' }, []), /다른 현장명/);
  assert.throws(() => registrationDetails({ ...form, later: false, end: '2027-03-31' }, []), /종료일/);
});

test('현장만 등록하는 경우와 골구도 편집기의 빈 동 또는 0세대는 구분한다', () => {
  assert.deepEqual(registrationParams(form, [], null).p_buildings, []);
  assert.throws(() => registrationParams(form, [], []), /동 명칭/);
  const empty = stageSetupBuilding([], { name: '101동', lines: [line('1', '1')] }, null);
  assert.throws(() => registrationParams(form, [], empty), /세대가 없습니다/);
  assert.throws(() => registrationParams(form, [], Array(501).fill(empty[0])), /500개 동/);
  assert.throws(() => registrationParams(form, [], [{ ...empty[0], name: '가'.repeat(81) }]), /80자/);
});

test('동별 라인, 필로티, 병합 및 제외는 현장명 변경 후 일괄 등록하고 다시 열어도 보존된다', () => {
  const first = stageSetupBuilding([], { name: '101동', lines: [
    line('5', '1', '84A', [{ floor: '4', type: '99B', excluded: false, mergeLines: '2' }]),
    line('4', '1', '84B'),
  ] }, null);
  assert.throws(() => stageSetupBuilding(first, { name: '101', lines: [line('3')] }, null), /같은 동명/);
  const both = stageSetupBuilding(first, { name: '102동', lines: [
    line('4', '', '75A', [{ floor: '2', type: '', excluded: true }]),
  ] }, null);
  const before = structuredClone(both);
  const { p_project_name, p_buildings } = registrationParams({ ...form, site: 'B단지' }, [], both);
  assert.equal(p_project_name, '가상건설 B단지');
  assert.deepEqual(both, before);
  assert.deepEqual(p_buildings.map(row => Object.keys(row)), Array(2).fill(['building_name', 'config_json']));
  const restored = JSON.parse(JSON.stringify(p_buildings)).map(restoreSetupBuilding);
  assert.deepEqual(restored.map(b => b.name), ['101동', '102동']);
  assert.deepEqual(restored.map(b => countUniqueUnits(b.config)), [6, 3]);
  assert.deepEqual(restored.map(b => b.lines), both.map(b => b.lines));
  assert.deepEqual(createSetupSaveChanges(restored), []);
  assert.throws(() => registrationParams(form, [], restored), /신규 현장/);
});
