import { matchesRegistration, newProjectDetails, projectKey } from './signupRequest.js';
import { validateInitialBuildings } from './buildingStartup.js';
import { createSetupSaveChanges } from './buildingSetupPersistence.js';

export function registrationDetails(form, projects) {
  const details = newProjectDetails(form);
  const key = projectKey(details.requested_project_name);
  if (['본사', '전체현장'].includes(key)) throw Error('다른 현장명을 입력해 주세요.');
  if (projects.some(project => matchesRegistration(project.projectName, key))) {
    throw Error('이미 등록된 현장입니다. 현장 목록에서 확인해 주세요.');
  }
  return details;
}

// A saved exception with no units is a deliberately vacant floor, not "all units".
export function formatFloorUnits(units) {
  return units.length ? units.join(',') : '없음';
}

export function parseFloorUnits(value) {
  if (value === '없음') return [];
  if (!/^\d+(?:[\s,]+\d+)*$/.test(value)) throw Error('예외층 호수는 숫자 또는 없음으로 입력해 주세요.');
  const units = value.split(/[\s,]+/).map(Number);
  if (units.some(unit => !Number.isSafeInteger(unit) || unit <= 0)) throw Error('예외층 호수를 확인해 주세요.');
  return [...new Set(units)].sort((a,b) => a-b);
}

// admin_save_project_v1 upserts only the supplied buildings. An empty array updates
// registry dates without converting any legacy or per-line geometry.
export function changedBuildingRows(original, buildings, buildConfig) {
  const saved = new Map(original.map(row => [row.clientId, row]));
  const names = new Set();
  const changes = [];
  for (const building of buildings) {
    const name = String(building.buildingName || '').trim();
    if (!name) throw Error('동명을 입력해주세요.');
    if (names.has(name)) throw Error('같은 동명이 중복되어 있습니다. 동명을 확인해주세요.');
    names.add(name);
    const previous = saved.get(building.clientId);
    if (previous === building || (previous && JSON.stringify(previous) === JSON.stringify(building))) continue;
    changes.push({ building_name: name, config_json: buildConfig(building) });
  }
  return changes;
}

// null means an explicit site-only registration. The editor must deliver a complete layout.
export function registrationParams(form, projects, buildings = null) {
  const { requested_project_name: name, start_date, end_date } = registrationDetails(form, projects);
  let rows = [];
  if (buildings !== null) {
    // Stay within the limits enforced on subsequent edits by save_building_setup_v199.
    if (buildings.length > 500) throw Error('한 번에 최대 500개 동까지 등록할 수 있습니다.');
    if (buildings.some(building => [...building.name].length > 80)) throw Error('동명은 80자 이내로 입력해 주세요.');
    validateInitialBuildings(buildings);
    rows = createSetupSaveChanges(buildings).map(({ building_name, config_json }) => ({ building_name, config_json }));
    if (rows.length !== buildings.length) throw Error('신규 현장에 등록할 동 정보를 다시 확인해 주세요.');
  }
  return {
    p_original_project_name: null,
    p_project_name: name,
    p_buildings: rows,
    p_start_date: start_date,
    p_end_date: end_date,
  };
}
