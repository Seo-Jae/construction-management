import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, CircularProgress, Tooltip, Typography } from '@mui/material';
import { Apartment, Tune } from '@mui/icons-material';
import { useProcessLabel } from '../contexts/ProcessLabels.jsx';
import { supabase } from '../supabaseClient';
import useFittedFloors from '../hooks/useFittedFloors.js';
import { resolveProcessColors } from '../utils/multiProcessColors.js';
import {
  buildFloorVisualCells,
  getBuildingCellKeys,
  getCanonicalUnitNumber,
  getCellKey,
  getProjectCellKeys,
  getUnitType,
} from '../utils/buildingUnits.js';

import ProcessPicker from '../components/MultiProcessPicker.jsx';
import '../components/ProgressWorkspace.css';
import MultiProcessPresets from '../components/MultiProcessPresets.jsx';
import { buildProgressTargetScopes } from '../utils/progressTargetScope.js';
const PAGE_SIZE = 1000;
const UNIT_TYPE_PAGE_SIZE = 1000;

// Keep the unit number and the completed trade count on the same line.
const GRID_CELL_WIDTH = 54;
const GRID_CELL_HEIGHT = 'var(--pc-row, 22px)';
const GRID_CELL_GAP = 2;
const GRID_ROW_GAP = 1;
const TYPE_ROW_HEIGHT = 17;


const TARGET_COLORS = [
  '#dc2626',
  '#2563eb',
  '#16a34a',
  '#9333ea',
  '#ea580c',
  '#0891b2',
  '#be123c',
  '#4f46e5',
];

const TARGET_SELECT_COLUMNS = `
  id,
  project_name,
  process_type,
  sequence,
  target_name,
  target_date,
  building_floor_targets,
  updated_at
`;

const normalizeUnitTypeBuildingName = (value) => {
  const text = String(value || '').trim();

  if (!text) return '';

  if (/^\d+$/.test(text)) {
    return `${text}동`;
  }

  return text;
};

const normalizeUnitTypeUnitCode = (value) => {
  const text = String(value || '').trim();

  if (!text) return '';

  if (/^\d+$/.test(text)) {
    return String(Number(text));
  }

  return text;
};

const fetchAllProjectUnitTypes = async (projectName) => {
  const rows = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from('project_unit_types')
      .select('building, unit, unit_type')
      .eq('project_name', projectName)
      .order('building', { ascending: true })
      .order('unit', { ascending: true })
      .range(offset, offset + UNIT_TYPE_PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const pageRows = data || [];
    rows.push(...pageRows);

    if (pageRows.length < UNIT_TYPE_PAGE_SIZE) {
      break;
    }

    offset += UNIT_TYPE_PAGE_SIZE;
  }

  return rows;
};

