import { trackSessionPopup } from '../utils/sessionInactivity.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LaborWorkbookGrid from './LaborWorkbookGrid.jsx';
import DailyChoiceInput from './DailyChoiceInput.jsx';
import { WorkbookViewProvider } from './WorkbookViewState.jsx';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { reportIdentity } from '../utils/workforceAttendance.js';
import { formatYYMMDD } from '../utils/dailyReportCalendar.js';
import { collectSheetNotes, restoreSheetRows } from '../utils/dailyReportNotes.js';
import { blankWorkerRows, dailyWorkerColumns, numberedWorkerRows, patchWorkerSheet, worksheetWorkers } from '../utils/dailyWorkerWorksheet.js';
import editorCss from './laborSheetEditor.css?inline';
import workbookCss from './laborWorkbook.css?inline';

// Keep the workbook's keyboard, selection and clipboard listeners inside the roster.
const frameDocument = '<!doctype html><html lang="ko"><head><title>출력 일보</title></head><body><div id="sheet-root"></div></body></html>';
const dailyView = {
  daily: { mode: 'breaks', printArea: { columns: dailyWorkerColumns.map(column => column.key) } },
};
const css = editorCss + workbookCss + `
  .lw-selection-summary-host { order:2; background:#f4f8fc; color:#264460 }
  @media print { .lw-selection-summary-host { display:none } }
  .lw-workspace .lw-template-daily .lw-header > th { height:28px; }
  .lw-workspace .lw-template-daily td.active > button.daily-choice-arrow {
    position:absolute; z-index:5; right:3px; top:50%; transform:translateY(-50%); padding:0;
    border:1px solid #b6ccde; width:22px; height:24px; background:#f4f8fc; color:#195b8f; cursor:pointer;
  }
  .daily-choice-menu {
    position:fixed; z-index:10000; overflow:auto; overscroll-behavior:contain; box-sizing:border-box;
    font:13px/1.45 "맑은 고딕",sans-serif; background:white; color:#152e47; border:1px solid #93b2cc;
    box-shadow:0 4px 12px #122c4624; border-radius:3px; padding:3px;
  }
  .daily-choice-menu > div {
    box-sizing:border-box; height:28px; line-height:28px; padding:0 10px;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  }
  .daily-choice-menu [role=option] { cursor:pointer; }
  .daily-choice-menu [role=option][data-current=true] { font-weight:700; color:#175a91; }
  .daily-choice-menu [role=option]:hover, .daily-choice-menu [aria-selected=true] { background:#dcecf9; }
  .daily-choice-heading { background:#f1f5f9; font-size:12px; font-weight:600; color:#415e78; }
  @media print { .daily-choice-menu, .daily-choice-arrow { display:none } }
  .lw-workspace .lw-template-daily :is(.lw-document-title,.daily-title-end) > td.lw-extra-cell {
    height:50px; position:relative; overflow:hidden;
  }
  .lw-workspace .lw-template-daily .lw-header > th.daily-section,
  .lw-workspace .lw-template-daily .lw-header:last-child > th:not(.lw-row-number),
  .lw-workspace .lw-template-daily .lw-header > th.daily-remark {
    background:#d0cece; color:#111; font-size:14px; text-align:center; font-weight:600;
  }
  .lw-workspace .lw-template-daily .lw-header > th.daily-section {
    font-size:15px; letter-spacing:.5px;
  }
  .lw-workspace .lw-template-daily .lw-header > th.daily-count {
    padding:0; background:#fff; color:#152d42; font-size:14px; font-weight:400; max-height:none;
  }
  .lw-template-daily .daily-count-line {
    display:grid; grid-template-columns:repeat(2, 5% 15% 10% 10% 10%);
    text-align:center; line-height:27px; font-variant-numeric:tabular-nums;
  }
  .daily-count-line:only-child { height:100%; }
  .daily-count-line + .daily-count-line { border-top:var(--lw-grid-line); }
  .daily-count-line span { padding:0 6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .daily-count-line span + span { border-left:var(--lw-grid-line); }
  .daily-count-line span:nth-child(6) { border-left:3px double #617284; }
  .daily-count-labels .daily-count-line { background:#f0f4f8; font-weight:600; }
  .daily-count-values span:nth-child(5n+2) { font-weight:600; color:#174b78; }
  .daily-count-values span:nth-child(5n+3) { background:#f4f9ff; }
  .daily-count-values span:nth-child(5n+5) { font-weight:600; }
  .daily-count-line span:is(:nth-child(5n+3),:nth-child(5n+4),:nth-child(5n+5)) { padding-inline:9px; }
  .daily-count-values span:not(:nth-child(5n+1),:nth-child(5n+2)) { text-align:right; }
  .daily-section-line { display:grid; grid-template-columns:1fr auto 1fr; align-items:center; }
  .daily-section-line small { text-align:right; font-size:13px; font-weight:500; letter-spacing:0; }
  @media screen {
    /* Keep the first IME pre-edit visible at the selected cell, even before React's first change. */
    .lw-workspace .lw-template-daily td.active > input.lw-ime-ready {
      opacity:1; background:transparent; outline:none; box-shadow:none; caret-color:transparent;
      inset:2px 6px; width:calc(100% - 12px); height:calc(100% - 4px); min-height:0;
      padding:0; border:0; z-index:2;
    }
    .lw-template-daily .lw-text[data-placeholder]::before {
      content:attr(data-placeholder); pointer-events:none; user-select:none;
    }
    .lw-template-daily .lw-text[data-placeholder]::before,
    .lw-template-daily .lw-cell-input::placeholder {
      color:#929ba5; font-style:italic; font-weight:400; opacity:1;
    }
    .lw-workspace .lw-template-daily.lw-grid-frozen > thead { position:relative; top:auto; }
    .lw-page-sheet[data-view-mode="breaks"][data-width-fits] .lw-grid-scroll::-webkit-scrollbar:horizontal {
      height:0;
    }
    .lw-template-daily.lw-grid-frozen > thead > .lw-letters,
    .lw-template-daily.lw-grid-frozen > thead > tr:nth-last-child(-n+2) { position:sticky; top:0; z-index:8; background:white; }
    .lw-template-daily.lw-grid-frozen > thead > tr:nth-last-child(2) { top:24px; z-index:7; }
    .lw-template-daily.lw-grid-frozen > thead > tr:last-child { top:56px; z-index:6; }
  }
  @media print { .lw-template-daily .lw-cell-input::placeholder { color:transparent } }
`;

