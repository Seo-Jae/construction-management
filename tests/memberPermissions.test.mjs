import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  groupPermissions,
  permissionBatch,
  resolvePermission,
  updateOverrides,
} from '../src/utils/memberPermissions.js';

const make = (permission_key, meta = {}) => ({ permission_key, ...meta });
const view = 'labor.cost.view';
const edit = 'labor.statement.manage';
const catalog = {
  permissions: [
    make(edit),
    make('labor.cost.edit'),
    make(view),
    make('labor.cost.purge', { is_sensitive: true }),
    make('labor.documents.view', { is_preparing: true }),
    make('claim.statement.view'),
    make('approval.inbox.view'),
    make('material.input.view'),
    make('construction.progress.view'),
    make('future.feature.view', { area_label: '신규', menu_label: '신규 메뉴' }),
  ],
  templatePermissions: [{ template_code: 'site', permission_key: view }],
};
const groups = groupPermissions(catalog.permissions);
const office = groups.find((g) => g.name === '공무 관리').menus;
const labor = office.filter((m) => m.section === '노임 관리');
const old = [
  { scopeKey: '용인', permissionKey: view, effect: 'allow' },
  { scopeKey: '*', permissionKey: 'material.input.view', effect: 'allow' },
];
const base = { role: '담당자', permissionTemplateCode: 'site', permissionOverrides: old };

test('group by sidebar sections and retain every non-sensitive permission exactly once', () => {
  const keys = groups.flatMap((g) => g.menus.flatMap((m) => m.actions.map((p) => p.permission_key)));
  assert.deepEqual(
    keys.sort(),
    catalog.permissions
      .filter((p) => !p.is_sensitive)
      .map((p) => p.permission_key)
      .sort(),
  );
  assert.equal(labor[0].entry.permission_key, view);
  assert.equal(groups.find((g) => g.name === '신규').menus[0].name, '신규 메뉴');
});
test('blocking an entire category preserves preparing, sensitive and unrelated settings', () => {
  const changes = permissionBatch(office, 'deny', '*');
  assert.deepEqual(changes.map((c) => c.permissionKey).sort(), [
    'claim.statement.view',
    'labor.cost.edit',
    view,
    edit,
  ]);
  const updated = updateOverrides(old, '*', changes);
  assert.equal(old.length, 2);
  assert.deepEqual(updated.slice(0, 2), old);
  assert.equal(resolvePermission(catalog, { ...base, permissionOverrides: updated }, view).granted, false);
  assert.equal(
    resolvePermission(catalog, { ...base, permissionOverrides: updated }, view, '용인').granted,
    true,
  );
  assert.deepEqual(updateOverrides(updated, '*', permissionBatch(office, 'inherit', '*')), old);
});
test('partial grants, read-only bulk grants and reset never grant edit or settlement', () => {
  const blocked = updateOverrides(old, '*', permissionBatch(labor, 'deny', '*'));
  const partial = updateOverrides(blocked, '*', permissionBatch(labor, 'allow', '*'));
  assert.deepEqual(updateOverrides(partial, '*', permissionBatch(labor, 'allow', '*')), partial);
  const draft = { ...base, permissionOverrides: partial };
  assert.equal(resolvePermission(catalog, draft, view).label, '허용');
  assert.equal(resolvePermission(catalog, draft, edit).label, '차단');
  assert.equal(resolvePermission(catalog, draft, 'labor.cost.edit').granted, false);
  assert.equal(resolvePermission(catalog, base, edit).label, '미부여');
  assert.equal(resolvePermission(catalog, base, view).direct, 'inherit');
  assert.equal(resolvePermission(catalog, base, view).granted, true);
});
test('project overrides do not affect other sites or global menus, super admin stays fixed', () => {
  const edits = permissionBatch(
    groups.flatMap((g) => g.menus),
    'deny',
    '용인',
  );
  assert.ok(!edits.some((e) => e.permissionKey === 'approval.inbox.view'));
  const draft = { ...base, permissionOverrides: updateOverrides(old, '용인', edits) };
  assert.equal(resolvePermission(catalog, draft, view, '용인').granted, false);
  assert.equal(resolvePermission(catalog, draft, view, '서울').granted, true);
  assert.equal(resolvePermission(catalog, { ...draft, role: '최고관리자' }, view, '용인').granted, true);
});
