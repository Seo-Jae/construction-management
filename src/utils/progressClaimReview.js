// 전회는 가장 가까운 이전 저장 회차의 금회액이다. 엑셀의 previous_*는 전회까지의 누계다.
export function getClaimNeighbors(claims, claimNo) {
  let older = null;
  let newer = null;
  for (const claim of claims) {
    const no = Number(claim.claim_no);
    if (no < claimNo && (!older || no > Number(older.claim_no))) older = claim;
    if (no > claimNo && (!newer || no < Number(newer.claim_no))) newer = claim;
  }
  return { older, newer };
}

// Saved IDs stay distinct from an unsaved sheet even if the same number is typed.
export function claimRoundOptions(claims, activeId, current, next) {
  const saved = claims.filter(row => row.id !== activeId).map(row => ({
    id: row.id, number: Number(row.claim_no), month: String(row.base_month).slice(0,7),
    status: row.status === 'completed' ? '작성완료' : '작성 중',
  }));
  const selected = { ...current, id: activeId || 'new' };
  if (activeId) saved.push({ ...next, id: 'new', status: '새 회차' });
  const options = [...saved, selected].sort((a,b) => a.number - b.number);
  const index = options.indexOf(selected);
  return { options, selected, previous: options[index-1], next: options[index+1] };
}

const costs = ['material', 'labor', 'expense'];
export const claimAmount = (item, prefix) => costs.reduce(
  (sum, cost) => sum + (Number(item?.[prefix + '_' + cost + '_amount']) || 0), 0,
);

export const parseClassification = (classification) => {
  const rawClassification = String(classification || '').trim();
  const householdMatch = rawClassification.match(
    /^(68A|68B|84A|84B|101)(?:$|[_\s(].*)/i,
  );

  /*
    현장 엑셀에서 동일한 세대 타입이 회차에 따라
    68A 또는 68A_기본(1공구)처럼 다르게 표시될 수 있습니다.
    이 표기 차이는 계약변경이 아니므로 계약 식별값에서는 68A로 통일합니다.
  */
  if (householdMatch) {
    const householdType = householdMatch[1].toUpperCase();
    return {
      normalizedClassification: householdType,
      housingType: householdType,
      workZone: '',
    };
  }

  const match = rawClassification.match(/^(.+?)_(\d+공구)$/);

  if (!match) {
    return {
      normalizedClassification: rawClassification,
      housingType: rawClassification,
      workZone: '',
    };
  }

  return {
    normalizedClassification: rawClassification,
    housingType: match[1].trim(),
    workZone: match[2].trim(),
  };
};

// The current sheet shortens household labels (68A_1공구 → 68A), while saved
// rows retain the original classification. Match without changing either row.
const classificationOf = item => parseClassification(item.classification || item.housing_type);

function itemKey(item) {
  return JSON.stringify([classificationOf(item).housingType, item.item_name, item.specification, item.unit, item.option_type || '기본']
    .map(value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()));
}

function indexItems(items, keyOf) {
  const index = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key == null || key === '') continue;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(item);
  }
  return index;
}

// Across contract revisions IDs and row positions may both change. The carry
// identifies a line only when all four values agree and both sides are unique.
// Never display the cumulative amount as the prior round's current amount.
function carryKey(item, prefix) {
  const values = [item[prefix + '_quantity'], ...costs.map(cost => item[prefix + '_' + cost + '_amount'])];
  if (values.some(v => v == null || String(v).trim() === '' || !Number.isFinite(Number(v)))) return null;
  return JSON.stringify(values.map(Number));
}

const zone = row => String(row.work_zone || row.classification || '').match(/(\d+공구)\)?$/)?.[1];
const differentZones = (a, b) => zone(a) && zone(b) && zone(a) !== zone(b);