/*
  공정별 현황 입력의 하단 타입 규칙과 동일한 형태로 정리합니다.
  - 기본 타입: 각 호 라인의 기본 타입
  - 층별 예외 타입: 기본 타입 위 별도 행
  - 같은 층의 인접 동일 타입은 하나의 셀로 병합
  - 서로 호 범위가 겹치지 않는 예외타입은 같은 행에 압축
*/
const getBuildingTypeSummary = ({
  buildingName,
  config,
  unitTypeData,
}) => {
  const floors = Number(config?.floors) || 0;
  const configuredColumnCount = Math.max(
    0,
    Number(config?.unitsPerFloor) || 0,
  );
  const buildingPrefix = `${String(buildingName || '').trim()}-`;
  const typeCountsByLine = new Map();
  let detectedMaxLine = 0;

  const addTypeCount = (lineNumber, rawUnitType) => {
    const normalizedLineNumber = Number(lineNumber);
    const unitType = String(rawUnitType || '').trim();

    if (!normalizedLineNumber || !unitType) return;

    detectedMaxLine = Math.max(
      detectedMaxLine,
      normalizedLineNumber,
    );

    if (!typeCountsByLine.has(normalizedLineNumber)) {
      typeCountsByLine.set(
        normalizedLineNumber,
        new Map(),
      );
    }

    const typeCounts =
      typeCountsByLine.get(normalizedLineNumber);

    typeCounts.set(
      unitType,
      (typeCounts.get(unitType) || 0) + 1,
    );
  };

  const hasConfigUnitTypes =
    Object.values(config?.unitTypes || {}).some(
      (value) => Boolean(String(value || '').trim()),
    ) ||
    Object.values(config?.floorUnitTypes || {}).some(
      (floorMap) =>
        floorMap &&
        typeof floorMap === 'object' &&
        Object.values(floorMap).some(
          (value) => Boolean(String(value || '').trim()),
        ),
    );

  if (hasConfigUnitTypes) {
    for (let floor = 1; floor <= floors; floor += 1) {
      buildFloorVisualCells(config, floor).forEach((cell) => {
        if (cell?.type !== 'valid') return;

        const canonicalUnitNumber =
          getCanonicalUnitNumber(
            config,
            floor,
            cell.visualStart,
          );

        const baseTypes = config?.unitTypes || {};

        const configuredBaseType =
          baseTypes?.[canonicalUnitNumber] ??
          baseTypes?.[String(canonicalUnitNumber)] ??
          baseTypes?.[cell.visualStart] ??
          baseTypes?.[String(cell.visualStart)];

        const unitType =
          String(configuredBaseType || '').trim() ||
          getUnitType(
            config,
            floor,
            cell.visualStart,
          );

        if (!unitType) return;

        for (
          let lineNumber = cell.visualStart;
          lineNumber <= cell.visualEnd;
          lineNumber += 1
        ) {
          addTypeCount(lineNumber, unitType);
        }
      });
    }
  } else {
    Object.entries(unitTypeData || {}).forEach(
      ([cellKey, rawUnitType]) => {
        const normalizedCellKey =
          String(cellKey || '').trim();

        if (
          !buildingPrefix ||
          !normalizedCellKey.startsWith(buildingPrefix)
        ) {
          return;
        }

        const unitCode = normalizedCellKey
          .slice(buildingPrefix.length)
          .trim();

        const lineMatched =
          unitCode.match(/(\d{1,2})$/);

        addTypeCount(
          Number(lineMatched?.[1] || 0),
          rawUnitType,
        );
      },
    );
  }

  const columnCount =
    configuredColumnCount || detectedMaxLine;

  const baseLabels = Array.from(
    { length: columnCount },
    (_, index) => {
      const lineNumber = index + 1;
      const typeCounts =
        typeCountsByLine.get(lineNumber);

      if (!typeCounts || typeCounts.size === 0) {
        return '';
      }

      return [...typeCounts.entries()].sort(
        (left, right) =>
          right[1] - left[1] ||
          left[0].localeCompare(right[0], 'ko'),
      )[0][0];
    },
  );

  const exceptionRows = [];
  const seenExceptionSignatures = new Set();

  Object.entries(config?.floorUnitTypes || {})
    .map(([floorKey, floorMap]) => [
      Number(floorKey),
      floorMap,
    ])
    .filter(
      ([floor, floorMap]) =>
        Number.isInteger(floor) &&
        floor > 0 &&
        floorMap &&
        typeof floorMap === 'object',
    )
    .sort(
      ([firstFloor], [secondFloor]) =>
        secondFloor - firstFloor,
    )
    .forEach(([floor, floorMap]) => {
      const rawSegments = [];

      buildFloorVisualCells(config, floor).forEach((cell) => {
        if (cell?.type !== 'valid') return;

        const canonicalUnitNumber =
          getCanonicalUnitNumber(
            config,
            floor,
            cell.visualStart,
          );

        const overrideType =
          floorMap?.[canonicalUnitNumber] ??
          floorMap?.[String(canonicalUnitNumber)] ??
          floorMap?.[cell.visualStart] ??
          floorMap?.[String(cell.visualStart)];

        const normalizedOverrideType =
          String(overrideType || '').trim();

        if (!normalizedOverrideType) return;

        const baseType =
          String(
            baseLabels[cell.visualStart - 1] || '',
          ).trim();

        if (normalizedOverrideType === baseType) {
          return;
        }

        rawSegments.push({
          start: cell.visualStart,
          end: cell.visualEnd,
          typeName: normalizedOverrideType,
          floor,
        });
      });

      if (rawSegments.length === 0) return;

      rawSegments.sort(
        (first, second) =>
          first.start - second.start,
      );

      const mergedSegments = [];

      rawSegments.forEach((segment) => {
        const previous =
          mergedSegments[mergedSegments.length - 1];

        if (
          previous &&
          previous.typeName === segment.typeName &&
          previous.end + 1 === segment.start
        ) {
          previous.end = segment.end;
          return;
        }

        mergedSegments.push({ ...segment });
      });

      const signature =
        mergedSegments
          .map(
            (segment) =>
              `${segment.start}-${segment.end}:${segment.typeName}`,
          )
          .join('|');

      if (
        !signature ||
        seenExceptionSignatures.has(signature)
      ) {
        return;
      }

      seenExceptionSignatures.add(signature);

      exceptionRows.push({
        floor,
        segments: mergedSegments,
      });
    });

  const packedExceptionRows = [];

  exceptionRows.forEach((sourceRow) => {
    let targetRow = null;

    for (
      let rowIndex = 0;
      rowIndex < packedExceptionRows.length;
      rowIndex += 1
    ) {
      const candidate =
        packedExceptionRows[rowIndex];

      const overlaps =
        sourceRow.segments.some(
          (segment) =>
            candidate.segments.some(
              (existing) =>
                !(
                  segment.end < existing.start ||
                  segment.start > existing.end
                ),
            ),
        );

      if (!overlaps) {
        targetRow = candidate;
        break;
      }
    }

    if (!targetRow) {
      targetRow = {
        segments: [],
      };
      packedExceptionRows.push(targetRow);
    }

    targetRow.segments.push(
      ...sourceRow.segments,
    );

    targetRow.segments.sort(
      (first, second) =>
        first.start - second.start ||
        first.end - second.end,
    );
  });

  return {
    columnCount,
    baseLabels,
    exceptionRows: packedExceptionRows,
  };
};


