import { claimAmount, parseClaimQuantity, updateClaimQuantity } from './progressClaimReview.js';
import { completeFormula, evaluateExpression, formulaReferences, mapWorksheetReferences } from './workbookExpression.js';
import { CLAIM_FIRST_ROW, excelColumn } from './laborWorkbookLayout.js';

const accounting = { numberFormat: 'accounting', decimals: 0, symbol: '', zeroText: '-' };
export const claimCurrentFill = '#fff4cc';
const column = (key, label, width, numeric = false, format = {}) => ({
  key, label, width, numeric, readonly: true,
  defaultFormat: { shrink: true, ...(numeric && !format.numberFormat && accounting), ...format },
});
const money = (key, label, format) => column(key, label, 130, true, format);
const quantity = (key, label, format) => column(key, label, 95, true, format);
const description = (key, label, width) => column(key, label, width, false, { wrap: false });
export const claimColumns = [
  description('item_name', '품명', 180),
  description('specification', '규격', 245), column('unit', '단위', 48),
  quantity('contract_quantity', '계약 수량'),
  money('material_unit_price', '재료비 단가'), money('contract_material_amount', '재료비 금액'),
  money('labor_unit_price', '노무비 단가'), money('contract_labor_amount', '노무비 금액'),
  money('expense_unit_price', '경비 단가'), money('contract_expense_amount', '경비 금액'),
  money('contractUnitPrice', '합계 단가', { bold: true }),
  money('contract', '합계 금액', { bold: true }),
  quantity('previous_quantity', '전회 누계 수량'), money('previous', '전회 누계 금액'),
  { ...quantity('current_quantity', '금회 수량', { fill: claimCurrentFill, color: '#124c88', bold: true }),
    bodyClass: 'lw-current-current',
    readonly: false, convertInput(value, link) {
      if (link) throw Error('금회 수량은 값이나 계산식으로 붙여넣어 주세요.');
      return typeof value === 'string' && value.trim().startsWith('=') ? completeFormula(value.trim()) : value;
    } },
  { ...money('current', '금회 금액', { fill: claimCurrentFill }), bodyClass: 'lw-current-currentAmount' },
  quantity('cumulative_quantity', '누계 수량'),
  money('cumulative', '누계 금액'), quantity('remainingQuantity', '잔여 수량'),
  money('remaining', '잔여 금액'), column('cumulative_rate', '진행률', 86, true, { numberFormat: 'percent', decimals: 2 }),
  column('processLabel', '공정 연결', 154, false, { color: '#145997', underline: true }),
];

const fieldsByLetter = new Map(claimColumns.map((field, index) => [excelColumn(index), field.key]));
// Only claim saves serialize formulas. Contract master sync and next rounds must not inherit them.
const quantityFormula = Symbol('claimQuantityFormula');
export const claimQuantityColumn = excelColumn(claimColumns.findIndex(field => field.key === 'current_quantity'));
export const claimProcessColumn = excelColumn(claimColumns.findIndex(field => field.key === 'processLabel'));
const dependsOnQuantity = new Set(['current', 'cumulative_quantity', 'cumulative', 'remainingQuantity', 'remaining',
  'cumulative_rate']);

// Keep only referenced rows, including the interior of ranges, instead of
// storing a copy of the entire sheet for every formula.
function bindFormula(text, lookup) {
  const bindings = {};
  const rowNumber = ref => Number(ref.match(/\d+$/)?.[0]);
  for (const { from, to = from, wholeColumn } of formulaReferences(text)) {
    const first = Math.min(rowNumber(from), rowNumber(to));
    const last = Math.max(rowNumber(from), rowNumber(to));
    if (wholeColumn || !Number.isInteger(first)) throw Error('참조할 행 번호를 지정해 주세요.');
    for (let row = first; row <= last; row++) {
      const id = lookup(row);
      if (!id) throw Error('참조할 품목을 찾을 수 없습니다. 셀 주소를 확인해 주세요.');
      bindings[row] = id;
    }
  }
  return { text, bindings };
}

