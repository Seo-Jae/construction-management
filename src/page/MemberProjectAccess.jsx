import { useState } from 'react';
import { Alert, MenuItem, TextField } from '@mui/material';
import KoreanDatePicker from '../components/KoreanDatePicker.jsx';
import { ALL_PROJECTS_OPTION, canAssignAllProjects } from '../utils/memberProjects.js';

const searchKey = (value) => value.replace(/\s+/g, '').toLowerCase();
const dateFields = [['accessStartDate', '접근 시작일'], ['accessEndDate', '접근 종료일']];

export default function MemberProjectAccess({ draft, projects, disabled, onSelect, onDate }) {
  const [query, setQuery] = useState('');
  const all = draft.accessScope === 'all';
  const names = all ? [] : draft.projectNames;
  const assigned = new Map(draft.projectAccess.map((row) => [row.projectName, row]));
  const missing = names.filter((name) => !projects.includes(name));
  const visible = [...missing, ...projects].filter((name) => searchKey(name).includes(searchKey(query)));
  const toggle = (name) => onSelect(names.includes(name) ? names.filter((p) => p !== name) : [...names, name]);

  return (
    <div className="um-sites">
      {canAssignAllProjects(draft) && (
        <TextField
          select size="small" fullWidth label="현장 접근 범위" value={all ? 'all' : 'assigned'}
          disabled={disabled || draft.role === '최고관리자'}
          onChange={(event) => {
            setQuery('');
            onSelect(event.target.value === 'all' ? [ALL_PROJECTS_OPTION] : draft.uncheckedProjects?.beforeAll || []);
          }}
          sx={{ mb: 1.5 }}
        >
          <MenuItem value="assigned">소속현장</MenuItem>
          <MenuItem value="all">전체현장</MenuItem>
        </TextField>
      )}
      {all ? (
        <Alert severity="info">현재 등록 현장과 앞으로 추가될 현장까지 모두 접근합니다.</Alert>
      ) : (
        <>
          <div className="um-site-toolbar">
            <strong>소속현장</strong>
            <span role="status">{names.length}개 선택</span>
            <input type="search" aria-label="소속현장 검색" placeholder="현장명 검색"
              value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <p className="um-note">여러 현장을 선택할 수 있습니다. 날짜를 비워 두면 기간 제한 없이 접근합니다.</p>
          {missing.length > 0 && (
            <Alert severity="warning" sx={{ mb: 1 }}>
              {missing.join(', ')} — 현재 현장 목록에 없습니다. 저장하려면 해당 현장의 선택을 해제해 주세요.
            </Alert>
          )}
          <div className="um-site-list" role="group" aria-label="소속현장 선택">
            {visible.map((name) => {
              const row = assigned.get(name);
              const primary = draft.organizationType === '현장' && names[0] === name;
              return (
                <div className={'um-site-row' + (row ? ' assigned' : '')} key={name}>
                  <div className="um-site-title">
                    <label>
                      <input type="checkbox" checked={!!row} disabled={disabled} onChange={() => toggle(name)} />
                      {name}
                    </label>
                    {missing.includes(name) && <span className="um-tag rejected">미등록</span>}
                    {row?.isActive === false && <span className="um-tag">접근 중지</span>}
                    {primary && <span className="um-tag active">대표 현장</span>}
                    {row && draft.organizationType === '현장' && !primary && (
                      <button type="button" disabled={disabled} aria-label={name + ' 대표 현장으로 지정'}
                        onClick={() => onSelect([name, ...names.filter((p) => p !== name)])}>
                        대표 지정
                      </button>
                    )}
                  </div>
                  {row && (
                    <div className="um-site-period">
                      {dateFields.map(([key, label]) => (
                        <KoreanDatePicker key={key} label={label} ariaLabel={name + ' ' + label}
                          value={row[key]} onChange={(value) => onDate(name, key, value)}
                          allowClear disabled={disabled} fullWidth />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {!visible.length && <div className="um-empty">{query ? '검색되는 현장이 없습니다.' : '등록된 현장이 없습니다.'}</div>}
          </div>
        </>
      )}
    </div>
  );
}
