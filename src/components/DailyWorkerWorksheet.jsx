import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LaborWorkbookGrid from './LaborWorkbookGrid.jsx';
import { WorkbookViewProvider } from './WorkbookViewState.jsx';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { reportIdentity } from '../utils/workforceAttendance.js';
import { formatYYMMDD } from '../utils/dailyReportCalendar.js';
import { blankWorkerRows, dailyWorkerColumns, patchWorkerSheet, worksheetWorkers } from '../utils/dailyWorkerWorksheet.js';
import editorCss from './laborSheetEditor.css?inline';
import workbookCss from './laborWorkbook.css?inline';

// Keep the workbook's keyboard, selection and clipboard listeners inside the roster.
const frameDocument = '<!doctype html><html lang="ko"><head><title>출력 일보</title></head><body><div id="sheet-root"></div></body></html>';
const css = editorCss + workbookCss + `
  .daily-sheet-status { order:2; display:flex; align-items:center; gap:8px; padding:3px 10px;
    background:#f4f8fc; border-top:1px solid #c8d8e9; color:#264460; white-space:nowrap }
  .daily-sheet-status .lw-selection-summary-host { margin-left:auto; min-width:0; overflow:hidden }
  .daily-sheet-status input { margin:0; height:18px; accent-color:#246396 }
  .daily-sheet-status output { width:36px; text-align:right }
  .daily-sheet-status button { height:24px; padding:0 8px; color:#235b89 }
  @media print { .daily-sheet-status { display:none } }
`;

export default function DailyWorkerWorksheet({ workers, updateWorkers, reportDate, projectName, options, directory, save }) {
  const toast = useDashboardToast();
  const [root, setRoot] = useState(null);
  const [selectionTarget, setSelectionTarget] = useState(null);
  const [zoom, setZoom] = useState(85);
  const [sheet, setSheet] = useState(() => ({
    rows: [...workers, ...blankWorkerRows(Math.max(100, 500 - workers.length))], formats: {},
  }));
  const history = useRef({ undo: [], redo: [] });
  const popup = root?.ownerDocument.defaultView;
  const onSave = useRef(null);
  const invalid = useRef(false);
  const columns = useMemo(() => dailyWorkerColumns.map(column => options[column.key]
    ? { ...column, suggestions: 'daily-' + column.key } : column), [options]);
  const matches = workers.map(worker => ({ worker, ...reportIdentity(directory, projectName, worker) }))
    .filter(match => match.needsChoice);

  useLayoutEffect(() => { onSave.current = save; return () => { onSave.current = null; }; }, [save]);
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
    if (remember) {
      const { undo, redo } = history.current;
      undo.push(sheet);
      if (undo.length > 50) undo.shift();
      redo.length = 0;
    }
    setSheet(next);
    if (sheet.rows !== next.rows) {
      const roster = worksheetWorkers(next.rows);
      updateWorkers(() => roster);
    }
  }

  function patch(changes, _extras, styles = []) {
    try {
      const rows = changes.length ? patchWorkerSheet(sheet.rows, changes) : sheet.rows;
      const formats = styles.length
        ? { ...sheet.formats, ...Object.fromEntries(styles.map(s => [s.key, s.value])) }
        : sheet.formats;
      if (formats === sheet.formats && rows.every((row, index) => row === sheet.rows[index])) return true;
      publish({ rows, formats });
      return true;
    } catch (error) {
      invalid.current = true;
      toast(error.message, 'warning');
      return false;
    }
  }

  function travel(back) {
    const { undo, redo } = history.current;
    const next = (back ? undo : redo).pop();
    if (!next) return;
    (back ? redo : undo).push(sheet);
    publish(next, false);
  }

  return <>
    {matches.length > 0 && <div className="daily-sheet-identities">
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
    {popup && createPortal(<WorkbookViewProvider>
      <style>{css}</style>
      {['job', 'process'].map(key => <datalist key={key} id={'daily-' + key}>
        {options[key]?.map(item => <option key={item} value={item} />)}
      </datalist>)}
      <div className="lw-workspace">
        <section className="lw-main">
          <LaborWorkbookGrid id="daily" popup={popup} columns={columns} rows={sheet.rows}
            month={'20' + formatYYMMDD(reportDate).replaceAll('.', '-')} projectName={projectName}
            documentLabel="내장공사" editable zoom={zoom} onZoom={setZoom}
            onPatch={patch} formats={sheet.formats} onFormat={styles => patch([], null, styles)}
            onUndo={() => travel(true)} onRedo={() => travel(false)} selectionTarget={selectionTarget} />
        </section>
        <div className="daily-sheet-status">
          <button type="button" onClick={() => setSheet(current => ({
            ...current, rows: [...current.rows, ...blankWorkerRows(100)],
          }))}>+ 100행</button>
          <span>빈 행 제외 · 공수는 계산값으로 저장</span>
          <div className="lw-selection-summary-host" ref={setSelectionTarget} />
          <input type="range" aria-label="시트 배율" value={zoom} min="30" max="200" step="5"
            onChange={event => setZoom(Number(event.target.value))} />
          <output>{zoom}%</output>
        </div>
      </div>
    </WorkbookViewProvider>, root)}
  </>;
}
