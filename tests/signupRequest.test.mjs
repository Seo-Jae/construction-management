import test from 'node:test';
import assert from 'node:assert/strict';
import {signupMetadata,projectKey} from '../src/utils/signupRequest.js';

const form={kind:'new',managerName:'가입자',positionTitle:'소장',password:'testpass',passwordConfirm:'testpass',
  contractor:' 예시건설 ',site:'신규 아파트 ',projectName:'기존 현장',start:'2027-02-01',end:'2027-02-10'};

test('날짜는 개별 입력할 수 있고 나중에 입력을 선택하면 이전 입력이 전송되지 않음',()=>{
  const data=signupMetadata({...form,later:true});
  assert.equal(data.start_date,null);
  assert.equal(data.end_date,null);
  assert.equal(data.requested_project_name,'예시건설 신규 아파트');
  assert.equal(signupMetadata({...form,end:''}).start_date,form.start);
  assert.equal(signupMetadata({...form,start:''}).end_date,form.end);
  assert.equal(signupMetadata({...form,start:''}).start_date,null);
  assert.throws(()=>signupMetadata({...form,end:'2027-01-01'}),/종료일/);
});
test('기존 현장과 본사는 신규 신청 정보가 혼입되지 않음',()=>{
  const existing=signupMetadata({...form,kind:'existing'});
  assert.equal(existing.requested_project_name,'기존 현장');
  assert.equal(existing.organization_type,'현장');
  assert.equal(signupMetadata({...form,kind:'hq'}).requested_project_name,'본사');
  for(const key of ['contractor','site','start_date','end_date','password','role'])assert.ok(!(key in existing));
  assert.throws(()=>signupMetadata({...form,kind:'existing',projectName:'  '}),/현장/);
});
test('신규현장 중복 비교 및 필수값 검사',()=>{
  assert.equal(projectKey('예시 건설 A 현장'),projectKey('예시건설 a현장'));
  assert.throws(()=>signupMetadata({...form,site:'   '}),/현장명/);
  assert.throws(()=>signupMetadata({...form,passwordConfirm:'other'}),/비밀번호/);
});
