import { getBuildingCellKeys } from './buildingUnits.js';

// null follows the entire site, including new buildings. Only the view is filtered.
export function visibleBuildings(entries, names) {
  if (!names) return entries;
  const visible = entries.filter(([building]) => names.includes(building));
  return visible.length ? visible : entries;
}

export const optionColors = ['#2176c2', '#df7919', '#098773', '#8758b6', '#c44756', '#698230'];

export function optionSummary(entries, doc, options, comparison, allOnly) {
  const counts = new Map(doc.optionNames.map(name => [name, 0]));
  const towers = [];
  let total = 0, withOptions = 0, any = 0, all = 0, shown = 0;
  for (const [building, config] of entries) {
    const cells = {};
    let matches = 0;
    for (const key of getBuildingCellKeys(building, config)) {
      const selected = doc.units[key]?.selectedOptions || [];
      const hits = options.map(name => selected.includes(name));
      const some = hits.some(Boolean);
      const every = hits.length > 0 && hits.every(Boolean);
      const highlighted = comparison ? (allOnly ? every : some) : (options.length ? some : selected.length > 0);
      const unit = doc.unitInfo[key]?.unit || key.slice(key.lastIndexOf('-') + 1);
      total++;
      if (selected.length) withOptions++;
      if (some) any++;
      if (every) all++;
      if (highlighted) matches++;
      for (const name of selected) {
        if (counts.has(name)) counts.set(name, counts.get(name) + 1);
      }
      cells[key] = {
        label: unit,
        title: building + ' ' + unit + '호 · ' + (selected.join(', ') || '선택 없음'),
        fontSize: '11px',
        fontWeight: highlighted ? 700 : 400,
        backgroundColor: highlighted ? '#cce3f7' : '#fff',
        borderColor: highlighted ? '#98bfe1' : '#d1e0ed',
        color: highlighted ? '#102f4b' : '#5a7691',
        segments: comparison ? hits.map((hit, i) => ({
          active: highlighted && hit,
          color: optionColors[i] + '70',
        })) : undefined,
      };
    }
    shown += matches;
    towers.push({ building, config, cells, matches });
  }
  return { towers, counts, total, withOptions, any, all, shown };
}

// Compare with the last saved file even when a second upload replaces the preview.
export function optionChanges(previous, next) {
  const changes = [];
  for (const [key, info] of Object.entries(next.unitInfo)) {
    const before = previous.units[key]?.selectedOptions || [];
    const after = next.units[key]?.selectedOptions || [];
    const added = after.filter(name => !before.includes(name));
    const removed = before.filter(name => !after.includes(name));
    const oldInfo = previous.unitInfo[key];
    const renamed = oldInfo && ['building', 'unit', 'unitType'].some(field => oldInfo[field] !== info[field]);
    if (added.length || removed.length || renamed) changes.push({ key, added, removed, renamed });
  }
  return changes;
}

// A preset stores the comparison order, never a copy of the visible households.
export function updateComparisonPresets(presets, { id, name, optionNames }, userId, now) {
  if (id) return presets.filter(row => row.id !== id);
  const trimmed = name.trim();
  const existing = presets.find(row => row.name.toLowerCase() === trimmed.toLowerCase());
  if (!existing && presets.length >= 50) throw new Error('저장한 묶음이 50개입니다. 사용하지 않는 묶음을 먼저 삭제해 주세요.');
  const preset = {
    id: existing?.id || globalThis.crypto?.randomUUID?.() || 'comparison-preset-' + Date.now(),
    name: trimmed, optionNames,
    createdAt: existing?.createdAt || now, updatedAt: now, updatedBy: userId,
  };
  return existing
    ? presets.map(row => row.id === existing.id ? preset : row)
    : [preset, ...presets];
}
