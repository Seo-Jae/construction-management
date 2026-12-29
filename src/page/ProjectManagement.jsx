import { LEGACY_PROJECT_SCHEDULES } from '../utils/legacyProjectSchedules.js';
import DashboardToast from '../components/DashboardToast.jsx';
import BuildingInitialSetupDialog from '../components/BuildingInitialSetupDialog.jsx';
import ProjectCreateDialog from '../components/ProjectCreateDialog.jsx';
// v52.48.5.44.8 현장 시작일·종료일 관리 + Dashboard/Main 연동
// v52.48.5.44.2 현장삭제 비밀번호확인 + 층별 타입예외
// v52.48.5.44.1 현장관리 동별 호별 타입
// v52.48.5.44 최고관리자 현장관리
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ApartmentRoundedIcon from '@mui/icons-material/ApartmentRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import SaveRoundedIcon from '@mui/icons-material/SaveRounded';
import { supabase } from '../supabaseClient';
import SystemRefreshButton from '../components/SystemRefreshButton.jsx';
import { countUniqueUnits } from '../utils/buildingUnits.js';

const EMPTY_MESSAGE = null;



const normalizeProjectDate = (value) => {
  const text = String(value || '').trim();

  if (!text) return '';

  const normalized = text.replace(/\./g, '-');

  return /^\d{4}-\d{2}-\d{2}$/.test(normalized)
    ? normalized
    : '';
};

const getProjectDatesFromBuildings = (
  projectName,
  buildings,
) => {
  const configs = (
    Array.isArray(buildings) ? buildings : []
  ).map((building) => (
    building?.rawConfig &&
    typeof building.rawConfig === 'object' &&
    !Array.isArray(building.rawConfig)
      ? building.rawConfig
      : {}
  ));

  const configuredStartDate = configs
    .map((config) =>
      normalizeProjectDate(
        config.projectStartDate ||
          config.project_start_date ||
          config.startDate ||
          config.start_date,
      ),
    )
    .find(Boolean);

  const configuredEndDate = configs
    .map((config) =>
      normalizeProjectDate(
        config.projectEndDate ||
          config.project_end_date ||
          config.endDate ||
          config.end_date,
      ),
    )
    .find(Boolean);

  const legacy =
    LEGACY_PROJECT_SCHEDULES[projectName] || {};

  return {
    startDate:
      configuredStartDate ||
      normalizeProjectDate(legacy.startDate),
    endDate:
      configuredEndDate ||
      normalizeProjectDate(legacy.endDate),
  };
};

const safeObject = (value) => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch (_error) {
      return {};
    }
  }
  return {};
};

const parsePositiveInteger = (value, label) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`${label}은(는) 1 이상의 정수로 입력해주세요.`);
  }
  return number;
};

const parseNumberList = (value) => {
  const normalized = String(value || '').trim();
  if (!normalized) return [];

  return [...new Set(
    normalized
      .split(/[\s,]+/)
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item > 0),
  )].sort((first, second) => first - second);
};

const formatNumberList = (value) => (
  Array.isArray(value)
    ? value
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item > 0)
        .sort((first, second) => first - second)
        .join(',')
    : ''
);

