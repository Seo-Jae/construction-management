import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanInsertedObject,parseInsertAddress,seriesFromRows,summarizeInsertedRows} from '../src/utils/laborWorkbookInsert.js';
import {restoreSheetSnapshot} from '../src/utils/laborSheetDocument.js';
import {emptyRow} from '../src/utils/laborSheetGrid.js';

test('inserted table survives document restore without converting numbers or dropping zero',()=>{
  const inserted={kind:'table',title:'검증',headers:['공종','수량'],rows:[['기타',0],['기타',12]]};
  const value={schema:1,zoom:90,rows:[{...emptyRow(),_cells:{item_name:{inserted,note:'기존 메모'}}}]};
  assert.deepEqual(restoreSheetSnapshot(value).rows[0]._cells.item_name,{inserted,note:'기존 메모'});
  assert.deepEqual(seriesFromRows(inserted.rows),[{label:'기타',value:0},{label:'기타',value:12}]);
  assert.deepEqual(summarizeInsertedRows(inserted.rows,0,1,'average'),[{label:'기타',value:6}]);
});

test('inserted images and links accept only embedded raster data and sheet cells',()=>{
  assert.equal(cleanInsertedObject({kind:'image',data:'https://example.test/image.png'}),null);
  assert.equal(cleanInsertedObject({kind:'image',data:'data:image/svg+xml;base64,AAAA'}),null);
  assert.equal(cleanInsertedObject({kind:'link',text:'https://example.test'}),null);
  assert.deepEqual(parseInsertAddress('aa10'),{column:26,row:10});
});
