import assert from 'node:assert/strict';
import test from 'node:test';
import {changeWorksheetAreas,inWorksheetArea,nextWorksheetAreaCell,packWorksheetAreas,worksheetArea,worksheetEntryArrow,worksheetF2TextMode,worksheetFormatShortcut,worksheetPageKey,worksheetPageDestination,worksheetPageScroll,worksheetTraversalKey} from '../src/utils/workbookNavigation.js';

test('plain arrows confirm direct cell entry without taking over text editing or formula references',()=>{
  assert.deepEqual(worksheetEntryArrow({key:'ArrowRight'},'1'),[0,1]);
  assert.deepEqual(worksheetEntryArrow({key:'ArrowDown'},'경비'),[1,0]);
  assert.equal(worksheetEntryArrow({key:'ArrowLeft'},'경비',true),null);
  assert.equal(worksheetEntryArrow({key:'ArrowRight'},'=sum(G13:'),null);
  assert.equal(worksheetEntryArrow({key:'ArrowRight',isComposing:true},'경'),null);
  assert.equal(worksheetEntryArrow({key:'ArrowRight',shiftKey:true},'경비'),null);
});

test('F2 switches between formula reference selection and caret movement while editing',()=>{
  assert.equal(worksheetF2TextMode('=SUM(H5:',false),true);
  assert.equal(worksheetF2TextMode('=SUM(H5:',true),false);
  assert.equal(worksheetF2TextMode('1000',false),true);
  assert.equal(worksheetF2TextMode('1000',true),true);
});

test('page shortcuts keep Ctrl and Meta combinations available for switching worksheets',()=>{
  assert.deepEqual(worksheetPageKey({key:'PageDown',altKey:false}),{horizontal:false,direction:1});
  assert.deepEqual(worksheetPageKey({key:'PageUp',altKey:true,shiftKey:true}),{horizontal:true,direction:-1});
  assert.equal(worksheetPageKey({key:'PageDown',ctrlKey:true}),null);
  assert.equal(worksheetPageKey({key:'PageUp',metaKey:true}),null);
  assert.equal(worksheetPageKey({key:'PageDown',isComposing:true}),null);
});

test('format shortcuts distinguish a style toggle, number formats and ordinary typing',()=>{
  assert.deepEqual(worksheetFormatShortcut({key:'B',ctrlKey:true},{bold:true}),{bold:false});
  assert.deepEqual(worksheetFormatShortcut({key:'5',ctrlKey:true}),{strike:true});
  assert.deepEqual(worksheetFormatShortcut({key:'!',code:'Digit1',ctrlKey:true,shiftKey:true}),
    {numberFormat:'number',decimals:2,thousands:true,negativeStyle:''});
  assert.deepEqual(worksheetFormatShortcut({key:'%',code:'Digit5',ctrlKey:true,shiftKey:true}),{numberFormat:'percent',decimals:0});
  assert.equal(worksheetFormatShortcut({key:'B',ctrlKey:true,altKey:true}),null);
  assert.equal(worksheetFormatShortcut({key:'B'}),null);
});

test('paging uses displayed cell sizes and skips hidden rows and columns',()=>{
  const axis={indices:[5,8,19,3],offsets:[0,20,65,95,220],extraFirst:20,extraCount:10,extraSize:30};
  assert.deepEqual(worksheetPageDestination(5,75,1,axis),{index:19,offset:65,end:95,delta:65});
  assert.deepEqual(worksheetPageDestination(5,75,1,{...axis,skip:index=>index===19}),{index:3,offset:95,end:220,delta:95});
  const merged={...axis,indices:[5,6,7,8],offsets:[0,48,96,144,192],skip:index=>index===6||index===8};
  assert.equal(worksheetPageDestination(5,132,1,merged).index,7);
  assert.deepEqual(worksheetPageDestination(20,150,-1,axis),{index:19,offset:65,end:95,delta:-155});
  assert.deepEqual(worksheetPageDestination(3,30,1,axis),{index:20,offset:220,end:250,delta:125});
  assert.deepEqual(worksheetPageDestination(29,180,1,axis),{index:29,offset:490,end:520,delta:0});
});

test('page scrolling accounts for frozen headings and keeps a wide target cell reachable',()=>{
  assert.equal(worksheetPageScroll(80,320,460,485,390,60),400);
  assert.equal(worksheetPageScroll(360,-220,100,120,390,60),40);
  assert.equal(worksheetPageScroll(0,220,190,900,390,60),130);
});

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

test('Enter and Tab wrap both ways within the selected rectangle and visit merged cells once',()=>{
  const areas=[[5,6,1,3]];
  const available=({row,column})=>column!==1||row!==6;
  const assertPath=(origin,keys,expected)=>{
    const path=keys.map(key=>{
      const traversal=worksheetTraversalKey(key);
      origin=nextWorksheetAreaCell(areas,origin,traversal.across,traversal.direction,available);
      return [origin.row,origin.column];
    });
    assert.deepEqual(path,expected);
  };
  assertPath({row:5,column:1},Array.from({length:6},()=>({key:'Enter'})),[[5,2],[6,2],[5,3],[6,3],[5,1],[5,2]]);
  assertPath({row:5,column:1},Array.from({length:6},()=>({key:'Tab',shiftKey:true})),[[6,3],[6,2],[5,3],[5,2],[5,1],[6,3]]);
  assert.deepEqual(nextWorksheetAreaCell([[5,6,1,1]],{row:5,column:1},true,1,()=>true),{row:6,column:1});
  assert.equal(worksheetTraversalKey({key:'Enter',ctrlKey:true}),null);
  assert.equal(worksheetTraversalKey({key:'Tab',altKey:true}),null);
});
