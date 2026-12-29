import { DAILY_FIRST_ROW, excelColumn } from './laborWorkbookLayout.js';

const fields = [
  ['job', '구분'], ['name', '성명'], ['process', '공정'], ['location', '위치'],
  ['workContent', '작업내용'], ['day', '주간 공수'], ['night', '야간 공수'], ['remark', '비고'],
];
const text = value => value == null ? '' : String(value);
const pairs = entries => (Array.isArray(entries) ? entries : []).filter(entry => Array.isArray(entry) && entry.length >= 2);
const lookup = entries => new Map(pairs(entries).map(([id, value]) => [text(id), value]));

function roster(state) {
  const remarks = lookup(state?.sheet?.remarks);
  const slots = lookup(state?.sheet?.positions);
  const people = new Map();
  const occurrences = new Map();
  let day = 0, night = 0;
  for (const [index, worker] of (state?.workers ?? []).entries()) {
    // The same name may occur more than once. Compare saved row IDs, never names.
    const id = text(worker.id ?? 'saved-' + index);
    const occurrence = occurrences.get(id) ?? 0;
    occurrences.set(id, occurrence + 1);
    const slot = slots.get(id);
    people.set(JSON.stringify([id, occurrence]), {
      ...worker, remark: remarks.get(id) ?? worker.remark ?? '',
      row: DAILY_FIRST_ROW + (Number.isInteger(slot) && slot >= 0 ? slot : index),
    });
    day += Number(worker.day) || 0;
    night += Number(worker.night) || 0;
  }
  return { people, day, night };
}

function workerSummary(row) {
  if (!row) return '';
  return [
    [...new Set([row.job, row.process].filter(Boolean))].join(' / '),
    [row.location, row.workContent].filter(Boolean).join(' · '),
    '주간 ' + row.day + ' · 야간 ' + row.night,
    row.remark && '비고 ' + row.remark,
  ].filter(Boolean).join('\n');
}

function sheetCells(sheet) {
  const cells = new Map();
  for (const [slot, remark] of pairs(sheet?.loose)) {
    if (Number.isInteger(slot) && slot >= 0) cells.set('I' + (DAILY_FIRST_ROW + slot), { value: remark });
  }
  for (const [key, entry] of Object.entries(sheet?.extras ?? {})) {
    let parts;
    try { parts = JSON.parse(key); } catch { continue; }
    if (!Array.isArray(parts)) continue;
    const [side, offset, col] = parts;
    if (!Number.isInteger(col) || col < 0 || col > 16383) continue;
    if (side === 'right' && typeof offset === 'string' && /^daily:\d+$/.test(offset)) {
      cells.set(excelColumn(fields.length + 1 + col) + offset.slice(6), entry);
    } else if (side === 'bottom' && Number.isInteger(offset)) {
      cells.set(excelColumn(col) + (DAILY_FIRST_ROW + Math.max(500, Number(sheet.length) || 0) + offset), entry);
    }
  }
  return cells;
}

function status(state) {
  if (!state) return '미작성';
  const closed = state.status === 'closed';
  if (!state.workers.length && state.todayTask === '작업없음') return closed ? '작업 없음 · 마감' : '작업 없음 · 마감 취소';
  return closed ? '마감' : '작성 중';
}

export function dailyHistoryDiff(before, after) {
  const from = roster(before), to = roster(after);
  const changes = [];
  const compare = (subject, field, oldValue, newValue) => {
    if (text(oldValue) !== text(newValue)) changes.push({ subject, field, before: text(oldValue), after: text(newValue) });
  };
  compare('출력일보', '상태', status(before), status(after));
  for (const [key, label] of [['todayTask', '금일 작업'], ['tomorrowTask', '명일 작업']]) {
    compare('출력일보', label, before?.[key], after?.[key]);
  }
  const oldTasks = before?.tasks ?? [], newTasks = after?.tasks ?? [];
  if (JSON.stringify(oldTasks) !== JSON.stringify(newTasks)) {
    const count = items => (items.length ?? 0) + '건';
    compare('출력일보', '작업 목록', count(oldTasks), count(newTasks) + ' (변경)');
  }

  // When a worker is removed, don't mark everyone below them as modified.
  const sameRows = from.people.size === to.people.size && [...from.people.keys()].every(id => to.people.has(id));
  for (const id of new Set([...from.people.keys(), ...to.people.keys()])) {
    const a = from.people.get(id), b = to.people.get(id);
    const person = b ?? a;
    const subject = (person.name || '성명 미등록') + ' · ' + person.row + '행';
    if (!a || !b) {
      compare(subject, b ? '인원 추가' : '인원 삭제', workerSummary(a), workerSummary(b));
      continue;
    }
    if (sameRows) compare(subject, '행 위치', a.row + '행', b.row + '행');
    for (const [key, label] of fields) compare(subject, label, a[key], b[key]);
    if (a.workerRef !== b.workerRef) {
      compare(subject, '근로자DB', a.workerRef ? '연결' : '미연결',
        b.workerRef ? (a.workerRef ? '다른 근로자로 변경' : '연결') : '미연결');
    }
  }
  const oldCells = sheetCells(before?.sheet), newCells = sheetCells(after?.sheet);
  for (const address of new Set([...oldCells.keys(), ...newCells.keys()])) {
    const a = oldCells.get(address), b = newCells.get(address);
    compare(address, /^I\d+$/.test(address) ? '비고' : '추가 셀', a?.value, b?.value);
    if (JSON.stringify(a?.format ?? {}) !== JSON.stringify(b?.format ?? {})) {
      changes.push({ subject: address, field: '서식', before: a?.format ? '기존 서식' : '기본', after: b?.format ? '변경 서식' : '기본' });
    }
  }
  return { changes, day: [from.day, to.day], night: [from.night, to.night] };
}

export const historyPageSize = 20;

// Keep full snapshots off the roster and out of the paginated history list.
export async function readDailyHistory(client, project, date, cursor, signal) {
  let query = client.from('daily_report_history')
    .select('id,changed_at,actor_name,actor_role,action,before_count,after_count')
    .eq('project_name', project).eq('date', date);
  if (cursor != null) query = query.lt('id', cursor);
  const { data, error } = await query.order('id', { ascending: false }).limit(historyPageSize + 1).abortSignal(signal);
  if (error || !Array.isArray(data)) throw Error('변경이력을 불러오지 못했습니다.');
  return { items: data.slice(0, historyPageSize), more: data.length > historyPageSize };
}

export async function readDailyHistoryDetail(client, project, date, id, signal) {
  const { data, error } = await client.from('daily_report_history').select('before_state,after_state')
    .eq('project_name', project).eq('date', date).eq('id', id).abortSignal(signal).maybeSingle();
  if (error || !data) throw Error('상세 내용을 불러오지 못했습니다.');
  return dailyHistoryDiff(data.before_state, data.after_state);
}
