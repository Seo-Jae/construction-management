import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {prepareStatementTemplate} from '../src/utils/laborStatementTemplate.js';
import {readStatementWorkbook,createStatementWorkbook,COLUMNS,ITEMS_MARKER} from '../src/utils/laborStatementExcel.js';
import {restoreSheetSnapshot} from '../src/utils/laborSheetDocument.js';
const bytes=await fs.readFile(new URL('../src/assets/laborStatementTemplate.xlsx',import.meta.url));
const original=await JSZip.loadAsync(bytes), project='테스트 & <현장>';
const prepared=await prepareStatementTemplate(bytes,project),zip=await JSZip.loadAsync(prepared);
for(const name of Object.keys(original.files).filter(name=>!original.files[name].dir&&!['xl/worksheets/sheet1.xml','xl/worksheets/sheet3.xml'].includes(name)))assert.equal(await zip.file(name).async('string'),await original.file(name).async('string'),name);
assert.equal(zip.file('xl/worksheets/sheet2.xml'),null);
// Excel validates extended-property vector lengths even when sheet parsers accept them.
const appXml=await zip.file('docProps/app.xml').async('string');
for(const vector of appXml.matchAll(/<vt:vector size="(\d+)" baseType="([^"]+)">([\s\S]*?)<\/vt:vector>/g)) {
  const children=[...vector[3].matchAll(new RegExp('<vt:'+vector[2]+'(?:>| )','g'))];
  assert.equal(children.length,Number(vector[1]),'Extended-property vector size');
}
const titles=appXml.match(/<TitlesOfParts>[\s\S]*?<\/TitlesOfParts>/)[0];
const names=[...titles.matchAll(/<vt:lpstr>(.*?)<\/vt:lpstr>/g)].map(m=>m[1]);
const workbookXml=await zip.file('xl/workbook.xml').async('string');
assert.deepEqual(names,[...workbookXml.matchAll(/<sheet name="([^"]+)"/g)].map(m=>m[1]));
assert.doesNotMatch(appXml,/LaborLocations|LaborProcesses/);

const wb=new ExcelJS.Workbook();await wb.xlsx.load(prepared);const sheet=wb.getWorksheet('계약·실행내역');
assert.equal(sheet.getCell('A1').value,ITEMS_MARKER);assert.equal(sheet.getCell('B1').value,project);assert.equal(wb.getWorksheet('작성안내').getCell('B2').value,project);assert.equal(sheet.views[0].ySplit,4);assert.equal(sheet.views[0].zoomScale,70);assert.equal(sheet.columnCount,13);assert.equal(wb.getWorksheet('당사 기준표'),undefined);
assert.deepEqual(Array.from({length:13},(_,i)=>sheet.getCell(4,i+1).value),['품명','규격','단위','계약 수량','재료비','노무비','경비','계약 금액','실행 수량','재료비','노무비','경비','실행 금액']);
assert.deepEqual(sheet.columns.map(c=>c.width),[26,63.625,4.625,9,11.375,11.375,11.375,12.625,9,11.375,11.375,11.375,12.625]);
for(let r=5;r<=553;r++)for(const [col,q,a,b] of [['H','D','E','G'],['M','I','J','L']])assert.equal(sheet.getCell(col+r).formula,'IF(COUNT('+q+r+':'+b+r+')=0,"",ROUND('+q+r+'*SUM('+a+r+':'+b+r+'),0))');
const row=['시험품목','규격','m2',2.5,100,50,0,'',2,100,50,0,''];
const fill=r=>row.forEach((value,c)=>{if(c!==7&&c!==12)sheet.getCell(r,c+1).value=value;});fill(5);
const read=async()=>readStatementWorkbook(await wb.xlsx.writeBuffer(),project,{forEditor:true});
let result=await read();assert.deepEqual(result.errors,[]);assert.equal(result.classificationRequired,true);assert.equal(result.rows.length,1);assert.equal(result.rows[0].contract_amount,375);assert.equal(result.rows[0].execution_amount,300);
for(const key of ['location','composition','process','process_a','process_b','process_c','note'])assert.equal(result.rows[0][key],'');
const draft=restoreSheetSnapshot({schema:1,rows:result.rows,zoom:80});assert.equal(draft.rows[0].item_name,'시험품목');
await assert.rejects(()=>readStatementWorkbook(prepared,project),/공사위치/);
let review=await createStatementWorkbook(project,result.rows);assert.ok((await readStatementWorkbook(await review.xlsx.writeBuffer(),project)).errors.some(e=>e.includes('공사위치')));
const classified=result.rows.map(row=>({...row,location:'L01',composition:'단독',process:'P01'}));review=await createStatementWorkbook(project,classified);assert.deepEqual((await readStatementWorkbook(await review.xlsx.writeBuffer(),project)).errors,[]);
fill(6);result=await read();assert.equal(result.rows.length,2);assert.deepEqual(result.errors,[]); // Location/process will distinguish identical items later.
const duplicated=result.rows.map(row=>({...row,location:'L01',composition:'단독',process:'P01'}));review=await createStatementWorkbook(project,duplicated);assert.ok((await readStatementWorkbook(await review.xlsx.writeBuffer(),project)).errors.some(e=>e.includes('중복')));
sheet.getCell('D5').value='-1';assert.ok((await read()).errors.length);sheet.getCell('D5').value=2.5;
sheet.getCell('N7').value='양식 외 입력';assert.ok((await read()).errors.some(e=>e.includes('13개 열')));sheet.getCell('N7').value=null;
await assert.rejects(()=>readStatementWorkbook(prepared,'다른현장',{forEditor:true}),/현장/);
sheet.getCell('E4').value='변경된 제목';await assert.rejects(read,/열 제목/);
assert.equal(COLUMNS.length,20);
console.log('PASS: 13-column template, preserved widths and styles, 1098 shifted formulas, editor-only import, unclassified draft restore, completed review, duplicates deferred until classification, numeric and project/header validation');