// Merged A:I rows keep the two printed blocks independent of the widths of
// the input columns. Extra trades extend the last band, never shifting formulas.
function attendanceHeadings(rows) {
  const number = n => n ? n.toLocaleString('ko-KR') : '–';
  const fields = index => {
    const row = rows[index];
    return row ? [index + 1, row.job, number(row.today), number(row.previous), number(row.total)]
      : [index + 1, '', '', '', ''];
  };
  const band = (lines, tone) => ({
    tone: 'daily-count ' + tone,
    extraLines: lines.length - 1,
    label: lines.map(line => line.join(' ')).join('\n'),
    content: lines.map((line, i) => <div className="daily-count-line" key={i}>
      {line.map((value, j) => <span key={j} title={String(value)}>{value}</span>)}
    </div>),
  });
  const labels = ['NO', '구분', '금일 출력', '전일 누계', '총 누계'];
  const lines = Array.from({ length: 7 }, (_, i) => [[...fields(i), ...fields(i + 7)]]);
  for (let i = 14; i < rows.length; i += 2) lines[6].push([...fields(i), ...fields(i + 1)]);
  const sum = field => rows.reduce((total, row) => total + row[field], 0).toLocaleString('ko-KR');
  const totals = `금일 ${sum('today')}명 · 전일 누계 ${sum('previous')}명 · 총 누계 ${sum('total')}명`;
  return [
    { tone: 'daily-section', label: '인원 출력현황 ' + totals,
      content: <div className="daily-section-line"><span />인원 출력현황<small>{totals}</small></div> },
    band([[...labels, ...labels]], 'daily-count-labels'),
    ...lines.map(line => band(line, 'daily-count-values')),
    { tone: 'daily-section', label: '금일 출력 및 작업현황' },
  ];
}

