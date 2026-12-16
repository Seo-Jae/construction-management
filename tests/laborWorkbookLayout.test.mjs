import {formulaReferences,referencesWorksheetCell} from '../src/utils/workbookExpression.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {constructionPeriod,buildConstructionSource,readConstructionSource} from '../src/utils/laborConstructionSource.js';
import {blankWorkbook} from '../src/utils/laborWorkbook.js';
import {workbookView} from '../src/utils/laborWorkbookViews.js';
import {excelColumn,filterWorksheetHeaders,positionWorksheetHeaders,workbookLayout,worksheetCellAddress} from '../src/utils/laborWorkbookLayout.js';
import {getPrintGeometry,normalizePageSettings} from '../src/utils/laborWorksheetPrint.js';
test('fixed heading positions preserve merged owners when a column is hidden',()=>{
 const [upper,lower]=positionWorksheetHeaders([
   [{label:'분류',rows:2,span:1},{label:'집계',rows:1,span:2}],
   [{label:'인원',rows:1,span:1},{label:'합계',rows:1,span:1}],
 ],3,[0,2,3]);
 assert.deepEqual(upper.map(({row,lastRow,column,lastColumn})=>[row,lastRow,column,lastColumn]),[[3,4,0,0],[3,3,2,3]]);
 assert.deepEqual(lower.map(({row,column})=>[row,column]),[[4,2],[4,3]]);
});
test('system completion uses the selected accounting month and never guesses missing dates',()=>{
 assert.equal(constructionPeriod('작업완료','2026-01-31','2026-02'),'previous');
 assert.equal(constructionPeriod('작업완료','2026-02-28','2026-02'),'current');
 assert.equal(constructionPeriod('작업완료','2026-03-01','2026-02'),'future');
 assert.equal(constructionPeriod('작업완료',null,'2026-02'),'undated');
 assert.equal(constructionPeriod('작업중','2026-02-01','2026-02'),'working');
});
test('construction source preserves canonical household keys and missing quantities',()=>{
 const data=buildConstructionSource({buildingConfigs:{'101':{floors:2,unitsPerFloor:2}},documents:[],progress:[{building:'101',unit:'101',process_type:'단열',status:'작업완료',completion_date:'2026-02-01'}],month:'2026-02'});
 assert.equal(data.rowsByProcess.단열.length,4);
 assert.equal(data.rowsByProcess.단열[0].status,'current');
 assert.equal(data.rowsByProcess.단열[1].status,'pending');
 assert.equal(data.rowsByProcess.단열[0].quantity,null);
 assert.equal(data.quantityConfigured,false);
});
test('read scopes all source queries and reads beyond the server row cap',async()=>{
 const calls=[];const client={from(table){let q={select(){return q},eq(k,v){calls.push([table,k,v]);return q},in(){return Promise.resolve({data:[]})},order(){return q},range(a,b){calls.push([a,b]);return Promise.resolve({data:Array.from({length:a===0?1000:1},(_,i)=>({building:'101',unit:String(a+i),process_type:'단열'}))})}};return q}};
 await readConstructionSource(client,'target',{},'2026-02');
 assert.ok(calls.some(c=>c[0]===1000&&c[1]===1999));
 for(const [table,count] of [['option_status_documents',1],['unit_progress',2],['labor_unit_quantities',2]])assert.equal(calls.filter(c=>c[0]===table&&c[1]==='project_name'&&c[2]==='target').length,count);
});
test('paired payroll keeps every daily and deduction binding and blocks nonexistent dates',()=>{
 const state=blankWorkbook('2026-02'),view=workbookView(state,'payroll');const layout=workbookLayout('payroll',view.columns,state.month);
 const keys=layout.physicalColumns.flatMap(p=>p.keys);
 for(let i=0;i<31;i++)assert.ok(keys.includes('day'+i));
 const deductionKeys=['income','resident','pension','health','care','employment','meal','construction'];
 assert.ok(deductionKeys.every(k=>!keys.includes(k)));
 assert.ok(deductionKeys.every(k=>layout.allPhysicalColumns.some(p=>p.keys.includes(k))));
 assert.equal(view.columns.find(c=>c.key==='day28').readonly,true);
 assert.equal(layout.allPhysicalColumns.find(p=>p.keys.includes('income')).keys[1],'resident');
});
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';
test('download contains linked system progress and distinguishes unknown quantity',()=>{
 const state=blankWorkbook('2026-02');state.systemConstruction=buildConstructionSource({buildingConfigs:{'101':{floors:1,unitsPerFloor:1}},documents:[],progress:[{building:'101',unit:'101',process_type:'단열',status:'작업완료',completion_date:'2026-02-01'}],month:state.month});
 const sheet=createLaborWorkbook(state,'test').getWorksheet('6.공종별시공현황');assert.equal(sheet.getCell('A5').value,'단열');assert.equal(sheet.getCell('E5').value,'물량 미등록');assert.equal(sheet.getCell('G5').value,'금월시공');
});


