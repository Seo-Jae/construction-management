import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarCells, expenseShare, monthDate, summarizeExpenses,
} from '../src/utils/expenseResolutionSummary.js';

const toll = {
  category: 'toll', expense_date: '2026-12-16',
  amount: '4,200', fuel_amount: '18,400', description: '46.5',
};

test('one PDF travel expense has separate fuel and toll columns but one calendar entry', () => {
  const { totals, total, distanceKm, days } = summarizeExpenses([toll]);
  const day = days.get(toll.expense_date);
  assert.equal(day.rows.length, 1);
  assert.equal(day.totals.toll, 4200);
  assert.equal(day.totals.fuel, 18400);
  assert.equal(day.total, 22600);
  assert.equal(total, day.total);
  assert.equal(distanceKm, 46.5);
  assert.equal(expenseShare(toll, 'fuel'), 18400);
  assert.equal(expenseShare(toll, 'toll'), 4200);
  assert.deepEqual(totals, day.totals);
});

test('multiple amounts on the same date and later edits reconcile across all three views', () => {
  const fuel = { category: 'fuel', expense_date: '2026-12-02', description: '46', amount: 19400 };
  const materials = { category: 'materials', expense_date: toll.expense_date, amount: '29000', description: '5개' };
  const items = [toll, materials, fuel, { ...materials, amount: 1000 }];
  const before = summarizeExpenses(items);
  assert.deepEqual(before.dates, [fuel.expense_date, toll.expense_date]);
  assert.equal(before.days.get(toll.expense_date).rows.length, 3);
  assert.equal(before.days.get(toll.expense_date).totals.materials, 30000);
  assert.equal(before.totals.fuel, 37800);
  assert.equal(before.distanceKm, 92.5);
  assert.equal(before.total, 72000);
  const after = summarizeExpenses([{ ...toll, fuel_amount: 0 }, ...items.slice(1)]);
  assert.equal(after.totals.fuel, 19400);
  assert.equal(after.total, 53600);
  assert.equal([...after.days.values()].reduce((a, d) => a + d.total, 0), after.total);
  assert.equal(Object.values(after.totals).reduce((a, b) => a + b, 0), after.total);
});

test('blank ledger and calendar boundaries including leap day and six-week months', () => {
  assert.equal(summarizeExpenses([]).total, 0);
  assert.equal(monthDate('2024-02', 31), '2024-02-29');
  assert.equal(monthDate('2026-02', 31), '2026-02-28');
  assert.equal(monthDate('2026-01', 0), '2026-01-01');
  assert.equal(buildCalendarCells('2026-08')[36], 31);
  assert.equal(buildCalendarCells('2026-02').filter(Boolean).length, 28);
});
