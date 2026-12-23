import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, TextField } from '@mui/material';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import CheckIcon from '@mui/icons-material/Check';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import ReportSnapshot from '../components/ApprovalReportSnapshot.jsx';
import {
  INBOX_FILTERS, RECENT_DAY_OPTIONS, getInboxItemFilter, getInboxRows, inboxReducer, initialInbox,
} from '../utils/approvalInboxView.js';
import { invokeApprovalFunction } from '../utils/approvalFunction.js';
import {
  deleteApprovalDocumentAsSuperAdmin,
  fetchApprovalInboxData,
} from '../utils/approvalQueries.js';
import ApprovalReportViewer, {
  downloadApprovalReportExcel,
} from './ApprovalReportViewer.jsx';
import './ApprovalInbox.css';

const REQUEST_STATUS = {
  pending: '결재 진행 중', approved: '최종 승인', rejected: '반려', cancelled: '취소',
};
const STEP_STATUS = {
  waiting: '앞 단계 승인 대기', pending: '결재 대기', approved: '승인', rejected: '반려', cancelled: '종료',
};
const REPORT_TYPE_LABEL = { weekly: '주간 업무 보고', proposal: '품의 보고' };

const nameWithPosition = step =>
  [step?.approver_name, step?.approver_position].filter(Boolean).join(' ') || '-';

function StatusTag({ item }) {
  const group = getInboxItemFilter(item);
  const label = group === 'approval-completed' && item.approval_requests?.status !== 'approved'
    ? '내 승인 완료' : INBOX_FILTERS.find(filter => filter.value === group)?.label;
  return <span className="approval-tag" data-status={group}>
    {label || REQUEST_STATUS[item.approval_requests?.status] || STEP_STATUS[item.status] || '-'}
  </span>;
}

