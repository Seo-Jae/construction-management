import { newProjectDetails, projectKey } from './signupRequest.js';
import { validateInitialBuildings } from './buildingStartup.js';
import { createSetupSaveChanges } from './buildingSetupPersistence.js';

export function registrationDetails(form, projects) {
  const details = newProjectDetails(form);
  const key = projectKey(details.requested_project_name);
  if (['본사', '전체현장'].includes(key)) throw Error('다른 현장명을 입력해 주세요.');
  if (projects.some(project => projectKey(project.projectName) === key)) {
    throw Error('이미 등록된 현장입니다. 현장 목록에서 확인해 주세요.');
  }
  return details;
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
