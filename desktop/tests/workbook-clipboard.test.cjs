const assert = require('node:assert/strict');
const test = require('node:test');
const XLSX = require('xlsx');
const { copiedFormulas, readWorkbookClipboard } = require('../workbook-clipboard.cjs');

test('Electron clipboard items preserve Excel formulas, coordinates, and number formats', async () => {
  const book = XLSX.utils.book_new();
  const sheet = { '!ref': 'C2:C3',
    C2: { t: 'n', v: 39, f: 'B2+$A$1+B$3+$B3', z: '#,##0.00' },
    C3: { t: 'n', v: 41, f: 'B3+$B$2+B$2+$B2' },
  };
  XLSX.utils.book_append_sheet(book, sheet, 'Test');
  const data = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  const expected = { row: 2, column: 2, height: 2, width: 1,
    formulas: [[0, 0, '=B2+$A$1+B$3+$B3'], [1, 0, '=B3+$B$2+B$2+$B2']],
    numberMasks: [[0, 0, '#,##0.00']] };
  assert.deepEqual(copiedFormulas(data), expected);
  const formats = new Map([
    ['electron application/osclipboard;format="XML Spreadsheet"', new Blob([Buffer.from('\uFEFF<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"/>\0', 'utf16le')])],
    ['electron application/osclipboard;format="Biff8"', new Blob([data])],
    ['text/plain', new Blob(['39.00\r\n41'])],
    ['text/html', new Blob(['<table><tr><td>39.00</td></tr></table>'])],
  ]);
  const requested = [];
  const clipboard = {
    async read() {
      return [{ types: [...formats.keys()], async getType(type) { requested.push(type); return formats.get(type); } }];
    },
  };
  const source = await readWorkbookClipboard(clipboard, false);
  assert.deepEqual(source.binary, expected);
  assert.match(source.xml, /^<Workbook[^>]+\/>$/);
  assert.equal(source.text, undefined);
  assert.ok(requested.every(type => !type.startsWith('text/')));

  const special = await readWorkbookClipboard(clipboard, true);
  assert.equal(special.text, '39.00\r\n41');
  assert.equal(special.html, '<table><tr><td>39.00</td></tr></table>');
});

test('a missing function name in Biff12 is recovered from the same Biff8 cells', async () => {
  function workbook(name, secondFormula) {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, {
      '!ref': 'D2:D3',
      D2: { t: 'n', v: 8800000, f: name + '("P04",$AW$5:$AW$9,$AX$5:$AX$9,0)' },
      D3: { t: 'n', v: 1, f: secondFormula },
    }, 'Test');
    return new Blob([XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })]);
  }
  const formats = new Map([
    ['electron application/osclipboard;format="Biff12"', workbook('SH33TJSNAME0', '1+0')],
    ['electron application/osclipboard;format="Biff8"', workbook('XLOOKUP', '2-1')],
  ]);
  const clipboard = { async read() { return [{ types: [...formats.keys()], getType: type => formats.get(type) }]; } };
  const { binary } = await readWorkbookClipboard(clipboard, false);
  assert.deepEqual(binary.formulas, [
    [0, 0, '=XLOOKUP("P04",$AW$5:$AW$9,$AX$5:$AX$9,0)'], [1, 0, '=1+0'],
  ]);
});
