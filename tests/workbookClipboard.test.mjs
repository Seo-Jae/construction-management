import test from 'node:test';
import assert from 'node:assert/strict';
import {clipboardTsv,pasteGrid,readWorkbookCopy,rememberCopy} from '../src/components/workbookClipboard.js';
import {excelR1C1ToA1} from '../src/components/excelClipboard.js';
import {parseTsv} from '../src/utils/laborSheetGrid.js';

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
  rememberCopy(view,'10','10',()=>({bold:true}),{row:2,column:1});
  const data=token=>({getData:type=>type==='text/plain'?'10':type==='application/x-labor-workbook-copy'?token:''});
  assert.ok((await readWorkbookCopy(win,data(''))).clip);
  listeners.get('blur')();
  assert.ok((await readWorkbookCopy(win,data('local-copy-token'))).clip);
  assert.deepEqual(await readWorkbookCopy(win,data('')),{text:'10',html:''});
});
