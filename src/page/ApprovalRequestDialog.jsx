import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField,
} from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { invokeApprovalFunction } from '../utils/approvalFunction.js';
import { listApprovalCandidates } from '../utils/reportDocuments.js';
import { availableApprovers } from '../utils/proposalReport.js';

const SLOT_LABELS = ['1차 결재자', '2차 결재자', '3차 결재자'];
// 화면 축소 전의 목록 폭으로 좌우 위치를 보정하면 입력칸에서 벗어난다.
const approverSlots = {
  popper: {
    placement: 'bottom-start',
    modifiers: [{ name: 'preventOverflow', options: { mainAxis: false } }],
  },
};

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
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState([null, null, null]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    listApprovalCandidates().then(rows => {
      if (!active) return;
      setCandidates(rows);
      setSelected(availableApprovers(approvers, rows));
    }).catch(error => {
      if (active) setErrorMessage(error?.message || '결재자 명단을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [approvers]);

  const selectedIds = useMemo(
    () => selected.filter(Boolean).map((candidate) => candidate.userId),
    [selected],
  );

  const optionsForSlot = (slotIndex) =>
    candidates.filter(
      (candidate) =>
        selected[slotIndex]?.userId === candidate.userId ||
        !selectedIds.includes(candidate.userId),
    );

  const handleSelect = (slotIndex, candidate) => {
    setSelected((previous) => {
      const next = [...previous];
      next[slotIndex] = candidate;

      if (!candidate) {
        for (let index = slotIndex + 1; index < next.length; index += 1) {
          next[index] = null;
        }
      }

      return next;
    });
    setErrorMessage('');
  };

  const handleSubmit = async () => {
    const orderedApprovers = selected.filter(Boolean);

    if (orderedApprovers.length === 0 || !selected[0]) {
      setErrorMessage('1차 결재자를 선택해주세요.');
      return;
    }

    if (selected[2] && !selected[1]) {
      setErrorMessage('3차 결재자를 지정하려면 2차 결재자를 먼저 선택해주세요.');
      return;
    }

    if (chooseOnly) {
      onChoose(selected);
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
    <Dialog open className="erp-dialog pr-dialog" fullWidth maxWidth="sm" onClose={submitting ? undefined : onClose}>
      <DialogTitle>{chooseOnly ? '결재 순서 지정' : '결재 요청'}</DialogTitle>
      <DialogContent dividers>
        <div className="pr-reason">
          <strong>{reportTitle}</strong>
          <small>{projectName} · {requesterName}</small>
        </div>
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {loading ? <div className="pr-empty"><CircularProgress size={20} /> 결재자 조회 중…</div>
          : !candidates.length && !errorMessage ? <Alert severity="warning">선택할 수 있는 활성 회원이 없습니다.</Alert>
          : SLOT_LABELS.map((label, index) => (
            <Autocomplete
              key={label} size="small" sx={{ mt: 2 }}
              slotProps={approverSlots}
              value={selected[index]} options={optionsForSlot(index)}
              disabled={submitting || (index > 0 && !selected[index - 1])}
              onChange={(_, candidate) => handleSelect(index, candidate)}
              getOptionLabel={option => `${option.fullName} · ${option.position}`}
              getOptionKey={option => option.userId}
              isOptionEqualToValue={(option, value) => option.userId === value.userId}
              noOptionsText="선택 가능한 회원이 없습니다."
              renderInput={params => <TextField {...params} label={label} required={index === 0}
                placeholder={index === 0 ? '필수 선택' : '선택 사항'} />}
            />
          ))}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={onClose} disabled={submitting}>취소</Button>
        <Button variant="contained" onClick={handleSubmit} disabled={loading || submitting || !candidates.length}
          startIcon={chooseOnly ? null : <SendOutlinedIcon />}>
          {chooseOnly ? '결재선 적용' : submitting ? '요청 중…' : '결재 요청'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
