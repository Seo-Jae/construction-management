import {getDistanceKm, getFuelAmount, getItemTotalAmount, toNumber} from './expenseResolutionSummary.js';

const TOLL_META_PREFIX = '__TOLL_V2__:';

const parseRouteDescription = (value) => {
  const raw = String(value ?? '');
  if (!raw.startsWith(TOLL_META_PREFIX)) {
    return { distanceKm: raw, fuelAmount: '' };
  }
  try {
    const parsed = JSON.parse(raw.slice(TOLL_META_PREFIX.length));
    return {
      distanceKm: parsed?.distanceKm ?? '',
      fuelAmount: parsed?.fuelAmount ?? '',
    };
  } catch {
    return { distanceKm: '', fuelAmount: '' };
  }
};

export const normalizeExpenseItem = (item, index = 0) => {
  const routeMeta = parseRouteDescription(item?.description);
  return {
    clientId: item?.id || item?.clientId || 'snapshot-' + index,
    expense_date: item?.expense_date || '',
    category: item?.category || 'other',
    origin: item?.origin || '',
    destination: item?.destination || '',
    destination_time: item?.destination_time ? String(item.destination_time).slice(0, 5) : '',
    description: routeMeta.distanceKm,
    fuel_amount: item?.fuel_amount ?? routeMeta.fuelAmount,
    amount: item?.amount ?? '',
    sort_order: item?.sort_order ?? index,
  };
};

const serializeDescription = (item) => {
  if (item?.category !== 'toll') return String(item?.description || '').trim();
  const distanceKm = getDistanceKm(item);
  const fuelAmount = getFuelAmount(item);
  if (!fuelAmount) return distanceKm;
  return `${TOLL_META_PREFIX}${JSON.stringify({ distanceKm, fuelAmount })}`;
};

export function expensePayloadItems(rows) {
  return rows
  .filter((item) => getItemTotalAmount(item) > 0)
  .map((item, index) => ({
    expense_date: item.expense_date,
    category: item.category,
    origin: item.origin.trim(),
    destination: item.destination.trim(),
    destination_time: item.destination_time || null,
    description: serializeDescription(item),
    amount: Math.round(toNumber(item.amount)),
    sort_order: index,
  }));
}
