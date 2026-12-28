import { readText } from './progressClaimTemplate.js';
import { parseClassification, claimAmount } from './progressClaimReview.js';

const compact = value => String(value ?? '').replace(/\s+/g, '').toLowerCase();
const parts = ['material', 'labor', 'expense'];
const periods = ['contract', 'previous', 'current', 'cumulative'];
const labels = ['계약', '전회', '금회', '누계'];
export const blocks = ['계약내역', '전회기성', '금회기성', '누계기성'];
export const defaults = [5, 14, 19, 24];
export const col = n => n > 26 ? col(Math.floor((n - 1) / 26)) + col((n - 1) % 26 + 1) : String.fromCharCode(64 + n);
export const range = (start, i) => col(start) + '~' + col(start + (i ? 4 : 8));
export const registrationKey = (user, site) => user && site
  ? 'erp.claim.format.v1.' + JSON.stringify([user,site]) : null;

function title(sheet) {
  const text = readText(sheet.getRow(1), 1);
  const round = Number(text.match(/(\d+)\s*\)?\s*(?:회차|차|회)/)?.[1]);
  const dates = [...text.matchAll(/(\d{4})[./-](\d{1,2})[./-]\d{1,2}/g)];
  const end = dates.at(-1);
  return { round, month: end ? end[1] + '-' + end[2].padStart(2,'0') : '' };
}

export function detectFormat(book) {
  const sheet = book.worksheets.find(s => compact(s.name).includes('기성내역서')) || book.worksheets[0];
  if (!sheet) throw Error('기성내역서 시트가 없습니다.');
  const cover = book.worksheets.find(s => compact(s.name).includes('갑지')) || sheet;
  const starts = labels.map((label,i) => {
    for (let c = 5; c <= Math.min(128, sheet.columnCount); c++) {
      if (compact(readText(sheet.getRow(3), c)).includes(label) &&
          compact(readText(sheet.getRow(5), c)) === '수량') return c;
    }
    return defaults[i];
  });
  return { sheet: sheet.name, cover: cover.name, starts };
}

function validateHeaders(sheet, starts) {
  const used = new Set();
  if (starts.length !== 4 || !['품명','규격','단위'].every((s,i) =>
    compact(readText(sheet.getRow(3),i+2)) === s)) throw Error('품명·규격·단위 머리글(B~D열)을 확인해 주세요.');
  const header = [];
  starts.forEach((start,i) => {
    const fields = i ? ['수량', '재료비', '노무비', '경비', '금액']
      : ['수량', '재료비', '노무비', '경비', '단가', '재료비', '노무비', '경비', '금액'];
    if (!Number.isInteger(start) || start < 5 || start > 128 ||
        !compact(readText(sheet.getRow(3),start)).includes(labels[i])) {
      throw Error(blocks[i] + ' 시작 열이 원본 머리글과 다릅니다.');
    }
    fields.forEach((f,j) => {
      const c = start+j;
      if (used.has(c) || compact(readText(sheet.getRow(5),c)) !== f) {
        throw Error(blocks[i] + ' ' + col(c) + '열의 ' + f + ' 머리글을 확인해 주세요.');
      }
      used.add(c);
      header.push([3,4,5].map(r => compact(readText(sheet.getRow(r),c))));
    });
  });
  return JSON.stringify(header);
}

function readItem(row, starts) {
  const errors = [];
  function number(c) {
    const cell = row.getCell(c);
    const v = readText(row,c);
    if (cell.type === 10 || cell.model.result?.error ||
        (cell.type === 6 && (cell.model.result == null || !v))) {
      errors.push(col(c) + '열 수식 결과 확인');
      return 0;
    }
    if (!v || v === '-') return 0;
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v)) {
      errors.push(col(c) + '열 숫자 확인');
      return 0;
    }
    return Number(v.replaceAll(',',''));
  }
  const classification = readText(row,1);
  const name = readText(row,2);
  const { housingType, workZone } = parseClassification(classification);
  const item = {
    source_row_no: row.number, classification, housing_type: housingType,
    work_zone: workZone || classification.match(/(\d+공구)/)?.[1] || '',
    item_name: name, base_item_name: name.replace(/<확장>/g, '').trim(),
    option_type: name.includes('<확장>') ? '확장' : '기본',
    specification: readText(row,3), unit: readText(row,4), process_type: '',
    validation_errors: errors,
  };
  if (!classification || !name || !item.unit) errors.push('구분·품명·단위 누락');
  parts.forEach((p,j) => { item[p+'_unit_price'] = number(starts[0]+1+j); });
  periods.forEach((p,i) => {
    item[p+'_quantity'] = number(starts[i]);
    const amounts = starts[i] + (i ? 1 : 5);
    parts.forEach((cost,j) => { item[p+'_'+cost+'_amount'] = number(amounts+j); });
    if (Math.abs(claimAmount(item,p) - number(amounts+3)) > 0.00001) errors.push(labels[i]+' 합계 불일치');
  });
  item.cumulative_rate = item.contract_quantity ? item.cumulative_quantity / item.contract_quantity : 0;
  if (Math.abs(item.previous_quantity + item.current_quantity - item.cumulative_quantity) > 0.00001 ||
      parts.some(p => Math.abs(item['previous_'+p+'_amount'] + item['current_'+p+'_amount']
        - item['cumulative_'+p+'_amount']) > 0.00001)) errors.push('전회 + 금회 ≠ 누계');
  return item;
}

