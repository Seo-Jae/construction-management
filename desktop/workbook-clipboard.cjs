const clipboardLimit = 6 * 1024 * 1024;
const workbookCellLimit = 100_000;

const osFormat = name => `electron application/osclipboard;format="${name}"`;

async function readFormat(item, type) {
  if (!item?.types.includes(type)) return null;
  try {
    const blob = await item.getType(type);
    return blob.size > 0 && blob.size <= clipboardLimit ? Buffer.from(await blob.arrayBuffer()) : null;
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
    const book = XLSX.read(buffer, { type: 'buffer', dense: true, cellFormula: true, cellHTML: false, cellText: false, cellNF: true, xlfn: true, sheets: 0 });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet?.['!ref']) return null;
    const { s, e } = XLSX.utils.decode_range(sheet['!ref']);
    const height = e.r - s.r + 1;
    const width = e.c - s.c + 1;
    if (height < 1 || width < 1 || height * width > workbookCellLimit) return null;
    const cells = sheet['!data'];
    const formulas = [];
    const numberMasks = [];
    for (let row = s.r; row <= e.r; row++) {
      const line = cells?.[row];
      if (!line) continue;
      for (let column = s.c; column <= e.c; column++) {
        const cell = line[column];
        if (typeof cell?.f === 'string' && cell.f && cell.f.length <= 1000) {
          formulas.push([row - s.r, column - s.c, '=' + cell.f]);
        }
        if (typeof cell?.z === 'string' && cell.z !== 'General' && cell.z.length <= 128) {
          numberMasks.push([row - s.r, column - s.c, cell.z]);
        }
      }
    }
    if (!formulas.length && !numberMasks.length) return null;
    return { row: s.r + 1, column: s.c, height, width, formulas, ...(numberMasks.length ? { numberMasks } : {}) };
  } catch {
    return null;
  }
}

async function readCopiedWorkbook(item, biff12) {
  const modern = copiedFormulas(biff12);
  // Excel can omit the name table in Biff12 while keeping the function names in Biff8.
  const missingName = /\bSH33TJSNAME\d+\b/;
  if (modern?.formulas.length && modern.formulas.every(([, , formula]) => !missingName.test(formula))) return modern;
  const legacy = copiedFormulas(await readFormat(item, osFormat('Biff8')));
  if (!modern || !legacy) return modern ?? legacy;
  if (modern.row !== legacy.row || modern.column !== legacy.column ||
      modern.height !== legacy.height || modern.width !== legacy.width) return modern;

  const formulas = new Map(legacy.formulas.map(cell => [cell[0] + ':' + cell[1], cell]));
  for (const cell of modern.formulas) {
    const key = cell[0] + ':' + cell[1];
    if (!missingName.test(cell[2]) || !formulas.has(key)) formulas.set(key, cell);
  }
  return { ...legacy, ...modern, formulas: [...formulas.values()] };
}

async function readWorkbookClipboard(clipboard, includeText) {
  try {
    const [item] = await clipboard.read();
    if (!item) return null;
    const [xmlBytes, biff12, text, html] = await Promise.all([
      readFormat(item, osFormat('XML Spreadsheet')),
      readFormat(item, osFormat('Biff12')),
      includeText ? readFormat(item, 'text/plain') : null,
      includeText ? readFormat(item, 'text/html') : null,
    ]);
    const xml = decodeXml(xmlBytes);
    const binary = await readCopiedWorkbook(item, biff12);
    if (!includeText) return xml || binary ? { xml, binary } : null;
    if ((text?.length ?? 0) + (html?.length ?? 0) > clipboardLimit) return null;
    return { xml, binary, text: text?.toString('utf8') ?? '', html: html?.toString('utf8') ?? '' };
  } catch {
    return null;
  }
}

module.exports = { copiedFormulas, readWorkbookClipboard };
