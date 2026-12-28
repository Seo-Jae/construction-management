import { claimAmount, parseClaimQuantity, previousAmountForKeys, updateClaimQuantity } from './progressClaimReview.js';
import { evaluateExpression } from './workbookExpression.js';
import { CLAIM_FIRST_ROW, excelColumn } from './laborWorkbookLayout.js';

const column = (key, label, width, numeric = false, format = {}) => ({
  key, label, width, numeric, readonly: true, defaultFormat: { shrink: true, ...format },
});
const amount = (key, label) => column(key, label, 124, true, { numberFormat: 'comma' });
export const claimColumns = [
  column('item_name', '품명', 180),
  column('specification', '규격', 245), column('unit', '단위', 48),
  column('contract_quantity', '계약 수량', 95, true),
  column('material_unit_price', '재료비 단가', 90, true), amount('contract_material_amount', '재료비 금액'),
  column('labor_unit_price', '노무비 단가', 90, true), amount('contract_labor_amount', '노무비 금액'),
  column('expense_unit_price', '경비 단가', 90, true), amount('contract_expense_amount', '경비 금액'),
  column('contractUnitPrice', '합계 단가', 95, true, { bold: true }),
  column('contract', '합계 금액', 130, true, { numberFormat: 'comma', bold: true }),
  column('previous_quantity', '전회 누계 수량', 95, true), amount('previous', '전회 누계 금액'),
  { ...column('current_quantity', '금회 수량', 100, true, { fill: '#fff4cc', color: '#124c88', bold: true }),
    readonly: false, convertInput(value, link) {
      if (link) throw Error('금회 수량은 값이나 계산식으로 붙여넣어 주세요.');
      return value;
    } },
  amount('current', '금회 금액'), column('cumulative_quantity', '누계 수량', 95, true),
  amount('cumulative', '누계 금액'), column('remainingQuantity', '잔여 수량', 95, true),
  amount('remaining', '잔여 금액'), column('cumulative_rate', '진행률', 86, true, { numberFormat: 'percent', decimals: 2 }),
  column('processLabel', '공정 연결', 154, false, { color: '#145997', underline: true }),
  column('option_type', '옵션', 80), amount('lastAmount', '전회 금액'), amount('delta', '증감액'),
  amount('current_material_amount', '금회 재료비'),
  amount('current_labor_amount', '금회 노무비'), amount('current_expense_amount', '금회 경비'),
  column('validation', '검산', 180),
];

const fieldsByLetter = new Map(claimColumns.map((field, index) => [excelColumn(index), field.key]));
export const claimQuantityColumn = excelColumn(claimColumns.findIndex(field => field.key === 'current_quantity'));
export const claimProcessColumn = excelColumn(claimColumns.findIndex(field => field.key === 'processLabel'));
const dependsOnQuantity = new Set(['current', 'cumulative_quantity', 'cumulative', 'remainingQuantity', 'remaining',
  'cumulative_rate', 'delta', 'current_material_amount', 'current_labor_amount', 'current_expense_amount']);

export function claimSheetRows(items, comparison, processLabel) {
  return items.map(item => {
    const lastAmount = previousAmountForKeys(comparison, item.group_source_keys || [item.source_key]);
    const contract = claimAmount(item, 'contract'), cumulative = claimAmount(item, 'cumulative');
    const current = claimAmount(item, 'current');
    const prices = [item.material_unit_price, item.labor_unit_price, item.expense_unit_price];
    const contractUnitPrice = prices.includes('혼합') ? '혼합' : prices.reduce((sum, price) => sum + (Number(price) || 0), 0);
    return {
      ...item, id: item.source_key, original: item, contractUnitPrice, contract, cumulative, current,
      previous: claimAmount(item, 'previous'), lastAmount, delta: lastAmount == null ? null : current - lastAmount,
      remaining: contract - cumulative, remainingQuantity: item.contract_quantity - item.cumulative_quantity,
      processLabel: item.group_process_mixed ? '공정 혼합' : processLabel(item.process_type) || '공정 선택',
      validation: item.validation_errors?.join(', ') || '',
    };
  });
}

