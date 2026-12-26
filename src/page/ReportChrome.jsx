import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RefreshIcon from '@mui/icons-material/Refresh';
import { proposalStates } from '../utils/proposalReport.js';
import './ReportChrome.css';

const statusLabels = { ...proposalStates, submitted: '결재 요청' };

export function ReportStatus({ status = 'draft', children }) {
  return <span className="report-status" data-status={status}>{children ?? statusLabels[status] ?? status}</span>;
}

export function ReportDeleteDialog({ title, open, busy = false, onCancel, onConfirm, children }) {
  return (
    <Dialog className="erp-dialog report-delete" open={open} maxWidth="xs" fullWidth
      onClose={busy ? undefined : onCancel}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent dividers>{children}</DialogContent>
      <DialogActions>
        <Button variant="outlined" disabled={busy} onClick={onCancel}>취소</Button>
        <Button variant="contained" disabled={busy} color="error" onClick={onConfirm}>{busy ? '삭제 중…' : '삭제'}</Button>
      </DialogActions>
    </Dialog>
  );
}

export function ReportHeader({ title, badge, children }) {
  return (
    <header className="report-head">
      <h1>{title}{badge}</h1>
      <div className="report-tools">{children}</div>
    </header>
  );
}

export function ReportListHeader({ title, createLabel, onRefresh, onCreate, loading, children }) {
  return (
    <ReportHeader title={title}>
      {children}
      <Button variant="outlined" startIcon={<RefreshIcon />} disabled={loading} onClick={onRefresh}>새로고침</Button>
      <Button variant="contained" startIcon={<AddIcon />} onClick={onCreate}>{createLabel}</Button>
    </ReportHeader>
  );
}

export function ReportFilter({ documents, value, onChange, expense = false, children }) {
  const counts = { all: documents.length };
  for (const doc of documents) {
    const status = doc.status || 'draft';
    counts[status] = (counts[status] || 0) + 1;
  }
  // Expense requests use a distinct workflow state. Keep the stored code intact.
  const keys = ['all', 'draft', expense ? 'submitted' : 'pending', 'rejected', 'approved', 'cancelled'];
  return (
    <div className="report-filter">
      <nav aria-label="결재 상태">
        {keys.map(key => {
          if (key === 'cancelled' && !counts[key] && value !== key) return null;
          return (
            <Button key={key} color="inherit" aria-pressed={key === value}
              onClick={() => { if (key !== value) onChange(key); }}>
              {key === 'all' ? '전체' : statusLabels[key]} <b>{counts[key] || 0}</b>
            </Button>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
