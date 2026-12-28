import { claimAmount, parseClaimQuantity, updateClaimQuantity } from './progressClaimReview.js';
import { completeFormula, evaluateExpression } from './workbookExpression.js';
import { CLAIM_FIRST_ROW, excelColumn } from './laborWorkbookLayout.js';

const accounting = { numberFormat: 'accounting', decimals: 0, symbol: '', zeroText: '-' };
const currentFill = '#fff4cc';
const column = (key, label, width, numeric = false, format = {}) => ({
  key, label, width, numeric, readonly: true,
  defaultFormat: { shrink: true, ...(numeric && !format.numberFormat && accounting), ...format },
});
const amount = (key, label) => column(key, label, 124, true);
const description = (key, label, width) => column(key, label, width, false, { wrap: false });
export const claimColumns = [
  description('item_name', '품명', 180),
  description('specification', '규격', 245), column('unit', '단위', 48),
  column('contract_quantity', '계약 수량', 95, true),
  column('material_unit_price', '재료비 단가', 90, true), amount('contract_material_amount', '재료비 금액'),
  column('labor_unit_price', '노무비 단가', 90, true), amount('contract_labor_amount', '노무비 금액'),
  column('expense_unit_price', '경비 단가', 90, true), amount('contract_expense_amount', '경비 금액'),
  column('contractUnitPrice', '합계 단가', 95, true, { bold: true }),
  column('contract', '합계 금액', 130, true, { bold: true }),
  column('previous_quantity', '전회 누계 수량', 95, true), amount('previous', '전회 누계 금액'),
  { ...column('current_quantity', '금회 수량', 100, true, { fill: currentFill, color: '#124c88', bold: true }),
    readonly: false, convertInput(value, link) {
      if (link) throw Error('금회 수량은 값이나 계산식으로 붙여넣어 주세요.');
      return typeof value === 'string' && value.trim().startsWith('=') ? completeFormula(value.trim()) : value;
    } },
  column('current', '금회 금액', 124, true, { fill: currentFill }), column('cumulative_quantity', '누계 수량', 95, true),
  amount('cumulative', '누계 금액'), column('remainingQuantity', '잔여 수량', 95, true),
  amount('remaining', '잔여 금액'), column('cumulative_rate', '진행률', 86, true, { numberFormat: 'percent', decimals: 2 }),
  column('processLabel', '공정 연결', 154, false, { color: '#145997', underline: true }),
];

const fieldsByLetter = new Map(claimColumns.map((field, index) => [excelColumn(index), field.key]));
// Session-only. Item copies and undo keep the expression, JSON saves only the computed quantity.
const quantityFormula = Symbol('claimQuantityFormula');
export const claimQuantityColumn = excelColumn(claimColumns.findIndex(field => field.key === 'current_quantity'));
export const claimProcessColumn = excelColumn(claimColumns.findIndex(field => field.key === 'processLabel'));
const dependsOnQuantity = new Set(['current', 'cumulative_quantity', 'cumulative', 'remainingQuantity', 'remaining',
  'cumulative_rate']);

export function claimSheetRows(items, processLabel) {
  // Suppress stale cell addresses in a filtered or regrouped view. The underlying
  // references remain live and the formula is visible again in its original view.
  const matchingViews = new Map();
  return items.map(item => {
    const formula = item[quantityFormula];
    if (formula && !matchingViews.has(formula.rowIds)) {
      matchingViews.set(formula.rowIds, formula.rowIds.length === items.length &&
        items.every((row, i) => row.source_key === formula.rowIds[i]));
    }
    const contract = claimAmount(item, 'contract'), cumulative = claimAmount(item, 'cumulative');
    const current = claimAmount(item, 'current');
    const prices = [item.material_unit_price, item.labor_unit_price, item.expense_unit_price];
    const contractUnitPrice = prices.includes('혼합') ? '혼합' : prices.reduce((sum, price) => sum + (Number(price) || 0), 0);
    return {
      ...item, id: item.source_key, original: item, contractUnitPrice, contract, cumulative, current,
      ...(formula && matchingViews.get(formula.rowIds) && { _formulas: { current_quantity: formula.text } }),
      previous: claimAmount(item, 'previous'),
      remaining: contract - cumulative, remainingQuantity: item.contract_quantity - item.cumulative_quantity,
      processLabel: item.group_process_mixed ? '공정 혼합' : processLabel(item.process_type) || '공정 선택',
    };
  });
}

