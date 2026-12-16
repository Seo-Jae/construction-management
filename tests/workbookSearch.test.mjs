import assert from 'node:assert/strict';
import test from 'node:test';
import {compareWorksheetSearchCells,matchesWorksheetSearchCell,worksheetSearchMatcher} from '../src/utils/workbookSearch.js';

test('worksheet search applies Excel wildcards, tilde escapes and entire-cell matching',()=>{
  assert.equal(worksheetSearchMatcher({term:'p?4',whole:true}).test('P04'),true);
  assert.equal(worksheetSearchMatcher({term:'p?4',whole:true,matchCase:true}).test('P04'),false);
  assert.equal(worksheetSearchMatcher({term:'p?4',whole:true}).test('AP04'),false);
  assert.equal(worksheetSearchMatcher({term:'수량~*'}).test('수량* 검토'),true);
  assert.equal(worksheetSearchMatcher({term:'수량~*'}).test('수량 10'),false);
  assert.equal(worksheetSearchMatcher({term:'A*B*Z',whole:true}).test('AbbB123Z'),true);
  assert.equal(worksheetSearchMatcher({term:'A*B*Z',whole:true}).test('A12BCZ!'),false);
  assert.equal(worksheetSearchMatcher({term:'~?~~'}).replace('검토?~ 완료','정리'),'검토정리 완료');
  assert.equal(worksheetSearchMatcher({term:'먹*김'}).replace('공종 먹 매 김 완료','먹매김'),'공종 먹매김 완료');
});

test('formula, display and note searches use the sheet input or display requested',()=>{
  const formula='=XLOOKUP("P99",$AW$5:$AW$9,$AX$5:$AX$9)';
  const code=worksheetSearchMatcher({term:'P99'});
  assert.equal(matchesWorksheetSearchCell(code,'input','#N/A',formula),true);
  assert.equal(matchesWorksheetSearchCell(code,'values','#N/A',formula),false);
  assert.equal(matchesWorksheetSearchCell(code,'notes','0','0','P99 환산 확인'),true);
  assert.equal(matchesWorksheetSearchCell(worksheetSearchMatcher({term:'#N/A'}),'values','#N/A',formula),true);
  assert.equal(matchesWorksheetSearchCell(worksheetSearchMatcher({term:'가상근로자'}),'input','가상근로자','w0'),true);
});

test('search traversal uses physical cell order with row or column priority',()=>{
  const cells=[{row:4,column:3},{row:5,column:1},{row:4,column:2}];
  const ordered=order=>[...cells].sort((a,b)=>compareWorksheetSearchCells(a,b,order));
  assert.deepEqual(ordered('rows'),[cells[2],cells[0],cells[1]]);
  assert.deepEqual(ordered('columns'),[cells[1],cells[2],cells[0]]);
});
