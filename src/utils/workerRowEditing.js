import { normalizeDailyReportJob } from './dailyReportCalendar.js';
import { defaultWorkerProcess, isDailyReportJob } from './dailyReportSuggestions.js';

// A copied row is a new entry. Keep any historical assignment in C, but
// leave an unknown category for the author to choose instead of guessing.
const copiedJob = job => isDailyReportJob(job) ? job : '';

export function editableWorkers(workers, copying = false) {
  const ids = new Set();
  return workers.map((worker, index) => {
    let id = worker?.id ?? `saved-${index}`;
    if (copying || ids.has(id)) id = crypto.randomUUID();
    ids.add(id);
    const job = normalizeDailyReportJob(worker?.job);
    return {
      ...worker, id, job: copying ? copiedJob(job) : job, name: worker?.name ?? '',
      process: worker?.process || worker?.job || '', location: worker?.location ?? '',
      workContent: worker?.workContent ?? worker?.work_content ?? '',
      day: worker?.day ?? 1, night: worker?.night ?? 0,
    };
  });
}

// Preserve historical C values even when they match a category that is
// no longer auto-filled. A manual choice may also match a current default.
export function hasChosenProcess(row) {
  return !!String(row.process ?? '').trim() && (row.manualProcess === true || row.process !== defaultWorkerProcess(row.job));
}

function setTrade(row, job, process, manual) {
  const next = { ...row, job, process };
  if (manual && process && job === process) next.manualProcess = true;
  else delete next.manualProcess;
  return next;
}

export function changeWorkerField(row, field, value) {
  if (field === 'process') return setTrade(row, row.job, value, true);
  if (field === 'job') {
    const manual = hasChosenProcess(row);
    return setTrade(row, value, manual ? row.process : defaultWorkerProcess(value), manual);
  }
  if (row[field] === value) return row;
  if (field === 'name' && row.workbookWorkerId) {
    const changed = { ...row, name: value };
    delete changed.workbookWorkerId;
    return changed;
  }
  if (field === 'workContent' && Object.hasOwn(row, 'work_content')) {
    return { ...row, workContent: value, work_content: value };
  }
  return { ...row, [field]: value };
}

export function prepareWorkersForSave(rows) {
  return rows.map(row => {
    const job = normalizeDailyReportJob(row.job);
    const current = job === row.job ? row : changeWorkerField(row, 'job', job);
    const worker = { ...current, process: String(current.process ?? '').trim(),
      day: current.day === '' ? '' : Number(current.day), night: Number(current.night) };
    if (Object.hasOwn(worker, 'work_content')) worker.work_content = worker.workContent;
    return worker;
  });
}

export function nextWorkerCell(row, column, key, shift, count, width = 7) {
  let r = row;
  let c = column;
  if (key === 'Tab') {
    c += shift ? -1 : 1;
    if (c >= width) { c = 0; r++; }
    if (c < 0) { c = width - 1; r--; }
  } else if (key === 'ArrowUp' || (key === 'Enter' && shift)) r--;
  else if (key === 'ArrowDown' || key === 'Enter') r++;
  else if (key === 'ArrowLeft') c--;
  else if (key === 'ArrowRight') c++;
  else return null;
  return r < 0 || r >= count || c < 0 || c >= width ? null : [r, c];
}

export function duplicateWorkerRows(rows, selectedIds, makeId = () => crypto.randomUUID()) {
  const selected = new Set(selectedIds);
  return rows.filter(row => selected.has(row.id)).map(row => ({
    ...row, job: copiedJob(row.job), id: makeId(), sequence: null,
  }));
}

export function applyWorkerBulkEdit(rows, selectedIds, values) {
  const selected = new Set(selectedIds);
  const patch = Object.fromEntries(['process', 'location', 'workContent']
    .filter(field => Object.hasOwn(values, field))
    .map(field => [field, String(values[field] ?? '').trim()]));
  return rows.map(row => selected.has(row.id)
    ? Object.entries(patch).reduce((current, [field, value]) => changeWorkerField(current, field, value), row)
    : row);
}
