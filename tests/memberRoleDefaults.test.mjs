import test from 'node:test';
import assert from 'node:assert/strict';
import {applyRoleDefaults, changedRules, commonRules, defaultDraft} from '../src/utils/memberRoleDefaults.js';
import {resolvePermission, LABOR_CLOSE} from '../src/utils/memberPermissions.js';

const view='labor.cost.view',edit='labor.statement.manage',create='construction.daily_report.create', special='sensitive';
const catalog={
  templates:['hq_construction','site_construction'].map(code=>({code,department_code:'construction'})),
  permissions:[create,view,edit,special,LABOR_CLOSE].map(permission_key=>({permission_key,is_sensitive:permission_key===special})),
  templatePermissions:[{permission_key:create,template_code:'site_construction'},{permission_key:view,template_code:'site_construction'}],
  roleDefaults:{
    담당자:{rules:{[view]:'deny',[LABOR_CLOSE]:'allow',[special]:'allow'}},
    관리자:{rules:{[create]:'allow'}},
  },
};
const member={role:'담당자',departmentCode:'construction',positionTitle:'직원',permissionTemplateCode:'site_construction',
  projectNames:['A','B'],projectAccess:[{projectName:'A',accessEndDate:'2027-12-31'}],
  specialPermissions:[special],permissionOverrides:[{scopeKey:'B',permissionKey:view,effect:'allow'},
    {scopeKey:'*',permissionKey:LABOR_CLOSE,effect:'allow'},{scopeKey:'*',permissionKey:create,effect:'deny'}]};

test('role preferences never import special, close or project access',()=>{
  const source=defaultDraft(catalog,'담당자');
  assert.deepEqual(commonRules(source),{[view]:'deny'});
  assert.deepEqual(source.projectNames,[]);
  const next=applyRoleDefaults(catalog,member);
  for(const key of ['role','projectAccess','projectNames','specialPermissions','positionTitle','permissionTemplateCode'])
    assert.deepEqual(next[key],member[key]);
  assert.deepEqual(next.permissionOverrides.slice(0,2),member.permissionOverrides.slice(0,2));
  assert.equal(resolvePermission(catalog,next,view,'A').granted,false);
  assert.equal(resolvePermission(catalog,next,view,'B').granted,true);
  assert.equal(resolvePermission(catalog,next,create).granted,true);
  assert.equal(changedRules(catalog,member,next).length,2);
  assert.deepEqual(applyRoleDefaults(catalog,next),next);
  assert.equal(member.permissionOverrides[2].effect,'deny');
});

test('apply to a different template respects administrator labor defaults and the destination scope',()=>{
  const next=applyRoleDefaults(catalog,{...member,role:'관리자'});
  assert.equal(resolvePermission(catalog,next,edit).granted,true);
  assert.equal(resolvePermission(catalog,next,view).granted,true);
  assert.equal(resolvePermission(catalog,next,create).granted,true);
  const field=applyRoleDefaults(catalog,{...member,permissionTemplateCode:'hq_construction'});
  assert.equal(resolvePermission(catalog,field,create).granted,true);
  assert.equal(resolvePermission(catalog,field,view).granted,false);
  assert.equal(field.permissionTemplateCode,'hq_construction');
});

test('safety, super admin, unknown roles and missing configuration never acquire staff privileges',()=>{
  for(const role of ['최고관리자','안전관리자','other'])assert.equal(applyRoleDefaults(catalog,{...member,role}),null);
  assert.equal(applyRoleDefaults(catalog,{...member,departmentCode:'safety'}),null);
  assert.equal(applyRoleDefaults({...catalog,roleDefaults:{}},member),null);
});
