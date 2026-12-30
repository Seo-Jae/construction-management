import { useWorkLoading } from '../hooks/useWorkLoading.js';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton } from '@mui/material';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import CheckIcon from '@mui/icons-material/Check';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import {
  INBOX_FILTERS, RECENT_DAY_OPTIONS, getInboxItemFilter, getInboxRows, inboxReducer, initialInbox,
} from '../utils/approvalInboxView.js';
import { invokeApprovalFunction } from '../utils/approvalFunction.js';
import {
  deleteApprovalDocumentAsSuperAdmin,
  fetchApprovalInboxData,
} from '../utils/approvalQueries.js';
import ApprovalReportViewer from './ApprovalReportViewer.jsx';
import './ApprovalInbox.css';

const REQUEST_STATUS = {
  pending: '결재 진행 중', approved: '최종 승인', rejected: '반려', cancelled: '취소',
};
const STEP_STATUS = {
  waiting: '대기', pending: '결재 대기', approved: '승인', rejected: '반려', cancelled: '종료',
};
const ACTION_LABEL = { approve: '승인', reject: '반려', delete: '삭제' };

function StatusTag({ item, detail = false }) {
  if (item.approval_requests?.status === 'cancelled') return <span className="approval-tag">결재 취소</span>;
  const group = detail && item.approval_requests?.status === 'rejected' ? 'rejected' : getInboxItemFilter(item);
  const label = group === 'approval-completed' && item.approval_requests?.status !== 'approved'
    ? '내 승인 완료' : INBOX_FILTERS.find(filter => filter.value === group)?.label;
  return <span className="approval-tag" data-status={group}>
    {label || REQUEST_STATUS[item.approval_requests?.status] || STEP_STATUS[item.status] || '-'}
  </span>;
}

