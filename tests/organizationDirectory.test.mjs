import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOrganizationDirectory, fitOrganization, searchOrganization, togglePerson,
} from '../src/utils/organizationDirectory.js';

const company = { id: 'head', node_type: 'department', department: '본사' };
const site = { id: 'site', node_type: 'department', department: '용인 금어지구', parent_id: 'head' };
const manager = { id: 'manager', node_type: 'person', person_name: '김예시', position_title: '소장', parent_id: 'site' };
const staff = { id: 'staff', node_type: 'person', person_name: '김예시', position_title: '기사', parent_id: 'manager' };
const office = { id: 'office', node_type: 'person', person_name: '한예시', position_title: '실장', parent_id: 'head' };
const children = new Map([
  ['root', [company]], ['head', [office, site]], ['site', [manager]], ['manager', [staff]],
]);
const directory = buildOrganizationDirectory([site, staff, office, manager, company], children, 'root');
const ids = rows => rows.map(row => row.node.id);

test('저장된 순서와 직원 아래에 연결된 현장 인원을 유지한다', () => {
  assert.deepEqual(ids(directory.rows), ['head', 'office', 'site', 'manager', 'staff']);
  assert.deepEqual(ids(directory.people), ['office', 'manager', 'staff']);
  assert.deepEqual(ids(directory.groups.get('site')), ['manager', 'staff']);
  assert.equal(directory.byId.get('staff').path, '본사 › 용인 금어지구');
  assert.equal(directory.byId.get('staff').parents.at(-1), manager);
});

test('이름, 직책, 현장, 상위 부서로 검색하고 동명이인을 구분한다', () => {
  const search = query => ids(searchOrganization(directory.people, query));
  assert.deepEqual(search('김예시'), ['manager', 'staff']);
  assert.deepEqual(search('기사'), ['staff']);
  assert.deepEqual(search(' 용인금어 '), ['manager', 'staff']);
  assert.deepEqual(search('본사'), ['office', 'manager', 'staff']);
  assert.deepEqual(search('다른현장'), []);
  assert.deepEqual(search(''), ids(directory.people));
});

test('같은 직원은 상세를 닫고 이름이 같아도 다른 직원이면 전환한다', () => {
  const first = togglePerson(null, manager.id);
  assert.equal(first, manager.id);
  const next = togglePerson(first, staff.id);
  assert.equal(next, staff.id);
  assert.equal(togglePerson(next, staff.id), null);
});

test('상위 조직이 누락되거나 연결이 순환해도 직원을 중복 표시하지 않는다', () => {
  const orphan = { ...office, parent_id: 'inactive' };
  const loop = new Map([['manager', [staff]], ['staff', [manager]]]);
  const result = buildOrganizationDirectory([orphan, manager, staff], loop, 'root');
  assert.deepEqual(ids(result.people), ['office', 'manager', 'staff']);
  assert.deepEqual(buildOrganizationDirectory([], new Map(), 'root').rows, []);
});

test('저장된 배치의 양 끝을 기준으로 우측 패널 폭을 제외한 영역 중앙에 맞춘다', () => {
  const rects = new Map([
    ['head', { x: 500, y: 200, width: 190, height: 142 }],
    ['left', { x: 72, y: 500, width: 190, height: 142 }],
    ['right', { x: 1368, y: 700, width: 190, height: 82 }],
  ]);
  for (const [width, height] of [[1350, 740], [900, 740], [650, 300]]) {
    const { scale, x, y } = fitOrganization(rects, width, height, 0.98);
    assert.ok(scale > 0 && scale <= 0.98);
    assert.ok(Math.abs(2 * x + (72 + 1558) * scale - width) < 0.001);
    assert.ok(Math.abs(2 * y + (200 + 782) * scale - height) < 0.001);
    for (const rect of rects.values()) {
      assert.ok(x + rect.x * scale >= 19.99 && x + (rect.x + rect.width) * scale <= width - 19.99);
      assert.ok(y + rect.y * scale >= 15.99 && y + (rect.y + rect.height) * scale <= height - 15.99);
    }
  }
  assert.equal(fitOrganization(rects, 0, 300, 1), null);
  assert.equal(fitOrganization(new Map(), 500, 300, 1), null);
});
