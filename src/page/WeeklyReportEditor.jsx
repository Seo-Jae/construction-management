import { useWorkLoading } from '../hooks/useWorkLoading.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import PrintContent from '../print/PrintContent.jsx';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ListIcon from '@mui/icons-material/FormatListBulleted';
import { ReportHeader, ReportStatus } from './ReportChrome.jsx';
import ViewIcon from '@mui/icons-material/VisibilityOutlined';
import EditIcon from '@mui/icons-material/EditOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import DownloadIcon from '@mui/icons-material/Download';
import SaveIcon from '@mui/icons-material/SaveOutlined';
import SendIcon from '@mui/icons-material/SendOutlined';
import CalendarIcon from '@mui/icons-material/DateRangeOutlined';
import PersonIcon from '@mui/icons-material/PersonOutlined';
import SiteIcon from '@mui/icons-material/ApartmentOutlined';
import HomeIcon from '@mui/icons-material/HomeOutlined';
import StarIcon from '@mui/icons-material/Star';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import BookmarkIcon from '@mui/icons-material/BookmarkBorder';
import CloseIcon from '@mui/icons-material/Close';
import TrendIcon from '@mui/icons-material/TrendingUp';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { useDraftGuard, useSavedSnapshot } from '../hooks/useDraftNavigation.jsx';
import {
  MAX_HIGHLIGHTS, writeWeeklyForm, WEEKLY_SECTIONS,
  readHighlights, readWeeklyForm, visibleLineCount,
} from '../utils/weeklyReportForm.js';
import WeeklyReportSummary, { WeeklyProgress } from './WeeklyReportSummary.jsx';
import ExcelJS from 'exceljs';
import { supabase } from '../supabaseClient';
import { getWeeklyProcesses, writeWeeklyProcessStats } from '../utils/projectProcesses.js';
import { useProcessLabel } from '../contexts/ProcessLabels.jsx';
import { saveReportDocumentDraft } from '../utils/reportDocuments.js';

const EMPTY_PROCESSES = [];
const REPORT_PROCESSES = [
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

const createHighlightId = (key, index) => key + ':' + index;

const pad2 = (value) => String(value).padStart(2, '0');

const toDateKey = (date) => {
  if (!date) return '';
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
};

const formatShortDate = (date) => {
  const year = String(date.getFullYear()).slice(2);
  return `${year}.${pad2(date.getMonth() + 1)}.${pad2(date.getDate())}`;
};

const getReportPeriod = (baseDate = new Date()) => {
  const currentWeekStart = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
  );
  currentWeekStart.setDate(currentWeekStart.getDate() - currentWeekStart.getDay());

  const currentWeekEnd = new Date(currentWeekStart);
  currentWeekEnd.setDate(currentWeekStart.getDate() + 6);

  const nextWeekStart = new Date(currentWeekStart);
  nextWeekStart.setDate(currentWeekStart.getDate() + 7);
  const nextWeekEnd = new Date(currentWeekStart);
  nextWeekEnd.setDate(currentWeekStart.getDate() + 13);

  const previousWeekEnd = new Date(currentWeekStart);
  previousWeekEnd.setDate(currentWeekStart.getDate() - 1);

  return {
    currentWeekStart,
    currentWeekEnd,
    nextWeekStart,
    nextWeekEnd,
    previousWeekEnd,
    display: `${formatShortDate(currentWeekStart)}~${formatShortDate(nextWeekEnd)}`,
  };
};

const isValidUnit = (config, floor, unitIndex) => {
  const exceptionUnits = config?.exceptions?.[floor]?.units || [];
  const isExceptionFloor = Boolean(config?.exceptions?.[floor]);
  const isPilotiFloor = config?.pilotiFloors?.includes(floor) || false;
  const isActiveOnPiloti = isExceptionFloor && exceptionUnits.includes(unitIndex);
  const isPiloti = isPilotiFloor && !isActiveOnPiloti;
  const isNonExistent =
    isExceptionFloor && !exceptionUnits.includes(unitIndex) && !isPilotiFloor;

  return !isPiloti && !isNonExistent;
};

