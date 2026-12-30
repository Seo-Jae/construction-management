import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAssignAllProjects,
  normalizeProjectNames,
  projectAccessParams,
  readMemberProjects,
  selectMemberProjects,
} from '../src/utils/memberProjects.js';

const common = { scopeKey: '*', permissionKey: 'construction.progress.view', effect: 'allow' };
const siteOnly = { scopeKey: '한라', permissionKey: 'labor.statement.manage', effect: 'deny' };
const dates = {
  project_name: '한라', access_start_date: '2026-12-01', access_end_date: '2027-02-15', is_active: true,
};
const staff = {
  role: '담당자', organizationType: '현장', permissionOverrides: [common, siteOnly],
  ...readMemberProjects({ project_name: '한라' }, { access_scope: 'home_project', project_access: [dates] }, '현장'),
};

test('single-site staff can add projects without enabling access to every project', () => {
  const multiple = selectMemberProjects(staff, ['한라', ' 대우 ', '한라', '', '본사', '현대']);
  assert.deepEqual(projectAccessParams(multiple), {
    p_access_scope: 'selected',
    p_project_names: ['한라', '대우', '현대'],
    p_project_access: [dates, ...['대우', '현대'].map((project_name) => ({
      project_name, access_start_date: null, access_end_date: null, is_active: true,
    }))],
  });
  assert.deepEqual(multiple.permissionOverrides, [common, siteOnly]);
  assert.deepEqual(staff.projectNames, ['한라']);
  assert.equal(projectAccessParams(selectMemberProjects(multiple, ['한라'])).p_access_scope, 'home_project');
  assert.deepEqual(projectAccessParams(selectMemberProjects(staff, [])).p_project_names, []);
});

test('reopening a member keeps the primary site first, with dates assigned by name', () => {
  const member = readMemberProjects(
    { project_name: '한라', project_names: ['한라', '현대', '대우', '해제'] },
    { access_scope: 'selected', project_access: [{ project_name: '대우' }, dates, { project_name: '현대', is_active: false }] },
    '현장',
  );
  assert.deepEqual(member.projectNames, ['한라', '현대', '대우']);
  const changed = selectMemberProjects({ ...staff, ...member }, ['대우', '한라', '현대']);
  const params = projectAccessParams(changed);
  assert.equal(params.p_project_names[0], '대우');
  assert.deepEqual(params.p_project_access[1], dates);
  assert.equal(params.p_project_access[2].is_active, false);
  const reopened = readMemberProjects(
    { project_name: '대우', project_names: params.p_project_names },
    { access_scope: params.p_access_scope, project_access: params.p_project_access.slice().reverse() }, '현장',
  );
  assert.deepEqual(reopened.projectNames, params.p_project_names);
  assert.deepEqual(projectAccessParams(reopened), params);
});

test('unchecking a project excludes only its settings, rechecking restores unsaved dates and restrictions', () => {
  const edited = selectMemberProjects(staff, ['한라', '현대']);
  edited.projectAccess[0].accessEndDate = '2027-01-05';
  const removed = selectMemberProjects(edited, ['현대']);
  assert.deepEqual(removed.permissionOverrides, [common]);
  assert.deepEqual(projectAccessParams(removed).p_project_names, ['현대']);
  assert.deepEqual(projectAccessParams(removed).p_project_access.map((a) => a.project_name), ['현대']);
  const restored = selectMemberProjects(removed, ['현대', '한라']);
  assert.equal(restored.projectAccess[1].accessEndDate, '2027-01-05');
  assert.deepEqual(restored.permissionOverrides.filter((o) => o.scopeKey === '한라'), [siteOnly]);
});

test('all-project and named-project settings remain distinct even when every checkbox is selected', () => {
  const hq = { ...staff, role: '관리자', organizationType: '본사', accessScope: 'selected' };
  assert.equal(canAssignAllProjects(hq), true);
  assert.equal(canAssignAllProjects(staff), false);
  assert.equal(canAssignAllProjects({ ...hq, role: '담당자' }), false);
  assert.equal(canAssignAllProjects({ ...hq, organizationType: '현장' }), false);
  assert.equal(projectAccessParams(hq).p_access_scope, 'selected');
  const all = selectMemberProjects(hq, ['전체현장']);
  assert.deepEqual(projectAccessParams(all), { p_access_scope: 'all', p_project_names: [], p_project_access: [] });
  assert.deepEqual(all.permissionOverrides, [common]);
  const back = selectMemberProjects(all, all.uncheckedProjects.beforeAll);
  assert.deepEqual(projectAccessParams(back), projectAccessParams(hq));
  assert.ok(back.permissionOverrides.includes(siteOnly));
});

test('unregistered assignments are history only and missing profile rows do not grant access', () => {
  const member = readMemberProjects(
    { project_name: '미배정', project_names: ['미배정', '한라'] },
    { access_scope: 'selected', project_access: [dates, {project_name: '옛 현장'}] }, '현장', ['한라','미배정'],
  );
  assert.deepEqual(member.projectNames, ['한라']);
  assert.deepEqual(member.retiredProjects, ['옛 현장']);
  assert.deepEqual(projectAccessParams(member).p_project_access, [dates]);
  assert.deepEqual(normalizeProjectNames(['', ' 한라 ', '한라', '본사']), ['한라']);
  assert.equal(readMemberProjects({project_names:['한라','대우']}, null, '현장').accessScope,'selected');
  assert.deepEqual(readMemberProjects({project_name:'한라'}, null, '현장').projectNames, ['한라']);
});
