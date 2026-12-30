const { test } = require('node:test');
const assert = require('node:assert/strict');
const { paperFromPage, printOptions, pageSettings } = require('../print-options.cjs');
const printers = [{ name: 'test-device' }];
const settings = { deviceName: 'test-device', copies: 2, pages: '4-5, 1-3, 3', color: false, duplexMode: 'longEdge' };
const a3 = paperFromPage({ width: 1588, height: 1123 });
const a4 = paperFromPage({ width: 794, height: 1123 });
test('only supported page settings reach a new PDF, without extra command fields', () => {
  for (const paper of ['A3', 'A4', 'A5', 'Letter', 'Legal']) {
    for (const orientation of ['portrait', 'landscape']) {
      const layout = { paper, orientation, margin: 0, scale: 50 };
      assert.deepEqual(pageSettings({ ...layout, copies: 12, deviceName: 'ignored' }), layout);
      assert.equal(pageSettings({ ...layout, margin: 30, scale: 150 }).scale, 150);
    }
  }
  const valid = { paper: 'A4', orientation: 'portrait', margin: 10, scale: 100 };
  for (const change of [{ paper: 'B4' }, { orientation: 'auto' }, { margin: -1 }, { margin: 31 },
    { margin: 0.5 }, { scale: '100' }, { scale: 49 }, { scale: 151 }, { scale: NaN }]) {
    assert.throws(() => pageSettings({ ...valid, ...change }));
  }
  assert.throws(() => pageSettings(null));
});
test('print request uses the chosen device without the unsupported system preview', () => {
  const value = printOptions(settings, printers, 5, a3);
  assert.equal(value.silent, true);
  assert.equal(value.deviceName, 'test-device');
  assert.equal(value.copies, 2);
  assert.equal(value.landscape, true);
  assert.equal(value.pageSize, 'A3');
  assert.deepEqual(value.margins, { marginType: 'printableArea' });
  assert.equal(value.color, false);
  assert.deepEqual(value.pageRanges, [{ from: 0, to: 4 }]);
});
test('portrait A4 and custom dimensions are passed in printer units', () => {
  assert.deepEqual(a4, { pageSize: 'A4', landscape: false, label: 'A4' });
  const value = printOptions(settings, printers, 5, a4);
  assert.equal(value.landscape, false);
  assert.equal(value.pageSize, 'A4');
  assert.deepEqual(paperFromPage({ width: 960, height: 480 }), {
    pageSize: { width: 127000, height: 254000 }, landscape: true, label: '127 × 254 mm',
  });
  assert.throws(() => paperFromPage({ width: NaN, height: 480 }));
});
test('all pages omit a page filter and disjoint ranges retain their boundaries', () => {
  assert.equal(printOptions({ ...settings, pages: '' }, printers, 5, a4).pageRanges, undefined);
  assert.deepEqual(printOptions({ ...settings, pages: '1, 3-4' }, printers, 5, a4).pageRanges, [{ from: 0, to: 0 }, { from: 2, to: 3 }]);
});
test('invalid printer, copy counts and page ranges never reach the spooler', () => {
  for (const pages of ['0', '6', '3-1', '1,', 'NaN', '1.2']) assert.throws(() => printOptions({ ...settings, pages }, printers, 5, a4));
  for (const copies of [0, -1, 1.5, 1000, NaN]) assert.throws(() => printOptions({ ...settings, copies }, printers, 5, a4));
  assert.throws(() => printOptions({ ...settings, deviceName: 'unknown' }, printers, 5, a4));
  assert.throws(() => printOptions(settings, [], 5, a4));
});
