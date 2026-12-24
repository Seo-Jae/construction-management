import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import DownloadIcon from '@mui/icons-material/Download';
import EditIcon from '@mui/icons-material/EditOutlined';
import PreviewIcon from '@mui/icons-material/VisibilityOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import NextIcon from '@mui/icons-material/ChevronRight';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { deleteProposalReportDocuments } from '../utils/reportDocuments.js';
import { canDeleteProposal, canEditProposal, proposalAmount, proposalStates, proposalTitle } from '../utils/proposalReport.js';
import './ProposalReport.css';

const stepLabels = { approved: '승인', pending: '결재 중', rejected: '반려', cancelled: '취소' };
const stamp = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

function Status({ status }) {
  return <span className="pr-status" data-status={status}>{proposalStates[status] || status}</span>;
}

function Detail({ item, formatDate, actions, onClose }) {
  const data = item.payload || {};
  const steps = item.approval_steps || [];
  const amount = proposalAmount(data.amount);
  return (
    <aside className="pr-panel pr-detail" aria-label="품의 상세">
      <div className="pr-bar">
        <h2>품의 상세</h2>
        <IconButton size="small" aria-label="품의 상세 닫기" onClick={onClose}><CloseIcon /></IconButton>
      </div>
      <div className="pr-scroll pr-info" key={item.id}>
        <div className="pr-byline"><Status status={item.status} />
          <span>{item.author_name} {item.author_position} · {data.reportDate?.replaceAll('-', '.') || formatDate(item.created_at)}</span>
        </div>
        <h3>{proposalTitle(item)}</h3>
        {steps.length > 0 && (
          <ol className="pr-route" aria-label="결재 순서">
            {steps.map((step, index) => (
              <li key={step.id} data-state={step.status}>
                {index > 0 && <NextIcon />}
                <span>{step.approver_name} {step.approver_position}
                  <small>{stepLabels[step.status] || '대기'}</small>
                </span>
              </li>
            ))}
          </ol>
        )}
        {steps.filter(step => step.status === 'rejected').map(step => (
          <div key={step.id} className="pr-reason">
            <strong>반려 사유</strong>
            <small>{step.approver_name} {step.approver_position} {step.acted_at && stamp.format(new Date(step.acted_at))}</small>
            <p>{step.comment?.trim() || '등록된 반려 의견이 없습니다.'}</p>
          </div>
        ))}
        <section className="pr-summary">
          <h2>품의 내용</h2>
          {data.reportLines?.some(line => line?.trim())
            ? data.reportLines.map((line, index) => <p key={index}>{line}</p>)
            : <p>작성된 내용이 없습니다.</p>}
        </section>
        <dl>
          <dt>품명</dt><dd>{data.itemName || '–'}</dd>
          <dt>금액</dt><dd><strong>{amount ? amount + '원' : '–'}</strong></dd>
          <dt>비고</dt><dd>{data.note || '–'}</dd>
          <dt>결재 요청일</dt><dd>{formatDate(item.submitted_at)}</dd>
          <dt>결재 완료일</dt><dd>{item.status === 'approved' ? formatDate(item.completed_at) : '–'}</dd>
        </dl>
      </div>
      <div className="pr-actions pr-foot">{actions}</div>
    </aside>
  );
}

