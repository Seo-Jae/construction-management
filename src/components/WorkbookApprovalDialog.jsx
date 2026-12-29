import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import useApprovalLine from '../hooks/useApprovalLine.js';
import ApprovalLineTools from './ApprovalLineTools.jsx';
import {canRequestLaborApproval, laborApprovalLabel} from '../utils/laborApproval';
import {monthCloseAmounts, splitTotals, validateWorkbook} from '../utils/laborWorkbook';
import LaborApprovalSummary from './LaborApprovalSummary';

const stepNames = {approved:'승인', rejected:'반려', pending:'결재 대기', waiting:'대기', cancelled:'종료'};

export default function WorkbookApprovalDialog({project, state, approval, canManage, dirty, onSubmit, onClose}) {
  const dialog = useRef(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const request = canManage && canRequestLaborApproval(approval.status);
  const issues = useMemo(() => request ? validateWorkbook(state, {closing:true}) : [], [state, request]);
  const ready = request && !dirty && !issues.length;
  const summary = useMemo(() => ({...monthCloseAmounts(state), paymentAmount:splitTotals(state).total}), [state]);
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const route = useApprovalLine(project,'labor',approval.steps?.map(s => s.userId),ready);
  const busy = sending || route.saving;
  const send = async () => {
    if (!ready || !route.valid || busy) return;
    setSending(true);
    setError('');
    try { await onSubmit(route.ids); }
    catch (e) { setError(e.message); setSending(false); }
  };
  return <dialog ref={dialog} className="lw-direct-labor-dialog lw-approval" aria-labelledby="lw-approval-title"
    onCancel={e => {e.preventDefault(); if (!busy) onClose();}}>
    <header>
      <h2 id="lw-approval-title">노임 내역서 · {request ? '결재 순서 지정' : '결재 현황'}</h2>
      <button type="button" aria-label="닫기" disabled={busy} onClick={onClose}>×</button>
    </header>
    <section className="lw-approval-content">
      <strong>{project} · {state.month}</strong>
      {approval.round && <div>
        <strong>{approval.round}차 요청 · {approval.requester} · {approval.status === 'cancelled' ? '저장본 변경으로 결재 종료' : approval.status === 'rejected' ? '반려' : laborApprovalLabel[approval.status]}</strong>
        {approval.steps?.map((step,i) => <div className="lw-approval-step" key={step.userId}>
          <span>{i+1}차 {step.fullName} · {step.position}</span><b>{stepNames[step.status]}</b>
          {step.comment && <span>{step.status === 'rejected' ? '반려 사유' : '의견'} {step.comment}</span>}
        </div>)}
      </div>}
      <LaborApprovalSummary summary={request ? summary : approval.summary || summary}/>
      {request && dirty && <strong role="alert">문서를 먼저 저장한 뒤 결재를 요청하세요.</strong>}
      {request && !dirty && !!issues.length && <div role="alert"><strong>다음 항목을 수정한 뒤 결재를 요청하세요.</strong>
        {issues.map((issue,i) => <div key={i}>{issue}</div>)}</div>}
      {ready && <ApprovalLineTools line={route} disabled={sending}/>}
      {ready && route.loading && <span>결재자를 조회하고 있습니다.</span>}
      {ready && !route.loading && !route.failure && !route.candidates.length && <span>선택 가능한 결재자가 없습니다. 다른 회원의 현장 노임 조회 권한을 확인하세요.</span>}
      {ready && route.candidates.length > 0 && route.selected.map((person,i) => <label key={i}>
        {i+1}차 결재자
        <select value={person?.userId || ''} required={i===0} disabled={busy || (i>0 && !route.ids[i-1])}
          onChange={e => {setError('');route.change(i,e.target.value);}}>
          <option value="">{i===0 ? '필수 선택' : '선택 안 함'}</option>
          {route.candidates.filter(p => !route.ids.includes(p.userId) || person===p).map(p =>
            <option key={p.userId} value={p.userId}>{p.fullName} · {p.position}</option>)}
        </select>
      </label>)}
      <span>{request ? '요청 시 최신 시공현황을 문서에 저장합니다. ' : ''}결재 중이거나 승인된 문서를 수정해 저장하면 다시 결재를 받아야 합니다.</span>
      {error && <strong role="alert">{error}</strong>}
    </section>
    <footer><button disabled={busy} onClick={onClose}>닫기</button>
      {ready && <button type="button" className="lw-direct-labor-primary" disabled={!route.valid || busy}
        onClick={send}>{sending ? '요청 중…' : approval.round ? '재결재 요청' : '결재 요청'}</button>}
    </footer>
  </dialog>;
}
