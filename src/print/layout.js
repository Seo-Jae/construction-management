// Millimetres and CSS pixels. The screen zoom and window dimensions are never paper dimensions.
export const paperSizes = { A3: [297, 420], A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
export const defaultLayout = { paper: 'A4', margin: 10, scale: 100 };

const wide = new Set([
  'main', 'organization-chart', 'daily-monthly-workers', 'daily-cumulative-workers', 'labor-contract',
  'progress-input', 'progress-multi', 'option-insulation-status', 'statement-board',
  'material-order', 'material-input-status', 'material-master', 'material-takeoff',
  'payment-claim', 'payment-contract-mapping', 'drawing-quantity',
]);

// These views provide their own sheets, page sizes or workbook popups.
const dedicated = new Set([
  'admin-dashboard', 'progress-daily', 'progress-weekly', 'progress-monthly',
  'option-selection-status', 'option-comparison', 'material-unit-price',
]);

export function printMode(view) {
  if (dedicated.has(view)) return 'document';
  return wide.has(view) ? 'landscape' : 'portrait';
}

export function pageLayout(orientation, value = {}) {
  const paper = Object.hasOwn(paperSizes, value.paper) ? value.paper : defaultLayout.paper;
  const direction = ['portrait', 'landscape'].includes(value.orientation) ? value.orientation : orientation;
  const margin = Number.isInteger(value.margin) && value.margin >= 0 && value.margin <= 30 ? value.margin : defaultLayout.margin;
  const scale = Number.isInteger(value.scale) && value.scale >= 50 && value.scale <= 150 ? value.scale : defaultLayout.scale;
  const [short, long] = paperSizes[paper];
  const pixels = mm => Math.floor((mm - margin * 2) * 96 / 25.4) - 4; // Chromium rounds edges separately
  const [width, height] = direction === 'landscape' ? [pixels(long), pixels(short)] : [pixels(short), pixels(long)];
  return { paper, direction, margin, zoom: scale / 100, width, height };
}

// Keep adjacent towers together when they fit. A single very wide tower is scaled as a unit.
function pack(widths, limit, gap) {
  const groups = [];
  let occupied = 0;
  for (const [index, width] of widths.entries()) {
    if (!index || occupied + gap + width > limit) {
      groups.push([]);
      occupied = 0;
    }
    groups.at(-1).push(index);
    occupied += (occupied ? gap : 0) + width;
  }
  return groups;
}

export function towerGroups(widths, limit, gap) {
  const groups = pack(widths, limit, gap);
  if (groups.length < 2) return groups;
  // Keep both the print order and page count while avoiding a nearly empty last page.
  let high = Math.floor(limit);
  let low = Math.min(high, Math.max(...widths));
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (pack(widths, middle, gap).length > groups.length) low = middle + 1;
    else high = middle;
  }
  return pack(widths, high, gap);
}