export default function ProposalReportList({
  documents, currentUserId, currentUserRole, loading, errorMessage, downloadingId,
  onRefresh, formatDate, onCreate, onEdit, onPreview, onDownload,
}) {
  const notify = useDashboardToast();
  const [filter, setFilter] = useState('all');
  const [activeId, setActiveId] = useState(null);
  const [checked, setChecked] = useState([]);
  const [confirmation, setConfirmation] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const rows = documents.filter(item => filter === 'all' || item.status === filter);
  const active = rows.find(item => item.id === activeId);
  const eligible = rows.filter(item => canDeleteProposal(item, currentUserId, currentUserRole));
  const available = new Set(eligible.map(item => item.id));
  const selection = checked.filter(id => available.has(id));

  useEffect(() => {
    if (!activeId || confirmation) return;
    const dismiss = event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"]')) {
        setActiveId(null);
      }
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [activeId, confirmation]);

  const remove = async () => {
    const ids = confirmation.filter(id => available.has(id));
    if (!ids.length || ids.length !== confirmation.length) {
      setConfirmation(null);
      notify('문서 상태가 바뀌었습니다. 삭제할 문서를 다시 선택해 주세요.', 'warning');
      return;
    }
    setDeleting(true);
    try {
      const { deletedCount } = await deleteProposalReportDocuments(ids);
      if (ids.includes(activeId)) setActiveId(null);
      setChecked([]);
      const skipped = ids.length - deletedCount;
      notify(`품의 보고 ${deletedCount}건을 삭제했습니다.` + (skipped > 0 ? ` 권한 또는 문서 상태가 바뀐 ${skipped}건은 유지했습니다.` : ''), skipped ? 'warning' : 'success');
    } catch (error) {
      notify(error?.message || '품의 보고를 삭제하지 못했습니다.', 'error');
    } finally {
      setDeleting(false);
      setConfirmation(null);
    }
  };

  const commands = item => (
    <>
      {available.has(item.id) && (
        <Tooltip title="이 문서 삭제">
          <IconButton className="pr-remove" aria-label="이 문서 삭제" disabled={deleting}
            onClick={() => setConfirmation([item.id])}><DeleteIcon /></IconButton>
        </Tooltip>
      )}
      <Button variant="outlined" startIcon={<PreviewIcon />} onClick={() => onPreview(item)}>미리보기</Button>
      <Button variant="outlined" startIcon={<DownloadIcon />} disabled={Boolean(downloadingId)}
        onClick={event => onDownload(event, item)}>{downloadingId === item.id ? '생성 중' : '엑셀'}</Button>
      {canEditProposal(item, currentUserId) && (
        <Button variant={active ? 'contained' : 'outlined'} startIcon={<EditIcon />} onClick={() => onEdit(item)}>
          {item.status === 'rejected' ? '반려 건 수정' : '이어서 작성'}
        </Button>
      )}
    </>
  );

  return (
    <section className="pr-page">
      <header className="pr-heading">
        <h1>품의 보고</h1>
        <div className="pr-actions">
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={onRefresh} disabled={loading}>새로고침</Button>
          <Button variant="outlined" startIcon={<DeleteIcon />} disabled={!selection.length || deleting}
            onClick={() => setConfirmation(selection)}>선택 삭제{selection.length > 0 && ` (${selection.length})`}</Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={onCreate}>새 품의 작성</Button>
        </div>
      </header>
      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
      <div className={'pr-layout' + (active ? ' has-detail' : '')}>
        <div className="pr-panel pr-list">
          <nav className="pr-tabs" aria-label="결재 상태">
            {Object.entries({ all: '전체', ...proposalStates }).map(([key, label]) => {
              const count = key === 'all' ? documents.length : documents.filter(item => item.status === key).length;
              if (key === 'cancelled' && count === 0 && key !== filter) return null;
              return (
                <button type="button" key={key} aria-pressed={filter === key}
                  onClick={() => { if (filter !== key) { setFilter(key); setActiveId(null); setChecked([]); } }}>
                  {label} <b>{count}</b>
                </button>
              );
            })}
          </nav>
          <div className="pr-scroll" aria-busy={loading}>
            <div className="pr-row pr-caption">
              <Checkbox size="small" checked={selection.length > 0 && selection.length === available.size}
                indeterminate={selection.length > 0 && selection.length < available.size}
                disabled={!available.size || deleting} slotProps={{ input: { 'aria-label': '표시된 삭제 가능 문서 전체 선택' } }}
                onChange={e => setChecked(e.target.checked ? [...available] : [])} />
              <div className="pr-cells"><span>작성일</span><span>제목</span><span className="pr-writer">작성자</span>
                <span className="pr-when">결재 요청일</span><span className="pr-when">결재 완료일</span><span>결재 상태</span>
              </div>
              {!active && <span className="pr-quick">문서 작업</span>}
            </div>
            {!rows.length && <div className="pr-empty">{loading ? '품의 보고 조회 중…' : '해당하는 품의 보고가 없습니다.'}</div>}
            {rows.map(item => (
              <div key={item.id} className="pr-row" data-selected={active?.id === item.id}>
                <Checkbox size="small" disabled={!available.has(item.id) || deleting}
                  slotProps={{ input: { 'aria-label': proposalTitle(item) + ' 삭제 선택' } }}
                  checked={selection.includes(item.id)} onChange={event => setChecked(event.target.checked
                    ? [...selection, item.id] : selection.filter(id => id !== item.id))} />
                <button type="button" className="pr-cells" aria-expanded={active?.id === item.id}
                  onClick={() => setActiveId(id => id === item.id ? null : item.id)}>
                  <span>{formatDate(item.created_at)}</span>
                  <span className="pr-subject"><strong>{proposalTitle(item)}</strong>
                    <small>{item.author_name} {item.author_position}</small>
                  </span>
                  <span className="pr-writer">{item.author_name} {item.author_position}</span>
                  <span className="pr-when">{formatDate(item.submitted_at)}</span>
                  <span className="pr-when">{item.status === 'approved' ? formatDate(item.completed_at) : '–'}</span>
                  <span><Status status={item.status} /></span>
                </button>
                {!active && <div className="pr-actions pr-quick">{commands(item)}</div>}
              </div>
            ))}
          </div>
        </div>
        {active && <Detail item={active} formatDate={formatDate} actions={commands(active)} onClose={() => setActiveId(null)} />}
      </div>
      <Dialog className="erp-dialog pr-dialog" open={Boolean(confirmation)} maxWidth="xs" fullWidth
        onClose={deleting ? undefined : () => setConfirmation(null)}>
        <DialogTitle>품의 보고 삭제</DialogTitle>
        <DialogContent dividers>
          <strong>{confirmation?.length === 1 ? proposalTitle(documents.find(d => d.id === confirmation[0]) || {}) : `선택한 품의 보고 ${confirmation?.length || 0}건`}</strong>
          <p>문서와 연결된 결재 단계가 함께 삭제됩니다. 삭제 후에는 복구할 수 없습니다.</p>
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" disabled={deleting} onClick={() => setConfirmation(null)}>취소</Button>
          <Button variant="contained" disabled={deleting} color="error" onClick={remove}>{deleting ? '삭제 중…' : '삭제'}</Button>
        </DialogActions>
      </Dialog>
    </section>
  );
}
