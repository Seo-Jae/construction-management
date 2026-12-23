import { useProcessLabel } from '../contexts/ProcessLabels.jsx';
// v52.48.5.44.37 다중공종 Autocomplete 가상 기준좌표 보정
// v52.48.5.44.6.4 다중공종 셀확대·필로티X·하단타입
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  Chip,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  MenuItem,
  Paper,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import Apartment from '@mui/icons-material/Apartment';
import BuildingPager from '../components/BuildingPager.jsx';
import PrintIcon from '@mui/icons-material/Print';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import { supabase } from '../supabaseClient';
import { MULTI_PROGRESS_PRINT_CSS, prepareMultiProgressPrint, clearMultiProgressPrint } from '../utils/multiProgressPrint.js';
import {
  buildFloorVisualCells,
  getBuildingCellKeys,
  getCanonicalUnitNumber,
  getCellKey,
  getProjectCellKeys,
  getUnitType,
} from '../utils/buildingUnits.js';

import SystemPageTitle from '../components/SystemPageTitle.jsx';
import SystemRefreshButton from '../components/SystemRefreshButton.jsx';
import ScaleAwareAutocompletePopper from '../components/ScaleAwareAutocompletePopper.jsx';
import MultiProcessPresets from '../components/MultiProcessPresets.jsx';
import { buildProgressTargetScopes } from '../utils/progressTargetScope.js';
const PAGE_SIZE = 1000;
const UNIT_TYPE_PAGE_SIZE = 1000;

// 공정별 현황 입력과 동일한 골구도 기본 셀 크기
const GRID_CELL_WIDTH = 41;
const GRID_CELL_HEIGHT = 'var(--pc-row, 22px)';
const GRID_CELL_GAP = 2;
const GRID_ROW_GAP = 1;
const TYPE_ROW_HEIGHT = 17;

const PROCESS_COLORS = [
  '#38bdf8',
  '#fb7185',
  '#ef4444',
  '#84cc16',
  '#f59e0b',
  '#22d3ee',
  '#f472b6',
  '#34d399',
  '#818cf8',
  '#fb923c',
  '#14b8a6',
  '#e11d48',
];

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