// Keep references bound to the original items even when a later filter renumbers the view.
export function applyClaimSheetChanges(items, rows, changes) {
  if (!changes.length) return items;
  const positions = new Map(rows.map((row, index) => [row.id, index]));
  const byId = new Map(items.map(item => [item.source_key, item]));
  const displayed = new Map(rows.map(row => [row.id, row]));
  const edits = new Map();
  for (const item of items) {
    if (item[quantityFormula]) edits.set(item.source_key, item[quantityFormula]);
  }
  // Share the same row order across formulas entered one at a time.
  let rowIds = edits.values().next().value?.rowIds;
  if (rowIds && (rowIds.length !== rows.length || !rows.every((row, i) => row.id === rowIds[i]))) rowIds = null;
  for (const change of changes) {
    if (change.key !== 'current_quantity' || !positions.has(change.id)) throw Error('금회 수량만 수정할 수 있습니다.');
    const text = String(change.value).trim();
    if (text.startsWith('=')) {
      rowIds ??= rows.map(row => row.id);
      edits.set(change.id, { text: completeFormula(text), rowIds });
    } else edits.set(change.id, { value: change.value });
  }
  const updates = new Map(), pending = new Set();
  function resolveItem(id) {
    if (updates.has(id)) return updates.get(id);
    if (pending.has(id)) throw Error('순환 참조입니다.');
    pending.add(id);
    const index = positions.get(id), item = byId.get(id), edit = edits.get(id);
    if (!item) throw Error('참조할 품목을 찾을 수 없습니다.');
    try {
      let value = edit.value;
      if (edit.text) {
        value = evaluateExpression(edit.text, (address, sheet) => {
          const ref = /^([A-Z]+)(\d+)$/.exec(address.replaceAll('$', '').toUpperCase());
          const refId = ref && edit.rowIds[Number(ref[2]) - CLAIM_FIRST_ROW];
          const key = ref && fieldsByLetter.get(ref[1]);
          if (!byId.has(refId) || !key || sheet) throw Error('셀 주소를 확인해 주세요.');
          if (edits.has(refId) && (key === 'current_quantity' || dependsOnQuantity.has(key))) {
            const updated = resolveItem(refId);
            if (key === 'current_quantity') return updated.current_quantity;
            return claimSheetRows([updated], () => '')[0][key];
          }
          const row = displayed.get(refId) ?? claimSheetRows([byId.get(refId)], () => '')[0];
          return row[key];
        }, { scalar: true });
        if (Number.isFinite(value)) value = Number(value.toFixed(4));
      }
      const qty = parseClaimQuantity(value);
      if (qty == null) throw Error('0 이상, 소수점 네 자리까지 입력해 주세요.');
      let next = updateClaimQuantity(item, qty);
      if (edit.text && edit !== item[quantityFormula]) next = { ...next, [quantityFormula]: edit };
      if (!edit.text && item[quantityFormula]) {
        next = { ...next };
        delete next[quantityFormula];
      }
      updates.set(id, next);
      return next;
    } catch (error) {
      const cell = index == null ? '필터로 숨긴 품목' : claimQuantityColumn + (index + CLAIM_FIRST_ROW);
      throw Error(cell + ' ' + item.item_name + ' · ' + error.message, { cause: error });
    }
  }
  for (const id of edits.keys()) resolveItem(id);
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
