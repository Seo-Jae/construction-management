import JSZip from 'jszip';
import { LOCATION_STANDARDS, PROCESS_STANDARDS, canonicalStandard, classifyStatementRows } from '../config/laborStatementStandards.js';
import { claimAmount, parseClassification } from './progressClaimReview.js';
import { columnName, evaluateExpression, parseFormula, translateExpression, worksheetFunctionNames } from './workbookExpression.js';

const STANDARD_CLAIM_TEMPLATE_ID = 'CM_PROGRESS_CLAIM_TEMPLATE';
const STANDARD_CLAIM_TEMPLATE_VERSION = '2';
const STANDARD_CLAIM_SHEET_NAME = '기성입력양식';
const STANDARD_CLAIM_SYSTEM_SHEET_NAME = '_SYSTEM';
const STANDARD_CLAIM_DATA_START_ROW = 7;
const STANDARD_CLAIM_ITEM_KEY_COLUMN = 32; // AF
const STANDARD_CLAIM_NEW_CONTRACT_ROW_COUNT = 500;
const STANDARD_CLAIM_NEW_CONTRACT_DATA_START_ROW = 8;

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

export const readText = (row, columnNumber) => {
  const value = unwrapCellValue(row.getCell(columnNumber));
  return String(value ?? '').trim();
};

export const readNumber = (row, columnNumber) => {
  const value = unwrapCellValue(row.getCell(columnNumber));

  if (value === null || value === undefined || value === '') return 0;

  const numberValue = Number(
    typeof value === 'string'
      ? value.replace(/,/g, '').trim()
      : value,
  );

  return Number.isFinite(numberValue) ? numberValue : 0;
};

const headers = [
  'NO', '공사위치(L)', '공종(P)', '옵션', '품명', '규격', '단위',
  '계약수량', '재료비단가', '노무비단가', '경비단가', '재료비', '노무비', '경비', '합계',
  '수량', '재료비', '노무비', '경비', '합계',
  '금회수량', '재료비', '노무비', '경비', '합계',
  '수량', '재료비', '노무비', '경비', '합계', '누계율', 'SYSTEM_ITEM_KEY',
];

const codePair = /^(L\d{2}) \/ (P\d{2})(?: · (.+))?$/;
const knownCode = (list, key, value) => {
  const code = canonicalStandard(key, value);
  return list.find(item => item.code === code)?.code || '';
};

