import { getCellKey, getUnitType } from './buildingUnits.js';

const PAGE_SIZE = 1000;

const knownType = value => {
  const type = String(value ?? '').trim();
  return type === '미지정' ? '' : type;
};

// The progress register can have more rows than a single response allows.
export async function fetchProjectUnitTypes(client, projectName) {
  const byCell = {};
  if (!projectName) return byCell;
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client.from('project_unit_types')
      .select('building, unit, unit_type')
      .eq('project_name', projectName)
      .order('building', { ascending: true })
      .order('unit', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;

    for (const row of data || []) {
      const building = String(row.building ?? '').trim();
      const unit = String(row.unit ?? '').trim().replace(/호$/, '').trim();
      const type = knownType(row.unit_type);
      if (!building || !unit || !type) continue;
      const key = getCellKey(/^\d+$/.test(building) ? building + '동' : building,
        /^\d+$/.test(unit) ? String(Number(unit)) : unit);
      byCell[key] = type;
    }
    if (!data || data.length < PAGE_SIZE) return byCell;
  }
}

// Keep explicit type edits in option files. Empty cells and "미지정" are not overrides.
export function resolveUnitType(config, floor, visualStart, registeredType, savedType) {
  return knownType(savedType) || knownType(getUnitType(config, floor, visualStart)) ||
    knownType(registeredType) || '미지정';
}
