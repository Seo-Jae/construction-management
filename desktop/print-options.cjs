const standardPapers = {
  A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420],
  A4: [210, 297], A5: [148, 210], A6: [105, 148],
  Letter: [215.9, 279.4], Legal: [215.9, 355.6], Tabloid: [279.4, 431.8],
};

function paperFromPage({ width, height }) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('문서의 인쇄 용지 크기를 확인할 수 없습니다.');
  }
  const landscape = width > height;
  const short = Math.min(width, height) * 25.4 / 96;
  const long = Math.max(width, height) * 25.4 / 96;
  // The PDF viewer reports rounded CSS pixels. Named media selects the matching printer tray.
  const match = Object.entries(standardPapers).find(([, [w, h]]) =>
    Math.abs(short - w) <= 1 && Math.abs(long - h) <= 1);
  const pageSize = match?.[0] ?? { width: Math.round(short * 1000), height: Math.round(long * 1000) };
  const label = match?.[0] ?? `${Math.round(short)} × ${Math.round(long)} mm`;
  return { pageSize, landscape, label };
}

function printOptions(settings, printers, pageCount, paper) {
  if (!settings || !printers.some(printer => printer.name === settings.deviceName)) throw new Error('프린터를 선택해주세요.');
  const copies = Number(settings.copies);
  if (!Number.isInteger(copies) || copies < 1 || copies > 999) throw new Error('인쇄 매수는 1~999 사이로 입력해주세요.');
  if (!['simplex', 'longEdge', 'shortEdge'].includes(settings.duplexMode)) throw new Error('양면 인쇄 설정을 확인해주세요.');
  const ranges = [];
  const pages = String(settings.pages || '').trim();
  if (pages.length > 500) throw new Error('페이지 범위가 너무 깁니다.');
  if (pages) for (const part of pages.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const from = Number(match?.[1]), to = Number(match?.[2] || match?.[1]);
    if (!match || from < 1 || to < from || to > pageCount) throw new Error(`페이지는 1~${pageCount} 사이로 입력해주세요. (예: 1-3, 5)`);
    ranges.push({ from: from - 1, to: to - 1 });
  }
  ranges.sort((a, b) => a.from - b.from);
  const merged = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.from <= last.to + 1) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return { silent: true, deviceName: settings.deviceName, copies, duplexMode: settings.duplexMode,
    color: settings.color !== false, printBackground: true, landscape: paper.landscape, pageSize: paper.pageSize,
    margins: { marginType: 'printableArea' }, collate: true,
    ...(merged.length ? { pageRanges: merged } : {}) };
}
function pageSettings(value) {
  const { paper, orientation, margin, scale } = value || {};
  if (!['A3', 'A4', 'A5', 'Letter', 'Legal'].includes(paper) ||
      !['portrait', 'landscape'].includes(orientation) ||
      !Number.isInteger(margin) || margin < 0 || margin > 30 ||
      !Number.isInteger(scale) || scale < 50 || scale > 150) {
    throw new Error('용지와 방향, 여백(0~30mm), 배율(50~150%)을 확인하세요.');
  }
  return { paper, orientation, margin, scale };
}
module.exports = { paperFromPage, printOptions, pageSettings };
