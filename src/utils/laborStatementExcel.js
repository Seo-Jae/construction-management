import { prepareStatementTemplate } from './laborStatementTemplate.js';
import { STANDARD_FIELDS, canonicalStandard, standardIssues, LOCATION_STANDARDS, PROCESS_STANDARDS, PROCESS_STANDARD_VERSION, PROCESS_ITEM_GUIDE, COMPOSITE_PROCESS_GUIDE, upgradeStatementProcessRow } from '../config/laborStatementStandards.js';
import ExcelJS from 'exceljs';

export const SHEET = '계약·실행내역';
export const MARKER = 'WOOKLIM_LABOR_STATEMENT_V1';
export const ITEMS_MARKER = 'WOOKLIM_LABOR_ITEMS_V2';
export const MAX_ROWS = 5000;
export const COLUMNS = [
  ['location', '공사위치'], ['composition', '공종구성'], ['process', '공종'],
  ['process_a', '복합공종 A'], ['process_b', '복합공종 B'], ['process_c', '복합공종 C'],
  ['item_name', '품명'], ['specification', '규격'], ['unit', '단위'],
  ['contract_quantity', '계약 수량'], ['contract_material', '계약 재료비 단가'],
  ['contract_labor', '계약 노무비 단가'], ['contract_expense', '계약 경비 단가'],
  ['contract_amount', '계약 금액'], ['execution_quantity', '실행 수량'],
  ['execution_material', '실행 재료비 단가'], ['execution_labor', '실행 노무비 단가'],
  ['execution_expense', '실행 경비 단가'], ['execution_amount', '실행 금액'], ['note', '비고'],
];
export const NUMBER_KEYS = COLUMNS.filter(([key]) => /^(contract|execution)_/.test(key) && !key.endsWith('_amount')).map(([key]) => key);
const INPUT_COLUMNS = COLUMNS.map(([key], i) => ({ key, col: i + 1 })).filter(({key}) => !key.endsWith('_amount'));
const blank = value => value == null || value === '';
function textCell(value) {
  if (value && typeof value === 'object') {
    if (value.richText) return value.richText.map(part => part.text).join('').trim();
    throw new Error('수식·오류·날짜 대신 값으로 붙여넣어 주세요.');
  }
  return String(value ?? '').trim();
}
function numberCell(value) {
  if (blank(value) || (typeof value === 'string' && value.trim() === '')) return '';
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('수식 대신 숫자 값으로 붙여넣어 주세요.');
  const raw = String(value).trim();
  if (typeof value === 'string' && !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)) throw new Error('0 이상의 숫자를 입력해 주세요.');
  const n = Number(raw.replaceAll(',', ''));
  if (!Number.isFinite(n) || n < 0 || n > 1e12) throw new Error('0 이상, 허용 범위 이내의 숫자를 입력해 주세요.');
  // Excel stores calculated prices at full precision, including binary floating-point tails.
  // Normalize decimal digits before BigInt amount calculation and numeric(…,4) storage.
  if (n < 0.0001) return n >= 0.00005 ? 0.0001 : 0;
  const [whole, fraction = ''] = (typeof value === 'number' ? String(n) : raw.replaceAll(',', '')).split('.');
  const scaled = BigInt(whole) * 10000n + BigInt(fraction.slice(0,4).padEnd(4,'0')) + (Number(fraction[4] || 0) >= 5 ? 1n : 0n);
  return Number(scaled) / 10000;
}
// 소수점 4자리까지의 값을 정수로 변환해 원 단위 반올림 오차를 방지합니다.
export function amountFor(row, prefix) {
  const scaled = key => {
    const [whole, fraction = ''] = String(numberCell(row[key]) || 0).split('.');
    return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
  };
  const product = scaled(prefix + '_quantity') * (scaled(prefix + '_material') + scaled(prefix + '_labor') + scaled(prefix + '_expense'));
  const won = (product + 50000000n) / 100000000n;
  if (won > 900000000000000n) throw new Error('금액이 허용 범위를 초과했습니다.');
  return Number(won);
}
export function totalsFor(rows) {
  return rows.reduce((total, row) => {
    total.contract += row.contract_amount;
    total.execution += row.execution_amount;
    if (!Number.isSafeInteger(total.contract) || !Number.isSafeInteger(total.execution)) throw new Error('합계 금액이 허용 범위를 초과했습니다.');
    return total;
  }, { contract: 0, execution: 0 });
}
export function statementAmountFormula(row, prefix) {
  const [quantity, firstRate, lastRate] = prefix === 'contract' ? ['J','K','M'] : ['O','P','R'];
  const inputs = quantity+row+':'+lastRate+row;
  return 'IF(COUNT('+inputs+')=0,"",ROUND('+quantity+row+'*SUM('+firstRate+row+':'+lastRate+row+'),0))';
}
export async function createStatementWorkbook(projectName, rows = []) {
  const workbook = new ExcelJS.Workbook();
  const help = workbook.addWorksheet('작성안내');
  [
    ['노임관리 계약·실행내역 업로드 양식'],
    ['현장', projectName],
    ['작성 순서', '계약·실행내역 시트의 4행부터 작성 → 저장 → 업로드 → 검토 → 시스템 적용'],
    ['기준', 'C.계약,실행,집행 시트의 공사위치·공종·계약 및 실행 구조를 사용합니다.'],
    ['공종', '단독은 공종 1개, 복합은 서로 다른 공종 2~3개를 지정합니다. '+COMPOSITE_PROCESS_GUIDE],
    ['내역 분류',PROCESS_ITEM_GUIDE],
    ['숫자', '수량·단가는 공란 또는 0 허용. 계약 없이 실행만 작성 가능. 소수점 4자리로 반올림. 수식은 값으로 붙여넣기.'],
    ['금액', '계약·실행 금액은 수량 × (재료비+노무비+경비), 원 단위 반올림. 업로드 시 재계산.'],
    ['주의', '1~3행과 시트명은 변경하지 마세요. 다른 현장 양식은 업로드할 수 없습니다.'],
    ['중복', '같은 품목도 여러 행으로 작성할 수 있습니다. 각 행의 수량·단가와 순서를 유지합니다.'],
    ['적용', '전체 내역을 새 버전으로 저장합니다. 이전 버전은 보존하며 기존 노임 자료를 삭제하지 않습니다.'],
    ['범위', '최대 5,000개 품목. 집행·기성·근로자 정보는 이번 양식에 포함하지 않습니다.'],
  ].forEach(row => help.addRow(row));
  help.getColumn(1).width = 20; help.getColumn(2).width = 110;
  help.eachRow(row => { row.height = 32; row.alignment = { vertical: 'middle', wrapText: true }; });
  const standards = workbook.addWorksheet('당사 기준표');
  standards.addRow(['공사위치 코드', '공사위치', '', '공종코드', '공종명', '', '공종구성', '집계 기준']);
  for (let i = 0; i < PROCESS_STANDARDS.length; i++) standards.addRow([LOCATION_STANDARDS[i]?.code || '', LOCATION_STANDARDS[i]?.label || '', '', PROCESS_STANDARDS[i].code, PROCESS_STANDARDS[i].label, '', ['단독','복합'][i] || '', [PROCESS_ITEM_GUIDE,COMPOSITE_PROCESS_GUIDE][i]||'']);
  [1,2,4,5,7].forEach(c => { standards.getColumn(c).width = c === 5 ? 26 : 20; });
  standards.getColumn(8).width=64;
  standards.getColumn(8).alignment={vertical:'middle',wrapText:true};
  for(const row of [2,3])standards.getRow(row).height=28;
  workbook.definedNames.add("'당사 기준표'!$A$2:$A$7", 'LaborLocations');
  workbook.definedNames.add("'당사 기준표'!$D$2:$D$21", 'LaborProcesses');
  const sheet = workbook.addWorksheet(SHEET, { views: [{ state: 'frozen', xSplit: 9, ySplit: 3 }] });
  sheet.getCell('A1').value = MARKER;
  sheet.getCell('B1').value = projectName;
  sheet.getCell('A2').value = '4행부터 작성하세요. 금액 열은 자동 계산됩니다.';
  sheet.mergeCells('A2:T2');
  sheet.getRow(3).values = COLUMNS.map(([, label]) => label);
  sheet.autoFilter = 'A3:T3';
  COLUMNS.forEach(([key], i) => {
    sheet.getColumn(i + 1).width = key === 'specification' ? 38 : key === 'item_name' ? 26 : 18;
  });
  const count = Math.max(rows.length, 100);
  for (let i = 0; i < count; i++) {
    const n = i + 4;
    const row = rows[i];
    if (row) COLUMNS.forEach(([key], c) => { sheet.getCell(n, c + 1).value = row[key] ?? ''; });
    sheet.getCell(n, 14).value = { formula: statementAmountFormula(n,'contract') };
    sheet.getCell(n, 19).value = { formula: statementAmountFormula(n,'execution') };
    for (const c of [1,3,4,5,6]) sheet.getCell(n,c).dataValidation = { type: 'list', allowBlank: true, formulae: [c === 1 ? 'LaborLocations' : 'LaborProcesses'], showErrorMessage: true, errorStyle: 'stop', errorTitle: '당사 기준표', error: '기준 목록의 코드만 입력할 수 있습니다.' };
    sheet.getCell(n, 2).dataValidation = { type: 'list', allowBlank: true, formulae: ['"단독,복합"'], showErrorMessage: true, error: '단독 또는 복합을 선택하세요.' };
    for (let c = 10; c <= 19; c++) {
      sheet.getCell(n, c).numFmt = [14, 19].includes(c) ? '#,##0' : '#,##0.####';
      if ([14, 19].includes(c)) sheet.getCell(n, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EDF2' } };
    }
  }
  sheet.getRow(3).height = 36;
  sheet.getRow(3).eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF24466B' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  return workbook;
}
export async function readStatementWorkbook(buffer, projectName, { forEditor = false, onWorkbookLoaded } = {}) {
  const workbook = new ExcelJS.Workbook();
  // Popup File.arrayBuffer() belongs to another window; JSZip uses instanceof.
  const data = ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new Uint8Array(buffer);
  // ExcelJS expands every validation range into individual addresses. Import validates values itself.
  await workbook.xlsx.load(data, { ignoreNodes: ['dataValidations', 'conditionalFormatting', 'extLst'] });
  onWorkbookLoaded?.();
  const sheet = workbook.getWorksheet(SHEET);
  if (!sheet || ![MARKER,ITEMS_MARKER].includes(sheet.getCell('A1').value)) throw new Error('시스템에서 배포한 계약·실행내역 양식을 사용해 주세요.');
  if (sheet.getCell('B1').value !== projectName) throw new Error('현재 선택한 현장과 엑셀 양식의 현장이 다릅니다.');
  const itemsOnly=sheet.getCell('A1').value===ITEMS_MARKER;
  const currentStandard=itemsOnly||canonicalStandard('process',workbook.getWorksheet('당사 기준표')?.getCell('E5').value)==='P04';
  const oldHeaders=COLUMNS.every(([,label],i)=>sheet.getCell(3,i+1).value===label);
  const top=['공사위치','공종구성','공종','복합공정','복합공정','복합공정','품명','규격','단위','계약 수량','계약 단가','계약 단가','계약 단가','계약 금액','실행 수량','실행 단가','실행 단가','실행 단가','실행 금액','비고'];
  const bottom=['공사위치','공종구성','공종','A','B','C','품명','규격','단위','계약 수량','재료비','노무비','경비','계약 금액','실행 수량','재료비','노무비','경비','실행 금액','비고'];
  const groupedHeaders=top.every((label,i)=>sheet.getCell(3,i+1).value===label)&&bottom.every((label,i)=>sheet.getCell(4,i+1).value===label);
  const itemHeaders=top.slice(6,19).every((label,i)=>sheet.getCell(3,i+1).value===label)&&bottom.slice(6,19).every((label,i)=>sheet.getCell(4,i+1).value===label);
  if(itemsOnly?!itemHeaders:(!oldHeaders&&!groupedHeaders))throw new Error('양식의 열 제목이 변경되었습니다. 새 양식을 다운로드해 주세요.');
  if(itemsOnly&&!forEditor)throw new Error('내역서작성에서 업로드 후 공사위치와 공종을 지정해 주세요.');
  const firstDataRow=itemsOnly||groupedHeaders?5:4;
  const inputColumns=itemsOnly?INPUT_COLUMNS.filter(({col})=>col>=7&&col<=19).map(({key,col})=>({key,col:col-6})):INPUT_COLUMNS;
  if (sheet.rowCount > MAX_ROWS + firstDataRow - 1) throw new Error('최대 5,000개 품목까지 업로드할 수 있습니다.');
  const rows = [], errors = [];
  sheet.eachRow((excelRow, rowNumber) => {
    if (rowNumber < firstDataRow) return;
    let outsideColumns=false;
    if(itemsOnly)excelRow.eachCell((cell,col)=>{if(col>13&&!blank(cell.value))outsideColumns=true;});
    if(!outsideColumns&&inputColumns.every(({col})=>blank(excelRow.getCell(col).value)))return;
    let row = Object.fromEntries(COLUMNS.map(([key])=>[key,'']));
    const start = errors.length;
    if(outsideColumns)errors.push(rowNumber+'행: 작성 양식의 품명~실행 금액 13개 열만 입력해 주세요.');
    for (const {key, col} of inputColumns) {
      try {
        row[key] = NUMBER_KEYS.includes(key) ? numberCell(excelRow.getCell(col).value) : textCell(excelRow.getCell(col).value);
        if (typeof row[key] === 'string' && row[key].length > 1000) throw new Error('문자는 1,000자 이하로 입력해 주세요.');
      } catch (error) { errors.push(rowNumber + '행 ' + COLUMNS.find(([name])=>name===key)[1] + ': ' + error.message); }
    }
    for (const key of Object.keys(STANDARD_FIELDS)) row[key] = canonicalStandard(key, row[key]);
    errors.push(...standardIssues(row,{allowUnrecognizedLocation:forEditor})
      .map(issue => rowNumber + '행: ' + issue.message));
    row=currentStandard?{...row,processStandardVersion:PROCESS_STANDARD_VERSION}:upgradeStatementProcessRow(row);
    for (const key of (forEditor?['item_name','unit']:['location','item_name','unit'])) if (!row[key]) errors.push(rowNumber + '행: ' + COLUMNS.find(([k]) => k === key)[1] + ' 필수');
    const composite = [row.process_a, row.process_b, row.process_c].filter(Boolean);
    if (!forEditor && row.composition === '단독') {
      if (!row.process || composite.length) errors.push(rowNumber + '행: 단독 공종은 공종만 입력하고 복합공종은 비워 주세요.');
    } else if (!forEditor && row.composition === '복합') {
      if (row.process || composite.length < 2 || new Set(composite).size !== composite.length) errors.push(rowNumber + '행: 복합 공종은 서로 다른 공종 2~3개를 복합공종 열에 입력하고 공종 열은 비워 주세요.');
    } else if(!forEditor) errors.push(rowNumber + '행: 공종구성은 단독 또는 복합이어야 합니다.');
    if (errors.length === start) {
      try {
        if (!forEditor) for (const key of NUMBER_KEYS) if (blank(row[key])) row[key] = 0;
        row.contract_amount = amountFor(row, 'contract');
        row.execution_amount = amountFor(row, 'execution');
        rows.push(row);
      } catch (error) { errors.push(rowNumber + '행: ' + error.message); }
    }
  });
  if (!rows.length && !errors.length) throw new Error('작성한 품목이 없습니다.');
  const totals = totalsFor(rows);
  return { rows, errors, totals, classificationRequired: itemsOnly };
}
export async function downloadStatement(projectName, rows = [], targetDocument = document) {
  let buffer;
  if(rows.length){
    const workbook=await createStatementWorkbook(projectName,rows);
    buffer=await workbook.xlsx.writeBuffer();
  }else{
    const {default:templateUrl}=await import('../assets/laborStatementTemplate.xlsx?url');
    const response=await fetch(templateUrl);
    if(!response.ok)throw new Error('기준 양식을 불러오지 못했습니다. 다시 시도해 주세요.');
    buffer=await prepareStatementTemplate(await response.arrayBuffer(),projectName);
  }
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = targetDocument.createElement('a');
  link.href = url;
  link.download = projectName.replace(/[\\/:*?"<>|]/g, '_') + '_계약실행내역_' + (rows.length ? '저장내역' : '작성양식') + '.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
