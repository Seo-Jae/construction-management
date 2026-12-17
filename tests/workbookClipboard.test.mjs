import test from 'node:test';
import assert from 'node:assert/strict';
import {clipboardTsv,pasteGrid,pastedColumnWidths,readWorkbookCopy,rememberCopy} from '../src/components/workbookClipboard.js';
import {excelR1C1ToA1} from '../src/components/excelClipboard.js';
import {parseTsv} from '../src/utils/laborSheetGrid.js';
import {blankWorkbook,ledgerRows} from '../src/utils/laborWorkbook.js';
import {cellFormula,patchWorkbookCells,recalculateWorkbook,workbookFormulaReferences} from '../src/utils/laborWorkbookCells.js';

function clip(formulas,values=formulas,formats){
  return {clip:{text:clipboardTsv(formulas),values:clipboardTsv(values),formats,origin:{row:2,column:1}}};
}

const point=(row,column)=>(r,c)=>({row:row+r,column:column+c});
const output=grid=>grid.map(line=>line.map(({value})=>value));

test('clipboard text preserves plain numbers and escapes only fields that need it',()=>{
  const matrix=[['20','검증'],['탭\t포함','따옴표 "']],
    text=clipboardTsv(matrix);
  assert.equal(text,'20\t검증\n"탭\t포함"\t"따옴표 """');
  assert.deepEqual(parseTsv(text),matrix);
});

test('Excel pastes the first block when the selection cannot fit complete repeats',()=>{
  const source=clip([['11','22'],['33','44']]);
  const original=[['11','22'],['33','44']];
  for(const [height,width] of [[1,1],[5,1],[1,5],[3,5]]){
    assert.deepEqual(output(pasteGrid(source,'values',height,width,point(5,9))),original);
  }
  assert.deepEqual(output(pasteGrid(source,'values',4,6,point(5,9))),[
    ['11','22','11','22','11','22'],
    ['33','44','33','44','33','44'],
    ['11','22','11','22','11','22'],
    ['33','44','33','44','33','44'],
  ]);
});

test('ordinary and selective paste distinguish formulas, calculated values, and formatting',()=>{
  const fmt={bold:true,fill:'#EA5938',numberFormat:'comma',decimals:2};
  const source=clip([['=A2+$A$2+A$2+$A2']],[['40']],[[fmt]]);
  const paste=mode=>pasteGrid(source,mode,2,2,point(5,9));
  const repeated=[['=I5+$A$2+I$2+$A5','=J5+$A$2+J$2+$A5'],['=I6+$A$2+I$2+$A6','=J6+$A$2+J$2+$A6']];
  assert.deepEqual(output(paste('all')),repeated);
  assert.deepEqual(output(paste('formulas')),repeated);
  assert.equal(paste('formulas')[0][0].format,undefined);
  assert.deepEqual(paste('all')[1][1].format,fmt);
  assert.deepEqual(output(paste('values')),[['40','40'],['40','40']]);
  assert.equal(paste('values')[0][0].format,undefined);
  assert.deepEqual(paste('formats')[1][1],{value:undefined,format:fmt});
  assert.deepEqual(paste('numbers')[1][1],{value:'40',format:{numberFormat:'comma',decimals:2}});
});

test('Paste Special transfers the requested notes, borders, or source widths',()=>{
  const format={fill:'#223344',border:'all',borderTop:'1px solid #112233',borderDiagonalUp:'1px solid #554433'};
  const source=clip([['=A2*2','4']],[['30','4']],[[format,{}]]);
  source.clip.notes=[[{note:'작업 구간',noteVisible:true}]];
  source.clip.widths=[125,92];
  const addressAt=point(5,9);
  const paste=mode=>pasteGrid(source,mode,1,1,addressAt);
  assert.deepEqual(paste('valuesFormats')[0][0],{value:'30',format});
  assert.deepEqual(paste('noBorders')[0][0],{
    value:'=I5*2',format:{fill:'#223344',note:'작업 구간',noteVisible:true},
  });
  assert.deepEqual(paste('notes')[0][0],{value:undefined,format:{note:'작업 구간',noteVisible:true}});
  const widths=paste('widths');
  assert.deepEqual(output(widths),[[undefined,undefined]]);
  assert.deepEqual(pastedColumnWidths([{block:widths,addressAt}]),[[9,125],[10,92]]);
  const withWidths=paste('withWidths');
  assert.equal(withWidths[0][0].value,'=I5*2');
  assert.deepEqual(pastedColumnWidths([{block:withWidths,addressAt}]),[[9,125],[10,92]]);
});