const parseExceptionsText = (value) => {
  const text = String(value || '').trim();
  if (!text) return {};

  const result = {};
  const segments = text
    .split(/[;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  segments.forEach((segment) => {
    const matched = segment.match(/^(\d+)\s*(?:=|:)\s*(.+)$/);
    if (!matched) {
      throw new Error(
        `예외층 형식이 올바르지 않습니다: "${segment}" · 예: 21=1,2,3; 22=1,2,3`,
      );
    }

    const floor = Number(matched[1]);
    const units = parseNumberList(matched[2]);

    if (!Number.isInteger(floor) || floor <= 0 || units.length === 0) {
      throw new Error(
        `예외층 값이 올바르지 않습니다: "${segment}"`,
      );
    }

    result[floor] = { units };
  });

  return result;
};

const formatExceptions = (value) => {
  const source = safeObject(value);

  return Object.entries(source)
    .map(([floor, config]) => ({
      floor: Number(floor),
      units: Array.isArray(config?.units) ? config.units : [],
    }))
    .filter((item) => Number.isInteger(item.floor) && item.floor > 0)
    .sort((first, second) => first.floor - second.floor)
    .map((item) => `${item.floor}=${formatNumberList(item.units)}`)
    .join('; ');
};

const normalizeUnitTypes = (value) => {
  const source = safeObject(value);

  return Object.fromEntries(
    Object.entries(source)
      .map(([unitNumber, typeName]) => [
        String(Number(unitNumber)),
        String(typeName ?? '').trim(),
      ])
      .filter(([unitNumber, typeName]) => (
        Number.isInteger(Number(unitNumber))
        && Number(unitNumber) > 0
        && Boolean(typeName)
      )),
  );
};

const normalizeFloorUnitTypes = (value) => {
  const source = safeObject(value);
  const normalized = {};

  Object.entries(source).forEach(([floorKey, unitMap]) => {
    const floor = Number(floorKey);
    if (!Number.isInteger(floor) || floor <= 0) return;

    const units = normalizeUnitTypes(unitMap);
    if (Object.keys(units).length > 0) {
      normalized[String(floor)] = units;
    }
  });

  return normalized;
};

const floorUnitTypesToOverrides = (value) => {
  const source = normalizeFloorUnitTypes(value);
  const rows = [];

  Object.entries(source)
    .sort(([first], [second]) => Number(first) - Number(second))
    .forEach(([floor, unitMap]) => {
      Object.entries(unitMap)
        .sort(([first], [second]) => Number(first) - Number(second))
        .forEach(([unitNumber, typeName], index) => {
          rows.push({
            clientId: `floor-type-${floor}-${unitNumber}-${index}`,
            floor: String(floor),
            unitNumber: String(unitNumber),
            typeName: String(typeName || ''),
          });
        });
    });

  return rows;
};

const createFloorTypeOverride = (building) => ({
  clientId: `new-floor-type-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  floor: String(
    Number.isInteger(Number(building?.floors)) && Number(building?.floors) > 0
      ? Number(building.floors)
      : '',
  ),
  unitNumber: '1',
  typeName: '',
});

const createEmptyBuilding = (index = 0) => ({
  clientId: `new-${Date.now()}-${index}-${Math.random().toString(16).slice(2)}`,
  persisted: false,
  buildingName: `${101 + index}동`,
  floors: '1',
  unitsPerFloor: '4',
  pilotiFloorsText: '1',
  exceptionsText: '',
  unitTypes: {},
  floorUnitTypeOverrides: [],
  rawConfig: {},
});

const normalizeBuilding = (row, index) => {
  const rawConfig = safeObject(row?.config_json ?? row?.configJson);

  return {
    clientId: `saved-${String(row?.building_name || row?.buildingName || index)}`,
    persisted: true,
    buildingName: String(row?.building_name || row?.buildingName || '').trim(),
    floors: String(rawConfig.floors ?? ''),
    unitsPerFloor: String(rawConfig.unitsPerFloor ?? ''),
    pilotiFloorsText: formatNumberList(rawConfig.pilotiFloors),
    exceptionsText: formatExceptions(rawConfig.exceptions),
    unitTypes: normalizeUnitTypes(rawConfig.unitTypes),
    floorUnitTypeOverrides: floorUnitTypesToOverrides(rawConfig.floorUnitTypes),
    rawConfig,
  };
};

const normalizeProjects = (value) => (
  (Array.isArray(value) ? value : [])
    .map((item) => {
      const projectName = String(
        item?.project_name ||
          item?.projectName ||
          '',
      ).trim();

      const buildings = (
        Array.isArray(item?.buildings)
          ? item.buildings
          : []
      )
        .map(normalizeBuilding)
        .filter(
          (building) =>
            building.buildingName,
        );

      const projectDates =
        getProjectDatesFromBuildings(
          projectName,
          buildings,
        );

      return {
        projectName,
        startDate:
          Object.hasOwn(item,'start_date') ? normalizeProjectDate(item.start_date) : projectDates.startDate,
        endDate:
          Object.hasOwn(item,'end_date') ? normalizeProjectDate(item.end_date) : projectDates.endDate,
        buildings,
      };
    })
    .filter((item) => item.projectName)
    .sort((first, second) =>
      first.projectName.localeCompare(
        second.projectName,
        'ko',
        { numeric: true },
      ),
    )
);

const buildConfig = (building) => {
  const floors = parsePositiveInteger(building.floors, `${building.buildingName || '동'} 최고층`);
  const unitsPerFloor = parsePositiveInteger(
    building.unitsPerFloor,
    `${building.buildingName || '동'} 기준 호수/층`,
  );
  const pilotiFloors = parseNumberList(building.pilotiFloorsText);
  const exceptions = parseExceptionsText(building.exceptionsText);
  const unitTypes = Object.fromEntries(
    Object.entries(normalizeUnitTypes(building.unitTypes))
      .filter(([unitNumber]) => Number(unitNumber) <= unitsPerFloor),
  );

  Object.keys(exceptions).forEach((floorKey) => {
    const floor = Number(floorKey);
    if (floor > floors) {
      throw new Error(`${building.buildingName} 예외층 ${floor}층이 최고층 ${floors}층보다 큽니다.`);
    }
    const invalidUnit = exceptions[floorKey].units.find((unit) => unit > unitsPerFloor);
    if (invalidUnit) {
      throw new Error(
        `${building.buildingName} ${floor}층의 ${invalidUnit}호가 기준 호수/층 ${unitsPerFloor}를 초과합니다.`,
      );
    }
  });

  const invalidPilotiFloor = pilotiFloors.find((floor) => floor > floors);
  if (invalidPilotiFloor) {
    throw new Error(
      `${building.buildingName} 필로티층 ${invalidPilotiFloor}층이 최고층 ${floors}층보다 큽니다.`,
    );
  }

  const floorUnitTypes = {};
  const seenFloorUnitTypes = new Set();

  (Array.isArray(building.floorUnitTypeOverrides)
    ? building.floorUnitTypeOverrides
    : []
  ).forEach((item, index) => {
    const floor = Number(item?.floor);
    const unitNumber = Number(item?.unitNumber);
    const typeName = String(item?.typeName || '').trim();

    if (!Number.isInteger(floor) || floor <= 0 || floor > floors) {
      throw new Error(
        `${building.buildingName} 층별 타입 예외 ${index + 1}번의 층을 1~${floors} 범위로 입력해주세요.`,
      );
    }

    if (!Number.isInteger(unitNumber) || unitNumber <= 0 || unitNumber > unitsPerFloor) {
      throw new Error(
        `${building.buildingName} ${floor}층 타입 예외의 호수를 1~${unitsPerFloor} 범위로 입력해주세요.`,
      );
    }

    if (!typeName) {
      throw new Error(
        `${building.buildingName} ${floor}층 ${unitNumber}호의 변경 타입을 입력해주세요.`,
      );
    }

    const floorException = exceptions[String(floor)] || exceptions[floor] || null;
    const activeUnits = Array.isArray(floorException?.units) ? floorException.units : [];
    if (floorException && !activeUnits.includes(unitNumber)) {
      throw new Error(
        `${building.buildingName} ${floor}층 ${unitNumber}호는 예외층 설정상 존재하지 않는 세대입니다.`,
      );
    }

    const isPilotiFloor = pilotiFloors.includes(floor);
    if (isPilotiFloor && (!floorException || !activeUnits.includes(unitNumber))) {
      throw new Error(
        `${building.buildingName} ${floor}층 ${unitNumber}호는 필로티 설정상 존재하지 않는 세대입니다.`,
      );
    }

    const duplicateKey = `${floor}:${unitNumber}`;
    if (seenFloorUnitTypes.has(duplicateKey)) {
      throw new Error(
        `${building.buildingName} ${floor}층 ${unitNumber}호의 타입 예외가 중복되어 있습니다.`,
      );
    }
    seenFloorUnitTypes.add(duplicateKey);

    if (!floorUnitTypes[String(floor)]) {
      floorUnitTypes[String(floor)] = {};
    }
    floorUnitTypes[String(floor)][String(unitNumber)] = typeName;
  });

  return {
    ...safeObject(building.rawConfig),
    floors,
    unitsPerFloor,
    pilotiFloors,
    exceptions,
    unitTypes,
    floorUnitTypes,
  };
};

const hasSetupLines = building => Array.isArray(building.rawConfig?.initialSetupDraft?.lines);

const getUnitCountSafe = (building) => {
  try {
    // The legacy floor editor cannot represent all per-line exceptions and merged units.
    return countUniqueUnits(hasSetupLines(building) ? building.rawConfig : buildConfig(building));
  } catch (_error) {
    return null;
  }
};

export default function ProjectManagement({ onBuildingSetupSaved }) {
  const [creating, setCreating] = useState(false);
  const [layoutProject, setLayoutProject] = useState('');
  const [projects, setProjects] = useState([]);
  const [selectedProjectName, setSelectedProjectName] = useState('');
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editExisting, setEditExisting] = useState(false);
  const [message, setMessage] = useState(EMPTY_MESSAGE);
  const [deleteRequest, setDeleteRequest] = useState(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const loadProjects = useCallback(async (preferredProjectName = '') => {
    setLoading(true);
    setMessage(EMPTY_MESSAGE);

    try {
      const { data, error } = await supabase.rpc('admin_list_projects_v1');
      if (error) throw error;

      const normalized = normalizeProjects(data);
      setProjects(normalized);

      const nextProjectName =
        String(preferredProjectName || selectedProjectName || '').trim();
      const selected = normalized.find((item) => item.projectName === nextProjectName)
        || normalized[0]
        || null;

      if (selected) {
        setSelectedProjectName(selected.projectName);
        setDraft({
          originalProjectName: selected.projectName,
          projectName: selected.projectName,
          startDate: selected.startDate || '',
          endDate: selected.endDate || '',
          buildings: selected.buildings,
        });
      } else {
        setSelectedProjectName('');
        setDraft(null);
      }
      setEditExisting(false);
      return !preferredProjectName || selected?.projectName === preferredProjectName;
    } catch (error) {
      console.error('현장관리 목록 조회 오류:', error);
      setProjects([]);
      setSelectedProjectName('');
      setDraft(null);
      setMessage({
        severity: 'error',
        text:
          error?.message ||
          '현장 목록을 불러오지 못했습니다. 다시 시도해 주세요.',
      });
      return false;
    } finally {
      setLoading(false);
    }
  }, [selectedProjectName]);

  useEffect(() => {
    loadProjects();
    // 최초 진입 시 한 번만 조회합니다. 이후에는 새로고침/저장 시 명시적으로 다시 읽습니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedProject = useMemo(
    () => projects.find((item) => item.projectName === selectedProjectName) || null,
    [projects, selectedProjectName],
  );

  const editable = Boolean(draft) && editExisting;
  const lineSetup = draft?.buildings.every(hasSetupLines);

  const totalUnits = useMemo(() => {
    if (!draft?.buildings?.length) return 0;
    return draft.buildings.reduce((sum, building) => {
      const count = getUnitCountSafe(building);
      return sum + (Number.isFinite(count) ? count : 0);
    }, 0);
  }, [draft]);

  const selectProject = (project) => {
    if (!project) return;
    setSelectedProjectName(project.projectName);
    setDraft({
      originalProjectName: project.projectName,
      projectName: project.projectName,
      startDate: project.startDate || '',
      endDate: project.endDate || '',
      buildings: project.buildings.map((item) => ({
        ...item,
        rawConfig: { ...safeObject(item.rawConfig) },
      })),
    });
    setEditExisting(false);
    setMessage(EMPTY_MESSAGE);
  };

  const projectCreated = async (projectName, startDate, endDate) => {
    setCreating(false);
    window.dispatchEvent(new CustomEvent('project-registry-changed', {
      detail: { projectName, startDate, endDate, action: 'created' },
    }));
    const loaded = await loadProjects(projectName);
    setMessage(loaded
      ? { severity: 'success', text: `${projectName} 현장을 등록했습니다. 회원 관리에서 담당자를 배정할 수 있습니다.` }
      : { severity: 'warning', text: '현장은 등록됐습니다. 새로고침으로 현장 목록을 다시 확인해 주세요.' });
  };

  const layoutSaved = (projectName, configs) => {
    onBuildingSetupSaved?.(projectName, configs);
    window.dispatchEvent(new CustomEvent('project-registry-changed', {
      detail: { projectName, action: 'updated' },
    }));
    void loadProjects(projectName);
  };

  const updateDraftProjectDate = (
    field,
    value,
  ) => {
    setDraft((previous) => previous
      ? { ...previous, [field]: value }
      : previous);
  };

  const updateBuilding = (clientId, field, value) => {
    setDraft((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        buildings: previous.buildings.map((building) => (
          building.clientId === clientId
            ? { ...building, [field]: value }
            : building
        )),
      };
    });
  };

  const updateUnitType = (clientId, unitNumber, value) => {
    const unitKey = String(unitNumber);

    setDraft((previous) => {
      if (!previous) return previous;

      return {
        ...previous,
        buildings: previous.buildings.map((building) => {
          if (building.clientId !== clientId) return building;

          const nextUnitTypes = {
            ...normalizeUnitTypes(building.unitTypes),
          };
          const preparedValue = String(value ?? '').trimStart();

          if (preparedValue) {
            nextUnitTypes[unitKey] = preparedValue;
          } else {
            delete nextUnitTypes[unitKey];
          }

          return {
            ...building,
            unitTypes: nextUnitTypes,
          };
        }),
      };
    });
  };

  const addFloorUnitTypeOverride = (clientId) => {
    setDraft((previous) => {
      if (!previous) return previous;

      return {
        ...previous,
        buildings: previous.buildings.map((building) => (
          building.clientId === clientId
            ? {
                ...building,
                floorUnitTypeOverrides: [
                  ...(Array.isArray(building.floorUnitTypeOverrides)
                    ? building.floorUnitTypeOverrides
                    : []),
                  createFloorTypeOverride(building),
                ],
              }
            : building
        )),
      };
    });
  };

  const updateFloorUnitTypeOverride = (
    clientId,
    overrideId,
    field,
    value,
  ) => {
    setDraft((previous) => {
      if (!previous) return previous;

      return {
        ...previous,
        buildings: previous.buildings.map((building) => {
          if (building.clientId !== clientId) return building;

          return {
            ...building,
            floorUnitTypeOverrides: (
              Array.isArray(building.floorUnitTypeOverrides)
                ? building.floorUnitTypeOverrides
                : []
            ).map((item) => (
              item.clientId === overrideId
                ? { ...item, [field]: value }
                : item
            )),
          };
        }),
      };
    });
  };

  const removeFloorUnitTypeOverride = (clientId, overrideId) => {
    setDraft((previous) => {
      if (!previous) return previous;

      return {
        ...previous,
        buildings: previous.buildings.map((building) => (
          building.clientId === clientId
            ? {
                ...building,
                floorUnitTypeOverrides: (
                  Array.isArray(building.floorUnitTypeOverrides)
                    ? building.floorUnitTypeOverrides
                    : []
                ).filter((item) => item.clientId !== overrideId),
              }
            : building
        )),
      };
    });
  };

  const addBuilding = () => {
    setDraft((previous) => {
      if (!previous) return previous;
      const usedNames = new Set(previous.buildings.map((item) => item.buildingName));
      let candidate = 101;
      while (usedNames.has(`${candidate}동`)) candidate += 1;
      return {
        ...previous,
        buildings: [
          ...previous.buildings,
          {
            ...createEmptyBuilding(previous.buildings.length),
            buildingName: `${candidate}동`,
          },
        ],
      };
    });
  };

  const removeNewBuilding = (clientId) => {
    setDraft((previous) => {
      if (!previous) return previous;
      const target = previous.buildings.find((item) => item.clientId === clientId);
      if (!target || target.persisted) return previous;
      return {
        ...previous,
        buildings: previous.buildings.filter((item) => item.clientId !== clientId),
      };
    });
  };

  const cancelExistingEdit = () => {
    if (!selectedProject) return;
    selectProject(selectedProject);
  };

  const requestProjectDelete = () => {
    if (!draft?.originalProjectName) return;

    setDeleteRequest({
      projectName: draft.originalProjectName,
    });
    setDeletePassword('');
  };

  const closeProjectDelete = () => {
    if (deleting) return;
    setDeleteRequest(null);
    setDeletePassword('');
  };

  const deleteProject = async () => {
    if (!deleteRequest?.projectName || deleting) return;

    const password = String(deletePassword || '');
    if (!password) {
      setMessage({
        severity: 'warning',
        text: '현장 삭제를 위해 현재 로그인 계정의 비밀번호를 입력해주세요.',
      });
      return;
    }

    setDeleting(true);

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;

      const email = String(userData?.user?.email || '').trim();
      if (!email) {
        throw new Error('현재 로그인 계정 이메일을 확인하지 못했습니다.');
      }

      const { error: passwordError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (passwordError) {
        throw new Error('로그인 비밀번호가 올바르지 않습니다.');
      }

      const projectName = deleteRequest.projectName;
      const { error } = await supabase.rpc('admin_delete_project_v1', {
        p_project_name: projectName,
      });
      if (error) throw error;

      setDeleteRequest(null);
      setDeletePassword('');
      setSelectedProjectName('');
      setDraft(null);
      setEditExisting(false);

      window.dispatchEvent(new CustomEvent('project-registry-changed', {
        detail: {
          projectName,
          action: 'deleted',
        },
      }));

      await loadProjects('');
      setMessage({
        severity: 'success',
        text: `${projectName} 현장을 현장목록에서 삭제했습니다.`,
      });
    } catch (error) {
      console.error('현장 삭제 오류:', error);
      setMessage({
        severity: 'error',
        text: error?.message || '현장을 삭제하지 못했습니다.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const saveProject = async () => {
    if (!draft?.originalProjectName || !editExisting || saving) return;

    const projectName = String(draft.projectName || '').trim();
    if (!projectName) {
      setMessage({ severity: 'warning', text: '현장명을 입력해주세요.' });
      return;
    }
    if (projectName === '본사' || projectName === '전체현장') {
      setMessage({ severity: 'warning', text: '본사/전체현장은 현장명으로 사용할 수 없습니다.' });
      return;
    }
    const startDate =
      normalizeProjectDate(
        draft.startDate,
      );
    const endDate =
      normalizeProjectDate(
        draft.endDate,
      );

    if (startDate && endDate && startDate > endDate) {
      setMessage({
        severity: 'warning',
        text:
          '종료일은 시작일보다 빠를 수 없습니다.',
      });
      return;
    }

    try {
      // Dates live in the registry. A date-only save must not rewrite the split editor's geometry.
      const preparedBuildings = lineSetup ? [] : draft.buildings.map((building) => {
        const buildingName = String(building.buildingName || '').trim();
        if (!buildingName) throw new Error('동명을 입력해주세요.');
        return {
          building_name: buildingName,
          config_json: {
            ...buildConfig(building),
            projectStartDate:
              startDate,
            projectEndDate:
              endDate,
          },
        };
      });

      const buildingNames = preparedBuildings.map((item) => item.building_name);
      if (new Set(buildingNames).size !== buildingNames.length) {
        throw new Error('같은 동명이 중복되어 있습니다. 동명을 확인해주세요.');
      }

      setSaving(true);
      setMessage(EMPTY_MESSAGE);

      const { error } = await supabase.rpc('admin_save_project_registration_v190', {
        p_original_project_name: draft.originalProjectName,
        p_project_name: projectName,
        p_buildings: preparedBuildings,
        p_start_date: startDate || null,
        p_end_date: endDate || null,
      });
      if (error) throw error;

      window.dispatchEvent(new CustomEvent('project-registry-changed', {
        detail: {
          projectName,
          startDate,
          endDate,
          action: 'updated',
        },
      }));

      if (await loadProjects(projectName)) {
        setMessage({ severity: 'success', text: `${projectName} ${lineSetup ? '공사기간을' : '현장 정보를'} 저장했습니다.` });
      }
    } catch (error) {
      console.error('현장 저장 오류:', error);
      setMessage({
        severity: 'error',
        text: error?.message || '현장을 저장하지 못했습니다.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', gap: 1.2 }}>
      <Paper
        variant="outlined"
        sx={{
          px: 2,
          py: 1.2,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          border: 'none',
          boxShadow: 'none',
        }}
      >
        <Chip size="small" variant="outlined" label={`등록현장 ${projects.length}`} />
        <Box sx={{ flex: 1 }} />
        <SystemRefreshButton onClick={() => loadProjects()} loading={loading} />
        <Button
          size="small"
          variant="contained"
          startIcon={<AddRoundedIcon />}
          disabled={loading || saving || deleting || editExisting}
          onClick={() => { setMessage(EMPTY_MESSAGE); setCreating(true); }}
          sx={{ boxShadow: 'none' }}
        >
          새 현장 추가
        </Button>
      </Paper>

      {message?.severity === 'success' ? (
        <DashboardToast message={message.text} severity={message.severity} onClose={() => setMessage(EMPTY_MESSAGE)} />
      ) : message && (
        <Alert severity={message.severity} onClose={() => setMessage(EMPTY_MESSAGE)}>
          {message.text}
        </Alert>
      )}

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: '285px minmax(0,1fr)' },
          gap: 1.2,
        }}
      >
        <Paper
          variant="outlined"
          sx={{ minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderColor: '#cbd5e1', boxShadow: 'none' }}
        >
          <Box sx={{ px: 1.4, py: 1.05, borderBottom: '1px solid #e2e8f0', bgcolor: '#f8fafc' }}>
            <Typography sx={{ fontSize: '0.78rem', fontWeight: 900, color: '#0f172a' }}>
              현장목록
            </Typography>
          </Box>

          <Box sx={{ minHeight: 0, overflowY: 'auto', p: 0.7 }}>
            {loading && projects.length === 0 ? (
              <Box sx={{ minHeight: 180, display: 'grid', placeItems: 'center' }}>
                <CircularProgress size={24} />
              </Box>
            ) : projects.length === 0 ? (
              <Box sx={{ py: 5, px: 1.5, textAlign: 'center', color: '#94a3b8' }}>
                <ApartmentRoundedIcon sx={{ fontSize: 34, mb: 0.5 }} />
                <Typography sx={{ fontSize: '0.72rem', fontWeight: 800 }}>
                  등록된 현장이 없습니다.
                </Typography>
              </Box>
            ) : (
              projects.map((project) => {
                const selected = selectedProjectName === project.projectName;
                const projectUnitCount = project.buildings.reduce((sum, building) => {
                  const count = getUnitCountSafe(building);
                  return sum + (Number.isFinite(count) ? count : 0);
                }, 0);

                return (
                  <Button
                    key={project.projectName}
                    fullWidth
                    variant={selected ? 'contained' : 'text'}
                    disabled={loading || saving}
                    onClick={() => selectProject(project)}
                    sx={{
                      minHeight: 48,
                      mb: 0.35,
                      px: 1,
                      py: 0.55,
                      display: 'flex',
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      boxShadow: 'none',
                      color: selected ? '#fff' : '#334155',
                    }}
                  >
                    <Box sx={{ minWidth: 0, width: '100%' }}>
                      <Typography noWrap sx={{ fontSize: '0.74rem', fontWeight: 900 }}>
                        {project.projectName}
                      </Typography>
                      <Typography
                        noWrap
                        sx={{ mt: 0.1, fontSize: 12, color: selected ? 'rgba(255,255,255,.76)' : '#94a3b8' }}
                      >
                        {project.buildings.length}개 동 · {projectUnitCount.toLocaleString()}세대
                      </Typography>
                    </Box>
                  </Button>
                );
              })
            )}
          </Box>
        </Paper>

        <Paper
          variant="outlined"
          sx={{ minHeight: 0, overflow: 'hidden', borderColor: '#cbd5e1', boxShadow: 'none' }}
        >
          {!draft ? (
            <Box sx={{ height: '100%', minHeight: 320, display: 'grid', placeItems: 'center', color: '#94a3b8' }}>
              <Stack sx={{ alignItems: 'center' }} spacing={0.6}>
                <ApartmentRoundedIcon sx={{ fontSize: 44 }} />
                <Typography sx={{ fontSize: '0.78rem', fontWeight: 800 }}>
                  왼쪽 현장을 선택하거나 새 현장을 추가해주세요.
                </Typography>
              </Stack>
            </Box>
          ) : (
            <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <Box
                sx={{
                  px: 1.5,
                  py: 1.1,
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 0.8,
                  borderBottom: '1px solid #e2e8f0',
                  bgcolor: '#f8fafc',
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.82rem', fontWeight: 900 }}>
                    {draft.projectName}
                  </Typography>
                  <Typography sx={{ mt: 0.1, color: '#64748b', fontSize: 12 }}>
                    {draft.buildings.length}개 동 · 예상 {totalUnits.toLocaleString()}세대
                  </Typography>
                </Box>
                <Box sx={{ flex: 1 }} />
                {!editExisting && (
                  <>
                    <Button
                      size="small"
                      variant="outlined"
                      color="error"
                      startIcon={<DeleteOutlineRoundedIcon />}
                      onClick={requestProjectDelete}
                    >
                      현장 삭제
                    </Button>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<EditRoundedIcon />}
                      onClick={() => setEditExisting(true)}
                    >
                      {lineSetup ? '공사기간 수정' : '현장정보·구조 수정'}
                    </Button>
                    {lineSetup && (
                      <Button size="small" variant="contained" disableElevation
                        startIcon={<ApartmentRoundedIcon />} onClick={() => setLayoutProject(draft.projectName)}>
                        {draft.buildings.length ? '골구도 설정' : '골구도 최초 설정'}
                      </Button>
                    )}
                  </>
                )}
                {editExisting && (
                  <Button size="small" variant="outlined" onClick={cancelExistingEdit} disabled={saving}>
                    수정 취소
                  </Button>
                )}
                {editable && (
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={saving ? <CircularProgress size={15} color="inherit" /> : <SaveRoundedIcon />}
                    onClick={saveProject}
                    disabled={saving}
                    sx={{ boxShadow: 'none' }}
                  >
                    변경 저장
                  </Button>
                )}
              </Box>

              <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 1.5 }}>
                {!lineSetup && !editExisting && (
                  <Alert severity="info" sx={{ mb: 1.2 }}>
                    기존 현장은 조회 상태입니다. 시작일·종료일 또는 동 구성을 변경할 때 우측 상단의 「현장정보·구조 수정」을 눌러주세요.
                  </Alert>
                )}
                {!lineSetup && editExisting && (
                  <Alert severity="warning" sx={{ mb: 1.2 }}>
                    시작일·종료일은 Dashboard와 Main에 즉시 연동됩니다. 최고층·호수·예외층 변경은 공정진척의 세대 구조에 영향을 줍니다. 기존 현장명과 이미 저장된 동명은 데이터 연결 보호를 위해 변경할 수 없습니다.
                  </Alert>
                )}

                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: {
                      xs: '1fr',
                      md:
                        'minmax(280px, 1.4fr) minmax(160px, .7fr) minmax(160px, .7fr)',
                    },
                    gap: 1.2,
                    mb: 1.5,
                  }}
                >
                  <TextField
                    label="현장명"
                    size="small"
                    value={draft.projectName}
                    disabled
                  />

                  <TextField
                    label="시작일 (선택)"
                    type="date"
                    size="small"
                    value={draft.startDate || ''}
                    onChange={(event) =>
                      updateDraftProjectDate(
                        'startDate',
                        event.target.value,
                      )
                    }
                    disabled={!editable}
                    slotProps={{ inputLabel: { shrink: true } }}
                  />

                  <TextField
                    label="종료일 (선택)"
                    type="date"
                    size="small"
                    value={draft.endDate || ''}
                    onChange={(event) =>
                      updateDraftProjectDate(
                        'endDate',
                        event.target.value,
                      )
                    }
                    disabled={!editable}
                    slotProps={{
                      inputLabel: { shrink: true },
                      htmlInput: { min: draft.startDate || undefined },
                    }}
                  />

                  <Box
                    sx={{
                      gridColumn: {
                        xs: '1',
                        md: '1 / -1',
                      },
                      color: '#64748b',
                      fontSize: 12,
                    }}
                  >
                    등록한 현장명은 변경할 수 없습니다. 공사기간은 확정된 날짜만 입력해도 됩니다.
                  </Box>
                </Box>

                <Divider sx={{ mb: 1.3 }} />

                {lineSetup ? (
                  <Stack spacing={1.05}>
                    {!draft.buildings.length && (
                      <Alert severity="info">
                        골구도를 아직 설정하지 않았습니다. 골구도 최초 설정에서 동과 라인을 입력하거나 담당자를 배정한 뒤 설정할 수 있습니다.
                      </Alert>
                    )}
                    {draft.buildings.map(building => (
                      <Paper key={building.clientId} variant="outlined" sx={{ px: 1.5, py: 1.1, boxShadow: 'none' }}>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }} spacing={1}>
                          <Typography sx={{ fontWeight: 700 }}>{building.buildingName}</Typography>
                          <Typography variant="body2" color="primary">
                            {building.unitsPerFloor}개 라인 · 최고 {building.floors}층 · {getUnitCountSafe(building)?.toLocaleString() ?? '–'}세대
                          </Typography>
                        </Stack>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8, mt: 1 }}>
                          {building.rawConfig.initialSetupDraft.lines.map((line, index) => (
                            <Chip key={index} variant="outlined" size="small"
                              label={[`${index + 1}라인`, `${line.floors}층`, line.type, line.piloti && `필로티 ${line.piloti}층`].filter(Boolean).join(' · ')} />
                          ))}
                        </Box>
                      </Paper>
                    ))}
                  </Stack>
                ) : <Stack spacing={1.05}>
                  {draft.buildings.map((building, index) => {
                    const unitCount = getUnitCountSafe(building);
                    const rowEditable = editable;

                    return (
                      <Paper
                        key={building.clientId}
                        variant="outlined"
                        sx={{ p: 1.2, borderColor: '#dbe3ec', boxShadow: 'none' }}
                      >
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, mb: 1 }}>
                          <Chip size="small" label={`${index + 1}`} />
                          <Typography sx={{ fontSize: '0.76rem', fontWeight: 900 }}>
                            {building.buildingName || `${index + 1}번째 동`}
                          </Typography>
                          {Number.isFinite(unitCount) && (
                            <Chip size="small" variant="outlined" label={`${unitCount.toLocaleString()}세대`} />
                          )}
                          <Box sx={{ flex: 1 }} />
                          {!building.persisted && rowEditable && (
                            <Tooltip title="아직 저장하지 않은 동 삭제" arrow>
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => removeNewBuilding(building.clientId)}
                              >
                                <DeleteOutlineRoundedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                        </Box>

                        <Box
                          sx={{
                            display: 'grid',
                            gridTemplateColumns: {
                              xs: '1fr',
                              md: '160px 120px 140px minmax(180px, 1fr)',
                            },
                            gap: 0.8,
                          }}
                        >
                          <TextField
                            size="small"
                            label="동명"
                            value={building.buildingName}
                            disabled={!rowEditable || building.persisted}
                            onChange={(event) => updateBuilding(building.clientId, 'buildingName', event.target.value)}
                          />
                          <TextField
                            size="small"
                            label="최고층"
                            type="number"
                            value={building.floors}
                            disabled={!rowEditable}
                            slotProps={{ htmlInput: { min: 1, step: 1 } }}
                            onChange={(event) => updateBuilding(building.clientId, 'floors', event.target.value)}
                          />
                          <TextField
                            size="small"
                            label="기준 호수/층"
                            type="number"
                            value={building.unitsPerFloor}
                            disabled={!rowEditable}
                            slotProps={{ htmlInput: { min: 1, step: 1 } }}
                            onChange={(event) => updateBuilding(building.clientId, 'unitsPerFloor', event.target.value)}
                          />
                          <TextField
                            size="small"
                            label="필로티층"
                            value={building.pilotiFloorsText}
                            disabled={!rowEditable}
                            placeholder="예: 1 또는 1,2"
                            onChange={(event) => updateBuilding(building.clientId, 'pilotiFloorsText', event.target.value)}
                          />
                        </Box>

                        <TextField
                          sx={{ mt: 0.8 }}
                          size="small"
                          fullWidth
                          multiline
                          minRows={2}
                          label="예외층 · 해당 층에 실제 존재하는 호수만 입력"
                          value={building.exceptionsText}
                          disabled={!rowEditable}
                          placeholder="예: 21=1,2,3; 22=1,2,3  /  입력하지 않으면 모든 층이 기준 호수/층과 동일"
                          helperText="상층부 세대 감소 또는 1층 일부 세대만 존재하는 경우 사용합니다. 기존 aliasUnits 등 고급설정 값은 수정 저장해도 보존됩니다."
                          onChange={(event) => updateBuilding(building.clientId, 'exceptionsText', event.target.value)}
                        />

                        <Box
                          sx={{
                            mt: 0.9,
                            p: 1,
                            border: '1px solid #e2e8f0',
                            borderRadius: 1,
                            bgcolor: '#f8fafc',
                          }}
                        >
                          <Box sx={{ mb: 0.75 }}>
                            <Typography sx={{ color: '#0f172a', fontSize: '0.72rem', fontWeight: 900 }}>
                              호별 타입
                            </Typography>
                            <Typography sx={{ mt: 0.15, color: '#64748b', fontSize: 12, lineHeight: 1.45 }}>
                              이 동의 기준 호수 라인별 타입을 입력합니다. 예: 1호 84A · 2호 84B · 3호 59A. 예외층에서도 존재하는 동일 호수는 이 타입을 사용합니다.
                            </Typography>
                          </Box>

                          <Box
                            sx={{
                              display: 'grid',
                              gridTemplateColumns: {
                                xs: 'repeat(2, minmax(0,1fr))',
                                sm: 'repeat(3, minmax(0,1fr))',
                                md: 'repeat(auto-fit, minmax(120px, 1fr))',
                              },
                              gap: 0.7,
                            }}
                          >
                            {Array.from(
                              {
                                length: Math.max(
                                  0,
                                  Number.isInteger(Number(building.unitsPerFloor))
                                    ? Number(building.unitsPerFloor)
                                    : 0,
                                ),
                              },
                              (_unused, unitIndex) => {
                                const unitNumber = unitIndex + 1;
                                return (
                                  <TextField
                                    key={unitNumber}
                                    size="small"
                                    label={`${unitNumber}호 타입`}
                                    value={building.unitTypes?.[String(unitNumber)] || ''}
                                    disabled={!rowEditable}
                                    placeholder="예: 84A"
                                    onChange={(event) => updateUnitType(
                                      building.clientId,
                                      unitNumber,
                                      event.target.value,
                                    )}
                                  />
                                );
                              },
                            )}
                          </Box>
                        </Box>

                        <Box
                          sx={{
                            mt: 0.9,
                            p: 1,
                            border: '1px solid #e2e8f0',
                            borderRadius: 1,
                            bgcolor: '#ffffff',
                          }}
                        >
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 0.8,
                              mb: 0.75,
                            }}
                          >
                            <Box sx={{ minWidth: 0 }}>
                              <Typography sx={{ color: '#0f172a', fontSize: '0.72rem', fontWeight: 900 }}>
                                층별 타입 예외
                              </Typography>
                              <Typography sx={{ mt: 0.15, color: '#64748b', fontSize: 12, lineHeight: 1.45 }}>
                                펜트하우스처럼 특정 층의 특정 호만 기본 타입과 달라지는 경우 사용합니다. 예: 최상층 2호·3호 → 120T.
                              </Typography>
                            </Box>
                            <Box sx={{ flex: 1 }} />
                            {rowEditable && (
                              <Button
                                size="small"
                                variant="outlined"
                                startIcon={<AddRoundedIcon />}
                                onClick={() => addFloorUnitTypeOverride(building.clientId)}
                              >
                                타입 예외 추가
                              </Button>
                            )}
                          </Box>

                          {(building.floorUnitTypeOverrides || []).length === 0 ? (
                            <Typography
                              sx={{
                                py: 0.9,
                                textAlign: 'center',
                                color: '#94a3b8',
                                fontSize: 12,
                              }}
                            >
                              등록된 층별 타입 예외가 없습니다.
                            </Typography>
                          ) : (
                            <Stack spacing={0.65}>
                              {(building.floorUnitTypeOverrides || []).map((item) => (
                                <Box
                                  key={item.clientId}
                                  sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                      xs: '1fr 1fr',
                                      md: '105px 105px minmax(150px, 1fr) 34px',
                                    },
                                    gap: 0.65,
                                    alignItems: 'center',
                                  }}
                                >
                                  <TextField
                                    size="small"
                                    type="number"
                                    label="층"
                                    value={item.floor}
                                    disabled={!rowEditable}
                                    slotProps={{ htmlInput: { min: 1, max: Math.max(1, Number(building.floors) || 1), step: 1 } }}
                                    onChange={(event) => updateFloorUnitTypeOverride(
                                      building.clientId,
                                      item.clientId,
                                      'floor',
                                      event.target.value,
                                    )}
                                  />
                                  <TextField
                                    size="small"
                                    type="number"
                                    label="호"
                                    value={item.unitNumber}
                                    disabled={!rowEditable}
                                    slotProps={{ htmlInput: { min: 1, max: Math.max(1, Number(building.unitsPerFloor) || 1), step: 1 } }}
                                    onChange={(event) => updateFloorUnitTypeOverride(
                                      building.clientId,
                                      item.clientId,
                                      'unitNumber',
                                      event.target.value,
                                    )}
                                  />
                                  <TextField
                                    size="small"
                                    label="변경 타입"
                                    value={item.typeName}
                                    disabled={!rowEditable}
                                    placeholder="예: 120T"
                                    onChange={(event) => updateFloorUnitTypeOverride(
                                      building.clientId,
                                      item.clientId,
                                      'typeName',
                                      event.target.value,
                                    )}
                                  />
                                  {rowEditable ? (
                                    <Tooltip title="타입 예외 삭제" arrow>
                                      <IconButton
                                        size="small"
                                        color="error"
                                        onClick={() => removeFloorUnitTypeOverride(
                                          building.clientId,
                                          item.clientId,
                                        )}
                                      >
                                        <DeleteOutlineRoundedIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                  ) : (
                                    <Box />
                                  )}
                                </Box>
                              ))}
                            </Stack>
                          )}
                        </Box>
                      </Paper>
                    );
                  })}
                </Stack>}

                {editable && !lineSetup && (
                  <Button
                    sx={{ mt: 1.1 }}
                    size="small"
                    variant="outlined"
                    startIcon={<AddRoundedIcon />}
                    onClick={addBuilding}
                  >
                    동 추가
                  </Button>
                )}

                {!lineSetup && (
                  <Alert severity="info" sx={{ mt: 1.5 }}>
                    담당자는 회원 관리에서 배정할 수 있습니다. 현장 삭제에는 최고관리자의 비밀번호 재확인이 필요하며 과거 업무 이력은 유지됩니다.
                  </Alert>
                )}
              </Box>
            </Box>
          )}
        </Paper>
      </Box>

      {creating && (
        <ProjectCreateDialog projects={projects} onClose={() => setCreating(false)} onCreated={projectCreated} />
      )}
      {layoutProject && (
        <BuildingInitialSetupDialog open projectName={layoutProject} onClose={() => setLayoutProject('')} onSaved={layoutSaved} />
      )}

      <Dialog
        open={Boolean(deleteRequest)}
        onClose={closeProjectDelete}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle sx={{ fontWeight: 900 }}>
          현장 삭제
        </DialogTitle>
        <DialogContent>
          <Alert severity="error" sx={{ mb: 1.4 }}>
            「{deleteRequest?.projectName || ''}」 현장을 시스템의 현장목록과 동·층 기본설정에서 삭제합니다.
            기존 출력일보·공정·노임 등 과거 업무데이터는 안전을 위해 자동 삭제하지 않습니다.
          </Alert>

          <Typography sx={{ mb: 1, color: '#475569', fontSize: '0.72rem', lineHeight: 1.55 }}>
            삭제를 실행하려면 현재 로그인한 최고관리자 계정의 비밀번호를 다시 입력해주세요.
          </Typography>

          <TextField
            autoFocus
            fullWidth
            size="small"
            type="password"
            label="로그인 비밀번호"
            autoComplete="current-password"
            value={deletePassword}
            disabled={deleting}
            onChange={(event) => setDeletePassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && deletePassword && !deleting) {
                deleteProject();
              }
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeProjectDelete} disabled={deleting}>
            취소
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={deleteProject}
            disabled={!deletePassword || deleting}
            startIcon={deleting ? <CircularProgress size={15} color="inherit" /> : <DeleteOutlineRoundedIcon />}
            sx={{ boxShadow: 'none' }}
          >
            비밀번호 확인 후 삭제
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
