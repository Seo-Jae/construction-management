import test from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells,recalculateWorkbook} from '../src/utils/laborWorkbookCells.js';
import {evaluateSheet,shiftFormula} from '../src/utils/laborSheetFormula.js';
import {evaluateExpression,formulaReferences,referencesWorksheetCell,shiftExpression,translateExpression} from '../src/utils/workbookExpression.js';

// These synthetic values and formulas are also used in the Windows Excel check.
const cells={
  A1:'10', A2:20, A3:true, A4:'x', A5:null, A6:'', A7:Error('#N/A'), A8:0, A9:Error('#DIV/0!'), A10:false,
  B1:'Tile', B2:'tile', B3:'til~', B4:'TILER', B5:'Wall', B6:'10', B7:10,
  C1:40, C2:'50', C3:true, C4:60, C5:Error('#N/A'), C6:5, C7:6,
};
const calculate=formula=>evaluateExpression(formula,address=>{
  const value=cells[address];
  if(value instanceof Error)throw value;
  return value??null;
},{scalar:true});

test('01–02: numeric aggregation distinguishes literal arguments, references, empty text and true blanks',()=>{
  for(const [formula,result] of [
    ['=SUM(A1:A6)',20], ['=SUM(A1,A2,A3)',20], ['=SUM("10",TRUE,20)',31],
    ['=AVERAGE(A1:A6)',20], ['=AVERAGE(A1:A6,TRUE,"10")',31/3],
    ['=COUNT(A1:A10)',2], ['=COUNT(A7,1/0,3)',1], ['=COUNTA(A1:A10)',9],
    ['=COUNTA(A5,A6,"",A7,1/0)',4],
    ['=IF(A5=0,ROUND(-1.25,1),1/0)',-1.3], ['=-12.5%',-0.125], ['=ROUND(-2.675,2)',-2.68],
    ['=IFERROR(#REF!,99)',99], ['=IFERROR("#REF!",99)','#REF!'],
    ['=IF(A6=0,1,2)',2], ['=IF("10"=10,1,2)',2],
    ['=IF(A3,17)',17], ['=IF(A10,17)',false],
  ])assert.equal(calculate(formula),result,formula);
  assert.throws(()=>calculate('=SUM(A1:A10)'),/#N\/A/);
  assert.throws(()=>calculate('=SUM("x",1)'),/#VALUE!/);
});

test('03–04: case, wildcard escapes, numbers and errors follow matching and lookup rules',()=>{
  for(const [formula,result] of [
    ['=SUMIF(B1:B7,"tile",C1:C7)',40], ['=SUMIF(B1:B7,"Til*",C1)',100],
    ['=SUMIF(B1:B7,"til~~",C1:C7)',0], ['=SUMIF(B1:B7,10,C1:C7)',11],
    ['=SUMIFS(C1:C7,B1:B7,"til*",C1:C7,">45")',60],
    ['=COUNTIF(A1:A8,"")',2], ['=COUNTIF(A1:A8,">5")',1], ['=COUNTIF(A1:A8,0)',1],
    ['=INDEX(C1:C7,MATCH("Ti*R",B1:B7,0))',60], ['=MATCH("til~~",B1:B7,0)',3],
    ['=MATCH(10,B1:B7,0)',7], ['=MATCH("10",B1:B7,0)',6], ['=MATCH(FALSE,A1:A10,0)',10],
    ['=IFNA(INDEX(C1:C7,MATCH("missing",B1:B7,0)),"none")','none'],
    ['=XLOOKUP("Ti*R",B1:B7,C1:C7,,2)',60], ['=XLOOKUP("missing",B1:B7,C1:C7,"none")','none'],
  ])assert.equal(calculate(formula),result,formula);
  assert.throws(()=>calculate('=SUMIFS(C1:C6,B1:B7,"tile")'),/#VALUE!/);
  assert.throws(()=>calculate('=SUMIF(B1:B7,"wall",C1:C7)'),/#N\/A/);
});

test('05: worksheet-wide sums scan bounded cells and track whether a column changed',()=>{
  const formula="=SUM('내역'!$B:$B)";
  const addresses=[];
  assert.equal(evaluateExpression(formula,(address,sheet)=>{
    assert.equal(sheet,'내역');
    addresses.push(address);
    return address==='B2'?10:null;
  },{columnRangeEnd:sheet=>{assert.equal(sheet,'내역');return 4;}}),10);
  assert.deepEqual(addresses,['B1','B2','B3','B4']);
  const [reference]=formulaReferences('=SUM(B:B)');
  assert.equal(referencesWorksheetCell(reference,'B1048576'),true);
  assert.equal(referencesWorksheetCell(reference,'C8'),false);
});

test('03, 05: full-column criteria include unused rows and align ranges from sheets of different heights',()=>{
  const values={'첫 시트':{A1:'타일',A2:0},'둘째 시트':{B1:500,B6:200}};
  const calculateRange=formula=>evaluateExpression(formula,(address,sheet)=>values[sheet]?.[address]??null,{
    columnRangeEnd:sheet=>sheet==='첫 시트'?2:6,
  });
  assert.equal(calculateRange('=COUNTIF(\'첫 시트\'!A:A,"")'),1048574);
  assert.equal(calculateRange('=COUNTIF(\'첫 시트\'!A:A,"<>0")'),1048575);
  assert.equal(calculateRange('=SUMIF(\'첫 시트\'!A:A,"",\'둘째 시트\'!B1)'),200);
  assert.equal(calculateRange('=SUMIFS(\'둘째 시트\'!B:B,\'첫 시트\'!A:A,"타일")'),500);
  assert.equal(calculateRange('=COUNTIFS(\'첫 시트\'!A:A,"",\'둘째 시트\'!B:B,"")'),1048573);
});

test('05: recalculate across workbook sheets with blanks, empty-string formulas and numeric zero',()=>{
  const state=blankWorkbook('2026-07');
  state.basis=['a','b','c','d'].map(id=>({id,item_name:id,execution_labor:100,execution_quantity:10}));
  state.ledger={b:{previous:0},c:{previous:20},d:{previous:''}};
  state.expenses=[{id:'sum',amount:0},{id:'count',amount:0},{id:'counta',amount:0},{id:'average',amount:0}];
  patchWorkbookCells(state,'ledger',[{id:'a',key:'previous',value:'=""'}]);
  const amounts=['SUM','COUNT','COUNTA','AVERAGE'].map((name,i)=>({
    id:state.expenses[i].id,key:'amount',value:`=${name}('1.내역서'!$M:$M)`,
  }));
  patchWorkbookCells(state,'expenses',amounts);
  assert.deepEqual(state.expenses.map(row=>row.amount),[20,2,3,10]);
  const reopened=recalculateWorkbook(JSON.parse(JSON.stringify(state)));
  patchWorkbookCells(reopened,'ledger',[{id:'c',key:'previous',value:30}]);
  assert.deepEqual(reopened.expenses.map(row=>row.amount),[30,2,3,15]);
  assert.throws(()=>patchWorkbookCells(reopened,'expenses',[{id:'sum',key:'amount',value:"=SUM('missing'!A:A)"}]),/#REF!/);
});

test('01, 05: contract numeric strings remain numeric while apostrophe and explicit text format preserve text',()=>{
  const {rows,errors}=evaluateSheet([{
    contract_quantity:'20',contract_material:"'10",contract_labor:'=TRUE()',contract_expense:'10',
    _cells:{contract_expense:{numberFormat:'text'}},
    execution_quantity:'=COUNT(J1:M1)',execution_material:'=SUM(J:J)',execution_labor:'=SUM(J1:M2)',
  }]);
  assert.deepEqual(errors,[]);
  assert.equal(rows[0].execution_quantity,1);
  assert.equal(rows[0].execution_material,20);
  assert.equal(rows[0].execution_labor,20);
});

test('06: copied and exported ranges preserve relative, absolute and mixed references',()=>{
  assert.equal(shiftExpression('=SUM($A:$B)+$C1+C$2+G3+"B2"',2,3),'=SUM($A:$B)+$C3+F$2+J5+"B2"');
  assert.equal(shiftExpression('=SUM(A:$B)',2,3),'=SUM(D:$B)');
  assert.equal(shiftExpression('=A1+$B1+C$1+$D$1',-1,-1),'=#REF!+#REF!+B$1+$D$1');
  assert.equal(shiftExpression("=1e3+'팀''명'!A1",2,1),"=1e3+'팀''명'!B3");
  assert.equal(calculate(shiftExpression('=IFERROR(SUM(A:B),7)',0,-1)),7);
  assert.equal(shiftFormula('=SUM($A$1:B$2)+$C2+D$2',2,3),'=SUM($A$1:E$2)+$C4+G$2');
  assert.equal(translateExpression('=SUM($A$1:B$2,A$2:$A3)',address=>address),'SUM($A$1:B$2,A$2:$A3)');
});
