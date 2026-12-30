import ClaimSnapshot from '../components/ApprovalReportSnapshot.jsx';
import LaborApprovalSummary from '../components/LaborApprovalSummary';
import { savedWeeklyHighlights, WEEKLY_SECTIONS } from '../utils/weeklyReportForm.js';
import { getWeeklyProcesses } from '../utils/projectProcesses.js';
import {
  downloadApprovalReportExcel, formatProposalDate, getApprovalSlots,
  normalizeProcessText, normalizeStoredProcessType, WEEKLY_REPORT_PROCESSES,
} from '../utils/approvalReportExcel.js';
import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Paper,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import { proposalAmount, proposalNarrative } from '../utils/proposalReport.js';
import ExpenseApprovalSummary from '../components/ExpenseApprovalSummary.jsx';
import './ProposalReport.css';

const previewLabelSx = {
  p: 0.75,
  borderRight: '1px solid #374151',
  borderBottom: '1px solid #374151',
  bgcolor: '#f8fafc',
  fontSize: '0.72rem',
  fontWeight: 900,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
};

const previewValueSx = {
  p: 0.75,
  borderRight: '1px solid #374151',
  borderBottom: '1px solid #374151',
  fontSize: '0.72rem',
  display: 'flex',
  alignItems: 'center',
};

