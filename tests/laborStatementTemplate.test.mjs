import vm from 'node:vm';
import {evaluateSheet} from '../src/utils/laborSheetFormula.js';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {prepareStatementTemplate} from '../src/utils/laborStatementTemplate.js';
import {readStatementWorkbook,createStatementWorkbook,COLUMNS,ITEMS_MARKER} from '../src/utils/laborStatementExcel.js';
import {restoreSheetSnapshot} from '../src/utils/laborSheetDocument.js';
import {classifyStatementRows,COMPOSITE_PROCESS_GUIDE,PROCESS_ITEM_GUIDE,PROCESS_STANDARD_VERSION} from '../src/config/laborStatementStandards.js';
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
assert.equal(wb.getWorksheet('작성안내').getCell('B5').value,PROCESS_ITEM_GUIDE);
assert.deepEqual(Array.from({length:13},(_,i)=>sheet.getCell(4,i+1).value),['품명','규격','단위','계약 수량','재료비','노무비','경비','계약 금액','실행 수량','재료비','노무비','경비','실행 금액']);
assert.deepEqual(sheet.columns.map(c=>c.width),[26,63.625,4.625,9,11.375,11.375,11.375,12.625,9,11.375,11.375,11.375,12.625]);
for(let r=5;r<=553;r++)for(const [col,q,a,b] of [['H','D','E','G'],['M','I','J','L']])assert.equal(sheet.getCell(col+r).formula,'IF(COUNT('+q+r+':'+b+r+')=0,"",ROUND('+q+r+'*SUM('+a+r+':'+b+r+'),0))');
// File bytes created by a popup window have different ArrayBuffer constructors.
const foreign=vm.runInNewContext('new Uint8Array(bytes).buffer',{bytes:[...prepared]});
assert.equal(foreign instanceof ArrayBuffer,false);

