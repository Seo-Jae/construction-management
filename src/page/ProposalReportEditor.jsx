import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDraftGuard, useSavedSnapshot } from '../hooks/useDraftNavigation.jsx';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, TextareaAutosize } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CalendarIcon from '@mui/icons-material/CalendarTodayOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import EditIcon from '@mui/icons-material/EditOutlined';
import ListIcon from '@mui/icons-material/FormatListBulleted';
import { ReportHeader, ReportStatus } from './ReportChrome.jsx';
import PreviewIcon from '@mui/icons-material/VisibilityOutlined';
import ResetIcon from '@mui/icons-material/RestartAlt';
import RouteIcon from '@mui/icons-material/FactCheckOutlined';
import SaveIcon from '@mui/icons-material/SaveOutlined';
import SendIcon from '@mui/icons-material/SendOutlined';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { proposalAmount, proposalAmountText, proposalNarrative, proposalStates } from '../utils/proposalReport.js';
import { writeProposalAmount } from '../utils/approvalReportExcel.js';
import ApprovalReportViewer, { ProposalPreview } from './ApprovalReportViewer.jsx';
import PrintContent from '../print/PrintContent.jsx';
import './ProposalReport.css';
import ExcelJS from 'exceljs';
import useApprovalLine from '../hooks/useApprovalLine.js';
import ApprovalRequestDialog from './ApprovalRequestDialog.jsx';
import KoreanDatePicker from '../components/KoreanDatePicker.jsx';
import { fetchReportApprovalStatus } from '../utils/approvalQueries.js';
import { saveReportDocumentDraft } from '../utils/reportDocuments.js';

const MIN_REPORT_LINES = 5;
const MAX_REPORT_LINES = 16;

const pad2 = (value) => String(value).padStart(2, '0');

const getTodayKey = () => {
  const today = new Date();
  return `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(
    today.getDate(),
  )}`;
};

const formatDateForReport = (value) => {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return value;
  return `${year}.${month}.${day}`;
};

const sanitizeFilename = (value) =>
  String(value || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 40);

const createInitialLines = () =>
  Array.from({ length: MIN_REPORT_LINES }, () => '');

