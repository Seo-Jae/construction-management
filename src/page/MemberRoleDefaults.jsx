import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { supabase } from '../supabaseClient';
import { canCopyRegular, groupPermissions, updateOverrides } from '../utils/memberPermissions.js';
import { applyRoleDefaults, changedRules, commonRules, defaultDraft, roleTemplates } from '../utils/memberRoleDefaults.js';
import MemberPermissionTree from './MemberPermissionTree.jsx';

const labels = {inherit:'기본',allow:'허용',deny:'차단'};
function permissionText(state) {
  return state.direct === 'inherit' ? '기본 · ' + state.label : labels[state.direct];
}

function Changes({rows}) {
  return <div className="um-delta">
    {rows.map(p => <div key={p.permission_key}>
      <span>{p.menu_label || p.area_label} · {p.action_label}</span>
      <span>{permissionText(p.before)} → <b>{permissionText(p.after)}</b></span>
    </div>)}
  </div>;
}

export function ApplyMemberDefault({catalog, member, name, ask, onApply}) {
  const next = applyRoleDefaults(catalog,member);
  if (!next) return null;
  const rows = changedRules(catalog,member,next);
  return <div className="um-line um-default-action">
    <span><b>{member.role} 기본 권한</b><small>{rows.length ? '공통 설정 ' + rows.length + '개 차이' : '공통 설정 일치'}</small></span>
    <button disabled={!rows.length} onClick={() => ask(member.role + ' 기본 권한 적용',
      <><p>{name}님의 공통 권한 {rows.length}개를 변경합니다. 접근 현장, 기간, 현장별 예외, 특수권한과 별도 월마감 설정은 유지합니다.</p>
        <Changes rows={rows}/><p>회원의 변경 저장을 눌러야 반영됩니다.</p></>,
      '변경안 적용', () => onApply(next))}>비교 후 적용</button>
  </div>;
}

export default function MemberRoleDefaults({catalog, initialRole, ask, onClose, onSaved}) {
  const [role,setRole] = useState(roleTemplates[initialRole] ? initialRole : '담당자');
  const [draft,edit] = useState(() => defaultDraft(catalog,role));
  const [busy,setBusy] = useState(false);
  const [error,fail] = useState('');
  const original = defaultDraft(catalog,role);
  const rows = changedRules(catalog,original,draft);
  const groups = groupPermissions(catalog.permissions.filter(canCopyRegular));
  const base = catalog.templates.find(t => t.code === roleTemplates[role]);
  const leave = action => {
    if (busy) return;
    if (rows.length) ask('기본 권한 편집 종료','저장하지 않은 기본 권한 변경을 취소하시겠습니까?', '저장 안 함', action);
    else action();
  };
  const save = async () => {
    if (!rows.length || busy) return;
    setBusy(true);
    fail('');
    try {
      const rules = commonRules(draft);
      const {data,error} = await supabase.rpc('save_construction_role_default_v1', {
        p_role:role, p_rules:rules, p_revision:catalog.roleDefaults[role].revision,
      });
      if (error) throw error;
      if (!Number.isInteger(data)) throw Error('저장 결과를 확인해 주세요.');
      onSaved(role,{rules,revision:data});
    } catch (e) {
      fail(e.message || '기본 권한을 저장하지 못했습니다.');
      setBusy(false);
    }
  };
  return <Dialog open fullWidth maxWidth="sm" className="erp-dialog um-dialog"
    onClose={() => leave(onClose)} aria-labelledby="role-defaults-title">
    <DialogTitle id="role-defaults-title">역할별 기본 권한</DialogTitle>
    <DialogContent>
      <div className="um-root um-defaults">
        <nav>{Object.keys(roleTemplates).map(label => <button key={label} aria-pressed={role===label}
          disabled={busy} onClick={() => label!==role && leave(() => {
            setRole(label);edit(defaultDraft(catalog,label));fail('');
          })}>{label}</button>)}</nav>
        {error && <Alert severity="error">{error}</Alert>}
        {!draft ? <Alert severity="warning">기본 권한을 불러올 수 없습니다. 회원 관리를 새로고침해 주세요.</Alert> : <>
          <div className="um-default-info"><b>{base.name} 기준 · 공통 설정 {draft.permissionOverrides.length}개</b>
            <p>{role==='담당자' ? '신규 현장 공사담당자 승인 시 배정한 현장에 자동 적용합니다.' :
              '공사부 관리자의 권한 설정에서 비교 후 적용할 수 있습니다.'}</p>
            <p>기존 회원의 권한과 현장 배정은 그대로 유지됩니다. 특수권한과 월마감은 개별 설정합니다.</p>
          </div>
          <MemberPermissionTree key={role} editingDefault groups={groups} catalog={catalog} draft={draft}
            ask={ask} scope="*" change={changes => edit(old=>({...old,
              permissionOverrides:updateOverrides(old.permissionOverrides,'*',changes)}))}/>
        </>}
      </div>
    </DialogContent>
    <DialogActions>
      <Button disabled={busy} onClick={()=>leave(onClose)}>닫기</Button>
      <Button variant="contained" disabled={!rows.length||busy}
        onClick={()=>ask(role+' 기본 권한 저장',<><p>공통 설정 {rows.length}개를 변경합니다. 기존 회원에게 소급 적용하지 않습니다.</p>
          <Changes rows={rows}/></>,'기본 권한 저장',save)}>
        {busy?'저장 중…':'기본 권한 저장'}</Button>
    </DialogActions>
  </Dialog>;
}