const partial=new ExcelJS.Workbook();await partial.xlsx.load(prepared);const ps=partial.getWorksheet('계약·실행내역');
for(const [r,values] of [[5,['내부실행','', 'm2',null,null,null,null,null,2,100,null,0]], [6,['무금액','','m2',0,0,null,null]], [7,['전액공란','','m2']]])values.forEach((v,i)=>{if(i!==7&&i!==12)ps.getCell(r,i+1).value=v;});
const partialBytes=await partial.xlsx.writeBuffer();
const cross=vm.runInNewContext('new Uint8Array(bytes).buffer',{bytes:[...partialBytes]});
const imported=await readStatementWorkbook(cross,project,{forEditor:true});assert.deepEqual(imported.errors,[]);assert.equal(imported.rows.length,3);assert.equal(imported.rows[0].contract_quantity,'');assert.equal(imported.rows[0].execution_labor,'');assert.equal(imported.rows[0].execution_amount,200);assert.equal(imported.rows[1].contract_quantity,0);
const calculated=evaluateSheet(imported.rows);assert.deepEqual(calculated.errors,[]);assert.equal(calculated.rows[0].execution_amount,200);assert.equal(calculated.rows[0].contract_amount,'');assert.equal(calculated.rows[1].contract_amount,0);
const completed=calculated.rows.map(row=>({...row,location:'L01',composition:'단독',process:'P01'}));
const reviewBook=await createStatementWorkbook(project,completed);const reviewed=await readStatementWorkbook(await reviewBook.xlsx.writeBuffer(),project);assert.deepEqual(reviewed.errors,[]);assert.equal(reviewed.rows[0].contract_quantity,0);assert.equal(reviewed.totals.contract,0);assert.equal(reviewed.totals.execution,200);
assert.equal(reviewBook.getWorksheet('당사 기준표').getCell('H3').value,COMPOSITE_PROCESS_GUIDE);
assert.equal(reviewBook.getWorksheet('당사 기준표').getCell('E5').value,'합지(단열+석고)');
assert.equal(reviewBook.getWorksheet('당사 기준표').getCell('E6').value,'경량벽체');
for(const label of ['합지(단열+석고)','합지석고']){
  const [classified]=classifyStatementRows([{item_name:label}]);
  assert.equal(classified.process,'P04');
  const book=await createStatementWorkbook(project,[{...completed[0],item_name:label,process:label}]);
  book.getWorksheet('당사 기준표').getCell('E5').value=label;
  const importedP04=await readStatementWorkbook(await book.xlsx.writeBuffer(),project);
  assert.deepEqual(importedP04.errors,[]);
  assert.equal(importedP04.rows[0].process,'P04');
}
const oldWall={...completed[0],item_name:'경량벽체칸막이',composition:'복합',process:'',process_a:'P04',process_b:'P05'};
const priorBook=await createStatementWorkbook(project,[oldWall]);
priorBook.getWorksheet('당사 기준표').getCell('E5').value='벽체_경량골조';
const priorImport=await readStatementWorkbook(await priorBook.xlsx.writeBuffer(),project,{forEditor:true});
assert.deepEqual(priorImport.errors,[]);
assert.equal(priorImport.rows[0].process,'P05');
assert.equal(priorImport.rows[0].composition,'단독');
assert.equal(priorImport.rows[0].processStandardVersion,PROCESS_STANDARD_VERSION);
const row=['시험품목','규격','m2',2.5,100,50,0,'',2,100,50,0,''];
const fill=r=>row.forEach((value,c)=>{if(c!==7&&c!==12)sheet.getCell(r,c+1).value=value;});fill(5);
const read=async()=>readStatementWorkbook(await wb.xlsx.writeBuffer(),project,{forEditor:true});
let result=await read();assert.deepEqual(result.errors,[]);assert.equal(result.classificationRequired,true);assert.equal(result.rows.length,1);assert.equal(result.rows[0].contract_amount,375);assert.equal(result.rows[0].execution_amount,300);
for(const key of ['location','composition','process','process_a','process_b','process_c','note'])assert.equal(result.rows[0][key],'');
const draft=restoreSheetSnapshot({schema:1,rows:result.rows,zoom:80});assert.equal(draft.rows[0].item_name,'시험품목');
await assert.rejects(()=>readStatementWorkbook(prepared,project),/공사위치/);
let review=await createStatementWorkbook(project,result.rows);assert.ok((await readStatementWorkbook(await review.xlsx.writeBuffer(),project)).errors.some(e=>e.includes('공사위치')));
const classified=result.rows.map(row=>({...row,location:'L01',composition:'단독',process:'P01'}));review=await createStatementWorkbook(project,classified);assert.deepEqual((await readStatementWorkbook(await review.xlsx.writeBuffer(),project)).errors,[]);
const unusual=await createStatementWorkbook(project,[{...classified[0],location:'별관 외부'}]);
const unusualBytes=await unusual.xlsx.writeBuffer();
const unusualDraft=await readStatementWorkbook(unusualBytes,project,{forEditor:true});
assert.deepEqual(unusualDraft.errors,[]);
assert.equal(unusualDraft.rows[0].location,'별관 외부');
assert.equal(restoreSheetSnapshot({schema:1,rows:unusualDraft.rows}).rows[0].location,'별관 외부');
assert.ok((await readStatementWorkbook(unusualBytes,project)).errors.some(error=>error.includes('공사위치')));
const edited={...unusualDraft.rows[0],location:'L04'};
const reopened=restoreSheetSnapshot(JSON.parse(JSON.stringify({schema:1,rows:[edited],zoom:80})));
assert.equal(classifyStatementRows(reopened.rows,classified)[0].location,'L04');
fill(6);result=await read();assert.equal(result.rows.length,2);assert.deepEqual(result.errors,[]); // Location/process will distinguish identical items later.
const duplicated=result.rows.map(row=>({...row,location:'L01',composition:'단독',process:'P01'}));review=await createStatementWorkbook(project,duplicated);const repeated=await readStatementWorkbook(await review.xlsx.writeBuffer(),project);assert.deepEqual(repeated.errors,[]);assert.equal(repeated.rows.length,2);assert.equal(repeated.totals.contract,750);assert.equal(repeated.totals.execution,600);
sheet.getCell('D5').value='-1';assert.ok((await read()).errors.length);sheet.getCell('D5').value=2.5;
for(const [input,expected] of [[3636.3636363636365,3636.3636],[1727.2727272727275,1727.2727],[3615.396825396825,3615.3968],[1048.6000000000001,1048.6],['1,234.56785',1234.5679],[0.0000001,0],[1e12,1e12]]) {
  sheet.getCell('E5').value=input;const parsed=await read();assert.deepEqual(parsed.errors,[]);assert.equal(parsed.rows[0].contract_material,expected);
  const evaluated=evaluateSheet([{...parsed.rows[0],contract_material:input}]);assert.deepEqual(evaluated.errors,[]);assert.equal(evaluated.rows[0].contract_amount,parsed.rows[0].contract_amount);
}
sheet.getCell('E5').value=100;
sheet.getCell('N7').value='양식 외 입력';assert.ok((await read()).errors.some(e=>e.includes('13개 열')));sheet.getCell('N7').value=null;
await assert.rejects(()=>readStatementWorkbook(prepared,'다른현장',{forEditor:true}),/현장/);
sheet.getCell('E4').value='변경된 제목';await assert.rejects(read,/열 제목/);
assert.equal(COLUMNS.length,20);
console.log('PASS: 13-column template, preserved widths and styles, 1098 shifted formulas, editor-only import, unclassified draft restore, completed review, repeated rows retained after classification, numeric and project/header validation');
