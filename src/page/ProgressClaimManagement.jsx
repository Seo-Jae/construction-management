// v52.48.5.44.7.6.3 기성삭제 후 계약마스터 강제동기화 보완
// v52.48.5.44.7.6 기성삭제-계약품목 공정연결 완전초기화
// v52.48.5.44.7.5 기성양식-계약품목 공정연결 즉시 동기화
// v52.48.5.44.7.4 기성회차 삭제 시 표준계약 잔여데이터 정리
// v52.48.5.44.7.3 기성회차 삭제 + 구분 누락 진단
// v52.48.5.44.7.2 최초계약 양식 구분 안내
// v52.48.5.44.7.1 최초계약 빈양식 다운로드
// v52.48.5.44.7 기성 표준양식 다운로드·업로드 v1
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { CacheProvider } from '@emotion/react';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { useClaimWindow } from '../hooks/useClaimWindow.js';
import { useDraftGuard } from '../hooks/useDraftNavigation.jsx';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Fade,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import SaveRoundedIcon from '@mui/icons-material/SaveRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ExcelJS from 'exceljs';
import { supabase } from '../supabaseClient';
import KoreanMonthSelect from '../components/KoreanMonthSelect.jsx';
import { ClaimChangeTable, ClaimComparison, ClaimHistory, ClaimMetrics } from './ProgressClaimReview.jsx';
import { compareClaimItems, getClaimNeighbors, parseClassification } from '../utils/progressClaimReview.js';
import './ProgressClaimManagement.css';
import ClaimWorksheet from '../components/ClaimWorksheet';
import { claimProcessColumn, claimQuantityColumn, startClaimItems } from '../utils/claimWorksheet';

const DIRECT_SECTION_START = '[직접공사비]';
const GRAND_TOTAL_LABEL = '공사비합계';

const moneyFormatter = new Intl.NumberFormat('ko-KR', {
  maximumFractionDigits: 0,
});

const quantityFormatter = new Intl.NumberFormat('ko-KR', {
  maximumFractionDigits: 4,
});

const numberCellSx = {
  whiteSpace: 'nowrap',
  textAlign: 'right',
  fontVariantNumeric: 'tabular-nums',
};

const headerCellSx = {
  bgcolor: '#e2e8f0',
  color: '#334155',
  fontSize: '0.68rem',
  fontWeight: 900,
  lineHeight: 1.25,
  whiteSpace: 'nowrap',
  borderRight: '1px solid #cbd5e1',
  py: 0.8,
};

const bodyCellSx = {
  color: '#334155',
  fontSize: '0.67rem',
  borderRight: '1px solid #e2e8f0',
  py: 0.55,
};


const DEFAULT_CONTRACT_VERSION = '최초계약';
const COLUMN_WIDTHS_STORAGE_KEY = 'progressClaimColumnWidthsV26';
const PROCESS_SEPARATOR = ' + ';
const MAIN_ROW_HEIGHT = 40;
const DIALOG_ROW_HEIGHT = 38;
const TABLE_OVERSCAN = 8;
const GROUP_HEADER_HEIGHT = 30;
const SUPABASE_PAGE_SIZE = 1000;

const STANDARD_CLAIM_TEMPLATE_ID = 'CM_PROGRESS_CLAIM_TEMPLATE';
const STANDARD_CLAIM_TEMPLATE_VERSION = '1';
const STANDARD_CLAIM_SHEET_NAME = '기성입력양식';
const STANDARD_CLAIM_SYSTEM_SHEET_NAME = '_SYSTEM';
const STANDARD_CLAIM_DATA_START_ROW = 7;
const STANDARD_CLAIM_ITEM_KEY_COLUMN = 31; // AE
const STANDARD_CLAIM_NEW_CONTRACT_ROW_COUNT = 500;
const STANDARD_CLAIM_NEW_CONTRACT_DATA_START_ROW = 8;

const EXCLUDED_CLAIM_PROCESS_OPTIONS = new Set(['허리먹']);

const DEFAULT_CLAIM_PROCESS_OPTIONS = [
  '바닥먹',
  '단열',
  '합지',
  '경량벽체',
  '세대천정',
  '공용홀천정',
  '몰딩',
  '걸레받이',
  '수장',
  '외주',
  '직영',
  '기타',
];

const CLAIM_TABLE_COLUMNS = [
  { key: 'selected', label: '선택', width: 40, min: 36, max: 50, align: 'center' },
  { key: 'row', label: '행', width: 44, min: 40, max: 70, align: 'left' },
  { key: 'classification', label: '구분', width: 88, min: 72, max: 180, align: 'left' },
  { key: 'option', label: '옵션', width: 50, min: 46, max: 90, align: 'left' },
  { key: 'item', label: '품명', width: 145, min: 105, max: 360, align: 'left' },
  { key: 'specification', label: '규격', width: 200, min: 120, max: 420, align: 'left' },
  { key: 'unit', label: '단위', width: 46, min: 42, max: 90, align: 'left' },
  { key: 'process', label: '공정 연결', width: 120, min: 105, max: 240, align: 'left' },
  { key: 'contractQuantity', label: '수량', width: 70, min: 64, max: 120, align: 'right' },
  { key: 'contractMaterial', label: '재료비', width: 84, min: 76, max: 150, align: 'right' },
  { key: 'contractLabor', label: '노무비', width: 84, min: 76, max: 150, align: 'right' },
  { key: 'contractExpense', label: '경비', width: 76, min: 70, max: 140, align: 'right' },
  { key: 'contractTotal', label: '합계', width: 92, min: 82, max: 160, align: 'right' },
  { key: 'currentQuantity', label: '수량', width: 70, min: 64, max: 120, align: 'right' },
  { key: 'currentMaterial', label: '재료비', width: 84, min: 76, max: 150, align: 'right' },
  { key: 'currentLabor', label: '노무비', width: 84, min: 76, max: 150, align: 'right' },
  { key: 'currentExpense', label: '경비', width: 76, min: 70, max: 140, align: 'right' },
  { key: 'currentTotal', label: '합계', width: 92, min: 82, max: 160, align: 'right' },
  { key: 'cumulative', label: '누계금액', width: 92, min: 82, max: 160, align: 'right' },
  { key: 'rate', label: '누계율', width: 64, min: 58, max: 105, align: 'right' },
];

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const getDefaultColumnWidths = () =>
  Object.fromEntries(CLAIM_TABLE_COLUMNS.map((column) => [column.key, column.width]));

const loadStoredColumnWidths = () => {
  const defaults = getDefaultColumnWidths();

  if (typeof window === 'undefined') return defaults;

  try {
    const parsed = JSON.parse(window.localStorage.getItem(COLUMN_WIDTHS_STORAGE_KEY) || '{}');
    CLAIM_TABLE_COLUMNS.forEach((column) => {
      const storedValue = Number(parsed[column.key]);
      if (Number.isFinite(storedValue)) {
        defaults[column.key] = clamp(storedValue, column.min, column.max);
      }
    });
  } catch (error) {
    console.warn('기성내역 열 너비 설정을 불러오지 못했습니다:', error);
  }

  return defaults;
};

const estimateTextWidth = (value) => {
  const text = String(value ?? '');
  const textWidth = Array.from(text).reduce(
    (total, character) => total + (character.charCodeAt(0) > 255 ? 11 : 7),
    0,
  );
  return textWidth + 28;
};

const normalizeText = (value) =>
  String(value || '')
    .replace(/\s+/g, '')
    .trim();

const HOUSEHOLD_TYPE_PATTERN = /^(68A|68B|84A|84B|101)$/i;

const getRawItemTypeLabel = (item) =>
  String(item?.housing_type || item?.classification || '미분류').trim() || '미분류';

const getItemTypeLabel = (item) => {
  const rawType = getRawItemTypeLabel(item);
  return HOUSEHOLD_TYPE_PATTERN.test(rawType) ? '세대' : rawType;
};

const getSameItemGroupKey = (item) =>
  `${getItemTypeLabel(item)}::${String(item?.base_item_name || item?.item_name || '').trim()}`;

const getItemSourceKeys = (item) =>
  Array.isArray(item?.group_source_keys) && item.group_source_keys.length > 0
    ? item.group_source_keys
    : [item?.source_key].filter(Boolean);

const buildGroupedClaimItems = (sourceItems) => {
  const groups = new Map();

  sourceItems.forEach((item) => {
    const groupKey = getSameItemGroupKey(item);
    const existing = groups.get(groupKey);

    if (!existing) {
      groups.set(groupKey, {
        ...item,
        source_key: `group:${groupKey}`,
        source_row_no: item.source_row_no,
        housing_type: getItemTypeLabel(item),
        classification: getItemTypeLabel(item),
        work_zone: '',
        item_name: item.base_item_name || item.item_name,
        base_item_name: item.base_item_name || item.item_name,
        group_source_keys: [item.source_key],
        group_count: 1,
        group_row_numbers: [item.source_row_no],
        group_specifications: new Set([String(item.specification || '').trim()].filter(Boolean)),
        group_units: new Set([String(item.unit || '').trim()].filter(Boolean)),
        group_options: new Set([String(item.option_type || '').trim()].filter(Boolean)),
        group_processes: new Set([encodeProcessTypes(decodeProcessTypes(item.process_type))]),
        group_search_parts: [
          item.classification,
          item.housing_type,
          item.work_zone,
          item.item_name,
          item.base_item_name,
          item.specification,
          item.process_type,
        ],
      });
      return;
    }

    existing.group_source_keys.push(item.source_key);
    // A grouped display row can have one combined amount but several different unit prices.
    for (const key of ['material_unit_price', 'labor_unit_price', 'expense_unit_price']) {
      if (Number(existing[key]) !== Number(item[key])) existing[key] = '혼합';
    }
    existing.group_count += 1;
    existing.group_row_numbers.push(item.source_row_no);
    existing.group_specifications.add(String(item.specification || '').trim());
    existing.group_units.add(String(item.unit || '').trim());
    existing.group_options.add(String(item.option_type || '').trim());
    existing.group_processes.add(encodeProcessTypes(decodeProcessTypes(item.process_type)));
    existing.group_search_parts.push(
      item.classification,
      item.housing_type,
      item.work_zone,
      item.item_name,
      item.base_item_name,
      item.specification,
      item.process_type,
    );

    [
      'contract_quantity',
      'contract_material_amount',
      'contract_labor_amount',
      'contract_expense_amount',
      'current_quantity',
      'current_material_amount',
      'current_labor_amount',
      'current_expense_amount',
      'previous_quantity',
      'previous_material_amount',
      'previous_labor_amount',
      'previous_expense_amount',
      'cumulative_quantity',
      'cumulative_material_amount',
      'cumulative_labor_amount',
      'cumulative_expense_amount',
    ].forEach((field) => {
      existing[field] = Number(existing[field] || 0) + Number(item[field] || 0);
    });

    existing.validation_errors = Array.from(
      new Set([...(existing.validation_errors || []), ...(item.validation_errors || [])]),
    );
  });

  return Array.from(groups.values()).map((group) => {
    const specifications = Array.from(group.group_specifications).filter(Boolean);
    const units = Array.from(group.group_units).filter(Boolean);
    const options = Array.from(group.group_options).filter(Boolean);
    const processes = Array.from(group.group_processes);
    const groupProcessMixed = processes.length > 1;

    return {
      ...group,
      source_row_no: `${group.group_count.toLocaleString()}건`,
      work_zone: `${group.group_count.toLocaleString()}개 원본 행`,
      specification:
        specifications.length <= 1
          ? specifications[0] || '-'
          : `규격 ${specifications.length.toLocaleString()}종`,
      unit: units.length <= 1 ? units[0] || '-' : '혼합',
      option_type: options.length <= 1 ? options[0] || '기본' : '혼합',
      process_type: groupProcessMixed ? '' : processes[0] || '',
      group_process_mixed: groupProcessMixed,
      group_search_text: normalizeText(group.group_search_parts.filter(Boolean).join(' ')).toLowerCase(),
    };
  });
};

const normalizeClaimProcessOption = (process) => {
  if (process === '경량골조' || process === '경량석고') return '경량벽체';
  if (process === '1차몰딩' || process === '2차몰딩') return '몰딩';
  if (process === '1차 걸레받이' || process === '2차 걸레받이') return '걸레받이';
  return process;
};

const buildClaimProcessOptions = (processOptions = []) =>
  Array.from(
    new Set(
      [...DEFAULT_CLAIM_PROCESS_OPTIONS, ...processOptions.map(normalizeClaimProcessOption)]
        .map((process) => String(process || '').trim())
        .filter(
          (process) =>
            Boolean(process) && !EXCLUDED_CLAIM_PROCESS_OPTIONS.has(process),
        ),
    ),
  );

const decodeProcessTypes = (value) =>
  Array.from(
    new Set(
      String(value || '')
        .split(/\s*\+\s*|\s*,\s*/g)
        .map((process) => normalizeClaimProcessOption(process.trim()))
        .filter(Boolean),
    ),
  );

const encodeProcessTypes = (values) =>
  Array.from(new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean)))
    .join(PROCESS_SEPARATOR);

const claimPayload = (item) => {
  const row = { ...item, process_type: encodeProcessTypes(decodeProcessTypes(item.process_type)) };
  delete row.validation_errors;
  return row;
};

const getProcessDisplayLabel = (value) => {
  const processes = decodeProcessTypes(value);
  return processes.length > 0 ? processes.join(PROCESS_SEPARATOR) : '미연결';
};

const getVirtualRange = (itemCount, scrollTop, viewportHeight, rowHeight) => {
  const visibleCount = Math.ceil(Math.max(viewportHeight, rowHeight) / rowHeight);
  const rawStart = Math.max(0, Math.floor(scrollTop / rowHeight) - TABLE_OVERSCAN);
  const maxStart = Math.max(0, itemCount - visibleCount);
  const start = Math.min(rawStart, maxStart);
  const end = Math.min(itemCount, start + visibleCount + TABLE_OVERSCAN * 2);
  return { start, end };
};

const getKoreaMonthValue = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());

  const values = {};
  parts.forEach((part) => {
    if (part.type !== 'literal') values[part.type] = part.value;
  });

  return `${values.year}-${values.month}`;
};