function matchUnique(group, prior, currentKey, priorKey, amounts, used) {
  const current = indexItems(group.filter(row => !amounts.has(row.source_key)), currentKey);
  const saved = indexItems(prior.filter(row => !used.has(row)), priorKey);
  for (const [key, rows] of current) {
    const matches = saved.get(key);
    if (rows.length !== 1 || matches?.length !== 1 || differentZones(rows[0], matches[0])) continue;
    amounts.set(rows[0].source_key, claimAmount(matches[0], 'current'));
    used.add(matches[0]);
  }
}

const contractId = row => row.contract_item_id;
const exactLocation = row => classificationOf(row).normalizedClassification.toLowerCase();

export function compareClaimItems(items, prior) {
  const amounts = new Map();
  const before = indexItems(prior, itemKey);
  const used = new Set();
  let unmatched = 0;
  for (const [key, group] of indexItems(items, itemKey)) {
    const matches = before.get(key) ?? [];
    if (group.length === 1 && matches.length === 1 && !differentZones(group[0], matches[0])
        && exactLocation(group[0]) === exactLocation(matches[0])) {
      amounts.set(group[0].source_key, claimAmount(matches[0], 'current'));
      used.add(matches[0]);
      continue;
    }
    if (matches.length) {
      matchUnique(group, matches, contractId, contractId, amounts, used);
      matchUnique(group, matches, row => carryKey(row, 'previous'), row => carryKey(row, 'cumulative'), amounts, used);
    }
    const pending = group.filter(row => !amounts.has(row.source_key));
    if (!pending.length) continue;
    const remaining = matches.filter(row => !used.has(row) && claimAmount(row, 'current') !== 0);
    // New rows have no prior payment. Leave unresolved payments out of both
    // the delta and the removed list until the corresponding row is known.
    for (const row of pending) amounts.set(row.source_key, remaining.length ? null : 0);
    if (remaining.length) unmatched += pending.length;
    for (const row of remaining) used.add(row);
  }
  const removed = prior.filter(row => !used.has(row) && claimAmount(row, 'current') !== 0);
  return { amounts, unmatched, removed };
}

export function previousAmountForKeys(comparison, keys) {
  if (!comparison) return null;
  let amount = 0;
  for (const key of keys) {
    const value = comparison.amounts.get(key);
    if (value == null) return null;
    amount += value;
  }
  return amount;
}

export function parseClaimQuantity(text) {
  const raw = String(text).trim();
  if (!raw) return 0;
  if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{0,4})?|\.\d{1,4})$/.test(raw)) return null;
  const value = Number(raw.replaceAll(',', ''));
  return Number.isSafeInteger(Math.round(value * 10000)) ? value : null;
}

export function updateClaimQuantity(item, qty) {
  if (!Number.isFinite(qty) || qty < 0) throw new Error('금회 수량을 확인해 주세요.');
  if (Number(item.current_quantity) === qty) return item;
  const cumulative = (Number(item.previous_quantity) || 0) + qty;
  if (Number(item.contract_quantity) >= 0 && cumulative > Number(item.contract_quantity) + 0.0001)
    throw new Error('누계 수량이 계약 수량을 초과합니다.');
  const next = { ...item, current_quantity: qty, cumulative_quantity: cumulative };
  for (const cost of costs) {
    const price = item[cost + '_unit_price'];
    if (price == null || price === '' || !Number.isFinite(Number(price)))
      throw new Error('단가가 누락되었습니다. 기성 양식을 확인해 주세요.');
    const current = qty * Number(price);
    next['current_' + cost + '_amount'] = current;
    next['cumulative_' + cost + '_amount'] = (Number(item['previous_' + cost + '_amount']) || 0) + current;
  }
  const contract = claimAmount(item, 'contract');
  next.cumulative_rate = contract > 0 ? claimAmount(next, 'cumulative') / contract : 0;
  next.validation_errors = (item.validation_errors || []).filter(
    error => error !== '금회수량 음수' && error !== '계약수량 초과',
  );
  return next;
}