const formatCompletionDate = (dateValue) => {
  if (!dateValue) return '';

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return String(dateValue);

  const year = String(date.getFullYear()).slice(2);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}.${month}.${day}`;
};

const normalizeFloorTargets = (
  value,
) => {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return {};
  }

  return Object.entries(value)
    .reduce(
      (
        result,
        [buildingName, floor],
      ) => {
        const nextFloor =
          Number(floor);

        if (
          buildingName &&
          Number.isFinite(
            nextFloor,
          ) &&
          nextFloor > 0
        ) {
          result[buildingName] =
            nextFloor;
        }

        return result;
      },
      {},
    );
};

const groupProgressTargetRows = (
  rows,
  processOptions,
) => {
  const groupMap =
    new Map();

  (rows || []).forEach(
    (row) => {
      const sequence =
        Number(
          row?.sequence,
        ) || 1;

      if (
        !groupMap.has(
          sequence,
        )
      ) {
        groupMap.set(
          sequence,
          [],
        );
      }

      groupMap
        .get(sequence)
        .push(row);
    },
  );

  return Array.from(
    groupMap.entries(),
  )
    .sort(
      ([first], [second]) =>
        first - second,
    )
    .map(
      ([
        sequence,
        groupRows,
      ]) => {
        const representative =
          groupRows
            .slice()
            .sort(
              (
                first,
                second,
              ) =>
                String(
                  second.updated_at ||
                    '',
                ).localeCompare(
                  String(
                    first.updated_at ||
                      '',
                  ),
                ),
            )[0] ||
          groupRows[0];

        const processTypes =
          Array.from(
            new Set(
              groupRows
                .map(
                  (row) =>
                    String(
                      row?.process_type ||
                        '',
                    ).trim(),
                )
                .filter(Boolean),
            ),
          ).sort(
            (first, second) => {
              const firstIndex =
                processOptions.indexOf(
                  first,
                );

              const secondIndex =
                processOptions.indexOf(
                  second,
                );

              return (
                (
                  firstIndex < 0
                    ? Number.MAX_SAFE_INTEGER
                    : firstIndex
                ) -
                (
                  secondIndex < 0
                    ? Number.MAX_SAFE_INTEGER
                    : secondIndex
                )
              );
            },
          );

        return {
          id:
            `sequence:${sequence}`,
          sequence,
          target_name:
            representative
              ?.target_name ||
            `${sequence}차 방통`,
          target_date:
            representative
              ?.target_date ||
            '',
          building_floor_targets:
            normalizeFloorTargets(
              representative
                ?.building_floor_targets,
            ),
          process_types:
            processTypes,
        };
      },
    );
};

function CellDetails({ buildingName, unitCode, selectedProcesses, cellProgress, colors }) {
  const label = useProcessLabel();
  return (
    <div className="pc-cell-details">
      <strong>{buildingName} {unitCode}호</strong>
      {selectedProcesses.map(process => {
        const item = cellProgress[process];
        const state = item?.status === '작업완료' ? '완료' : item?.status === '작업중' ? '작업 중' : '미완료';
        return (
          <div key={process}>
            <i style={{ backgroundColor: colors[process] }} />{label(process)}
            <span>{state}{item?.date && state !== '미완료' ? ' (' + formatCompletionDate(item.date) + ')' : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

function MultiStatusCell({ buildingName, unitCode, selectedProcesses, colors, showInProgress, progressMap, cellWidth }) {
  const cellProgress = progressMap[getCellKey(buildingName, unitCode)] || {};
  const done = selectedProcesses.reduce((count, name) => count + Number(cellProgress[name]?.status === '작업완료'), 0);
  return (
    <Tooltip placement="top" arrow title={<CellDetails buildingName={buildingName} unitCode={unitCode}
      selectedProcesses={selectedProcesses} cellProgress={cellProgress} colors={colors} />}>
      <div className="pc-unit" style={{ width: cellWidth }} data-completed={done}
        aria-label={buildingName + ' ' + unitCode + '호, ' + selectedProcesses.length + '개 중 ' + done + '개 완료'}>
        <span>{unitCode}</span>
        <b className={done === selectedProcesses.length ? 'is-complete' : ''}>{done}</b>
        <div className="pc-unit-trades" aria-hidden="true">
          {selectedProcesses.map(process => {
            const status = cellProgress[process]?.status;
            const complete = status === '작업완료';
            const working = showInProgress && status === '작업중';
            return <i key={process} className={working ? 'is-working' : undefined}
              style={{ backgroundColor: complete || working ? colors[process] : undefined }} />;
          })}
        </div>
      </div>
    </Tooltip>
  );
}

const MultiProcessBuildingGrid = memo(function MultiProcessBuildingGrid({
  scopedCellKeys, allDone,
  buildingName,
  config,
  selectedProcesses,
  colors,
  showInProgress,
  progressMap,
  unitTypeSummary,
  typeFooterRowSlots = 1,
  targetLines = [],
}) {
  const floors = Number(config?.floors) || 0;
  const keys = [...getBuildingCellKeys(buildingName, config)].filter(key => scopedCellKeys.has(key));
  const complete = keys.filter(key => allDone.has(key)).length;


  const floorNumbers = Array.from(
    { length: floors },
    (_, index) => floors - index,
  );

  return (
    <Box
      className="multi-progress-building"
      sx={{
        flex: '0 0 auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: `${GRID_ROW_GAP}px`,
          bgcolor: 'transparent',
        }}
      >
          {floorNumbers.map((floor) => {
            const floorCells = buildFloorVisualCells(config, floor);

            const floorTargetLines =
              (targetLines || [])
                .filter(
                  (line) =>
                    Number(
                      line.floor,
                    ) === floor,
                );

            return (
            <Box
              key={floor}
              sx={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                gap: '2px',
                pt:
                  floorTargetLines.length >
                  0
                    ? `${Math.max(
                        7,
                        floorTargetLines.length *
                          7,
                      )}px`
                    : 0,
              }}
            >
              {floorTargetLines.map(
                (line, index) => (
                  <Box
                    key={line.id}
                    title={
                      line.processLabel
                        ? `적용 공종: ${line.processLabel}`
                        : line.label
                    }
                    sx={{
                      position:
                        'absolute',
                      top:
                        index * 7,
                      left: 23,
                      right: 0,
                      height: 0,
                      borderTop:
                        `2px dashed ${line.color}`,
                      pointerEvents:
                        'none',
                      zIndex: 3,
                    }}
                  >
                    <Typography
                      component="span"
                      sx={{
                        position:
                          'absolute',
                        right: 0,
                        top: -9,
                        px: 0.35,
                        bgcolor:
                          line.color,
                        color:
                          '#ffffff',
                        borderRadius:
                          '3px 3px 0 0',
                        fontSize:
                          '0.48rem',
                        lineHeight:
                          '9px',
                        fontWeight:
                          900,
                        whiteSpace:
                          'nowrap',
                      }}
                    >
                      {line.label}
                    </Typography>
                  </Box>
                ),
              )}

              <Typography
                sx={{
                  width: 21,
                  flex: '0 0 21px',
                  textAlign: 'right',
                  pr: 0.25,
                  color: '#64748b',
                  fontSize: 'var(--erp-floor-size, 0.55rem)',
                  lineHeight: 1,
                }}
              >
                {floor}F
              </Typography>

              {floorCells.map((cell) => {
                const cellWidth =
                  GRID_CELL_WIDTH * cell.span +
                  GRID_CELL_GAP * (cell.span - 1);
                const visualKey = `${floor}-${cell.visualStart}-${cell.visualEnd}`;

                if (cell.type === 'piloti') {
                  return (
                    <Box
                      key={visualKey}
                      sx={{
                        position: 'relative',
                        width: cellWidth,
                        height: GRID_CELL_HEIGHT,
                        flex: `0 0 ${cellWidth}px`,
                        border: '1px solid #cbd5e1',
                        bgcolor: '#f8fafc',
                        boxSizing: 'border-box',
                        overflow: 'hidden',
                        userSelect: 'none',
                      }}
                    >
                      <Box
                        component="svg"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                        sx={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          display: 'block',
                          pointerEvents: 'none',
                        }}
                      >
                        <line
                          x1="0"
                          y1="0"
                          x2="100"
                          y2="100"
                          stroke="#94a3b8"
                          strokeWidth="1"
                          vectorEffect="non-scaling-stroke"
                        />
                        <line
                          x1="100"
                          y1="0"
                          x2="0"
                          y2="100"
                          stroke="#94a3b8"
                          strokeWidth="1"
                          vectorEffect="non-scaling-stroke"
                        />
                      </Box>
                    </Box>
                  );
                }

                if (cell.type === 'empty') {
                  return (
                    <Box
                      key={visualKey}
                      aria-hidden="true"
                      sx={{
                        width: cellWidth,
                        height: GRID_CELL_HEIGHT,
                        flex: `0 0 ${cellWidth}px`,
                        border: 'none',
                        bgcolor: 'transparent',
                        boxSizing: 'border-box',
                      }}
                    />
                  );
                }

                return (
                  <MultiStatusCell
                    showInProgress={showInProgress}
                    key={visualKey}
                    buildingName={buildingName}
                    unitCode={cell.unitCode}
                    selectedProcesses={selectedProcesses}
                    colors={colors}
                    progressMap={progressMap}
                    cellWidth={cellWidth}
                  />
                );
              })}
            </Box>
          );
          })}
      </Box>

      <Box
        sx={{
          mt: 0.35,
          display: 'grid',
          gap: `${GRID_ROW_GAP}px`,
        }}
      >
        {Array.from({
          length: Math.max(
            0,
            Number(typeFooterRowSlots || 1) -
              (
                unitTypeSummary.exceptionRows.length +
                1
              ),
          ),
        }).map((_, blankIndex) => (
          <Box
            key={`${buildingName}-multi-unit-type-blank-${blankIndex}`}
            aria-hidden="true"
            sx={{
              height: TYPE_ROW_HEIGHT,
            }}
          />
        ))}

        {unitTypeSummary.exceptionRows.map(
          (row, rowIndex) => (
            <Box
              key={`${buildingName}-multi-unit-type-exception-row-${rowIndex}`}
              sx={{
                display: 'grid',
                gridTemplateColumns:
                  `21px repeat(${unitTypeSummary.columnCount}, ${GRID_CELL_WIDTH}px)`,
                columnGap:
                  `${GRID_CELL_GAP}px`,
                alignItems: 'center',
                minHeight: TYPE_ROW_HEIGHT,
              }}
            >
              <Box aria-hidden="true" />

              {row.segments.map(
                (segment, segmentIndex) => (
                  <Typography
                    key={`${buildingName}-multi-unit-type-exception-${segment.floor}-${segment.start}-${segmentIndex}`}
                    component="div"
                    sx={{
                      gridColumn:
                        `${segment.start + 1} / span ${segment.end - segment.start + 1}`,
                      height: TYPE_ROW_HEIGHT,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '1px solid #cbd5e1',
                      bgcolor: '#ffffff',
                      boxSizing: 'border-box',
                      color: '#475569',
                      fontSize: '0.54rem',
                      fontWeight: 900,
                      lineHeight: 1,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {segment.typeName}
                  </Typography>
                ),
              )}
            </Box>
          ),
        )}

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns:
              `21px repeat(${unitTypeSummary.columnCount}, ${GRID_CELL_WIDTH}px)`,
            columnGap:
              `${GRID_CELL_GAP}px`,
            alignItems: 'center',
            minHeight: TYPE_ROW_HEIGHT,
          }}
        >
          <Box aria-hidden="true" />

          {unitTypeSummary.baseLabels.map(
            (unitType, index) => (
              <Typography
                key={`${buildingName}-multi-unit-type-${index + 1}`}
                component="div"
                sx={{
                  height: TYPE_ROW_HEIGHT,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border:
                    unitType
                      ? '1px solid #cbd5e1'
                      : '1px solid transparent',
                  bgcolor:
                    unitType
                      ? '#ffffff'
                      : 'transparent',
                  boxSizing: 'border-box',
                  color: '#475569',
                  fontSize: '0.54rem',
                  fontWeight: 900,
                  lineHeight: 1,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {unitType}
              </Typography>
            ),
          )}
        </Box>
      </Box>

      <div className="pc-tower">
        <b>{buildingName}</b><span>{complete.toLocaleString()} / {keys.length.toLocaleString()}세대</span>
      </div>
    </Box>
  );
});

export default function MultiProcessProgress({
  onOpenGrid,
  projectName = '',
  progressTable = 'unit_progress',
  targetTable = 'progress_targets',
  processOptions = [],
  buildingConfigs = {},
}) {
  const processLabel = useProcessLabel();
  const [showInProgress, setShowInProgress] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const grid = useRef(null);
  const safeProcessOptions = useMemo(() => Array.isArray(processOptions) ? processOptions : [], [processOptions]);
  const safeBuildingConfigs = useMemo(() => buildingConfigs || {}, [buildingConfigs]);

  const [selectedProcesses, setSelectedProcesses] = useState(() =>
    safeProcessOptions.slice(0, 2),
  );
  const [progressRows, setProgressRows] = useState([]);
  const [targetRows, setTargetRows] = useState([]);
  const [selectedTargetId, setSelectedTargetId] = useState('all');
  const [loading, setLoading] = useState(false);
  const [targetLoading, setTargetLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [targetErrorMessage, setTargetErrorMessage] = useState('');
  const [unitTypeData, setUnitTypeData] = useState({});
  const [customColors, setCustomColors] = useState({});
  const colors = useMemo(() => resolveProcessColors(safeProcessOptions, customColors),
    [safeProcessOptions, customColors]);

  const selectionWasChanged = useRef(false);
  useEffect(() => {
    setSelectedTargetId('all');
    setTargetRows([]);
  }, [projectName]);
  useEffect(() => {
    setSelectedProcesses((previous) => {
      const validPrevious = previous.filter((processName) =>
        safeProcessOptions.includes(processName),
      );

      if (validPrevious.length === previous.length && (previous.length || selectionWasChanged.current)) return previous;
      if (validPrevious.length > 0 || selectionWasChanged.current) return validPrevious;
      return safeProcessOptions.slice(0, 2);
    });
  }, [safeProcessOptions]);

  useEffect(() => {
    let isMounted = true;

    const fetchUnitTypes = async () => {
      if (!projectName) {
        if (isMounted) {
          setUnitTypeData({});
        }
        return;
      }

      try {
        const rows =
          await fetchAllProjectUnitTypes(
            projectName,
          );

        const mapped = {};

        rows.forEach((row) => {
          const buildingName =
            normalizeUnitTypeBuildingName(
              row?.building,
            );
          const unitCode =
            normalizeUnitTypeUnitCode(
              row?.unit,
            );
          const unitType =
            String(
              row?.unit_type || '',
            ).trim();

          if (
            !buildingName ||
            !unitCode ||
            !unitType
          ) {
            return;
          }

          mapped[
            `${buildingName}-${unitCode}`
          ] = unitType;
        });

        if (isMounted) {
          setUnitTypeData(mapped);
        }
      } catch (error) {
        console.error(
          '다중 공종 세대 타입 조회 오류:',
          error,
        );

        if (isMounted) {
          setUnitTypeData({});
        }
      }
    };

    fetchUnitTypes();

    return () => {
      isMounted = false;
    };
  }, [
    projectName,
  ]);

  useEffect(() => {
    let isMounted = true;

    const fetchProgressRows = async () => {
      if (!projectName || selectedProcesses.length === 0) {
        if (isMounted) {
        setLoading(false);
          setProgressRows([]);
          setErrorMessage('');
        }
        return;
      }

      setLoading(true);
      setErrorMessage('');

      try {
        const allRows = [];
        let from = 0;

        while (true) {
          const to = from + PAGE_SIZE - 1;
          const { data, error } = await supabase
            .from(progressTable)
            .select(
              'building, unit, process_type, status, completion_date',
            )
            .eq('project_name', projectName)
            .in('process_type', selectedProcesses)
            .order('building', { ascending: true })
            .order('unit', { ascending: true })
            .order('process_type', { ascending: true })
            .range(from, to);

          if (error) throw error;

          const pageRows = data || [];
          allRows.push(...pageRows);

          if (pageRows.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
        }

        if (isMounted) setProgressRows(allRows);
      } catch (error) {
        console.error('다중 공종 진척 데이터 조회 오류:', error);
        if (isMounted) {
          setProgressRows([]);
          setErrorMessage(
            error?.message || '다중 공종 진척 데이터를 불러오지 못했습니다.',
          );
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchProgressRows();

    return () => {
      isMounted = false;
    };
  }, [projectName, selectedProcesses, progressTable]);

  useEffect(() => {
    let isMounted = true;

    const fetchTargetRows =
      async () => {
        if (
          !projectName
        ) {
          if (isMounted) {
            setTargetRows([]);
            setTargetErrorMessage('');
          }

          return;
        }

        setTargetLoading(true);
        setTargetErrorMessage('');

        try {
          const allRows = [];
          let from = 0;

          while (true) {
            const to =
              from +
              PAGE_SIZE -
              1;

            const {
              data,
              error,
            } = await supabase
              .from(
                targetTable,
              )
              .select(
                TARGET_SELECT_COLUMNS,
              )
              .eq(
                'project_name',
                projectName,
              )
              .order(
                'sequence',
                {
                  ascending: true,
                },
              )
              .order(
                'updated_at',
                {
                  ascending: false,
                },
              )
              .range(
                from,
                to,
              );

            if (error) {
              throw error;
            }

            const pageRows =
              data || [];

            allRows.push(
              ...pageRows,
            );

            if (
              pageRows.length <
              PAGE_SIZE
            ) {
              break;
            }

            from +=
              PAGE_SIZE;
          }

          if (isMounted) {
            setTargetRows(
              allRows,
            );
          }
        } catch (error) {
          console.error(
            '다중 공종 방통구간 조회 오류:',
            error,
          );

          if (isMounted) {
            setTargetRows([]);

            setTargetErrorMessage(
              error?.code ===
                '42P01'
                ? '방통구간 테이블이 없어 다중 공종 화면에는 구간선을 표시하지 못했습니다.'
                : error?.message ||
                  '방통구간을 불러오지 못했습니다.',
            );
          }
        } finally {
          if (isMounted) {
            setTargetLoading(
              false,
            );
          }
        }
      };

    fetchTargetRows();

    return () => {
      isMounted = false;
    };
  }, [
    projectName,
    targetTable,
  ]);

  const buildingTypeSummaries = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(
          safeBuildingConfigs,
        ).map(
          ([
            buildingName,
            config,
          ]) => [
            buildingName,
            getBuildingTypeSummary({
              buildingName,
              config,
              unitTypeData,
            }),
          ],
        ),
      ),
    [
      safeBuildingConfigs,
      unitTypeData,
    ],
  );

  const typeFooterRowSlots = useMemo(() => {
    let maxRows = 1;

    Object.values(
      buildingTypeSummaries,
    ).forEach((summary) => {
      maxRows = Math.max(
        maxRows,
        1 +
          Number(
            summary?.exceptionRows?.length ||
              0,
          ),
      );
    });

    return maxRows;
  }, [buildingTypeSummaries]);

  const progressMap = useMemo(() => {
    const mapped = {};

    progressRows.forEach((row) => {
      const buildingName = String(row.building ?? '');
      const unitCode = String(row.unit ?? '');
      const processName = row.process_type;

      if (!buildingName || !unitCode || !processName) return;

      const cellKey = getCellKey(buildingName, unitCode);
      if (!mapped[cellKey]) mapped[cellKey] = {};

      mapped[cellKey][processName] = {
        status: row.status,
        date: row.completion_date,
      };
    });

    return mapped;
  }, [progressRows]);

  const validCellKeys = useMemo(
    () => getProjectCellKeys(safeBuildingConfigs),
    [safeBuildingConfigs],
  );

  const progressTargetGroups =
    useMemo(
      () =>
        groupProgressTargetRows(
          targetRows,
          safeProcessOptions,
        ),
      [
        safeProcessOptions,
        targetRows,
      ],
    );

  const targetLinesByBuilding =
    useMemo(() => {
      const result = {};

      Object.keys(
        safeBuildingConfigs,
      ).forEach(
        (buildingName) => {
          result[buildingName] =
            progressTargetGroups
              .map(
                (
                  target,
                  index,
                ) => ({
                  id:
                    target.id,
                  label:
                    target.target_name,
                  color:
                    TARGET_COLORS[
                      index %
                        TARGET_COLORS.length
                    ],
                  floor:
                    Number(
                      target
                        .building_floor_targets?.[
                        buildingName
                      ],
                    ) || 0,
                  processLabel:
                    target.process_types.join(
                      ', ',
                    ),
                }),
              )
              .filter(
                (line) =>
                  line.floor > 0,
              );
        },
      );

      return result;
    }, [
      progressTargetGroups,
      safeBuildingConfigs,
    ]);

  const targetScopes = useMemo(
    () => buildProgressTargetScopes(progressTargetGroups, safeBuildingConfigs),
    [progressTargetGroups, safeBuildingConfigs],
  );
  const selectedTarget = targetScopes.find(target => target.id === selectedTargetId);
  const allBuildings = useMemo(() => Object.entries(safeBuildingConfigs)
    .sort(([a], [b]) => a.localeCompare(b, 'ko', { numeric: true })), [safeBuildingConfigs]);
  const bands = useMemo(() => allBuildings.length <= 5 ? [] :
    Array.from({length: Math.ceil(allBuildings.length / 5)}, (_, i) => {
      const entries = allBuildings.slice(i * 5, i * 5 + 5);
      const label = entries[0][0] + (entries.length > 1 ? ' – ' + entries.at(-1)[0] : '');
      return { id: 'band:' + i, label, entries };
    }), [allBuildings]);
  const band = bands.find(item => item.id === selectedTargetId);
  const buildings = band?.entries || allBuildings;
  const scopeLabel = selectedTargetId === 'all' ? '전체 동' : band?.label || selectedTarget?.target_name || '선택 구간 없음';
  const scopedCellKeys = useMemo(() => {
    if (band) return getProjectCellKeys(Object.fromEntries(band.entries));
    return selectedTargetId === 'all' ? validCellKeys : selectedTarget?.cellKeys || new Set();
  }, [band, selectedTargetId, validCellKeys, selectedTarget]);

  const processStats = useMemo(
    () =>
      selectedProcesses.map((processName) => {
        let completed = 0;

        scopedCellKeys.forEach((cellKey) => {
          if (progressMap[cellKey]?.[processName]?.status === '작업완료') {
            completed += 1;
          }
        });

        const total = scopedCellKeys.size;
        const percentage = total === 0 ? 0 : (completed / total) * 100;

        return {
          processName,
          completed,
          total,
          percentage,
          color: colors[processName],
        };
      }),
    [progressMap, selectedProcesses, scopedCellKeys, colors],
  );

  const allDone = useMemo(() => new Set([...scopedCellKeys].filter(key => selectedProcesses.length &&
    selectedProcesses.every(name => progressMap[key]?.[name]?.status === '작업완료'))),
  [progressMap, scopedCellKeys, selectedProcesses]);
  const n = selectedProcesses.length;
  const handleProcessChange = nextValue => {
    selectionWasChanged.current = true;
    setSelectedProcesses(nextValue);
  };
  const hasGrid = n > 0 && buildings.length > 0;
  useFittedFloors(grid, hasGrid ? Math.max(...buildings.map(([, config]) => Number(config.floors) || 1)) : 0);

  return (
    <div className="pc-work pc-multi">
      <div className="pc-toolbar">
        <ProcessPicker options={safeProcessOptions} selected={selectedProcesses} colors={colors}
          onSelect={handleProcessChange} />
        <label className="pc-scope">
          집계 구간
          <select className="pc-btn" aria-label="수량 집계 구간" value={selectedTargetId}
            disabled={targetLoading || Boolean(targetErrorMessage)}
            onChange={event => {
              if (grid.current) grid.current.parentElement.scrollLeft = 0;
              setSelectedTargetId(event.target.value);
            }}>
            <option value="all">전체 동</option>
            {bands.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            {selectedTargetId !== 'all' && !selectedTarget && !band &&
              <option value={selectedTargetId}>선택 구간 없음</option>}
            {targetScopes.map(target => <option key={target.id} value={target.id}>{target.target_name}</option>)}
          </select>
        </label>
        <label className="pc-hatch">
          <input type="checkbox" checked={showInProgress} onChange={event => setShowInProgress(event.target.checked)} />
          작업 중 빗금
        </label>
        <button className="pc-btn pc-push pc-preset-toggle" aria-expanded={panelOpen}
          aria-controls={panelOpen ? 'pc-presets' : undefined} onClick={() => setPanelOpen(open => !open)}>
          <Tune />공정 저장 및 설정
        </button>
      </div>
      <div className="pc-multi-body">
        <div className="pc-multi-main">
          {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
          {targetErrorMessage && <Alert severity="warning">{targetErrorMessage}</Alert>}
          {n > 0 && (
            <div className={n > 3 ? 'pc-stats is-compact' : 'pc-stats'} style={{ '--columns': n, '--half': Math.ceil(n / 2) }}>
              {processStats.map(stat => (
                <button key={stat.processName} title={processLabel(stat.processName) + ' · ' + stat.completed.toLocaleString() + ' / ' + stat.total.toLocaleString() + '세대 · 현황 입력 열기'}
                  aria-label={processLabel(stat.processName) + ' 현황 입력'}
                  onClick={() => onOpenGrid?.(stat.processName)} disabled={!onOpenGrid}>
                  <span>
                    <i style={{ backgroundColor: stat.color }} />
                    <b>{processLabel(stat.processName)}</b>
                    <span>{stat.completed.toLocaleString()}<span className="pc-stat-total"> / {stat.total.toLocaleString()}</span></span>
                    <strong>{stat.percentage.toFixed(1)}%</strong>
                  </span>
                  <div className="pc-bar"><i style={{ width: stat.percentage + '%', backgroundColor: stat.color }} /></div>
                </button>
              ))}
            </div>
          )}
          <section className="pc-card pc-grid">
            <div className="pc-head">
              <Apartment />세대별 진척 현황
              <span className="pc-key">호수 <b>완료 수</b></span>
              {n > 0 && <span className="pc-totals">{scopeLabel} · {n}개 공종 모두 완료
                <b>{allDone.size.toLocaleString()} / {scopedCellKeys.size.toLocaleString()}세대</b>
              </span>}
            </div>
            <div className="pc-viewport" aria-busy={loading || targetLoading}>
              {!hasGrid ? (
                <div className="pc-message">{!n ? '비교할 공종을 선택하세요.' : '이 현장에 등록된 동 설정이 없습니다.'}</div>
              ) : (
                <div ref={grid} className="pc-buildings">
                  {buildings.map(([buildingName, config]) => (
                    <MultiProcessBuildingGrid key={buildingName} buildingName={buildingName} config={config}
                      scopedCellKeys={scopedCellKeys} allDone={allDone} showInProgress={showInProgress}
                      selectedProcesses={selectedProcesses} colors={colors} progressMap={progressMap}
                      unitTypeSummary={buildingTypeSummaries[buildingName]} typeFooterRowSlots={typeFooterRowSlots}
                      targetLines={targetLinesByBuilding[buildingName]} />
                  ))}
                </div>
              )}
            </div>
            {(loading || targetLoading) && <div className="pc-multi-loading" role="status">
              <CircularProgress size={24} />진척 현황을 불러오는 중입니다.
            </div>}
          </section>
        </div>
        {panelOpen && (
          <MultiProcessPresets key={projectName} projectName={projectName} options={safeProcessOptions}
            selected={selectedProcesses} colors={colors} onSelect={handleProcessChange}
            onColors={setCustomColors} onClose={() => setPanelOpen(false)} />
        )}
      </div>
    </div>
  );
}
