import { lazy, memo, Suspense, useCallback, useRef, useState } from 'react';
import {
  Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import KeyboardOutlined from '@mui/icons-material/KeyboardOutlined';
import KoreanDatePicker from './KoreanDatePicker.jsx';
import WorkerBulkEditor from './WorkerBulkEditor.jsx';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { formatYYMMDD } from '../utils/dailyReportCalendar.js';
import {
  dailyWorkerHints, isDailyReportJob, matchesDailyChoice, processChoices, workerAutocompleteCommitValue,
} from '../utils/dailyReportSuggestions.js';
import { reportIdentity } from '../utils/workforceAttendance.js';
import {
  applyWorkerBulkEdit, changeWorkerField, duplicateWorkerRows, editableWorkers, nextWorkerCell,
} from '../utils/workerRowEditing.js';

const DailyWorkerWorksheet = lazy(() => import('./DailyWorkerWorksheet.jsx'));
const columns = [
  ['job', '구분'], ['name', '성명'], ['process', '공정'], ['location', '위치'],
  ['workContent', '작업내용'], ['day', '주간'], ['night', '야간'], ['remark', '비고'],
];

function previousDate(date) {
  const previous = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  return '20' + formatYYMMDD(previous).replaceAll('.', '-');
}

function focusCell(root, row, column) {
  const input = root?.querySelector(`[data-worker-row="${row}"][data-worker-column="${column}"]`);
  if (!input) return;
  input.focus({ preventScroll: true });
  input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  input.select();
}

// Only rerender the edited row, even when a full crew is registered.
const WorkerRow = memo(function WorkerRow({ row, index, options, selected, onSelect, onChange, directory, projectName }) {
  // A search fragment (including Korean IME composition) must not change A or its linked C.
  const [jobQuery, setJobQuery] = useState(null);
  const identity = reportIdentity(directory, projectName, row);
  const processes = processChoices(row.job, options);
  return (
    <tr data-checked={selected}>
      <td><input type="checkbox" aria-label={`${index + 1}행 선택`} checked={selected}
        onChange={() => onSelect(row.id)} /></td>
      <td>{index + 1}</td>
      {columns.map(([field, label], col) => {
        const update = value => onChange(index, field, value);
        const attrs = {
          'aria-label': `${index + 1}행 ${label}`,
          'data-worker-grid-input': 'true', 'data-worker-row': index, 'data-worker-column': col,
          className: 'daily-cell', autoComplete: 'off', title: String(row[field] ?? ''),
          placeholder: dailyWorkerHints[field],
        };
        return (
          <td key={field} data-worker-hint={!row[field] ? dailyWorkerHints[field] : undefined}>
            {options[field] ? (
              <Autocomplete freeSolo={field === 'process'} disableClearable openOnFocus size="small"
                noOptionsText="회사 구분 목록에 없습니다."
                options={field === 'process' ? processes.values : options[field]}
                groupBy={field === 'process' ? name => processes.suggested.has(name) ? '추천 공정' : '전체 공정' : undefined}
                filterOptions={(values, { inputValue }) => values.includes(inputValue)
                  ? values : values.filter(name => matchesDailyChoice(name, inputValue))}
                slotProps={{ popper: { className: 'daily-options' } }}
                value={field === 'job' && jobQuery !== null ? null : row[field] || null}
                inputValue={field === 'job' ? jobQuery ?? row.job : row[field]}
                onInputChange={(_, value, reason) => {
                  if (reason !== 'input') return;
                  if (field === 'job') setJobQuery(value);
                  else update(value);
                }}
                onChange={(_, value) => {
                  if (field === 'job') setJobQuery(null);
                  update(value ?? '');
                }}
                onClose={(_, reason) => {
                  if (field === 'job' && reason === 'escape') setJobQuery(null);
                }}
                onBlurCapture={field === 'job' ? event => {
                  if (jobQuery !== null && !event.target.getAttribute('aria-activedescendant')) update(jobQuery);
                  setJobQuery(null);
                } : undefined}
                renderInput={({ slotProps }) => (
                  <div ref={slotProps.input.ref}>
                    <input {...slotProps.htmlInput} {...attrs} />
                  </div>
                )}
              />
            ) : (
              <input {...attrs} value={row[field] ?? ''} onChange={event => update(event.target.value)}
                {...(field === 'day' || field === 'night' ? { type: 'number', min: 0, step: 0.5 } : {})} />
            )}
            {field === 'name' && identity.needsChoice && (
              <select className="daily-identity" aria-label={`${index + 1}행 근로자DB 동명이인 선택`}
                value={identity.ref || ''} required
                onChange={event => onChange(index, 'workbookWorkerId', event.target.value)}>
                <option value="">동명이인 선택</option>
                {identity.choices.map(v => <option key={v.ref} value={v.ref}>
                  {v.job || '직종 미지정'} · DB {v.db_no}
                </option>)}
              </select>
            )}
          </td>
        );
      })}
    </tr>
  );
});

export default function DailyWorkerGrid({
  workers, updateWorkers, reportDate, savedData, options, renderHeader, directory, projectName, save,
  excel, openExcel, closed, zoom, setZoom, setFitZoom, attendance, sheetNotes, setNoteDraft,
}) {
  const toast = useDashboardToast();
  const root = useRef(null);
  const [fetchDate, setFetchDate] = useState(() => previousDate(reportDate));
  const [incoming, setIncoming] = useState(null);
  const [selected, setSelected] = useState([]);
  const [bulk, setBulk] = useState(false);
  const [sheetRevision, setSheetRevision] = useState(0);
  const count = workers.length;

  const select = useCallback(id => {
    setSelected(prev => prev.includes(id) ? prev.filter(key => key !== id) : [...prev, id]);
  }, []);
  const edit = useCallback((index, field, value) => {
    if (field === 'job') {
      value = value.trim();
      if (value && !isDailyReportJob(value)) {
        toast((index + 1) + '행의 구분이 목록에 없습니다. 회사에서 제공한 구분을 선택해 주세요.', 'warning');
        return;
      }
    }
    updateWorkers(previous => {
      if (field === 'job' && previous[index].job === value) return previous;
      const next = changeWorkerField(previous[index], field, value);
      if (next === previous[index]) return previous;
      const rows = previous.slice();
      rows[index] = next;
      return rows;
    });
  }, [updateWorkers, toast]);

  function move(event) {
    const input = event.target;
    if (!input.dataset.workerGridInput || event.nativeEvent.isComposing ||
        event.nativeEvent.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.code === 'NumpadEnter' ? 'Enter' : event.key;
    const open = input.getAttribute('aria-expanded') === 'true';
    // An expanded autocomplete owns its arrows and Enter. Tab accepts the highlighted option.
    const job = input.dataset.workerColumn === '0';
    const acceptTypedJob = job && key === 'Enter' && !input.getAttribute('aria-activedescendant');
    if (open && key !== 'Tab' && !acceptTypedJob) return;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (event.shiftKey) return;
      const { selectionStart: start, selectionEnd: end, value } = input;
      const full = start === 0 && end === value.length;
      if (start !== null && !full && (start !== end || start !== (key === 'ArrowLeft' ? 0 : value.length))) return;
    }
    const row = Number(input.dataset.workerRow);
    const col = Number(input.dataset.workerColumn);
    const target = nextWorkerCell(row, col, key, event.shiftKey, count, columns.length);
    if (open && key === 'Tab' && (!job || input.getAttribute('aria-activedescendant'))) {
      edit(row, columns[col][0], workerAutocompleteCommitValue(input));
    }
    if (!target && !['ArrowUp', 'ArrowDown', 'Enter'].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (target) focusCell(root.current, ...target);
    else if (acceptTypedJob) input.blur();
  }

  function add() {
    const row = { id: crypto.randomUUID(), job: '', name: '', process: '', location: '', workContent: '', day: 1, night: 0 };
    updateWorkers(rows => [...rows, row]);
    setBulk(false);
    requestAnimationFrame(() => focusCell(root.current, count, 0));
  }

  function reviewCopies(rows) {
    const missing = rows.filter(row => !row.job).length;
    if (missing) toast(`복사한 명단 중 ${missing}명의 구분이 비어 있습니다. 회사 구분 목록에서 선택해 주세요.`, 'warning');
    return rows;
  }

  function duplicate() {
    const copies = reviewCopies(duplicateWorkerRows(workers, selected));
    updateWorkers(rows => [...rows, ...copies]);
    setSelected(copies.map(row => row.id));
    setBulk(false);
    requestAnimationFrame(() => focusCell(root.current, count, 1));
  }

  function replace(rows) {
    updateWorkers(() => rows);
    setSheetRevision(value => value + 1);
    setBulk(false);
    setSelected([]);
    setIncoming(null);
  }

  function fetchWorkers() {
    const source = savedData[fetchDate.slice(2).replaceAll('-', '.')]?.workers;
    if (!source?.length) return toast('선택한 날에 등록된 근로자가 없습니다.', 'warning');
    const imported = editableWorkers(source, true);
    if (count) setIncoming(imported);
    else replace(reviewCopies(imported));
  }

  return (
    <>
      {renderHeader(!closed && (
        <div className="daily-import">
          <KoreanDatePicker size="small" value={fetchDate} onChange={setFetchDate}
            ariaLabel="불러올 근로자 날짜" sx={{ width: 124 }} inputSx={{ py: 0.5, fontSize: 13 }} />
          <Button variant="outlined" size="small" onClick={fetchWorkers}>명단 가져오기</Button>
        </div>
      ))}
      {!excel && (
        <div className="daily-tools">
          {count > 0 && <Button variant="outlined" size="small" onClick={openExcel}>엑셀 작성</Button>}
          <Button size="small" variant="outlined" startIcon={<AddOutlined />} onClick={add}>근로자 추가</Button>
          {count > 0 && <>
          {selected.length > 0 && <strong>{selected.length}명 선택</strong>}
          <Button variant="outlined" size="small" disabled={!selected.length} onClick={duplicate}>선택 행 복사</Button>
          <Button variant={bulk && selected.length ? 'contained' : 'outlined'} size="small"
            disabled={!selected.length} onClick={() => setBulk(!bulk)}>일괄 수정</Button>
          <Button variant="outlined" size="small" color="error" disabled={!selected.length}
            onClick={() => replace(workers.filter(row => !selected.includes(row.id)))}>삭제</Button>
          <Tooltip arrow title={<>
            Tab과 Shift+Tab은 좌우로, ↑↓와 Enter는 같은 열에서 이동합니다.<br />
            구분·공정 목록이 열리면 ↑↓로 항목을 선택하고 Tab으로 확정합니다.
          </>}>
            <IconButton aria-label="입력 단축키" size="small"><KeyboardOutlined fontSize="small" /></IconButton>
          </Tooltip>
          </>}
        </div>
      )}
      {!excel && bulk && selected.length > 0 && <WorkerBulkEditor count={selected.length} processOptions={options.process}
        onClose={() => setBulk(false)} onApply={values => {
          updateWorkers(prev => applyWorkerBulkEdit(prev, selected, values));
          setBulk(false);
        }} />}
      {excel ? (
        <Suspense fallback={<div className="daily-empty" role="status">엑셀 편집기를 여는 중입니다.</div>}>
          <DailyWorkerWorksheet key={sheetRevision}
            {...{ workers, updateWorkers, reportDate, projectName, options, directory, save, closed, zoom, setZoom, setFitZoom, attendance, sheetNotes, setNoteDraft }} />
        </Suspense>
      ) : !count ? (
        <div className="daily-empty">
          <button type="button" className="daily-empty-add" aria-label="엑셀로 근로자 추가" title="엑셀 작성" onClick={openExcel}>
            <AddOutlined />
          </button>
          <span>등록된 근로자가 없습니다.</span>
        </div>
      ) : (
        <div className="daily-grid" ref={root} onKeyDownCapture={move}>
          <table aria-label="근로자 명단 입력">
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="근로자 전체 선택" checked={selected.length === count}
                  ref={node => { if (node) node.indeterminate = selected.length > 0 && selected.length < count; }}
                  onChange={event => setSelected(event.target.checked ? workers.map(row => row.id) : [])} /></th>
                <th>No.</th>
                {columns.map(([field, title]) => <th key={field}>{title}</th>)}
              </tr>
            </thead>
            <tbody>
              {workers.map((row, i) => <WorkerRow key={row.id} index={i} row={row} selected={selected.includes(row.id)}
                directory={directory} projectName={projectName} options={options} onSelect={select} onChange={edit} />)}
            </tbody>
          </table>
        </div>
      )}
      {incoming && (
        <Dialog className="erp-dialog daily-confirm" open fullWidth maxWidth="xs"
          onClose={() => setIncoming(null)} aria-labelledby="daily-import-title">
          <DialogTitle id="daily-import-title">근로자 명단 가져오기</DialogTitle>
          <DialogContent>
            <strong>{fetchDate} · {incoming.length}명</strong>
            <p>현재 명단 {count}명에 추가하거나 가져온 명단으로 교체할 수 있습니다.</p>
          </DialogContent>
          <DialogActions>
            <Button variant="outlined" onClick={() => setIncoming(null)}>취소</Button>
            <Button variant="outlined" onClick={() => replace(reviewCopies(incoming))}>명단 교체</Button>
            <Button variant="contained" onClick={() => replace([...workers, ...reviewCopies(incoming)])}>기존 명단에 추가</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
