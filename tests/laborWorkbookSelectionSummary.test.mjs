import assert from 'node:assert/strict';
import test from 'node:test';
import {formatSelectionNumber,selectionCellValue,summarizeSelection} from '../src/utils/workbookSelectionSummary.js';

const stats=(...values)=>summarizeSelection(visit=>values.forEach(visit));

test('range summary counts text and errors, excludes blanks, and averages numeric results',()=>{
  assert.deepEqual(stats(0,3,'항목','#DIV/0!','',null,undefined),{count:4,sum:3,average:1.5});
  assert.deepEqual(stats('노임','경비',''),{count:2,sum:null,average:null});
  assert.deepEqual(stats(0,''),{count:1,sum:0,average:0});
  assert.equal(stats(4),null);
  assert.equal(stats('',''),null);
});

test('numeric worksheet columns accept stored numeric text without counting labels as numbers',()=>{
  assert.equal(selectionCellValue('1,250.75',true),1250.75);
  assert.equal(selectionCellValue('1,250.75',false),'1,250.75');
  assert.equal(selectionCellValue('  ',true),'  ');
  assert.equal(selectionCellValue('12,345,678',true),12345678);
  assert.equal(selectionCellValue('01-001',true),'01-001');
  assert.equal(selectionCellValue('12,34',true),'12,34');
  assert.deepEqual(stats(0.1,0.2,0.3),{count:3,sum:0.6,average:0.6/3});
});

test('selection display rounds fractional values to at most two digits',()=>{
  const summary=stats(1000,1000,1001);
  assert.equal(formatSelectionNumber(summary.average),'1,000.33');
  assert.equal(formatSelectionNumber(summary.sum),'3,001');
  assert.equal(formatSelectionNumber(-1.5),'-1.5');
});
