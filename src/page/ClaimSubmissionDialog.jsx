import { useEffect, useState } from 'react';
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, IconButton } from '@mui/material';
import Close from '@mui/icons-material/CloseRounded';
import { supabase } from '../supabaseClient';
import { boardLabels, submissionFields, todayInSeoul, validateSubmission, won } from '../utils/statementBoard';
import './ClaimSubmissionDialog.css';

function MoneyField({ label, value, set, placeholder }) {
  const [editing, setEditing] = useState(false);
  return <label>{label}<input type="text" inputMode="decimal" placeholder={placeholder}
    value={editing || !value || !Number.isFinite(Number(value)) ? value : won(value).slice(0,-1)}
    onChange={event => set(event.target.value.replace(/[,\s원]/g, ''))}
    onFocus={event => { setEditing(true); event.target.select(); }} onBlur={() => setEditing(false)} /></label>;
}

export default function ClaimSubmissionDialog({ claimId, onClose, onSaved, container }) {
  const [detail, setDetail] = useState(null);
  const [fields, setFields] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [approvers, setApprovers] = useState(['']);
  const [requesting, setRequesting] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.rpc('claim_submission_v1', { p_id: claimId, p_action: 'read', p_data: {} })
      .then(({data, error: fault}) => {
        if (!alive) return;
        if (fault || !data) { setError(fault?.message || '제출 기록을 불러오지 못했습니다.'); return; }
        setDetail(data);
        setFields(submissionFields(data));
      }, () => { if (alive) setError('제출 기록을 불러오지 못했습니다.'); });
    return () => { alive = false; };
  }, [claimId]);
  const current = detail?.submission;
  const locked = !detail?.canWrite || ['pending','approved'].includes(current?.approval);
  const registered = current && current.phase !== 'unsubmitted';
  const dirty = !registered || JSON.stringify(fields) !== JSON.stringify(submissionFields(detail));
  const set = (key, value) => { setFields(prev => ({ ...prev, [key]: value })); setError(''); };
  const send = async () => {
    if (busy || locked) return;
    const validation = requesting ? (approvers.includes('') ? '결재자를 선택하세요.' : '') : validateSubmission(fields);
    if (validation) {setError(validation);return;}
    setBusy(true);
    setError('');
    try {
      const { error: fault, data } = await supabase.rpc('claim_submission_v1', {
        p_id: claimId, p_action: requesting ? 'request' : 'record',
        p_data: { version: detail.version, id: current?.id || null, ...(requesting ? {approvers} :
          { ...fields, applied: fields.applied === '' ? null : fields.applied }) },
      });
      if (fault || !(requesting ? data?.requested : data?.recorded)) throw fault || Error();
      window.dispatchEvent(new Event('approval-workflow-changed'));
      if (requesting) window.dispatchEvent(new Event('report-documents-changed'));
      onSaved(requesting ? '기성 내역서 결재를 요청했습니다.' : '원청사 제출 내역을 저장했습니다.');
    } catch (failure) {
      setError(failure?.message || '저장하지 못했습니다. 제출 내역을 다시 확인하세요.');
    } finally { setBusy(false); }
  };
  const dismiss = () => { if (!busy) onClose(); };
  return <Dialog open className="erp-dialog sb-dialog" fullWidth maxWidth="sm" container={container} onClose={dismiss}>
    <DialogTitle>{requesting ? '기성 내역서 결재 요청' : '원청사 제출 내역'}
      <IconButton aria-label="닫기" onClick={dismiss} disabled={busy} size="small" sx={{ml:'auto'}}><Close /></IconButton>
    </DialogTitle>
    <DialogContent dividers>
      {!detail && !error && '제출 기록을 확인하고 있습니다…'}
      {detail && fields && <div className="sb-form">
        <div className="sb-contract"><strong>{detail.project} · {detail.number}회차</strong>
          <span>{detail.month} · 금회 기성 {won(detail.amount)}</span></div>
        {current?.approval && <b>사내 결재 · {current.round}차 · {boardLabels[current.approval]}</b>}
        {requesting ? <>
          <div>요청금액 {won(current.requested)} / 반영금액 {won(current.applied)}</div>
          <fieldset disabled={busy}>{approvers.map((id, i) => <label key={i}>{i+1}차 결재자
            <select value={id} onChange={e => {
              setError('');
              setApprovers(approvers.map((v,j) => j === i ? e.target.value : v));
            }}>
              <option value="">결재자 선택</option>
              {detail.candidates.map(c => <option key={c.user_id} value={c.user_id}
                disabled={id !== c.user_id && approvers.includes(c.user_id)}>
                {c.full_name} · {c.position_name}
              </option>)}
            </select></label>)}
            <div>
              {approvers.length < Math.min(3, detail.candidates.length) &&
                <Button size="small" onClick={() => setApprovers([...approvers, ''])}>+ 결재자 추가</Button>}
              {approvers.length > 1 && <Button size="small" onClick={() => setApprovers(approvers.slice(0,-1))}>마지막 결재자 삭제</Button>}
            </div>
          </fieldset>
          <small>{detail.candidates.length ? '지정한 순서대로 사내 결재함에 전달됩니다.' : '이 현장의 기성 내역서를 조회할 수 있는 결재자가 없습니다.'}</small>
        </> : locked && !registered ? <span>등록된 원청사 제출 내역이 없습니다.</span> : <>
          <fieldset disabled={busy || locked}>
            <div className="sb-form-pair">
              <label>원청사 제출 상태<select value={fields.phase} onChange={e => set('phase', e.target.value)}>
                <option value="submitted">원청사 제출완료 / 미확정</option>
                <option value="confirmed">원청사 제출완료 / 확정</option>
                {registered && <option value="unsubmitted">미제출로 정정</option>}
              </select></label>
              <label>제출일<input type="date" value={fields.submittedOn} max={todayInSeoul()}
                disabled={fields.phase==='unsubmitted'} onChange={e => set('submittedOn',e.target.value)} /></label>
            </div>
            {fields.phase !== 'unsubmitted' && <div className="sb-form-pair">
              <MoneyField label="요청금액 (원)" value={fields.requested} set={v => set('requested', v)} />
              <MoneyField label="반영금액 (원)" value={fields.applied} set={v => set('applied', v)}
                placeholder={fields.phase === 'confirmed' ? '필수 입력' : '미확정 시 생략 가능'} />
            </div>}
          </fieldset>
          {fields.phase === 'unsubmitted' ? <small>저장하면 집계표에서 제출일과 두 금액을 제외합니다. 기존 이력은 보존합니다.</small>
            : <small>{locked ? '조회 전용 내역입니다.' :
              '원청사에 제출한 결과만 기록합니다. 저장해도 원청사로 전송되거나 기성 원본이 바뀌지 않습니다.'}
              {!locked && fields.phase === 'confirmed' && dirty && ' 저장 후 다시 열어 사내 결재를 요청할 수 있습니다.'}</small>}
        </>}
      </div>}
      {error && <div className="sb-validation" role="alert">{error}</div>}
    </DialogContent>
    <DialogActions>
      <Button variant="outlined" disabled={busy} onClick={requesting ? () => {setRequesting(false);setError('');} : dismiss}>
        {requesting ? '이전' : '닫기'}</Button>
      {!locked && !requesting && !dirty && current?.phase==='confirmed' &&
        <Button variant="contained" onClick={() => setRequesting(true)}>{current?.approval==='rejected'?'재결재 요청':'결재 요청'}</Button>}
      {!locked && (requesting || dirty) && <Button variant="contained" onClick={send}
        disabled={busy || (requesting && !detail.candidates.length)}>{busy ? '처리 중…' : requesting ? '결재 요청 전송' : '제출 내역 저장'}</Button>}
    </DialogActions>
  </Dialog>;
}
