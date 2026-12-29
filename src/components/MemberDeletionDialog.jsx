import { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material';
import { supabase } from '../supabaseClient';

const sections = [
  ['action', '먼저 확인할 업무'],
  ['cleanup', '삭제 시 자동 정리'],
  ['retain', '그대로 보존할 자료와 이력'],
];

const personal = {
  messenger_room_members: '메신저 대화방 참여',
  messenger_user_preferences: '메신저 개인 설정',
  messenger_announcement_dismissals: '메신저 공지 숨김 설정',
  multi_process_presets: '다중 공종 개인 설정',
  labor_workbook_construction_preferences: '노임 작성 개인 설정',
  labor_download_otp_challenges: '노임 다운로드 인증 요청',
  labor_grant: '노임 현장 접근 권한 해제',
  user_access_settings_v2: '기본 권한 설정',
  user_project_access_v2: '현장 접근 설정',
  user_permission_overrides_v2: '개별 메뉴 권한',
  user_special_permissions_v2: '특수 권한',
  user_security_phone: '전화번호 인증 설정',
  user_security_phone_private: '인증 연락처',
  signup_project_requests: '가입 시 현장 신청 연결',
  signup_project_owners: '신규 현장 설정 권한',
  signup_review_delegates: '가입 승인 위임',
};

const history = {
  messenger_messages: '메신저 메시지', messenger_attachments: '메신저 첨부파일',
  messenger_announcements: '메신저 공지', messenger_rooms: '메신저 대화방',
  user_access_sessions: '접속 기록', user_access_audit_log_v2: '권한 변경 이력',
  user_account_events: '계정 상태 변경 이력', daily_reports: '출력일보',
  report_documents: '작성 문서', report_document_approval_steps: '문서 결재 이력',
  approval_steps: '결재 처리 이력', organization_chart_nodes: '조직도 기록',
  main_calendar_issues: '현장 일정', admin_dashboard_planning: '현장 계획',
  user_security_phone_audit: '연락처 변경 이력',
  permission_edits: '다른 회원의 권한 변경 기록',
  user_access_settings_v2: '기본 권한 설정 변경 기록',
  user_permission_overrides_v2: '메뉴 권한 변경 기록',
  user_special_permissions_v2: '특수 권한 변경 기록',
  labor_monthly_roster_audit: '월별 근로자 명단 변경 이력',
  labor_monthly_roster_items: '월별 근로자 명단 항목',
  labor_monthly_rosters: '월별 근로자 명단',
  labor_project_access: '현장 노임 접근 설정 기록',
  labor_sensitive_download_audit: '노임 다운로드 기록',
  labor_contract_events: '근로계약 처리 이력',
  labor_contract_forms: '근로계약 양식',
  labor_contract_requirements: '근로계약 등록부',
  labor_worker_master: '근로자 등록 정보', labor_worker_private: '근로자 상세 정보',
  labor_worker_master_audit: '근로자 변경 이력', labor_worker_private_audit: '근로자 상세 정보 변경 이력',
  labor_workers: '노임 근로자 정보',
};

const preserve = '이력에 작성자 연결이 필요합니다. 자료를 유지하려면 계정을 사용중지하세요.';
const actions = {
  org_profile: ['조직도 프로필 연결', '조직도 편집에서 프로필 사진 연결 계정을 변경하거나 이름으로 자동 연결을 선택하세요.', 'organization-chart', '조직도'],
  approval_pending: ['진행 중인 결재', '현재 결재자와 다음 결재 순서를 확인하고 상신자에게 결재 완료 또는 회수 후 재상신을 요청하세요.', 'approval-inbox', '결재함'],
  approval_requests: ['결재 요청 원본', preserve, 'approval-inbox', '결재함'],
  approval_directory: ['기존 결재자 등록', '결재자 관리에서 기존 지정을 확인하세요.', 'directory', '결재자 관리'],
  weekly_reports: ['주간 업무 보고 작성자', preserve, 'report-weekly', '주간 업무 보고'],
  weekly_overviews: ['주간 업무 총괄 작성자', preserve, 'weekly-overview', '주간 업무 작성'],
  labor_workbooks: ['노임 내역서 최종 저장자', preserve, 'labor-statement-settings', '노임 내역서'],
  labor_workbook_drafts: ['노임 내역서 임시 저장자', preserve, 'labor-statement-settings', '노임 내역서'],
  labor_workbook_months: ['노임 월마감 처리자', preserve, 'labor-statement-settings', '노임 내역서'],
  attendance_notices: ['근태 공지 작성자', preserve, 'attendance', '근태관리'],
  attendance_risk_broadcasts: ['위험 알림 발송자', preserve, 'attendance', '근태관리'],
  attendance_qr_display_sessions: ['사용 중인 근태 QR', '표시가 끝난 뒤 다시 점검하세요.', 'attendance', '근태관리'],
  attendance_qr_tokens: ['유효한 근태 QR', 'QR 만료 후 다시 점검하세요.', 'attendance', '근태관리'],
};

const linkedHistory = {
  weekly_reports: ['주간 업무 보고', '', 'report-weekly', '주간 업무 보고'],
  weekly_overviews: ['주간 업무 총괄', '', 'weekly-overview', '주간 업무 작성'],
  labor_workbooks: ['노임 내역서 최종 저장 기록', '', 'labor-statement-settings', '노임 내역서'],
  labor_workbook_months: ['노임 월마감 기록', '', 'labor-statement-settings', '노임 내역서'],
  attendance_qr_display_sessions: ['종료된 근태 QR 표시 기록', '', 'attendance', '근태관리'],
  attendance_qr_tokens: ['만료된 근태 QR 발급 기록', '', 'attendance', '근태관리'],
};

function describe({ kind, code }) {
  if (kind === 'action') return actions[code] || ['추가 확인이 필요한 업무 연결', '자료를 삭제하지 말고 시스템 관리자에게 연결 관계 확인을 요청하세요.'];
  if (kind === 'cleanup') return [personal[code] || '계정 전용 설정'];
  if (linkedHistory[code]) return linkedHistory[code];
  const label = history[code] || (code.startsWith('labor_') ? '노임·근로계약 기록' :
    code.startsWith('attendance_') ? '근태 기록' : '업무 변경 이력');
  if (code === 'user_access_sessions') return [label, '', 'history', '접속 기록'];
  if (code === 'user_access_audit_log_v2') return [label, '', 'audit', '변경이력'];
  return [label];
}

function groupItems(data, id) {
  if (data?.userId !== id || !Array.isArray(data.items) || typeof data.canDelete !== 'boolean') throw Error();
  const groups = Object.fromEntries(sections.map(([key]) => [key, new Map()]));
  for (const item of data.items) {
    const { kind, count, code } = item;
    if (!(groups[kind] instanceof Map) || !Number.isSafeInteger(count) || count < 1 || typeof code !== 'string') throw Error();
    const [title, hint, route, menu] = describe(item);
    const project = item.project?.trim() || '';
    const label = [title, project, item.period, code === 'approval_directory' && item.order + '순위'].filter(Boolean).join(' · ');
    const previous = groups[kind].get(label);
    groups[kind].set(label, { label, hint, route, menu, project, link: item, count: count + (previous?.count || 0) });
  }
  if (data.canDelete !== (groups.action.size === 0)) throw Error();
  groups.released = data.releasedApprovers ?? [];
  return groups;
}

function FirstApprover({ id, name, saving, setSaving, retry }) {
  const [options, setOptions] = useState(null);
  const [rank, setRank] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    supabase.rpc('first_report_approver_v1', { p_user_id: id }).then(({data, error}) => {
      if (!active) return;
      if (error || !Array.isArray(data?.ranks)) setError('신규 지정 가능 여부를 불러오지 못했습니다. 다시 점검해 주세요.');
      else setOptions(data);
    });
    return () => { active = false; };
  }, [id]);
  async function assign() {
    if (saving || !options?.ranks.includes(rank)) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('first_report_approver_v1', { p_user_id: id, p_order: rank });
      if (error || data?.assigned !== rank) {
        setError('지정 결과를 확인하지 못했습니다. 회원 상태와 순위를 다시 점검해 주세요.');
        return;
      }
      retry(`${name}님을 ${rank}순위 결재자로 지정했습니다.`);
    } finally { setSaving(false); }
  }
  if (error || options?.reason) return <Alert severity="warning">{error || options.reason}</Alert>;
  if (!options) return <p>결재함 권한과 비어 있는 순위를 확인하고 있습니다.</p>;
  return <section className="um-check-group">
    <h3>품의보고서 · 지출결의서 신규 결재자 지정</h3>
    <p>새 결재 요청에 적용됩니다. 기존 문서, 진행 중인 결재선과 회원 권한은 유지됩니다.</p>
    {rank ? <>
      <Alert severity="warning">{name}님을 {rank}순위 결재자로 지정하시겠습니까?</Alert>
      <DialogActions>
        <Button disabled={saving} onClick={() => setRank(null)}>취소</Button>
        <Button variant="contained" disabled={saving} onClick={assign}>지정 확정</Button>
      </DialogActions>
    </> : <DialogActions>{options.ranks.map(n =>
      <Button variant="outlined" key={n} onClick={() => setRank(n)}>{n}순위 지정</Button>)}</DialogActions>}
  </section>;
}

