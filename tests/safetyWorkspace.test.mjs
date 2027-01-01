import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadAssessment} from '../src/utils/safetyAssessmentFiles.js';
import {signupMetadata} from '../src/utils/signupRequest.js';
import {safetyAccess,safetySummary,listGroups,percentage,assessmentGroups,assessmentRow,checkRiskFile} from '../src/utils/safetyWorkspace.js';
import {canAssignAllProjects} from '../src/utils/memberProjects.js';

test('safety signup is a request, never a grant',()=>{
  const form={area:'safety',kind:'existing',managerName:'예시',positionTitle:'기사',projectName:'현장',password:'safe-test',passwordConfirm:'safe-test'};
  assert.equal(signupMetadata(form).requested_area,'safety');
  assert.deepEqual(signupMetadata(form),signupMetadata({...form,kind:'hq'}));
  assert.equal(signupMetadata(form).requested_project_name,'본사');
  assert.equal(signupMetadata({...form,kind:'hq'}).organization_type,'본사');
  assert.throws(()=>signupMetadata({...form,kind:'new'}));
  assert.equal(signupMetadata({...form,area:'construction'}).requested_area,undefined);
  assert.deepEqual(safetyAccess('담당자',null,{requested_area:'safety'}),{locked:false,allowed:false});
  assert.deepEqual(safetyAccess('담당자',null,{safety_only:true}),{locked:true,allowed:false});
  assert.deepEqual(safetyAccess('관리자',{permissionTemplateCode:'hq_construction'}),{locked:false,allowed:false});
  assert.deepEqual(safetyAccess('담당자',{departmentCode:'construction',accessScope:'selected'}),{locked:false,allowed:true});
  assert.equal(safetyAccess('담당자',{departmentCode:'construction',accessScope:'all'}).allowed,false);
  assert.equal(safetyAccess('담당자',{departmentCode:'external',accessScope:'home_project'}).allowed,false);
  assert.deepEqual(safetyAccess('안전관리자',{departmentCode:'construction'}),{locked:true,allowed:false});
  assert.equal(safetyAccess('최고관리자',{}).allowed,true);
  assert.equal(canAssignAllProjects({organizationType:'본사',role:'안전관리자',permissionTemplateCode:'hq_safety_portal'}),false);
  assert.deepEqual(safetyAccess('안전관리자',{permissionTemplateCode:'hq_safety_portal'}),{locked:true,allowed:true});
  assert.equal(safetyAccess('담당자',{permissionTemplateCode:'site_safety_portal'}).allowed,false);
});
test('the safety workspace counts sites and assessments independently of workers',()=>{
  const data={sites:['A','B','C'],workers:[{present:true,status:'missing',site:'A'}],
    issues:[{site:'A',state:'미조치',deadline:'2026-12-31'},{site:'B',state:'조치 중',deadline:'2027-01-01'},{site:'A',state:'조치 완료',deadline:'2026-12-30'}],
    plans:[{site:'A',start:'2026-12-24',days:7},{site:'B',start:'2027-01-03',days:14}],
    assessments:[{site:'A',kind:'initial'},{site:'A',kind:'recurring',start:'2026-12-24'}]};
  const today='2027-01-01';
  const s=safetySummary(data,'A',today);
  assert.equal('workers' in s,false);
  assert.equal(s.assessments.length,1);
  assert.deepEqual([s.late.length,s.open.length,listGroups(s)['조치 완료'].length],[1,1,1]);
  const all=safetySummary(data,'',today);
  assert.equal(all.open.length,2);
  const g=assessmentGroups(all.assessments);
  assert.deepEqual(g['최초 미제출'].map(r=>r.site),['B','C']);
  assert.deepEqual(g['이번 회차 미제출'].map(r=>r.site),['A']);
  assert.deepEqual(g['주기 미설정'].map(r=>r.site),['C']);
  assert.equal(g['이전 회차 누락'].length,0);
  assert.equal(percentage(0,0),null);
  assert.equal(percentage(82,86),95.3);
});
test('periods include both endpoints, preserve pre-change history, leap days and late receipts',()=>{
  const plans=[{site:'A',start:'2028-02-24',days:7},{site:'A',start:'2028-03-09',days:14}];
  const row=(day,assessments=[])=>assessmentRow({plans,assessments},'A',day);
  assert.equal(row('2028-02-23').status,'시작 전');
  assert.equal(row('2028-02-24').current.end,'2028-03-01');
  assert.equal(row('2028-03-01').current.number,1);
  assert.equal(row('2028-03-02').missed.length,1);
  assert.equal(row('2028-03-22').current.number,3);
  assert.equal(row('2028-03-23').current.end,'2028-04-05');
  const outcome=row('2028-03-23',[{site:'A',kind:'recurring',start:'2028-02-24',submitted:'2028-03-23'}]);
  assert.deepEqual(outcome.missed.map(p=>p.number),[3,2]);
  assert.equal(outcome.status,'미제출');
});
test('only a completed file transfer can be registered, failed transfers do not count',async()=>{
  const file={name:'평가.PDF',size:13};
  assert.ok(checkRiskFile({...file,name:'a.exe'}));
  assert.ok(checkRiskFile({...file,size:20971521}));
  assert.equal(checkRiskFile(file),'');
  const calls=[];
  const storage={upload:async()=>({error:true}), remove:async()=>calls.push('remove')};
  const client={storage:{from:()=>storage},rpc:async (n,p)=>{
    calls.push(p.p_action);
    return p.p_action==='prepare'?{data:{key:'K'}}:{error:{code:'23505',message:'중복'}};
  }};
  const upload=()=>uploadAssessment(client,'A',null,'2027-01-01',file);
  await assert.rejects(upload,/전송에 실패/);
  assert.deepEqual(calls,['prepare']);
  storage.upload=async()=>({error:null});
  await assert.rejects(upload,/중복/);
  assert.deepEqual(calls,['prepare','prepare','publish','remove']);
});