// Keep the original zone. The editor's shortened household label alone is not a unique identity.
export const identity = item => [item.classification, item.item_name, item.specification, item.unit]
  .map(compact).join('|');
const key = item => JSON.stringify([identity(item), Number(item.contract_quantity)]);
const contract = item => [...parts.map(p => Number(item[p+'_unit_price'])),
  ...parts.map(p => Number(item['contract_'+p+'_amount']))];
const carry = (item,p) => [Number(item[p+'_quantity']), ...parts.map(cost => Number(item[p+'_'+cost+'_amount']))];
const sum = values => values.slice(1).reduce((a,b) => a+b,0);
const totals = items => periods.map(p => items.reduce((s,item) => s+claimAmount(item,p),0));

export function readContractorClaim(book, format = detectFormat(book), registered) {
  const sheet = book.getWorksheet(format.sheet);
  const cover = book.getWorksheet(format.cover);
  if (!sheet || !cover) throw Error('등록한 갑지 또는 내역서 시트를 찾을 수 없습니다.');
  const { round, month } = title(cover);
  const detailRound = title(sheet).round;
  if (!round) throw Error('갑지 A1에서 기성 회차를 확인할 수 없습니다.');
  const project = readText(sheet.getRow(2),2).replace(/^현장명\s*[:：]\s*/, '').trim();
  if (!project || (registered && compact(project) !== compact(registered.project))) {
    throw Error('등록한 현장과 원본의 현장명(B2)이 일치하지 않습니다.');
  }
  const header = validateHeaders(sheet,format.starts);
  if (registered && header !== registered.header) throw Error('등록한 양식의 머리글이 변경됐습니다. 열 연결을 확인해 주세요.');
  if (registered && round <= registered.round) throw Error('등록한 회차보다 이후의 청구서를 선택해 주세요.');
  let started = false, ended = false;
  const items = [], counts = new Map();
  sheet.eachRow(row => {
    if (ended) return;
    const label = compact(readText(row,2));
    if (!started) { started = label === '[직접공사비]'; return; }
    if (label === '공사비합계') { ended = true; return; }
    const classification = compact(readText(row,1));
    if (classification === '간접비' || (!classification && !readText(row,4))) return;
    const item = readItem(row,format.starts);
    const id = identity(item);
    counts.set(id,(counts.get(id)||0)+1);
    item.source_key = id+'#'+counts.get(id);
    item.sort_order = items.length+1;
    items.push(item);
  });
  if (!started || !ended || !items.length) throw Error('[직접공사비]와 공사비 합계 사이에 있는 상세 품목을 확인해 주세요.');
  return { format, header, round, month, detailRound, project, items, totals: totals(items) };
}

function index(items, getKey) {
  const map = new Map();
  for (const item of items) {
    const id = getKey(item);
    map.set(id, map.has(id) ? null : item);
  }
  return map;
}

export function makeRegistration(claim) {
  const { format, header, round, month, project, items } = claim;
  if (items.some(i => i.validation_errors.length)) throw Error('원본 오류를 먼저 확인해 주세요.');
  if ([...index(items,key).values()].includes(null)) throw Error('계약수량까지 동일한 중복 품목이 있습니다.');
  return { format, header, round, month, project, totals: claim.totals,
    rows: items.map(item => ({ id:key(item), source:item.source_key, row:item.source_row_no,
      contract:contract(item), end:carry(item,'cumulative') })) };
}

export function auditClaim(registered, claim, previous = []) {
  const next = index(claim.items,key);
  const registeredRows = index(registered.rows,r => r.id);
  const prior = index(previous,key);
  const adjacent = registered.round + 1 === claim.round;
  const missing = registered.rows.filter(r => !next.has(r.id));
  const rows = claim.items.map(item => {
    const id = key(item);
    const ref = registeredRows.get(id);
    const saved = prior.get(id);
    const errors = [...item.validation_errors];
    const linked = Boolean(ref && next.get(id));
    if (!linked) errors.push(next.get(id) ? '신규·규격 또는 수량 변경' : '중복 품목');
    if (linked && contract(item).some((v,j) => v !== ref.contract[j])) errors.push('계약 단가·금액 변경');
    const before = carry(item,'previous');
    const changes = values => values.some((v,i) => !Number.isFinite(v) || Math.abs(v-before[i]) > 0.00001);
    const original = adjacent && linked ? ref.end : null;
    const savedEnd = saved && carry(saved,'cumulative');
    if (previous.length && !saved) errors.push('전 회차 저장 품목 불명');
    if (savedEnd && changes(savedEnd)) errors.push('저장 누계 불일치');
    if (!savedEnd && !original) errors.push('직전 회차 자료 필요');
    const different = Boolean(original && changes(original));
    return { item, ref, saved, linked, errors, different,
      delta: original ? sum(before)-sum(original) : null,
      savedDelta: savedEnd ? sum(before)-sum(savedEnd) : null };
  });
  const delta = adjacent ? claim.totals[1] - registered.totals[3] : null;
  const savedTotals = previous.length ? totals(previous) : null;
  const savedDelta = savedTotals ? claim.totals[1] - savedTotals[3] : null;
  const matched = rows.filter(r => r.linked).length;
  const differences = rows.filter(r => r.different).length;
  const blocked = missing.length > 0 || (previous.length > 0 && previous.length !== rows.length)
    || rows.some(r => r.errors.length || (r.different && !r.saved));
  return { rows, missing, matched, differences, blocked, delta, savedTotals, savedDelta };
}