const addMonthsToMonthValue = (monthValue, monthsToAdd = 1) => {
  const match = String(monthValue || '').match(/^(\d{4})-(\d{2})/);
  if (!match) return getKoreaMonthValue();

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const result = new Date(Date.UTC(year, monthIndex + monthsToAdd, 1));

  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, '0')}`;
};

const getClaimVersionLabel = (claim) => {
  const relation = claim?.contract_version;

  if (Array.isArray(relation)) {
    return relation[0]?.version_label || DEFAULT_CONTRACT_VERSION;
  }

  return relation?.version_label || DEFAULT_CONTRACT_VERSION;
};

const getClaimContractVersionId = (claim) => {
  const relation = claim?.contract_version;

  if (Array.isArray(relation)) {
    return relation[0]?.id || '';
  }

  return relation?.id || '';
};

const getNextClaimDefaults = (claimRows = []) => {
  const latestClaim = [...claimRows].sort(
    (left, right) => Number(right?.claim_no || 0) - Number(left?.claim_no || 0),
  )[0];

  if (!latestClaim) {
    return {
      claimNo: 1,
      baseMonth: getKoreaMonthValue(),
      contractVersionLabel: DEFAULT_CONTRACT_VERSION,
    };
  }

  return {
    claimNo: Number(latestClaim.claim_no || 0) + 1,
    baseMonth: addMonthsToMonthValue(String(latestClaim.base_month || '').slice(0, 7), 1),
    contractVersionLabel: getClaimVersionLabel(latestClaim),
  };
};

const inheritPreviousProcessMappings = (nextItems, previousItems) => {
  const processBySourceKey = new Map();
  const processesBySameItemGroup = new Map();

  (previousItems || []).forEach((item) => {
    const encodedProcess = encodeProcessTypes(decodeProcessTypes(item.process_type));
    if (!encodedProcess) return;

    if (item.source_key) {
      processBySourceKey.set(item.source_key, encodedProcess);
    }

    const groupKey = getSameItemGroupKey(item);
    if (!processesBySameItemGroup.has(groupKey)) {
      processesBySameItemGroup.set(groupKey, new Set());
    }
    processesBySameItemGroup.get(groupKey).add(encodedProcess);
  });

  const consensusProcessByGroup = new Map();
  processesBySameItemGroup.forEach((processSet, groupKey) => {
    if (processSet.size === 1) {
      consensusProcessByGroup.set(groupKey, [...processSet][0]);
    }
  });

  let exactMatchCount = 0;
  let sameItemMatchCount = 0;

  const inheritedItems = nextItems.map((item) => {
    if (decodeProcessTypes(item.process_type).length > 0) {
      return item;
    }

    const exactProcess = processBySourceKey.get(item.source_key);
    if (exactProcess) {
      exactMatchCount += 1;
      return { ...item, process_type: exactProcess };
    }

    const sameItemProcess = consensusProcessByGroup.get(getSameItemGroupKey(item));
    if (sameItemProcess) {
      sameItemMatchCount += 1;
      return { ...item, process_type: sameItemProcess };
    }

    return item;
  });

  return {
    items: inheritedItems,
    exactMatchCount,
    sameItemMatchCount,
    totalMatchCount: exactMatchCount + sameItemMatchCount,
  };
};


const normalizeExcelFileName = (value) =>
  String(value || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

const getFirstNumber = (row, keys = [], fallback = 0) => {
  for (const key of keys) {
    const raw = row?.[key];
    if (raw === null || raw === undefined || raw === '') continue;
    const numberValue = Number(raw);
    if (Number.isFinite(numberValue)) return numberValue;
  }
  return fallback;
};

const getFirstText = (row, keys = [], fallback = '') => {
  for (const key of keys) {
    const text = String(row?.[key] ?? '').trim();
    if (text) return text;
  }
  return fallback;
};

const fetchContractTemplateItems = async ({ projectName, versionLabel }) => {
  const normalizedProjectName = String(projectName || '').trim();
  const normalizedVersionLabel = String(versionLabel || '').trim();

  if (!normalizedProjectName || !normalizedVersionLabel) return [];

  const { data: versionRows, error: versionError } = await supabase
    .from('progress_contract_versions')
    .select('id, created_at')
    .eq('project_name', normalizedProjectName)
    .eq('version_label', normalizedVersionLabel)
    .order('created_at', { ascending: false })
    .limit(1);

  if (versionError) throw versionError;

  const versionRow = versionRows?.[0];
  if (!versionRow?.id) return [];

  const rows = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('progress_contract_items')
      .select('*')
      .eq('project_name', normalizedProjectName)
      .eq('contract_version_id', versionRow.id)
      .order('sort_order', { ascending: true })
      .range(from, from + SUPABASE_PAGE_SIZE - 1);

    if (error) throw error;

    const pageRows = data || [];
    rows.push(...pageRows);

    if (pageRows.length < SUPABASE_PAGE_SIZE) break;
    from += SUPABASE_PAGE_SIZE;
  }

  return rows;
};

const parseStandardClaimWorkbook = (workbook) => {
  const systemSheet = workbook.getWorksheet(STANDARD_CLAIM_SYSTEM_SHEET_NAME);
  if (!systemSheet) return null;

  const metadata = {};

  for (
    let rowNumber = 1;
    rowNumber <= Math.max(20, systemSheet.rowCount);
    rowNumber += 1
  ) {
    const row = systemSheet.getRow(rowNumber);
    const key = String(unwrapCellValue(row.getCell(1)) ?? '').trim();
    const value = String(unwrapCellValue(row.getCell(2)) ?? '').trim();
    if (key) metadata[key] = value;
  }

  if (metadata.template_id !== STANDARD_CLAIM_TEMPLATE_ID) {
    throw new Error('시스템 표준 기성양식 식별값이 올바르지 않습니다.');
  }

  if (metadata.template_version !== STANDARD_CLAIM_TEMPLATE_VERSION) {
    throw new Error(
      `지원하지 않는 기성양식 버전입니다. 현재 지원 버전: ${STANDARD_CLAIM_TEMPLATE_VERSION}`,
    );
  }

  const worksheet = workbook.getWorksheet(STANDARD_CLAIM_SHEET_NAME);
  if (!worksheet) {
    throw new Error(`"${STANDARD_CLAIM_SHEET_NAME}" 시트를 찾지 못했습니다.`);
  }

  const parsedItems = [];

  for (
    let rowNumber = STANDARD_CLAIM_DATA_START_ROW;
    rowNumber <= worksheet.rowCount;
    rowNumber += 1
  ) {
    const row = worksheet.getRow(rowNumber);
    const itemLabel = readText(row, 4);

    // 신규 최초계약용 빈 양식은 미사용 행에도 SYSTEM_ITEM_KEY가 들어가므로
    // 실제 품명이 입력된 행만 계약품목으로 읽습니다.
    if (!itemLabel) continue;

    const hiddenSourceKey = String(
      unwrapCellValue(row.getCell(STANDARD_CLAIM_ITEM_KEY_COLUMN)) ?? '',
    ).trim();

    const sourceKey =
      hiddenSourceKey ||
      `template:${metadata.project_name || 'project'}:${metadata.contract_version || 'contract'}:${rowNumber}`;

    const classificationInput =
      readText(row, 2);
    const rawClassification =
      classificationInput || '미분류';
    const specification = readText(row, 5);
    const unit = readText(row, 6);
    const optionType =
      readText(row, 3) || (itemLabel.includes('<확장>') ? '확장' : '기본');

    if (!unit) {
      throw new Error(
        `${rowNumber}행 "${itemLabel}" 품목의 단위가 비어 있습니다.`,
      );
    }

    const {
      normalizedClassification,
      housingType,
      workZone,
    } = parseClassification(rawClassification);

    const contractQuantity = readNumber(row, 7);
    const materialUnitPrice = readNumber(row, 8);
    const laborUnitPrice = readNumber(row, 9);
    const expenseUnitPrice = readNumber(row, 10);

    // 표준양식은 엑셀 수식 결과값에 의존하지 않고 시스템에서 다시 계산합니다.
    const contractMaterialAmount =
      contractQuantity * materialUnitPrice;
    const contractLaborAmount =
      contractQuantity * laborUnitPrice;
    const contractExpenseAmount =
      contractQuantity * expenseUnitPrice;
    const previousQuantity = readNumber(row, 15);
    const previousMaterialAmount = readNumber(row, 16);
    const previousLaborAmount = readNumber(row, 17);
    const previousExpenseAmount = readNumber(row, 18);
    const currentQuantity = readNumber(row, 20);

    const currentMaterialAmount = currentQuantity * materialUnitPrice;
    const currentLaborAmount = currentQuantity * laborUnitPrice;
    const currentExpenseAmount = currentQuantity * expenseUnitPrice;

    const cumulativeQuantity = previousQuantity + currentQuantity;
    const cumulativeMaterialAmount =
      previousMaterialAmount + currentMaterialAmount;
    const cumulativeLaborAmount = previousLaborAmount + currentLaborAmount;
    const cumulativeExpenseAmount =
      previousExpenseAmount + currentExpenseAmount;

    const contractTotal =
      contractMaterialAmount + contractLaborAmount + contractExpenseAmount;
    const cumulativeTotal =
      cumulativeMaterialAmount +
      cumulativeLaborAmount +
      cumulativeExpenseAmount;

    const validationErrors = [];

    /*
      B열(구분)을 비워둔 채 품명만 입력하면 이전에는 조용히 '미분류'로
      저장되어 원인을 찾기 어려웠습니다.
      실제 미분류 품목은 B열에 '미분류'라고 직접 입력하면 정상 저장됩니다.
    */
    if (!classificationInput) {
      validationErrors.push('구분 미입력');
    }

    if (currentQuantity < 0) {
      validationErrors.push('금회수량 음수');
    }

    if (
      contractQuantity >= 0 &&
      cumulativeQuantity > contractQuantity + 0.0001
    ) {
      validationErrors.push('계약수량 초과');
    }

    parsedItems.push({
      source_key: sourceKey,
      source_row_no: rowNumber,
      sort_order: parsedItems.length + 1,
      classification: normalizedClassification,
      housing_type: housingType,
      option_type: optionType,
      work_zone: workZone,
      item_name: itemLabel,
      base_item_name: itemLabel.replace(/<확장>/g, '').trim(),
      specification,
      unit,
      process_type: '',
      contract_quantity: contractQuantity,
      material_unit_price: materialUnitPrice,
      labor_unit_price: laborUnitPrice,
      expense_unit_price: expenseUnitPrice,
      contract_material_amount: contractMaterialAmount,
      contract_labor_amount: contractLaborAmount,
      contract_expense_amount: contractExpenseAmount,
      previous_quantity: previousQuantity,
      previous_material_amount: previousMaterialAmount,
      previous_labor_amount: previousLaborAmount,
      previous_expense_amount: previousExpenseAmount,
      current_quantity: currentQuantity,
      current_material_amount: currentMaterialAmount,
      current_labor_amount: currentLaborAmount,
      current_expense_amount: currentExpenseAmount,
      cumulative_quantity: cumulativeQuantity,
      cumulative_material_amount: cumulativeMaterialAmount,
      cumulative_labor_amount: cumulativeLaborAmount,
      cumulative_expense_amount: cumulativeExpenseAmount,
      cumulative_rate: contractTotal > 0 ? cumulativeTotal / contractTotal : 0,
      validation_errors: validationErrors,
    });
  }

  if (parsedItems.length === 0) {
    throw new Error('표준 기성양식에서 읽을 수 있는 품목이 없습니다.');
  }

  return {
    metadata,
    worksheet,
    items: parsedItems,
  };
};

const fetchContractProcessMappingItems = async ({
  projectName,
  versionLabel,
}) => {
  const normalizedProjectName = String(projectName || '').trim();
  const normalizedVersionLabel = String(versionLabel || '').trim();

  if (!normalizedProjectName || !normalizedVersionLabel) return [];

  const { data: versionRows, error: versionError } = await supabase
    .from('progress_contract_versions')
    .select('id, created_at')
    .eq('project_name', normalizedProjectName)
    .eq('version_label', normalizedVersionLabel)
    .order('created_at', { ascending: false })
    .limit(1);

  if (versionError) throw versionError;

  const versionRow = versionRows?.[0];
  if (!versionRow?.id) return [];

  const allRows = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('progress_contract_items')
      .select(
        'source_key, classification, housing_type, item_name, base_item_name, process_type',
      )
      .eq('project_name', normalizedProjectName)
      .eq('contract_version_id', versionRow.id)
      .order('sort_order', { ascending: true })
      .range(from, from + SUPABASE_PAGE_SIZE - 1);

    if (error) throw error;

    const rows = data || [];
    allRows.push(...rows);

    if (rows.length < SUPABASE_PAGE_SIZE) break;
    from += SUPABASE_PAGE_SIZE;
  }

  return allRows;
};

const unwrapCellValue = (cell) => {
  const value = cell?.value;

  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return value;

  /* ExcelJS 4.x는 수식 결과가 숫자 0이면 value.result를 생략하고 model.result에만 둡니다. */
  if (
    cell?.model &&
    Object.prototype.hasOwnProperty.call(cell.model, 'result')
  ) {
    return cell.model.result;
  }

  if (Object.prototype.hasOwnProperty.call(value, 'result')) {
    return value.result;
  }

  if (Array.isArray(value.richText)) {
    return value.richText
      .map((part) => part?.text || '')
      .join('');
  }

  if (Object.prototype.hasOwnProperty.call(value, 'text')) {
    return value.text;
  }

  return null;
};

const readText = (row, columnNumber) => {
  const value = unwrapCellValue(row.getCell(columnNumber));
  return String(value ?? '').trim();
};

const readNumber = (row, columnNumber) => {
  const value = unwrapCellValue(row.getCell(columnNumber));

  if (value === null || value === undefined || value === '') return 0;

  const numberValue = Number(
    typeof value === 'string'
      ? value.replace(/,/g, '').trim()
      : value,
  );

  return Number.isFinite(numberValue) ? numberValue : 0;
};

const hasExternalFormulaWithoutResult = (row, columnNumber) => {
  const cell = row.getCell(columnNumber);
  const value = cell?.value;

  if (!value || typeof value !== 'object') return false;

  const formula = String(value.formula || '');

  /*
    ExcelJS는 결과가 0인 내부 공유수식에 result를 넣지 않는 경우가 있습니다.
    그 행들을 오류로 처리하지 않고, 외부 통합문서([파일명.xlsx])를 참조하는
    수식인데 최종 결과가 없는 경우만 오류로 표시합니다.
  */
  if (!formula.includes('[')) return false;

  if (
    cell?.model &&
    Object.prototype.hasOwnProperty.call(cell.model, 'result')
  ) {
    return cell.model.result === null || cell.model.result === undefined;
  }

  return (
    !Object.prototype.hasOwnProperty.call(value, 'result') ||
    value.result === null ||
    value.result === undefined ||
    value.result === ''
  );
};

const toNumber = (value) => {
  const converted = Number(value);
  return Number.isFinite(converted) ? converted : 0;
};

const formatMoney = (value) => moneyFormatter.format(toNumber(value));
const formatQuantity = (value) => quantityFormatter.format(toNumber(value));


const getColumnDisplayValue = (item, columnKey) => {
  switch (columnKey) {
    case 'selected':
      return '';
    case 'row':
      return item.source_row_no;
    case 'classification':
      return `${item.housing_type || item.classification || ''} ${item.work_zone || ''}`;
    case 'option':
      return item.option_type;
    case 'item':
      return item.item_name;
    case 'specification':
      return item.specification;
    case 'unit':
      return item.unit;
    case 'process':
      return getProcessDisplayLabel(item.process_type);
    case 'contractQuantity':
      return formatQuantity(item.contract_quantity);
    case 'contractMaterial':
      return formatMoney(item.contract_material_amount);
    case 'contractLabor':
      return formatMoney(item.contract_labor_amount);
    case 'contractExpense':
      return formatMoney(item.contract_expense_amount);
    case 'contractTotal':
      return formatMoney(getItemTotal(item, 'contract'));
    case 'currentQuantity':
      return formatQuantity(item.current_quantity);
    case 'currentMaterial':
      return formatMoney(item.current_material_amount);
    case 'currentLabor':
      return formatMoney(item.current_labor_amount);
    case 'currentExpense':
      return formatMoney(item.current_expense_amount);
    case 'currentTotal':
      return formatMoney(getItemTotal(item, 'current'));
    case 'cumulative':
      return formatMoney(getItemTotal(item, 'cumulative'));
    case 'rate':
      return `${(toNumber(item.cumulative_rate) * 100).toFixed(2)}%`;
    default:
      return '';
  }
};

const getItemTotal = (item, prefix) =>
  toNumber(item[`${prefix}_material_amount`]) +
  toNumber(item[`${prefix}_labor_amount`]) +
  toNumber(item[`${prefix}_expense_amount`]);

const summarizeItems = (items) =>
  items.reduce(
    (totals, item) => {
      totals.contractMaterial += toNumber(item.contract_material_amount);
      totals.contractLabor += toNumber(item.contract_labor_amount);
      totals.contractExpense += toNumber(item.contract_expense_amount);
      totals.currentMaterial += toNumber(item.current_material_amount);
      totals.currentLabor += toNumber(item.current_labor_amount);
      totals.currentExpense += toNumber(item.current_expense_amount);
      totals.cumulativeMaterial += toNumber(item.cumulative_material_amount);
      totals.cumulativeLabor += toNumber(item.cumulative_labor_amount);
      totals.cumulativeExpense += toNumber(item.cumulative_expense_amount);
      return totals;
    },
    {
      contractMaterial: 0,
      contractLabor: 0,
      contractExpense: 0,
      currentMaterial: 0,
      currentLabor: 0,
      currentExpense: 0,
      cumulativeMaterial: 0,
      cumulativeLabor: 0,
      cumulativeExpense: 0,
    },
  );

const buildSourceKey = ({
  classification,
  itemName,
  specification,
  unit,
  occurrence,
}) =>
  [classification, itemName, specification, unit]
    .map((value) => normalizeText(value).toLowerCase())
    .join('|') + `#${occurrence}`;

const normalizeContractItemIdentities = (sourceItems) => {
  const duplicateCounter = new Map();

  return sourceItems.map((item, index) => {
    const rawClassification = String(
      item?.classification || item?.housing_type || '',
    ).trim();
    const { normalizedClassification, housingType, workZone } =
      parseClassification(rawClassification);
    const itemName = String(item?.item_name || '').trim();
    const specification = String(item?.specification || '').trim();
    const unit = String(item?.unit || '').trim();
    const duplicateBaseKey = [
      normalizedClassification,
      itemName,
      specification,
      unit,
    ]
      .map((value) => normalizeText(value).toLowerCase())
      .join('|');
    const occurrence = (duplicateCounter.get(duplicateBaseKey) || 0) + 1;
    duplicateCounter.set(duplicateBaseKey, occurrence);

    return {
      ...item,
      source_key: buildSourceKey({
        classification: normalizedClassification,
        itemName,
        specification,
        unit,
        occurrence,
      }),
      sort_order: Number(item?.sort_order) || index + 1,
      classification: normalizedClassification,
      housing_type: housingType,
      work_zone: workZone,
    };
  });
};

const parseDirectCostWorksheet = (worksheet) => {
  const parsedItems = [];
  const duplicateCounter = new Map();
  let directSectionStarted = false;
  let grandTotalReached = false;

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const itemLabel = readText(row, 2);
    const normalizedLabel = normalizeText(itemLabel);

    if (!directSectionStarted && normalizedLabel === normalizeText(DIRECT_SECTION_START)) {
      directSectionStarted = true;
      return;
    }

    if (directSectionStarted && normalizedLabel === GRAND_TOTAL_LABEL) {
      grandTotalReached = true;
      return;
    }

    if (!directSectionStarted || grandTotalReached) return;

    const rawClassification = readText(row, 1);
    const specification = readText(row, 3);
    const unit = readText(row, 4);

    if (!rawClassification || !itemLabel || !unit || rawClassification === '간접비') {
      return;
    }

    const optionType = itemLabel.includes('<확장>') ? '확장' : '기본';
    const baseItemName = itemLabel.replace(/<확장>/g, '').trim();
    const { normalizedClassification, housingType, workZone } =
      parseClassification(rawClassification);
    const duplicateBaseKey = [
      normalizedClassification,
      itemLabel,
      specification,
      unit,
    ]
      .map((value) => normalizeText(value).toLowerCase())
      .join('|');
    const occurrence = (duplicateCounter.get(duplicateBaseKey) || 0) + 1;
    duplicateCounter.set(duplicateBaseKey, occurrence);

    const contractQuantity = readNumber(row, 5);
    const materialUnitPrice = readNumber(row, 6);
    const laborUnitPrice = readNumber(row, 7);
    const expenseUnitPrice = readNumber(row, 8);
    const contractMaterialAmount = readNumber(row, 10);
    const contractLaborAmount = readNumber(row, 11);
    const contractExpenseAmount = readNumber(row, 12);
    const contractTotalFromFile = readNumber(row, 13);
    const previousQuantity = readNumber(row, 14);
    const previousMaterialAmount = readNumber(row, 15);
    const previousLaborAmount = readNumber(row, 16);
    const previousExpenseAmount = readNumber(row, 17);
    const currentQuantity = readNumber(row, 19);
    const currentMaterialAmount = readNumber(row, 20);
    const currentLaborAmount = readNumber(row, 21);
    const currentExpenseAmount = readNumber(row, 22);
    const currentTotalFromFile = readNumber(row, 23);
    const cumulativeQuantity = readNumber(row, 24);
    const cumulativeMaterialAmount = readNumber(row, 25);
    const cumulativeLaborAmount = readNumber(row, 26);
    const cumulativeExpenseAmount = readNumber(row, 27);
    const cumulativeTotalFromFile = readNumber(row, 28);
    const cumulativeRate = readNumber(row, 29);

    const validationErrors = [];
    const contractTotal =
      contractMaterialAmount + contractLaborAmount + contractExpenseAmount;
    const currentTotal =
      currentMaterialAmount + currentLaborAmount + currentExpenseAmount;
    const cumulativeTotal =
      cumulativeMaterialAmount + cumulativeLaborAmount + cumulativeExpenseAmount;

    if (Math.abs(contractTotal - contractTotalFromFile) > 1) {
      validationErrors.push('계약금액 합계 불일치');
    }

    if (Math.abs(currentTotal - currentTotalFromFile) > 1) {
      validationErrors.push('금회기성 합계 불일치');
    }

    if (Math.abs(cumulativeTotal - cumulativeTotalFromFile) > 1) {
      validationErrors.push('누계기성 합계 불일치');
    }

    const formulaColumns = [19, 20, 21, 22, 24, 25, 26, 27];
    if (
      formulaColumns.some((columnNumber) =>
        hasExternalFormulaWithoutResult(row, columnNumber),
      )
    ) {
      validationErrors.push('수식 결과값 없음');
    }

    parsedItems.push({
      source_key: buildSourceKey({
        classification: normalizedClassification,
        itemName: itemLabel,
        specification,
        unit,
        occurrence,
      }),
      source_row_no: rowNumber,
      sort_order: parsedItems.length + 1,
      classification: normalizedClassification,
      housing_type: housingType,
      option_type: optionType,
      work_zone: workZone,
      item_name: itemLabel,
      base_item_name: baseItemName,
      specification,
      unit,
      process_type: '',
      contract_quantity: contractQuantity,
      material_unit_price: materialUnitPrice,
      labor_unit_price: laborUnitPrice,
      expense_unit_price: expenseUnitPrice,
      contract_material_amount: contractMaterialAmount,
      contract_labor_amount: contractLaborAmount,
      contract_expense_amount: contractExpenseAmount,
      previous_quantity: previousQuantity,
      previous_material_amount: previousMaterialAmount,
      previous_labor_amount: previousLaborAmount,
      previous_expense_amount: previousExpenseAmount,
      current_quantity: currentQuantity,
      current_material_amount: currentMaterialAmount,
      current_labor_amount: currentLaborAmount,
      current_expense_amount: currentExpenseAmount,
      cumulative_quantity: cumulativeQuantity,
      cumulative_material_amount: cumulativeMaterialAmount,
      cumulative_labor_amount: cumulativeLaborAmount,
      cumulative_expense_amount: cumulativeExpenseAmount,
      cumulative_rate: cumulativeRate,
      validation_errors: validationErrors,
    });
  });

  if (!directSectionStarted) {
    throw new Error('엑셀에서 [직접공사비] 구간을 찾지 못했습니다.');
  }

  if (!grandTotalReached) {
    throw new Error('엑셀에서 공사비 합계 행을 찾지 못했습니다.');
  }

  if (parsedItems.length === 0) {
    throw new Error('읽을 수 있는 직접비 상세품목이 없습니다.');
  }

  return parsedItems;
};