function ApprovalSignArea({
  authorName,
  authorPosition,
  approvalSteps = [],
}) {
  const approvalSlots = getApprovalSlots(approvalSteps);

  const signatures = [
    {
      role: authorPosition || '작성자',
      name: authorName,
    },
    ...approvalSlots.map((slot) => ({
      role: slot.position || `${slot.order}차`,
      name: slot.name,
    })),
  ];

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns:
          'repeat(4, minmax(90px, 1fr))',
        borderLeft: '1px solid #374151',
      }}
    >
      {signatures.map((signature) => (
        <Box
          key={signature.role}
          sx={{
            minWidth: 90,
            borderRight: '1px solid #374151',
          }}
        >
          <Box
            sx={{
              height: 29,
              borderBottom: '1px solid #374151',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.7rem',
              fontWeight: 900,
            }}
          >
            {signature.role}
          </Box>
          <Box
            sx={{
              height: 75,
              px: 0.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              fontFamily:
                '"Gungsuh", "궁서", serif',
              fontSize: '18px',
              fontWeight: 900,
              whiteSpace: 'pre-wrap',
              wordBreak: 'keep-all',
            }}
          >
            {signature.name || ''}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

function WeeklyPreview({ request }) {
  const payload = request?.payload || {};
  const period = payload?.period || {};
  const form = payload?.form || {};
  const stats = Array.isArray(payload?.stats)
    ? payload.stats.map((row) => ({
        ...row,
        processType:
          normalizeStoredProcessType(
            row?.processType,
          ),
        label:
          normalizeProcessText(
            row?.label,
          ),
      }))
    : [];
  const nextWeekHighlights = savedWeeklyHighlights(payload);

  const statMap = new Map(
    stats.map((row) => {
      const normalizedProcessType =
        normalizeStoredProcessType(
          row?.processType,
        );

      return [
        normalizedProcessType,
        {
          ...row,
          processType:
            normalizedProcessType,
          label:
            normalizeProcessText(
              row?.label,
            ),
        },
      ];
    }),
  );

  const workRows = getWeeklyProcesses(WEEKLY_REPORT_PROCESSES, [...statMap.keys()]).map(
    (process) => ({
      ...process,
      ...(statMap.get(process.processType) || {}),
    }),
  );

  // Each selected highlight needs a row even when only a few trades are tracked.
  while (workRows.length < nextWeekHighlights.length) workRows.push(null);

  const projectName =
    payload?.projectName ||
    request?.project_name ||
    '';
  const managerName =
    payload?.managerName ||
    request?.requester_name ||
    '';

  return (
    <Paper
      variant="outlined"
      data-erp-print-dialog=""
      sx={{
        width: 900,
        minHeight: 1060,
        mx: 'auto',
        bgcolor: '#ffffff',
        color: '#111827',
        borderColor: '#94a3b8',
        boxShadow:
          '0 8px 28px rgba(15, 23, 42, 0.12)',
        fontFamily:
          '"Malgun Gothic", "맑은 고딕", sans-serif',
      }}
    >
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns:
            'minmax(360px, 1fr) 400px',
          borderTop: '1px solid #374151',
          borderLeft: '1px solid #374151',
        }}
      >
        <Box
          sx={{
            borderRight: '1px solid #374151',
            borderBottom: '1px solid #374151',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 104,
          }}
        >
          <Typography
            sx={{
              fontSize: '1.75rem',
              fontWeight: 900,
              letterSpacing: '0.12em',
            }}
          >
            주간업무보고
          </Typography>
        </Box>

        <ApprovalSignArea
          authorName={managerName}
          authorPosition={request?.requester_position}
          approvalSteps={request?.approval_steps}
        />
      </Box>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '90px 1fr',
          borderLeft: '1px solid #374151',
        }}
      >
        <Box sx={previewLabelSx}>현장명</Box>
        <Box sx={previewValueSx}>{projectName}</Box>
        <Box sx={previewLabelSx}>기간</Box>
        <Box sx={previewValueSx}>
          {period?.display ||
            request?.report_key ||
            '-'}
        </Box>
      </Box>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns:
            '95px 1fr 115px 95px 1fr 115px 95px',
          borderTop: '1px solid #374151',
          borderLeft: '1px solid #374151',
        }}
      >
        <Box
          sx={{
            gridRow: 'span 2',
            ...previewLabelSx,
          }}
        >
          구분
        </Box>

        <Box
          sx={{
            gridColumn: 'span 3',
            ...previewLabelSx,
          }}
        >
          금주현황
        </Box>

        <Box
          sx={{
            gridColumn: 'span 3',
            ...previewLabelSx,
          }}
        >
          주요보고
        </Box>

        {['공종명', '진도율', '1주간 작업량'].map(
          (label) => (
            <Box key={label} sx={previewLabelSx}>
              {label}
            </Box>
          ),
        )}

        <Box
          sx={{
            gridColumn: 'span 3',
            ...previewLabelSx,
          }}
        >
          내용
        </Box>

        {workRows.map((row, index) => (
          <React.Fragment key={row?.processType ?? index}>
            <Box sx={previewValueSx}>
              {index === 0 ? '공사사항' : ''}
            </Box>
            <Box sx={previewValueSx}>{row?.label}</Box>
            <Box
              sx={{
                ...previewValueSx,
                justifyContent: 'center',
              }}
            >
              {row && (row.progressText || '0/0(0%)')}
            </Box>
            <Box
              sx={{
                ...previewValueSx,
                justifyContent: 'center',
              }}
            >
              {row && `${Number(row.weeklyAmount) || 0}세대`}
            </Box>
            <Box
              sx={{
                gridColumn: 'span 3',
                ...previewValueSx,
                minHeight: 32,
                color: nextWeekHighlights[index]
                  ? '#92400e'
                  : '#94a3b8',
                fontWeight: nextWeekHighlights[index]
                  ? 800
                  : 400,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {nextWeekHighlights[index] || ''}
            </Box>
          </React.Fragment>
        ))}
      </Box>

      {WEEKLY_SECTIONS.map((section) => {
        const currentValues = Array.isArray(
          form?.[section.currentKey],
        )
          ? form[section.currentKey]
          : [];
        const nextValues = Array.isArray(
          form?.[section.nextKey],
        )
          ? form[section.nextKey]
          : [];

        return (
          <Box
            key={section.currentKey}
            sx={{
              display: 'grid',
              gridTemplateColumns: '95px 1fr 1fr',
              minHeight: section.count * 30 + 28,
              borderLeft: '1px solid #374151',
            }}
          >
            <Box
              sx={{
                ...previewLabelSx,
                whiteSpace: 'pre-line',
              }}
            >
              {section.title}
              {section.subtitle
                ? `\n${section.subtitle}`
                : ''}
            </Box>

            {[currentValues, nextValues].map(
              (values, sideIndex) => (
                <Box
                  key={`${section.currentKey}-${sideIndex}`}
                  sx={{
                    borderRight:
                      '1px solid #374151',
                    borderBottom:
                      '1px solid #374151',
                  }}
                >
                  <Box
                    sx={{
                      height: 28,
                      px: 0.7,
                      borderBottom:
                        '1px solid #9ca3af',
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: '0.68rem',
                      fontWeight: 900,
                    }}
                  >
                    □{section.title}
                  </Box>

                  {Array.from(
                    { length: section.count },
                    (_, index) => (
                      <Box
                        key={index}
                        sx={{
                          minHeight: 30,
                          px: 0.8,
                          py: 0.45,
                          borderBottom:
                            index ===
                            section.count - 1
                              ? 'none'
                              : '1px dotted #cbd5e1',
                          fontSize: '0.68rem',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {values[index] || ''}
                      </Box>
                    ),
                  )}
                </Box>
              ),
            )}
          </Box>
        );
      })}
    </Paper>
  );
}

export function ProposalPreview({ request }) {
  const data = request.payload || {};
  const author = data.authorName || request.requester_name || '';
  const signers = [
    { position: request.requester_position || '작성자', name: author },
    ...getApprovalSlots(request.approval_steps),
  ];
  const lines = Array.isArray(data.reportLines) ? data.reportLines : [];
  const amount = proposalAmount(data.amount);
  return (
    <article className="pr-sheet">
      <header>
        <h2>품의보고서</h2>
        <table aria-label="결재 서명">
          <tbody>
            <tr>
              <th rowSpan={2}>결<br />재</th>
              {signers.map((slot, i) => <th key={i}>{slot.position || `${i}차`}</th>)}
            </tr>
            <tr>{signers.map((slot, i) => <td key={i}>{slot.name}</td>)}</tr>
          </tbody>
        </table>
      </header>
      <dl>
        <dt>현장명</dt><dd>{data.projectName || request.project_name}</dd>
        <dt>작성일</dt><dd>{formatProposalDate(data.reportDate)}</dd>
        <dt>제목</dt><dd><strong>{data.title || request.report_title}</strong></dd>
        <dt>작성자</dt><dd>{author}</dd>
      </dl>
      <div className="pr-text">
        <p>{data.narrative || proposalNarrative(data.title)}</p>
        {lines.map((line, i) => <div key={i} className={/^\s*\d+[.)]/.test(line) ? 'pr-section' : ''}>{line}</div>)}
      </div>
      <dl>
        <dt>품명</dt><dd>{data.itemName}</dd>
        <dt>금액</dt><dd>{amount ? amount + '원' : ''}</dd>
        <dt>비고</dt><dd className="pr-wide">{data.note}</dd>
      </dl>
      <footer>욱림건설</footer>
    </article>
  );
}

export default function ApprovalReportViewer({
  weeklyPanel: WeeklyPanel,
  showDownload = true,
  onProposalDownload,
  open,
  onClose,
  request,
}) {
  const [downloading, setDownloading] =
    useState(false);
  const [errorMessage, setErrorMessage] =
    useState('');

  const handleDownload = async () => {
    setDownloading(true);
    setErrorMessage('');

    try {
      if (request?.report_type === 'proposal' && onProposalDownload) {
        await onProposalDownload();
      } else {
        await downloadApprovalReportExcel(request);
      }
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
      setDownloading(false);
    }
  };

  if (request?.report_type === 'claim') {
    return <Dialog className="erp-dialog" open={open} fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>기성 내역서 · 원청사 확정</DialogTitle>
      <DialogContent dividers data-erp-print-dialog="기성 내역서 · 원청사 확정">
        <Typography sx={{mb:2}}>{request.project_name} · {request.requester_name}</Typography>
        <ClaimSnapshot request={request}/>
      </DialogContent>
      <DialogActions><Button variant="outlined" onClick={onClose}>닫기</Button></DialogActions>
    </Dialog>;
  }
  if (request?.report_type === 'expense') {
    return <Dialog className="erp-dialog" open={open} fullWidth maxWidth="md" onClose={onClose}>
      <DialogTitle>지출결의서 · {request.payload?.month} · {request.payload?.round}차</DialogTitle>
      <DialogContent dividers data-erp-print-dialog="지출결의서">
        <Typography sx={{mb:2}}>{request.project_name} · 요청자 {request.requester_name}</Typography>
        <ExpenseApprovalSummary payload={request.payload} />
      </DialogContent>
      <DialogActions><Button variant="outlined" onClick={onClose}>닫기</Button></DialogActions>
    </Dialog>;
  }
  if (request?.report_type === 'labor') {
    return <Dialog className="erp-dialog" open={open} fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>노임 내역서 · {request.payload?.month}</DialogTitle>
      <DialogContent dividers data-erp-print-dialog="노임 내역서">
        <Typography sx={{mb:2}}>{request.project_name} · {request.requester_name} · {request.payload?.round}차 요청</Typography>
        <LaborApprovalSummary summary={request.payload?.summary} />
      </DialogContent>
      <DialogActions><Button variant="outlined" onClick={onClose}>닫기</Button></DialogActions>
    </Dialog>;
  }
  if (request?.report_type === 'proposal') {
    return (
      <Dialog className="erp-dialog pr-dialog pr-preview" open={open} fullWidth maxWidth="md"
        onClose={downloading ? undefined : onClose}>
        <DialogTitle>품의 보고 미리보기</DialogTitle>
        <DialogContent dividers data-erp-print-dialog="">
          {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
          <ProposalPreview request={request} />
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" disabled={downloading} onClick={onClose} startIcon={<CloseIcon />}>닫기</Button>
          {showDownload && (
            <Button variant="contained" disabled={downloading} onClick={handleDownload} startIcon={<DownloadIcon />}>
              {downloading ? '생성 중…' : '엑셀 다운로드'}
            </Button>
          )}
        </DialogActions>
      </Dialog>
    );
  }

  const supported = request?.report_type === 'weekly';

  const downloadButton = showDownload && (
    <Button
      size="small"
      variant="contained"
      color={WeeklyPanel ? 'primary' : 'success'}
      onClick={handleDownload}
      disabled={!supported || downloading}
      sx={{
        minWidth: 96,
        whiteSpace: 'nowrap',
        fontWeight: 900,
      }}
    >
      {downloading ? '생성 중...' : 'XLS 다운로드'}
    </Button>
  );

  if (WeeklyPanel && request?.report_type === 'weekly') {
    return (
      <WeeklyPanel
        open={open}
        onClose={onClose}
        busy={downloading}
        action={downloadButton}
        projectName={request.project_name}
        dateLabel={request.payload?.period?.display || request.display_period}
        type="weekly"
      >
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        <WeeklyPreview request={request} />
      </WeeklyPanel>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={downloading ? undefined : onClose}
      fullWidth
      maxWidth="xl"
      PaperProps={{
        sx: {
          height: '92vh',
          bgcolor: '#f1f5f9',
        },
      }}
    >
      <DialogTitle
        sx={{
          py: 1.25,
          bgcolor: '#ffffff',
          color: '#0f172a',
          fontSize: '0.95rem',
          fontWeight: 900,
        }}
      >
        보고서 미리보기
        <Typography
          component="span"
          sx={{
            ml: 1,
            color: '#64748b',
            fontSize: '0.7rem',
            fontWeight: 500,
          }}
        >
          {request?.report_title || ''}
        </Typography>
      </DialogTitle>

      <Divider />

      <DialogContent
        sx={{
          p: 1.5,
          overflow: 'auto',
          bgcolor: '#e2e8f0',
        }}
      >
        {errorMessage && (
          <Alert
            severity="error"
            sx={{ mb: 1.2, fontSize: '0.72rem' }}
          >
            {errorMessage}
          </Alert>
        )}

        {!supported ? (
          <Alert severity="warning">
            현재 미리보기를 지원하지 않는 보고서
            유형입니다.
          </Alert>
        ) : (
          <WeeklyPreview request={request} />
        )}
      </DialogContent>

      <DialogActions
        sx={{
          px: 1.5,
          py: 1.1,
          bgcolor: '#ffffff',
          borderTop: '1px solid #cbd5e1',
        }}
      >
        <Button
          size="small"
          variant="outlined"
          onClick={onClose}
          disabled={downloading}
          sx={{
            minWidth: 64,
            whiteSpace: 'nowrap',
          }}
        >
          닫기
        </Button>

        {downloadButton}
      </DialogActions>
    </Dialog>
  );
}
