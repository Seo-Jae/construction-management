// These are the first input rows of the six paired sections in 주간업무보고.xlsx.
export const WEEKLY_SECTIONS = [
  { title: '공무사항', subtitle: '(기성, 공무)', currentKey: 'publicCurrent', nextKey: 'publicNext', row: 19, count: 3 },
  { title: '공정사항', currentKey: 'progressCurrent', nextKey: 'progressNext', row: 23, count: 3 },
  { title: '회의내용', currentKey: 'meetingCurrent', nextKey: 'meetingNext', row: 27, count: 3 },
  { title: '지시사항', currentKey: 'directiveCurrent', nextKey: 'directiveNext', row: 31, count: 3 },
  { title: '자재 반입계획', currentKey: 'materialCurrent', nextKey: 'materialNext', row: 35, count: 3 },
  { title: '특이사항', subtitle: '(안전 등)', currentKey: 'specialCurrent', nextKey: 'specialNext', row: 39, count: 5 },
];

export const WEEKLY_EXCEL_INPUT_MAP = Object.fromEntries(
  WEEKLY_SECTIONS.flatMap(({ currentKey, nextKey, row, count }) => [
    [currentKey, Array.from({ length: count }, (_, i) => 'B' + (row + i))],
    [nextKey, Array.from({ length: count }, (_, i) => 'E' + (row + i))],
  ]),
);

export const MAX_HIGHLIGHTS = 10;

export function readWeeklyForm(saved) {
  return Object.fromEntries(Object.entries(WEEKLY_EXCEL_INPUT_MAP).map(([key, cells]) => {
    const values = Array.isArray(saved?.[key]) ? saved[key] : [];
    return [key, cells.map((_, i) => String(values[i] ?? ''))];
  }));
}

export function visibleLineCount(form, { currentKey, nextKey, count }) {
  for (let i = count - 1; i > 0; i--) {
    if (form[currentKey][i] || form[nextKey][i]) return i + 1;
  }
  return 1;
}

export function readHighlights(form, ids) {
  const lines = [];
  for (const id of new Set(Array.isArray(ids) ? ids : [])) {
    const [key, index] = String(id).split(':');
    if (!Array.isArray(form[key]) || id !== key + ':' + Number(index)) continue;
    const text = form[key][index];
    if (typeof text === 'string' && text.trim()) {
      lines.push({ id, text: text.trim() });
      if (lines.length === MAX_HIGHLIGHTS) break;
    }
  }
  return lines;
}

// Some completed reports predate line IDs. Their stored text is already in report order.
export function savedWeeklyHighlights(payload) {
  if (Array.isArray(payload?.nextWeekHighlights)) {
    return payload.nextWeekHighlights.slice(0, MAX_HIGHLIGHTS).map(text => String(text ?? ''));
  }
  return readHighlights(readWeeklyForm(payload?.form), payload?.highlightedLineIds).map(line => line.text);
}

export function writeWeeklyForm(worksheet, form, highlights) {
  for (let i = 0; i < MAX_HIGHLIGHTS; i++) {
    worksheet.getCell('E' + (8 + i)).value = highlights[i] || '';
  }
  for (const [key, addresses] of Object.entries(WEEKLY_EXCEL_INPUT_MAP)) {
    const values = Array.isArray(form?.[key]) ? form[key] : [];
    addresses.forEach((address, i) => {
      worksheet.getCell(address).value = values[i] || '';
    });
  }
}