const getProcessColor = (processName, processOptions, colors = {}) => {
  if (/^#[0-9a-f]{6}$/i.test(colors[processName] || '')) return colors[processName];
  const processIndex = processOptions.indexOf(processName);
  const safeIndex = processIndex >= 0 ? processIndex : 0;
  return PROCESS_COLORS[safeIndex % PROCESS_COLORS.length];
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

function countColor(n, total) {
  if (!n) return '#ffffff';
  if (n === total) return '#21679d';
  const ratio = (n - 1) / Math.max(1, total - 2);
  return `hsl(207 57% ${89 - ratio * 20}%)`;
}

function MultiStatusCell({
  countMode,
  buildingName,
  unitCode,
  selectedProcesses,
  processOptions,
  colors,
  showInProgress,
  progressMap,
  cellWidth = GRID_CELL_WIDTH,
}) {
  const processLabel = useProcessLabel();
  const cellKey = getCellKey(buildingName, unitCode);
  const cellProgress = progressMap[cellKey] || {};

  const completedProcesses = selectedProcesses.filter(
    (processName) => cellProgress[processName]?.status === '작업완료',
  );
  const done = completedProcesses.length;
  const working = showInProgress && selectedProcesses.some(name => cellProgress[name]?.status === '작업중');

  const tooltipContent = (
    <Box sx={{ py: 0.25 }}>
      <Typography sx={{ fontSize: '0.75rem', fontWeight: 800, mb: 0.5 }}>
        {buildingName} {unitCode}호
      </Typography>

      {selectedProcesses.map((processName) => {
        const item = cellProgress[processName];
        const isCompleted = item?.status === '작업완료';
        const color = getProcessColor(processName, processOptions, colors);

        return (
          <Box
            key={processName}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              mb: 0.25,
              whiteSpace: 'nowrap',
            }}
          >
            <Box
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: isCompleted ? color : '#64748b',
              }}
            />
            <Typography sx={{ fontSize: '0.7rem' }}>
              {processLabel(processName)}: {isCompleted ? '완료' : item?.status === '작업중' ? '작업중' : '미완료'}
              {(isCompleted || item?.status === '작업중') && item?.date
                ? ` (${formatCompletionDate(item.date)})`
                : ''}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );

  return (
    <Tooltip title={tooltipContent} placement="top" arrow>
      <Box
        sx={{
          position: 'relative',
          width: cellWidth,
          height: GRID_CELL_HEIGHT,
          flex: `0 0 ${cellWidth}px`,
          border: '1px solid #cbd5e1',
          bgcolor: '#ffffff',
          overflow: 'hidden',
          cursor: 'default',
          boxSizing: 'border-box',
        }}
      >
        {countMode ? <div style={{ position: 'absolute', inset: 0,
          backgroundColor: countColor(done, selectedProcesses.length),
          backgroundImage: working ? 'repeating-linear-gradient(135deg, transparent 0 4px, #5799cd55 4px 6px)' : 'none' }} /> : (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
          }}
        >
          {selectedProcesses.map((processName, index) => {
            const isCompleted =
              cellProgress[processName]?.status === '작업완료';
            const color = getProcessColor(processName, processOptions, colors);

            return (
              <Box
                key={processName}
                sx={{
                  flex: '1 1 0',
                  minWidth: 0,
                  bgcolor: isCompleted ? color : '#ffffff',
                  backgroundImage: showInProgress && cellProgress[processName]?.status === '작업중'
                    ? `repeating-linear-gradient(135deg, ${color} 0px, ${color} 2px, #ffffff 2px, #ffffff 5px)`
                    : 'none',
                  printColorAdjust: 'exact',
                  WebkitPrintColorAdjust: 'exact',
                  borderRight:
                    index < selectedProcesses.length - 1
                      ? '1px solid rgba(148, 163, 184, 0.45)'
                      : 'none',
                }}
              />
            );
          })}
        </Box>
        )}

        <Typography
          component="span"
          sx={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '100%',
            height: '100%',
            fontSize: '11px',
            lineHeight: 1,
            fontWeight: completedProcesses.length > 0 ? 800 : 500,
            color: countMode && done > 0 && done === selectedProcesses.length ? '#fff' : '#102f49',
            textShadow:
              !countMode && completedProcesses.length > 0
                ? '0 0 2px #ffffff, 0 0 3px #ffffff'
                : 'none',
            userSelect: 'none',
          }}
        >
          {unitCode}
        </Typography>
      </Box>
    </Tooltip>
  );
}