// P is our cost classification, independent of the site's construction progress links.
function splitClassification(classification, item) {
  const pair = codePair.exec(classification);
  if (pair) return pair.slice(1, 3);
  const location = knownCode(LOCATION_STANDARDS, 'location', classification)
    || (/^(?:세대|68A|68B|84A|84B|101)(?:$|[_\s(])/.test(classification) ? 'L01' : classification === '공용' ? 'L02' : '');
  const [suggestion] = classifyStatementRows([item]);
  return [location, suggestion.process || ''];
}

function readClassification(row, original) {
  const location = knownCode(LOCATION_STANDARDS, 'location', readText(row, 2));
  const process = knownCode(PROCESS_STANDARDS, 'process', readText(row, 3));
  // Retain the legacy type and zone when the suggested pair was left unchanged.
  if (original && original[1] === location && original[2] === process &&
      (location || !readText(row, 2)) && (process || !readText(row, 3))) return original[0];
  if (!location) throw Error(row.number + '행 B열 공사위치를 L01~L06에서 선택해 주세요.');
  if (!process) throw Error(row.number + '행 C열 공종을 P01~P20에서 선택해 주세요.');
  const prior = original?.[0] || '';
  const match = codePair.exec(prior);
  const legacy = match ? match[3] : prior;
  return location + ' / ' + process + (legacy ? ' · ' + legacy : '');
}

function codeList(items, title) {
  const codes = items.map(item => item.code);
  return {
    type: 'list', allowBlank: true, formulae: ['"' + codes.join(',') + '"'],
    showInputMessage: true, promptTitle: title + ' 기준표',
    prompt: items.map(({ code, label }) => code + '  ' + label).join('\n'),
    showErrorMessage: true, errorTitle: '코드 확인', error: '목록에서 ' + title + ' 코드를 선택해 주세요.',
  };
}

// ExcelJS emits literal line breaks in prompt attributes. XML readers normalize them to spaces.
export async function writeClaimTemplate(workbook) {
  const archive = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
  const path = 'xl/worksheets/sheet1.xml';
  const xml = await archive.file(path).async('string');
  archive.file(path, xml.replace(/ prompt="[^"]*"/g, attr => attr.replaceAll('\n', '&#10;')));
  return archive.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export const parseStandardClaimWorkbook = (workbook, { reviewChanges = false } = {}) => {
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

  const split = metadata.template_version === STANDARD_CLAIM_TEMPLATE_VERSION;
  if (!split && metadata.template_version !== '1') {
    throw new Error(
      `지원하지 않는 기성양식 버전입니다. 현재 지원 버전: ${STANDARD_CLAIM_TEMPLATE_VERSION}`,
    );
  }

  const worksheet = workbook.getWorksheet(STANDARD_CLAIM_SHEET_NAME);
  if (!worksheet) {
    throw new Error(`"${STANDARD_CLAIM_SHEET_NAME}" 시트를 찾지 못했습니다.`);
  }

  const shift = split ? 1 : 0;
  if (split && headers.some((label, index) => readText(worksheet.getRow(6), index + 1) !== label)) {
    throw Error('기성 양식의 열이 변경됐습니다. 새 양식의 열 순서를 확인해 주세요.');
  }
  const originals = new Map();
  if (split) systemSheet.eachRow(row => {
    if (readText(row, 4)) originals.set(readText(row, 4), [5, 6, 7].map(col => readText(row, col)));
  });
  const parsedItems = [];
  const keys = new Set();

  for (
    let rowNumber = STANDARD_CLAIM_DATA_START_ROW;
    rowNumber <= worksheet.rowCount;
    rowNumber += 1
  ) {
    const row = worksheet.getRow(rowNumber);
    const itemLabel = readText(row, 4 + shift);

    if (!itemLabel) {
      if (split && metadata.template_mode === 'new_contract' && rowNumber >= STANDARD_CLAIM_NEW_CONTRACT_DATA_START_ROW
          && ([2, 3, 6, 7].some(col => readText(row, col)) || [8, 9, 10, 11, 21].some(col => readNumber(row, col)))) {
        throw Error(rowNumber + '행 E열 품명이 비어 있습니다.');
      }
      continue;
    }

    const hiddenSourceKey = String(
      unwrapCellValue(row.getCell(split ? STANDARD_CLAIM_ITEM_KEY_COLUMN : 31)) ?? '',
    ).trim();

    const sourceKey =
      hiddenSourceKey ||
      `template:${metadata.project_name || 'project'}:${metadata.contract_version || 'contract'}:${rowNumber}`;

    if (split && metadata.template_mode === 'new_contract' && rowNumber < STANDARD_CLAIM_NEW_CONTRACT_DATA_START_ROW)
      throw Error('7행은 입력 예시입니다. 품목은 8행부터 입력해 주세요.');
    if (split && metadata.template_mode === 'claim_only' && !originals.has(hiddenSourceKey) && !(reviewChanges && !hiddenSourceKey))
      throw Error(rowNumber + '행의 기존 계약 품목을 확인할 수 없습니다. 양식을 다시 내려받아 주세요.');
    if (split && keys.has(sourceKey)) throw Error(rowNumber + '행의 품목 식별값이 중복되었습니다. 입력값만 붙여넣어 주세요.');
    keys.add(sourceKey);

    const classificationInput = split
      ? readClassification(row, originals.get(hiddenSourceKey))
      : readText(row, 2);
    const rawClassification =
      classificationInput || '미분류';
    const specification = readText(row, 5 + shift);
    const unit = readText(row, 6 + shift);
    const optionType =
      readText(row, 3 + shift) || (itemLabel.includes('<확장>') ? '확장' : '기본');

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

    const contractQuantity = readNumber(row, 7 + shift);
    const materialUnitPrice = readNumber(row, 8 + shift);
    const laborUnitPrice = readNumber(row, 9 + shift);
    const expenseUnitPrice = readNumber(row, 10 + shift);

    // 표준양식은 엑셀 수식 결과값에 의존하지 않고 시스템에서 다시 계산합니다.
    const exactContract = split && metadata.template_mode === 'claim_only' && originals.has(hiddenSourceKey);
    const contractMaterialAmount = exactContract ? readNumber(row, 12) : contractQuantity * materialUnitPrice;
    const contractLaborAmount = exactContract ? readNumber(row, 13) : contractQuantity * laborUnitPrice;
    const contractExpenseAmount = exactContract ? readNumber(row, 14) : contractQuantity * expenseUnitPrice;
    const previousQuantity = readNumber(row, 15 + shift);
    const previousMaterialAmount = readNumber(row, 16 + shift);
    const previousLaborAmount = readNumber(row, 17 + shift);
    const previousExpenseAmount = readNumber(row, 18 + shift);
    const currentQuantity = readNumber(row, 20 + shift);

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
    if (!split && !classificationInput) {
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
      classification: split ? rawClassification : normalizedClassification,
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

  if (!reviewChanges && split && metadata.template_mode === 'claim_only' && keys.size !== originals.size) {
    throw Error('기존 계약 품목이 누락됐습니다. 삭제한 행이나 비어 있는 품명을 확인해 주세요.');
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

// The editor starts at O6, the standard workbook at U7. A saved formula binds
// each referenced row to an item key, even when entered in a filtered view.
const templateColumns = {
  A: 'E', B: 'F', C: 'G', D: 'H', E: 'I', F: 'L', G: 'J', H: 'M', I: 'K', J: 'N',
  L: 'O', M: 'P', N: 'T', O: 'U', P: 'Y', Q: 'Z', R: 'AD', U: 'AE',
};

function prepareExpression(node) {
  if (node.fn && !worksheetFunctionNames.includes(node.fn)) {
    throw Error('내보낼 수 없는 수식 함수입니다. ' + node.fn);
  }
  // ROW/COLUMN refer to positions in the editor, not the shifted Excel layout.
  if (['ROW', 'COLUMN'].includes(node.fn) && (node.args[0]?.ref || node.args[0]?.range)) {
    return { value: evaluateExpression(node) };
  }
  return node.args ? { ...node, args: node.args.map(prepareExpression) } : node;
}

function quantityTranslator(rows, systemSheet) {
  const positions = new Map(rows.map((item, i) => [item.source_key, STANDARD_CLAIM_DATA_START_ROW + i]));
  if (positions.size !== rows.length || rows.some(item => !item.source_key)) {
    throw Error('기성 품목 식별값이 비어 있거나 중복되었습니다.');
  }
  let nextMirrorRow = 1;
  return ({ text, bindings }) => {
    function target(ref, prefix = '') {
      const parts = /^(\$?)([A-V])(\$?)(\d+)$/i.exec(ref);
      const r = parts && positions.get(bindings[parts[4]]);
      if (!r) throw Error('기성 수식에서 참조한 품목을 찾을 수 없습니다. ' + ref);
      const [, ac, col, ar] = parts;
      const key = col.toUpperCase();
      const at = letter => prefix + ac + letter + ar + r;
      if (key === 'K') return '(' + ['I', 'J', 'K'].map(at).join('+') + ')';
      if (key === 'S') return '(' + at('H') + '-' + at('Z') + ')';
      if (key === 'T') return '(' + at('O') + '-' + at('AD') + ')';
      if (key === 'V') {
        const label = rows[r - STANDARD_CLAIM_DATA_START_ROW].process_type || '미연결';
        return '"' + label.replaceAll('"', '""') + '"';
      }
      return at(templateColumns[key]);
    }
    const expression = prepareExpression(parseFormula(text));
    let translated = translateExpression(expression, ref => target(ref));
    // Non-adjacent columns and filtered ranges need a contiguous range for
    // Excel's SUMIF/COUNTIF and versions without HSTACK/VSTACK.
    if (/_xlfn\.[HV]STACK\(/.test(translated)) {
      const used = Object.keys(bindings).map(Number);
      const offset = nextMirrorRow - Math.min(...used);
      nextMirrorRow = offset + Math.max(...used) + 1;
      if (nextMirrorRow > 1048577) throw Error('기성 수식의 참조 범위가 너무 큽니다.');
      translated = translateExpression(expression, ref => {
        const [, ac, col, ar, row] = /^(\$?)([A-V])(\$?)(\d+)$/.exec(ref.toUpperCase());
        const letter = columnName(7 + col.charCodeAt(0) - 65);
        const n = offset + Number(row);
        systemSheet.getCell(letter + n).value = { formula: target(ref, "'" + STANDARD_CLAIM_SHEET_NAME + "'!") };
        return "'" + STANDARD_CLAIM_SYSTEM_SHEET_NAME + "'!" + ac + letter + ar + n;
      });
    }
    const formula = 'ROUND(' + translated + ',4)';
    if (formula.length > 8192) throw Error('금회 수량 수식이 엑셀의 길이 제한을 초과합니다.');
    return formula;
  };
}

// Preserve previously approved adjustments, but keep the ordinary calculation
// live when the recipient edits the quantity in Excel.
function setRoundValues(row, item, translate) {
  const r = row.number;
  const qty = Number(item.current_quantity);
  const prior = Number(item.previous_quantity);
  if (!Number.isFinite(qty) || !Number.isFinite(prior)) throw Error(r + '행의 기성 수량을 확인해 주세요.');
  const current = claimAmount(item, 'current');
  const previous = claimAmount(item, 'previous');
  const contract = claimAmount(item, 'contract');
  const cumulative = claimAmount(item, 'cumulative');
  function cached(col, result, standard = result, condition = '') {
    if (!Number.isFinite(result)) throw Error(r + '행 ' + col + '열의 기성 값을 확인해 주세요.');
    const cell = row.getCell(col);
    let formula = cell.formula;
    if (condition && Math.abs(result - standard) > 1e-8) {
      formula = 'IF(' + condition + ',' + result + ',' + formula + ')';
    }
    cell.value = { formula, result };
  }
  row.getCell('P').value = prior;
  row.getCell('U').value = item.quantity_formula
    ? { formula: translate(item.quantity_formula), result: qty } : qty;
  cached('O', contract);
  cached('T', previous);
  cached('Y', current);
  cached('Z', Number(item.cumulative_quantity), prior + qty, 'AND(P' + r + '=' + prior + ',U' + r + '=' + qty + ')');
  cached('AD', cumulative);
  cached('AE', contract ? cumulative / contract : 0);
  for (const [cost, price, prev, now, total] of [
    ['material', 'I', 'Q', 'V', 'AA'], ['labor', 'J', 'R', 'W', 'AB'], ['expense', 'K', 'S', 'X', 'AC'],
  ]) {
    const before = Number(item['previous_' + cost + '_amount']);
    if (!Number.isFinite(before)) throw Error(r + '행의 전회 누계 금액을 확인해 주세요.');
    const amount = Number(item['current_' + cost + '_amount']);
    const unit = Number(item[cost + '_unit_price']);
    row.getCell(prev).value = before;
    cached(now, amount, qty * unit, 'AND(U' + r + '=' + qty + ',' + price + r + '=' + unit + ')');
    cached(total, Number(item['cumulative_' + cost + '_amount']), before + amount,
      'AND(' + prev + r + '=' + before + ',' + now + r + '=' + amount + ')');
  }
}

export function populateClaimTemplate(workbook, { projectName, claimNo, baseMonth, contractVersionLabel,
  contractRows, previousBySourceKey = new Map(), includeCurrent = false }) {
  const isNewContractTemplate = contractRows.length === 0;
  workbook.creator = 'Construction Management';
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;
  workbook.calcProperties.forceFullCalc = true;

  const worksheet = workbook.addWorksheet(STANDARD_CLAIM_SHEET_NAME, {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 6, topLeftCell: 'D7' }],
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

  worksheet.mergeCells('A1:AE1');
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
  worksheet.mergeCells('B3:C3');
  worksheet.getCell('B3').value = 'B·C열 선택 시 기준표 표시';
  worksheet.mergeCells('D3:O3');
  worksheet.getCell('D3').value =
    isNewContractTemplate
      ? '8행부터 B~K열에 품목과 계약내역을, U열에 금회수량을 입력하세요. 금회 금액은 자동 계산됩니다.'
      : 'U열에 금회수량을 입력하세요. 기존 구분과 공정 연결은 유지됩니다.';
  worksheet.getCell('B3').fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFFF2CC' },
  };

  [
    ['A5:G5', '품목정보'],
    ['H5:O5', '계약내역'],
    ['P5:T5', '전회누계'],
    ['U5:Y5', '금회기성'],
    ['Z5:AE5', '누계기성'],
  ].forEach(([range, label]) => {
    worksheet.mergeCells(range);
    worksheet.getCell(range.split(':')[0]).value = label;
  });

  worksheet.getRow(6).values = headers;

  const borderStyle = {
    top: { style: 'thin', color: { argb: 'FFD9E1F2' } },
    left: { style: 'thin', color: { argb: 'FFD9E1F2' } },
    bottom: { style: 'thin', color: { argb: 'FFD9E1F2' } },
    right: { style: 'thin', color: { argb: 'FFD9E1F2' } },
  };

  for (let column = 1; column < STANDARD_CLAIM_ITEM_KEY_COLUMN; column += 1) {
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

  for (let column = 1; column < STANDARD_CLAIM_ITEM_KEY_COLUMN; column += 1) {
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

  const moneyWidth = 16, quantityWidth = 13;
  const progressWidths = [quantityWidth, moneyWidth, moneyWidth, moneyWidth, moneyWidth];
  const widths = [12, 18, 16, 10, 28, 36, 9, quantityWidth, ...Array(7).fill(moneyWidth),
    ...progressWidths, ...progressWidths, ...progressWidths, 12];
  widths.forEach((width, i) => { worksheet.getColumn(i + 1).width = width; });
  worksheet.getColumn(STANDARD_CLAIM_ITEM_KEY_COLUMN).hidden = true;
  worksheet.getRow(6).height = 24;
  worksheet.getRow(3).height = 22;
  worksheet.getCell('B3').alignment = { vertical: 'middle', wrapText: true };
  worksheet.getCell('D3').style = worksheet.getCell('B3').style;
  const orderedContractRows = [...contractRows].sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
  function writeRow(r, values, sourceKey) {
    const row = worksheet.getRow(r);
    row.height = 19.5;
    const prior = isNewContractTemplate ? null : previousBySourceKey.get(sourceKey);
    row.values = [
      ...values,
      { formula: `SUM(L${r}:N${r})` },
      ...['quantity', 'material_amount', 'labor_amount', 'expense_amount']
        .map(key => Number(prior?.['cumulative_' + key] || 0)),
      { formula: `SUM(Q${r}:S${r})` },
      0,
      ...['I', 'J', 'K'].map(col => ({ formula: `U${r}*${col}${r}` })),
      { formula: `SUM(V${r}:X${r})` },
      ...['P', 'Q', 'R', 'S'].map((col, i) => ({ formula: `${col}${r}+${'UVWX'[i]}${r}` })),
      { formula: `SUM(AA${r}:AC${r})` },
      { formula: `IF(O${r}=0,0,AD${r}/O${r})` },
      sourceKey,
    ];
    for (let col = 1; col < STANDARD_CLAIM_ITEM_KEY_COLUMN; col++) {
      const cell = row.getCell(col);
      cell.font = { name: '맑은 고딕', size: 9 };
      cell.alignment = { vertical: 'middle', ...(col <= 4 && { horizontal: 'center' }), shrinkToFit: true };
      cell.border = borderStyle;
      if (col >= 8) cell.numFmt = col === 31 ? '0.00%' : '#,##0;(#,##0);"-"';
      if (isNewContractTemplate && col >= 2 && col <= 11) cell.fill = worksheet.getCell('B3').fill;
    }
    row.getCell(2).dataValidation = codeList(LOCATION_STANDARDS, '공사위치');
    row.getCell(3).dataValidation = codeList(PROCESS_STANDARDS, '공종');
    row.getCell(4).dataValidation = { type: 'list', allowBlank: true, formulae: ['"기본,확장"'] };
    for (const col of [8, 9, 10, 11, 21]) row.getCell(col).dataValidation = {
      type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], allowBlank: true,
      showErrorMessage: true, errorTitle: '입력값 확인', error: '0 이상의 숫자를 입력해 주세요.',
    };
  }

  if (isNewContractTemplate) {
    const example = worksheet.getRow(STANDARD_CLAIM_DATA_START_ROW);
    example.values = ['예시', 'L01', 'P05'];
    example.font = { name: '맑은 고딕', size: 9, italic: true, color: { argb: 'FF64748B' } };
    example.alignment = { horizontal: 'center' };
    for (let index = 0; index < STANDARD_CLAIM_NEW_CONTRACT_ROW_COUNT; index++) {
      const r = STANDARD_CLAIM_NEW_CONTRACT_DATA_START_ROW + index;
      const key = `new-contract:${encodeURIComponent(projectName)}:${encodeURIComponent(contractVersionLabel.trim())}:${String(index + 1).padStart(4, '0')}`;
      writeRow(r, [index + 1, '', '', '기본', '', '', '', 0, 0, 0, 0,
        ...['I', 'J', 'K'].map(col => ({ formula: `H${r}*${col}${r}` }))], key);
    }
  } else {
    const translate = includeCurrent && quantityTranslator(orderedContractRows, systemSheet);
    orderedContractRows.forEach((contractRow, index) => {
      const r = STANDARD_CLAIM_DATA_START_ROW + index;
      const sourceKey = String(contractRow.source_key || '').trim();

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

      const [location, process] = splitClassification(classification, { item_name: itemName, specification, unit });
      systemSheet.getRow(index + 1).getCell(4).value = sourceKey;
      systemSheet.getRow(index + 1).getCell(5).value = classification;
      systemSheet.getRow(index + 1).getCell(6).value = location;
      systemSheet.getRow(index + 1).getCell(7).value = process;
      writeRow(r, [index + 1, location, process, optionType, itemName, specification, unit,
        contractQuantity, materialUnitPrice, laborUnitPrice, expenseUnitPrice,
        contractMaterialAmount, contractLaborAmount, contractExpenseAmount], sourceKey);
      if (includeCurrent) setRoundValues(worksheet.getRow(r), contractRow, translate);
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
    // The standard upload sheet breaks current costs out across U:Y.
    const edge = { style: 'medium', color: { argb: 'FFE02121' } };
    const currentFill = worksheet.getCell('B3').fill;
    for (let r = 5; r <= lastRow; r++) {
      for (let col = 21; col <= 25; col++) {
        const cell = worksheet.getRow(r).getCell(col);
        if (r >= STANDARD_CLAIM_DATA_START_ROW) cell.fill = currentFill;
        if (r > 5 && r < lastRow && col !== 21 && col !== 25) continue;
        // Merged heading cells share a style in ExcelJS. Give each edge its own copy.
        cell.style = { ...cell.style, border: {
          ...cell.border,
          ...(r === 5 && { top: edge }),
          ...(r === lastRow && { bottom: edge }),
          ...(col === 21 && { left: edge }),
          ...(col === 25 && { right: edge }),
        } };
      }
    }
    worksheet.autoFilter = {
      from: { row: 6, column: 1 },
      to: { row: lastRow, column: STANDARD_CLAIM_ITEM_KEY_COLUMN },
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

}
