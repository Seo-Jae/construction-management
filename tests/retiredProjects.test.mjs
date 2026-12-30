import test from 'node:test';
import assert from 'node:assert/strict';
import {projectAccessParams, readMemberProjects} from '../src/utils/memberProjects.js';
import {registeredPreviewMember} from '../src/utils/menuPreview.js';
import {matchesRegistration, signupMetadata} from '../src/utils/signupRequest.js';
import {registrationDetails} from '../src/utils/projectRegistration.js';
import {dashboardProjectOptions} from '../src/utils/dashboardProjects.js';
import {buildDirector} from '../src/utils/weeklyDirector.js';

const retired='가상건설 A';
const newSite=retired+' (재등록 2)';
const assigned=[retired,'가상 B','가상 C','가상 D','가상 E'];
const registered=[...assigned.slice(1),newSite];
const profile={project_names:assigned,project_name:'본사',role:'관리자'};
const settings={access_scope:'selected',project_access:assigned.map(project_name=>({project_name}))};

test('five assignments yield four current sites, leaving dates, suspensions and original account untouched',()=>{
  const source=structuredClone(settings);
  source.project_access[2].is_active=false;
  source.project_access[3].access_end_date='2027-02-03';
  const draft=readMemberProjects(profile,source,'본사',registered);
  const saved=projectAccessParams(draft);
  assert.deepEqual(saved.p_project_names,assigned.slice(1));
  assert.equal(saved.p_project_access[1].is_active,false);
  assert.equal(saved.p_project_access[2].access_end_date,'2027-02-03');
  assert.deepEqual(draft.retiredProjects,[retired]);
  assert.equal(source.project_access.length,5);
  assert.equal(profile.project_names[0],retired);
});

test('empty assignments or a retired primary site never promote a member to all projects',()=>{
  const legacy=readMemberProjects({project_name:retired},null,'현장',registered);
  assert.deepEqual(legacy.projectNames,[]);
  const empty=readMemberProjects(profile,settings,'본사',[newSite]);
  assert.equal(empty.accessScope,'selected');
  assert.deepEqual(empty.projectNames,[]);
  assert.deepEqual(readMemberProjects(profile,{access_scope:'all'},'본사',registered).projectNames,['전체현장']);
});

test('menu preview and actual site picker use the same live assignments, never the name prefix',()=>{
  const preview=registeredPreviewMember({...profile,home:retired},registered);
  assert.equal(preview.home,'');
  assert.deepEqual(preview.project_names,dashboardProjectOptions(registered,assigned,false));
  assert.equal(preview.project_names.length,4);
  assert(!preview.project_names.includes(newSite));
});

test('duplicate checks use the base name only for creation, never for assigning a site',()=>{
  const form={contractor:'가상건설',site:'a',later:true};
  assert(matchesRegistration(newSite,'가상 건설 a'));
  assert.throws(()=>registrationDetails(form,[{projectName:newSite}]),/이미 등록/);
  assert.throws(()=>registrationDetails({...form,site:'A (재등록 2)'},[]),/자동으로/);
  const data=signupMetadata({...form,kind:'existing',managerName:'가상',positionTitle:'기사',projectName:newSite,
    password:'example1',passwordConfirm:'example1'});
  assert.equal(data.requested_project_name,newSite);
});

test('a historical weekly report is retained without prefilling the newly registered site',()=>{
  const params={day:'2026-12-30',registry:[{project_name:newSite}],reports:[
    {project_name:retired,payload:{nextWeekHighlights:['기존 업무']}}]};
  const result=buildDirector(params);
  assert.equal(result.sites.length,1);
  assert.equal(result.sites[0].process,'');
  assert.equal(buildDirector({...params,archive:true}).sites[0].process,'기존 업무');
});
