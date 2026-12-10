import test from 'node:test';
import assert from 'node:assert/strict';
import {cellStyle,copyFormat,formatCell} from '../src/utils/laborSheetFormatting.js';
import {customMaskFormat,resolveFormatPatch} from '../src/utils/workbookCellFormat.js';
import {restoreSheetSnapshot} from '../src/utils/laborSheetDocument.js';

test('format options preserve numeric values and support symbols, grouping and masks',()=>{
  assert.equal(formatCell(1250,{numberFormat:'accounting',symbol:'',decimals:2}),'1,250.00');
  assert.equal(formatCell(-1250,{numberFormat:'number',thousands:false,decimals:0,negativeStyle:'parentheses'}),'(1250)');
  assert.equal(formatCell(0,{numberFormat:'comma'}),'-');
  assert.equal(customMaskFormat(0.125,'0.00%'),'12.50%');
  assert.equal(customMaskFormat(1012345678,'000-0000-0000'),'010-1234-5678');
  assert.equal(customMaskFormat(46001,'yyyy.mm.dd'),'2025.12.10');
  assert.equal(customMaskFormat(0.625,'오전/오후 h:mm'),'오후 3:00');
  assert.equal(customMaskFormat(123,'invalid'),null);
});

test('outline and inner styles resolve per edge and survive contract restore',()=>{
  const outline='2px solid #002060',inner='1px dotted #555555';
  const format=resolveFormatPatch({orientation:45,pattern:'stripe',patternColor:'#aaaaaa',
    borderPlan:{top:outline,left:outline,right:outline,bottom:outline,innerRows:inner,innerColumns:inner}},
  {top:true,left:true,right:false,bottom:false});
  assert.equal(cellStyle(format).borderTop,outline);
  assert.equal(cellStyle(format).borderRight,inner);
  const restored=restoreSheetSnapshot({schema:1,rows:[{item_name:'시험',_cells:{item_name:{...format,note:'내용',noteVisible:true}}}]});
  const metadata=restored.rows[0]._cells.item_name;
  assert.equal(metadata.borderBottom,inner);
  assert.equal(metadata.orientation,45);
  assert.equal(metadata.noteVisible,true);
  assert.equal(copyFormat(metadata).noteVisible,undefined);
});

test('reapplying all borders replaces cleared edges and restores interior lines',()=>{
  const first={top:true,left:true,right:false,bottom:false};
  const next={top:false,left:false,right:true,bottom:true};
  const cleared=resolveFormatPatch({borderPlan:{reset:true}},first);
  const firstStyle=cellStyle({...cleared,...resolveFormatPatch({border:'all'},first)});
  const nextStyle=cellStyle({...cleared,...resolveFormatPatch({border:'all'},next)});
  assert.equal(firstStyle.borderBottom,'1px solid #555555');
  assert.equal(firstStyle.borderRight,'1px solid #555555');
  assert.equal(nextStyle.borderTop,'1px solid transparent');
  assert.equal(nextStyle.borderLeft,'1px solid transparent');
});
