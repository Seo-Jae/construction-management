const assert = require('node:assert/strict');
const test = require('node:test');
const XLSX = require('xlsx');
const { copiedFormulas, readWorkbookClipboard } = require('../workbook-clipboard.cjs');

test('native workbook clipboard keeps the source coordinates and Excel formula', () => {
  const book = XLSX.utils.book_new();
  const sheet = { '!ref': 'C2:C3',
    C2: { t: 'n', v: 39, f: 'B2+$A$1+B$3+$B3' },
    C3: { t: 'n', v: 41, f: 'B3+$B$2+B$2+$B2' },
  };
  XLSX.utils.book_append_sheet(book, sheet, 'Test');
  const data = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  const expected = { row: 2, column: 2, height: 2, width: 1,
    formulas: [[0, 0, '=B2+$A$1+B$3+$B3'], [1, 0, '=B3+$B$2+B$2+$B2']] };
  assert.deepEqual(copiedFormulas(data), expected);
  const clipboard = {
    readBuffer(kind) {
      if (kind === 'XML Spreadsheet')return Buffer.from('\uFEFF<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"/>\0', 'utf16le');
      if (kind === 'Biff8')return data;
      return Buffer.alloc(0);
    },
    readText() { throw new Error('Native paste must not request a second copy of the text'); },
  };
  const source = readWorkbookClipboard(clipboard, false);
  assert.deepEqual(source.binary, expected);
  assert.match(source.xml, /^<Workbook[^>]+\/>$/);
  assert.equal(source.text, undefined);
});
