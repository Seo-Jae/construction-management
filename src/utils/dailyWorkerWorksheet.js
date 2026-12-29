import { changeWorkerField, hasChosenProcess } from './workerRowEditing.js';
import { dailyWorkerHints, isDailyReportJob } from './dailyReportSuggestions.js';
import { completeFormula, evaluateExpression } from './workbookExpression.js';
import { DAILY_FIRST_ROW } from './laborWorkbookLayout.js';

const shifts = ['day', 'night'];
const textFields = ['job', 'name', 'process', 'location', 'workContent'];
const fields = [...textFields, ...shifts, 'remark'];
const filled = value => String(value ?? '').trim() !== '';
const hasData = row => fields.some(key => key !== 'remark' && filled(row[key]));

export const dailyWorkerColumns = [
  ['_number', 'No.', 56],
  ['job', '구분', 130], ['name', '성명', 126], ['process', '공정', 146],
  ['location', '위치', 185], ['workContent', '작업내용', 400],
  ['day', '주간', 86], ['night', '야간', 86], ['remark', '비고', 165],
].map(([key, label, width]) => ({
  key, label, width, readonly: key === '_number', numeric: shifts.includes(key), placeholder: dailyWorkerHints[key],
  defaultFormat: { align: ['workContent', 'remark'].includes(key) ? 'left' : 'center', shrink: true,
    ...(shifts.includes(key) && { fill: '#fff5cf' }) },
  // Validate the complete change set before publishing a paste or fill.
  convertInput: value => String(value ?? ''),
}));

export function numberedWorkerRows(rows) {
  return rows.map((row, index) => ({ ...row, _number: index + 1 }));
}

export function blankWorkerRows(count) {
  return Array.from({ length: count }, () => ({ id: crypto.randomUUID() }));
}

// The report stores ordinary worker records. Keep cell addresses and formulas local to this editor.
export function worksheetWorkers(rows) {
  return rows.filter(hasData).map(row => {
    const worker = { ...row };
    delete worker._formulas;
    delete worker._number;
    for (const key of textFields) worker[key] ??= '';
    return worker;
  });
}

function shiftInput(input) {
  const text = String(input).trim();
  if (!text) return '';
  if (text.startsWith('=')) return completeFormula(text);
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) throw Error('주간·야간 공수는 0 이상의 숫자로 입력해 주세요.');
  return value;
}

export function patchWorkerSheet(rows, changes, source) {
  const edits = new Map();
  for (const { id, key, value } of changes) {
    if (key === '_number') continue;
    if (!fields.includes(key)) throw Error('출력일보 입력 항목을 확인해 주세요.');
    if (!edits.has(id)) edits.set(id, {});
    edits.get(id)[key] = shifts.includes(key) ? shiftInput(value) : String(value ?? '');
  }
  const next = rows.map((row, index) => {
    const edit = edits.get(row.id);
    if (!edit) return row;
    if (Object.hasOwn(edit, 'job')) {
      edit.job = edit.job.trim();
      if (edit.job && !isDailyReportJob(edit.job)) {
        const action = source === 'paste' ? '붙여넣기를 취소했습니다. ' : '';
        throw Error(action + 'B' + (DAILY_FIRST_ROW + index) + '의 구분이 목록에 없습니다. 회사에서 제공한 구분을 선택해 주세요.');
      }
    }
    const existing = hasData(row);
    const remark = edit.remark ?? row.remark;
    const memoOnly = () => filled(remark) ? { id: row.id, remark } : { id: row.id };
    if (!existing && !hasData(edit)) return remark === row.remark ? row : memoOnly();
    let result = existing ? row : { id: row.id, day: 1, night: 0 };
    if (remark !== undefined) result = { ...result, remark };
    // A roster paste may include an empty/default process column. Never let
    // that overwrite a worker's assignment. Direct D-only pastes still edit D.
    const rosterPaste = source === 'paste' && ('job' in edit || 'name' in edit);
    const keepProcess = rosterPaste && (hasChosenProcess(row) || (edits.size > 1 && filled(row.process)));
    for (const key of textFields) {
      if (key === 'process' && rosterPaste && (keepProcess || !filled(edit.process))) continue;
      if (Object.hasOwn(edit, key)) result = changeWorkerField(result, key, edit[key]);
    }
    if (keepProcess && result.process !== row.process) {
      result = changeWorkerField(result, 'process', row.process);
    } else if (rosterPaste && !filled(result.process) && filled(result.job)) {
      result = changeWorkerField(result, 'job', result.job);
    }
    // Clearing the last detail removes the worker, including shifts, references
    // and identity. A shift-only edit on a blank row still supports formulas.
    if (textFields.some(key => Object.hasOwn(edit, key)) &&
        !textFields.some(key => filled(result[key])) &&
        !shifts.some(key => filled(edit[key]))) return memoOnly();
    const formulas = { ...row._formulas };
    for (const key of shifts) {
      if (!Object.hasOwn(edit, key)) continue;
      const value = edit[key];
      if (typeof value === 'string' && value.startsWith('=')) formulas[key] = value;
      else {
        delete formulas[key];
        result = { ...result, [key]: !existing && value === '' ? result[key] : value };
      }
    }
    if (Object.keys(formulas).length) return { ...result, _formulas: formulas };
    if (!hasData(result)) return memoOnly();
    if (!row._formulas) return result;
    result = { ...result };
    delete result._formulas;
    return result;
  });
  const pending = new Set(), done = new Set();
  function resolve(index, key) {
    const row = next[index];
    if (!row || !key) throw Error('출력일보의 셀 주소를 확인해 주세요.');
    const expression = row._formulas?.[key];
    const cell = index + ':' + key;
    if (!expression || done.has(cell)) return row[key] ?? '';
    if (pending.has(cell)) throw Error('공수 수식이 순환 참조합니다.');
    pending.add(cell);
    const value = evaluateExpression(expression, (address, sheet) => {
      const match = /^([A-I])(\d+)$/.exec(address.replaceAll('$', '').toUpperCase());
      if (!match || sheet) throw Error('같은 출력일보의 A~I열을 참조해 주세요.');
      const target = Number(match[2]) - DAILY_FIRST_ROW;
      if (match[1] === 'A' && next[target]) return target + 1;
      return resolve(target, dailyWorkerColumns[match[1].charCodeAt(0) - 65].key);
    }, { scalar: true });
    if (!Number.isFinite(value) || value < 0) throw Error('주간·야간 공수 계산 결과를 확인해 주세요.');
    next[index] = { ...next[index], [key]: value };
    pending.delete(cell);
    done.add(cell);
    return value;
  }
  next.forEach((row, index) => {
    if (row._formulas) for (const key of shifts) resolve(index, key);
  });
  return next;
}
