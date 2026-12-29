import { dailyApprovalCells } from './dailyReportNotes.js';
import JSZip from 'jszip';
import { orderDailyReportWorkers } from './dailyReportWorkerOrder.js';
import { normalizeDailyReportJob as normalizeJob } from './dailyReportCalendar.js';
import { attendanceCells, reportAttendance } from './dailyReportAttendance.js';

const escapeXml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const column = number => number > 26 ? String.fromCharCode(64 + Math.floor((number - 1) / 26)) + String.fromCharCode(65 + (number - 1) % 26) : String.fromCharCode(64 + number);
const excelDate = (year, month, day) => (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000;

function updateCells(xml, values) {
  const pending = new Set(Object.keys(values));
  const result = xml.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (whole, attributes) => {
    const address = attributes.match(/\br="([^"]+)"/)?.[1];
    if (!pending.has(address)) return whole;
    pending.delete(address);
    const attrs = attributes.replace(/\s+t="[^"]*"/g, '');
    const value = values[address];
    if (value === null || value === '') return `<c${attrs}/>`;
    if (typeof value === 'number') return `<c${attrs}><v>${value}</v></c>`;
    if (typeof value === 'object') return `<c${attrs}${typeof value.result === 'string' ? ' t="str"' : ''}><f>${escapeXml(value.formula)}</f><v>${escapeXml(value.result ?? 0)}</v></c>`;
    return `<c${attrs} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  });
  if (pending.size) throw new Error(`출력일보 양식의 셀을 확인해주세요: ${[...pending].join(', ')}`);
  return result;
}

// Clone only cell styles. Shared formula IDs must not be repeated on later pages.
function blankRows(xml, sample, first, last) {
  const base = xml.match(new RegExp('<row r="' + sample + '"[^>]*>[\\s\\S]*?</row>'))[0];
  const cells = [...base.matchAll(/<c r="([A-Z]+)\d+" s="(\d+)"/g)];
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const row = first + i;
    return base.slice(0, base.indexOf('>') + 1).replace('r="' + sample + '"', 'r="' + row + '"')
      + cells.map(([, col, style]) => `<c r="${col}${row}" s="${style}"/>`).join('') + '</row>';
  }).join('');
}

function extendDay(xml, end) {
  if (end === 47) return xml;
  const breaks = [];
  for (let i = 47; i < end; i += 30) breaks.push(`<brk id="${i}" max="16383" man="1"/>`);
  return xml.replace(/<row r="48"[\s\S]*?<\/sheetData>/, blankRows(xml, 19, 48, end) + '</sheetData>')
    .replace('A1:N52', 'A1:N' + end)
    .replace(/<pageSetup\b[^>]*\/>/, tag => tag +
      `<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.join('')}</rowBreaks>`);
}

// Patch the original OOXML package instead of reserializing through ExcelJS:
// VBA, form controls, drawings, print styles and sheet code names remain intact.
export async function buildMonthlyDailyReport(template, { projectName, year, month, lastDay, reports }) {
  if (!projectName || lastDay < 1 || lastDay > new Date(year, month, 0).getDate()) throw new Error('현장과 출력 기간을 확인해주세요.');
  const zip = await JSZip.loadAsync(template);
  let workbook = await zip.file('xl/workbook.xml').async('string');
  const sheets = [...workbook.matchAll(/<sheet\b[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"[^>]*\/>/g)];
  if (sheets.length !== 32 || sheets[0][1] !== '노임검토' || !zip.file('xl/vbaProject.bin')) throw new Error('노임검토 매크로 양식을 확인해주세요.');
  const sheetNames = new Map(sheets.slice(1).map((sheet, index) => [sheet[1], `${String(year).slice(-2)}${String(month).padStart(2, '0')}${String(index + 1).padStart(2, '0')}`]));
  const renameReferences = xml => xml.replace(/'([0-9]{6})'!/g, (ref, name) => sheetNames.has(name) ? `'${sheetNames.get(name)}'!` : ref);
  const people = new Map();
  const ends = [], counts = [], titles = [];
  for (let day = 1; day <= lastDay; day += 1) {
    const key = `${String(year).slice(-2)}.${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`;
    const workers = orderDailyReportWorkers(reports[key]?.workers || []);
    const pages = Math.max(1, Math.ceil(workers.length / 60));
    const end = 17 + pages * 30;
    ends[day] = end;
    counts[day] = new Map();
    if (pages > 1) {
      const name = [...sheetNames.values()][day - 1];
      workbook = workbook.replace(new RegExp('(<definedName name="_xlnm.Print_Area" localSheetId="' + day + '">[^<]+)47<'), '$1' + end + '<');
      titles.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${day}">'${name}'!$1:$17</definedName>`);
    }
    const values = { ...dailyApprovalCells(reports[key]?.writer), C3: projectName, C4: '(주)욱림건설', C5: excelDate(year, month, day) };
    values.N7 = { formula: `COUNTA(C18:C${end},I18:I${end})`, result: workers.filter(worker => worker.name).length };
    for (let index = 0; index < 60 * pages; index += 1) {
      const worker = workers[index];
      const row = 18 + 30 * Math.floor(index / 60) + index % 30;
      const left = index % 60 < 30;
      if (index >= 60) values[(left ? 'A' : 'G') + row] = index + 1;
      if (worker?.name) counts[day].set(worker.name, (counts[day].get(worker.name) || 0) + 1);
      const cols = left ? ['B','C','D','E','F'] : ['H','I','J','K','L'];
      const job = normalizeJob(worker?.job) || (worker?.name ? '미지정' : '');
      const fields = worker ? [job, worker.name || '', worker.process || worker.job || '', worker.location || '', worker.workContent || worker.work_content || ''] : ['', '', '', '', ''];
      cols.forEach((col, i) => { values[`${col}${row}`] = fields[i]; });
      if (worker?.name && !people.has(worker.name)) people.set(worker.name, normalizeJob(worker.job));
    }
    Object.assign(values, attendanceCells(reportAttendance(key, reports), end, [...sheetNames.values()].slice(0, day)));
    const path = `xl/worksheets/sheet${day + 1}.xml`;
    let xml = updateCells(extendDay(renameReferences(await zip.file(path).async('string')), end), values);
    xml = xml.replace(/<tabColor\b[^>]*\/>/g, '');
    if (new Date(year, month - 1, day).getDay() === 0) xml = xml.replace(/(<sheetPr\b[^>]*>)/, '$1<tabColor rgb="FFFF0000"/>');
    zip.file(path, xml);
  }
  const lastPerson = Math.max(204, people.size + 4);
  const subtotal = lastPerson + 1, cumulative = lastPerson + 2;
  workbook = workbook.replace('</definedNames>', titles.join('') + '</definedNames>')
    .replaceAll('노임검토!$B$2:$AJ$206', '노임검토!$B$2:$AJ$' + cumulative);
  const summaryValues = { D2: projectName, V2: excelDate(year, month, 1) };
  const roster = [...people];
  const totals = new Array(lastPerson + 1).fill(0);
  let grand = 0;
  for (let day = 1; day <= 31; day += 1) {
    const col = column(day + 4);
    summaryValues[`${col}4`] = day <= lastDay ? excelDate(year, month, day) : '';
    let daily = 0;
    for (let row = 5; row <= lastPerson; row += 1) {
      const result = counts[day]?.get(roster[row - 5]?.[0]) || 0;
      totals[row] += result;
      daily += result;
      summaryValues[`${col}${row}`] = day <= lastDay ? {
        formula: `IF($C${row}="",0,COUNTIF('${[...sheetNames.values()][day - 1]}'!$C$18:$C$${ends[day]},$C${row})+COUNTIF('${[...sheetNames.values()][day - 1]}'!$I$18:$I$${ends[day]},$C${row}))`,
        result,
      } : 0;
    }
    grand += daily;
    summaryValues[col + subtotal] = { formula: `SUM(${col}5:${col}${lastPerson})`, result: daily };
    summaryValues[col + cumulative] = { formula: `SUM(E${subtotal}:${col}${subtotal})`, result: grand };
  }
  summaryValues['AJ' + subtotal] = {formula: `SUM(E${subtotal}:AI${subtotal})`, result: grand};
  summaryValues['AJ' + cumulative] = {formula: 'AI' + cumulative, result: grand};
  for (let row = 5; row <= lastPerson; row += 1) {
    if (row > 204) summaryValues['B' + row] = row - 4;
    summaryValues['AJ' + row] = {formula: `SUM(E${row}:AI${row})`, result: totals[row]};
    summaryValues[`C${row}`] = roster[row - 5]?.[0] || '';
    summaryValues[`D${row}`] = roster[row - 5]?.[1] || '';
  }
  let review = await zip.file('xl/worksheets/sheet1.xml').async('string');
  if (lastPerson > 204) {
    review = review.replace(/<row r="205"[\s\S]*?<\/sheetData>/, tail =>
      blankRows(review, 204, 205, lastPerson) + tail.replace(/(r="[A-Z]*)(205|206)"/g,
        (_, prefix, row) => prefix + (row === '205' ? subtotal : cumulative) + '"'))
      .replace(/B(205|206):D\1/g, (_, n) => 'B' + (n === '205' ? subtotal : cumulative) + ':D' + (n === '205' ? subtotal : cumulative))
      .replace(/(<dimension ref="[^:]+:[A-Z]+)\d+"/, (_, prefix) => prefix + cumulative + '"');
  }
  zip.file('xl/worksheets/sheet1.xml', updateCells(review, summaryValues));
  sheets.slice(1).forEach((sheet, index) => {
    workbook = workbook.replace(sheet[0], index < lastDay ? sheet[0].replace(`name="${sheet[1]}"`, `name="${sheetNames.get(sheet[1])}"`) : '');
  });
  workbook = renameReferences(workbook).replace(/<definedName\b[^>]*localSheetId="(\d+)"[^>]*>[\s\S]*?<\/definedName>/g, (whole, index) => Number(index) > lastDay ? '' : whole)
    .replace(/<calcPr\b[^>]*\/>/, '<calcPr calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/>');
  zip.file('xl/workbook.xml', workbook);
  // Removed dates must not leave stale calculation-chain references.
  zip.remove('xl/calcChain.xml');
  let rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  rels = rels.replace(/<Relationship\b[^>]*Type="[^"]*\/calcChain"[^>]*\/>/g, '');
  let types = await zip.file('[Content_Types].xml').async('string');
  types = types.replace(/<Override\b[^>]*PartName="\/xl\/calcChain.xml"[^>]*\/>/g, '');
  for (let day = lastDay + 1; day <= 31; day += 1) {
    const path = `xl/worksheets/sheet${day + 1}.xml`;
    zip.remove(path);
    rels = rels.replace(new RegExp(`<Relationship\\b[^>]*Id="${sheets[day][2]}"[^>]*/>`, 'g'), '');
    types = types.replace(new RegExp(`<Override\\b[^>]*PartName="/${path.replaceAll('.', '\\.')}"[^>]*/>`, 'g'), '');
  }
  zip.file('xl/_rels/workbook.xml.rels', rels);
  zip.file('[Content_Types].xml', types);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
