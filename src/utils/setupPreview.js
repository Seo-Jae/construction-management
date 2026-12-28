import { buildFloorVisualCells, getCellKey } from './buildingUnits.js';

// Attribute a merged home to its canonical line, even when another line is selected.
export function setupPreview(name, config, selectedLine) {
  const counts = Array.from({ length: config.unitsPerFloor }, () => 0);
  const cells = {};
  for (let floor = 1; floor <= config.floors; floor++) {
    for (const cell of buildFloorVisualCells(config, floor)) {
      if (cell.type !== 'valid') continue;
      const key = getCellKey(name, cell.unitCode);
      if (!cells[key]) counts[cell.canonicalUnitNumber - 1]++;
      const active = selectedLine >= cell.visualStart && selectedLine <= cell.visualEnd;
      cells[key] = {
        label: cell.unitCode, title: name + ' ' + cell.unitCode + '호',
        fontSize: '12px', fontWeight: active ? 700 : 500,
        backgroundColor: active ? '#cce5fb' : '#eaf3fb',
        borderColor: active ? '#4889bb' : '#b8cedf', color: '#163f61',
      };
    }
  }
  return { counts, cells };
}
