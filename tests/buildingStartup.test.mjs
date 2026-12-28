import test from 'node:test';
import assert from 'node:assert/strict';
import { buildingStartup, validateInitialBuildings } from '../src/utils/buildingStartup.js';
import { buildSetupConfig, newSetupLine } from '../src/utils/buildingSetupDraft.js';

const input = { role:'담당자', organization:'현장', project:'시연', home:'시연',
  accessReady:true, canSetUp:true, ready:true, failed:false, units:0 };
const decision = values => buildingStartup({ ...input, ...values });

test('신규 담당자 현장에 등록 세대가 없으면 작성 전까지 최초 설정', () => {
  assert.equal(decision({}), 'required');
  assert.equal(decision({units:1}), 'ready');
  assert.equal(decision({units:1275}), 'ready');
});
test('조회 중과 조회 실패를 빈 골구도로 간주하지 않는다', () => {
  assert.equal(decision({accessReady:false}), 'checking');
  assert.equal(decision({ready:false}), 'checking');
  assert.equal(decision({ready:false,failed:true}), 'retry');
  assert.equal(decision({canSetUp:null}), 'retry');
});
test('관리자·본사·다른 현장·골구도 권한 없는 계정의 로그인은 유지', () => {
  for(const role of ['관리자','최고관리자']) assert.equal(decision({role}), 'ready');
  assert.equal(decision({organization:'본사'}),'ready');
  assert.equal(decision({project:'타현장'}),'ready');
  assert.equal(decision({canSetUp:false}),'ready');
});
test('빈 목록이나 필로티만 있는 동은 저장 완료로 처리하지 않는다', () => {
  const building = floors => ({config:buildSetupConfig({lines:[{ ...newSetupLine(),floors,piloti:'1',type:'84A' }]})});
  assert.throws(()=>validateInitialBuildings([]), /동 명칭/);
  assert.throws(()=>validateInitialBuildings([building('1')]), /세대가 없습니다/);
  assert.doesNotThrow(()=>validateInitialBuildings([building('2')]));
});