test('skip blanks preserves empty targets while still pasting formulas that return empty text',()=>{
  const source=clip([['10','','=""']],[['10','','']],[[{}, {bold:true}, {italic:true}]]);
  const paste=options=>pasteGrid(source,options,1,1,point(5,9));
  assert.deepEqual(paste({mode:'values',skipBlanks:true})[0],[
    {value:'10',format:undefined},{value:undefined,format:undefined},{value:'',format:undefined},
  ]);
  assert.deepEqual(paste({mode:'all',skipBlanks:true})[0],[{
    value:'10',format:{},
  },{value:undefined,format:undefined},{value:'=""',format:{italic:true}}]);
});

test('Paste Special arithmetic uses source values and keeps destination formulas in formula modes',()=>{
  const source=clip([['=A2+2','4']],[['4','4']]);
  const addressAt=point(5,9);
  const destination=()=>({value:12,input:'=A1*3'});
  const paste=(operation,mode='values')=>pasteGrid(source,{mode,operation},1,1,addressAt,undefined,{readDestination:destination});
  assert.deepEqual(output(paste('add')),[['16','16']]);
  assert.deepEqual(output(paste('subtract')),[['8','8']]);
  assert.deepEqual(output(paste('multiply')),[['48','48']]);
  assert.deepEqual(output(paste('divide')),[['3','3']]);
  assert.deepEqual(output(paste('add','formulas')),[['=(A1*3)+(I5+2)','=(A1*3)+4']]);
});

test('transpose matches Windows Excel for relative refs, internal mixed refs and external anchors',()=>{
  const source=clip([['10','=B2+$B$2+B$2+$B2+D4+$D$4+D$4+$D4'],['20','']]);
  assert.deepEqual(output(pasteGrid(source,'transpose',4,4,point(5,9))),[
    ['10','20','10','20'],
    ['=J5+$J$5+$J5+J$5+L7+$D$4+D$4+$D4','','=L5+$L$5+$L5+L$5+N7+$D$4+D$4+$D4',''],
    ['10','20','10','20'],
    ['=J7+$J$7+$J7+J$7+L9+$D$4+D$4+$D4','','=L7+$L$7+$L7+L$7+N9+$D$4+D$4+$D4',''],
  ]);
  assert.deepEqual(output(pasteGrid(clip([['11'],['22'],['33']]),'transpose',1,1,point(10,9))),[['11','22','33']]);
});

test('linked paste uses the original sheet and skips the covered half of a payroll cell',()=>{
  const state=blankWorkbook('2025-11');
  state.workers=[{id:'w',name:'가상 근로자'}];
  state.payroll=[{id:'p',workerId:'w',rate:150000,days:[2]}];
  state.basis=[{id:'item',execution_quantity:10,execution_labor:150000}];
  const scope={workbook:{},month:state.month};
  const name=workbookFormulaReferences(state).sheetName('payroll');
  const source=clip([['2'],['']]);
  const start={row:5,column:39};
  Object.assign(source.clip,{
    worksheet:{...scope,sheet:'payroll',referenceName:name},
    origin:start,
    sourceAt:r=>({...start,row:start.row+r,covered:r===1}),
  });
  const worksheet={...scope,sheet:'ledger'};
  const block=output(pasteGrid(source,'link',1,1,point(4,14),{}, {worksheet}));
  assert.deepEqual(block,[["='일용노무비명세서'!$AN$5"],[undefined]]);
  patchWorkbookCells(state,'ledger',[{id:'item',key:'current',value:block[0][0]}]);
  assert.equal(ledgerRows(state)[0].currentAmount,300000);
  patchWorkbookCells(state,'payroll',[{id:'p',key:'day0',value:3}]);
  assert.equal(ledgerRows(state)[0].currentAmount,450000);
  const reopened=recalculateWorkbook(JSON.parse(JSON.stringify(state)));
  assert.equal(cellFormula(reopened,'ledger','item','current'),block[0][0]);
  assert.equal(ledgerRows(reopened)[0].current,3);
});