const calculateTotalUnits = (buildingConfigs) => {
  let total = 0;

  Object.values(buildingConfigs || {}).forEach((config) => {
    const floors = Number(config?.floors) || 0;
    const unitsPerFloor = Number(config?.unitsPerFloor) || 0;

    for (let floor = 1; floor <= floors; floor += 1) {
      for (let unit = 1; unit <= unitsPerFloor; unit += 1) {
        if (isValidUnit(config, floor, unit)) total += 1;
      }
    }
  });

  return total;
};

const parseCompletionDate = (value) => {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const buildProcessStats = (rows, totalUnits, period, processes = REPORT_PROCESSES) => {
  const uniqueRows = new Map();

  rows.forEach((row) => {
    const normalizedProcessType =
      row.process_type === '합지석고'
        ? '합지'
        : row.process_type;

    const normalizedRow = {
      ...row,
      process_type:
        normalizedProcessType,
    };

    const key = `${normalizedProcessType}|${row.building}|${row.unit}`;
    uniqueRows.set(key, normalizedRow);
  });

  return processes.map((process) => {
    let completed = 0;
    let weeklyAmount = 0;

    uniqueRows.forEach((row) => {
      if (row.process_type !== process.processType || row.status !== '작업완료') {
        return;
      }

      const completionDate = parseCompletionDate(row.completion_date);

      if (!completionDate || completionDate <= period.currentWeekEnd) {
        completed += 1;
      }

      if (
        completionDate &&
        completionDate >= period.currentWeekStart &&
        completionDate <= period.currentWeekEnd
      ) {
        weeklyAmount += 1;
      }
    });

    const percentage = totalUnits > 0 ? Math.round((completed / totalUnits) * 100) : 0;

    return {
      ...process,
      completed,
      weeklyAmount,
      percentage,
      progressText: `${completed}/${totalUnits}(${percentage}%)`,
    };
  });
};

function FormSection({ definition, form, highlightedLineIds, onLineChange, onToggleHighlight }) {
  const { title, currentKey, nextKey, count } = definition;
  const [visible, setVisible] = useState(() => visibleLineCount(form, definition));
  const pendingFocus = useRef(false);
  const lastLine = useRef(null);

  useEffect(() => {
    if (pendingFocus.current) {
      lastLine.current?.focus();
      pendingFocus.current = false;
    }
  }, [visible]);

  return (
    <div className="wr-pair">
      <div className="wr-category">
        <strong>{title}</strong>
        {visible < count && (
          <button type="button" aria-label={title + ' 줄 추가'} onClick={() => {
            pendingFocus.current = true;
            setVisible(lines => Math.min(lines + 1, count));
          }}><AddIcon />추가</button>
        )}
      </div>
      {[currentKey, nextKey].map((key, side) => (
        <div className="wr-fields" key={key} data-period={side ? '차주 계획' : '금주 현황'}>
          {form[key].slice(0, visible).map((value, index) => {
            const id = createHighlightId(key, index);
            const selected = highlightedLineIds.includes(id);
            const label = [title, side ? '차주 계획' : '금주 현황', index + 1].join(' ');
            return (
              <div className="wr-field" key={id}>
                <button type="button" aria-label={label + ' 주요보고'} aria-pressed={selected} disabled={!value.trim()}
                  title={selected ? '주요보고에서 해제' : '주요보고로 선택'} onClick={() => onToggleHighlight(key, index)}>
                  {selected ? <StarIcon /> : <StarBorderIcon />}
                </button>
                <textarea rows={1} aria-label={label} placeholder="내용 입력" value={value}
                  ref={!side && index === visible - 1 ? lastLine : undefined}
                  onKeyDown={event => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey) return;
                    event.preventDefault();
                    const fields = Array.from(event.currentTarget.closest('.wr-matrix').querySelectorAll('textarea'));
                    fields[fields.indexOf(event.currentTarget) + 1]?.focus();
                  }}
                  onChange={event => onLineChange(key, index, event.target.value)} />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default function WeeklyReportEditor({
  userProfile,
  buildingConfigs = {},
  processOptions = EMPTY_PROCESSES,
  editingDocument,
  onBackToList,
}) {
  const notify = useDashboardToast();
  const storedPayload = editingDocument?.payload || {};
  const processLabel = useProcessLabel();
  const reportProcesses = useMemo(() => getWeeklyProcesses(REPORT_PROCESSES, processOptions).map(row => ({ ...row,
    label: processLabel(row.processType) !== row.processType ? processLabel(row.processType) : row.label,
  })), [processOptions, processLabel]);
  const [form, setForm] = useState(() => readWeeklyForm(storedPayload.form));
  const [preview, setPreview] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [progressRows, setProgressRows] = useState([]);
  const [refreshCount, setRefreshCount] = useState(0);
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [loading, setLoading] = useState(Boolean(userProfile?.project_name));
  useWorkLoading(loading);
  const [errorMessage, setErrorMessage] = useState('');
  const [completing, setCompleting] = useState(false);
  const [highlightedLineIds, setHighlightedLineIds] = useState(() =>
    readHighlights(form, storedPayload.highlightedLineIds).map(line => line.id),
  );
  const [documentId, setDocumentId] = useState(editingDocument?.id || null);
  const [saving, setSaving] = useState(false);
  const wasApprovedDocument =
    editingDocument?.status === 'approved';
  const [
    requiresResubmission,
    setRequiresResubmission,
  ] = useState(wasApprovedDocument);

  const projectName = userProfile?.project_name || '';
  const managerName = userProfile?.manager_name || '';
  const period = useMemo(() => {
    const storedStart = storedPayload?.period?.currentWeekStart;
    const storedDate = storedStart
      ? new Date(`${storedStart}T00:00:00`)
      : new Date();

    return getReportPeriod(
      Number.isNaN(storedDate.getTime()) ? new Date() : storedDate,
    );
  }, [storedPayload?.period?.currentWeekStart]);
  const weekStartKey = useMemo(
    () => toDateKey(period.currentWeekStart),
    [period],
  );
  const weekEndKey = useMemo(
    () => toDateKey(period.currentWeekEnd),
    [period],
  );
  const [documentInstanceKey] = useState(() =>
    editingDocument?.report_key ||
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const approvalReportKey =
    editingDocument?.report_key ||
    `weekly:${weekStartKey}:${documentInstanceKey}`;
  const totalUnits = useMemo(
    () => calculateTotalUnits(buildingConfigs),
    [buildingConfigs],
  );

  const calculatedStats = useMemo(
    () => buildProcessStats(progressRows, totalUnits, period, reportProcesses),
    [progressRows, totalUnits, period, reportProcesses],
  );
  const hasSavedStats = Array.isArray(storedPayload.stats);
  const stats = progressLoaded ? calculatedStats : hasSavedStats ? storedPayload.stats : EMPTY_PROCESSES;

  const highlights = useMemo(() => readHighlights(form, highlightedLineIds), [form, highlightedLineIds]);
  const nextWeekHighlights = useMemo(() => highlights.map(line => line.text), [highlights]);

  const reportPayload = useMemo(
    () => ({
      projectName,
      managerName,
      period: {
        display: period.display,
        currentWeekStart: weekStartKey,
        currentWeekEnd: weekEndKey,
        nextWeekEnd: toDateKey(period.nextWeekEnd),
      },
      totalUnits,
      stats,
      form,
      highlightedLineIds,
      nextWeekHighlights,
    }),
    [
      form,
      highlightedLineIds,
      managerName,
      nextWeekHighlights,
      period,
      projectName,
      stats,
      totalUnits,
      weekEndKey,
      weekStartKey,
    ],
  );

  useEffect(() => {
    if (!projectName) return;
    let active = true;
    async function loadProgress() {
      const types = [...new Set([...reportProcesses.map(row => row.processType), '합지석고'])];
      const allRows = [];
      const pageSize = 1000;
      while (active) {
        const { data, error } = await supabase
          .from('unit_progress')
          .select('building, unit, process_type, status, completion_date')
          .eq('project_name', projectName)
          .in('process_type', types)
          .order('process_type').order('building').order('unit')
          .range(allRows.length, allRows.length + pageSize - 1);
        if (error) throw error;
        allRows.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      return allRows;
    }
    loadProgress().then(rows => {
      if (!active) return;
      setProgressRows(rows);
      setProgressLoaded(true);
    }).catch(error => {
      if (active) setErrorMessage(error?.message || '공정 데이터를 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [projectName, reportProcesses, refreshCount]);

  const handleLineChange = (key, index, value) => {
    setForm((previous) => ({
      ...previous,
      [key]: previous[key].map((item, itemIndex) =>
        itemIndex === index ? value : item,
      ),
    }));

    if (!String(value || '').trim()) {
      const lineId = createHighlightId(key, index);

      setHighlightedLineIds((previous) =>
        previous.filter((id) => id !== lineId),
      );
    }
  };

  const handleToggleHighlight = (key, index) => {
    const lineId = createHighlightId(key, index);
    const value = String(
      form?.[key]?.[index] || '',
    ).trim();

    if (!value) {
      notify(
        '내용을 먼저 입력한 뒤 별표를 선택해주세요.', 'warning');
      return;
    }

    if (highlightedLineIds.includes(lineId)) {
      setHighlightedLineIds(highlightedLineIds.filter((id) => id !== lineId));
    } else if (highlightedLineIds.length >= MAX_HIGHLIGHTS) {
      notify(`주요보고 내용은 최대 ${MAX_HIGHLIGHTS}개까지 선택할 수 있습니다.`, 'warning');
    } else {
      setHighlightedLineIds([...highlightedLineIds, lineId]);
    }
  };

  const draft = useMemo(() => ({ form, highlightedLineIds }), [form, highlightedLineIds]);
  const [dirty, accept] = useSavedSnapshot(draft);
  const handleSaveDraft = async ({ silent = false } = {}) => {
    if (loading || (!progressLoaded && !hasSavedStats)) {
      notify(loading ? '공정 현황을 불러온 뒤 저장해 주세요.' : '공정 현황을 새로고침한 뒤 저장해 주세요.', 'warning');
      return null;
    }
    setSaving(true);
    setErrorMessage('');

    try {
      let savedId = null;

      if (
        wasApprovedDocument &&
        documentId
      ) {
        const {
          data,
          error,
        } = await supabase.rpc(
          'save_weekly_report_revision_draft',
          {
            p_document_id: documentId,
            p_title:
              `주간 업무 보고 - ${period.display}`,
            p_report_key:
              approvalReportKey,
            p_project_name:
              projectName,
            p_payload:
              reportPayload,
          },
        );

        if (error) {
          throw error;
        }

        savedId = data || documentId;
        setRequiresResubmission(true);
        window.dispatchEvent(
          new Event(
            'report-documents-changed',
          ),
        );
        window.dispatchEvent(
          new Event(
            'approval-workflow-changed',
          ),
        );
      } else {
        savedId =
          await saveReportDocumentDraft({
            documentId,
            reportType: 'weekly',
            title: `주간 업무 보고 - ${period.display}`,
            reportKey:
              approvalReportKey,
            projectName,
            payload: reportPayload,
          });
      }

      if (!savedId) throw new Error('저장 결과를 확인할 수 없습니다.');
      setDocumentId(savedId);
      accept(draft);

      if (!silent) {
        notify(
          wasApprovedDocument
            ? '결재완료된 보고서를 수정본으로 저장했습니다. 수정 내용을 총괄에 반영하려면 다시 결재요청해주세요.'
            : '작성 내용이 저장되었습니다.', 'success');
      }

      return savedId;
    } catch (error) {
      console.error(
        '주간 업무 보고 저장 실패:',
        error,
      );
      setErrorMessage(
        error?.message ||
          '작성 내용을 저장하지 못했습니다.',
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleCompleteWeeklyReport = async () => {
    if (saving || completing) return;

    setConfirmOpen(false);
    setCompleting(true);
    setErrorMessage('');

    try {
      const savedId = await handleSaveDraft({ silent: true });
      if (!savedId) return;

      const { data, error } = await supabase.rpc(
        'complete_weekly_report_direct',
        {
          p_document_id: savedId,
          p_title: `주간 업무 보고 - ${period.display}`,
          p_report_key: approvalReportKey,
          p_project_name: projectName,
          p_week_start: weekStartKey,
          p_week_end: weekEndKey,
          p_display_period: period.display,
          p_payload: reportPayload,
        },
      );

      if (error) throw error;

      setDocumentId(data || savedId);
      window.dispatchEvent(new Event('report-documents-changed'));
      window.dispatchEvent(new Event('approval-workflow-changed'));
      window.dispatchEvent(new Event('weekly-report-completed'));
      window.dispatchEvent(new Event('weekly-overview-changed'));

      setRequiresResubmission(false);

      notify(
        requiresResubmission
          ? '수정된 주간 업무 보고가 다시 결재완료 처리되어 주간업무총괄에 최신 내용으로 반영되었습니다.'
          : '주간 업무 보고가 자동으로 결재완료 처리되어 주간업무총괄에 등록되었습니다.', 'success');
      onBackToList?.();
    } catch (error) {
      console.error('주간 업무 보고 자동 결재완료 실패:', error);
      setErrorMessage(
        error?.message ||
          '주간 업무 보고를 결재완료 처리하지 못했습니다.',
      );
    } finally {
      setCompleting(false);
    }
  };

  const handleDownloadExcel = async () => {
    try {
      const response = await fetch('/templates/주간업무보고.xlsx');
      if (!response.ok) {
        throw new Error('public/templates/주간업무보고.xlsx 파일을 찾을 수 없습니다.');
      }

      const arrayBuffer = await response.arrayBuffer();
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(arrayBuffer);
      const worksheet = workbook.worksheets[0];

      worksheet.getCell('B4').value = projectName;
      worksheet.getCell('B5').value = period.display;
      worksheet.getCell('D2').value = managerName;
      worksheet.getCell('D2').font = {
        ...(worksheet.getCell('D2').font || {}),
        name: '궁서',
        bold: true,
        size: 18,
      };

      writeWeeklyProcessStats(workbook, worksheet, stats, REPORT_PROCESSES);

      writeWeeklyForm(worksheet, form, nextWeekHighlights);

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeProjectName = projectName.replace(/[\\/:*?"<>|]/g, '_');
      link.href = url;
      link.download = `주간업무보고_${safeProjectName}_${toDateKey(period.currentWeekStart)}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('주간 업무 보고 엑셀 생성 실패:', error);
      notify(error?.message || '엑셀 파일 생성에 실패했습니다.', 'error');
    }
  };

  const busy = saving || completing;
  const navigate = useDraftGuard({
    title: '주간 업무 보고', detail: projectName, dirty, busy,
    save: () => handleSaveDraft(),
  });
  const waitingForStats = loading || (!progressLoaded && !hasSavedStats);
  const weekLabel = date => formatShortDate(date).slice(3);
  const action = requiresResubmission ? '재결재 요청' : '결재 요청';

  return (
    <section className="wr-page">
      <PrintContent>{() => <WeeklyReportSummary payload={reportPayload} />}</PrintContent>
      <ReportHeader title="주간 업무 보고 작성" badge={<ReportStatus>{requiresResubmission ? '수정 중' : '작성 중'}</ReportStatus>}>
        <Button variant="outlined" startIcon={<ListIcon />} disabled={busy} onClick={() => navigate(onBackToList)}>목록</Button>
        <Button variant="outlined" startIcon={preview ? <EditIcon /> : <ViewIcon />}
          onClick={() => setPreview(value => !value)}>{preview ? '작성 화면' : '미리보기'}</Button>
        <Button variant="outlined" startIcon={<RefreshIcon />} disabled={busy || loading}
          onClick={() => { setLoading(true); setErrorMessage(''); setRefreshCount(n => n + 1); }}>
          {loading ? '조회 중' : '새로고침'}
        </Button>
        <Button variant="outlined" startIcon={<DownloadIcon />} disabled={busy || waitingForStats}
          onClick={handleDownloadExcel}>엑셀 다운로드</Button>
        <Button variant="outlined" startIcon={<SaveIcon />} disabled={busy || waitingForStats}
          onClick={() => handleSaveDraft()}>{saving && !completing ? '저장 중' : '저장'}</Button>
        <Button variant="contained" startIcon={<SendIcon />} disabled={busy || waitingForStats}
          onClick={() => setConfirmOpen(true)}>{completing ? '처리 중' : action}</Button>
      </ReportHeader>

      <div className="wr-meta">
        <div><span><CalendarIcon />보고 기간</span><b>{weekStartKey.replaceAll('-', '.')} ~ {toDateKey(period.nextWeekEnd).replaceAll('-', '.')}</b></div>
        <div><span><SiteIcon />현장명</span><b>{projectName}</b></div>
        <div><span><PersonIcon />작성자</span><b>{managerName || '–'}</b></div>
        <div><span><HomeIcon />전체 세대</span><b>{totalUnits.toLocaleString()}세대</b></div>
      </div>
      {requiresResubmission && <div className="wr-notice">수정 내용을 주간업무총괄에 반영하려면 재결재를 요청하세요.</div>}
      {errorMessage && <Alert severity="error" onClose={() => setErrorMessage('')}>{errorMessage}</Alert>}

      <div className="wr-edit-layout" hidden={preview} inert={busy}>
        <section className="wr-panel">
          <div className="wr-matrix wr-scroll">
            <div className="wr-pair wr-columns">
              <span>구분</span>
              <span>금주 현황 <small>{weekLabel(period.currentWeekStart)} ~ {weekLabel(period.currentWeekEnd)}</small></span>
              <span>차주 계획 <small>{weekLabel(period.nextWeekStart)} ~ {weekLabel(period.nextWeekEnd)}</small></span>
            </div>
            {WEEKLY_SECTIONS.map(definition => (
              <FormSection key={definition.currentKey} definition={definition} form={form}
                highlightedLineIds={highlightedLineIds} onLineChange={handleLineChange}
                onToggleHighlight={handleToggleHighlight} />
            ))}
          </div>
          <div className="wr-note"><StarIcon />별표를 누른 순서대로 주요보고에 반영됩니다.</div>
        </section>

        <aside className="wr-summary">
          <section className="wr-panel">
            <div className="wr-panel-title">
              <h2><BookmarkIcon />주요보고</h2>
              <strong aria-live="polite">{highlights.length} / {MAX_HIGHLIGHTS}건</strong>
            </div>
            <div className="wr-scroll">
              <ol className="wr-highlights">
                {highlights.map(({ id, text }, index) => (
                  <li key={id}>
                    <b>{index + 1}</b><span>{text}</span>
                    <button type="button" aria-label={'주요보고 ' + (index + 1) + '번 해제'}
                      onClick={() => setHighlightedLineIds(ids => ids.filter(value => value !== id))}>
                      <CloseIcon />
                    </button>
                  </li>
                ))}
              </ol>
              {!highlights.length && <div className="wr-empty">선택한 주요보고가 없습니다.</div>}
            </div>
          </section>
          <section className="wr-panel">
            <div className="wr-panel-title">
              <h2><TrendIcon />공정 현황</h2>
              <span>{loading ? '조회 중…' : progressLoaded ? '자동 집계' : hasSavedStats ? '저장된 집계' : '새로고침 필요'}</span>
            </div>
            <div className="wr-scroll">
              <WeeklyProgress stats={stats} loading={loading} />
            </div>
          </section>
        </aside>
      </div>
      {preview && <div className="wr-scroll wr-preview"><WeeklyReportSummary payload={reportPayload} /></div>}

      <Dialog open={confirmOpen} className="erp-dialog" fullWidth maxWidth="xs"
        onClose={() => setConfirmOpen(false)} aria-labelledby="wr-confirm-title">
        <DialogTitle id="wr-confirm-title">주간 업무 보고 {action}</DialogTitle>
        <DialogContent className="wr-confirm">
          <strong>{projectName} · {period.display}</strong>
          <p>요청 즉시 결재가 완료되며 주간업무총괄에 {requiresResubmission ? '수정 내용이 반영됩니다.' : '등록됩니다.'}</p>
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => setConfirmOpen(false)}>취소</Button>
          <Button variant="contained" disabled={busy || loading} onClick={handleCompleteWeeklyReport}>{action}</Button>
        </DialogActions>
      </Dialog>
    </section>
  );
}
