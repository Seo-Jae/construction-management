export const CATEGORY_OPTIONS = [
  { value: 'fuel', label: '유류대' },
  { value: 'toll', label: '통행료' },
  { value: 'entertainment', label: '접대비(회식)' },
  { value: 'lodging', label: '숙박비' },
  { value: 'materials', label: '잡자재' },
  { value: 'shipping', label: '우편·택배비' },
  { value: 'other', label: '기타' },
];

export const CATEGORY_LABELS = Object.fromEntries(
  CATEGORY_OPTIONS.map((item) => [item.value, item.label]),
);

export const toNumber = (value) => {
  const normalized = String(value ?? '').replace(/,/g, '').trim();
  if (!normalized) return 0;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const formatMoney = (value) => `${Math.round(toNumber(value)).toLocaleString('ko-KR')}`;

export const sanitizeDistanceInput = (value) => {
  const cleaned = String(value ?? '')
    .replace(/,/g, '.')
    .replace(/[^0-9.]/g, '');
  const [whole = '', ...decimalParts] = cleaned.split('.');
  if (decimalParts.length === 0) return whole;
  const decimal = decimalParts.join('').slice(0, 1);
  return decimal ? `${whole || '0'}.${decimal}` : whole;
};

export const getDistanceKm = (item) => sanitizeDistanceInput(item?.distance_km ?? item?.description);

export const getFuelAmount = (item) => (
  item?.category === 'toll' ? Math.round(toNumber(item?.fuel_amount)) : 0
);

export const getItemTotalAmount = (item) => Math.round(toNumber(item?.amount)) + getFuelAmount(item);

export const getDaysInMonth = (month) => {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber, 0).getDate();
};

export const buildCalendarCells = (month) => {
  const [year, monthNumber] = month.split('-').map(Number);
  const firstDay = new Date(year, monthNumber - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDay; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);
  while (cells.length < 42) cells.push(null);
  return cells;
};

const emptyTotals = () => Object.fromEntries(CATEGORY_OPTIONS.map(({ value }) => [value, 0]));

// An imported toll is a single editable row, even when it contributes to two columns.
export function expenseShare(item, category) {
  if (item.category === category) return Math.round(toNumber(item.amount));
  return category === 'fuel' ? getFuelAmount(item) : 0;
}

export function summarizeExpenses(items) {
  const totals = emptyTotals();
  const days = new Map();
  let total = 0;
  let distance = 0;

  for (const item of items) {
    const date = item.expense_date;
    if (!days.has(date)) days.set(date, { date, rows: [], totals: emptyTotals(), total: 0 });
    const day = days.get(date);
    day.rows.push(item);
    const amount = getItemTotalAmount(item);
    total += amount;
    day.total += amount;
    if (item.category === 'fuel' || item.category === 'toll') {
      distance += Math.round(toNumber(getDistanceKm(item)) * 10);
    }
    for (const { value } of CATEGORY_OPTIONS) {
      const share = expenseShare(item, value);
      totals[value] += share;
      day.totals[value] += share;
    }
  }
  const dates = [...days.keys()].sort();
  return { total, totals, days, dates, distanceKm: distance / 10 };
}

export function monthDate(month, day) {
  const safeDay = Math.min(getDaysInMonth(month), Math.max(1, Number(day) || 1));
  return month + '-' + String(safeDay).padStart(2, '0');
}