export default function DailyWorkerWorksheet({
  workers, updateWorkers, reportDate, projectName, options, directory, save, closed, zoom, setZoom, setFitZoom, attendance, sheetNotes, setNoteDraft,
}) {
  const documentRows = useMemo(() => attendanceHeadings(attendance), [attendance]);
  const toast = useDashboardToast();
  const [root, setRoot] = useState(null);
  useEffect(() => {
    const frame = root?.ownerDocument.defaultView;
    if (frame) return trackSessionPopup(frame);
  }, [root]);
  const [selectionTarget, setSelectionTarget] = useState(null);
  const [sheet, setSheet] = useState(() => ({
    rows: restoreSheetRows(workers, sheetNotes, blankWorkerRows), formats: {}, extras: sheetNotes?.extras ?? {},
  }));
  const numberedRows = useMemo(() => numberedWorkerRows(sheet.rows), [sheet.rows]);
  const history = useRef({ undo: [], redo: [] });
  const popup = root?.ownerDocument.defaultView;
  const onSave = useRef(null);
  const invalid = useRef(false);
  const columns = useMemo(() => dailyWorkerColumns.map(column => ['job', 'process'].includes(column.key)
    ? { ...column, InputComponent: DailyChoiceInput, choice: options } : column), [options]);
  const matches = workers.map(worker => ({ worker, ...reportIdentity(directory, projectName, worker) }))
    .filter(match => match.needsChoice);

  useLayoutEffect(() => { onSave.current = closed ? null : save; return () => { onSave.current = null; }; }, [save, closed]);
  useEffect(() => {
    if (!popup) return;
    function shortcut(event) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.isComposing || event.repeat) return;
      invalid.current = false;
      popup.document.activeElement?.blur();
      popup.setTimeout(() => { if (!invalid.current) onSave.current?.(); }, 0);
    }
    popup.addEventListener('keydown', shortcut, true);
    return () => popup.removeEventListener('keydown', shortcut, true);
  }, [popup]);

  function publish(next, remember = true) {
    if (closed) return;
    if (remember) {
      const { undo, redo } = history.current;
      undo.push(sheet);
      if (undo.length > 50) undo.shift();
      redo.length = 0;
    }
    setSheet(next);
    if (sheet.rows !== next.rows || sheet.extras !== next.extras) {
      const roster = worksheetWorkers(next.rows);
      if (sheet.rows !== next.rows) updateWorkers(() => roster);
      setNoteDraft(collectSheetNotes(next.rows, next.extras, roster));
    }
  }

  function patch(changes, extras = sheet.extras, styles = [], source) {
    if (closed) return false;
    try {
      const rows = changes.length ? patchWorkerSheet(sheet.rows, changes, source) : sheet.rows;
      const formats = styles.length
        ? { ...sheet.formats, ...Object.fromEntries(styles.map(s => [s.key, s.value])) }
        : sheet.formats;
      if (formats === sheet.formats && sheet.extras === extras && rows.every((row, index) => row === sheet.rows[index])) return true;
      publish({ rows, formats, extras });
      return true;
    } catch (error) {
      invalid.current = true;
      toast(error.message, 'warning');
      return false;
    }
  }

  function travel(back) {
    if (closed) return;
    const { undo, redo } = history.current;
    const next = (back ? undo : redo).pop();
    if (!next) return;
    (back ? redo : undo).push(sheet);
    publish(next, false);
  }

  return <>
    {!closed && matches.length > 0 && <div className="daily-sheet-identities">
      {matches.map(({ worker, choices, ref }) => <label key={worker.id}>
        {worker.name} · {worker.job}
        <select aria-label={worker.name + ' 근로자DB 동명이인 선택'} value={ref || ''}
          onChange={event => {
            const rows = sheet.rows.map(row => row.id === worker.id ? { ...row, workbookWorkerId: event.target.value } : row);
            publish({ ...sheet, rows });
          }}>
          <option value="">동명이인 선택</option>
          {choices.map(v => <option key={v.ref} value={v.ref}>{v.job || '직종 미지정'} · DB {v.db_no}</option>)}
        </select>
      </label>)}
    </div>}
    <iframe className="daily-worksheet" title="출력 일보 엑셀 편집" srcDoc={frameDocument}
      onLoad={event => setRoot(event.currentTarget.contentDocument.getElementById('sheet-root'))} />
    {popup && createPortal(<WorkbookViewProvider settings={dailyView}>
      <style>{css}</style>
      <div className="lw-workspace">
        <section className="lw-main">
          <LaborWorkbookGrid id="daily" popup={popup} columns={columns} rows={numberedRows} documentRows={documentRows}
            month={'20' + formatYYMMDD(reportDate).replaceAll('.', '-')} projectName={projectName}
            documentLabel="내장공사" editable={!closed} zoom={zoom} onZoom={setZoom} onFitZoom={setFitZoom}
            onPatch={patch} formats={sheet.formats} onFormat={(styles, extras) => patch([], extras, styles)}
            extraCells={sheet.extras} onExtraCells={extras => patch([], extras)}
            onUndo={() => travel(true)} onRedo={() => travel(false)} selectionTarget={selectionTarget} />
        </section>
        <div className="lw-selection-summary-host" ref={setSelectionTarget} />
      </div>
    </WorkbookViewProvider>, root)}
  </>;
}
