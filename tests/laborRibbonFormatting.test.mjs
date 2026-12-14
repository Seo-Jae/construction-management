import assert from 'node:assert/strict';
import test from 'node:test';
import {formatCell,cellStyle,copyFormat,FORMAT_FIELDS} from '../src/utils/laborSheetFormatting.js';
import {restoreSheetSnapshot} from '../src/utils/laborSheetDocument.js';
import {emptyRow} from '../src/utils/laborSheetGrid.js';
test('Excel display formats keep raw values and blanks intact',()=>{
 const raw='1234567.25';
 assert.equal(formatCell(raw,{},true),'1,234,567.25');
 assert.equal(formatCell(raw,{numberFormat:'accounting',decimals:2},true),'₩   1,234,567.25');
 assert.equal(formatCell(-1200,{numberFormat:'accounting'}),'₩   (1,200)');
 assert.equal(formatCell(0,{numberFormat:'accounting'}),'₩   −');
 assert.equal(formatCell('',{numberFormat:'accounting'},true),'');
 assert.equal(formatCell('00123',{numberFormat:'accounting'},false),'00123');
 assert.equal(formatCell(.25,{numberFormat:'percent',decimals:1}),'25.0%');
 assert.equal(formatCell(1.125,{numberFormat:'fraction'}),'1 1/8');
 assert.equal(formatCell(1234,{numberFormat:'scientific'}),'1.23E+3');
 assert.equal(formatCell(.5,{numberFormat:'time'}),'12:00:00');
 assert.equal(formatCell(45292,{numberFormat:'date'}),'2024-01-01');
 assert.equal(raw,'1234567.25');
});
test('all ribbon formatting survives document serialization, painter excludes notes',()=>{
 const meta={font:'맑은 고딕',fontSize:32,bold:true,italic:true,underline:true,strike:true,color:'#123456',fill:'#abcdef',
  align:'center',vertical:'top',wrap:true,shrink:false,indent:2,border:'double',numberFormat:'accounting',decimals:3,
  condition:'lt',threshold:0,conditionFill:'#ffc7ce',note:'남겨둘 메모',noteVisible:true,
  symbol:'₩',thousands:true,negativeStyle:'parentheses',dateStyle:'yyyy.mm.dd',timeStyle:'h:mm:ss',
  customMask:'#,##0.000',orientation:45,direction:'ltr',script:'super',underlineStyle:'double',
  pattern:'stripe',patternColor:'#808080',borderTop:'1px solid #123456',borderRight:'1px dashed #123456',
  borderBottom:'3px double #555555',borderLeft:'none',borderDiagonalUp:'1px solid #123456',borderDiagonalDown:'none'};
 assert.deepEqual(Object.keys(meta).sort(),[...FORMAT_FIELDS].sort());
 const saved=restoreSheetSnapshot(JSON.parse(JSON.stringify({schema:1,rows:[{...emptyRow(),_cells:{item_name:meta}}]})));
 assert.deepEqual(saved.rows[0]._cells.item_name,meta);
 assert.equal(copyFormat(meta).note,undefined);
 assert.equal(copyFormat(meta).noteVisible,undefined);
 assert.equal(copyFormat({}).bold,'');
 assert.equal(cellStyle(meta).borderBottom,'3px double #555555');
});

test('conditional colors follow calculated value without changing saved base fill',()=>{const meta={fill:'#ffffff',condition:'lt',threshold:0,conditionFill:'#ffc7ce'};assert.equal(cellStyle(meta,-1).backgroundColor,'#ffc7ce');assert.equal(cellStyle(meta,1).backgroundColor,'#ffffff');assert.equal(cellStyle(meta,'').backgroundColor,'#ffffff');assert.equal(meta.fill,'#ffffff');});
