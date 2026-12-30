import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, Menu, MenuItem, Popover,
} from '@mui/material';
import AssignmentOutlined from '@mui/icons-material/AssignmentOutlined';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import EventAvailableOutlined from '@mui/icons-material/EventAvailableOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import FileUploadOutlined from '@mui/icons-material/FileUploadOutlined';
import GroupOutlined from '@mui/icons-material/GroupOutlined';
import BarChartOutlined from '@mui/icons-material/BarChartOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import LockOpenOutlined from '@mui/icons-material/LockOpenOutlined';
import TableChartOutlined from '@mui/icons-material/TableChartOutlined';
import HistoricalDailyReportUpload from './HistoricalDailyReportUpload.jsx';
import DailyWorkerGrid from '../components/DailyWorkerGrid.jsx';
import PrintContent from '../print/PrintContent.jsx';
import DailyReportHistory from '../components/DailyReportHistory.jsx';
import DailyReportSummary from '../components/DailyReportSummary.jsx';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { editableWorkers, prepareWorkersForSave } from '../utils/workerRowEditing.js';
import { isDailyReportJob } from '../utils/dailyReportSuggestions.js';
import { DAILY_FIRST_ROW } from '../utils/laborWorkbookLayout.js';
import { useWorkforceDirectory } from '../hooks/useWorkforceDirectory.js';
import { reportIdentity } from '../utils/workforceAttendance.js';
import { formatYYMMDD, reportDay, reportMonth, reportSheetDates } from '../utils/dailyReportCalendar.js';
import { reportAttendance } from '../utils/dailyReportAttendance.js';
import './DailyReport.css';

const format = n => n.toLocaleString('ko-KR', { maximumFractionDigits: 4 });

function MonthlyActions({ onDownload, onUpload }) {
  const [anchor, setAnchor] = useState(null);
  const run = action => {
    setAnchor(null);
    action();
  };
  return (
    <>
      <Button size="small" variant="outlined" startIcon={<TableChartOutlined />} endIcon={<ExpandMore />}
        onClick={event => setAnchor(event.currentTarget)} aria-haspopup="menu" aria-expanded={Boolean(anchor)}>
        월간 관리
      </Button>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        className="erp-menu daily-files">
        <MenuItem onClick={() => run(onDownload)}><FileDownloadOutlined />출력일보 금월 다운로드</MenuItem>
        <MenuItem onClick={() => run(onUpload)}><FileUploadOutlined />이전 출력일보 업로드</MenuItem>
      </Menu>
    </>
  );
}

function ReportCalendar({
  date, month, today, onSelect, onPrevious, onNext, onMonth, summaryButton, summaryOpen, toggleSummary,
}) {
  const [anchor, setAnchor] = useState(null);
  const [pickerYear, setPickerYear] = useState(date.getFullYear());
  const year = date.getFullYear();
  const index = date.getMonth();
  const selected = formatYYMMDD(date);
  const todayKey = formatYYMMDD(today);
  const minYear = Math.min(today.getFullYear() - 3, year);
  const maxYear = Math.max(today.getFullYear() + 3, year);
  return (
    <section className="daily-card daily-calendar" aria-label="출력 일보 달력">
      <header className="daily-head">
        <IconButton size="small" aria-label="이전 달" onClick={onPrevious}><ChevronLeft /></IconButton>
        <button type="button" className="daily-month" aria-expanded={Boolean(anchor)} aria-haspopup="dialog"
          onClick={event => { setPickerYear(year); setAnchor(event.currentTarget); }}>
          {year}년 {index + 1}월 <ExpandMore />
        </button>
        <IconButton size="small" aria-label="다음 달" onClick={onNext}><ChevronRight /></IconButton>
      </header>
      <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} transformOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <div className="daily-picker" role="dialog" aria-label="이동할 연도와 월 선택">
          <div className="daily-head">
            <IconButton size="small" aria-label="이전 연도" disabled={pickerYear <= minYear}
              onClick={() => setPickerYear(pickerYear - 1)}><ChevronLeft /></IconButton>
            <strong>{pickerYear}년</strong>
            <IconButton size="small" aria-label="다음 연도" disabled={pickerYear >= maxYear}
              onClick={() => setPickerYear(pickerYear + 1)}><ChevronRight /></IconButton>
          </div>
          <div className="daily-months">
            {Array.from({ length: 12 }, (_, m) => (
              <Button key={m} size="small" variant={year === pickerYear && m === index ? 'contained' : 'outlined'}
                onClick={() => { onMonth(pickerYear, m); setAnchor(null); }}>{m + 1}월</Button>
            ))}
          </div>
        </div>
      </Popover>
      <div className="daily-days">
        {Array.from('일월화수목금토', name => <span key={name}>{name}</span>)}
        {month.cells.map((cell, i) => {
          if (!cell) return <span key={i} aria-hidden="true" />;
          const { key, count, num, noWork } = cell;
          const label = count ? format(count) + '명' : noWork ? '작업 없음' : '';
          return (
            <button type="button" key={key} onClick={() => onSelect(new Date(year, index, num))}
              aria-label={`${index + 1}월 ${num}일 ${label}`.trim()}
              aria-current={todayKey === key ? 'date' : undefined}
              aria-pressed={selected === key} data-filled={count > 0}>
              <span>{num}</span><small>{noWork ? '휴무' : label}</small>
            </button>
          );
        })}
      </div>
      <footer>
        <EventAvailableOutlined />월 누계 <strong>{format(month.total)}명</strong>
        <Button ref={summaryButton} size="small" variant={summaryOpen ? 'contained' : 'outlined'}
          aria-expanded={summaryOpen} aria-controls={summaryOpen ? 'daily-month-summary' : undefined}
          startIcon={<BarChartOutlined />} onClick={toggleSummary}>월 집계</Button>
        <Button variant="outlined" size="small" onClick={() => onSelect(today)}>오늘</Button>
      </footer>
    </section>
  );
}