function ApprovalSteps({ steps, currentId }) {
  return (
    <>
      <h3>결재 순서</h3>
      {steps.length === 0 && <p>등록된 결재 단계가 없습니다.</p>}
      <ol className="approval-steps">
        {steps.map(step => {
          const comment = step.status !== 'rejected' && step.comment?.trim();
          const hasHistory = !!(step.acted_at || comment);
          const label = (
            <>
              <span className="approval-number" aria-label={step.step_order + '단계'}>
                {step.status === 'approved' ? <CheckIcon /> : step.step_order}
              </span>
              <span>{step.approver_name || '-'}</span>
              {hasHistory && <ExpandMoreIcon className="approval-history-icon" />}
              <span>{step.id === currentId ? '내 차례' : STEP_STATUS[step.status] || '-'}</span>
            </>
          );
          return (
            <li key={step.id} data-status={step.status}>
              {hasHistory ? (
                <details>
                  <summary className="approval-step-top">{label}</summary>
                  <div className="approval-history">
                    {step.acted_at && <time>{formatDateTime(step.acted_at)}</time>}
                    {comment && <p>{comment}</p>}
                  </div>
                </details>
              ) : <div className="approval-step-top">{label}</div>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function ApprovalConfirmation({ confirmation, valid, busy, onClose, onConfirm }) {
  const { action, title, comment } = confirmation;
  const label = ACTION_LABEL[action];
  const deleting = action === 'delete';
  return (
    <Dialog className="erp-dialog approval-confirm" open onClose={onClose} fullWidth maxWidth="xs"
      aria-labelledby="approval-confirm-title" aria-describedby="approval-confirm-message">
      <DialogTitle id="approval-confirm-title">
        {deleting ? '결재 내역 삭제' : '결재 ' + label}
        <IconButton size="small" onClick={onClose} aria-label="확인창 닫기"><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent>
        <strong>{title}</strong>
        {comment && <div className="approval-note">
          <b>{action === 'reject' ? '반려 사유' : '결재 의견'}</b>
          <p>{comment}</p>
        </div>}
        <p id="approval-confirm-message">
          {!valid ? '문서 상태가 변경되었습니다. 창을 닫고 다시 확인해 주세요.'
            : deleting ? '결재 내역을 삭제하시겠습니까? 결재 단계와 의견도 함께 삭제되며 복구할 수 없습니다.'
            : '이 문서를 ' + label + '하시겠습니까?'}
        </p>
      </DialogContent>
      <DialogActions disableSpacing>
        <Button autoFocus variant="outlined" onClick={onClose}>취소</Button>
        <Button variant="contained" color={deleting ? 'error' : 'primary'} disabled={busy || !valid}
          onClick={onConfirm}>{label}</Button>
      </DialogActions>
    </Dialog>
  );
}

const getEdgeFunctionErrorMessage = async (error) => {
  const fallback =
    error?.message || 'Edge Function 호출에 실패했습니다.';

  const response = error?.context;

  if (!response) {
    return fallback;
  }

  try {
    const readableResponse =
      typeof response.clone === 'function'
        ? response.clone()
        : response;

    const contentType =
      readableResponse.headers?.get?.('content-type') || '';

    let payload;

    if (contentType.includes('application/json')) {
      payload = await readableResponse.json();
    } else {
      const text = await readableResponse.text();
      payload = text ? { error: text } : {};
    }

    const mainMessage =
      payload?.error ||
      payload?.message ||
      payload?.details ||
      fallback;

    const extras = [
      payload?.stage ? `단계: ${payload.stage}` : '',
      payload?.code ? `코드: ${payload.code}` : '',
      payload?.hint ? `안내: ${payload.hint}` : '',
    ].filter(Boolean);

    return extras.length > 0
      ? `${mainMessage}\n${extras.join('\n')}`
      : mainMessage;
  } catch (parseError) {
    console.error(
      'Edge Function 오류 본문 해석 실패:',
      parseError,
    );
    return fallback;
  }
};

const dateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : dateTime.format(date).replaceAll('-', '.');
}

export default function ApprovalInbox({ title = '결재함' }) {
  const notify = useDashboardToast();
  const [inbox, dispatch] = useReducer(inboxReducer, initialInbox);
  const { items, stepsByRequest, days, filter, selectedId, userRole, userLabel } = inbox;
  const [comments, setComments] = useState({});
  const loadSequence = useRef(0);
  const listRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [actingRequestId, setActingRequestId] =
    useState('');
  const [previewRequest, setPreviewRequest] =
    useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [deletingRequestId, setDeletingRequestId] =
    useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const showCounts = inbox.loaded && !loadFailed;

  const [foreground, setForeground] = useState(true);
  useWorkLoading(loading && foreground);
  const loadInbox = useCallback(async (background = false) => {
    setForeground(background !== true);
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const result = await fetchApprovalInboxData();
      if (sequence !== loadSequence.current) return;
      const requestedId = new URLSearchParams(window.location.search).get('request');
      dispatch({ type: 'loaded', result, requestedId, today: new Date() });
      setLoadFailed(false);
    } catch (error) {
      if (sequence !== loadSequence.current) return;
      console.error('결재함 조회 실패:', error);
      setLoadFailed(true);
      setConfirmation(null);
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(loadInbox, 0);
    const refresh = () => loadInbox(true);
    const timer = window.setInterval(refresh, 20 * 1000);
    window.addEventListener('focus', refresh);
    window.addEventListener('approval-workflow-changed', refresh);
    return () => {
      loadSequence.current += 1;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('approval-workflow-changed', refresh);
    };
  }, [loadInbox]);

  const { counts, visible } = useMemo(() => getInboxRows(inbox), [inbox]);
  const active = visible.find(item => item.id === selectedId);
  const request = active?.approval_requests;
  const steps = stepsByRequest[active?.request_id] || [];
  const actionable = active && getInboxItemFilter(active) === 'approval-waiting';
  const expense = request?.report_type === 'expense';
  const supported = expense || ['weekly', 'proposal', 'labor', 'claim'].includes(request?.report_type);
  const rejected = request?.status === 'rejected';
  const rejectedStep = rejected && steps.find(step => step.status === 'rejected');
  const busy = !!actingRequestId || !!deletingRequestId || loading || loadFailed;
  const canDelete = userRole === '최고관리자' && !expense && request?.report_type !== 'claim';

  useEffect(() => {
    if (selectedId != null) {
      listRef.current?.querySelector('[aria-expanded="true"]')?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedId]);

  const close = useCallback(() => {
    dispatch({ type: 'close' });
    const origin = listRef.current?.querySelector('[aria-expanded="true"]');
    requestAnimationFrame(() => origin?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    if (!active || previewRequest || confirmation) return;
    const onKey = event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing &&
          !document.querySelector('.MuiModal-root:not([aria-hidden="true"])')) close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, close, previewRequest, confirmation]);

  const changeFilter = (nextFilter, nextDays) => {
    dispatch({ type: 'filter', filter: nextFilter, days: nextDays, today: new Date() });
    listRef.current?.scrollTo(0, 0);
  };

  const handleDeleteDocument = async (request) => {
    if (!canDelete || !request?.id) return;
    setDeletingRequestId(request.id);
    setErrorMessage('');

    try {
      await deleteApprovalDocumentAsSuperAdmin(request.id);

      if (previewRequest?.id === request.id) {
        setPreviewRequest(null);
      }

      window.dispatchEvent(
        new Event('approval-workflow-changed'),
      );
      window.dispatchEvent(
        new Event('report-documents-changed'),
      );
    } catch (error) {
      console.error('결재 내역 삭제 실패:', error);
      setErrorMessage(
        error?.message || '결재 내역을 삭제하지 못했습니다.',
      );
    } finally {
      setDeletingRequestId('');
    }
  };

  const handleAction = async (requestId, decision, comment) => {
    const actionName = ACTION_LABEL[decision];
    setActingRequestId(requestId);
    setErrorMessage('');

    try {
      const { data, error } =
        await invokeApprovalFunction({
          action: 'act',
          requestId,
          decision,
          comment,
        });

      if (error) {
        throw error;
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      notify(`${actionName} 처리가 완료되었습니다.`, 'success');

      window.dispatchEvent(
        new Event('approval-workflow-changed'),
      );
    } catch (error) {
      console.error('결재 처리 실패:', error);
      const detailedMessage =
        await getEdgeFunctionErrorMessage(error);
      setErrorMessage(detailedMessage);
    } finally {
      setActingRequestId('');
    }
  };

  const ask = action => {
    if (busy || !request?.id) return;
    if (expense && action === 'reject' && !comments[request.id]?.trim()) {
      notify('지출결의서 반려 사유를 입력해 주세요.', 'warning');
      document.getElementById('approval-comment')?.focus();
      return;
    }
    setConfirmation({
      action, itemId: active.id, requestId: request.id, title: request.report_title || '제목 없음',
      comment: action === 'delete' ? '' : comments[request.id] || '',
    });
  };

  // Periodic refreshes can remove a step while its confirmation is open.
  const validConfirmation = confirmation && active?.id === confirmation.itemId &&
    request?.id === confirmation.requestId && (confirmation.action === 'delete' ? canDelete : actionable);
  const confirm = () => {
    if (!validConfirmation || busy) return;
    setConfirmation(null);
    if (confirmation.action === 'delete') handleDeleteDocument(request);
    else handleAction(confirmation.requestId, confirmation.action, confirmation.comment);
  };

  const pendingCount = items.filter(
    (item) =>
      item.item_kind === 'approver' &&
      item.status === 'pending' &&
      item.approval_requests?.status === 'pending',
  ).length;

  const requesterResultCount = items.filter(
    (item) =>
      item.item_kind === 'requester' &&
      ['approved', 'rejected'].includes(
        item.approval_requests?.status,
      ),
  ).length;

  return (
    <div className="approval-inbox">
      <header className="erp-heading approval-heading">
        <h1>{title}</h1>
        <div className="approval-tools">
          <label>
            <CalendarTodayOutlinedIcon />
            <select aria-label="조회 기간" value={days}
              onChange={event => changeFilter(filter, Number(event.target.value))}>
              {RECENT_DAY_OPTIONS.map(option =>
                <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <Button variant="outlined" size="small" onClick={loadInbox} disabled={loading}
            startIcon={loading ? <CircularProgress size={14} /> : <RefreshIcon />}>새로고침</Button>
        </div>
      </header>

      <div className="approval-filters" role="group" aria-label="결재 상태">
        {INBOX_FILTERS.map(({ value, label }) => (
          <button type="button" key={value} aria-pressed={filter === value} data-status={value}
            onClick={() => changeFilter(value, days)}>
            <span>{label}</span><strong>{showCounts ? counts[value].toLocaleString() : '–'}</strong>
          </button>
        ))}
      </div>
      {loadFailed && <Alert severity="warning" action={
        <Button size="small" disabled={loading} onClick={loadInbox}>다시 조회</Button>
      }>
        {inbox.loaded ? '최신 결재 내역을 불러오지 못해 직전 조회 결과를 표시합니다.' : '결재함을 불러오지 못했습니다.'}
      </Alert>}
      {errorMessage && <Alert severity="error" onClose={() => setErrorMessage('')}>{errorMessage}</Alert>}

      <div className="approval-split" data-open={Boolean(active)}>
        <section className="approval-list" aria-label="결재 목록">
          <header><h2>결재 목록</h2><span>결재 대기 우선 · 최신순</span></header>
          <div className="approval-rows" ref={listRef} aria-busy={loading}>
            {!visible.length && (
              <div className="approval-empty" role="status">
                <InboxOutlinedIcon />
                {loading ? '결재 문서를 불러오는 중입니다.' : loadFailed
                  ? '새로고침으로 다시 조회해 주세요.' : '선택한 조건에 해당하는 결재 내역이 없습니다.'}
              </div>
            )}
            {visible.map(item => {
              const doc = item.approval_requests;
              return (
                <button type="button" key={item.id} className="approval-row"
                  aria-expanded={active === item} aria-controls={active === item ? 'approval-detail' : undefined}
                  onClick={() => dispatch({ type: 'toggle', id: item.id })}>
                  <StatusTag item={item} />
                  <span className="approval-row-info">
                    <strong>{doc?.report_title || '제목 없음'}</strong>
                    <span>
                      <span>{doc?.requester_name || '-'}</span>
                      <time>{formatDateTime(doc?.created_at)}</time>
                      {doc?.project_name && <span>{doc.project_name}</span>}
                    </span>
                  </span>
                  <ChevronRightIcon />
                </button>
              );
            })}
          </div>
          <footer className="approval-summary">
            <span><PersonOutlineIcon />{userLabel || '-'}</span>
            <span>처리할 결재 <b>{showCounts ? pendingCount.toLocaleString() + '건' : '–'}</b></span>
            <span>처리 결과 <b>{showCounts ? requesterResultCount.toLocaleString() + '건' : '–'}</b></span>
            <small>전체 기간 기준</small>
          </footer>
        </section>

        {request && (
          <aside id="approval-detail" className="approval-detail" aria-label="결재 상세">
            <header>
              <h2>결재 상세</h2>
              {canDelete && <Button className="approval-delete" size="small" variant="outlined"
                disabled={busy} onClick={() => ask('delete')}>
                {deletingRequestId === request.id ? '삭제 중' : '삭제'}
              </Button>}
              <button type="button" aria-label="결재 상세 닫기" onClick={close}><CloseIcon /></button>
            </header>
            <div className="approval-body" key={active.id}>
              <StatusTag item={active} detail />
              <h3 className="approval-title" aria-live="polite">{request.report_title || '제목 없음'}</h3>
              <dl className="approval-meta">
                <dt>현장명</dt><dd>{request.project_name || '-'}</dd>
                <dt>요청자</dt><dd>{request.requester_name || '-'}</dd>
                {request.report_type === 'claim' && <>
                  <dt>요청금액</dt><dd>{request.payload?.requested?.toLocaleString('ko-KR')}원</dd>
                  <dt>확정 반영금액</dt><dd>{request.payload?.applied?.toLocaleString('ko-KR')}원</dd>
                </>}
                {expense && <>
                  <dt>청구일</dt><dd>{request.payload?.claimDate}</dd>
                  <dt>영수자</dt><dd>{request.payload?.claimantName}</dd>
                  <dt>청구 합계</dt><dd>{request.payload?.total?.toLocaleString('ko-KR')}원</dd>
                </>}
                {request.report_type === 'labor' && <>
                  <dt>결재 회차</dt><dd>{request.payload?.round}차 요청</dd>
                  <dt>지급합계</dt><dd>{request.payload?.summary?.paymentAmount?.toLocaleString('ko-KR')}원</dd>
                </>}
                <dt>요청 일시</dt><dd>{formatDateTime(request.created_at)}</dd>
              </dl>
              <Button variant="outlined" size="small" fullWidth startIcon={<VisibilityOutlinedIcon />}
                onClick={() => setPreviewRequest({ ...request, approval_steps: steps })}
                disabled={!supported}>문서 미리보기</Button>
              <ApprovalSteps steps={steps} currentId={actionable ? active.id : null} />
              {rejected && (
                <div className="approval-note">
                  <strong>반려 사유</strong>
                  <p>{rejectedStep?.comment?.trim() || '입력된 반려 사유가 없습니다.'}</p>
                </div>
              )}
            </div>
            {actionable && (
              <footer className="approval-decision" key={'decision-' + active.id}>
                <label htmlFor="approval-comment">결재 의견</label>
                <textarea id="approval-comment" rows={2} placeholder={expense ? '승인 의견은 선택, 반려 사유는 필수입니다.' : '의견 또는 반려 사유를 입력하세요 (선택)'}
                  value={comments[active.request_id] || ''} disabled={actingRequestId === active.request_id}
                  onChange={event => {
                    const value = event.target.value;
                    setComments(previous => ({ ...previous, [active.request_id]: value }));
                  }} />
                <Button variant="outlined" disabled={busy} onClick={() => ask('reject')}>반려</Button>
                <Button variant="contained" disabled={busy} onClick={() => ask('approve')}
                  startIcon={actingRequestId === active.request_id ? <CircularProgress size={14} /> : <CheckIcon />}>
                  결재 승인
                </Button>
              </footer>
            )}
          </aside>
        )}
      </div>
      {confirmation && (
        <ApprovalConfirmation confirmation={confirmation} valid={validConfirmation} busy={busy}
          onClose={() => setConfirmation(null)} onConfirm={confirm} />
      )}
      <ApprovalReportViewer open={Boolean(previewRequest)} request={previewRequest}
        showDownload={false} onClose={() => setPreviewRequest(null)} />
    </div>
  );
}
