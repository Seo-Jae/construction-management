const clipboardLimit = 6 * 1024 * 1024;
const workbookCellLimit = 100_000;

function readFormat(clipboard, format) {
  try {
    const bytes = clipboard.readBuffer(format);
    return bytes.length > 0 && bytes.length <= clipboardLimit ? bytes : null;
  } catch {
    return null;
  }
}

function decodeXml(buffer) {
  if (!buffer) return '';
  const unicode = buffer[0] === 255 && buffer[1] === 254 || buffer[0] === 60 && buffer[1] === 0;
  const text = buffer.toString(unicode ? 'utf16le' : 'utf8').replace(/^\uFEFF|\0+$/g, '');
  return text.includes('urn:schemas-microsoft-com:office:spreadsheet') ? text : '';
}

function copiedFormulas(buffer) {
  if (!buffer || buffer.length < 4) return null;
  const kind = buffer.readUInt32LE(0);
  const workbook = kind === 0xe011cfd0 || kind === 0x04034b50 || [0x0809, 0x0409, 0x0209, 0x0009].includes(kind & 0xffff);
  if (!workbook) return null;
  try {
    // Excel stores original worksheet positions and formula tokens in its binary clipboard formats.
    const XLSX = require('xlsx');
    const book = XLSX.read(buffer, { type: 'buffer', dense: true, cellFormula: true, cellHTML: false, cellText: false, xlfn: true, sheets: 0 });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet?.['!ref']) return null;
    const { s, e } = XLSX.utils.decode_range(sheet['!ref']);
    const height = e.r - s.r + 1;
    const width = e.c - s.c + 1;
    if (height < 1 || width < 1 || height * width > workbookCellLimit) return null;
    const cells = sheet['!data'];
    const formulas = [];
    for (let row = s.r; row <= e.r; row++) {
      const line = cells?.[row];
      if (!line) continue;
      for (let column = s.c; column <= e.c; column++) {
        const cell = line[column];
        if (typeof cell?.f !== 'string' || !cell.f || cell.f.length > 1000) continue;
        formulas.push([row - s.r, column - s.c, '=' + cell.f]);
      }
    }
    return formulas.length ? { row: s.r + 1, column: s.c, height, width, formulas } : null;
  } catch {
    return null;
  }
}

function readWorkbookClipboard(clipboard, includeText) {
  const xml = decodeXml(readFormat(clipboard, 'XML Spreadsheet'));
  const binary = copiedFormulas(readFormat(clipboard, 'Biff12')) ?? copiedFormulas(readFormat(clipboard, 'Biff8'));
  if (!includeText && !xml && !binary) return null;
  const payload = { xml, binary };
  if (includeText) {
    try {
      payload.text = clipboard.readText();
      payload.html = clipboard.readHTML();
    } catch {
      return null;
    }
    if (payload.text.length + payload.html.length > clipboardLimit) return null;
  }
  return payload;
}

module.exports = { copiedFormulas, readWorkbookClipboard };