export default function ProposalReportEditor({
  userProfile,
  editingDocument,
  onBackToList,
}) {
  const notify = useDashboardToast();
  const projectName = userProfile?.project_name || '';
  const authorName = userProfile?.manager_name || '';
  const storedPayload = editingDocument?.payload || {};

  const [title, setTitle] = useState(storedPayload.title || '');
  const [reportDate, setReportDate] = useState(
    storedPayload.reportDate || getTodayKey(),
  );
  const [reportLines, setReportLines] = useState(() => {
    const lines = Array.isArray(storedPayload.reportLines)
      ? [...storedPayload.reportLines]
      : createInitialLines();

    while (lines.length < MIN_REPORT_LINES) lines.push('');
    return lines.slice(0, MAX_REPORT_LINES);
  });
  const [itemName, setItemName] = useState(storedPayload.itemName || '');
  const [amount, setAmount] = useState(() => proposalAmountText(storedPayload.amount));
  const [note, setNote] = useState(storedPayload.note || '');
  const [documentId, setDocumentId] = useState(editingDocument?.id || null);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [preview, setPreview] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [approvalMode, setApprovalMode] = useState(null);
  const [chosenLine, setChosenLine] = useState(() =>
    Array.isArray(storedPayload.draftApproverIds) ? storedPayload.draftApproverIds : null);
  const priorLine = editingDocument?.approval_steps?.map(step => step.approver_user_id) || [];
  const preferredLine = chosenLine ?? priorLine;
  const [approvalStatus, setApprovalStatus] = useState(
    editingDocument || null,
  );
  const [approvalStatusLoading, setApprovalStatusLoading] =
    useState(false);

  const [documentInstanceKey] = useState(() =>
    editingDocument?.report_key ||
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const approvalReportKey = useMemo(
    () =>
      editingDocument?.report_key ||
      `proposal:${reportDate}:${documentInstanceKey}`,
    [documentInstanceKey, editingDocument?.report_key, reportDate],
  );

  const narrative = proposalNarrative(title);

  const reportPayload = useMemo(
    () => ({
      projectName,
      authorName,
      title,
      reportDate,
      reportLines,
      itemName,
      amount,
      note,
      narrative,
      draftApproverIds: chosenLine,
    }),
    [
      chosenLine,
      amount,
      authorName,
      itemName,
      narrative,
      note,
      projectName,
      reportDate,
      reportLines,
      title,
    ],
  );

  const loadApprovalStatus = useCallback(async () => {
    if (!projectName || !documentId || !approvalReportKey) return;
    setApprovalStatusLoading(true);
    try {
      const status = await fetchReportApprovalStatus({
        reportType: 'proposal', reportKey: approvalReportKey, projectName,
      });
      if (status) setApprovalStatus(status);
    } catch (error) {
      console.error('품의 보고 결재상태 조회 실패:', error);
    } finally {
      setApprovalStatusLoading(false);
    }
  }, [approvalReportKey, documentId, projectName]);

  useEffect(() => {
    const debounceTimer = window.setTimeout(
      loadApprovalStatus,
      300,
    );

    const timer = window.setInterval(
      loadApprovalStatus,
      20 * 1000,
    );

    const handleFocus = () => {
      loadApprovalStatus();
    };

    const handleApprovalChanged = () => {
      loadApprovalStatus();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener(
      'approval-workflow-changed',
      handleApprovalChanged,
    );

    return () => {
      window.clearTimeout(debounceTimer);
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener(
        'approval-workflow-changed',
        handleApprovalChanged,
      );
    };
  }, [loadApprovalStatus]);

  const approvalState = approvalStatus?.status || 'draft';
  const approvalLocked = ['pending', 'approved'].includes(
    approvalState,
  );
  const readonly = saving || approvalLocked;
  const previewLine = useApprovalLine(projectName, 'proposal', preferredLine, !approvalLocked);
  const approvers = approvalLocked ? (editingDocument?.approval_steps || []).map(step => ({
    fullName: step.approver_name, position: step.approver_position,
  })) : previewLine.selected;
  const approvalButtonText = approvalLocked ? proposalStates[approvalState]
    : approvalState === 'rejected' ? '재결재 요청' : '결재 요청';
  const rejected = editingDocument?.approval_steps?.find(step => step.status === 'rejected');
  const previewRequest = {
    report_type: 'proposal',
    project_name: projectName,
    requester_name: authorName,
    requester_position: editingDocument?.author_position || userProfile?.position_name,
    payload: reportPayload,
    approval_steps: approvalLocked ? editingDocument?.approval_steps || [] : approvers.map((person, index) => ({
      step_order: index + 1, approver_position: person?.position, status: 'waiting',
    })),
  };

  const handleLineChange = (index, value) => {
    setReportLines((previous) =>
      previous.map((line, lineIndex) =>
        lineIndex === index ? value : line,
      ),
    );
  };

  const handleAddLine = () => {
    setReportLines((previous) =>
      previous.length >= MAX_REPORT_LINES ? previous : [...previous, ''],
    );
  };

  const handleRemoveLine = index => {
    setReportLines(previous => {
      const next = previous.filter((_, i) => i !== index);
      if (next.length < MIN_REPORT_LINES) next.push('');
      return next;
    });
  };

  const handleAmountChange = (event) => {
    const digitsOnly = event.target.value.replace(/[^\d]/g, '');
    setAmount(digitsOnly);
  };

  const handleReset = () => {
    setResetOpen(false);
    setChosenLine([]);
    setTitle('');
    setReportDate(getTodayKey());
    setReportLines(createInitialLines());
    setItemName('');
    setAmount('');
    setNote('');
  };

  const [dirty, accept] = useSavedSnapshot(reportPayload);
  const handleSaveDraft = async ({ silent = false } = {}) => {
    if (approvalLocked) {
      notify('결재 상태를 확인해 주세요. 지금은 수정본을 저장할 수 없습니다.', 'warning');
      return null;
    }
    if (!title.trim()) {
      notify('품의 보고 제목을 입력해주세요.', 'warning');
      return null;
    }

    setSaving(true);

    try {
      const savedId = await saveReportDocumentDraft({
        documentId,
        reportType: 'proposal',
        title: `품의 보고 - ${title.trim()}`,
        reportKey: approvalReportKey,
        projectName,
        payload: reportPayload,
      });

      if (!savedId) throw new Error('저장 결과를 확인할 수 없습니다.');
      setDocumentId(savedId);
      accept(reportPayload);
      if (!silent) notify('작성 내용이 저장되었습니다.', 'success');
      return savedId;
    } catch (error) {
      console.error('품의 보고 저장 실패:', error);
      notify(error?.message || '작성 내용을 저장하지 못했습니다.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const navigate = useDraftGuard({
    title: '품의 보고', detail: projectName, dirty, busy: saving,
    save: () => handleSaveDraft(),
  });

  const handleOpenApproval = async () => {
    const hasReportContent = reportLines.some((line) =>
      String(line || '').trim(),
    );

    if (!title.trim()) {
      notify('품의 보고 제목을 입력해주세요.', 'warning');
      return;
    }

    if (!hasReportContent) {
      notify('품의 보고 내용을 한 줄 이상 입력해주세요.', 'warning');
      return;
    }

    const savedId = await handleSaveDraft({ silent: true });
    if (savedId) setApprovalMode('submit');
  };

  const handleDownloadExcel = async () => {
    setDownloading(true);
    try {
      const response = await fetch('/templates/품의보고.xlsx');

      if (!response.ok) {
        throw new Error(
          '품의보고.xlsx 양식을 불러오지 못했습니다. public/templates 경로를 확인해주세요.',
        );
      }

      const arrayBuffer = await response.arrayBuffer();
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(arrayBuffer);

      const worksheet = workbook.worksheets[0];

      if (!worksheet) {
        throw new Error('품의 보고 양식에서 첫 번째 시트를 찾지 못했습니다.');
      }

      worksheet.getCell('B4').value = projectName;
      worksheet.getCell('B5').value = title;
      worksheet.getCell('B6').value = formatDateForReport(reportDate);
      worksheet.getCell('B7').value = authorName;

      /*
        ExcelJS는 같은 서식을 사용하는 셀끼리 style 객체를 공유할 수 있습니다.
        B4:B7과 D4의 스타일을 각각 깊은 복사해 분리한 뒤 서식을 적용합니다.
        이렇게 해야 D4를 18pt로 바꿔도 B5:B7이 같이 바뀌지 않습니다.
      */
      const cloneCellStyle = (value) =>
        value ? JSON.parse(JSON.stringify(value)) : {};

      // D4와 같은 원본 스타일을 공유할 가능성이 있는 B4도 먼저 분리합니다.
      const projectCell = worksheet.getCell('B4');
      projectCell.style = cloneCellStyle(projectCell.style);

      // B5:B7 = 맑은 고딕 11pt, 굵게 아님
      ['B5', 'B6', 'B7'].forEach((address) => {
        const cell = worksheet.getCell(address);
        const isolatedStyle = cloneCellStyle(cell.style);
        const isolatedFont = cloneCellStyle(cell.font);

        cell.style = {
          ...isolatedStyle,
          font: {
            ...isolatedFont,
            name: '맑은 고딕',
            size: 11,
            bold: false,
            italic: false,
          },
        };
      });

      // D4만 궁서체 18pt, 굵게
      const signatureCell = worksheet.getCell('D4');
      const signatureStyle = cloneCellStyle(signatureCell.style);
      const signatureFont = cloneCellStyle(signatureCell.font);
      const signatureAlignment = cloneCellStyle(signatureCell.alignment);

      signatureCell.value = authorName;
      signatureCell.style = {
        ...signatureStyle,
        font: {
          ...signatureFont,
          name: '궁서',
          size: 18,
          bold: true,
          italic: false,
        },
        alignment: {
          ...signatureAlignment,
          horizontal: 'center',
          vertical: 'middle',
          wrapText: true,
        },
      };

      worksheet.getCell('A13').value = narrative;

      // 보고내용은 각 행을 A:G까지 병합하여 한 줄 영역으로 사용합니다.
      // A16:G16, A17:G17 ... A31:G31
      // 긴 문장은 병합된 전체 폭을 기준으로 줄바꿈되고 항상 왼쪽 정렬됩니다.
      for (let index = 0; index < MAX_REPORT_LINES; index += 1) {
        const rowNumber = 16 + index;
        const mergeRange = `A${rowNumber}:G${rowNumber}`;

        worksheet.mergeCells(mergeRange);

        const cell = worksheet.getCell(`A${rowNumber}`);
        cell.value = reportLines[index] || '';
        cell.alignment = {
          ...(cell.alignment || {}),
          horizontal: 'left',
          vertical: 'middle',
          wrapText: true,
        };
      }

      worksheet.getCell('B35').value = projectName;
      worksheet.getCell('C35').value = itemName;

      writeProposalAmount(worksheet, amount);

      worksheet.getCell('F35').value = note;

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      const titlePart = sanitizeFilename(title) || '미작성';
      link.href = url;
      link.download = `품의보고_${formatDateForReport(
        reportDate,
      )}_${titlePart}.xlsx`;

      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      notify(error?.message || '엑셀 파일을 생성하지 못했습니다.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section className="pr-page">
      <PrintContent>{() => <ProposalPreview request={previewRequest} />}</PrintContent>
      <ReportHeader title="품의 보고 작성" badge={<ReportStatus status={approvalState} />}>
        <Button variant="outlined" startIcon={<ListIcon />} disabled={saving} onClick={() => navigate(onBackToList)}>목록</Button>
        <Button variant="outlined" startIcon={<ResetIcon />} disabled={readonly} onClick={() => setResetOpen(true)}>초기화</Button>
        <Button variant="outlined" startIcon={<DownloadIcon />} onClick={handleDownloadExcel} disabled={downloading}>
          {downloading ? '생성 중…' : '엑셀 다운로드'}
        </Button>
      </ReportHeader>
      <div className="pr-layout pr-edit">
        <div className="pr-panel">
          <div className="pr-scroll">
            <div className="pr-fields">
              <label>현장명<input readOnly value={projectName} /></label>
              <div>작성일
                <KoreanDatePicker disabled={readonly} value={reportDate} onChange={setReportDate} ariaLabel="작성일 선택"
                  buttonClassName="pr-date" buttonContent={<>{formatDateForReport(reportDate)}<CalendarIcon /></>} />
              </div>
              <label className="pr-full">제목
                <input placeholder="품의 제목 입력" readOnly={readonly} value={title} onChange={e => setTitle(e.target.value)} />
              </label>
            </div>
            <div className="pr-bar">
              <h2><EditIcon />품의 내용 <small>{reportLines.length} / {MAX_REPORT_LINES}행</small></h2>
              <Button variant="outlined" startIcon={<AddIcon />} onClick={handleAddLine}
                disabled={readonly || reportLines.length >= MAX_REPORT_LINES}>행 추가</Button>
            </div>
            {reportLines.map((line, index) => (
              <div className="pr-line" key={index}>
                <span>{pad2(index + 1)}</span>
                <TextareaAutosize aria-label={`품의 내용 ${index + 1}행`} placeholder={index ? '' : '품의 사유와 요청 내용을 입력해 주세요.'}
                  value={line} readOnly={readonly} onChange={event => handleLineChange(index, event.target.value)} />
                <IconButton size="small" aria-label={`${index + 1}행 삭제`} onClick={() => handleRemoveLine(index)}
                  disabled={readonly || (reportLines.length === MIN_REPORT_LINES && !line)}><CloseIcon /></IconButton>
              </div>
            ))}
            <div className="pr-fields pr-cost">
              <label>품명<input readOnly={readonly} value={itemName} onChange={e => setItemName(e.target.value)} /></label>
              <label>금액 (원)<input inputMode="numeric" readOnly={readonly} value={proposalAmount(amount)} onChange={handleAmountChange} /></label>
              <label className="pr-full">비고<TextareaAutosize minRows={2} readOnly={readonly} value={note} onChange={e => setNote(e.target.value)} /></label>
            </div>
          </div>
          <div className="pr-actions pr-foot">
            <Button variant="outlined" startIcon={<PreviewIcon />} disabled={downloading} onClick={() => setPreview(true)}>문서 미리보기</Button>
          </div>
        </div>
        <aside className="pr-panel pr-side" aria-label="결재 순서">
          <div className="pr-bar">
            <h2><RouteIcon />결재 순서</h2>
            <Button variant="outlined" disabled={readonly} onClick={() => setApprovalMode('choose')}>결재선 변경</Button>
          </div>
          <div className="pr-scroll">
            <ol className="pr-steps">
              <li><span>1</span><div><strong>{authorName}</strong><small>작성자</small></div></li>
              {approvers.map((person, i) => (
                <li key={i}>
                  <span>{i + 2}</span>
                  <div><strong>{person ? person.fullName + ' · ' + person.position : `${i + 1}차 결재자`}</strong>
                    <small>{person ? `${i + 1}차 결재${person.rank ? ' · 지정 ' + person.rank + '순위' : ''}` : i ? '선택 사항' : '필수 선택'}</small></div>
                </li>
              ))}
            </ol>
            {!approvalLocked && <div role="status">
              {previewLine.gaps.length > 0 && <div className="pr-reason">{previewLine.gaps.join(' · ')}</div>}
              {previewLine.failure || (previewLine.loading ? '결재자 조회 중…' : !previewLine.candidates.length
                ? '결재 요청 불가 · 최고관리자에게 회원 관리 → 결재자 관리에서 활성 계정과 결재함 권한 확인을 요청하세요.' : previewLine.source === 'invalid' ? '결재선을 다시 지정하세요.' : '')}
            </div>}
            {rejected && <div className="pr-reason"><strong>반려 사유</strong><small>{rejected.approver_name} {rejected.approver_position}</small>
              <p>{rejected.comment || '등록된 반려 의견이 없습니다.'}</p></div>}
          </div>
          <div className="pr-actions pr-foot">
            <Button variant="outlined" startIcon={<SaveIcon />} disabled={readonly} onClick={() => handleSaveDraft()}>
              {saving ? '저장 중…' : '저장'}
            </Button>
            <Button variant="contained" startIcon={<SendIcon />} disabled={readonly || approvalStatusLoading || !previewLine.valid}
              onClick={handleOpenApproval}>{approvalButtonText}</Button>
          </div>
        </aside>
      </div>
      {preview && <ApprovalReportViewer open request={previewRequest} onClose={() => setPreview(false)}
        onProposalDownload={handleDownloadExcel} />}
      <Dialog className="erp-dialog pr-dialog" open={resetOpen} maxWidth="xs" fullWidth onClose={() => setResetOpen(false)}>
        <DialogTitle>품의 보고 초기화</DialogTitle>
        <DialogContent dividers>작성 내용과 이번 문서의 결재자 선택을 초기화할까요? 저장한 대표 결재선은 유지됩니다.</DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => setResetOpen(false)}>취소</Button>
          <Button variant="contained" onClick={handleReset}>초기화</Button>
        </DialogActions>
      </Dialog>
      {approvalMode && !approvalLocked && (
        <ApprovalRequestDialog
          approvers={preferredLine} onChoose={setChosenLine} chooseOnly={approvalMode === 'choose'}
          onClose={() => {setApprovalMode(null);previewLine.reload();}} onSubmitted={onBackToList}
          reportType="proposal" reportTitle={`품의 보고 - ${title || '제목 미작성'}`}
          reportKey={approvalReportKey} projectName={projectName} requesterName={authorName}
          documentId={documentId} payload={reportPayload}
        />
      )}
    </section>
  );
}
