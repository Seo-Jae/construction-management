import ExcelJS from 'exceljs';
import { parseProposalAmount } from './proposalReport.js';
import { savedWeeklyHighlights, writeWeeklyForm } from './weeklyReportForm.js';
import { writeWeeklyProcessStats } from './projectProcesses.js';

export const normalizeProcessText = (value) =>
  String(value || '').replace(
    /합지석고/g,
    '합지',
  );

export const normalizeStoredProcessType = (
  value,
) =>
  value === '합지석고'
    ? '합지'
    : value;

export const WEEKLY_REPORT_PROCESSES = [
  { label: '바닥먹매김', processType: '바닥먹' },
  { label: '단열', processType: '단열' },
  { label: '경량골조', processType: '경량골조' },
  { label: '경량석고', processType: '경량석고' },
  { label: '합지', processType: '합지' },
  { label: '세대천정', processType: '세대천정' },
  { label: '1차몰딩', processType: '1차몰딩' },
  { label: '2차몰딩', processType: '2차몰딩' },
  { label: '1차 걸레받이', processType: '1차 걸레받이' },
  { label: '2차 걸레받이', processType: '2차 걸레받이' },
];

const MAX_PROPOSAL_LINES = 16;

const cloneValue = (value) =>
  value ? JSON.parse(JSON.stringify(value)) : {};

const sanitizeFilename = (value) =>
  String(value || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 50);

export const formatProposalDate = (value) => {
  if (!value) return '';

  const parts = String(value).split('-');

  if (parts.length !== 3) {
    return String(value);
  }

  return `${parts[0]}.${parts[1]}.${parts[2]}`;
};


export const getApprovalSlots = (steps) => {
  const ordered = [...(Array.isArray(steps) ? steps : [])]
    .sort(
      (first, second) =>
        Number(first?.step_order || 0) -
        Number(second?.step_order || 0),
    )
    .slice(0, 3)
    .map((step, index) => ({
      order: index + 1,
      position:
        String(step?.approver_position || '').trim() ||
        `${index + 1}차`,
      name:
        step?.status === 'approved'
          ? String(step?.approver_name || '').trim()
          : '',
    }));

  while (ordered.length < 3) {
    ordered.push({
      order: ordered.length + 1,
      position: '',
      name: '',
    });
  }

  return ordered;
};

const applySignatureCell = (
  worksheet,
  address,
  name,
) => {
  const cell = worksheet.getCell(address);

  cell.value = name || '';
  cell.font = {
    ...(cell.font || {}),
    name: '궁서',
    bold: true,
    size: 18,
    italic: false,
  };
  cell.alignment = {
    ...(cell.alignment || {}),
    horizontal: 'center',
    vertical: 'middle',
    wrapText: true,
  };
};

