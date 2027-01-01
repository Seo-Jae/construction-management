import test from 'node:test';
import assert from 'node:assert/strict';
import {signupMetadata} from '../src/utils/signupRequest.js';
import {safetyAccess,safetySummary,listGroups,percentage} from '../src/utils/safetyWorkspace.js';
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
test('contract denominator excludes exempt and absent, monthly register remains available',()=>{
  const data={reports:['A'],workers:['missing','manager_confirmed','excluded','ambiguous','pdf_generated','scan_verified'].map((status,i)=>({status,site:'A',present:i!==5})),
    issues:[{site:'A',state:'미조치',deadline:'2026-12-31'},{site:'B',state:'조치 중',deadline:'2027-01-01'},{site:'A',state:'조치 완료',deadline:'2026-12-30'}]};
  const today='2027-01-01';
  const s=safetySummary(data,'A',today);
  assert.deepEqual([s.required.length,s.pending.length,s.present.length,s.late.length,s.open.length],[4,3,5,1,1]);
  assert.equal(listGroups(s,true)['월 등록부'].length,4);
  assert.equal(safetySummary(data,'B',today).reported,0);
  assert.equal(safetySummary(data,'',today).open.length,2);
  assert.equal(percentage(0,0),null);
  assert.equal(percentage(82,86),95.3);
});
