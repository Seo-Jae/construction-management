import assert from 'node:assert/strict';
import test from 'node:test';
import {changeWorksheetAreas,inWorksheetArea,nextWorksheetAreaCell,packWorksheetAreas,worksheetArea} from '../src/utils/workbookNavigation.js';

test('disjoint rectangles never select a cell in the gap and can deselect a cell inside an area',()=>{
  const range=worksheetArea({row:5,column:3},{row:3,column:1});
  const distant=[3,3,6,6];
  const areas=changeWorksheetAreas([range],distant);
  const picked=(ranges,row,column)=>ranges.some(area=>inWorksheetArea(area,{row,column}));
  assert.equal(picked(areas,3,5),false);
  assert.equal(picked(areas,3,6),true);
  const remaining=changeWorksheetAreas(areas,[4,4,2,2],true);
  assert.equal(picked(remaining,4,2),false);
  assert.equal(picked(remaining,3,2),true);
  assert.equal(picked(remaining,4,1),true);
  assert.equal(picked(remaining,5,2),true);
  assert.equal(picked(remaining,3,6),true);
});

test('copy compacts empty axes in Excel order and rejects a selection with interior holes',()=>{
  const packed=packWorksheetAreas([[4,5,5,6],[4,5,1,2]]);
  assert.deepEqual(packed.rows,[4,5]);
  assert.deepEqual(packed.columns,[1,2,5,6]);
  assert.deepEqual(packed.sourceAt(1,2),{row:5,column:5});
  assert.equal(packWorksheetAreas([[4,4,1,1],[5,5,2,2]]),null);
  assert.equal(packWorksheetAreas([[4,5,1,1],[4,4,2,2]]),null);
  assert.throws(()=>packWorksheetAreas([[1,1000,0,110]]),/셀 수를 초과/);
});

test('overlapping additions are counted once and still copy as one complete block',()=>{
  const areas=changeWorksheetAreas([[1,3,0,1]],[1,3,1,2]);
  const packed=packWorksheetAreas(areas);
  assert.deepEqual(packed.rows,[1,2,3]);
  assert.deepEqual(packed.columns,[0,1,2]);
  assert.deepEqual(areas,[[1,3,0,0],[1,3,1,2]]);
});

test('Tab goes across and Enter goes down before cycling into the next selected area',()=>{
  const areas=[[5,6,2,3],[9,9,5,5]];
  const cell={row:5,column:2};
  assert.deepEqual(nextWorksheetAreaCell(areas,cell,true,1,()=>true),{row:5,column:3});
  assert.deepEqual(nextWorksheetAreaCell(areas,cell,false,1,()=>true),{row:6,column:2});
  assert.deepEqual(nextWorksheetAreaCell(areas,cell,false,1,p=>p.row!==6),{row:5,column:3});
  assert.deepEqual(nextWorksheetAreaCell(areas,cell,true,-1,()=>true),{row:9,column:5});
});