export function serializeClaimFormulas(items) {
  const ids = new Set(items.map(item => item.source_key));
  return items.map(item => {
    const formula = item[quantityFormula];
    if (!formula) return item;
    if (Object.values(formula.bindings).some(id => !ids.has(id))) {
      throw Error(item.item_name + ' 수식이 저장에서 제외되는 품목을 참조합니다. 오류 행을 먼저 확인해 주세요.');
    }
    const saved = { ...item, quantity_formula: formula };
    delete saved[quantityFormula];
    return saved;
  });
}

export function restoreClaimFormulas(items, sourceItems = items) {
  const ids = new Map(sourceItems.map((item, i) => [item.source_key, items[i].source_key]));
  return items.map(item => {
    if (!Object.hasOwn(item, 'quantity_formula')) return item;
    const { quantity_formula: formula, ...rest } = item;
    if (formula == null) return rest;
    if (typeof formula.text !== 'string' || !formula.text.startsWith('=')) {
      throw Error(item.item_name + '의 저장된 수식을 확인해 주세요.');
    }
    rest[quantityFormula] = bindFormula(formula.text, row => ids.get(formula.bindings?.[row]));
    return rest;
  });
}

function displayedFormula(formula, positions) {
  if (!formula) return;
  const position = row => positions.get(formula.bindings[row]);
  const rows = Object.keys(formula.bindings).map(Number);
  if (rows.every(row => position(row) === row)) return formula.text;
  // Never show a reference to a different item when a filter hides a source
  // or inserts unrelated rows in the middle of a range.
  if (rows.some(row => !position(row))) return;
  for (const { from, to } of formulaReferences(formula.text)) {
    if (!to) continue;
    const a = Number(from.match(/\d+$/)[0]), b = Number(to.match(/\d+$/)[0]);
    for (let i = Math.min(a, b); i < Math.max(a, b); i++) {
      if (position(i + 1) !== position(i) + 1) return;
    }
  }
  return mapWorksheetReferences(formula.text, ref => ({ ...ref, row: position(ref.row) }));
}

export function claimSheetRows(items, processLabel) {
  const positions = new Map(items.map((item, i) => [item.source_key, CLAIM_FIRST_ROW + i]));
  return items.map(item => {
    const formula = displayedFormula(item[quantityFormula], positions);
    const contract = claimAmount(item, 'contract'), cumulative = claimAmount(item, 'cumulative');
    const current = claimAmount(item, 'current');
    const prices = [item.material_unit_price, item.labor_unit_price, item.expense_unit_price];
    const contractUnitPrice = prices.includes('혼합') ? '혼합' : prices.reduce((sum, price) => sum + (Number(price) || 0), 0);
    return {
      ...item, id: item.source_key, original: item, contractUnitPrice, contract, cumulative, current,
      ...(formula && { _formulas: { current_quantity: formula } }),
      previous: claimAmount(item, 'previous'),
      remaining: contract - cumulative, remainingQuantity: item.contract_quantity - item.cumulative_quantity,
      processLabel: item.group_process_mixed ? '공정 혼합' : processLabel(item.process_type) || '공정 선택',
    };
  });
}

// Keep references bound to the original items even when a later filter renumbers the view.
export function applyClaimSheetChanges(items, rows, changes, { recalculate = false } = {}) {
  if (!changes.length && !recalculate) return items;
  const positions = new Map(rows.map((row, index) => [row.id, index]));
  const byId = new Map(items.map(item => [item.source_key, item]));
  const displayed = new Map(rows.map(row => [row.id, row]));
  const edits = new Map();
  for (const item of items) {
    if (item[quantityFormula]) edits.set(item.source_key, item[quantityFormula]);
  }
  for (const change of changes) {
    if (change.key !== 'current_quantity' || !positions.has(change.id)) throw Error('금회 수량만 수정할 수 있습니다.');
    const text = String(change.value).trim();
    if (text.startsWith('=')) {
      try {
        edits.set(change.id, bindFormula(completeFormula(text), row => rows[row - CLAIM_FIRST_ROW]?.id));
      } catch (error) {
        throw Error(claimQuantityColumn + (positions.get(change.id) + CLAIM_FIRST_ROW) + ' · ' + error.message, { cause: error });
      }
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
          const refId = ref && edit.bindings[Number(ref[2])];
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
      source_key: row.source_key,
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
