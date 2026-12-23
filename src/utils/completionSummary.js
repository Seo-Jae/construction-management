import { getCellKey, getProjectCellKeys } from './buildingUnits.js';
import { buildProgressTargetScopes } from './progressTargetScope.js';

const DAY = 86400000;
const keyOf = date => date.toISOString().slice(0, 10);
const dayNames = '일월화수목금토';

export const koreaDateKey = (now = Date.now()) => keyOf(new Date(now + 9 * 3600000));

function parseDay(value) {
  const key = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(key)) return null;
  const date = new Date(key + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && keyOf(date) === key ? date : null;
}

export function periodKey(mode, value) {
  const date = parseDay(value);
  if (!date) return '';
  if (mode === 'monthly') return keyOf(date).slice(0, 7);
  if (mode === 'weekly') date.setUTCDate(date.getUTCDate() + 6 - date.getUTCDay());
  return keyOf(date);
}

export function makePeriods(mode, count, today = koreaDateKey(), offset = 0) {
  const start = parseDay(today);
  return Array.from({ length: count }, (_, index) => {
    const ago = index + offset;
    if (mode === 'monthly') {
      const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - ago, 1));
      const key = keyOf(date).slice(0, 7);
      return { key, label: key.slice(2).replace('-', '.'), title: date.getUTCFullYear()+'년 '+(date.getUTCMonth()+1)+'월' };
    }
    if (mode === 'weekly') {
      const end = new Date(+start + (6 - start.getUTCDay() - 7 * ago) * DAY);
      const key = keyOf(end);
      const first = keyOf(new Date(+end - 6 * DAY));
      return { key, label: key.slice(2).replaceAll('-', '.'), title: (first+' ~ '+key).replaceAll('-', '.') };
    }
    const date = new Date(+start - ago * DAY);
    const key = keyOf(date);
    const weekday = dayNames[date.getUTCDay()];
    return { key, label: key.slice(5).replace('-', '.'), weekday, title: key.replaceAll('-', '.')+' ('+weekday+')' };
  });
}

export function dailyTargets(rows, configs, today) {
  const groups = new Map();
  for (const row of rows) {
    const sequence = Number(row.sequence) || 1;
    if (!groups.has(sequence)) groups.set(sequence, { sequence, id: 'sequence:'+sequence, processes: new Set() });
    const group = groups.get(sequence);
    group.processes.add(row.process_type);
    if (!group.latest || String(row.updated_at || '') > String(group.latest.updated_at || '')) group.latest = row;
  }
  return buildProgressTargetScopes([...groups.values()].map(({ sequence, id, processes, latest }) => {
    const due = parseDay(latest.target_date);
    const days = due && Math.round((due - parseDay(today)) / DAY);
    return {
      id, sequence, processes, date: latest.target_date, name: latest.target_name || sequence+'차 방통',
      building_floor_targets: latest.building_floor_targets || {},
      dday: days == null ? '-' : days === 0 ? 'D-DAY' : 'D'+(days > 0 ? '-' : '+')+Math.abs(days),
    };
  }), configs);
}

// The grid, the building breakdown and the export must use the same canonical households.
export function collectCompletions(configs, processes, records, mode, target) {
  const valid = getProjectCellKeys(configs);
  const cells = new Map(processes.map(p => [p, new Map()]));
  for (const row of records) {
    const key = getCellKey(row.building, row.unit);
    if (row.status === '작업완료' && valid.has(key)) cells.get(row.process_type)?.set(key, row);
  }
  return processes.map(name => {
    const done = cells.get(name);
    const buckets = new Map();
    let targetDone = 0;
    for (const [cell, record] of done) {
      const key = periodKey(mode, record.completion_date);
      if (!buckets.has(key)) buckets.set(key, { count: 0, buildings: new Map() });
      const bucket = buckets.get(key);
      bucket.count++;
      bucket.buildings.set(record.building, (bucket.buildings.get(record.building) || 0) + 1);
      if (target?.cellKeys.has(cell)) targetDone++;
    }
    const goal = target?.processes.has(name) ? target.cellKeys.size : null;
    return { name, total: valid.size, completed: done.size, remaining: valid.size - done.size,
      buckets, target: goal == null ? null : [goal, targetDone, goal - targetDone, target.dday] };
  });
}

export function completionTotals(rows, periods) {
  const total = { total: 0, completed: 0, remaining: 0, counts: periods.map(() => 0), outside: 0, inRange: 0 };
  const items = rows.map(row => {
    const counts = periods.map(({key}, i) => {
      const count = row.buckets.get(key)?.count || 0;
      total.counts[i] += count;
      return count;
    });
    const inside = counts.reduce((sum,n) => sum + n, 0);
    const outside = row.completed - inside;
    total.total += row.total;
    total.completed += row.completed;
    total.remaining += row.remaining;
    total.inRange += inside;
    total.outside += outside;
    return { ...row, counts, outside };
  });
  return { items, total };
}