const saveWorkbook = async (workbook, filename) => {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const downloadWeeklyReport = async (request) => {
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

  const response = await fetch(
    '/templates/주간업무보고.xlsx',
  );

  if (!response.ok) {
    throw new Error(
      'public/templates/주간업무보고.xlsx 파일을 찾을 수 없습니다.',
    );
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());

  const worksheet = workbook.worksheets[0];

  if (!worksheet) {
    throw new Error(
      '주간 업무 보고 양식의 첫 번째 시트를 찾지 못했습니다.',
    );
  }

  worksheet.getCell('B4').value =
    payload?.projectName ||
    request?.project_name ||
    '';
  worksheet.getCell('B5').value =
    period?.display ||
    request?.report_key ||
    '';
  const managerName =
    payload?.managerName ||
    request?.requester_name ||
    '';
  const approvalSlots = getApprovalSlots(
    request?.approval_steps,
  );

  worksheet.getCell('D1').value =
    request?.requester_position || '작성자';
  ['E1', 'F1', 'G1'].forEach((address, index) => {
    worksheet.getCell(address).value =
      approvalSlots[index].position || `${index + 1}차`;
  });

  applySignatureCell(
    worksheet,
    'D2',
    managerName,
  );
  applySignatureCell(
    worksheet,
    'E2',
    approvalSlots[0].name,
  );
  applySignatureCell(
    worksheet,
    'F2',
    approvalSlots[1].name,
  );
  applySignatureCell(
    worksheet,
    'G2',
    approvalSlots[2].name,
  );

  writeWeeklyProcessStats(workbook, worksheet, stats, WEEKLY_REPORT_PROCESSES);

  writeWeeklyForm(worksheet, form, nextWeekHighlights);

  const projectPart = sanitizeFilename(
    payload?.projectName ||
      request?.project_name ||
      '현장',
  );
  const datePart =
    period?.currentWeekStart ||
    String(request?.report_key || '')
      .replace(/^weekly:/, '') ||
    '기간';

  await saveWorkbook(
    workbook,
    `주간업무보고_${projectPart}_${datePart}.xlsx`,
  );
};

export function writeProposalAmount(worksheet, value) {
  const cell = worksheet.getCell('E35');
  const amount = parseProposalAmount(value);
  cell.value = amount ?? '';
  if (amount !== null) cell.numFmt = '#,##0';
}

const downloadProposalReport = async (request) => {
  const payload = request?.payload || {};
  const reportLines = Array.isArray(
    payload?.reportLines,
  )
    ? payload.reportLines
    : [];

  const response = await fetch('/templates/품의보고.xlsx');

  if (!response.ok) {
    throw new Error(
      'public/templates/품의보고.xlsx 파일을 찾을 수 없습니다.',
    );
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());

  const worksheet = workbook.worksheets[0];

  if (!worksheet) {
    throw new Error(
      '품의 보고 양식의 첫 번째 시트를 찾지 못했습니다.',
    );
  }

  const projectName =
    payload?.projectName ||
    request?.project_name ||
    '';
  const authorName =
    payload?.authorName ||
    request?.requester_name ||
    '';
  const title = payload?.title || '';
  const reportDate = payload?.reportDate || '';

  worksheet.getCell('B4').value = projectName;
  worksheet.getCell('B5').value = title;
  worksheet.getCell('B6').value =
    formatProposalDate(reportDate);
  worksheet.getCell('B7').value = authorName;

  const projectCell = worksheet.getCell('B4');
  projectCell.style = cloneValue(projectCell.style);

  ['B5', 'B6', 'B7'].forEach((address) => {
    const cell = worksheet.getCell(address);

    cell.style = {
      ...cloneValue(cell.style),
      font: {
        ...cloneValue(cell.font),
        name: '맑은 고딕',
        size: 11,
        bold: false,
        italic: false,
      },
    };
  });

  const approvalSlots = getApprovalSlots(
    request?.approval_steps,
  );

  worksheet.getCell('D3').value =
    request?.requester_position || '작성자';
  ['E3', 'F3', 'G3'].forEach((address, index) => {
    worksheet.getCell(address).value =
      approvalSlots[index].position || `${index + 1}차`;
  });

  applySignatureCell(
    worksheet,
    'D4',
    authorName,
  );
  applySignatureCell(
    worksheet,
    'E4',
    approvalSlots[0].name,
  );
  applySignatureCell(
    worksheet,
    'F4',
    approvalSlots[1].name,
  );
  applySignatureCell(
    worksheet,
    'G4',
    approvalSlots[2].name,
  );

  const narrative =
    payload?.narrative ||
    (title
      ? `당 현장의 ${title} 발생으로 관련 내용을 아래와 같이 보고드리오니 검토 후 재가 바랍니다.`
      : '관련 내용을 아래와 같이 보고드리오니 검토 후 재가 바랍니다.');

  worksheet.getCell('A13').value = narrative;

  for (
    let index = 0;
    index < MAX_PROPOSAL_LINES;
    index += 1
  ) {
    const cell = worksheet.getCell(`A${16 + index}`);

    cell.value = reportLines[index] || '';
    cell.alignment = {
      ...(cell.alignment || {}),
      vertical: 'middle',
      wrapText: true,
    };
  }

  worksheet.getCell('B35').value = projectName;
  worksheet.getCell('C35').value =
    payload?.itemName || '';

  writeProposalAmount(worksheet, payload.amount);

  worksheet.getCell('F35').value =
    payload?.note || '';

  const titlePart =
    sanitizeFilename(title) || '미작성';

  await saveWorkbook(
    workbook,
    `품의보고_${formatProposalDate(
      reportDate,
    )}_${titlePart}.xlsx`,
  );
};

export const downloadApprovalReportExcel = async (
  request,
) => {
  if (request?.report_type === 'weekly') {
    return downloadWeeklyReport(request);
  }

  if (request?.report_type === 'proposal') {
    return downloadProposalReport(request);
  }

  throw new Error(
    '현재 다운로드를 지원하지 않는 보고서 유형입니다.',
  );
};