function ApprovalSteps({ steps, currentId, rejectedStep }) {
  return (
    <>
      <h3>결재 순서</h3>
      {steps.length === 0 && <p>등록된 결재 단계가 없습니다.</p>}
      <ol className="approval-steps">
        {steps.map(step => (
          <li key={step.id} data-status={step.status}>
            <span className="approval-number" aria-label={step.step_order + '단계'}>
              {step.status === 'approved' ? <CheckIcon /> : step.step_order}
            </span>
            <div>
              <div className="approval-step-top">
                <strong>{nameWithPosition(step)}</strong>
                <span>{step.id === currentId ? '내 차례' : STEP_STATUS[step.status] || '-'}</span>
              </div>
              {step.acted_at && <time>{formatDateTime(step.acted_at)}</time>}
              {step !== rejectedStep && step.comment?.trim() && <p>의견 · {step.comment}</p>}
            </div>
          </li>
        ))}
      </ol>
    </>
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
  const [loading, setLoading] = useState(false);
  const [actingRequestId, setActingRequestId] =
    useState('');
  const [previewRequest, setPreviewRequest] =
    useState(null);
  const [downloadingRequestId, setDownloadingRequestId] =
    useState('');
  const [deletingRequestId, setDeletingRequestId] =
    useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const loadInbox = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const result = await fetchApprovalInboxData();
      if (sequence !== loadSequence.current) return;
      const requestedId = new URLSearchParams(window.location.search).get('request');
      dispatch({ type: 'loaded', result, requestedId, today: new Date() });
      setErrorMessage('');
    } catch (error) {
      if (sequence !== loadSequence.current) return;
      console.error('결재함 조회 실패:', error);
      setErrorMessage(error?.message || '결재함을 불러오지 못했습니다.');
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(loadInbox, 0);
    const timer = window.setInterval(loadInbox, 20 * 1000);
    window.addEventListener('focus', loadInbox);
    window.addEventListener('approval-workflow-changed', loadInbox);
    return () => {
      loadSequence.current += 1;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener('focus', loadInbox);
      window.removeEventListener('approval-workflow-changed', loadInbox);
    };
  }, [loadInbox]);

  const { counts, visible } = useMemo(() => getInboxRows(inbox), [inbox]);
  const active = visible.find(item => item.id === selectedId);
  const request = active?.approval_requests;
  const steps = stepsByRequest[active?.request_id] || [];
  const actionable = active && getInboxItemFilter(active) === 'approval-waiting';
  const supported = ['weekly', 'proposal'].includes(request?.report_type);
  const rejected = request?.status === 'rejected';
  const rejectedStep = rejected && steps.find(step => step.status === 'rejected');
  const pendingStep = steps.find(step => step.status === 'pending');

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
    if (!active || previewRequest) return;
    const onKey = event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing &&
          !document.querySelector('.MuiModal-root:not([aria-hidden="true"])')) close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, close, previewRequest]);

  const changeFilter = (nextFilter, nextDays) => {
    dispatch({ type: 'filter', filter: nextFilter, days: nextDays, today: new Date() });
    listRef.current?.scrollTo(0, 0);
  };

  const handleDownloadReport = async (request) => {
    if (!request?.id) {
      return;
    }

    setDownloadingRequestId(request.id);
    setErrorMessage('');

    try {
      await downloadApprovalReportExcel(request);
    } catch (error) {
      console.error(
        '결재 보고서 XLS 다운로드 실패:',
        error,
      );
      setErrorMessage(
        error?.message ||
          '보고서 파일을 다운로드하지 못했습니다.',
      );
    } finally {
      setDownloadingRequestId('');
    }
  };

  const handleDeleteDocument = async (request) => {
    if (userRole !== '최고관리자' || !request?.id) return;

    if (
      !window.confirm(
        `[${request.report_title || '제목 없음'}]\n\n이 결재 내역을 삭제하시겠습니까?\n삭제하면 결재 단계와 의견도 함께 삭제되며 복구할 수 없습니다.`,
      )
    ) {
      return;
    }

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

  const handleAction = async (requestId, decision) => {
    const actionName =
      decision === 'approve' ? '승인' : '반려';

    if (
      !window.confirm(
        `해당 보고서를 ${actionName} 처리하시겠습니까?`,
      )
    ) {
      return;
    }

    setActingRequestId(requestId);
    setErrorMessage('');

    try {
      const { data, error } =
        await invokeApprovalFunction({
          action: 'act',
          requestId,
          decision,
          comment: comments[requestId] || '',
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
            <span>{label}</span><strong>{counts[value].toLocaleString()}</strong>
          </button>
        ))}
      </div>
      {errorMessage && <Alert severity="error" onClose={() => setErrorMessage('')}>{errorMessage}</Alert>}

      <div className="approval-split" data-open={Boolean(active)}>
        <section className="approval-list" aria-label="결재 목록">
          <header><h2>결재 목록</h2><span>결재 대기 우선 · 최신순</span></header>
          <div className="approval-rows" ref={listRef} aria-busy={loading}>
            {!visible.length && (
              <div className="approval-empty" role="status">
                <InboxOutlinedIcon />
                {loading ? '결재 문서를 불러오는 중입니다.' : errorMessage && !inbox.loaded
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
            <span>처리할 결재 <b>{pendingCount.toLocaleString()}건</b></span>
            <span>처리 결과 <b>{requesterResultCount.toLocaleString()}건</b></span>
            <small>전체 기간 기준</small>
          </footer>
        </section>

        {request && (
          <aside id="approval-detail" className="approval-detail" aria-label="결재 상세">
            <header>
              <h2>결재 상세</h2>
              <button type="button" aria-label="결재 상세 닫기" onClick={close}><CloseIcon /></button>
            </header>
            <div className="approval-body" key={active.id}>
              <div className="approval-kind">
                <StatusTag item={active} />
                <span>{REPORT_TYPE_LABEL[request.report_type] || request.report_type}</span>
                <span>{active.item_kind === 'requester' ? '내가 요청한 보고' : '내 결재 항목'}</span>
              </div>
              <h3 className="approval-title" aria-live="polite">{request.report_title || '제목 없음'}</h3>
              <dl className="approval-meta">
                <dt>현장명</dt><dd>{request.project_name || '-'}</dd>
                <dt>요청자</dt><dd>{request.requester_name || '-'} {request.requester_position}</dd>
                <dt>요청 일시</dt><dd>{formatDateTime(request.created_at)}</dd>
                <dt>문서 상태</dt><dd>{REQUEST_STATUS[request.status] || '-'}</dd>
                {request.status === 'pending' && <><dt>현재 결재자</dt><dd>{nameWithPosition(pendingStep)}</dd></>}
              </dl>
              <div className="approval-files">
                <Button variant="outlined" size="small" startIcon={<VisibilityOutlinedIcon />}
                  onClick={() => setPreviewRequest({ ...request, approval_steps: steps })}
                  disabled={!supported}>문서 미리보기</Button>
                <Button variant="outlined" size="small" startIcon={<FileDownloadOutlinedIcon />}
                  onClick={() => handleDownloadReport({ ...request, approval_steps: steps })}
                  disabled={!!downloadingRequestId || !supported}>
                  {downloadingRequestId === request.id ? '생성 중' : 'XLS 다운로드'}
                </Button>
                {userRole === '최고관리자' && (
                  <Button variant="outlined" size="small" color="error"
                    disabled={!!deletingRequestId || !!actingRequestId || loading}
                    onClick={() => handleDeleteDocument(request)}>
                    {deletingRequestId === request.id ? '삭제 중' : '삭제'}
                  </Button>
                )}
              </div>
              {rejected && (
                <div className="approval-rejected">
                  <strong>반려자 · {nameWithPosition(rejectedStep)}</strong>
                  <p>{rejectedStep?.comment?.trim() || '반려내용이 입력되지 않았습니다.'}</p>
                </div>
              )}
              {supported && (
                <details className="approval-snapshot">
                  <summary>보고 내용</summary>
                  <ReportSnapshot request={request} />
                </details>
              )}
              <ApprovalSteps steps={steps} currentId={actionable ? active.id : null} rejectedStep={rejectedStep} />
            </div>
            {actionable && (
              <footer className="approval-decision" key={'decision-' + active.id}>
                <TextField label="결재 의견" size="small" placeholder="선택 입력"
                  value={comments[active.request_id] || ''}
                  disabled={actingRequestId === active.request_id}
                  onChange={event => {
                    const value = event.target.value;
                    setComments(previous => ({ ...previous, [active.request_id]: value }));
                  }} />
                <Button size="small" variant="outlined" color="error"
                  disabled={!!actingRequestId || !!deletingRequestId || loading}
                  onClick={() => handleAction(active.request_id, 'reject')}>반려</Button>
                <Button size="small" variant="contained"
                  disabled={!!actingRequestId || !!deletingRequestId || loading}
                  startIcon={actingRequestId === active.request_id ? <CircularProgress size={14} /> : <CheckIcon />}
                  onClick={() => handleAction(active.request_id, 'approve')}>결재 승인</Button>
              </footer>
            )}
          </aside>
        )}
      </div>
      <ApprovalReportViewer open={Boolean(previewRequest)} request={previewRequest}
        onClose={() => setPreviewRequest(null)} />
    </div>
  );
}
