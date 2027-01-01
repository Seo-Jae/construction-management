import { LABOR_CLOSE, followsLaborEdit } from '../utils/memberPermissions.js';
import { useState } from 'react';
import { permissionBatch, resolvePermission } from '../utils/memberPermissions.js';

const effectLabel = { allow: '허용', deny: '차단', inherit: '기본', undefined: '기본' };
const notes = {
  'construction.weekly_overview': '담당자에게는 주간 업무 총괄 메뉴가 표시되지 않습니다.',
  'construction.weekly_archive': '담당자에게는 주간 업무 총괄 메뉴가 표시되지 않습니다.',
  'construction.dashboard': '현장 일정 등록과 수정은 Dashboard 수정 권한이 필요합니다.',
  'labor.statement': '문서 작성과 저장에 사용합니다. 담당자의 월마감은 별도로 허용하세요.',
  'material.input': '일위대가 작성, 자재 실행물량 산출, 자재 투입 현황의 조회 권한이 함께 바뀝니다.',
  'construction.progress': '공종별 현황 입력과 옵션 관리가 조회 권한을 함께 사용합니다.',
  'report.expense': '본인 지출결의서에 대한 별도 접근 기준은 유지됩니다.',
};
export function ScopeSelect({ draft, scope, setScope }) {
  const names = draft.projectNames;
  return (
    <select aria-label="권한 적용 범위" value={scope} onChange={(e) => setScope(e.target.value)}>
      <option value="*">전체 현장 공통</option>
      {names
        .filter((n) => n !== '전체현장')
        .map((n) => (
          <option key={n}>{n}</option>
        ))}
    </select>
  );
}

export function MenuEditor({ menu, catalog, draft, scope, change, editingDefault }) {
  const fixed = draft.role === '최고관리자' || (scope !== '*' && menu.global);
  const effectiveScope = menu.global ? '*' : scope;
  const state = (key) => resolvePermission(catalog, draft, key, effectiveScope);
  const close = menu.id === LABOR_CLOSE;
  if (close && followsLaborEdit(draft.role)) {
    return (
      <div className="um-actions">
        최고관리자와 관리자는 접근 가능한 현장에서 월마감이 기본 허용됩니다.
        관리자의 노임 조회 또는 내역서 작성이 차단되면 월마감도 제한됩니다.
      </div>
    );
  }
  const dashboard = menu.id === 'construction.dashboard';
  const dashboardKeys = ['construction.dashboard.view', 'construction.dashboard.manage'];
  const mode = !state(dashboardKeys[0]).granted ? 'deny' : state(dashboardKeys[1]).granted ? 'edit' : 'view';
  return (
    <div className="um-actions">
      {close && (
        <small>
          노임 조회와 내역서 작성이 모두 필요합니다.{' '}
          {scope === '*'
            ? '공통 허용은 모든 접근 현장에 적용됩니다. 한 곳만 허용하려면 먼저 현장을 선택하세요.'
            : '이 현장에만 적용합니다.'}
        </small>
      )}
      {notes[menu.id] && <small>{notes[menu.id]}</small>}
      {menu.global && scope !== '*' && <small>전체 현장 공통에서 설정하는 메뉴입니다.</small>}
      {dashboard && dashboardKeys.every((key) => menu.actions.some((p) => p.permission_key === key)) && (
        <div className="um-line">
          <strong>Dashboard</strong>
          <select
            aria-label="Dashboard 접근"
            disabled={fixed}
            value={mode}
            onChange={(e) =>
              change(
                dashboardKeys.map((permissionKey, i) => ({
                  permissionKey,
                  effect: e.target.value === 'edit' || (!i && e.target.value === 'view') ? 'allow' : 'deny',
                })),
              )
            }
          >
            <option value="view">조회</option>
            <option value="edit">수정</option>
            <option value="deny">차단</option>
          </select>
        </div>
      )}
      {menu.actions.map((p) => {
        const { base, roleDefault, common, project, direct, label, granted } = state(p.permission_key);
        return (
          <div className="um-action" key={p.permission_key}>
            <div>
              <strong>{p.action_label}</strong>
              {p.is_preparing && ' · 준비 중'}
              <small>
                {close ? '기본 미부여' : roleDefault ? '관리자 기본 허용' : base ? '템플릿 허용' : '템플릿 미부여'} › {editingDefault ? '역할' : '개인'} {effectLabel[common]}
                {effectiveScope !== '*' && ' › 현장 ' + effectLabel[project]}
              </small>
            </div>
            <span className={'um-tag ' + (granted ? 'active' : label === '차단' ? 'rejected' : '')}>
              {label}
            </span>
            <select
              disabled={fixed}
              aria-label={menu.name + ' ' + p.action_label}
              value={direct}
              onChange={(e) => change([{ permissionKey: p.permission_key, effect: e.target.value }])}
            >
              <option value="inherit">기본 상속</option>
              <option value="allow">허용</option>
              <option value="deny">차단</option>
            </select>
          </div>
        );
      })}
    </div>
  );
}

