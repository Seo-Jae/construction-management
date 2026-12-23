import { useLayoutEffect, useRef, useState } from 'react';
import { Avatar, Button } from '@mui/material';
import AccountTreeOutlined from '@mui/icons-material/AccountTreeOutlined';
import BadgeOutlined from '@mui/icons-material/BadgeOutlined';
import BusinessOutlined from '@mui/icons-material/BusinessOutlined';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Close from '@mui/icons-material/Close';
import ExpandMore from '@mui/icons-material/ExpandMore';
import PersonOutlined from '@mui/icons-material/PersonOutlined';
import { searchOrganization } from '../utils/organizationDirectory.js';

export function OrganizationAvatar({ node }) {
  return <Avatar variant="rounded" className="org-avatar" src={node.photo_url || undefined} alt="">
    <PersonOutlined />
  </Avatar>;
}

export function OrganizationDirectory({ directory, selected, stats, query, onSelect }) {
  const [closed, setClosed] = useState(() => {
    const path = new Set(selected?.parents.map(node => node.id));
    return new Set(directory.rows.filter(r => r.department && r.depth > 1 && !path.has(r.node.id))
      .map(r => r.node.id));
  });
  const list = useRef(null);
  const filtering = Boolean(query);
  const rows = filtering ? searchOrganization(directory.people, query)
    : directory.rows.filter(row => !row.parents.some(parent => closed.has(parent.id)));
  const departments = directory.rows.filter(row => row.department);
  const allOpen = !departments.some(row => closed.has(row.node.id));
  const toggle = id => setClosed(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  useLayoutEffect(() => {
    const box = list.current;
    const active = box.querySelector('[aria-pressed=true]');
    if (active) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    else if (query) box.scrollTop = 0;
  }, [selected?.node.id, query]);

  return (
    <section className="org-pane org-directory" aria-label="조직 목록">
      <header className="org-head">
        <AccountTreeOutlined />
        <h2>{filtering ? '검색 결과' : '조직 목록'}</h2>
        <span aria-live="polite">{filtering ? rows.length : directory.people.length}명</span>
        {!filtering && departments.length > 0 && (
          <Button size="small" variant="outlined" onClick={() => setClosed(
            allOpen ? new Set(departments.map(row => row.node.id)) : new Set()
          )}>{allOpen ? '전체 접기' : '전체 펼치기'}</Button>
        )}
      </header>
      <div className="org-scroll" ref={list}>
        {!rows.length && <p className="org-none">일치하는 직원이 없습니다.</p>}
        {rows.map(({ node, department, depth, name, path }) => {
          const indent = { '--depth': filtering ? 0 : Math.min(7, depth) };
          if (department) return (
            <button type="button" key={node.id} className="org-row org-folder" style={indent}
              aria-expanded={!closed.has(node.id)} onClick={() => toggle(node.id)}>
              {closed.has(node.id) ? <ChevronRight /> : <ExpandMore />}
              <BusinessOutlined /><strong>{name}</strong><span className="org-tail">{stats.get(node.id)?.count || 0}명</span>
            </button>
          );
          return (
            <button type="button" key={node.id} className="org-row org-employee" style={indent}
              aria-pressed={selected?.node.id === node.id} onClick={() => {
                if (filtering) {
                  const ancestors = directory.byId.get(node.id).parents;
                  setClosed(previous => {
                    const next = new Set(previous);
                    for (const parent of ancestors) next.delete(parent.id);
                    return next;
                  });
                }
                onSelect(node);
              }}>
              {!filtering && depth > 0 && <span className="org-elbow" aria-hidden="true" />}
              <OrganizationAvatar node={node} />
              <span className="org-name"><strong>{name}</strong> {node.position_title}</span>
              <span className="org-tail">{filtering ? path || node.department : node.contact}</span>
              <ChevronRight />
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function EmployeeDetails({ selected, directory, onSelect, onClose }) {
  const { node, parents, name, path, groupId } = selected;
  const parent = parents.at(-1);
  const manager = parent?.node_type === 'person' ? parent : null;
  const peers = (directory.groups.get(groupId) || []).filter(row =>
    row.node.id !== node.id && row.node.id !== manager?.id);
  const reports = directory.people.filter(row => row.node.parent_id === node.id);
  const members = peers.length ? peers : reports;
  return (
    <aside className="org-pane org-profile" aria-label="직원 상세">
      <header className="org-head">
        <BadgeOutlined /><h2>직원 상세</h2>
        <button type="button" className="org-icon" aria-label="직원 상세 닫기" onClick={onClose}><Close /></button>
      </header>
      <div className="org-scroll" key={node.id}>
        <div className="org-id" aria-live="polite">
          <OrganizationAvatar node={node} />
          <div><strong>{name}</strong><span>{node.position_title || '직책 미입력'}</span>
            {path && <p>{parents.filter(item => item.node_type === 'department').at(-1)?.department}</p>}
          </div>
        </div>
        <dl className="org-meta">
          <dt>소속</dt><dd>{path || node.department || '최상위'}</dd>
          {manager && <><dt>상위 직원</dt><dd>
            <button type="button" onClick={() => onSelect(manager)}>{manager.person_name} {manager.position_title} <ChevronRight /></button>
          </dd></>}
          <dt>연락처</dt><dd>{node.contact || '미입력'}</dd>
        </dl>
        {members.length > 0 && <>
          <h3>{peers.length ? '같은 소속 직원' : '하위 직원'} <span>{members.length}명</span></h3>
          {members.map(row => <button type="button" key={row.node.id} className="org-row"
            onClick={() => onSelect(row.node)}>
            <OrganizationAvatar node={row.node} /><strong>{row.name}</strong>
            <span className="org-tail">{row.node.position_title}</span><ChevronRight />
          </button>)}
        </>}
      </div>
    </aside>
  );
}