function JobTotals({ rows, count }) {
  return (
    <section className="daily-card daily-jobs" aria-label="공종별 투입">
      <header className="daily-head">
        <GroupOutlined /><h2>공종별 투입</h2><strong>{format(count)}명</strong>
      </header>
      {count > 0 ? (
        <dl>
          {rows.filter(row => row.today).map(({ job, today }) => (
            <div key={job}><dt>{job}</dt><dd>{format(today)}명</dd></div>
          ))}
        </dl>
      ) : <p>투입 인원이 없습니다.</p>}
    </section>
  );
}

function ShiftTotals({ day }) {
  return (
    <div className="daily-totals">
      <span>총 <b>{format(day.rows.length)}명</b></span>
      <span>주간 <b>{format(day.dayTotal)}</b></span>
      <span>야간 <b>{format(day.nightTotal)}</b></span>
    </div>
  );
}

function WorkerTable({ day, active, onSelect }) {
  if (!day.rows.length) {
    return (
      <div className="daily-empty">
        <AssignmentOutlined />
        {day.noWork ? '작업 없음으로 등록된 일자입니다.' : '등록된 근로자가 없습니다.'}
      </div>
    );
  }
  return (
    <div className="daily-table-scroll">
      <table aria-label={day.date + ' 근로자 명단'}>
        <thead>
          <tr>
            <th>No.</th><th>구분</th><th>성명</th><th>공정</th><th>위치</th>
            <th>주간</th><th>야간</th><th>비고</th>
          </tr>
        </thead>
        <tbody>
          {day.rows.map((row, i) => (
            <tr key={i} data-selected={active === i}
              onClick={() => onSelect(i)}>
              <td>{i + 1}</td><td>{row.job}</td>
              <td><button type="button" aria-pressed={active === i}>{row.name}</button></td>
              <td>{row.process || '–'}</td><td>{row.location || '–'}</td>
              <td>{format(row.day)}</td><td>{format(row.night)}</td><td>{row.remark}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DateSheets({ date, today, onSelect, excel, zoom, setZoom }) {
  const strip = useRef(null);
  const current = useRef(null);
  const selected = formatYYMMDD(date);
  const dates = reportSheetDates(date, today);
  useLayoutEffect(() => {
    const track = strip.current;
    const reveal = () => {
      const tab = current.current;
      if (!tab) return;
      const visible = Math.max(1, Math.floor(track.clientWidth / 66));
      track.style.setProperty('--daily-tab-width', (100 / visible) + '%');
      const left = tab.offsetLeft, right = left + tab.offsetWidth;
      if (left < track.scrollLeft) track.scrollLeft = left;
      else if (right > track.scrollLeft + track.clientWidth) track.scrollLeft = right - track.clientWidth;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(track);
    return () => observer.disconnect();
  }, [selected, dates.length]);
  const scroll = direction => strip.current.scrollBy({ left: direction * strip.current.clientWidth * 0.8 });
  return <nav className="daily-sheets" aria-label="출력일보 날짜 시트">
    <button type="button" aria-label="최근 날짜 쪽으로 스크롤" onClick={() => scroll(-1)}><ChevronLeft /></button>
    <button type="button" aria-label="이전 날짜 쪽으로 스크롤" onClick={() => scroll(1)}><ChevronRight /></button>
    <div className="daily-sheet-strip" ref={strip}>
      {dates.map(item => {
        const key = formatYYMMDD(item), active = key === selected;
        return <button type="button" key={key} ref={active ? current : null}
          aria-current={active ? 'date' : undefined} onClick={() => onSelect(item)}>
          {key.slice(3)}
        </button>;
      })}
    </div>
    {excel && <label className="daily-sheet-zoom">
      <input type="range" aria-label="시트 배율" value={zoom} min="30" max="200" step="5"
        onChange={event => setZoom(Number(event.target.value))} />
      <output>{zoom}%</output>
    </label>}
  </nav>;
}

function RosterPrint({ day, attendance, status }) {
  const half = Math.ceil(attendance.length / 2);
  const labels = ['구분', '금일 출력', '전일 누계', '총 누계'];
  return <>
    <p className="paper-meta">20{day.date} ({day.dayName}) · {status} · 총 {format(day.rows.length)}명 · 주간 {format(day.dayTotal)} · 야간 {format(day.nightTotal)}</p>
    <table className="paper-table paper-attendance">
      <thead><tr><th colSpan={8}>인원 출력현황</th></tr>
        <tr>{[...labels, ...labels].map((label, i) => <th key={i}>{label}</th>)}</tr></thead>
      <tbody>{attendance.slice(0, half).map((row, i) => <tr key={i}>
        {[row, attendance[i + half]].flatMap((item, side) =>
          [item?.job, item?.today, item?.previous, item?.total].map((value, j) =>
            <td key={side * 4 + j}>{typeof value === 'number' ? format(value) : value}</td>))}
      </tr>)}</tbody>
    </table>
    <table className="paper-table paper-roster">
      <thead><tr><th colSpan={9}>금일 출력 및 작업현황</th></tr>
        <tr>{['No.', '구분', '성명', '공정', '위치', '작업내용', '주간', '야간', '비고'].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{day.rows.map((row, i) => <tr key={i}>
        <td>{i + 1}</td><td>{row.job}</td><td>{row.name}</td><td>{row.process}</td>
        <td>{row.location}</td><td>{row.workContent}</td><td>{format(row.day)}</td>
        <td>{format(row.night)}</td><td>{row.remark}</td>
      </tr>)}
      {!day.rows.length && <tr><td colSpan={9}>{day.noWork ? '작업 없음' : '등록된 근로자가 없습니다.'}</td></tr>}</tbody>
    </table>
  </>;
}

function DayRoster({
  day, label, closed, onDownload, onDeadline, onNoTask, projectName, gridProps, revision,
  dirty, saving, save, revert, sheets, attendance, canViewHistory,
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const confirmButton = useRef(null);
  const focusNoTaskButton = useCallback(button => {
    confirmButton.current = button;
    button?.focus({ preventScroll: true });
  }, []);
  const lockLabel = closed ? '마감 취소' : '마감 처리';
  const selected = day.rows[active];
  const status = dirty ? '저장 전' : closed ? '마감됨' : day.noWork ? '작업 없음' : day.rows.length ? '작성 중' : '미작성';
  const clearing = confirm === 'clear';
  const noTask = confirm === 'no-task';
  const noTaskDialog = clearing || noTask;
  const confirmLabel = clearing ? '계속' : noTask ? '작업 없음으로 마감' : lockLabel;
  const handleNoTaskEnter = event => {
    if (event.key !== 'Enter' || event.defaultPrevented) return;
    event.stopPropagation();
    // A held Enter or an IME commit must never advance both confirmations.
    if (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || pending) {
      event.preventDefault();
      return;
    }
    // Respect Tab to Cancel. If focus is on the dialog, use the same enabled button as a click.
    if (event.target.closest('button')) return;
    event.preventDefault();
    confirmButton.current?.focus({ preventScroll: true });
    confirmButton.current?.click();
  };
  const apply = async () => {
    if (clearing) {
      setConfirm('no-task');
      return;
    }
    setPending(true);
    try {
      if (noTask) await onNoTask(day.date);
      else await onDeadline(day.date, confirm === 'reopen');
    } finally {
      setConfirm('');
      setPending(false);
    }
  };

  const renderHeader = importControls => (
    <header className="daily-head">
      <div className="daily-overview">
        <div className="daily-date">
          <CalendarMonthOutlined />
          <h2 aria-live="polite">{label}</h2>
          <span className="daily-status" data-closed={closed} data-empty={!day.rows.length} data-dirty={dirty}>
            {closed && <LockOutlined />}{status}
          </span>
        </div>
        <ShiftTotals day={day} />
      </div>
      <div className="daily-actions">
        {importControls}
        <div className="daily-report-actions">
          {dirty && <Button size="small" variant="outlined" onClick={revert}>변경 취소</Button>}
          {!closed && !dirty && <Button size="small" variant="outlined" onClick={() => setConfirm('clear')}>작업 없음</Button>}
          {canViewHistory && <Button size="small" variant="outlined" startIcon={<HistoryOutlined />}
            aria-haspopup="dialog" onClick={() => setHistoryOpen(true)}>변경이력</Button>}
          {!dirty && <Button size="small" variant="outlined" startIcon={closed ? <LockOpenOutlined /> : <LockOutlined />}
            onClick={() => setConfirm(closed ? 'reopen' : 'lock')}>{lockLabel}</Button>}
          {!closed && <Button size="small" variant="contained" startIcon={<SaveOutlined />} disabled={!dirty || saving}
            onClick={save}>{saving ? '저장 중' : '저장'}</Button>}
          <Button variant="outlined" size="small" startIcon={<FileDownloadOutlined />} onClick={onDownload}>XLS</Button>
        </div>
      </div>
    </header>
  );

  return (
    <section className="daily-card daily-roster" inert={saving || undefined} aria-busy={saving} aria-label="선택한 날의 출력 명단">
      <PrintContent>{() => <RosterPrint day={day} attendance={attendance} status={status} />}</PrintContent>
      {closed && !gridProps.excel ? (
        <>
          {renderHeader()}
          <WorkerTable day={day} active={active} onSelect={i => setActive(i === active ? -1 : i)} />
          {selected && (
            <div className="daily-detail" aria-live="polite">
              <AssignmentOutlined />
              <div>
                <strong>{selected.name} · 작업내용</strong>
                <p>{selected.workContent || '입력한 작업내용이 없습니다.'}</p>
              </div>
            </div>
          )}
        </>
      ) : <DailyWorkerGrid key={revision} {...gridProps} renderHeader={renderHeader} save={save} closed={closed}
        attendance={attendance} />}
      {sheets}
      {canViewHistory && historyOpen && <DailyReportHistory project={projectName} date={day.date}
        dirty={dirty} onClose={() => setHistoryOpen(false)} />}
      {confirm && (
        <Dialog open className="erp-dialog daily-confirm" maxWidth="xs" fullWidth
          onKeyDownCapture={noTaskDialog ? handleNoTaskEnter : undefined}
          aria-labelledby="daily-confirm-title" onClose={pending ? undefined : () => setConfirm('')}>
          <DialogTitle id="daily-confirm-title">{noTaskDialog ? '작업 없음' : confirm === 'reopen' ? '마감 취소' : '일보 마감'}</DialogTitle>
          <DialogContent>
            <strong>{projectName} · {day.date} ({day.dayName})</strong>
            <p>{clearing ? '작업 없음으로 처리하시겠습니까?'
              : noTask ? '근로자 명단과 작업 기록을 비우고 이 날짜를 마감합니다. 진행하시겠습니까?'
              : confirm === 'reopen' ? '마감을 취소하고 일보를 수정할 수 있도록 하시겠습니까?'
              : '이 날짜의 출력 일보를 마감하시겠습니까?'}</p>
            <ShiftTotals day={day} />
          </DialogContent>
          <DialogActions>
            <Button variant="outlined" disabled={pending} onClick={() => setConfirm('')}>취소</Button>
            <Button ref={noTaskDialog ? focusNoTaskButton : undefined} variant="contained"
              disabled={pending || (confirm === 'reopen') !== closed}
              onClick={apply}>{pending ? '처리 중' : confirmLabel}</Button>
          </DialogActions>
        </Dialog>
      )}
    </section>
  );
}

// Keep the editor mode and zoom across dates, but never carry a day's draft or undo stack to another date.
export default function DailyReport({ ref, ...props }) {
  const [excel, setExcel] = useState(false);
  const [fitZoom, setFitZoom] = useState(85);
  const [manualZoom, setZoom] = useState(null);
  const [summary, setSummary] = useState(null);
  return <DailyReportDate key={formatYYMMDD(props.reportDate)} {...props} ref={ref}
    summary={summary} setSummary={setSummary}
    excel={excel} openExcel={() => setExcel(true)} zoom={manualZoom ?? fitZoom} setZoom={setZoom} setFitZoom={setFitZoom} />;
}

function DailyReportDate({
  excel, openExcel, zoom, setZoom, setFitZoom, summary, setSummary,
  reportDate, onSelectDate, savedData, isClosed, handlePrevMonth, handleNextMonth, handleGoToMonth,
  ref, onSaveWorkers, workerOptions, handleDownloadExcel, handleDownloadMonthlyExcel, handleToggleDeadline, handleSetNoTask,
  todayMidnight, userProfile, onHistoricalUploadComplete, canViewHistory,
}) {
  const year = reportDate.getFullYear();
  const monthIndex = reportDate.getMonth();
  const [draft, setDraft] = useState(null);
  const [noteDraft, setNoteDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [destination, setDestination] = useState(null);
  const summaryButton = useRef(null);
  const closeSummary = () => {
    setSummary(null);
    summaryButton.current?.focus({ preventScroll: true });
  };
  const toast = useDashboardToast();
  const key = formatYYMMDD(reportDate);
  const saved = savedData[key];
  const original = useMemo(() => editableWorkers(saved?.workers || []), [saved]);
  const workers = draft ?? original;
  const dirty = draft !== null || noteDraft !== null;
  const closed = isClosed(key);
  const updateWorkers = useCallback(update => {
    setDraft(previous => {
      const next = update(previous ?? original);
      return next === original ? null : next;
    });
  }, [original]);

  // Never mutate stored history while typing. Only this day contributes the draft to the display.
  const display = useMemo(() => dirty ? { ...savedData, [key]: { ...saved, workers } } : savedData,
    [dirty, key, savedData, saved, workers]);
  const month = useMemo(() => reportMonth(year, monthIndex, display), [year, monthIndex, display]);
  const day = useMemo(() => reportDay(reportDate, display), [reportDate, display]);
  const attendance = useMemo(() => reportAttendance(key, display), [key, display]);
  const projectName = userProfile.project_name;
  const directory = useWorkforceDirectory(projectName, 'daily');
  const revert = () => {
    setDraft(null);
    setNoteDraft(null);
    setRevision(n => n + 1);
  };
  const save = async () => {
    if (saving || !dirty || closed) return false;
    const address = (i, column) => {
      if (!excel) return (i + 1) + '행';
      const positions = (noteDraft ?? saved?.sheetNotes)?.positions;
      const index = positions?.find(([id]) => id === workers[i].id)?.[1] ?? i;
      return column + (DAILY_FIRST_ROW + index);
    };
    const badJob = workers.findIndex(row => !isDailyReportJob(row.job));
    if (badJob !== -1) {
      toast(address(badJob, 'B') + '의 구분을 회사에서 제공한 목록에서 선택해 주세요.', 'warning');
      return false;
    }
    const prepared = prepareWorkersForSave(workers);
    const invalid = prepared.findIndex(row => !String(row.name).trim() || !row.process ||
      !Number.isFinite(row.day) || !Number.isFinite(row.night) || row.day < 0 || row.night < 0);
    if (invalid !== -1) {
      if (!prepared[invalid].process) {
        toast(address(invalid, 'D') + '에 공정을 선택하거나 직접 입력해 주세요.', 'warning');
        return false;
      }
      toast(`${invalid + 1}행의 구분, 성명, 공정과 주간·야간 공수를 확인해 주세요.`, 'warning');
      return false;
    }
    if (directory.loading) {
      toast('근로자DB를 확인하고 있습니다. 잠시 후 다시 저장해 주세요.', 'warning');
      return false;
    }
    for (const [i, row] of prepared.entries()) {
      const { ref, needsChoice } = reportIdentity(directory.index, projectName, row);
      if (needsChoice && !ref) {
        toast(`${i + 1}행 ${row.name} 님과 같은 이름이 있습니다. 성명 아래에서 근로자를 선택해 주세요.`, 'warning');
        return false;
      }
      if (ref) row.workbookWorkerId = ref;
    }
    setSaving(true);
    try {
      if (!await onSaveWorkers(key, prepared, noteDraft ?? saved?.sheetNotes)) return false;
      if (directory.error) {
        directory.reload();
        toast('일보를 저장했습니다. 근로자DB 연결 상태를 다시 확인해 주세요.', 'warning');
      }
      setDraft(null);
      setNoteDraft(null);
      return true;
    } finally {
      setSaving(false);
    }
  };
  const navigate = action => {
    if (saving) return;
    if (dirty) setDestination(() => action);
    else action();
  };
  useImperativeHandle(ref, () => ({ navigate }));
  const selectDate = (date, fromSheet = false) => {
    if (formatYYMMDD(date) === key) {
      if (fromSheet) openExcel();
      return;
    }
    navigate(() => {
      if (fromSheet) openExcel();
      onSelectDate(date);
    });
  };
  useEffect(() => {
    if (!dirty) return;
    const protect = event => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty]);
  const requireSaved = action => () => {
    if (dirty) toast('편집 중인 명단을 먼저 저장해 주세요.', 'warning');
    else action();
  };
  return (
    <div className="daily-report">
      <header className="erp-heading erp-page-heading daily-title">
        <h1>출력 일보 작성</h1>
        <span>내장공사</span>
        <span className="daily-project">{projectName}</span>
        <HistoricalDailyReportUpload
          projectName={projectName}
          companyName={userProfile.company || ''}
          onUploadComplete={onHistoricalUploadComplete}
          renderTrigger={open => <MonthlyActions onDownload={requireSaved(handleDownloadMonthlyExcel)} onUpload={requireSaved(open)} />}
        />
      </header>
      <div className="daily-split" data-summary={summary?.mode}>
        <div className="daily-side">
          <ReportCalendar date={reportDate} month={month} today={todayMidnight}
            summaryButton={summaryButton} summaryOpen={!!summary}
            toggleSummary={() => summary ? closeSummary() : setSummary({ mode: 'summary', basis: 'process' })}
            onSelect={selectDate}
            onPrevious={() => navigate(handlePrevMonth)} onNext={() => navigate(handleNextMonth)}
            onMonth={(y, m) => { if (year !== y || monthIndex !== m) navigate(() => handleGoToMonth(y, m)); }} />
          <JobTotals rows={attendance} count={day.rows.length} />
        </div>
        {/* Keep the sheet, its selection and undo history mounted while viewing the matrices. */}
        <DayRoster day={day} attendance={attendance} projectName={projectName} closed={closed} canViewHistory={canViewHistory}
          label={`${monthIndex + 1}월 ${reportDate.getDate()}일 (${day.dayName})`}
          gridProps={{ workers, updateWorkers, options: workerOptions, savedData, reportDate, directory: directory.index,
            projectName, excel, openExcel, zoom, setZoom, setFitZoom, sheetNotes: noteDraft ?? saved?.sheetNotes, setNoteDraft }}
          sheets={<DateSheets date={reportDate} today={todayMidnight} onSelect={date => selectDate(date, true)}
            excel={excel} zoom={zoom} setZoom={setZoom} />}
          dirty={dirty} saving={saving} save={save} revert={revert} revision={revision}
          onDownload={requireSaved(() => handleDownloadExcel(day))}
          onDeadline={handleToggleDeadline} onNoTask={handleSetNoTask} />
        {summary && <DailyReportSummary month={month} reports={display} date={reportDate}
          onSelectDate={selectDate} view={summary} setView={setSummary} onClose={closeSummary} dirty={dirty} />}
      </div>
      {destination && (
        <Dialog open fullWidth maxWidth="xs" className="erp-dialog daily-confirm"
          aria-labelledby="daily-leave-title" onClose={saving ? undefined : () => setDestination(null)}>
          <DialogTitle id="daily-leave-title">작성한 명단을 저장할까요?</DialogTitle>
          <DialogContent>
            <strong>{projectName} · {day.date} ({day.dayName})</strong>
            <p>저장하지 않고 이동하면 이 날짜의 수정 내용이 사라집니다.</p>
            <ShiftTotals day={day} />
          </DialogContent>
          <DialogActions>
            <Button variant="outlined" disabled={saving} onClick={() => setDestination(null)}>취소</Button>
            <Button variant="outlined" disabled={saving} onClick={() => {
              setDestination(null);
              revert();
              destination();
            }}>저장 안 함</Button>
            <Button variant="contained" disabled={saving || closed} onClick={async () => {
              const success = await save();
              setDestination(null);
              if (success) destination();
            }}>저장 후 이동</Button>
          </DialogActions>
        </Dialog>
      )}
    </div>
  );
}