// Expressions are evaluated against the displayed sheet. Persist only the resulting quantity.
export function applyClaimSheetChanges(items, rows, changes) {
  const positions = new Map(rows.map((row, index) => [row.id, index]));
  const edits = new Map();
  for (const change of changes) {
    if (change.key !== 'current_quantity' || !positions.has(change.id)) throw Error('금회 수량만 수정할 수 있습니다.');
    edits.set(change.id, change.value);
  }
  const updates = new Map(), pending = new Set();
  function resolveQuantity(id) {
    if (updates.has(id)) return updates.get(id).current_quantity;
    if (pending.has(id)) throw Error('순환 참조입니다.');
    pending.add(id);
    const index = positions.get(id), item = rows[index].original;
    try {
      let value = edits.get(id);
      if (String(value).trim().startsWith('=')) {
        value = evaluateExpression(String(value).trim(), (address, sheet) => {
          const ref = /^([A-Z]+)(\d+)$/.exec(address.replaceAll('$', '').toUpperCase());
          const row = ref && rows[Number(ref[2]) - CLAIM_FIRST_ROW];
          const key = ref && fieldsByLetter.get(ref[1]);
          if (!row || !key || sheet) throw Error('셀 주소를 확인해 주세요.');
          if (edits.has(row.id)) {
            if (key === 'current_quantity') return resolveQuantity(row.id);
            if (dependsOnQuantity.has(key)) throw Error('편집 중인 행의 계산 결과는 참조할 수 없습니다.');
          }
          return row[key];
        }, { scalar: true });
        if (Number.isFinite(value)) value = Number(value.toFixed(4));
      }
      const qty = parseClaimQuantity(value);
      if (qty == null) throw Error('0 이상, 소수점 네 자리까지 입력해 주세요.');
      const next = updateClaimQuantity(item, qty);
      updates.set(id, next);
      return next.current_quantity;
    } catch (error) {
      throw Error(claimQuantityColumn + (index + CLAIM_FIRST_ROW) + ' ' + item.item_name + ' · ' + error.message, { cause: error });
    }
  }
  for (const id of edits.keys()) resolveQuantity(id);
  const next = items.map(item => updates.get(item.source_key) ?? item);
  return next.some((item, index) => item !== items[index]) ? next : items;
}

export function startClaimItems(source, fromPrior) {
  if (!source?.length) throw Error('불러올 품목이 없습니다. 기성 양식을 먼저 업로드해 주세요.');
  return source.map((row, index) => {
    const item = {
      source_row_no: row.source_row_no ?? index + 7, sort_order: row.sort_order ?? index + 1,
      classification: row.classification || row.housing_type, item_name: row.item_name || row.base_item_name,
      specification: row.specification ?? row.spec ?? '', unit: row.unit, process_type: row.process_type || '',
      option_type: row.option_type || (row.item_name?.includes('<확장>') ? '확장' : '기본'),
      base_item_name: row.base_item_name || row.item_name?.replaceAll('<확장>', '').trim(), validation_errors: [],
    };
    function read(value) {
      if (value == null || String(value).trim() === '' || !Number.isFinite(Number(value)))
        throw Error((item.item_name || (index + 1) + '번째 품목') + '의 수량·단가·금액을 확인해 주세요.');
      return Number(value);
    }
    item.contract_quantity = read(row.contract_quantity ?? row.quantity);
    for (const cost of ['material', 'labor', 'expense']) {
      const price = cost + '_unit_price', amount = cost + '_amount';
      item[price] = read(row[price]);
      item['contract_' + amount] = read(row['contract_' + amount] ?? row[amount] ?? item.contract_quantity * item[price]);
    }
    for (const field of ['quantity', 'material_amount', 'labor_amount', 'expense_amount']) {
      const prior = fromPrior ? read(row['cumulative_' + field]) : 0;
      item['previous_' + field] = prior;
      item['current_' + field] = 0;
      item['cumulative_' + field] = prior;
    }
    const contract = claimAmount(item, 'contract');
    item.cumulative_rate = contract > 0 ? claimAmount(item, 'cumulative') / contract : 0;
    return item;
  });
}