export default function MemberDeletionDialog({ account, onClose, onNavigate, onDeleted, directoryOnly = false }) {
  const { auth_user_id: id, email, manager_name: name } = account;
  const [attempt, setAttempt] = useState(0);
  const [groups, setGroups] = useState(null);
  const [failed, setFailed] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [directory, setDirectory] = useState(null);
  const [confirmChange, setConfirmChange] = useState(false);
  const canContinue = !directoryOnly && groups?.action.size === 0 && Boolean(email?.trim());
  const ready = canContinue && confirmation?.trim().toLowerCase() === email.trim().toLowerCase();

  useEffect(() => {
    let current = true;
    async function check() {
      try {
        const { data, error } = await supabase.rpc('admin_precheck_user_deletion_v2', { p_user_id: id });
        if (error) throw error;
        const next = groupItems(data, id);
        if (current) setGroups(next);
      } catch {
        if (current) setFailed(true);
      }
    }
    check();
    return () => { current = false; };
  }, [id, attempt]);

  function retry(message = '') {
    setDirectory(null);
    setConfirmChange(false);
    setNotice(message);
    setConfirmation(null);
    setFailed(false);
    setGroups(null);
    setAttempt(value => value + 1);
  }
  const pending = groups && [...groups.action.values()].some(row => row.link.code === 'approval_pending');
  const entries = groups ? [
    ...[...groups.action.values()].map(row => row.link).filter(item => item.code === 'approval_directory'),
    ...groups.released,
  ] : [];
  const entry = directory || (directoryOnly && entries.length === 1 ? entries[0] : null);
  const restoring = Boolean(entry?.releasedAt);
  const blocked = restoring ? entry.inactiveMember || entry.occupied : pending;
  async function changeDesignation() {
    if (!entry?.recordId || !confirmChange || blocked || saving) return;
    setSaving(true);
    try {
      const params = { p_user_id: id, p_approver_id: entry.recordId };
      const { error } = restoring
        ? await supabase.rpc('admin_restore_legacy_approver', {
          ...params, p_expected_order: entry.order, p_released_at: entry.releasedAt,
        })
        : await supabase.rpc('admin_release_legacy_approver', params);
      if (error) throw error;
      retry(restoring ? `${name}님을 기존 ${entry.order}순위 결재자로 재지정했습니다.`
        : '기존 결재자 지정을 해제했습니다. 회원 계정과 결재 이력은 유지됩니다.');
    } catch {
      retry('변경 결과를 확인하지 못했습니다. 최신 지정 상태를 다시 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  }
  const leaveDirectory = directoryOnly ? onClose : () => retry();
  if (directoryOnly || entry) return (
    <Dialog className="erp-dialog um-dialog" open maxWidth="sm" fullWidth onClose={saving ? undefined : leaveDirectory}>
      <DialogTitle>결재자 관리</DialogTitle>
      <DialogContent aria-live="polite">
        <div className="um-check-person"><strong>{name}</strong> {email}</div>
        {notice && <Alert severity="info">{notice}</Alert>}
        {failed ? <Alert severity="error">결재자 지정을 조회하지 못했습니다. 다시 점검해 주세요.</Alert>
          : !groups ? <p>결재자 지정을 확인하고 있습니다.</p>
          : !entries.length ? <FirstApprover key={id} id={id} name={name} saving={saving} setSaving={setSaving} retry={retry}/>
          : <section className="um-check-group">
            <h3>기존 결재자 등록</h3>
            {(entry ? [entry] : entries).map(item => (
              <div key={item.recordId}>
                <span>{item.position || '직급 미등록'} · {item.releasedAt ? '기존 ' : ''}{item.order}순위</span>
                <b>{item.releasedAt ? '해제됨' : '지정 중'}</b>
                {!entry && <Button variant="outlined" onClick={() => setDirectory(item)}>선택</Button>}
              </div>
            ))}
          </section>}
        {entry && <>
          <p>기존 결재자 목록만 변경됩니다. 회원 권한과 결재 문서, 처리 이력은 유지됩니다.</p>
          {!restoring && pending && <Alert severity="warning">진행 중인 결재를 먼저 처리해 주세요.</Alert>}
          {entry.inactiveMember && <Alert severity="warning">사용 중인 회원만 재지정할 수 있습니다.</Alert>}
          {entry.occupied && <Alert severity="warning">다른 결재자가 이미 {entry.order}순위에 지정되어 있습니다.</Alert>}
          {confirmChange && <Alert severity="warning">{restoring
            ? `${name}님을 기존 ${entry.order}순위 결재자로 다시 지정하시겠습니까?`
            : `${name}님의 기존 결재자 지정을 해제하시겠습니까?`}</Alert>}
        </>}
      </DialogContent>
      <DialogActions>
        <Button disabled={saving} onClick={leaveDirectory}>{directoryOnly ? '닫기' : '돌아가서 재점검'}</Button>
        {directoryOnly && !confirmChange && <Button disabled={saving || (!groups && !failed)} onClick={() => retry()}>다시 점검</Button>}
        {entry && (confirmChange ? <>
          <Button disabled={saving} onClick={() => setConfirmChange(false)}>취소</Button>
          <Button color={restoring ? 'primary' : 'error'} variant="contained" disabled={saving || blocked}
            onClick={changeDesignation}>{restoring ? '재지정 확정' : '지정 해제 확정'}</Button>
        </> : <Button variant="outlined" disabled={blocked || !entry.recordId} onClick={() => setConfirmChange(true)}>
          {restoring ? '기존 순위로 재지정' : '지정 해제'}
        </Button>)}
      </DialogActions>
    </Dialog>
  );
  async function remove() {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('admin_delete_user_account', {
        p_user_id: id, p_confirmation_email: confirmation.trim(),
      });
      if (error) throw error;
    } catch {
      setSaving(false);
      retry('삭제가 완료되지 않았습니다. 최신 점검 결과와 계정 상태를 확인해 주세요.');
      return;
    }
    onDeleted();
  }

  return (
    <Dialog className="erp-dialog um-dialog" open onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{confirmation === null ? '회원 삭제 사전 점검' : '회원 계정 영구삭제'}</DialogTitle>
      <DialogContent aria-live="polite">
        <div className="um-check-person"><strong>{name || '이름 미등록'}</strong> {email}</div>
        {notice && <Alert severity="info">{notice}</Alert>}
        {failed ? <Alert severity="error">연결 자료를 확인하지 못했습니다. 권한과 연결 상태를 확인한 뒤 다시 점검하세요.</Alert>
          : !groups ? <p>연결된 업무와 이력을 확인하고 있습니다.</p>
          : confirmation === null ? (
            <>
              <Alert severity={canContinue ? 'info' : 'warning'}>
                {canContinue ? '삭제를 막는 업무가 없습니다. 아직 변경된 내용은 없습니다.'
                  : !email?.trim() ? '대상 이메일을 확인할 수 없습니다.' : '먼저 아래 업무를 확인하세요. 이관이 어려우면 회원 관리에서 사용중지를 선택하세요.'}
              </Alert>
              {groups.released.length > 0 && <section className="um-check-group">
                <h3>해제된 결재자 지정</h3>
                {groups.released.map(item => (
                  <div key={item.recordId}>
                    <span>기존 {item.order}순위 · 해제됨</span>
                    <Button size="small" variant="outlined" onClick={() => setDirectory(item)}>결재자 관리 이동</Button>
                  </div>
                ))}
              </section>}
              {sections.map(([kind, title]) => (
                <section key={kind} className="um-check-group">
                  <h3>{title} · {[...groups[kind].values()].reduce((sum, row) => sum + row.count, 0).toLocaleString()}건</h3>
                  {!groups[kind].size && <div>해당 없음</div>}
                  {[...groups[kind].values()].map(({ label, hint, count, route, menu, project, link }) => (
                    <div key={label}>
                      <span>{label}{hint && <small>{hint}</small>}</span>
                      <b>{count.toLocaleString()}건</b>
                      {route && <Button size="small" variant="outlined"
                        onClick={() => route === 'directory' ? setDirectory(link) : onNavigate(route, project, link)}>{menu} 이동</Button>}
                    </div>
                  ))}
                </section>
              ))}
              <p className="um-check-note">업무 자료와 기록은 남고 로그인 계정과의 연결만 해제됩니다. 관련 메뉴 확인 후 회원 관리에서 다시 점검할 수 있습니다.</p>
            </>
          ) : (
            <>
              <Alert severity="error">삭제한 계정은 복구할 수 없습니다. 개인 설정과 접근 권한이 정리됩니다.</Alert>
              <TextField autoFocus fullWidth size="small" margin="normal" label="삭제 대상 이메일 입력"
                value={confirmation} onChange={e => setConfirmation(e.target.value)} disabled={saving} />
            </>
          )}
      </DialogContent>
      <DialogActions>
        <Button disabled={saving} onClick={onClose}>취소</Button>
        {confirmation === null ? <>
          <Button variant="outlined" disabled={!groups && !failed} onClick={() => retry()}>다시 점검</Button>
          <Button variant="contained" disabled={!canContinue} onClick={() => setConfirmation('')}>삭제 확인으로</Button>
        </> : <>
          <Button disabled={saving} onClick={() => retry()}>점검으로 돌아가기</Button>
          <Button color="error" variant="contained" disabled={!ready || saving} onClick={remove}>{saving ? '삭제 중…' : '계정 영구삭제'}</Button>
        </>}
      </DialogActions>
    </Dialog>
  );
}