test('linked paste stays inside one month and uses local references on the same sheet',()=>{
  const source=clip([['1'],['']]);
  const worksheet={workbook:{},month:'2025-11',sheet:'ledger',referenceName:'내역서'};
  source.clip.worksheet=worksheet;
  const paste=(target,data=source)=>output(pasteGrid(data,'link',1,1,point(5,9),{}, {worksheet:target}));
  assert.deepEqual(paste({...worksheet}),[['=$B$2'],['=$B$3']]);
  assert.throws(()=>paste({...worksheet,month:'2025-10'}),/같은 작성월/);
  assert.throws(()=>paste({...worksheet,workbook:{}}),/같은 문서/);
  assert.throws(()=>paste(worksheet,{text:'1'}),/원본 시트의 셀/);
});

test('native Excel paste shifts relative and mixed references without shifting absolute addresses',()=>{
  const source={text:'39\n41',binary:{
    row:2,column:2,height:2,width:1,
    formulas:[[0,0,'=B2+$A$1+B$3+$B3'],[1,0,'=B3+$B$2+B$2+$B2']],
    numberMasks:[[0,0,'#,##0.00']],
  }};
  const expected=[['=G8+$A$1+G$3+$B9'],['=G9+$B$2+G$2+$B8']];
  assert.deepEqual(output(pasteGrid(source,'all',1,1,point(8,7))),expected);
  assert.deepEqual(output(pasteGrid(source,'formulas',1,1,point(8,7))),expected);
  assert.deepEqual(output(pasteGrid(source,'values',1,1,point(8,7))),[['39'],['41']]);
  assert.deepEqual(pasteGrid(source,'formats',1,1,point(8,7))[0][0],{
    value:undefined,format:{numberFormat:'comma',decimals:2},
  });
  assert.equal(excelR1C1ToA1('=RC[-1]+R1C1+R3C[-1]+R[1]C2',{row:8,column:7}),expected[0][0]);
  assert.equal(excelR1C1ToA1('=IF(RC[-1]>0,"R1C1",\'R2C2\'!R2C3)',{row:8,column:7}),
    '=IF(G8>0,"R1C1",\'R2C2\'!$C$2)');
  assert.equal(excelR1C1ToA1('=RC[-1]',{row:1,column:0}),'=#REF!');
});

test('a different clipboard with the same display text cannot reuse stale workbook styles after focus leaves',async()=>{
  const listeners=new Map();
  const win={
    crypto:{randomUUID:()=> 'local-copy-token'},MutationObserver:class{observe(){} disconnect(){}},
    addEventListener:(key,fn)=>listeners.set(key,fn),
    removeEventListener:key=>listeners.delete(key),
  };
  const view={ownerDocument:{defaultView:win},querySelectorAll:()=>[]};
  rememberCopy(view,'10','10',{readFormat:()=>({bold:true}),start:{row:2,column:1}});
  const data=token=>({getData:type=>type==='text/plain'?'10':type==='application/x-labor-workbook-copy'?token:''});
  assert.ok((await readWorkbookCopy(win,data(''))).clip);
  listeners.get('blur')();
  assert.ok((await readWorkbookCopy(win,data('local-copy-token'))).clip);
  assert.deepEqual(await readWorkbookCopy(win,data('')),{text:'10',html:''});
});
