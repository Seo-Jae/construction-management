import test from 'node:test';
import assert from 'node:assert/strict';
import { pageLayout, printMode, towerGroups } from '../src/print/layout.js';

test('the active content determines the default paper direction; templates own their page sizes', () => {
  for (const view of ['admin-dashboard', 'progress-daily', 'progress-weekly', 'progress-monthly',
    'option-selection-status', 'option-comparison', 'material-unit-price']) {
    assert.equal(printMode(view), 'document');
  }
  for (const view of ['progress-input', 'progress-multi', 'daily-monthly-workers', 'material-order']) {
    assert.equal(printMode(view), 'landscape');
  }
  assert.equal(printMode('report-approval'), 'portrait');
});

test('paper dimensions, margins and printable width do not depend on window zoom', () => {
  const normal = pageLayout('portrait');
  const rotated = pageLayout('portrait', { orientation: 'landscape', scale: 80 });
  assert.equal(normal.width, rotated.height);
  assert.equal(rotated.width, normal.height);
  assert.equal(rotated.zoom, 0.8);
  assert.deepEqual(pageLayout('portrait', { paper: 'constructor', orientation: 'invalid', scale: 999, margin: -1 }), normal);
  for (const paper of ['A3', 'A4', 'A5', 'Letter', 'Legal']) {
    const full = pageLayout('portrait', { paper, margin: 0, scale: 150 });
    const inset = pageLayout('portrait', { paper, margin: 30, scale: 50 });
    assert.ok(inset.height > inset.width && inset.width > 0 && inset.width < full.width);
    assert.equal(full.zoom, 1.5);
    assert.equal(inset.zoom, 0.5);
  }
});

test('towers stay in visual order with no duplicated buildings, gaps, orphan pages or cut units', () => {
  assert.deepEqual(towerGroups([], 300, 10), []);
  assert.deepEqual(towerGroups([120, 120, 120], 380, 10), [[0, 1, 2]]);
  assert.deepEqual(towerGroups([800, 100, 110], 250, 10), [[0], [1, 2]]);
  assert.deepEqual(towerGroups(Array(7).fill(100), 550, 10), [[0, 1, 2, 3], [4, 5, 6]]);
  for (let count = 1; count <= 80; count++) {
    const widths = Array.from({ length: count }, (_, i) => 75 + (i * 83) % 480);
    for (const limit of [180, 450, 780, 989.5, 2000]) {
      const pages = towerGroups(widths, limit, 12);
      assert.deepEqual(pages.flat(), widths.map((_, index) => index));
      for (const group of pages) {
        assert.ok(group.length);
        const width = group.reduce((sum, index) => sum + widths[index], 0) + (group.length - 1) * 12;
        assert.ok(width <= limit || group.length === 1);
      }
    }
  }
});
