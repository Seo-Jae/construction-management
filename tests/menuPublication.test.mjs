import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewTitles, makePermissionCheck, makeViewPermission, normalizeRuntimeAccess } from '../src/utils/menuAccess.js';
import { previewNavigation } from '../src/utils/menuPreview.js';
import {
  menuItems,menuLeaves,menuByKey,roleEligible,roleDefault,effectiveState,configuredState,displayState,
  applyEdits,changesFor,isViewPublished,publishedNavigation,shortcutItems,
} from '../src/utils/menuPublication.js';
import {isDashboardViewPaused,isDashboardViewHidden} from '../src/utils/dashboardNavigation.js';

const master = '최고관리자', manager = '관리자', staff = '담당자';
const all = () => true;
const change = (key,status,role=staff) => ({key,status,role});
const tree = (rules,role=staff,grant=all) => publishedNavigation(rules,role,grant);
const links = (rules,role=staff,grant=all) => shortcutItems(tree(rules,role,grant));
const entries = sections => {
  const flatten = item => [item,...(item.children||[]).flatMap(flatten)];
  return Object.fromEntries(sections.flatMap(section=>section.nodes.flatMap(flatten)).map(item=>[item.key,item]));
};
test('the catalog covers every internal ERP menu and excludes messenger',()=>{
  assert.equal(new Set(menuItems.map(i=>i.key)).size,menuItems.length);
  assert.deepEqual(menuLeaves.map(i=>i.key).sort(), Object.keys(viewTitles).filter(k=>k!=='messenger').sort());
  for (const item of menuItems) assert.ok(item.label);
  assert.equal(isViewPublished({},staff,'not-a-menu'),false);
  assert.equal(isViewPublished({},manager,'messenger'),true);
});
test('deployment has the previous visibility and inactive menu defaults for every role',()=>{
  for (const role of [master,manager,staff]) {
    const menu = entries(tree({},role));
    for (const {key,unfinished,roles} of menuLeaves) {
      const hidden = isDashboardViewHidden(role,key) || (roles && !roles.includes(role));
      const disabled = isDashboardViewPaused(key) || unfinished;
      assert.equal(effectiveState({},role,key),hidden?'hidden':disabled?'preparing':'published', role+key);
      if (key==='material-master' || (role===staff && key==='admin-dashboard')) continue;
      assert.equal(Boolean(menu[key]),!hidden,role+key);
      if (!hidden) assert.equal(menu[key].disabled,!!disabled,role+key);
    }
    assert.equal(menu['material-input-status'].disabled,false);
    assert.equal(menu['group-material'].children.length,4);
    assert.equal(menu['payment-contract-mapping'].disabled,true);
    assert.equal(menu['drawing-quantity'].disabled,true);
    assert.equal(menu['option-insulation-status'],undefined);
  }
});
test('navigation falls back to the correct dashboard without duplicating a link',()=>{
  const dashboards = nav => nav.filter(i=>['admin-dashboard','main'].includes(i.key)).map(i=>[i.key,i.label]);
  assert.deepEqual(dashboards(links({},manager)),[['admin-dashboard','Dashboard'],['main','현장별 업무']]);
  assert.deepEqual(dashboards(links({})),[['main','Dashboard']]);
  assert.deepEqual(dashboards(links(applyEdits({},[change('admin-dashboard','hidden',manager)]),manager)),[['main','Dashboard']]);
  assert.deepEqual(dashboards(links({},staff,k=>k!=='main')), [['admin-dashboard','Dashboard']]);
});
test('server allowlist equals the client role defaults including unfinished tools',()=>{
  const sql = readFileSync(new URL('../supabase/migrations/20261229055253_menu_publication.sql',import.meta.url),'utf8');
  const catalog = [...sql.matchAll(/\('([^']+)','(\w+)',(?:'(\w+)'|null),(true|false)\)/g)]
    .map(([,key,m,s,unfinished])=>[key,m,s,unfinished==='true']);
  assert.deepEqual(catalog,menuItems.filter(item=>roleEligible(item.key,manager))
    .map(({key,unfinished})=>[key,roleDefault(key,manager),roleEligible(key,staff)?roleDefault(key,staff):undefined,!!unfinished]));
  assert.ok(!/(?:insert into|update|delete from|alter table) public\./i.test(sql));
});
test('group status overlays child configuration temporarily and never changes other audiences',()=>{
  const child = applyEdits({},[change('daily','preparing'),change('daily-monthly-workers','hidden')]);
  const paused = applyEdits(child,[change('group-construction','preparing')]);
  assert.equal(displayState(paused,staff,menuByKey['group-construction']),'preparing');
  const nav = entries(tree(paused));
  assert.equal(nav['group-construction'].statusLabel,'준비중');
  assert.equal(nav['group-daily'].disabled,undefined);
  assert.equal(nav['daily-monthly-workers'],undefined);
  assert.equal(nav['progress-input'].disabled,true);
  assert.equal(configuredState(paused,staff,'progress-input'),'published');
  assert.equal(isViewPublished(paused,staff,'progress-input'),false);
  assert.equal(isViewPublished(paused,manager,'progress-input'),true);
  const masked = applyEdits(paused,[change('group-construction','hidden')]);
  assert.equal(entries(tree(masked))['group-construction'],undefined);
  assert.ok(!links(masked).some(i=>i.key==='daily'||i.key==='progress-multi'));
  const reopened = applyEdits(masked,[change('group-construction','published')]);
  assert.deepEqual(tree(reopened),tree(child));
  assert.equal(displayState(reopened,staff,menuByKey['group-daily']),'partial');
  assert.equal(configuredState(child,staff,'group-construction'),'published');
});
test('unavailable pages stay locked, role-only pages stay restricted, existing ready tools can be published',()=>{
  assert.deepEqual(changesFor({},'menu-management',{[staff]:'published',[manager]:'published'}),[]);
  assert.deepEqual(changesFor({},'daily',{[manager]:'published',[staff]:'preparing'}),[change('daily','preparing')]);
  for (const key of ['menu-management','project-management','guide','statement-board','user-management','report-accident']) {
    assert.equal(isViewPublished(applyEdits({},[change(key,'published')]),staff,key),false);
  }
  const reopened = applyEdits({},[change('group-weeklyOverview','published'),change('attendance','published'),
    change('option-insulation-status','published'),change('drawing-quantity','published')]);
  for (const key of ['weekly-overview','attendance','option-insulation-status','drawing-quantity']) {
    assert.ok(isViewPublished(reopened,staff,key));
    assert.equal(entries(tree(reopened,staff,k=>k!==key))[key],undefined);
  }
  assert.equal(entries(tree({},master))['menu-management'].disabled,false);
  assert.equal(entries(tree({},manager))['menu-management'],undefined);
});
const person = {
  role:staff,home:'A',access_scope:'selected',project_names:['A','B'],
  template_permissions:['construction.daily_report.view','attendance.management.view','report.proposal.view','common.main.view'],
  special_permissions:['labor.cost.view'],
  permission_overrides:[
    {scope_key:'*',permission_key:'report.proposal.view',effect:'deny'},
    {scope_key:'B',permission_key:'report.proposal.view',effect:'allow'},
    {scope_key:'A',permission_key:'labor.cost.view',effect:'deny'},
    {scope_key:'A',permission_key:'approval.inbox.view',effect:'allow'},
  ],
};
test('member preview intersects publication, site overrides, special rights and legacy defaults',()=>{
  const rules = applyEdits({},[change('daily','preparing'),change('attendance','published')]);
  const at = (site,settings=rules) => entries(previewNavigation(settings,staff,person,site).sections);
  assert.equal(at('A')['report-expense-resolution'].disabled,false);
  assert.equal(at('B')['report-expense-resolution'],undefined);
  assert.equal(at('A',applyEdits(rules,[change('report-expense-resolution','hidden')]))['report-expense-resolution'],undefined);
  assert.equal(at('A')['report-approval'],undefined);
  assert.equal(at('B')['report-approval'].disabled,false);
  assert.equal(at('A')['labor-statement-settings'],undefined);
  assert.equal(at('B')['labor-statement-settings'].disabled,false);
  assert.equal(at('A')['approval-inbox'],undefined);
  assert.equal(at('A').daily.disabled,true);
  assert.equal(at('B').attendance.disabled,false);
  assert.equal(at('B',{}).attendance,undefined);
  assert.equal(at('B')['group-material'],undefined);
  assert.equal(previewNavigation(rules,staff,person,'B').master,'권한 없음');
  assert.equal(previewNavigation(applyEdits(rules,[change('material-master','hidden')]),staff,person,'B').master,null);
});
test('delegation changes the label only for eligible reviewers and never grants member management',()=>{
  const preview = (reviewer,settings={}) => entries(previewNavigation(settings,manager,{...person,role:manager,reviewer},'A').sections);
  assert.equal(preview(false)['user-management'],undefined);
  assert.equal(preview(true)['user-management'].label,'가입 승인');
  assert.equal(preview(true,applyEdits({},[change('user-management','hidden',manager)]))['user-management'],undefined);
  assert.equal(preview(true)['menu-management'],undefined);
  assert.equal(preview(true)['project-management'],undefined);
  assert.equal(entries(previewNavigation({},master).sections)['user-management'].label,'회원 관리');
});
test('an ungranted site cannot acquire a menu through search, a publication or a direct route',()=>{
  const runtimeAccess = normalizeRuntimeAccess(person);
  const can = makeViewPermission({userRole:staff,hasPermission:makePermissionCheck(runtimeAccess,false),
    runtimeAccess,hasAllProjectAccess:false,accessibleProjectNames:runtimeAccess.projectNames,fallbackProjectName:'A'});
  const rules = applyEdits({},[change('group-material','published'),change('daily','hidden'),change('labor-statement-settings','preparing')]);
  assert.equal(can('material-order','A'),false);
  assert.equal(can('menu-management','A'),false);
  for (const site of ['A','B']) {
    const shortcuts = links(rules,staff,key=>can(key,site));
    assert.ok(!shortcuts.some(i=>i.key==='material-order'||i.key==='daily'));
    assert.equal(shortcuts.some(i=>i.key==='labor-statement-settings'&&i.disabled),site==='B');
    for (const item of shortcuts) assert.equal(!item.disabled, isViewPublished(rules,staff,item.key) && can(item.key,site));
  }
});
