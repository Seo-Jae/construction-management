import { applyClaimSheetChanges, claimSheetRows, restoreClaimFormulas, serializeClaimFormulas, startClaimItems } from './claimWorksheet.js';
import { claimAmount } from './progressClaimReview.js';
import { columnName, formulaReferences, mapWorksheetReferences } from './workbookExpression.js';
import { CLAIM_FIRST_ROW } from './laborWorkbookLayout.js';

const prices = ['material', 'labor', 'expense'];
const amounts = prefix => ['quantity', ...prices.map(cost => cost + '_amount')].map(k => prefix + '_' + k);
const terms = [...amounts('contract'), ...prices.map(cost => cost + '_unit_price')];
const data = [...terms, ...amounts('previous'), ...amounts('current'), ...amounts('cumulative')];
const different = (a, b, fields) => fields.some(k => Number(a[k] ?? 0) !== Number(b[k] ?? 0));
const identity = row => JSON.stringify([row.classification || row.housing_type, row.option_type || '기본',
  row.item_name, row.specification, row.unit].map(s => String(s ?? '').replace(/\s/g,'').toLowerCase()));
const byKey = rows => new Map(rows.map(row => [row.source_key, row]));
const editorColumns = { E:'A', F:'B', G:'C', H:'D', I:'E', J:'G', K:'I', L:'F', M:'H', N:'J',
  O:'L', P:'M', T:'N', U:'O', Y:'P', Z:'Q', AD:'R', AE:'U' };

// Bind by the real Excel row, including gaps, not the current visible/filtered index.
function importFormula(formula, positions, legacy) {
  const source = '=' + formula;
  const convert = ref => {
    const col = editorColumns[columnName(ref.column + Number(legacy))];
    const row = positions.get(ref.row);
    if (!col || !row || ref.sheet) throw Error('참조한 열 또는 품목을 찾을 수 없습니다.');
    return { ...ref, column: col.charCodeAt(0) - 65, row };
  };
  for (const {from,to,wholeColumn} of formulaReferences(source)) {
    if (wholeColumn) throw Error('열 전체 참조는 사용할 수 없습니다.');
    if (!to) continue;
    const [a,b] = [from,to].map(s => /([A-Z]+)\$?(\d+)$/i.exec(s));
    if (!a || !b || a[1] !== b[1]) throw Error('한 열 안의 범위만 가져올 수 있습니다.');
    const first = Math.min(+a[2],+b[2]), last = Math.max(+a[2],+b[2]);
    for (let i=first; i<=last; i++) {
      if (!positions.has(i) || positions.get(i) !== positions.get(first)+i-first)
        throw Error('참조 범위의 품목 순서가 다릅니다.');
    }
  }
  return mapWorksheetReferences(source, convert);
}

export function reviewClaimImport({ incoming, existing, master, template, saved = false }) {
  const prior = serializeClaimFormulas(existing);
  const inSheet = byKey(prior), contract = byKey(master);
  const baseline = prior.length ? prior : master.length ? startClaimItems(master, false) : [];
  const known = new Map([...contract, ...byKey(baseline)]);
  const matches = new Map();
  for (const [key,item] of known) {
    const token = identity(item);
    matches.set(token, matches.has(token) ? null : key);
  }
  const incomingKeys = byKey(incoming);
  const used = new Set(), sources = new Map(), ordered = byKey(baseline);
  let nextOrder = Math.max(0, ...Array.from(known.values(), x => Number(x.sort_order)||0));
  let kept = 0, imported = 0;
  const warnings = [];
  for (const row of incoming) {
    let key = row.source_key;
    // Prefer the workbook's immutable key. Old exports can have a different key for the same item.
    if (!known.has(key)) {
      const same = matches.get(identity(row));
      if (same === null) throw Error(row.item_name + '의 연결 후보가 여러 개입니다. 기존 양식의 품목 식별값을 확인해 주세요.');
      if (same && !incomingKeys.has(same)) key = same;
    }
    if (used.has(key)) throw Error('중복된 품목 연결입니다. ' + row.item_name);
    used.add(key);
    sources.set(key, row);
    const old = known.get(key), before = inSheet.get(key);
    if (old && identity(old) !== identity(row) && (saved || matches.has(identity(row)))) {
      throw Error(row.item_name + '의 품목 식별값과 규격이 맞지 않습니다. 기존 계약 행 순서와 계약 버전을 확인해 주세요.');
    }
    const item = { ...row, source_key:key, source_row_no:old?.source_row_no ?? row.source_row_no,
      sort_order:old?.sort_order ?? ++nextOrder, process_type:before?.process_type ?? contract.get(key)?.process_type ?? row.process_type };
    if (before?.quantity_formula) {
      item.quantity_formula = before.quantity_formula;
      kept++;
    }
    // Preserve previously approved component rounding when only a quantity was exported.
    if (before && !different(before,item,[...terms,...amounts('previous'),'current_quantity'])) {
      for (const field of [...amounts('current'),...amounts('cumulative'),'cumulative_rate']) item[field]=before[field];
    }
    ordered.set(key, item);
  }
  const rows = [...ordered.values()];
  const positions = new Map(rows.flatMap((item,i) => sources.has(item.source_key)
    ? [[sources.get(item.source_key).source_row_no,i+CLAIM_FIRST_ROW]] : []));
  const changes = [];
  if (template) for (const row of rows) {
    const source = sources.get(row.source_key);
    if (!source || row.quantity_formula) continue;
    const legacy = template.metadata.template_version === '1';
    const cell = template.worksheet.getRow(source.source_row_no).getCell(legacy ? 20 : 21);
    if (!cell.formula) continue;
    try {
      const value = importFormula(cell.formula,positions,legacy);
      changes.push({id:row.source_key,key:'current_quantity',value});
      imported++;
    } catch (e) {
      throw Error(cell.address + ' 금회 수량 수식 · ' + e.message, {cause:e});
    }
  }
  const restored = restoreClaimFormulas(rows);
  const next = applyClaimSheetChanges(restored,claimSheetRows(restored,()=>''),changes,{recalculate:true});
  const previous = byKey(baseline);
  const details = serializeClaimFormulas(next).map(item => {
    const old = previous.get(item.source_key), source = sources.get(item.source_key);
    const missing = !source;
    const changed = old && (identity(old)!==identity(item) || different(old,item,data) ||
      old.quantity_formula?.text !== item.quantity_formula?.text);
    const kind = missing ? '삭제 후보' : !old ? '추가' : changed ? '변경' : '동일';
    const errors = item.validation_errors || [];
    if (errors.length) warnings.push(item.item_name + ' · ' + errors.join(', '));
    if (saved && old && different(old,item,terms)) warnings.push('기성에 연결된 계약 수량·단가·금액은 새 계약 버전으로 등록해 주세요.');
    const before = claimAmount(old,'current'), after = claimAmount(item,'current');
    return {kind, item, old, before, after, delta:after-before, formula:item.quantity_formula?.text,
      kept:!!old?.quantity_formula, input:source?.current_quantity };
  });
  const sums = ['contract','current','cumulative'].map(prefix => {
    const total = list => list.reduce((sum,x) => sum+claimAmount(x,prefix),0);
    return {before:total(baseline),after:total(next)};
  });
  return {next,details,sums,kept,imported,warnings:[...new Set(warnings)],
    changed:!prior.length || details.some(d=>['변경','추가'].includes(d.kind) || d.delta),
    sync:next.filter(row => used.has(row.source_key))};
}
