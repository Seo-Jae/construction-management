import test from 'node:test';
import assert from 'node:assert/strict';
import {extraKey,extraExtent,extraCellReader,moveExtraFormRows,updateExtraCells} from '../src/utils/workbookExtras.js';
import {restoreSheetSnapshot} from '../src/utils/laborSheetDocument.js';

const form={firstRow:4,lastRow:8,columnCount:20,rowKey:row=>row};

test('outside addresses extend to exactly 1,000 additional rows and columns',()=>{
  assert.equal(extraKey(4,19,form),null);
  assert.equal(extraKey(3,20,form),null);
  assert.equal(extraKey(8,1019,form),'["right",8,999]');
  assert.equal(extraKey(1008,1019,form),'["bottom",999,1019]');
  assert.equal(extraKey(1009,0,form),null);
  assert.equal(extraKey(9,1020,form),null);
  const cells=updateExtraCells({},[{key:extraKey(1008,1019,form),value:'검증'}]);
  assert.deepEqual(extraExtent(cells,20),{rows:1000,columns:1000});
  assert.deepEqual(extraExtent(updateExtraCells(cells,[{key:extraKey(1008,1019,form),value:''}]),20),{rows:0,columns:0});
});

test('auxiliary formulas reference official amounts and preserve auxiliary text on restore',()=>{
  const cells=updateExtraCells({},[
    {key:extraKey(4,20,form),value:'=J4*10%'},
    {key:extraKey(4,21,form),value:'=U4+100'},
    {key:extraKey(9,0,form),value:'검토 메모'},
  ]);
  const read=extraCellReader(cells,form,(row,column)=>row===4&&column===9?200000:'');
  assert.equal(read(4,20),20000);
  assert.equal(read(4,21),20100);
  assert.equal(read(9,0),'검토 메모');
  const restored=restoreSheetSnapshot({schema:1,rows:Array.from({length:5},()=>({})),extraCells:cells});
  assert.equal(restored.extraCells['["bottom",0,0]'].value,'검토 메모');
  assert.equal(restored.extraCells['["right",4,0]'].value,'=J4*10%');
});

test('row-specific notes move with inserted or removed contract rows and cycles are reported',()=>{
  const cells=updateExtraCells({},[
    {key:extraKey(5,20,form),value:'=U5'},
    {key:extraKey(6,20,form),value:'품목별 메모'},
    {key:extraKey(9,0,form),value:'아래쪽'},
  ]);
  assert.equal(extraCellReader(cells,form,()=>0)(5,20),'#CYCLE!');
  const moved=moveExtraFormRows(cells,5,1,2);
  assert.equal(moved['["right",5,0]'],undefined);
  assert.equal(moved['["right",7,0]'].value,'품목별 메모');
  assert.equal(moved['["bottom",0,0]'].value,'아래쪽');
});
