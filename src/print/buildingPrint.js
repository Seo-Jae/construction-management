import { towerGroups } from './layout.js';
import { element } from './tables.js';

// These are diagrams, not data tables. A unit is a button on the input screen
// and a set of coloured layers on the comparison screen. Keep the actual cells.
export function captureBuildings(source) {
  const buildings = source.querySelector('.pc-buildings, [data-print-buildings]');
  if (!buildings?.childElementCount) return null;
  return {
    input: !!source.querySelector('.pc-input'),
    stat: source.querySelector('.pc-stats')?.cloneNode(true),
    info: source.querySelector('.pc-grid > .pc-head')?.cloneNode(true),
    date: source.querySelector('.pc-date')?.textContent.trim(),
    buildings: buildings.cloneNode(true),
  };
}

export function appendBuildings({ input, stat, info, date, buildings }, sheet, heading, page) {
  const header = heading.cloneNode(true);
  if (date) header.lastElementChild.append('　' + date);
  const makePage = () => {
    const map = element('section', 'paper-map ' + (input ? 'pc-input' : 'pc-multi'));
    map.append(header.cloneNode(true));
    if (stat) map.append(stat.cloneNode(true));
    if (info) map.append(info.cloneNode(true));
    map.querySelectorAll('.pc-drag-hint,svg,.MuiTouchRipple-root').forEach(el => el.remove());
    const row = element('div', 'pc-buildings');
    map.append(row);
    sheet.append(map);
    return { map, row };
  };
  const { map, row } = makePage();
  const towers = Array.from(buildings.children, tower => tower.cloneNode(true));
  row.append(...towers);
  row.querySelectorAll('.MuiTouchRipple-root,[data-print-exclude]').forEach(node => node.remove());
  // Measurements are taken on the detached-from-layout print copy at 100%,
  // independent of window height, scroll position, selection or UI zoom.
  const widths = towers.map(tower => tower.offsetWidth);
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const groups = towerGroups(widths, (page.width - 6) / (0.67 * page.zoom), gap);
  row.replaceChildren();
  for (const [index, group] of groups.entries()) {
    const current = index ? makePage() : { map, row };
    current.row.append(...group.map(i => towers[i]));
    if (groups.length > 1) current.map.querySelector('.paper-title small').append('　' + (index + 1) + ' / ' + groups.length);
    const width = group.reduce((sum, i) => sum + widths[i], 0) + gap * (group.length - 1);
    let scale = Math.min(page.zoom, page.width / (width + 4));
    // The number of legend rows also depends on the available width.
    current.map.style.width = Math.floor(page.width / scale) + 'px';
    scale = Math.min(scale, page.height / (current.map.scrollHeight + 5), page.width / (current.map.scrollWidth + 3));
    current.map.style.width = Math.floor(page.width / scale) + 'px';
    current.map.style.zoom = String(scale);
  }
}