function MultiProcessBuildingGrid({
  countMode, scopedCellKeys, allDone,
  buildingName,
  config,
  selectedProcesses,
  processOptions,
  colors,
  showInProgress,
  progressMap,
  unitTypeData = {},
  typeFooterRowSlots = 1,
  targetLines = [],
}) {
  const floors = Number(config?.floors) || 0;
  const keys = [...getBuildingCellKeys(buildingName, config)].filter(key => scopedCellKeys.has(key));
  const complete = keys.filter(key => allDone.has(key)).length;

  const unitTypeSummary = useMemo(
    () =>
      getBuildingTypeSummary({
        buildingName,
        config,
        unitTypeData,
      }),
    [
      buildingName,
      config,
      unitTypeData,
    ],
  );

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
                      countMode={countMode}
                    key={visualKey}
                    buildingName={buildingName}
                    unitCode={cell.unitCode}
                    selectedProcesses={selectedProcesses}
                    processOptions={processOptions}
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
}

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
  const [countMode, setCountMode] = useState(true);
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
  const [refreshKey, setRefreshKey] = useState(0);
  const [unitTypeData, setUnitTypeData] = useState({});
  const [colors, setColors] = useState({});
  const [colorProcess, setColorProcess] = useState('');
  const [draftColor, setDraftColor] = useState('#38bdf8');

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
    refreshKey,
  ]);

  useEffect(() => {
    let isMounted = true;

    const fetchProgressRows = async () => {
      if (!projectName || selectedProcesses.length === 0) {
        if (isMounted) {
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
  }, [projectName, selectedProcesses, refreshKey, progressTable]);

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
    refreshKey,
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
          color: getProcessColor(processName, safeProcessOptions, colors),
        };
      }),
    [progressMap, safeProcessOptions, selectedProcesses, scopedCellKeys, colors],
  );

  const allDone = useMemo(() => new Set([...scopedCellKeys].filter(key => selectedProcesses.length &&
    selectedProcesses.every(name => progressMap[key]?.[name]?.status === '작업완료'))),
  [progressMap, scopedCellKeys, selectedProcesses]);
  const n = selectedProcesses.length;
  const legend = n > 5 ? [0, 1, Math.floor(n/2), n-1, n] : Array.from({length: n+1}, (_,i) => i);
  const handleProcessChange = (_event, nextValue) => {
    selectionWasChanged.current = true;
    setSelectedProcesses(nextValue);
  };

  useEffect(() => {
    const prepare = () => prepareMultiProgressPrint(document.getElementById('multi-progress-print-area'));
    window.addEventListener('beforeprint', prepare);
    window.addEventListener('afterprint', clearMultiProgressPrint);
    return () => {
      window.removeEventListener('beforeprint', prepare);
      window.removeEventListener('afterprint', clearMultiProgressPrint);
      clearMultiProgressPrint();
    };
  }, []);

  const handlePrint = () => {
    window.print();
  };

  return (
    <>
      <style>{MULTI_PROGRESS_PRINT_CSS}</style>

      <Box
        className="pc-work pc-multi" id="multi-progress-print-area"
        sx={{
          height: '100%',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
        }}
      >
        <Box
          className="multi-progress-print-only"
          sx={{
            display: 'none',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 2,
            pb: 1,
            borderBottom: '2px solid #0f172a',
          }}
        >
          <Box>
            <SystemPageTitle
              title="다중 공종 진척 현황"
              help="세대별 여러 공정의 진척 상태를 한 화면에서 비교하고 공정별 진행상태를 확인합니다."
            />
            <Typography sx={{ mt: 0.2, fontSize: '0.72rem', color: '#475569' }}>
              {projectName || '현장명 미등록'}
            </Typography>
          </Box>

          <Typography
            sx={{
              maxWidth: '65%',
              textAlign: 'right',
              fontSize: '0.72rem',
              fontWeight: 700,
              color: '#334155',
            }}
          >
            집계 구간: {scopeLabel} · 선택 공종: {selectedProcesses.map(processLabel).join(', ') || '-'}
          </Typography>
        </Box>
      <div className="pc-toolbar multi-progress-no-print">
        <Autocomplete
          multiple
          slots={{ popper: ScaleAwareAutocompletePopper }}
          disableCloseOnSelect
          getOptionLabel={processLabel}
          options={safeProcessOptions}
          value={selectedProcesses}
          onChange={handleProcessChange}
          sx={{ flex: '1 1 285px', minWidth: 200 }}
          renderOption={(props, option, { selected }) => (
            <li {...props}>
              <Checkbox
                icon={<CheckBoxOutlineBlankIcon fontSize="small" />}
                checkedIcon={<CheckBoxIcon fontSize="small" />}
                checked={selected}
                sx={{ mr: 1, p: 0.25 }}
              />
              {processLabel(option)}
            </li>
          )}
          renderTags={(value, getTagProps) =>
            value.map((option, index) => {
              const color = getProcessColor(option, safeProcessOptions, colors);
              const tagProps = getTagProps({ index });

              return (
                <Chip
                  {...tagProps}
                  key={option}
                  label={processLabel(option)}
                  size="small"
                  sx={{
                    bgcolor: countMode ? '#e7f1fb' : `${color}22`,
                    border: countMode ? '1px solid #d5e5f5' : `1px solid ${color}`,
                    color: '#0f172a',
                    fontWeight: 700,
                  }}
                />
              );
            })
          }
          renderInput={(params) => (
            <TextField
              {...params}
              size="small" label="비교 공종" placeholder="공종 추가"
            />
          )}
        />
        <div className="pc-group">
          <button className="pc-btn" aria-pressed={countMode} onClick={() => setCountMode(true)}>완료 수</button>
          <button className="pc-btn" aria-pressed={!countMode} onClick={() => setCountMode(false)}>공종 색상</button>
        </div>
          <FormControlLabel sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '0.75rem', whiteSpace: 'nowrap' } }}
            control={<Checkbox size="small" checked={showInProgress} onChange={(_, checked) => setShowInProgress(checked)} sx={{ p: 0.5 }} />}
            label="작업 중 빗금" />
        <TextField select size="small" label="수량 집계 구간"
          value={selectedTargetId}
          disabled={targetLoading || Boolean(targetErrorMessage)}
          onChange={event => setSelectedTargetId(event.target.value)}
          sx={{ minWidth: 125, maxWidth: 220 }}>
          <MenuItem value="all">전체 동</MenuItem>
          {bands.map(item => <MenuItem key={item.id} value={item.id}>{item.label}</MenuItem>)}
          {selectedTargetId !== 'all' && !selectedTarget && !band &&
            <MenuItem value={selectedTargetId}>선택 구간 없음</MenuItem>}
          {targetScopes.map(target => <MenuItem key={target.id} value={target.id}>
            {target.target_name}
          </MenuItem>)}
        </TextField>

        <MultiProcessPresets
          key={projectName}
          projectName={projectName}
          selectedProcesses={selectedProcesses}
          processOptions={safeProcessOptions}
          colors={colors}
          onApply={(processes, savedColors) => {
            handleProcessChange(null, processes);
            setColors(savedColors);
          }}
        />

        <Tooltip title="다중 공종 진척 현황 인쇄">
          <IconButton
            size="small"
            aria-label="다중 공종 진척 현황 인쇄"
            onClick={handlePrint}
            disabled={selectedProcesses.length === 0}
            sx={{
              width: 34,
              height: 34,
              flexShrink: 0,
              border: '1px solid #93c5fd',
              borderRadius: 1,
              color: '#2563eb',
              bgcolor: '#ffffff',
              '&:hover': {
                bgcolor: '#eff6ff',
                borderColor: '#60a5fa',
              },
            }}
          >
            <PrintIcon sx={{ fontSize: 19 }} />
          </IconButton>
        </Tooltip>

        <SystemRefreshButton
          onClick={() => setRefreshKey((previous) => previous + 1)}
          loading={loading || targetLoading}
          disabled={selectedProcesses.length === 0}
          label="다중 공종 진척 현황 새로고침"
        />
      </div>

      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

      {targetErrorMessage && (
        <Alert severity="warning">
          {targetErrorMessage}
        </Alert>
      )}

      {selectedProcesses.length === 0 && (
        <Alert severity="info">표시할 공종을 한 개 이상 선택해주세요.</Alert>
      )}

      {!!n && <div className="multi-progress-stats pc-stats">
        {processStats.map(stat => (
          <button key={stat.processName} title={countMode && onOpenGrid ? '공종별 현황 입력 열기' : '클릭하여 공종 색상 변경'}
            aria-label={processLabel(stat.processName) + (countMode && onOpenGrid ? ' 현황 입력' : ' 색상 변경')}
            onClick={() => {
              if (countMode && onOpenGrid) return onOpenGrid(stat.processName);
              setColorProcess(stat.processName);
              setDraftColor(stat.color);
            }}>
            <span><b>{processLabel(stat.processName)}</b>
              {stat.completed.toLocaleString()} / {stat.total.toLocaleString()}
              <b>{stat.percentage.toFixed(1)}%</b></span>
            <div className="pc-bar"><i style={{ width: stat.percentage + '%', background: countMode ? undefined : stat.color }} /></div>
          </button>
        ))}
      </div>}
      <section className="pc-card pc-grid">
        <div className="pc-head">
          <Apartment />{countMode ? '세대별 완료 공종 수' : '세대별 공종 색상'}
          <div className="multi-progress-no-print pc-push">
            <BuildingPager grid={grid} names={buildings.map(([name]) => name)} />
          </div>
        </div>
        <div className="pc-legend">
          {countMode ? legend.map(i => <span key={i}><i style={{ background: countColor(i,n) }} />
            {!i ? '미완료' : i === n ? '전부 완료' : i + '개 완료'}</span>)
            : processStats.map(s => <span key={s.processName}><i style={{ background: s.color }} />{processLabel(s.processName)}</span>)}
          <span className="pc-push">비교 공종 <b>{n}개</b></span>
        </div>

      <Paper
          className="multi-progress-scroll pc-viewport"
        variant="outlined"
        sx={{
          position: 'relative',
          flexGrow: 1,
          minHeight: 0,
          overflowX: 'auto',
          overflowY: 'auto',
          p: 0.75,
          borderColor: 'transparent',
          boxShadow: 'none',
          bgcolor: '#ffffff',
        }}
      >
        {(loading || targetLoading) && (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              zIndex: 10,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 1,
              bgcolor: 'rgba(248, 250, 252, 0.82)',
            }}
          >
            <CircularProgress size={32} />
            <Typography variant="body2" color="text.secondary">
              공종별 완료 데이터와 방통구간을 불러오는 중입니다.
            </Typography>
          </Box>
        )}

        {Object.keys(safeBuildingConfigs).length === 0 ? (
          <Box
            sx={{
              minHeight: 260,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Typography color="text.secondary">
              이 현장에 등록된 동 설정이 없습니다.
            </Typography>
          </Box>
        ) : (
          <Box
            key={band?.id || 'all'}
            ref={grid}
            className="multi-progress-buildings pc-buildings"
            style={{ '--pc-floors': Math.max(1, ...buildings.map(([,config]) => config.floors || 1)) }}
            sx={{
              height: 'max-content',
              minWidth: 'max-content',
              minHeight: '100%',
              display: 'flex',
              alignItems: 'flex-end',
              gap: 2.5,
              pb: 0.5,
            }}
          >
            {buildings.map(([buildingName, config]) => (
                <MultiProcessBuildingGrid
                  countMode={countMode} scopedCellKeys={scopedCellKeys} allDone={allDone}
                  showInProgress={showInProgress}
                  key={buildingName}
                  buildingName={buildingName}
                  config={config}
                  selectedProcesses={selectedProcesses}
                  processOptions={safeProcessOptions}
                  colors={colors}
                  progressMap={progressMap}
                  unitTypeData={unitTypeData}
                  typeFooterRowSlots={
                    typeFooterRowSlots
                  }
                  targetLines={
                    targetLinesByBuilding[
                      buildingName
                    ] || []
                  }
                />
              ))}
          </Box>
        )}
      </Paper>
        <div className="pc-foot">
          <b>{scopeLabel} · 모든 비교 공종 완료 {allDone.size.toLocaleString()} / {scopedCellKeys.size.toLocaleString()}세대</b>
          {showInProgress && <span className="pc-push">빗금은 작업 중</span>}
        </div>
      </section>
    </Box>
      <Dialog open={Boolean(colorProcess)} onClose={() => setColorProcess('')} maxWidth="xs" fullWidth>
        <DialogTitle>{processLabel(colorProcess)} 색상 설정</DialogTitle>
        <DialogContent>
          <Box component="input" type="color" aria-label="공종 색상" value={draftColor}
            onChange={event => setDraftColor(event.target.value)} sx={{ width: '100%', height: 64, cursor: 'pointer' }} />
          <Typography variant="body2" sx={{ mt: 1 }}>설정을 저장하면 선택한 색상도 함께 저장됩니다.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setColors(previous => { const next = { ...previous }; delete next[colorProcess]; return next; }); setColorProcess(''); }}>기본 색상</Button>
          <Button onClick={() => setColorProcess('')}>취소</Button>
          <Button variant="contained" onClick={() => { setCountMode(false); setColors(previous => ({ ...previous, [colorProcess]: draftColor })); setColorProcess(''); }}>적용</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