export default function MemberPermissionTree({ groups, ask, ...props }) {
  const { draft, scope, change, catalog, editingDefault } = props;
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState({});
  const keyword = search.trim().toLowerCase();
  const fixed = draft.role === '최고관리자';
  function controls(name, menus) {
    if (fixed || keyword) return null;
    return (
      <div className="um-inline">
        {Object.entries({ allow: '조회 허용', deny: '전체 차단', inherit: '기본 복원' }).map(
          ([effect, label]) => {
            const edits = permissionBatch(menus, effect, scope);
            const changed = edits.filter(
              (c) => resolvePermission(catalog, draft, c.permissionKey, scope).direct !== effect,
            );
            return (
              <button
                key={effect}
                disabled={!changed.length}
                aria-label={name + ' ' + label}
                onClick={() =>
                  ask(
                    name + ' · ' + label,
                    <>
                      <p>
                        {editingDefault ? draft.role+' 기본 권한' : scope === '*' ? '전체 현장 공통' : scope}에서 일반 권한 {changed.length}개를
                        변경합니다.
                      </p>
                      <p>
                        노임 월마감, 특수권한, 준비 중인 기능과 다른 범위의 설정은 유지됩니다. 저장 전까지
                        변경을 취소할 수 있습니다.
                      </p>
                      {menus.some((m) => m.id === 'report.expense') && (
                        <p>담당자와 관리자의 소속 현장 지출결의서 기본 접근은 유지됩니다.</p>
                      )}
                      {menus.map((m) => {
                        const actions = m.actions.filter((p) =>
                          changed.some((c) => c.permissionKey === p.permission_key),
                        );
                        return (
                          actions.length > 0 && (
                            <p key={m.id}>
                              <b>{m.name}</b> · {actions.map((p) => p.action_label).join(', ')}
                            </p>
                          )
                        );
                      })}
                    </>,
                    '변경안 적용',
                    () => {
                      change(changed);
                      setExpanded((old) => ({ ...old, [name]: true }));
                    },
                  )
                }
              >
                {label}
              </button>
            );
          },
        )}
      </div>
    );
  }
  const visible = groups
    .map((g) => ({
      ...g,
      menus: g.menus.filter((m) =>
        [g.name, m.name, m.section, ...m.actions.map((p) => p.action_label)]
          .join(' ')
          .toLowerCase()
          .includes(keyword),
      ),
    }))
    .filter((g) => g.menus.length);
  return (
    <>
      <div className="um-line">
        <input
          type="search"
          placeholder="메뉴·동작 검색"
          aria-label="메뉴·동작 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!editingDefault && <ScopeSelect {...props} />}
      </div>
      <p className="um-note">
        {editingDefault ? '기본 상속은 템플릿 설정을 따릅니다. 조회 허용은 작성·삭제 권한을 바꾸지 않습니다.' : fixed
          ? '최고관리자는 모든 메뉴를 사용할 수 있습니다.'
          : '템플릿 → 개인 공통 → 현장별 순으로 적용됩니다. 조회 허용은 작성·삭제 권한을 바꾸지 않습니다.'}
        {draft.accessScope === 'all' && ' 전체현장 계정에는 공통 설정만 적용할 수 있습니다.'}
        {scope === '*' &&
          draft.permissionOverrides.some((o) => o.scopeKey !== '*') &&
          ' 현장별 예외가 우선합니다.'}
      </p>
      {!visible.length && <p>일치하는 메뉴가 없습니다.</p>}
      {visible.map(({ name, menus }) => {
        const open = !!keyword || !!expanded[name];
        const status = (m) =>
          resolvePermission(catalog, draft, m.entry.permission_key, m.global ? '*' : scope);
        const usable = menus.filter((m) => !m.entry.is_preparing);
        const count = usable.filter((m) => status(m).granted).length;
        return (
          <section className="um-branch" key={name}>
            <div className="um-line">
              <button
                className="um-expand"
                aria-expanded={open}
                onClick={() => setExpanded({ ...expanded, [name]: !open })}
              >
                {open ? '▾' : '▸'} {name}{' '}
                <small>
                  {count > 0 && count < usable.length ? '부분 허용 ' : ''}
                  {count}/{usable.length}
                </small>
              </button>
              {controls(name, menus)}
            </div>
            {open &&
              menus.map((m, i) => {
                const entry = status(m);
                return (
                  <div key={m.id}>
                    {m.section && menus[i - 1]?.section !== m.section && (
                      <div className="um-line um-section">
                        <b>{m.section}</b>
                        {controls(
                          m.section,
                          menus.filter((s) => s.section === m.section),
                        )}
                      </div>
                    )}
                    <details open={keyword ? true : undefined}>
                      <summary>
                        {m.name} {m.entry.is_preparing && '· 준비 중'}
                        <span
                          className={
                            'um-tag ' + (entry.granted ? 'active' : entry.label === '차단' ? 'rejected' : '')
                          }
                        >
                          {entry.label}
                        </span>
                      </summary>
                      <MenuEditor menu={m} {...props} />
                    </details>
                  </div>
                );
              })}
          </section>
        );
      })}
    </>
  );
}
