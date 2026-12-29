import DialogCloseButton from '../components/DialogCloseButton.jsx';
import { useState } from 'react';
import {
  Alert, Autocomplete, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField,
} from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { invokeApprovalFunction } from '../utils/approvalFunction.js';
import useApprovalLine from '../hooks/useApprovalLine.js';
import ApprovalLineTools from '../components/ApprovalLineTools.jsx';
import './ProposalReport.css';

const SLOT_LABELS = ['1차 결재자', '2차 결재자', '3차 결재자'];

export default function ApprovalRequestDialog({
  chooseOnly,
  approvers,
  onChoose,
  onClose,
  reportType,
  reportTitle,
  reportKey,
  projectName,
  requesterName,
  documentId,
  payload,
  onSubmitted,
}) {
  const notify = useDashboardToast();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const route = useApprovalLine(projectName, reportType, approvers);
  const {selected, candidates, loading} = route;
  const busy = submitting || route.saving;
  const cannotSubmit = !chooseOnly && route.blockedNames.length > 0;
  const optionsForSlot = index => candidates.filter(option =>
    selected[index] === option || !route.ids.includes(option.userId));

  const handleSubmit = async () => {
    if (busy || !route.valid || cannotSubmit) return;
    const orderedApprovers = selected.filter(Boolean);

    if (chooseOnly) {
      onChoose(route.ids);
      onClose();
      return;
    }
    setSubmitting(true);
    setErrorMessage('');

    try {
      const { data, error } = await invokeApprovalFunction({
        action: 'create',
        documentId,
        reportType,
        reportTitle,
        reportKey,
        projectName,
        requesterName,
        payload,
        approverIds: orderedApprovers.map((approver) => approver.userId),
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      notify(
        `결재요청이 등록되었습니다.\n${orderedApprovers[0].fullName} ${orderedApprovers[0].position}에게 1차 결재가 올라갔습니다.`, 'success');

      window.dispatchEvent(new Event('approval-workflow-changed'));
      window.dispatchEvent(new Event('report-documents-changed'));

      onClose?.();
      onSubmitted?.(data);
    } catch (error) {
      console.error('결재요청 등록 실패:', error);
      setErrorMessage(error?.message || '결재요청을 등록하지 못했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open className="erp-dialog pr-dialog" fullWidth maxWidth="sm" onClose={busy ? undefined : onClose}>
      <DialogTitle>
        {chooseOnly ? '결재 순서 지정' : '결재 요청'}
        <DialogCloseButton onClick={onClose} disabled={busy} />
      </DialogTitle>
      <DialogContent dividers>
        <div className="pr-reason">
          <strong>{reportTitle}</strong>
          <small>{projectName} · {requesterName}</small>
        </div>
        <ApprovalLineTools line={route} disabled={submitting}/>
        {route.blockedNames.length > 0 && <Alert severity="warning">
          {route.blockedNames.join(', ')}님은 결재함 권한이 없어 상신할 수 없습니다. 결재선을 변경하거나 관리자에게 문의하세요.
        </Alert>}
        {route.gaps.length > 0 && <Alert severity="warning">
          {route.gaps.join(' · ')} — 이번 결재선에서 제외됩니다.
        </Alert>}
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {loading ? <div className="pr-empty"><CircularProgress size={20} /> 결재자 조회 중…</div>
          : route.failure ? null
          : !candidates.length ? <Alert severity="warning">결재 요청 불가 · 최고관리자에게 회원 관리 → 결재자 관리에서 활성 계정과 결재함 권한 확인을 요청하세요.</Alert>
          : SLOT_LABELS.map((label, index) => (
            <Autocomplete
              key={label} size="small" sx={{ mt: 2 }}
              value={selected[index]} options={optionsForSlot(index)}
              disabled={busy || (index > 0 && !selected[index - 1])}
              onChange={(_, candidate) => {setErrorMessage('');route.change(index, candidate?.userId);}}
              getOptionLabel={option => `${option.fullName} · ${option.position}${option.rank ? ' (' + option.rank + '순위)' : ''}`}
              getOptionKey={option => option.userId}
              isOptionEqualToValue={(option, value) => option.userId === value.userId}
              noOptionsText="선택 가능한 회원이 없습니다."
              renderInput={params => <TextField {...params} label={label} required={index === 0}
                placeholder={index === 0 ? '필수 선택' : '선택 사항'} />}
            />
          ))}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={onClose} disabled={busy}>취소</Button>
        <Button variant="contained" onClick={handleSubmit} disabled={busy || !route.valid || cannotSubmit}
          startIcon={chooseOnly ? null : <SendOutlinedIcon />}>
          {chooseOnly ? '결재선 적용' : submitting ? '요청 중…' : '결재 요청'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
