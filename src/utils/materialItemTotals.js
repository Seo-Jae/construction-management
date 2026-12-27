// Use the same receipt month, quantity and VAT rules in both views and in exports.
export function getRecordMonthKey(record) {
  if (record?.arrival_date) return String(record.arrival_date).slice(0, 7);
  const year = Number(record?.source_year);
  const month = Number(record?.source_month);
  if (!Number.isInteger(year) || year <= 0 || !Number.isInteger(month) || month < 1 || month > 12) return '';
  return year + '-' + String(month).padStart(2, '0');
}

export function getRecordRecalculatedTotal(record) {
  const supply = record?.supply_amount ?? record?.supplyAmount;
  const vat = record?.vat_amount ?? record?.vatAmount;
  if (supply != null || vat != null) return (Number(supply) || 0) + (Number(vat) || 0);
  const amount = record?.calculated_total_amount ?? record?.calculatedTotalAmount;
  return amount == null || amount === '' ? null : Number(amount) || 0;
}

function monthIndex(key) {
  const [year, month] = key.split('-').map(Number);
  return year * 12 + month - 1;
}

function monthLabel(index) {
  return Math.floor(index / 12) + '-' + String(index % 12 + 1).padStart(2, '0');
}

export function comparisonStartMonth(start, end) {
  return start === end ? monthLabel(monthIndex(end) - 5) : start;
}

export function monthsBetween(start, end) {
  const first = monthIndex(start);
  return Array.from({ length: monthIndex(end) - first + 1 }, (_, i) => monthLabel(first + i));
}

const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
const itemKey = (name, spec, unit) => JSON.stringify([clean(name), clean(spec), clean(unit)]);
const byName = new Intl.Collator('ko', { numeric: true });

// The receipt ledger has raw labels, not stable material IDs. Never select a plan
// by name alone or add together distinct master items with identical labels.
export function buildExecutionPlans(plans, materials) {
  const byId = new Map(materials.map(item => [item.id, item]));
  const result = new Map();
  for (const plan of plans) {
    const item = byId.get(plan.material_id);
    if (plan.is_excluded || plan.wall_stock_mm || !clean(item?.standard_name) || !clean(item.unit)) continue;
    const key = itemKey(item.standard_name, item.specification, item.unit);
    const qty = Number(plan.execution_quantity);
    result.set(key, !result.has(key) && Number.isFinite(qty) && qty > 0 ? qty : null);
  }
  return result;
}

// Keep a single plan for an exact type, profile and stock length. The site
// ledger also contains door reinforcement, punching and changed lengths.
// Do not assign the full plan to every raw variant of a profile.
export function buildWallExecutionPlans(plans, materials) {
  const byId = new Map(materials.map(item => [item.id, item]));
  const result = new Map();
  for (const plan of plans) {
    const mm = Number(plan.wall_stock_mm);
    const item = byId.get(plan.material_id);
    const qty = Number(plan.execution_quantity);
    const match = clean(item?.standard_name).match(/^(RUNNER|STUD) (\d+)형$/);
    if (!match || item.unit !== 'EA' || plan.is_excluded || plan.is_main_material === false ||
      !Number.isInteger(mm) || mm <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
    const label = match[1] === 'RUNNER' ? '런너' : '스터드';
    const key = itemKey(label, match[2] + '형*L:' + mm, 'EA');
    result.set(key, result.has(key) ? null : {
      key, itemName: label, specification: match[2] + '형*L:' + mm, unit: 'EA',
      standard: item.standard_name, section: item.specification, planned: qty,
      masterKey: itemKey(item.standard_name, item.specification, item.unit),
    });
  }
  return [...result.values()].filter(Boolean);
}

export function aggregateItemRows({ records, startMonth, endMonth, plans, wallPlans = [] }) {
  const items = new Map();
  const aliases = new Map();
  function init(key, itemName, specification, unit) {
    if (!items.has(key)) items.set(key, {
      key, itemName, specification, unit, suppliers: new Set(), months: new Map(),
      monthlyQuantity: 0, monthlyAmount: 0, cumulativeQuantity: 0, cumulativeAmount: 0,
      monthlyCount: 0, cumulativeCount: 0, latestArrivalDate: '',
      mismatchCount: 0, excludedAmountCount: 0, reviewCount: 0,
    });
    return items.get(key);
  }
  for (const plan of wallPlans) {
    const row = init(plan.key, plan.itemName, plan.specification, plan.unit);
    row.wallPlan = plan;
    aliases.set(plan.masterKey, plan.key);
    aliases.set(plan.key, plan.key);
  }
  for (const record of records) {
    const month = getRecordMonthKey(record);
    if (!month || month > endMonth) continue;
    const itemName = clean(record.raw_item_name);
    const specification = clean(record.raw_specification);
    const unit = clean(record.raw_unit);
    const rawKey = itemKey(itemName, specification, unit);
    const aliasKey = itemKey(itemName, specification.replace(/\s+/g,'').replace(/[×x]/g,'*'), unit);
    const key = aliases.get(rawKey) ?? aliases.get(aliasKey) ?? rawKey;
    const row = init(key, itemName, specification, unit);
    if (record.supplier) row.suppliers.add(record.supplier);
    const quantity = Number(record.quantity) || 0;
    const excluded = record.include_in_amount === false;
    const amount = excluded ? 0 : getRecordRecalculatedTotal(record) || 0;
    row.cumulativeQuantity += quantity;
    row.cumulativeAmount += amount;
    row.cumulativeCount++;
    if (excluded) row.excludedAmountCount++;
    if (record.arrival_date_status !== 'confirmed') row.reviewCount++;
    if (record.amount_mismatch) row.mismatchCount++;
    if (record.arrival_date > row.latestArrivalDate) row.latestArrivalDate = record.arrival_date;
    if (month < startMonth) continue;
    row.monthlyQuantity += quantity;
    row.monthlyAmount += amount;
    row.monthlyCount++;
    const bucket = row.months.get(month) ?? { quantity: 0, amount: 0 };
    bucket.quantity += quantity;
    bucket.amount += amount;
    row.months.set(month, bucket);
  }
  return Array.from(items.values(), row => {
    const planned = row.wallPlan?.planned ?? plans?.get(row.key) ?? null;
    return { ...row, supplierText: [...row.suppliers].join(', '), planned,
      remaining: planned == null ? null : planned - row.cumulativeQuantity,
      rate: planned == null ? null : row.cumulativeQuantity / planned };
  })
    .sort((a, b) => Number(!!b.wallPlan) - Number(!!a.wallPlan) ||
      byName.compare(a.itemName, b.itemName) || byName.compare(a.specification, b.specification));
}

export function comparisonValues(row, months, metric) {
  return [
    ...months.map(month => row.months.get(month)?.[metric] ?? 0),
    metric === 'amount' ? row.monthlyAmount : row.monthlyQuantity,
    metric === 'amount' ? row.cumulativeAmount : row.cumulativeQuantity,
  ];
}