export default function ProgressClaimManagement({
  projectName,
  processOptions = [],
}) {
  const fileInputRef = useRef(null);
  const historyToggle = useRef(null);
  const mainTableContainerRef = useRef(null);
  const unmappedTableContainerRef = useRef(null);
  const mainScrollFrameRef = useRef(null);
  const unmappedScrollFrameRef = useRef(null);
  const [claimNo, setClaimNo] = useState(1);
  const [baseMonth, setBaseMonth] = useState(getKoreaMonthValue);
  const [contractVersionLabel, setContractVersionLabel] =
    useState(DEFAULT_CONTRACT_VERSION);
  const [sourceFileName, setSourceFileName] = useState('');
  const [sourceProjectLabel, setSourceProjectLabel] = useState('');
  const [items, setItems] = useState([]);
  const [claims, setClaims] = useState([]);
  const [activeClaimId, setActiveClaimId] = useState(null);
  const [activeClaimStatus, setActiveClaimStatus] = useState('draft');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [mainTypeFilter, setMainTypeFilter] = useState('전체');
  const [optionFilter, setOptionFilter] = useState('전체');
  const [summaryView, setSummaryView] = useState('contract');
  const [onlyUnmapped, setOnlyUnmapped] = useState(false);
  const [applySameItem, setApplySameItem] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [processPickerOpen, setProcessPickerOpen] = useState(false);
  const [processPickerMode, setProcessPickerMode] = useState('row');
  const [processPickerTarget, setProcessPickerTarget] = useState(null);
  const [processPickerValues, setProcessPickerValues] = useState([]);
  const [unmappedDialogOpen, setUnmappedDialogOpen] = useState(false);
  const [unmappedKeyword, setUnmappedKeyword] = useState('');
  const [unmappedTypeFilter, setUnmappedTypeFilter] = useState('전체');
  const [unmappedSelectedKeys, setUnmappedSelectedKeys] = useState(
    () => new Set(),
  );
  const [unmappedProcesses, setUnmappedProcesses] = useState([]);
  const [mainTableViewport, setMainTableViewport] = useState({ scrollTop: 0, height: 480 });
  const [unmappedTableViewport, setUnmappedTableViewport] = useState({ scrollTop: 0, height: 420 });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [view, setView] = useState('compare');
  const [showSettings, setShowSettings] = useState(false);
  const [savedDraft, setSavedDraft] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [priorDetail, setPriorDetail] = useState(null);
  const [columnWidths, setColumnWidths] = useState(loadStoredColumnWidths);
  const [contractDetailsOpen, setContractDetailsOpen] = useState(false);
  const [currentDetailsOpen, setCurrentDetailsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const [statusChanging, setStatusChanging] = useState(false);
  const [deletingClaimId, setDeletingClaimId] = useState(null);
  const [message, setMessage] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const onWorksheetClose = useCallback(() => {
    setUnmappedDialogOpen(false);
    setProcessPickerOpen(false);
  }, []);
  const { sheet, open: openWindow } = useClaimWindow(projectName, setErrorMessage, onWorksheetClose);
  const excel = Boolean(sheet), detailed = !excel && view === 'detail';
  const editorWindow = sheet?.win ?? window;
  const openWorksheet = () => {
    if (!excel) {
      setShowSettings(Boolean(keyword || onlyUnmapped || applySameItem || mainTypeFilter !== '전체' ||
        optionFilter !== '전체' || summaryView !== 'contract'));
    }
    return openWindow();
  };

  const claimProcessOptions = useMemo(
    () => buildClaimProcessOptions(processOptions),
    [processOptions],
  );
  const deferredKeyword = useDeferredValue(keyword);
  const deferredUnmappedKeyword = useDeferredValue(unmappedKeyword);
  const isClaimLocked = activeClaimStatus === 'completed';
  const latestRegisteredClaimNo = useMemo(
    () =>
      claims.reduce(
        (latest, claim) =>
          Math.max(
            latest,
            Number(claim?.claim_no || 0),
          ),
        0,
      ),
    [claims],
  );

  const loadClaimList = useCallback(async () => {
    if (!projectName) {
      setClaims([]);
      return [];
    }

    setListLoading(true);
    setErrorMessage('');

    try {
      const { data, error } = await supabase
        .from('progress_claims')
        .select(`
          id,
          claim_no,
          base_month,
          source_file_name,
          item_count,
          contract_material_amount,
          contract_labor_amount,
          contract_expense_amount,
          current_material_amount,
          current_labor_amount,
          current_expense_amount,
          cumulative_material_amount,
          cumulative_labor_amount,
          cumulative_expense_amount,
          status,
          completed_by_name,
          completed_at,
          reopened_by_name,
          reopened_at,
          created_by_name,
          updated_by_name,
          updated_at,
          contract_version:progress_contract_versions(id, version_label)
        `)
        .eq('project_name', projectName)
        .order('claim_no', { ascending: false });

      if (error) throw error;

      const loadedClaims = data || [];
      setClaims(loadedClaims);
      return loadedClaims;
    } catch (error) {
      console.error('기성 회차 목록 조회 오류:', error);
      setClaims([]);
      setErrorMessage(
        error?.message?.includes('progress_claims')
          ? '기성관리 DB가 아직 설치되지 않았습니다. 제공된 Supabase SQL을 먼저 실행해주세요.'
          : `기성 회차 목록을 불러오지 못했습니다: ${error?.message || '알 수 없는 오류'}`,
      );
      return [];
    } finally {
      setListLoading(false);
    }
  }, [projectName]);

  const loadWorkDraft = useCallback(async (targetClaimNo) => {
    if (!projectName || Number(targetClaimNo) < 1) return null;

    const { data, error } = await supabase.rpc('get_progress_claim_work_draft', {
      p_project_name: projectName,
      p_claim_no: Number(targetClaimNo),
    });

    if (error) {
      if (String(error?.message || '').includes('get_progress_claim_work_draft')) {
        return null;
      }
      throw error;
    }

    return data || null;
  }, [projectName]);

  const applyWorkDraft = useCallback((draft) => {
    const draftItems = Array.isArray(draft?.items)
      ? normalizeContractItemIdentities(
          draft.items.map((item) => ({
            ...item,
            process_type: encodeProcessTypes(decodeProcessTypes(item.process_type)),
            validation_errors: Array.isArray(item.validation_errors)
              ? item.validation_errors
              : [],
          })),
        )
      : [];

    setActiveClaimId(null);
    setActiveClaimStatus('draft');
    setHasUnsavedChanges(false);
    setClaimNo(Number(draft?.claim_no) || 1);
    setBaseMonth(String(draft?.base_month || '').slice(0, 7));
    setContractVersionLabel(
      draft?.contract_version_label || DEFAULT_CONTRACT_VERSION,
    );
    setSourceFileName(draft?.source_file_name || '');
    setSourceProjectLabel(draft?.source_project_label || projectName || '');
    setItems(draftItems);
    setSelectedKeys(new Set());
    setUnmappedSelectedKeys(new Set());
    setKeyword('');
    setMainTypeFilter('전체');
    setOptionFilter('전체');
    setSummaryView('contract');
    setApplySameItem(false);
    setOnlyUnmapped(false);
  }, [projectName]);

  useEffect(() => {
    let cancelled = false;

    const initializeDraft = async () => {
      const loadedClaims = await loadClaimList();
      if (cancelled) return;

      const nextDefaults = getNextClaimDefaults(loadedClaims);

      try {
        const workDraft = await loadWorkDraft(nextDefaults.claimNo);
        if (cancelled) return;

        if (workDraft) {
          applyWorkDraft(workDraft);
          setMessage({
            severity: 'info',
            text: `${nextDefaults.claimNo}회차 임시저장 자료를 자동으로 불러왔습니다.`,
          });
          return;
        }
      } catch (draftError) {
        console.warn('기성 임시저장 조회 오류:', draftError);
      }

      setClaimNo(nextDefaults.claimNo);
      setBaseMonth(nextDefaults.baseMonth);
      setContractVersionLabel(nextDefaults.contractVersionLabel);
    };

    initializeDraft().finally(() => { if (!cancelled) setInitializing(false); });

    return () => {
      cancelled = true;
    };
  }, [projectName, loadClaimList, loadWorkDraft, applyWorkDraft]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      window.localStorage.setItem(
        COLUMN_WIDTHS_STORAGE_KEY,
        JSON.stringify(columnWidths),
      );
    } catch (error) {
      console.warn('기성내역 열 너비 설정을 저장하지 못했습니다:', error);
    }
  }, [columnWidths]);

  useEffect(() => {
    const observeContainer = (element, setter) => {
      if (!element) return undefined;
      const updateHeight = () =>
        setter((previous) => ({ ...previous, height: element.clientHeight || previous.height }));
      updateHeight();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const observer = new ResizeObserver(updateHeight);
      observer.observe(element);
      return () => observer.disconnect();
    };

    const cleanupMain = observeContainer(
      mainTableContainerRef.current,
      setMainTableViewport,
    );
    const cleanupUnmapped = observeContainer(
      unmappedTableContainerRef.current,
      setUnmappedTableViewport,
    );

    return () => {
      cleanupMain?.();
      cleanupUnmapped?.();
    };
  }, [unmappedDialogOpen, excel]);

  const handleMainTableScroll = useCallback((event) => {
    const target = event.currentTarget;
    // Commit an edited cell before it leaves the virtualized window.
    const focused = document.activeElement;
    if (focused?.classList.contains('pcr-qty') && target.contains(focused)) {
      const cell = focused.getBoundingClientRect();
      const view = target.getBoundingClientRect();
      if (cell.bottom < view.top || cell.top > view.bottom) focused.blur();
    }
    if (mainScrollFrameRef.current) cancelAnimationFrame(mainScrollFrameRef.current);
    mainScrollFrameRef.current = requestAnimationFrame(() => {
      setMainTableViewport({
        scrollTop: target.scrollTop,
        height: target.clientHeight,
      });
    });
  }, []);

  const handleUnmappedTableScroll = useCallback((event) => {
    const target = event.currentTarget;
    if (unmappedScrollFrameRef.current) {
      cancelAnimationFrame(unmappedScrollFrameRef.current);
    }
    unmappedScrollFrameRef.current = requestAnimationFrame(() => {
      setUnmappedTableViewport({
        scrollTop: target.scrollTop,
        height: target.clientHeight,
      });
    });
  }, []);

  const busy = initializing || loading || saving || draftSaving || statusChanging || Boolean(deletingClaimId);
  const { older, newer } = useMemo(() => getClaimNeighbors(claims, claimNo), [claims, claimNo]);
  const compareWith = items.length ? older : null;
  useEffect(() => {
    if (!compareWith || priorDetail?.claim === compareWith) return;
    let cancelled = false;
    const loadPrevious = async () => {
      try {
        const { data, error } = await supabase.rpc('get_progress_claim_detail', { p_claim_id: compareWith.id });
        if (error || !Array.isArray(data?.items)) throw error || new Error('전회 상세 자료 없음');
        if (!cancelled) setPriorDetail({ claim: compareWith, items: data.items });
      } catch {
        if (!cancelled) setPriorDetail({ claim: compareWith, failed: true });
      }
    };
    loadPrevious();
    return () => { cancelled = true; };
  }, [compareWith, priorDetail]);

  const comparison = useMemo(() => {
    if (!compareWith) return compareClaimItems(items, []);
    if (priorDetail?.claim !== compareWith || !priorDetail.items) return null;
    return compareClaimItems(items, priorDetail.items);
  }, [items, compareWith, priorDetail]);

  const handleEditQuantity = (original, next) => {
    if (isClaimLocked || busy) return;
    setHasUnsavedChanges(true);
    setItems(rows => rows.map(row => row === original ? next : row));
  };

  const validItems = useMemo(
    () => items.filter((item) => (item.validation_errors || []).length === 0),
    [items],
  );

  const summary = useMemo(() => summarizeItems(validItems), [validItems]);
  const contractTotal =
    summary.contractMaterial + summary.contractLabor + summary.contractExpense;
  const currentTotal =
    summary.currentMaterial + summary.currentLabor + summary.currentExpense;
  const cumulativeTotal =
    summary.cumulativeMaterial + summary.cumulativeLabor + summary.cumulativeExpense;
  const cumulativeRate = contractTotal > 0 ? cumulativeTotal / contractTotal : 0;
  const errorRowCount = items.length - validItems.length;
  const unmappedCount = useMemo(
    () => items.reduce((count, item) => count + (decodeProcessTypes(item.process_type).length === 0 ? 1 : 0), 0),
    [items],
  );

  const searchIndexByKey = useMemo(
    () =>
      new Map(
        items.map((item) => [
          item.source_key,
          normalizeText([
            item.classification,
            item.item_name,
            item.base_item_name,
            item.specification,
            item.process_type,
          ].join(' ')).toLowerCase(),
        ]),
      ),
    [items],
  );

  const mainTypeOptions = useMemo(() => {
    const counts = new Map();

    items.forEach((item) => {
      const typeLabel = getItemTypeLabel(item);
      counts.set(typeLabel, (counts.get(typeLabel) || 0) + 1);
    });

    return Array.from(counts.entries())
      .sort((first, second) => first[0].localeCompare(second[0], 'ko'))
      .map(([label, count]) => ({ label, count }));
  }, [items]);

  const filteredItems = useMemo(() => {
    const normalizedKeyword = normalizeText(deferredKeyword).toLowerCase();
    const baseFilteredItems = items.filter((item) => {
      const currentTotalForItem = getItemTotal(item, 'current');
      const cumulativeTotalForItem = getItemTotal(item, 'cumulative');
      const cumulativeRateForItem = toNumber(item.cumulative_rate);

      if (
        summaryView === 'current' &&
        toNumber(item.current_quantity) === 0 &&
        currentTotalForItem === 0
      ) {
        return false;
      }

      if (
        summaryView === 'cumulative' &&
        toNumber(item.cumulative_quantity) === 0 &&
        cumulativeTotalForItem === 0 &&
        cumulativeRateForItem <= 0
      ) {
        return false;
      }

      if (summaryView === 'remaining' && cumulativeRateForItem >= 1) {
        return false;
      }

      if (mainTypeFilter !== '전체' && getItemTypeLabel(item) !== mainTypeFilter) {
        return false;
      }
      if (optionFilter !== '전체' && item.option_type !== optionFilter) return false;
      if (onlyUnmapped && decodeProcessTypes(item.process_type).length > 0) return false;
      return true;
    });

    if (applySameItem) {
      return buildGroupedClaimItems(baseFilteredItems).filter(
        (item) => !normalizedKeyword || item.group_search_text?.includes(normalizedKeyword),
      );
    }

    return baseFilteredItems.filter(
      (item) => !normalizedKeyword || searchIndexByKey.get(item.source_key)?.includes(normalizedKeyword),
    );
  }, [
    applySameItem,
    deferredKeyword,
    items,
    mainTypeFilter,
    onlyUnmapped,
    optionFilter,
    searchIndexByKey,
    summaryView,
  ]);

  const unmappedTypeOptions = useMemo(() => {
    const counts = new Map();

    items.forEach((item) => {
      if (decodeProcessTypes(item.process_type).length > 0) return;
      const typeLabel = getItemTypeLabel(item);
      counts.set(typeLabel, (counts.get(typeLabel) || 0) + 1);
    });

    return Array.from(counts.entries())
      .sort((first, second) => first[0].localeCompare(second[0], 'ko'))
      .map(([label, count]) => ({ label, count }));
  }, [items]);

  const unmappedDialogItems = useMemo(() => {
    const normalizedKeyword = normalizeText(deferredUnmappedKeyword).toLowerCase();

    return items.filter((item) => {
      if (decodeProcessTypes(item.process_type).length > 0) return false;
      if (unmappedTypeFilter !== '전체' && getItemTypeLabel(item) !== unmappedTypeFilter) {
        return false;
      }
      return !normalizedKeyword || searchIndexByKey.get(item.source_key)?.includes(normalizedKeyword);
    });
  }, [deferredUnmappedKeyword, items, searchIndexByKey, unmappedTypeFilter]);

  const filteredSourceKeys = useMemo(
    () => Array.from(new Set(filteredItems.flatMap((item) => getItemSourceKeys(item)))),
    [filteredItems],
  );
  const allFilteredSelected =
    filteredSourceKeys.length > 0 &&
    filteredSourceKeys.every((key) => selectedKeys.has(key));
  const someFilteredSelected =
    filteredSourceKeys.some((key) => selectedKeys.has(key)) &&
    !allFilteredSelected;

  const unmappedDialogSourceKeys = useMemo(
    () => unmappedDialogItems.map((item) => item.source_key),
    [unmappedDialogItems],
  );
  const allUnmappedDialogSelected =
    unmappedDialogSourceKeys.length > 0 &&
    unmappedDialogSourceKeys.every((key) => unmappedSelectedKeys.has(key));
  const someUnmappedDialogSelected =
    unmappedDialogSourceKeys.some((key) => unmappedSelectedKeys.has(key)) &&
    !allUnmappedDialogSelected;

  const mainVirtualRange = useMemo(
    () => getVirtualRange(
      filteredItems.length,
      mainTableViewport.scrollTop,
      mainTableViewport.height,
      MAIN_ROW_HEIGHT,
    ),
    [filteredItems.length, mainTableViewport],
  );
  const visibleFilteredItems = useMemo(
    () => filteredItems.slice(mainVirtualRange.start, mainVirtualRange.end),
    [filteredItems, mainVirtualRange],
  );
  const mainTopSpacerHeight = mainVirtualRange.start * MAIN_ROW_HEIGHT;
  const mainBottomSpacerHeight =
    Math.max(0, filteredItems.length - mainVirtualRange.end) * MAIN_ROW_HEIGHT;

  const unmappedVirtualRange = useMemo(
    () => getVirtualRange(
      unmappedDialogItems.length,
      unmappedTableViewport.scrollTop,
      unmappedTableViewport.height,
      DIALOG_ROW_HEIGHT,
    ),
    [unmappedDialogItems.length, unmappedTableViewport],
  );
  const visibleUnmappedDialogItems = useMemo(
    () => unmappedDialogItems.slice(unmappedVirtualRange.start, unmappedVirtualRange.end),
    [unmappedDialogItems, unmappedVirtualRange],
  );
  const unmappedTopSpacerHeight = unmappedVirtualRange.start * DIALOG_ROW_HEIGHT;
  const unmappedBottomSpacerHeight =
    Math.max(0, unmappedDialogItems.length - unmappedVirtualRange.end) * DIALOG_ROW_HEIGHT;

  const visibleClaimTableColumns = useMemo(() => {
    const hiddenKeys = new Set();

    if (!contractDetailsOpen) {
      hiddenKeys.add('contractMaterial');
      hiddenKeys.add('contractLabor');
      hiddenKeys.add('contractExpense');
    }

    if (!currentDetailsOpen) {
      hiddenKeys.add('currentMaterial');
      hiddenKeys.add('currentLabor');
      hiddenKeys.add('currentExpense');
    }

    return CLAIM_TABLE_COLUMNS.filter((column) => !hiddenKeys.has(column.key));
  }, [contractDetailsOpen, currentDetailsOpen]);

  const baseHeaderColumns = useMemo(
    () =>
      visibleClaimTableColumns.filter((column) =>
        ['selected', 'row', 'classification', 'option', 'item', 'specification', 'unit', 'process'].includes(column.key),
      ),
    [visibleClaimTableColumns],
  );

  const contractHeaderColumns = useMemo(
    () => visibleClaimTableColumns.filter((column) => column.key.startsWith('contract')),
    [visibleClaimTableColumns],
  );

  const currentHeaderColumns = useMemo(
    () => visibleClaimTableColumns.filter((column) => column.key.startsWith('current')),
    [visibleClaimTableColumns],
  );

  const endingHeaderColumns = useMemo(
    () =>
      visibleClaimTableColumns.filter((column) =>
        ['cumulative', 'rate'].includes(column.key),
      ),
    [visibleClaimTableColumns],
  );

  const claimTableWidth = useMemo(
    () =>
      visibleClaimTableColumns.reduce(
        (total, column) => total + Number(columnWidths[column.key] || column.width),
        0,
      ),
    [columnWidths, visibleClaimTableColumns],
  );

  const handleSummaryViewChange = useCallback((nextView) => {
    setSummaryView(nextView);
    setKeyword('');
    setMainTypeFilter('전체');
    setOptionFilter('전체');
    setOnlyUnmapped(false);
    setSelectedKeys(new Set());
    setApplySameItem(nextView !== 'contract');

    if (mainTableContainerRef.current) {
      mainTableContainerRef.current.scrollTop = 0;
    }
    setMainTableViewport((previous) => ({ ...previous, scrollTop: 0 }));
  }, []);


  const handleDownloadClaimTemplate = async () => {
    if (!projectName) {
      setErrorMessage('양식을 만들 현장을 먼저 선택해주세요.');
      return;
    }

    if (!baseMonth || !contractVersionLabel.trim() || Number(claimNo) < 1) {
      setErrorMessage('회차, 기준월, 계약 버전을 모두 확인해주세요.');
      return;
    }

    setLoading(true);
    setMessage(null);
    setErrorMessage('');

    try {
      /*
        동일한 version_label의 과거 중복버전이 있더라도
        전회차가 실제 사용한 contract_version_id를 우선 사용합니다.
      */
      const preferredContractClaim = [...claims]
        .filter(
          (claim) =>
            Number(claim.claim_no || 0) < Number(claimNo || 1) &&
            getClaimVersionLabel(claim) ===
              contractVersionLabel.trim(),
        )
        .sort(
          (left, right) =>
            Number(right.claim_no || 0) -
            Number(left.claim_no || 0),
        )[0];

      const contractRows = await fetchContractTemplateItems({
        projectName,
        versionLabel: contractVersionLabel,
        contractVersionId:
          getClaimContractVersionId(
            preferredContractClaim,
          ),
      });

      const isNewContractTemplate =
        contractRows.length === 0;

      const previousClaim = [...claims]
        .filter(
          (claim) =>
            Number(claim.claim_no || 0) < Number(claimNo || 1),
        )
        .sort(
          (left, right) =>
            Number(right.claim_no || 0) - Number(left.claim_no || 0),
        )[0];

      let previousItems = [];

      if (previousClaim?.id) {
        const { data: previousDetail, error: previousError } =
          await supabase.rpc('get_progress_claim_detail', {
            p_claim_id: previousClaim.id,
          });

        if (previousError) throw previousError;
        previousItems = previousDetail?.items || [];
      }

      const previousBySourceKey = new Map(
        previousItems
          .filter((item) => item?.source_key)
          .map((item) => [item.source_key, item]),
      );

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Construction Management';
      workbook.created = new Date();
      workbook.modified = new Date();
      workbook.calcProperties.fullCalcOnLoad = true;
      workbook.calcProperties.forceFullCalc = true;

      const worksheet = workbook.addWorksheet(STANDARD_CLAIM_SHEET_NAME, {
        views: [{ state: 'frozen', ySplit: 6 }],
      });

      const systemSheet = workbook.addWorksheet(
        STANDARD_CLAIM_SYSTEM_SHEET_NAME,
      );
      systemSheet.state = 'veryHidden';

      systemSheet.addRows([
        ['template_id', STANDARD_CLAIM_TEMPLATE_ID],
        ['template_version', STANDARD_CLAIM_TEMPLATE_VERSION],
        ['project_name', projectName],
        ['claim_no', String(claimNo)],
        ['base_month', baseMonth],
        ['contract_version', contractVersionLabel.trim()],
        [
          'template_mode',
          isNewContractTemplate ? 'new_contract' : 'claim_only',
        ],
        ['generated_at', new Date().toISOString()],
      ]);

      worksheet.mergeCells('A1:AD1');
      worksheet.getCell('A1').value = '기성내역서 표준 입력양식';
      worksheet.getCell('A1').font = {
        name: '맑은 고딕',
        size: 16,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      worksheet.getCell('A1').alignment = {
        horizontal: 'center',
        vertical: 'middle',
      };
      worksheet.getCell('A1').fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1F4E78' },
      };
      worksheet.getRow(1).height = 28;

      worksheet.getCell('A2').value = '현장명';
      worksheet.getCell('B2').value = projectName;
      worksheet.getCell('D2').value = '회차';
      worksheet.getCell('E2').value = Number(claimNo);
      worksheet.getCell('G2').value = '기준월';
      worksheet.getCell('H2').value = baseMonth;
      worksheet.getCell('J2').value = '계약버전';
      worksheet.getCell('K2').value = contractVersionLabel.trim();

      worksheet.getCell('A3').value = '작성방법';
      worksheet.mergeCells('B3:K3');
      worksheet.getCell('B3').value =
        isNewContractTemplate
          ? '최초계약 등록용 양식입니다. 구분은 세대·공용 등으로 입력하고, 노란색 품목정보·계약수량·단가·금회수량 셀을 작성합니다. 미사용 행은 비워두세요.'
          : '노란색 금회수량 셀만 입력합니다. 금액·누계·누계율은 자동 계산됩니다.';
      worksheet.getCell('B3').fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFFF2CC' },
      };

      [
        ['A5:F5', '품목정보'],
        ['G5:N5', '계약내역'],
        ['O5:S5', '전회누계'],
        ['T5:X5', '금회기성'],
        ['Y5:AD5', '누계기성'],
      ].forEach(([range, label]) => {
        worksheet.mergeCells(range);
        worksheet.getCell(range.split(':')[0]).value = label;
      });

      const headers = [
        'NO',
        '구분',
        '옵션',
        '품명',
        '규격',
        '단위',
        '계약수량',
        '재료비단가',
        '노무비단가',
        '경비단가',
        '재료비',
        '노무비',
        '경비',
        '합계',
        '수량',
        '재료비',
        '노무비',
        '경비',
        '합계',
        '금회수량',
        '재료비',
        '노무비',
        '경비',
        '합계',
        '수량',
        '재료비',
        '노무비',
        '경비',
        '합계',
        '누계율',
        'SYSTEM_ITEM_KEY',
      ];

      worksheet.getRow(6).values = headers;

      const borderStyle = {
        top: { style: 'thin', color: { argb: 'FFD9E1F2' } },
        left: { style: 'thin', color: { argb: 'FFD9E1F2' } },
        bottom: { style: 'thin', color: { argb: 'FFD9E1F2' } },
        right: { style: 'thin', color: { argb: 'FFD9E1F2' } },
      };

      for (let column = 1; column <= 30; column += 1) {
        const cell = worksheet.getRow(6).getCell(column);
        cell.font = {
          name: '맑은 고딕',
          size: 9,
          bold: true,
        };
        cell.alignment = {
          horizontal: 'center',
          vertical: 'middle',
          wrapText: true,
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFD9EAF7' },
        };
        cell.border = borderStyle;
      }

      for (let column = 1; column <= 30; column += 1) {
        const cell = worksheet.getRow(5).getCell(column);
        cell.font = {
          name: '맑은 고딕',
          size: 9,
          bold: true,
        };
        cell.alignment = {
          horizontal: 'center',
          vertical: 'middle',
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFB4C7E7' },
        };
        cell.border = borderStyle;
      }

      const widths = [
        6, 12, 9, 24, 18, 7, 11, 11, 11, 10,
        12, 12, 11, 13, 11, 12, 12, 11, 13, 11,
        12, 12, 11, 13, 11, 12, 12, 11, 13, 10, 2,
      ];

      widths.forEach((width, index) => {
        worksheet.getColumn(index + 1).width = width;
      });

      worksheet.getColumn(STANDARD_CLAIM_ITEM_KEY_COLUMN).hidden = true;

      const orderedContractRows = [...contractRows].sort(
        (left, right) =>
          Number(left.sort_order || 0) - Number(right.sort_order || 0),
      );

      if (isNewContractTemplate) {
        // B7은 입력값이 아니라 '구분'의 의미를 알려주는 예시 전용 행입니다.
        // 실제 최초계약 입력은 8행부터 시작합니다.
        const exampleRow = worksheet.getRow(
          STANDARD_CLAIM_DATA_START_ROW,
        );
        exampleRow.height = 20;
        exampleRow.getCell(2).value =
          '예: 세대 / 공용';
        exampleRow.getCell(2).font = {
          name: '맑은 고딕',
          size: 9,
          italic: true,
          color: { argb: 'FF64748B' },
        };
        exampleRow.getCell(2).alignment = {
          horizontal: 'center',
          vertical: 'middle',
        };
        exampleRow.getCell(2).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' },
        };
        exampleRow.getCell(2).border =
          borderStyle;

        for (
          let index = 0;
          index < STANDARD_CLAIM_NEW_CONTRACT_ROW_COUNT;
          index += 1
        ) {
          const rowNumber =
            STANDARD_CLAIM_NEW_CONTRACT_DATA_START_ROW + index;
          const row = worksheet.getRow(rowNumber);

          const sourceKey =
            `new-contract:${encodeURIComponent(projectName)}:${encodeURIComponent(
              contractVersionLabel.trim(),
            )}:${String(index + 1).padStart(4, '0')}`;

          row.values = [
            index + 1,
            '',
            '기본',
            '',
            '',
            '',
            0,
            0,
            0,
            0,
            { formula: `G${rowNumber}*H${rowNumber}` },
            { formula: `G${rowNumber}*I${rowNumber}` },
            { formula: `G${rowNumber}*J${rowNumber}` },
            { formula: `SUM(K${rowNumber}:M${rowNumber})` },
            0,
            0,
            0,
            0,
            0,
            0,
            { formula: `T${rowNumber}*H${rowNumber}` },
            { formula: `T${rowNumber}*I${rowNumber}` },
            { formula: `T${rowNumber}*J${rowNumber}` },
            { formula: `SUM(U${rowNumber}:W${rowNumber})` },
            { formula: `O${rowNumber}+T${rowNumber}` },
            { formula: `P${rowNumber}+U${rowNumber}` },
            { formula: `Q${rowNumber}+V${rowNumber}` },
            { formula: `R${rowNumber}+W${rowNumber}` },
            { formula: `SUM(Z${rowNumber}:AB${rowNumber})` },
            { formula: `IF(N${rowNumber}=0,0,AC${rowNumber}/N${rowNumber})` },
            sourceKey,
          ];

          row.height = 20;

          for (let column = 1; column <= 30; column += 1) {
            const cell = row.getCell(column);
            cell.font = {
              name: '맑은 고딕',
              size: 9,
            };
            cell.alignment = {
              vertical: 'middle',
            };
            cell.border = borderStyle;
          }

          // 최초계약 등록시 사용자가 입력해야 하는 영역
          [2, 3, 4, 5, 6, 7, 8, 9, 10, 20].forEach((column) => {
            row.getCell(column).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFFFF2CC' },
            };
          });

          row.getCell(3).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"기본,확장"'],
          };

          [7, 8, 9, 10, 20].forEach((column) => {
            row.getCell(column).dataValidation = {
              type: 'decimal',
              operator: 'greaterThanOrEqual',
              formulae: [0],
              allowBlank: true,
              showErrorMessage: true,
              errorTitle: '입력값 확인',
              error: '0 이상의 숫자를 입력해주세요.',
            };
          });

          [7, 20, 25].forEach((column) => {
            row.getCell(column).numFmt = '#,##0.####';
          });

          [
            8, 9, 10, 11, 12, 13, 14,
            16, 17, 18, 19, 21, 22, 23, 24,
            26, 27, 28, 29,
          ].forEach((column) => {
            row.getCell(column).numFmt = '#,##0';
          });

          row.getCell(30).numFmt = '0.00%';
        }
      } else {
        orderedContractRows.forEach((contractRow, index) => {
        const rowNumber = STANDARD_CLAIM_DATA_START_ROW + index;
        const row = worksheet.getRow(rowNumber);

        const sourceKey = String(contractRow.source_key || '').trim();
        const previousItem = previousBySourceKey.get(sourceKey);

        const classification = getFirstText(
          contractRow,
          ['classification', 'housing_type'],
          '미분류',
        );
        const itemName = getFirstText(
          contractRow,
          ['item_name', 'base_item_name'],
        );
        const specification = getFirstText(
          contractRow,
          ['specification', 'spec'],
        );
        const unit = getFirstText(contractRow, ['unit']);
        const optionType = getFirstText(
          contractRow,
          ['option_type'],
          itemName.includes('<확장>') ? '확장' : '기본',
        );

        const contractQuantity = getFirstNumber(
          contractRow,
          ['contract_quantity', 'quantity'],
        );
        const materialUnitPrice = getFirstNumber(
          contractRow,
          ['material_unit_price'],
        );
        const laborUnitPrice = getFirstNumber(
          contractRow,
          ['labor_unit_price'],
        );
        const expenseUnitPrice = getFirstNumber(
          contractRow,
          ['expense_unit_price'],
        );

        const contractMaterialAmount = getFirstNumber(
          contractRow,
          ['contract_material_amount', 'material_amount'],
          contractQuantity * materialUnitPrice,
        );
        const contractLaborAmount = getFirstNumber(
          contractRow,
          ['contract_labor_amount', 'labor_amount'],
          contractQuantity * laborUnitPrice,
        );
        const contractExpenseAmount = getFirstNumber(
          contractRow,
          ['contract_expense_amount', 'expense_amount'],
          contractQuantity * expenseUnitPrice,
        );

        const previousQuantity = Number(
          previousItem?.cumulative_quantity || 0,
        );
        const previousMaterialAmount = Number(
          previousItem?.cumulative_material_amount || 0,
        );
        const previousLaborAmount = Number(
          previousItem?.cumulative_labor_amount || 0,
        );
        const previousExpenseAmount = Number(
          previousItem?.cumulative_expense_amount || 0,
        );

        row.values = [
          index + 1,
          classification,
          optionType,
          itemName,
          specification,
          unit,
          contractQuantity,
          materialUnitPrice,
          laborUnitPrice,
          expenseUnitPrice,
          contractMaterialAmount,
          contractLaborAmount,
          contractExpenseAmount,
          { formula: `SUM(K${rowNumber}:M${rowNumber})` },
          previousQuantity,
          previousMaterialAmount,
          previousLaborAmount,
          previousExpenseAmount,
          { formula: `SUM(P${rowNumber}:R${rowNumber})` },
          0,
          { formula: `T${rowNumber}*H${rowNumber}` },
          { formula: `T${rowNumber}*I${rowNumber}` },
          { formula: `T${rowNumber}*J${rowNumber}` },
          { formula: `SUM(U${rowNumber}:W${rowNumber})` },
          { formula: `O${rowNumber}+T${rowNumber}` },
          { formula: `P${rowNumber}+U${rowNumber}` },
          { formula: `Q${rowNumber}+V${rowNumber}` },
          { formula: `R${rowNumber}+W${rowNumber}` },
          { formula: `SUM(Z${rowNumber}:AB${rowNumber})` },
          { formula: `IF(N${rowNumber}=0,0,AC${rowNumber}/N${rowNumber})` },
          sourceKey,
        ];

        row.height = 20;

        for (let column = 1; column <= 30; column += 1) {
          const cell = row.getCell(column);
          cell.font = {
            name: '맑은 고딕',
            size: 9,
          };
          cell.alignment = { vertical: 'middle' };
          cell.border = borderStyle;
        }

        row.getCell(20).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFF2CC' },
        };
        row.getCell(20).font = {
          name: '맑은 고딕',
          size: 9,
          bold: true,
          color: { argb: 'FF9C5700' },
        };
        row.getCell(20).dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          formulae: [0],
          showErrorMessage: true,
          errorTitle: '금회수량 확인',
          error: '금회수량은 0 이상으로 입력해주세요.',
        };

        [7, 15, 20, 25].forEach((column) => {
          row.getCell(column).numFmt = '#,##0.####';
        });

        [
          8, 9, 10, 11, 12, 13, 14,
          16, 17, 18, 19, 21, 22, 23, 24,
          26, 27, 28, 29,
        ].forEach((column) => {
          row.getCell(column).numFmt = '#,##0';
        });

        row.getCell(30).numFmt = '0.00%';
        });
      }

      const outputRowCount =
        isNewContractTemplate
          ? STANDARD_CLAIM_NEW_CONTRACT_ROW_COUNT
          : orderedContractRows.length;

      const lastRow =
        (isNewContractTemplate
          ? STANDARD_CLAIM_NEW_CONTRACT_DATA_START_ROW
          : STANDARD_CLAIM_DATA_START_ROW) +
        outputRowCount -
        1;

      if (lastRow >= STANDARD_CLAIM_DATA_START_ROW) {
        worksheet.autoFilter = {
          from: { row: 6, column: 1 },
          to: { row: lastRow, column: 30 },
        };
      }

      worksheet.pageSetup = {
        orientation: 'landscape',
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.25,
          right: 0.25,
          top: 0.4,
          bottom: 0.4,
          header: 0.2,
          footer: 0.2,
        },
      };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const url = URL.createObjectURL(blob);
      const link = editorWindow.document.createElement('a');

      const safeProjectName = normalizeExcelFileName(projectName);
      const safeVersion = normalizeExcelFileName(contractVersionLabel);

      link.href = url;
      link.download =
        `${safeProjectName}_${claimNo}회차_${baseMonth}_${safeVersion}_기성입력양식.xlsx`;

      editorWindow.document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      setMessage({
        severity: 'success',
        text: isNewContractTemplate
          ? `"${contractVersionLabel}" 계약품목이 아직 없어 최초계약 등록용 빈 양식을 다운로드했습니다. 노란색 셀에 계약내역을 입력한 뒤 업로드해주세요.`
          : `${claimNo}회차 기성 표준양식을 다운로드했습니다. 노란색 금회수량 셀만 작성한 뒤 다시 업로드해주세요.`,
      });
    } catch (error) {
      console.error('기성 표준양식 생성 오류:', error);
      setErrorMessage(
        `기성 양식을 만들지 못했습니다: ${error?.message || '알 수 없는 오류'}`,
      );
    } finally {
      setLoading(false);
    }
  };

  const handleExcelFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) return;

    setLoading(true);
    setMessage(null);
    setErrorMessage('');

    try {
      const workbook = new ExcelJS.Workbook();
      const buffer = await file.arrayBuffer();
      await workbook.xlsx.load(buffer);

      const standardTemplate =
        parseStandardClaimWorkbook(workbook);

      let parsedItems;
      let projectLabel;
      let standardContractSyncMessage = '';

      if (standardTemplate) {
        const metadata = standardTemplate.metadata;

        const templateProjectName = String(
          metadata.project_name || '',
        ).trim();
        const templateClaimNo = Number(metadata.claim_no || 0);
        const templateBaseMonth = String(metadata.base_month || '')
          .trim()
          .slice(0, 7);
        const templateContractVersion = String(
          metadata.contract_version || '',
        ).trim();

        if (
          templateProjectName !== String(projectName || '').trim()
        ) {
          throw new Error(
            `다른 현장의 기성양식입니다. 현재 현장: ${projectName} / 양식 현장: ${templateProjectName || '-'}`,
          );
        }

        if (templateClaimNo !== Number(claimNo)) {
          throw new Error(
            `현재 작성 회차는 ${claimNo}회차이나 업로드 파일은 ${templateClaimNo || '-'}회차 양식입니다.`,
          );
        }

        if (
          templateBaseMonth !==
          String(baseMonth || '').trim().slice(0, 7)
        ) {
          throw new Error(
            `현재 기준월은 ${baseMonth}이나 업로드 파일은 ${templateBaseMonth || '-'} 양식입니다.`,
          );
        }

        if (
          templateContractVersion !== contractVersionLabel.trim()
        ) {
          throw new Error(
            `현재 계약버전은 "${contractVersionLabel}"이나 업로드 파일은 "${templateContractVersion || '-'}" 양식입니다.`,
          );
        }

        parsedItems = standardTemplate.items;
        projectLabel = templateProjectName;

        const syncableContractItems = parsedItems.filter(
          (item) =>
            (item.validation_errors || []).length === 0,
        );

        if (
          syncableContractItems.length === parsedItems.length &&
          syncableContractItems.length > 0
        ) {
          const {
            data: syncResult,
            error: syncError,
          } = await supabase.rpc(
            'sync_progress_contract_master_v1',
            {
              p_project_name: projectName,
              p_contract_version_label:
                contractVersionLabel.trim(),
              p_effective_date: `${baseMonth}-01`,
              p_source_file_name: file.name,
              p_items: syncableContractItems.map(claimPayload),
            },
          );

          if (syncError) {
            throw new Error(
              `계약품목 공정연결 자동 동기화 실패: ${syncError.message}`,
            );
          }

          standardContractSyncMessage =
            ` 계약품목 공정연결에 ${Number(
              syncResult?.item_count ||
                syncableContractItems.length,
            ).toLocaleString()}건을 즉시 반영했습니다.`;

          if (
            typeof window !== 'undefined'
          ) {
            window.dispatchEvent(
              new CustomEvent(
                'progress-contract-master-changed',
                {
                  detail: {
                    projectName,
                    versionLabel:
                      contractVersionLabel.trim(),
                    source:
                      'progress-claim-upload',
                  },
                },
              ),
            );
          }
        } else {
          standardContractSyncMessage =
            ' 검산오류가 있어 계약품목 공정연결 자동반영은 보류했습니다.';
        }
      } else {
        const worksheet =
          workbook.worksheets.find((sheet) =>
            sheet.name.includes('기성내역서'),
          ) || workbook.worksheets[0];

        if (!worksheet) {
          throw new Error('엑셀 안에 읽을 수 있는 시트가 없습니다.');
        }

        parsedItems = parseDirectCostWorksheet(worksheet);
        projectLabel = readText(worksheet.getRow(2), 2)
          .replace(/^현장명\s*:\s*/, '')
          .trim();
      }

      const previousClaim = [...claims]
        .filter((claim) => Number(claim.claim_no || 0) < Number(claimNo || 1))
        .sort(
          (left, right) => Number(right.claim_no || 0) - Number(left.claim_no || 0),
        )[0];

      let nextItems = parsedItems;
      let inheritanceSummary = '';
      let inheritanceWarning = '';

      try {
        const contractMappingItems = await fetchContractProcessMappingItems({
          projectName,
          versionLabel: contractVersionLabel,
        });

        if (contractMappingItems.length > 0) {
          const contractInheritance = inheritPreviousProcessMappings(
            nextItems,
            contractMappingItems,
          );
          nextItems = contractInheritance.items;

          if (contractInheritance.totalMatchCount > 0) {
            inheritanceSummary +=
              ` 계약품목 기준 공정 연결 ${contractInheritance.totalMatchCount.toLocaleString()}건을 자동 적용했습니다.`;
          }
        }
      } catch (contractMappingError) {
        console.warn('계약품목 공정 연결 적용 오류:', contractMappingError);
        inheritanceWarning +=
          ' 계약품목 공정 연결 기준은 불러오지 못했습니다.';
      }

      if (previousClaim?.id) {
        try {
          const { data: previousClaimDetail, error: previousClaimError } =
            await supabase.rpc('get_progress_claim_detail', {
              p_claim_id: previousClaim.id,
            });

          if (previousClaimError) throw previousClaimError;
          if (Array.isArray(previousClaimDetail?.items)) {
            setPriorDetail({ claim: previousClaim, items: previousClaimDetail.items });
          }

          const inheritance = inheritPreviousProcessMappings(
            nextItems,
            previousClaimDetail?.items || [],
          );
          nextItems = inheritance.items;

          if (inheritance.totalMatchCount > 0) {
            const previousVersionLabel = getClaimVersionLabel(previousClaim);
            const versionChanged =
              previousVersionLabel !== contractVersionLabel.trim();

            inheritanceSummary +=
              ` ${previousClaim.claim_no}회차 공정 연결 ${inheritance.totalMatchCount.toLocaleString()}건을 자동 승계했습니다.` +
              (inheritance.sameItemMatchCount > 0
                ? ` 동일 타입·품명 기준 ${inheritance.sameItemMatchCount.toLocaleString()}건을 포함합니다.`
                : '') +
              (versionChanged
                ? ` 계약 버전이 달라 신규·변경 품목은 공정 연결을 확인해주세요.`
                : '');
          }
        } catch (previousClaimError) {
          console.warn('이전 회차 공정 연결 승계 오류:', previousClaimError);
          inheritanceWarning += ' 이전 회차 공정 연결은 불러오지 못해 미연결 상태로 표시합니다.';
        }
      }

      setItems(nextItems);
      setActiveClaimStatus('draft');
      setHasUnsavedChanges(true);
      setSelectedKeys(new Set());
      setUnmappedSelectedKeys(new Set());
      setSummaryView('contract');
      setApplySameItem(false);
      setKeyword('');
      setMainTypeFilter('전체');
      setOptionFilter('전체');
      setOnlyUnmapped(false);
      setActiveClaimId(null);
      setSourceFileName(file.name);
      setSourceProjectLabel(projectLabel);
      const parsedErrorCount = nextItems.filter(
        (item) => item.validation_errors.length > 0,
      ).length;
      const missingClassificationCount = nextItems.filter(
        (item) =>
          (item.validation_errors || []).includes(
            '구분 미입력',
          ),
      ).length;
      setMessage({
        severity: parsedErrorCount > 0 || Boolean(inheritanceWarning) ? 'warning' : 'success',
        text:
          `${file.name}에서 직접비 ${nextItems.length.toLocaleString()}개 품목을 읽었습니다. 간접비는 제외했습니다.` +
          standardContractSyncMessage +
          inheritanceSummary +
          inheritanceWarning +
          (missingClassificationCount > 0
            ? ` 구분(B열) 미입력 ${missingClassificationCount.toLocaleString()}건은 화면에 미분류로 표시되지만 저장에서 제외됩니다. 실제 미분류 품목은 B열에 "미분류"라고 직접 입력해주세요.`
            : '') +
          (parsedErrorCount > 0
            ? ` 검산 오류 ${parsedErrorCount.toLocaleString()}개 행은 저장에서 제외됩니다.`
            : ''),
      });
    } catch (error) {
      console.error('기성 엑셀 읽기 오류:', error);
      setErrorMessage(`엑셀을 읽지 못했습니다: ${error?.message || '알 수 없는 오류'}`);
    } finally {
      setLoading(false);
    }
  };

  const handleProcessChange = useCallback((targetItem, nextProcess) => {
    const targetGroupKey = getSameItemGroupKey(targetItem);
    const sameItemCount = applySameItem
      ? items.filter((item) => getSameItemGroupKey(item) === targetGroupKey).length
      : 1;
    const nextLabel = getProcessDisplayLabel(nextProcess);

    if (
      applySameItem &&
      sameItemCount > 1 &&
      !editorWindow.confirm(
        `${getItemTypeLabel(targetItem)} 구분의 동일 품명 ${sameItemCount.toLocaleString()}개 행에 "${nextLabel}"을 적용하시겠습니까?`,
      )
    ) {
      return false;
    }

    setHasUnsavedChanges(true);
    setItems((previousItems) =>
      previousItems.map((item) => {
        const shouldChange = applySameItem
          ? getSameItemGroupKey(item) === targetGroupKey
          : item.source_key === targetItem.source_key;

        return shouldChange
          ? {
              ...item,
              process_type: nextProcess,
            }
          : item;
      }),
    );
    return true;
  }, [applySameItem, items, editorWindow]);

  const handleOpenRowProcessPicker = useCallback((item) => {
    if (isClaimLocked) return;
    if (selectedKeys.size > 0) {
      const selectedItems = items.filter((candidate) =>
        selectedKeys.has(candidate.source_key),
      );
      const firstProcessValue = selectedItems[0]?.process_type || '';
      const allSelectedRowsHaveSameProcess = selectedItems.every(
        (candidate) =>
          encodeProcessTypes(decodeProcessTypes(candidate.process_type)) ===
          encodeProcessTypes(decodeProcessTypes(firstProcessValue)),
      );

      setProcessPickerMode('bulk');
      setProcessPickerTarget(null);
      setProcessPickerValues(
        allSelectedRowsHaveSameProcess
          ? decodeProcessTypes(firstProcessValue).filter(
              (process) => !EXCLUDED_CLAIM_PROCESS_OPTIONS.has(process),
            )
          : [],
      );
      setProcessPickerOpen(true);
      return;
    }

    setProcessPickerMode('row');
    setProcessPickerTarget(item);
    setProcessPickerValues(
      decodeProcessTypes(item.process_type).filter(
        (process) => !EXCLUDED_CLAIM_PROCESS_OPTIONS.has(process),
      ),
    );
    setProcessPickerOpen(true);
  }, [isClaimLocked, items, selectedKeys]);

  const handleOpenBulkProcessPicker = () => {
    if (isClaimLocked) return;
    if (selectedKeys.size === 0) {
      setErrorMessage('공정을 일괄 적용할 행을 먼저 선택해주세요.');
      return;
    }
    setProcessPickerMode('bulk');
    setProcessPickerTarget(null);
    setProcessPickerValues([]);
    setProcessPickerOpen(true);
  };

  const handleToggleProcessPickerValue = (process) => {
    setProcessPickerValues((previous) =>
      previous.includes(process)
        ? previous.filter((value) => value !== process)
        : [...previous, process],
    );
  };

  const handleApplyProcessPicker = () => {
    if (isClaimLocked) return;
    const encoded = encodeProcessTypes(processPickerValues);

    if (processPickerMode === 'row' && processPickerTarget) {
      const applied = handleProcessChange(processPickerTarget, encoded);
      if (!applied) return;
      setMessage({
        severity: 'success',
        text: `${processPickerTarget.item_name} 품목의 공정을 "${getProcessDisplayLabel(encoded)}"으로 변경했습니다.`,
      });
    } else if (processPickerMode === 'bulk') {
      setHasUnsavedChanges(true);
      setItems((previousItems) =>
        previousItems.map((item) =>
          selectedKeys.has(item.source_key)
            ? { ...item, process_type: encoded }
            : item,
        ),
      );
      setMessage({
        severity: 'success',
        text: `선택한 ${selectedKeys.size.toLocaleString()}개 행을 "${getProcessDisplayLabel(encoded)}" 상태로 변경했습니다.`,
      });
    }

    setErrorMessage('');
    setProcessPickerOpen(false);
  };

  const handleToggleSelectedKeys = useCallback((sourceKeys, checked) => {
    setSelectedKeys((previousKeys) => {
      const nextKeys = new Set(previousKeys);
      sourceKeys.forEach((sourceKey) => {
        if (checked) nextKeys.add(sourceKey);
        else nextKeys.delete(sourceKey);
      });
      return nextKeys;
    });
  }, []);

  const handleToggleFilteredSelection = (checked) => {
    setSelectedKeys((previousKeys) => {
      const nextKeys = new Set(previousKeys);
      filteredSourceKeys.forEach((key) => {
        if (checked) nextKeys.add(key);
        else nextKeys.delete(key);
      });
      return nextKeys;
    });
  };

  const handleClearSelectedProcesses = () => {
    if (isClaimLocked) return;
    if (selectedKeys.size === 0) return;
    setHasUnsavedChanges(true);
    setItems((previousItems) =>
      previousItems.map((item) =>
        selectedKeys.has(item.source_key)
          ? { ...item, process_type: '' }
          : item,
      ),
    );
    setMessage({
      severity: 'success',
      text: `선택한 ${selectedKeys.size.toLocaleString()}개 행의 공정 연결을 해제했습니다.`,
    });
  };

  const handleOpenUnmappedDialog = () => {
    if (isClaimLocked) return;
    setUnmappedKeyword('');
    setUnmappedTypeFilter('전체');
    setUnmappedProcesses([]);
    setUnmappedSelectedKeys(new Set());
    setUnmappedDialogOpen(true);
  };

  const handleChangeUnmappedTypeFilter = (nextType) => {
    setUnmappedTypeFilter(nextType);
    setUnmappedSelectedKeys(new Set());

    if (unmappedTableContainerRef.current) {
      unmappedTableContainerRef.current.scrollTop = 0;
    }
    setUnmappedTableViewport((previous) => ({ ...previous, scrollTop: 0 }));
  };

  const handleToggleUnmappedKey = (sourceKey) => {
    setUnmappedSelectedKeys((previousKeys) => {
      const nextKeys = new Set(previousKeys);
      if (nextKeys.has(sourceKey)) nextKeys.delete(sourceKey);
      else nextKeys.add(sourceKey);
      return nextKeys;
    });
  };

  const handleToggleUnmappedDialogSelection = (checked) => {
    setUnmappedSelectedKeys((previousKeys) => {
      const nextKeys = new Set(previousKeys);
      unmappedDialogSourceKeys.forEach((key) => {
        if (checked) nextKeys.add(key);
        else nextKeys.delete(key);
      });
      return nextKeys;
    });
  };

  const handleApplyUnmappedProcess = () => {
    if (isClaimLocked) return;
    if (unmappedSelectedKeys.size === 0) {
      setErrorMessage('공정을 연결할 미연결 품목을 선택해주세요.');
      return;
    }

    if (unmappedProcesses.length === 0) {
      setErrorMessage('선택 품목에 연결할 공정을 선택해주세요.');
      return;
    }

    const encoded = encodeProcessTypes(unmappedProcesses);
    setHasUnsavedChanges(true);
    setItems((previousItems) =>
      previousItems.map((item) =>
        unmappedSelectedKeys.has(item.source_key)
          ? { ...item, process_type: encoded }
          : item,
      ),
    );
    const appliedCount = unmappedSelectedKeys.size;
    setMessage({
      severity: 'success',
      text: `검색·선택한 ${appliedCount.toLocaleString()}개 품목에 "${getProcessDisplayLabel(encoded)}" 공정을 연결했습니다.`,
    });
    setErrorMessage('');
    setUnmappedSelectedKeys(new Set());

    requestAnimationFrame(() => {
      const container = unmappedTableContainerRef.current;
      if (!container) return;
      const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
      if (container.scrollTop > maxScrollTop) container.scrollTop = maxScrollTop;
      setUnmappedTableViewport((previous) => ({
        ...previous,
        scrollTop: Math.min(previous.scrollTop, maxScrollTop),
      }));
    });
  };

  const handleColumnResizeStart = (event, column) => {
    event.preventDefault();
    event.stopPropagation();

    const startX = event.clientX;
    const startWidth = Number(columnWidths[column.key] || column.width);

    const handlePointerMove = (moveEvent) => {
      const nextWidth = clamp(
        startWidth + moveEvent.clientX - startX,
        column.min,
        column.max,
      );
      setColumnWidths((previousWidths) => ({
        ...previousWidths,
        [column.key]: nextWidth,
      }));
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  const handleAutoFitColumn = (event, column) => {
    event.preventDefault();
    event.stopPropagation();

    const sampleItems = filteredItems.length > 0 ? filteredItems : items;
    const measuredWidth = sampleItems.reduce(
      (largestWidth, item) =>
        Math.max(
          largestWidth,
          estimateTextWidth(getColumnDisplayValue(item, column.key)),
        ),
      estimateTextWidth(column.label),
    );

    setColumnWidths((previousWidths) => ({
      ...previousWidths,
      [column.key]: clamp(measuredWidth, column.min, column.max),
    }));
  };

  const handleResetColumnWidths = () => {
    setColumnWidths(getDefaultColumnWidths());
  };

  const handleDraftSave = async () => {
    if (!projectName) {
      setErrorMessage('임시저장할 현장을 먼저 선택해주세요.');
      return;
    }

    if (!baseMonth || !contractVersionLabel.trim() || Number(claimNo) < 1) {
      setErrorMessage('회차, 기준월, 계약 버전을 모두 확인해주세요.');
      return;
    }

    if (items.length === 0) {
      setErrorMessage('임시저장할 기성 품목이 없습니다.');
      return;
    }

    setDraftSaving(true);
    setMessage(null);
    setErrorMessage('');

    try {
      const payload = items.map((item) => ({
        ...item,
        process_type: encodeProcessTypes(decodeProcessTypes(item.process_type)),
      }));

      const { error } = await supabase.rpc('save_progress_claim_work_draft', {
        p_project_name: projectName,
        p_contract_version_label: contractVersionLabel.trim(),
        p_claim_no: Number(claimNo),
        p_base_month: `${baseMonth}-01`,
        p_source_file_name: sourceFileName || null,
        p_source_project_label: sourceProjectLabel || null,
        p_items: payload,
      });

      if (error) throw error;

      setSavedDraft({ items, claimNo, baseMonth, contractVersionLabel });
      setMessage({
        severity: 'success',
        text: `${claimNo}회차 작업내용을 임시저장했습니다. 계약 검증과 관계없이 다시 불러올 수 있습니다.`,
      });
      return true;
    } catch (error) {
      console.error('기성 임시저장 오류:', error);
      setErrorMessage(
        `임시저장하지 못했습니다: ${error?.message || '알 수 없는 오류'}`,
      );
    } finally {
      setDraftSaving(false);
    }
  };

  const draftIsCurrent = savedDraft?.items === items && savedDraft.claimNo === claimNo &&
    savedDraft.baseMonth === baseMonth && savedDraft.contractVersionLabel === contractVersionLabel;
  useDraftGuard({
    title: '기성 내역서', detail: projectName + ' · ' + claimNo + '회차 (임시저장)',
    dirty: hasUnsavedChanges && !draftIsCurrent && items.length > 0 && !isClaimLocked,
    busy: saving || draftSaving || statusChanging || Boolean(deletingClaimId),
    save: handleDraftSave,
  });

  const handleSave = async () => {
    if (!projectName) {
      setErrorMessage('저장할 현장을 먼저 선택해주세요.');
      return;
    }

    if (!baseMonth || !contractVersionLabel.trim() || Number(claimNo) < 1) {
      setErrorMessage('회차, 기준월, 계약 버전을 모두 확인해주세요.');
      return;
    }

    if (validItems.length === 0) {
      setErrorMessage('저장할 수 있는 정상 직접비 품목이 없습니다.');
      return;
    }

    const confirmed = editorWindow.confirm(
      `${projectName} ${claimNo}회차 직접비 ${validItems.length.toLocaleString()}개 품목을 저장하시겠습니까?` +
        (errorRowCount > 0 ? `\n오류 ${errorRowCount}개 행은 저장에서 제외됩니다.` : '') +
        (unmappedCount > 0 ? `\n공정 미연결 ${unmappedCount}개 품목은 미연결 상태로 저장됩니다.` : ''),
    );

    if (!confirmed) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage('');

    try {
      const payload = validItems.map(claimPayload);
      const { data, error } = await supabase.rpc('save_progress_claim', {
        p_project_name: projectName,
        p_contract_version_label: contractVersionLabel.trim(),
        p_claim_no: Number(claimNo),
        p_base_month: `${baseMonth}-01`,
        p_source_file_name: sourceFileName || null,
        p_items: payload,
      });

      if (error) throw error;

      setActiveClaimId(data);
      setActiveClaimStatus('draft');
      setHasUnsavedChanges(false);
      setMessage({
        severity: 'success',
        text: `${claimNo}회차 직접비 기성자료를 저장했습니다.`,
      });

      const { error: deleteDraftError } = await supabase.rpc(
        'delete_progress_claim_work_draft',
        {
          p_project_name: projectName,
          p_claim_no: Number(claimNo),
        },
      );
      if (deleteDraftError) {
        console.warn('저장 완료 후 임시저장 정리 오류:', deleteDraftError);
      }

      await loadClaimList();
    } catch (error) {
      console.error('기성자료 저장 오류:', error);
      setErrorMessage(`저장하지 못했습니다: ${error?.message || '알 수 없는 오류'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClaim = async (event, claim) => {
    event?.stopPropagation?.();

    if (!claim?.id) return;

    const targetClaimNo = Number(
      claim.claim_no || 0,
    );

    if (
      targetClaimNo !==
      latestRegisteredClaimNo
    ) {
      setErrorMessage(
        `누계 연결 보호를 위해 가장 최근 회차부터 삭제해야 합니다. 현재 최근 회차는 ${latestRegisteredClaimNo}회차입니다.`,
      );
      return;
    }

    if (
      !editorWindow.confirm(
        `${projectName} ${targetClaimNo}회차 등록자료를 삭제하시겠습니까?\n\n- 해당 회차의 기성 품목/연결자료가 삭제됩니다.\n- 이 계약버전을 사용하는 등록 회차가 더 없으면, 표준양식에서 생성된 계약품목 원본도 함께 초기화됩니다.\n- 기존 외부 계약원본은 자동 삭제하지 않습니다.\n- 삭제 후에는 되돌릴 수 없습니다.`,
      )
    ) {
      return;
    }

    setDeletingClaimId(claim.id);
    setMessage(null);
    setErrorMessage('');

    try {
      const { data, error } =
        await supabase.rpc(
          'admin_delete_progress_claim_v1',
          {
            p_claim_id: String(
              claim.id,
            ),
          },
        );

      if (error) throw error;

      /*
        일부 과거 DB에서는 임시저장 테이블명이 다를 수 있으므로
        기존 RPC도 한 번 더 호출해 잔여 draft를 안전하게 정리합니다.
      */
      try {
        const {
          error: draftDeleteError,
        } = await supabase.rpc(
          'delete_progress_claim_work_draft',
          {
            p_project_name:
              projectName,
            p_claim_no:
              targetClaimNo,
          },
        );

        if (
          draftDeleteError &&
          !String(
            draftDeleteError.message ||
              '',
          ).includes(
            'delete_progress_claim_work_draft',
          )
        ) {
          console.warn(
            '기성 회차 삭제 후 임시저장 정리 오류:',
            draftDeleteError,
          );
        }
      } catch (draftDeleteError) {
        console.warn(
          '기성 회차 삭제 후 임시저장 정리 예외:',
          draftDeleteError,
        );
      }

      /*
        메인 삭제 RPC 이후 한 번 더 계약마스터 초기화 RPC를 호출합니다.
        이미 정상 삭제된 경우에는 already_clean으로 끝나고,
        과거 source_key 형식/중복 계약버전 때문에 잔여자료가 생겨도
        같은 현장+계약버전명의 등록 회차가 0건이면 확실히 정리합니다.
      */
      let contractResetResult = null;

      try {
        const {
          data: resetData,
          error: resetError,
        } = await supabase.rpc(
          'admin_reset_progress_contract_master_v2',
          {
            p_project_name:
              projectName,
            p_version_label:
              data?.contract_version_label ||
              getClaimVersionLabel(
                claim,
              ) ||
              contractVersionLabel,
          },
        );

        if (resetError) {
          console.warn(
            '기성 삭제 후 계약마스터 보완 초기화 오류:',
            resetError,
          );
        } else {
          contractResetResult =
            resetData;
        }
      } catch (resetException) {
        console.warn(
          '기성 삭제 후 계약마스터 보완 초기화 예외:',
          resetException,
        );
      }

      const refreshedClaims =
        await loadClaimList();

      if (
        activeClaimId === claim.id
      ) {
        const nextDefaults =
          getNextClaimDefaults(
            refreshedClaims,
          );

        setActiveClaimId(null);
        setActiveClaimStatus(
          'draft',
        );
        setHasUnsavedChanges(
          false,
        );
        setClaimNo(
          nextDefaults.claimNo,
        );
        setBaseMonth(
          nextDefaults.baseMonth,
        );
        setContractVersionLabel(
          nextDefaults.contractVersionLabel,
        );
        setSourceFileName('');
        setSourceProjectLabel('');
        setItems([]);
        setSelectedKeys(new Set());
        setUnmappedSelectedKeys(
          new Set(),
        );
        setKeyword('');
        setMainTypeFilter('전체');
        setOptionFilter('전체');
        setSummaryView('contract');
        setApplySameItem(false);
        setOnlyUnmapped(false);
      }

      setMessage({
        severity: 'success',
        text:
          `${data?.claim_no || targetClaimNo}회차 등록 기성자료를 삭제했습니다.` +
          (
            data?.contract_master_deleted ||
            Number(
              contractResetResult?.deleted_contract_item_rows ||
                0,
            ) > 0 ||
            Number(
              contractResetResult?.deleted_contract_version_rows ||
                0,
            ) > 0 ||
            contractResetResult?.already_clean
              ? ` 이 회차가 사용하던 "${data?.contract_version_label || getClaimVersionLabel(claim) || contractVersionLabel}" 계약품목과 공정연결도 함께 초기화했습니다. 다음 양식 다운로드는 빈 최초계약 양식으로 시작됩니다.`
              : ' 다른 등록 회차가 같은 계약버전을 사용하고 있어 계약품목/공정연결 원본은 유지했습니다.'
          ),
      });

      if (
        typeof window !== 'undefined'
      ) {
        window.dispatchEvent(
          new CustomEvent(
            'progress-contract-master-changed',
            {
              detail: {
                projectName,
                versionLabel:
                  data?.contract_version_label ||
                  contractVersionLabel,
                source:
                  'progress-claim-delete',
              },
            },
          ),
        );
      }
    } catch (error) {
      console.error(
        '등록 기성 회차 삭제 오류:',
        error,
      );

      const rawMessage =
        String(
          error?.message || '',
        );

      setErrorMessage(
        rawMessage.includes(
          'admin_delete_progress_claim_v1',
        )
          ? '기성 회차 삭제용 Supabase SQL이 아직 적용되지 않았습니다. v52.48.5.44.7.3 SQL을 먼저 실행해주세요.'
          : `기성 회차를 삭제하지 못했습니다: ${rawMessage || '알 수 없는 오류'}`,
      );
    } finally {
      setDeletingClaimId(null);
    }
  };

  const allowSwitch = () => !hasUnsavedChanges || draftIsCurrent ||
    editorWindow.confirm('저장하지 않은 변경 내용이 있습니다. 변경 내용을 버리고 회차를 이동하시겠습니까?');

  const handleLoadClaim = async (claimId) => {
    if (busy || !claimId || claimId === activeClaimId || !allowSwitch()) return;
    setLoading(true);
    setMessage(null);
    setErrorMessage('');

    try {
      const { data, error } = await supabase.rpc('get_progress_claim_detail', {
        p_claim_id: claimId,
      });

      if (error) throw error;

      const claim = data?.claim;
      const detailItems = normalizeContractItemIdentities(
        (data?.items || []).map((item) => ({
          ...item,
          process_type: encodeProcessTypes(decodeProcessTypes(item.process_type)),
          validation_errors: [],
        })),
      );

      setActiveClaimId(claimId);
      setActiveClaimStatus(claim?.status === 'completed' ? 'completed' : 'draft');
      setHasUnsavedChanges(false);
      setClaimNo(Number(claim?.claim_no) || 1);
      setBaseMonth(String(claim?.base_month || '').slice(0, 7));
      setContractVersionLabel(
        claim?.contract_version_label || DEFAULT_CONTRACT_VERSION,
      );
      setSourceFileName(claim?.source_file_name || '');
      setSourceProjectLabel(projectName);
      setItems(detailItems);
      setSelectedKeys(new Set());
      setUnmappedSelectedKeys(new Set());
      setSummaryView('contract');
      setApplySameItem(false);
      setKeyword('');
      setMainTypeFilter('전체');
      setOptionFilter('전체');
      setOnlyUnmapped(false);
    } catch (error) {
      console.error('기성 상세조회 오류:', error);
      setErrorMessage(`상세자료를 불러오지 못했습니다: ${error?.message || '알 수 없는 오류'}`);
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteClaim = async () => {
    if (!activeClaimId) {
      setErrorMessage('먼저 회차를 저장한 뒤 작성완료 처리해주세요.');
      return;
    }

    if (hasUnsavedChanges) {
      setErrorMessage('변경한 내용을 회차 저장한 뒤 작성완료 처리해주세요.');
      return;
    }

    if (!editorWindow.confirm(
      `${claimNo}회차를 작성완료 처리하시겠습니까?\n필요한 경우 현장담당자·관리자·최고관리자 모두 작성수정으로 다시 열 수 있습니다.`,
    )) {
      return;
    }

    setStatusChanging(true);
    setMessage(null);
    setErrorMessage('');

    try {
      const { error } = await supabase.rpc('complete_progress_claim', {
        p_claim_id: activeClaimId,
      });

      if (error) throw error;

      setActiveClaimStatus('completed');
      setSelectedKeys(new Set());
      setUnmappedSelectedKeys(new Set());
      setProcessPickerOpen(false);
      setUnmappedDialogOpen(false);
      setMessage({
        severity: 'success',
        text: `${claimNo}회차를 작성완료 처리했습니다.`,
      });
      await loadClaimList();
    } catch (error) {
      console.error('기성 작성완료 처리 오류:', error);
      setErrorMessage(
        `작성완료 처리하지 못했습니다: ${error?.message || '알 수 없는 오류'}`,
      );
    } finally {
      setStatusChanging(false);
    }
  };

  const handleReopenClaim = async () => {
    if (!activeClaimId) return;

    if (!editorWindow.confirm(
      `${claimNo}회차의 작성완료 상태를 해제하고 수정 가능 상태로 변경하시겠습니까?`,
    )) {
      return;
    }

    setStatusChanging(true);
    setMessage(null);
    setErrorMessage('');

    try {
      const { error } = await supabase.rpc('reopen_progress_claim', {
        p_claim_id: activeClaimId,
      });

      if (error) throw error;

      setActiveClaimStatus('draft');
      setHasUnsavedChanges(false);
      setMessage({
        severity: 'info',
        text: `${claimNo}회차를 작성중 상태로 변경했습니다. 수정 후 다시 저장하고 작성완료 처리해주세요.`,
      });
      await loadClaimList();
    } catch (error) {
      console.error('기성 작성수정 처리 오류:', error);
      setErrorMessage(
        `작성수정 상태로 변경하지 못했습니다: ${error?.message || '알 수 없는 오류'}`,
      );
    } finally {
      setStatusChanging(false);
    }
  };

  const handleNewClaim = async () => {
    if (busy || !allowSwitch()) return;
    const nextDefaults = getNextClaimDefaults(claims);

    setLoading(true);
    setErrorMessage('');

    try {
      const workDraft = await loadWorkDraft(nextDefaults.claimNo);
      if (workDraft) {
        applyWorkDraft(workDraft);
        setMessage({
          severity: 'info',
          text: `${nextDefaults.claimNo}회차 임시저장 자료를 불러왔습니다.`,
        });
        return;
      }

      setActiveClaimId(null);
      setActiveClaimStatus('draft');
      setHasUnsavedChanges(false);
      setClaimNo(nextDefaults.claimNo);
      setBaseMonth(nextDefaults.baseMonth);
      setContractVersionLabel(nextDefaults.contractVersionLabel);
      setSourceFileName('');
      setSourceProjectLabel('');
      setItems([]);
      setSelectedKeys(new Set());
      setUnmappedSelectedKeys(new Set());
      setKeyword('');
      setMainTypeFilter('전체');
      setOptionFilter('전체');
      setSummaryView('contract');
      setApplySameItem(false);
      setOnlyUnmapped(false);
      setMessage({
        severity: 'info',
        text: `${nextDefaults.claimNo}회차 새 작성을 시작합니다. 기준월은 ${nextDefaults.baseMonth}로 자동 설정했으며 직접 변경할 수 있습니다.`,
      });
    } catch (error) {
      console.error('새 회차 임시저장 조회 오류:', error);
      setErrorMessage(`새 회차를 준비하지 못했습니다: ${error?.message || '알 수 없는 오류'}`);
    } finally {
      setLoading(false);
    }
  };

  const renderClaimHeaderCell = (
    column,
    { rowSpan = 1, top = 0, zIndex = 20 } = {},
  ) => (
    <TableCell
      key={column.key}
      rowSpan={rowSpan}
      align="center"
      sx={{
        ...headerCellSx,
        textAlign: 'center',
        position: 'sticky',
        top,
        zIndex,
        height: rowSpan === 2 ? GROUP_HEADER_HEIGHT * 2 : GROUP_HEADER_HEIGHT,
        bgcolor: '#e2e8f0',
        width: columnWidths[column.key] || column.width,
        minWidth: columnWidths[column.key] || column.width,
        maxWidth: columnWidths[column.key] || column.width,
        overflow: 'hidden',
        px: column.key === 'selected' ? 0.2 : 0.7,
        py: 0.35,
        verticalAlign: 'middle',
      }}
    >
      {column.key === 'selected' ? (
        <Checkbox
          size="small"
          checked={allFilteredSelected}
          indeterminate={someFilteredSelected}
          disabled={isClaimLocked || filteredItems.length === 0}
          onChange={(event) =>
            handleToggleFilteredSelection(event.target.checked)
          }
          inputProps={{ 'aria-label': '현재 표시 행 전체 선택' }}
          sx={{ p: 0.4 }}
        />
      ) : (
        column.label
      )}
      {column.key !== 'selected' && (
        <Box
          role="separator"
          aria-label={`${column.label} 열 너비 조절`}
          onPointerDown={(event) =>
            handleColumnResizeStart(event, column)
          }
          onDoubleClick={(event) =>
            handleAutoFitColumn(event, column)
          }
          sx={{
            position: 'absolute',
            top: 0,
            right: -3,
            width: 7,
            height: '100%',
            cursor: 'col-resize',
            zIndex: 5,
            '&:hover': { bgcolor: 'rgba(14,116,144,0.25)' },
          }}
        />
      )}
    </TableCell>
  );

  const closeHistory = () => {
    setHistoryOpen(false);
    historyToggle.current?.focus({ preventScroll: true });
  };
  const canStartSheet = !activeClaimId && !listLoading && !isClaimLocked && !items.length &&
    Number(claimNo) === latestRegisteredClaimNo + 1 && contractVersionLabel.trim() &&
    (!older || getClaimVersionLabel(older) === contractVersionLabel.trim());
  const startSheet = async () => {
    if (!canStartSheet || busy) return;
    if (!excel && !openWorksheet()) return;
    setLoading(true);
    setErrorMessage('');
    try {
      const existing = await loadWorkDraft(claimNo);
      if (existing) {
        applyWorkDraft(existing);
        setMessage({ severity: 'info', text: '해당 회차의 임시저장 내역을 불러왔습니다.' });
        return;
      }
      let source;
      if (older) {
        const { data, error } = await supabase.rpc('get_progress_claim_detail', { p_claim_id: older.id });
        if (error) throw error;
        if (Number(data?.claim?.claim_no) !== Number(older.claim_no) ||
            (data.claim.contract_version_label || getClaimVersionLabel(older)) !== contractVersionLabel.trim() ||
            (older.item_count && Number(older.item_count) !== data.items?.length)) {
          throw Error('전회 자료가 변경되었습니다. 회차 목록을 새로고침해 주세요.');
        }
        source = data.items;
      } else {
        source = await fetchContractTemplateItems({ projectName, versionLabel: contractVersionLabel });
      }
      const draftItems = startClaimItems(source, Boolean(older));
      applyWorkDraft({ items: draftItems, claim_no: claimNo, base_month: baseMonth,
        contract_version_label: contractVersionLabel.trim() });
      setHasUnsavedChanges(true);
    } catch (error) {
      setErrorMessage(error.message || '품목을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  };
  const blankSheet = excel && !items.length;
  const startSheetButton = canStartSheet && !busy && (
    <Button variant="contained" size="small" onClick={startSheet}>{older ? '전회 누계로 작성' : '계약 품목 불러오기'}</Button>
  );
  const empty = items.length ? '현재 필터에 해당하는 품목이 없습니다.' :
    (busy ? '기성 자료를 불러오는 중입니다.' : (
      <div className="pcr-empty-content">
        <strong>{claimNo}회차 기성 내역을 작성합니다.</strong>
        <span>{canStartSheet ? `품목을 불러와 노란색 ${claimQuantityColumn}열에 금회 수량을 입력하거나 기성 양식을 업로드하세요.` : '계약 변경이나 새 계약 등록은 기성 양식을 업로드해 주세요.'}</span>
        <div>
          {startSheetButton}
          {older && <Button variant="outlined" onClick={() => handleLoadClaim(older.id)}>{older.claim_no}회차 열기</Button>}
          <Button variant="outlined" disabled={isClaimLocked} onClick={() => fileInputRef.current?.click()}>기성 양식 업로드</Button>
        </div>
      </div>
    ));

  const editor = (
    <>
      <Snackbar
        open={Boolean(errorMessage || message)}
        autoHideDuration={3000}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        TransitionComponent={Fade}
        transitionDuration={{ enter: 220, exit: 500 }}
        onClose={(_event, reason) => {
          if (reason === 'clickaway') return;
          setErrorMessage('');
          setMessage(null);
        }}
        sx={{
          top: '72px !important',
          zIndex: (theme) => theme.zIndex.snackbar + 10,
          '& .MuiAlert-root': {
            width: 'max-content',
            minWidth: { xs: 280, sm: 420 },
            maxWidth: 'min(920px, calc(100vw - 32px))',
            boxShadow: '0 12px 30px rgba(15, 23, 42, 0.22)',
          },
          '& .MuiAlert-message': { whiteSpace: 'normal' },
        }}
      >
        <Alert
          severity={errorMessage ? 'error' : message?.severity || 'info'}
          variant="filled"
          onClose={() => {
            setErrorMessage('');
            setMessage(null);
          }}
        >
          {errorMessage || message?.text || ''}
        </Alert>
      </Snackbar>

      <section className={excel && !showSettings ? 'pcr pcr-compact' : 'pcr'} aria-label="기성 내역서 작성" onKeyDown={event => {
        if (event.key === 'Escape' && historyOpen && !event.defaultPrevented && !unmappedDialogOpen && !processPickerOpen) closeHistory();
      }}>
        <header className="pcr-top">
          <h1>기성 내역서 작성</h1>
          <span className={isClaimLocked ? 'pcr-locked' : 'pcr-status'}>
            {isClaimLocked ? '작성완료' : hasUnsavedChanges ? '수정 중' : '작성 중'}
          </span>
          {excel ? <span className="pcr-round-label">{projectName} · {baseMonth} · {claimNo}회차</span> :
            sourceProjectLabel && <span className="pcr-source" title={sourceFileName}>{sourceProjectLabel}</span>}
          {excel && !showSettings && startSheetButton}
          <div className="pcr-actions" inert={initializing || Boolean(deletingClaimId)}>
            {excel && <Button variant="outlined" aria-expanded={showSettings} onClick={() => setShowSettings(value => !value)}>
              {showSettings ? '회차·필터 접기' : '회차·필터'}
            </Button>}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xlsm"
              hidden
              onChange={handleExcelFile}
            />
            <Button
              size="small"
              variant="outlined"
              startIcon={
                loading ? <CircularProgress size={14} /> : <DownloadRoundedIcon />
              }
              disabled={
                loading ||
                saving ||
                draftSaving ||
                statusChanging ||
                isClaimLocked ||
                !projectName
              }
              onClick={handleDownloadClaimTemplate}
            >
              기성 양식 다운로드
            </Button>

            <Button
              size="small"
              variant="outlined"
              startIcon={
                loading ? <CircularProgress size={14} /> : <UploadFileRoundedIcon />
              }
              disabled={loading || saving || draftSaving || statusChanging || isClaimLocked}
              onClick={() => fileInputRef.current?.click()}
            >
              기성 양식 업로드
            </Button>

            <Button
              size="small"
              variant="outlined"
              startIcon={
                draftSaving ? (
                  <CircularProgress size={14} />
                ) : (
                  <SaveRoundedIcon />
                )
              }
              disabled={draftSaving || saving || loading || statusChanging || isClaimLocked || items.length === 0}
              onClick={handleDraftSave}
            >
              임시저장
            </Button>

            <Button
              size="small"
              variant="contained"
              startIcon={
                saving ? (
                  <CircularProgress size={14} color="inherit" />
                ) : (
                  <SaveRoundedIcon />
                )
              }
              disabled={saving || draftSaving || loading || statusChanging || isClaimLocked || validItems.length === 0}
              onClick={handleSave}
            >
              {activeClaimId ? '현재 회차 다시 저장' : '회차 저장'}
            </Button>

            {activeClaimId && activeClaimStatus === 'draft' && (
              <Button
                size="small"
                variant="outlined"
                startIcon={
                  statusChanging ? (
                    <CircularProgress size={14} color="inherit" />
                  ) : (
                    <CheckCircleRoundedIcon />
                  )
                }
                disabled={
                  statusChanging ||
                  saving ||
                  draftSaving ||
                  loading ||
                  hasUnsavedChanges
                }
                onClick={handleCompleteClaim}
                title={
                  hasUnsavedChanges
                    ? '변경한 내용을 회차 저장한 뒤 작성완료 처리할 수 있습니다.'
                    : '작성완료 후에도 작성수정으로 다시 열 수 있습니다.'
                }
              >
                작성완료
              </Button>
            )}

            {activeClaimId && activeClaimStatus === 'completed' && (
              <Button
                size="small"
                variant="outlined"
                startIcon={
                  statusChanging ? (
                    <CircularProgress size={14} color="inherit" />
                  ) : (
                    <EditRoundedIcon />
                  )
                }
                disabled={statusChanging || loading}
                onClick={handleReopenClaim}
              >
                작성수정
              </Button>
            )}
            {excel && <Button variant="outlined" onClick={() => sheet.win.close()}>닫기</Button>}
          </div>
        </header>
        <div className="pcr-toolbar">
          <IconButton size="small" aria-label="이전 회차" disabled={!older || busy || listLoading} onClick={() => handleLoadClaim(older.id)}><ChevronLeftRoundedIcon /></IconButton>
          <TextField
            label={activeClaimId ? '저장 회차' : '새 회차'}
            type="number"
            size="small"
            value={claimNo}
            onChange={(event) => {
              setClaimNo(Math.max(1, Number(event.target.value) || 1));
              setHasUnsavedChanges(true);
            }}
            disabled={busy || isClaimLocked}
            slotProps={{ htmlInput: { min: 1 } }}
            InputLabelProps={{ shrink: true }}
            sx={{ width: 84, flexShrink: 0 }}
          />

          <KoreanMonthSelect
            label="기준월"
            size="small"
            value={baseMonth}
            onChange={(event) => {
              setBaseMonth(event.target.value);
              setHasUnsavedChanges(true);
            }}
            disabled={busy || isClaimLocked}
            sx={{ width: 145, flexShrink: 0 }}
          />

          <TextField
            label="계약 버전"
            size="small"
            value={contractVersionLabel}
            onChange={(event) => {
              setContractVersionLabel(event.target.value);
              setHasUnsavedChanges(true);
            }}
            disabled={busy || isClaimLocked}
            InputLabelProps={{ shrink: true }}
            sx={{ width: 150, flexShrink: 0 }}
          />
          <IconButton size="small" aria-label="다음 회차" disabled={!newer || busy || listLoading} onClick={() => handleLoadClaim(newer.id)}><ChevronRightRoundedIcon /></IconButton>
          <div className="pcr-actions">
            <Button variant="outlined" startIcon={<AddRoundedIcon />} onClick={handleNewClaim} disabled={busy || listLoading}>새 회차</Button>
            <Button ref={historyToggle} variant="outlined" startIcon={<HistoryRoundedIcon />}
              aria-controls={historyOpen ? 'pcr-history' : undefined} aria-expanded={historyOpen}
              onClick={() => setHistoryOpen(open => !open)}>기성 회차 ({claims.length})</Button>
          </div>
        </div>
        <ClaimMetrics summary={summary} contract={contractTotal} current={currentTotal} cumulative={cumulativeTotal}
          rate={cumulativeRate} count={items.length} active={summaryView} onSelect={handleSummaryViewChange} />
        <div className={historyOpen ? 'pcr-body pcr-open' : 'pcr-body'}>
          <div className="pcr-main">
            {!excel && <ClaimComparison summary={summary} previous={older} hasItems={items.length > 0} />}
            <section className="pcr-box pcr-sheet">
              <div className="pcr-heading">
                <h2>{excel ? '기성 내역서' : detailed ? '기성 상세 내역' : '품목별 증감'}</h2>
                <span className="pcr-count">표시 {filteredItems.length.toLocaleString()} / 전체 {items.length.toLocaleString()}</span>
                {!detailed && compareWith && !comparison && (
                  priorDetail?.claim === compareWith && priorDetail.failed
                    ? <Button onClick={() => setPriorDetail(null)}>전회 조회 실패 · 다시 조회</Button>
                    : <span>전회 조회 중…</span>
                )}
                {!detailed && comparison?.unmatched > 0 && <span className="pcr-minus">전회 품목 {comparison.unmatched}건 비교 보류</span>}
                {!detailed && comparison?.removed.length > 0 && <span className="pcr-minus" title={comparison.removed.map(row => row.item_name + ' · ' + row.specification).join(', ')}>전회에만 기성이 있는 품목 {comparison.removed.length}건</span>}
              {blankSheet ? showSettings && startSheetButton : <Chip
                size="small"
                color={unmappedCount > 0 ? 'warning' : 'success'}
                variant="outlined"
                clickable={!isClaimLocked && unmappedCount > 0}
                onClick={!isClaimLocked && unmappedCount > 0 ? handleOpenUnmappedDialog : undefined}
                label={`공정 미연결 ${unmappedCount.toLocaleString()}`}
                sx={{ fontWeight: 800 }}
              />}
              {errorRowCount > 0 && (
                <Chip
                  size="small"
                  color="error"
                  label={`오류 ${errorRowCount.toLocaleString()}`}
                />
              )}
                {!excel && <div className="pcr-tabs">
                  <Button size="small" variant="contained" endIcon={<OpenInNewRoundedIcon />} onClick={openWorksheet}>엑셀 작성</Button>
                  {['compare', 'detail'].map(mode => (
                    <button type="button" key={mode} aria-pressed={view === mode}
                      onClick={() => { setView(mode); if (mainTableContainerRef.current) mainTableContainerRef.current.scrollLeft = 0; }}>
                      {mode === 'detail' ? '상세 내역' : '회차 비교'}
                    </button>
                  ))}
                </div>}
              </div>
              {!blankSheet && <div className="pcr-filters">
              <TextField
                size="small"
                placeholder="타입·품명·규격·공정 검색"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                sx={{ width: 192 }}
              />
              <TextField
                select
                size="small"
                label="구분"
                value={mainTypeFilter}
                onChange={(event) => setMainTypeFilter(event.target.value)}
                sx={{ width: 125 }}
              >
                <MenuItem value="전체">전체</MenuItem>
                {mainTypeOptions.map((type) => (
                  <MenuItem key={type.label} value={type.label}>
                    {type.label} ({type.count.toLocaleString()})
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="옵션"
                value={optionFilter}
                onChange={(event) => setOptionFilter(event.target.value)}
                sx={{ width: 90 }}
              >
                {['전체', '기본', '확장'].map((option) => (
                  <MenuItem key={option} value={option}>
                    {option}
                  </MenuItem>
                ))}
              </TextField>
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={onlyUnmapped}
                    onChange={(event) => setOnlyUnmapped(event.target.checked)}
                  />
                }
                label={
                  <Typography sx={{ fontSize: 12 }}>
                    공정 미연결만
                  </Typography>
                }
              />
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={applySameItem}
                    onChange={(event) => setApplySameItem(event.target.checked)}
                  />
                }
                label={
                  <Typography sx={{ fontSize: 12 }}>
                    동일 품명 함께 적용
                  </Typography>
                }
              />
                <div className="pcr-actions">
                  {selectedKeys.size > 0 && <>
                    <Button size="small" variant="outlined" disabled={busy || isClaimLocked} onClick={handleOpenBulkProcessPicker}>
                      선택 공정 연결 ({selectedKeys.size.toLocaleString()})
                    </Button>
                    <Button size="small" disabled={busy || isClaimLocked} onClick={handleClearSelectedProcesses}>공정 해제</Button>
                    <Button size="small" onClick={() => setSelectedKeys(new Set())}>선택 해제</Button>
                  </>}
                  {detailed && <Button size="small" onClick={handleResetColumnWidths}>열 너비 초기화</Button>}
                </div>
              </div>}
          {excel ? <ClaimWorksheet
            key={activeClaimId || 'draft'} items={items} visible={filteredItems} comparison={comparison}
            processLabel={getProcessDisplayLabel} projectName={projectName} month={baseMonth} claimNo={claimNo}
            locked={isClaimLocked || busy} grouped={applySameItem}
            onProcess={handleOpenRowProcessPicker} onSave={handleDraftSave} onError={setErrorMessage}
            onChange={next => { setItems(next); setHasUnsavedChanges(true); }}
          /> : (
          <TableContainer ref={mainTableContainerRef} onScroll={handleMainTableScroll}
            className="pcr-list" sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            {!detailed ? <ClaimChangeTable
              visible={visibleFilteredItems} top={mainTopSpacerHeight} bottom={mainBottomSpacerHeight}
              comparison={comparison} getKeys={getItemSourceKeys} selected={selectedKeys}
              onSelect={handleToggleSelectedKeys} all={allFilteredSelected} some={someFilteredSelected}
              toggleAll={handleToggleFilteredSelection} onProcess={handleOpenRowProcessPicker}
              processLabel={getProcessDisplayLabel} locked={isClaimLocked || busy}
              onEdit={handleEditQuantity} onError={setErrorMessage} empty={empty} rowHeight={MAIN_ROW_HEIGHT}
            /> : (
            <Table
              stickyHeader
              size="small"
              sx={{
                tableLayout: 'fixed',
                width: claimTableWidth,
                minWidth: claimTableWidth,
              }}
            >
              <colgroup>
                {visibleClaimTableColumns.map((column) => (
                  <col
                    key={column.key}
                    style={{ width: columnWidths[column.key] || column.width }}
                  />
                ))}
              </colgroup>
              <TableHead>
                <TableRow sx={{ height: GROUP_HEADER_HEIGHT }}>
                  {baseHeaderColumns.map((column) =>
                    renderClaimHeaderCell(column, {
                      rowSpan: 2,
                      top: 0,
                      zIndex: 23,
                    }),
                  )}

                  <TableCell
                    colSpan={contractHeaderColumns.length}
                    align="center"
                    sx={{
                      ...headerCellSx,
                      position: 'sticky',
                      top: 0,
                      zIndex: 22,
                      height: GROUP_HEADER_HEIGHT,
                      bgcolor: '#e2e8f0',
                      borderBottom: '1px solid #cbd5e1',
                      px: 0.4,
                      py: 0.2,
                    }}
                  >
                    <Box
                      sx={{
                        position: 'relative',
                        width: '100%',
                        minWidth: 0,
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Typography
                        sx={{
                          width: '100%',
                          pr: 2.8,
                          pl: 2.8,
                          textAlign: 'center',
                          fontSize: '0.7rem',
                          fontWeight: 900,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        계약내역
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => setContractDetailsOpen((previous) => !previous)}
                        aria-label={
                          contractDetailsOpen
                            ? '계약내역 상세 닫기'
                            : '계약내역 상세 열기'
                        }
                        title={
                          contractDetailsOpen
                            ? '재료비·노무비·경비 닫기'
                            : '재료비·노무비·경비 열기'
                        }
                        sx={{
                          position: 'absolute',
                          top: '50%',
                          right: 2,
                          transform: 'translateY(-50%)',
                          width: 20,
                          height: 20,
                          border: '1px solid #94a3b8',
                          borderRadius: 0.7,
                          bgcolor: '#f8fafc',
                          color: '#334155',
                          '&:hover': { bgcolor: '#f1f5f9' },
                        }}
                      >
                        <Box
                          component="span"
                          sx={{
                            fontSize: '0.95rem',
                            fontWeight: 900,
                            lineHeight: 1,
                          }}
                        >
                          {contractDetailsOpen ? '−' : '+'}
                        </Box>
                      </IconButton>
                    </Box>
                  </TableCell>

                  <TableCell
                    colSpan={currentHeaderColumns.length}
                    align="center"
                    sx={{
                      ...headerCellSx,
                      position: 'sticky',
                      top: 0,
                      zIndex: 22,
                      height: GROUP_HEADER_HEIGHT,
                      bgcolor: '#e2e8f0',
                      borderBottom: '1px solid #cbd5e1',
                      px: 0.4,
                      py: 0.2,
                    }}
                  >
                    <Box
                      sx={{
                        position: 'relative',
                        width: '100%',
                        minWidth: 0,
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Typography
                        sx={{
                          width: '100%',
                          pr: 2.8,
                          pl: 2.8,
                          textAlign: 'center',
                          fontSize: '0.7rem',
                          fontWeight: 900,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        금회청구
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => setCurrentDetailsOpen((previous) => !previous)}
                        aria-label={
                          currentDetailsOpen
                            ? '금회청구 상세 닫기'
                            : '금회청구 상세 열기'
                        }
                        title={
                          currentDetailsOpen
                            ? '재료비·노무비·경비 닫기'
                            : '재료비·노무비·경비 열기'
                        }
                        sx={{
                          position: 'absolute',
                          top: '50%',
                          right: 2,
                          transform: 'translateY(-50%)',
                          width: 20,
                          height: 20,
                          border: '1px solid #94a3b8',
                          borderRadius: 0.7,
                          bgcolor: '#f8fafc',
                          color: '#334155',
                          '&:hover': { bgcolor: '#f1f5f9' },
                        }}
                      >
                        <Box
                          component="span"
                          sx={{
                            fontSize: '0.95rem',
                            fontWeight: 900,
                            lineHeight: 1,
                          }}
                        >
                          {currentDetailsOpen ? '−' : '+'}
                        </Box>
                      </IconButton>
                    </Box>
                  </TableCell>

                  {endingHeaderColumns.map((column) =>
                    renderClaimHeaderCell(column, {
                      rowSpan: 2,
                      top: 0,
                      zIndex: 23,
                    }),
                  )}
                </TableRow>

                <TableRow sx={{ height: GROUP_HEADER_HEIGHT }}>
                  {contractHeaderColumns.map((column) =>
                    renderClaimHeaderCell(column, {
                      top: GROUP_HEADER_HEIGHT,
                      zIndex: 22,
                    }),
                  )}
                  {currentHeaderColumns.map((column) =>
                    renderClaimHeaderCell(column, {
                      top: GROUP_HEADER_HEIGHT,
                      zIndex: 22,
                    }),
                  )}
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredItems.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={visibleClaimTableColumns.length}
                      align="center"
                      sx={{ py: 6, color: '#94a3b8' }}
                    >
                      {items.length === 0
                        ? '상단의 기성 양식 다운로드로 표준양식을 받은 뒤 금회수량을 작성하여 업로드해주세요.'
                        : '현재 필터에 해당하는 품목이 없습니다.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  <>
                    {mainTopSpacerHeight > 0 && (
                      <TableRow aria-hidden="true" sx={{ height: mainTopSpacerHeight }}>
                        <TableCell colSpan={visibleClaimTableColumns.length} sx={{ p: 0, border: 0, height: mainTopSpacerHeight }} />
                      </TableRow>
                    )}
                    {visibleFilteredItems.map((item) => {
                    const hasError =
                      (item.validation_errors || []).length > 0;
                    const rowSourceKeys = getItemSourceKeys(item);
                    const rowSelectedCount = rowSourceKeys.reduce(
                      (count, sourceKey) => count + (selectedKeys.has(sourceKey) ? 1 : 0),
                      0,
                    );
                    const rowAllSelected =
                      rowSourceKeys.length > 0 && rowSelectedCount === rowSourceKeys.length;
                    const rowSomeSelected =
                      rowSelectedCount > 0 && rowSelectedCount < rowSourceKeys.length;
                    const processDisplayLabel = item.group_process_mixed
                      ? '공정 혼합'
                      : getProcessDisplayLabel(item.process_type);

                    return (
                      <TableRow
                        key={item.source_key}
                        hover
                        selected={rowSelectedCount > 0}
                        sx={{
                          height: MAIN_ROW_HEIGHT,
                          bgcolor: hasError
                            ? '#fff1f2'
                            : item.option_type === '확장'
                              ? '#fffdf5'
                              : '#ffffff',
                          '&.Mui-selected': {
                            bgcolor: '#e0f2fe',
                            '&:hover': { bgcolor: '#bae6fd' },
                          },
                        }}
                      >
                        <TableCell align="center" sx={{ ...bodyCellSx, p: 0.2 }}>
                          <Checkbox
                            size="small"
                            checked={rowAllSelected}
                            indeterminate={rowSomeSelected}
                            disabled={isClaimLocked}
                            onChange={(event) =>
                              handleToggleSelectedKeys(rowSourceKeys, event.target.checked)
                            }
                            inputProps={{
                              'aria-label': `${item.source_row_no} 선택`,
                            }}
                            sx={{ p: 0.4 }}
                          />
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, overflow: 'hidden' }}>
                          {item.source_row_no}
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, overflow: 'hidden' }}>
                          <Typography
                            noWrap
                            title={item.housing_type || item.classification}
                            sx={{ fontSize: 12, fontWeight: 800 }}
                          >
                            {item.housing_type || item.classification}
                          </Typography>
                          <Typography
                            noWrap
                            title={item.work_zone || '-'}
                            sx={{ color: '#64748b', fontSize: 12 }}
                          >
                            {item.work_zone || '-'}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, overflow: 'hidden', px: 0.35 }}>
                          <Chip
                            size="small"
                            label={item.option_type}
                            color={
                              item.option_type === '확장' ? 'warning' : 'default'
                            }
                            variant="outlined"
                            sx={{ height: 21, fontSize: '0.59rem' }}
                          />
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, overflow: 'hidden' }}>
                          <Typography
                            noWrap
                            title={item.item_name}
                            sx={{ fontSize: 12, fontWeight: 800 }}
                          >
                            {item.item_name}
                          </Typography>
                          {hasError && (
                            <Typography
                              noWrap
                              title={item.validation_errors.join(' · ')}
                              sx={{
                                mt: 0.2,
                                color: '#dc2626',
                                fontSize: '0.58rem',
                              }}
                            >
                              {item.validation_errors.join(' · ')}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, overflow: 'hidden' }}>
                          <Typography
                            noWrap
                            title={item.specification}
                            sx={{ fontSize: 12 }}
                          >
                            {item.specification || '-'}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, overflow: 'hidden' }}>
                          {item.unit}
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, p: 0.3, overflow: 'hidden' }}>
                          <Button
                            fullWidth
                            size="small"
                            variant={item.group_process_mixed || decodeProcessTypes(item.process_type).length > 0 ? 'outlined' : 'text'}
                            disabled={isClaimLocked}
                            onClick={() => handleOpenRowProcessPicker(item)}
                            title={processDisplayLabel}
                            sx={{
                              minWidth: 0,
                              height: 28,
                              px: 0.6,
                              justifyContent: 'flex-start',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontSize: '0.63rem',
                              color: item.group_process_mixed || decodeProcessTypes(item.process_type).length > 0 ? '#0f766e' : '#94a3b8',
                              borderColor: '#99f6e4',
                            }}
                          >
                            {processDisplayLabel}
                          </Button>
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                          {formatQuantity(item.contract_quantity)}
                        </TableCell>
                        {contractDetailsOpen && (
                          <>
                            <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                              {formatMoney(item.contract_material_amount)}
                            </TableCell>
                            <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                              {formatMoney(item.contract_labor_amount)}
                            </TableCell>
                            <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                              {formatMoney(item.contract_expense_amount)}
                            </TableCell>
                          </>
                        )}
                        <TableCell
                          sx={{
                            ...bodyCellSx,
                            ...numberCellSx,
                            fontWeight: 800,
                            bgcolor: '#eff6ff',
                          }}
                        >
                          {formatMoney(getItemTotal(item, 'contract'))}
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                          {formatQuantity(item.current_quantity)}
                        </TableCell>
                        {currentDetailsOpen && (
                          <>
                            <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                              {formatMoney(item.current_material_amount)}
                            </TableCell>
                            <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                              {formatMoney(item.current_labor_amount)}
                            </TableCell>
                            <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                              {formatMoney(item.current_expense_amount)}
                            </TableCell>
                          </>
                        )}
                        <TableCell
                          sx={{
                            ...bodyCellSx,
                            ...numberCellSx,
                            fontWeight: 800,
                            bgcolor: '#f0fdf4',
                          }}
                        >
                          {formatMoney(getItemTotal(item, 'current'))}
                        </TableCell>
                        <TableCell
                          sx={{
                            ...bodyCellSx,
                            ...numberCellSx,
                            fontWeight: 800,
                          }}
                        >
                          {formatMoney(getItemTotal(item, 'cumulative'))}
                        </TableCell>
                        <TableCell sx={{ ...bodyCellSx, ...numberCellSx }}>
                          {(toNumber(item.cumulative_rate) * 100).toFixed(2)}%
                        </TableCell>
                      </TableRow>
                    );
                    })}
                    {mainBottomSpacerHeight > 0 && (
                      <TableRow aria-hidden="true" sx={{ height: mainBottomSpacerHeight }}>
                        <TableCell colSpan={visibleClaimTableColumns.length} sx={{ p: 0, border: 0, height: mainBottomSpacerHeight }} />
                      </TableRow>
                    )}
                  </>
                )}
              </TableBody>
            </Table>
            )}
          </TableContainer>)}
              <footer className="pcr-foot">
                {blankSheet ? <span>{busy ? '기성 자료를 불러오는 중입니다.' : canStartSheet
                  ? '빈 양식 · 품목을 불러오거나 기성 양식을 업로드하면 금회 수량을 입력할 수 있습니다.'
                  : '빈 양식 · 기성 양식을 업로드하거나 저장된 회차를 열어 주세요.'}</span> :
                <span>{isClaimLocked ? '작성완료 · 조회 전용' : detailed ? '열 경계를 드래그하거나 두 번 눌러 너비를 조절할 수 있습니다.' : applySameItem ? '동일 품명 함께 적용을 해제하면 행별로 수량을 입력할 수 있습니다.' : excel ? `${claimQuantityColumn}열 금회 수량 · ${claimProcessColumn}열 공정 연결 · Ctrl+S 임시저장 · 수식은 계산값만 저장, 서식은 화면에만 적용` : '금회 수량 입력 · Enter로 다음 행 이동'}</span>}
                <b>금회 직접기성 {formatMoney(currentTotal)}원</b>
              </footer>
            </section>
          </div>
          {historyOpen && <ClaimHistory claims={claims} activeId={activeClaimId} latestNo={latestRegisteredClaimNo}
            live={hasUnsavedChanges ? { claimNo, currentTotal, cumulativeTotal, contractTotal } : null}
            getVersion={getClaimVersionLabel} busy={busy} listLoading={listLoading} onLoad={handleLoadClaim}
            onDelete={handleDeleteClaim} onRefresh={loadClaimList} onClose={closeHistory} />}
        </div>
      </section>

      <Dialog
        container={sheet?.root.ownerDocument.body}
        open={processPickerOpen}
        onClose={() => setProcessPickerOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle sx={{ pb: 0.8 }}>
          <Typography sx={{ fontSize: '1rem', fontWeight: 900 }}>
            {processPickerMode === 'bulk'
              ? `선택 행 공정 연결 (${selectedKeys.size.toLocaleString()}건)`
              : '공정 연결'}
          </Typography>
          {processPickerTarget && (
            <Typography noWrap sx={{ mt: 0.2, color: '#64748b', fontSize: '0.7rem' }}>
              {processPickerTarget.item_name} · {processPickerTarget.specification || '-'}
            </Typography>
          )}
        </DialogTitle>
        <DialogContent dividers sx={{ py: 1.2 }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 0.5,
            }}
          >
            {claimProcessOptions.map((process) => (
              <Button
                key={process}
                variant={processPickerValues.includes(process) ? 'contained' : 'outlined'}
                onClick={() => handleToggleProcessPickerValue(process)}
                sx={{
                  minHeight: 38,
                  justifyContent: 'flex-start',
                  fontSize: '0.72rem',
                  bgcolor: processPickerValues.includes(process) ? '#0f766e' : undefined,
                  '&:hover': processPickerValues.includes(process)
                    ? { bgcolor: '#115e59' }
                    : undefined,
                }}
              >
                <Checkbox
                  size="small"
                  checked={processPickerValues.includes(process)}
                  sx={{ p: 0, mr: 0.6, color: 'inherit', '&.Mui-checked': { color: 'inherit' } }}
                />
                {process}
              </Button>
            ))}
          </Box>
          <Typography sx={{ mt: 1, color: '#64748b', fontSize: 12 }}>
            경량벽체는 경량골조·경량석고를 묶고, 몰딩과 걸레받이는 1·2차를 각각 하나로 묶어 관리합니다. 단열과 합지는 동시에 선택할 수 있습니다.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2, py: 1.1 }}>
          <Button onClick={() => setProcessPickerValues([])}>전체 해제</Button>
          <Button onClick={() => setProcessPickerOpen(false)}>취소</Button>
          <Button
            variant="contained"
            onClick={handleApplyProcessPicker}
            sx={{ bgcolor: '#0f766e', '&:hover': { bgcolor: '#115e59' } }}
          >
            적용
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        container={sheet?.root.ownerDocument.body}
        open={unmappedDialogOpen}
        onClose={() => setUnmappedDialogOpen(false)}
        fullWidth
        maxWidth="lg"
        scroll="paper"
        sx={{
          '& .MuiDialog-paper': {
            width: '100%',
            height: 'calc(100vh - 48px)',
            minHeight: 'calc(100vh - 48px)',
            maxHeight: 'calc(100vh - 48px)',
            m: 3,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          },
        }}
      >
        <DialogTitle sx={{ pb: 1, flexShrink: 0 }}>
          <Typography sx={{ fontSize: '1rem', fontWeight: 900 }}>
            공정 미연결 품목 일괄 연결
          </Typography>
          <Typography sx={{ mt: 0.25, color: '#64748b', fontSize: '0.7rem' }}>
            타입을 먼저 고른 뒤 품명 또는 규격을 검색해 필요한 행을 한 번에 연결합니다.
          </Typography>
        </DialogTitle>
        <DialogContent
          dividers
          sx={{
            p: 1.5,
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <Box sx={{ mb: 1.1 }}>
            <Typography sx={{ mb: 0.55, color: '#475569', fontSize: '0.7rem', fontWeight: 900 }}>
              구분
            </Typography>
            <Stack direction="row" spacing={0.55} useFlexGap flexWrap="wrap">
              <Chip
                size="small"
                clickable
                color={unmappedTypeFilter === '전체' ? 'primary' : 'default'}
                variant={unmappedTypeFilter === '전체' ? 'filled' : 'outlined'}
                label={`전체 ${unmappedCount.toLocaleString()}`}
                onClick={() => handleChangeUnmappedTypeFilter('전체')}
              />
              {unmappedTypeOptions.map((type) => (
                <Chip
                  key={type.label}
                  size="small"
                  clickable
                  color={unmappedTypeFilter === type.label ? 'primary' : 'default'}
                  variant={unmappedTypeFilter === type.label ? 'filled' : 'outlined'}
                  label={`${type.label} ${type.count.toLocaleString()}`}
                  onClick={() => handleChangeUnmappedTypeFilter(type.label)}
                />
              ))}
            </Stack>
          </Box>

          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1}
            alignItems={{ xs: 'stretch', md: 'center' }}
          >
            <TextField
              autoFocus
              size="small"
              label="품명 또는 규격 검색"
              placeholder="예: 단열재붙이기"
              value={unmappedKeyword}
              onChange={(event) => setUnmappedKeyword(event.target.value)}
              sx={{ flex: 1, minWidth: 260 }}
            />
            <Chip
              size="small"
              color="warning"
              variant="outlined"
              label={`검색 ${unmappedDialogItems.length.toLocaleString()} / 전체 미연결 ${unmappedCount.toLocaleString()}`}
            />
            <Chip
              size="small"
              color="primary"
              label={`품목 선택 ${unmappedSelectedKeys.size.toLocaleString()}`}
            />
          </Stack>

          <Box
            sx={{
              mt: 1.2,
              p: 1,
              border: '1px solid #cbd5e1',
              borderRadius: 1,
              bgcolor: '#f8fafc',
            }}
          >
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={0.8}
              alignItems={{ xs: 'stretch', sm: 'center' }}
            >
              <Autocomplete
                multiple
                disableCloseOnSelect
                fullWidth
                size="small"
                options={claimProcessOptions}
                value={unmappedProcesses}
                onChange={(_event, nextValues) => {
                  setUnmappedProcesses(Array.from(new Set(nextValues)));
                }}
                isOptionEqualToValue={(option, value) => option === value}
                getOptionLabel={(option) => option}
                renderTags={(selected) => (
                  <Typography
                    noWrap
                    sx={{
                      maxWidth: '100%',
                      color: '#334155',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                    }}
                  >
                    {selected.join(PROCESS_SEPARATOR)}
                  </Typography>
                )}
                renderOption={(props, option, { selected }) => {
                  const { key, ...optionProps } = props;
                  return (
                    <li key={key} {...optionProps}>
                      <Checkbox
                        size="small"
                        checked={selected}
                        sx={{ p: 0.4, mr: 0.5 }}
                      />
                      <Typography sx={{ fontSize: '0.75rem' }}>{option}</Typography>
                    </li>
                  );
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="연결할 공정 · 복수 선택"
                    placeholder={unmappedProcesses.length === 0 ? '공정을 선택하세요' : ''}
                  />
                )}
                slotProps={{
                  paper: { sx: { mt: 0.5 } },
                  listbox: { sx: { '--list-cap': '280px' } },
                }}
                sx={{ flex: 1, minWidth: 0 }}
              />
              <Button
                size="small"
                variant="outlined"
                disabled={unmappedProcesses.length === 0}
                onClick={() => setUnmappedProcesses([])}
                sx={{ whiteSpace: 'nowrap' }}
              >
                공정 전체 해제
              </Button>
              <Chip
                size="small"
                color="success"
                variant="outlined"
                label={`공정 선택 ${unmappedProcesses.length.toLocaleString()}`}
              />
            </Stack>
            <Typography sx={{ mt: 0.7, color: '#64748b', fontSize: 12 }}>
              드롭다운에서 필요한 공정을 두 개 이상 선택한 뒤 선택 품목에 한 번에 적용합니다.
            </Typography>
          </Box>

          <TableContainer
            ref={unmappedTableContainerRef}
            onScroll={handleUnmappedTableScroll}
            component={Paper}
            variant="outlined"
            sx={{
              mt: 1.2,
              flex: 1,
              minHeight: 0,
              height: '100%',
              overflow: 'auto',
            }}
          >
            <Table stickyHeader size="small" sx={{ minWidth: 780 }}>
              <TableHead>
                <TableRow>
                  <TableCell align="center" sx={{ ...headerCellSx, width: 48 }}>
                    <Checkbox
                      size="small"
                      checked={allUnmappedDialogSelected}
                      indeterminate={someUnmappedDialogSelected}
                      disabled={unmappedDialogItems.length === 0}
                      onChange={(event) =>
                        handleToggleUnmappedDialogSelection(event.target.checked)
                      }
                      inputProps={{ 'aria-label': '검색된 미연결 품목 전체 선택' }}
                      sx={{ p: 0.4 }}
                    />
                  </TableCell>
                  <TableCell sx={{ ...headerCellSx, width: 58 }}>행</TableCell>
                  <TableCell sx={{ ...headerCellSx, width: 130 }}>
                    구분
                  </TableCell>
                  <TableCell sx={{ ...headerCellSx, minWidth: 210 }}>
                    품명
                  </TableCell>
                  <TableCell sx={{ ...headerCellSx, minWidth: 280 }}>
                    규격
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {unmappedDialogItems.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      align="center"
                      sx={{ py: 5, color: '#94a3b8' }}
                    >
                      {unmappedCount === 0
                        ? '모든 품목에 공정이 연결되어 있습니다.'
                        : '검색 조건에 해당하는 미연결 품목이 없습니다.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  <>
                    {unmappedTopSpacerHeight > 0 && (
                      <TableRow aria-hidden="true" sx={{ height: unmappedTopSpacerHeight }}>
                        <TableCell colSpan={5} sx={{ p: 0, border: 0, height: unmappedTopSpacerHeight }} />
                      </TableRow>
                    )}
                    {visibleUnmappedDialogItems.map((item) => (
                    <TableRow
                      key={item.source_key}
                      hover
                      selected={unmappedSelectedKeys.has(item.source_key)}
                      onClick={() => handleToggleUnmappedKey(item.source_key)}
                      sx={{ cursor: 'pointer', height: DIALOG_ROW_HEIGHT }}
                    >
                      <TableCell align="center" sx={{ ...bodyCellSx, p: 0.2 }}>
                        <Checkbox
                          size="small"
                          checked={unmappedSelectedKeys.has(item.source_key)}
                          onChange={() => handleToggleUnmappedKey(item.source_key)}
                          onClick={(event) => event.stopPropagation()}
                          sx={{ p: 0.4 }}
                        />
                      </TableCell>
                      <TableCell sx={bodyCellSx}>{item.source_row_no}</TableCell>
                      <TableCell sx={bodyCellSx}>
                        <Typography sx={{ fontSize: 12, fontWeight: 800 }}>
                          {item.housing_type || item.classification}
                        </Typography>
                        <Typography sx={{ color: '#64748b', fontSize: 12 }}>
                          {item.work_zone || '-'}
                        </Typography>
                      </TableCell>
                      <TableCell sx={bodyCellSx}>
                        <Typography sx={{ fontSize: 12, fontWeight: 800 }}>
                          {item.item_name}
                        </Typography>
                      </TableCell>
                      <TableCell sx={bodyCellSx}>
                        {item.specification || '-'}
                      </TableCell>
                    </TableRow>
                    ))}
                    {unmappedBottomSpacerHeight > 0 && (
                      <TableRow aria-hidden="true" sx={{ height: unmappedBottomSpacerHeight }}>
                        <TableCell colSpan={5} sx={{ p: 0, border: 0, height: unmappedBottomSpacerHeight }} />
                      </TableRow>
                    )}
                  </>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </DialogContent>
        <DialogActions sx={{ px: 2, py: 1.2, flexShrink: 0 }}>
          <Button onClick={() => setUnmappedDialogOpen(false)}>취소</Button>
          <Button
            variant="contained"
            disabled={unmappedSelectedKeys.size === 0 || unmappedProcesses.length === 0}
            onClick={handleApplyUnmappedProcess}
            sx={{ bgcolor: '#0f766e', '&:hover': { bgcolor: '#115e59' } }}
          >
            선택 품목에 적용
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
  if (!sheet) return editor;
  return <>
    <section className="pcr" aria-label="기성 내역서 작성">
      <header className="pcr-top"><h1>기성 내역서 작성</h1></header>
      <div className="pcr-box pcr-window-open">
        <strong>{projectName} · {baseMonth} · {claimNo}회차</strong>
        <span>별도 창에서 기성 내역서를 열었습니다.</span>
        <Button variant="contained" endIcon={<OpenInNewRoundedIcon />} onClick={openWorksheet}>작성 창으로 이동</Button>
      </div>
    </section>
    {createPortal(<CacheProvider value={sheet.cache}>{editor}</CacheProvider>, sheet.root)}
  </>;
}
