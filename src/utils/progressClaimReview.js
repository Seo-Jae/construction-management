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

const costs = ['material', 'labor', 'expense'];
export const claimAmount = (item, prefix) => costs.reduce(
  (sum, cost) => sum + (Number(item?.[prefix + '_' + cost + '_amount']) || 0), 0,
);

// Keep option rows independent even if a basic and an expanded item change positions.
function indexItems(items) {
  const index = new Map();
  for (const item of items) {
    const key = JSON.stringify([item.classification, item.item_name, item.specification, item.unit, item.option_type || '기본']
      .map(value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()));
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(item);
  }
  return index;
}

export function compareClaimItems(items, prior) {
  const amounts = new Map();
  const before = indexItems(prior);
  let unmatched = 0;
  for (const [key, group] of indexItems(items)) {
    const matches = before.get(key) ?? [];
    if (matches.length && (group.length !== matches.length || matches.length > 1)) {
      // Identical labels cannot disambiguate different contract lines across revisions.
      const ids = new Map(matches.filter(x => x.contract_item_id).map(x => [x.contract_item_id, x]));
      for (const item of group) {
        const priorItem = ids.get(item.contract_item_id);
        if (priorItem) {
          amounts.set(item.source_key, claimAmount(priorItem, 'current'));
          ids.delete(item.contract_item_id);
        } else {
          amounts.set(item.source_key, null);
          unmatched++;
        }
      }
    } else {
      for (const item of group) amounts.set(item.source_key, claimAmount(matches[0], 'current'));
    }
    before.delete(key);
  }
  const removed = [...before.values()].flat().filter(item => claimAmount(item, 'current') !== 0);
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