test('ledger grouping preserves visible letters and canonical cell addresses',()=>{
  const state=blankWorkbook('2026-02');
  const {columns}=workbookView(state,'ledger');
  const expanded=workbookLayout('ledger',columns,state.month);
  const collapsed=workbookLayout('ledger',columns,state.month,true);
  assert.equal(excelColumn(collapsed.physicalColumns[0].index),'G');
  assert.equal(worksheetCellAddress(collapsed,collapsed.allPhysicalColumns[0],0),'A4');
  for(const column of collapsed.physicalColumns){
    const original=expanded.physicalColumns.find(item=>item.keys[0]===column.keys[0]);
    assert.equal(worksheetCellAddress(collapsed,column,12),worksheetCellAddress(expanded,original,12));
  }
  const current=collapsed.physicalColumns.find(column=>column.keys.includes('current'));
  assert.equal(worksheetCellAddress(collapsed,current,0),'O4');
  const progress=collapsed.physicalColumns.find(column=>column.keys.includes('progressRate'));
  assert.equal(worksheetCellAddress(collapsed,progress,0),'U4');
});


test('hiding worksheet columns shrinks merged headings without changing the next heading',()=>{
  const state=blankWorkbook('2026-02');
  const {columns}=workbookView(state,'ledger');
  const layout=workbookLayout('ledger',columns,state.month);
  const visibleColumns=new Set(layout.physicalColumns.map(column=>column.index).filter(index=>![7,14].includes(index)));
  const headers=filterWorksheetHeaders(layout.headers,visibleColumns);
  assert.equal(headers[0].some(header=>header.label==='규격'),false);
  assert.equal(headers[0].find(header=>header.label==='금회기성').span,1);
  assert.equal(headers[1].filter(header=>header.label==='수량').length,4);
  assert.equal(headers[0].at(-1).label,'진행률');
  assert.equal(headers[0].at(-1).rows,2);
  assert.equal(headers[0].reduce((total,header)=>total+header.span,0),visibleColumns.size);
});


test('print settings validate saved options and fit worksheet dimensions to the requested paper',()=>{
  const portrait=normalizePageSettings({paper:'A4',orientation:'portrait',margins:'wide',width:1,height:0});
  const wide=getPrintGeometry(portrait,1600,400);
  assert.equal(wide.pageWidth,210);
  assert.equal(wide.horizontal,20);
  assert.ok(Math.abs(wide.scale-(170*96/25.4/1600))<1e-9);
  const onePage=getPrintGeometry({...portrait,width:2,height:1},1600,3200);
  assert.ok(onePage.scale<wide.scale);
  const landscape=getPrintGeometry({...portrait,orientation:'landscape',width:0,scale:75},1600,400);
  assert.equal(landscape.pageWidth,297);
  assert.equal(landscape.scale,.75);
  assert.equal(normalizePageSettings({paper:'invalid',scale:-1}).paper,'A3');
});


test('formula tracing preserves ranges and distinguishes local and cross-sheet references',()=>{
  const references=formulaReferences("=IF($A$5>0,SUM(C8:B5),'다른 시트'!B6)");
  assert.deepEqual(references,[{from:'$A$5'},{from:'C8',to:'B5'},{from:"'다른 시트'!B6"}]);
  assert.equal(referencesWorksheetCell(references[0],'A5'),true);
  assert.equal(referencesWorksheetCell(references[1],'B6'),true);
  assert.equal(referencesWorksheetCell(references[1],'C9'),false);
  assert.equal(referencesWorksheetCell(references[2],'B6'),false);
  assert.deepEqual(formulaReferences('=#REF!'),[]);
  assert.equal(referencesWorksheetCell({from:'Z99999999'},'B6'),false);
});
