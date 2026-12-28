import { countUniqueUnits } from './buildingUnits.js';

export function buildingStartup({ role, organization, project, home, accessReady, canSetUp, ready, failed, units }) {
  if (role !== '담당자' || organization === '본사' || !home || home === '본사' || home === '전체현장') return 'ready';
  if (!accessReady) return 'checking';
  if (!project || project !== home || canSetUp === false) return 'ready';
  if (failed) return 'retry';
  if (!ready) return 'checking';
  if (units > 0) return 'ready';
  if (canSetUp !== true) return 'retry';
  return 'required';
}

export function validateInitialBuildings(buildings) {
  if (!buildings.length) throw new Error('동 명칭과 라인별 최고층을 입력해 주세요.');
  if (!buildings.some(({config}) => countUniqueUnits(config) > 0)) {
    throw new Error('등록할 세대가 없습니다. 최고층과 필로티, 세대 제외 설정을 확인해 주세요.');
  }
}
