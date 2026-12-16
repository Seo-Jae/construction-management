import assert from 'node:assert/strict';
import test from 'node:test';
import {buildConstructionSource} from '../src/utils/laborConstructionSource.js';
import {constructionPaymentUnits} from '../src/utils/laborConstructionPayments.js';
import {createWorkbookQuantityExcel,readWorkbookQuantities} from '../src/utils/laborWorkbookExcel.js';
import {quantityKey,rebaseQuantityEdits,updateQuantityEdits,workbookQuantitySheet} from '../src/utils/laborWorkbookQuantities.js';

const config={
  buildingConfigs:{'101동':{floors:2,unitsPerFloor:2,pilotiFloors:[1]}},
  documents:[],progress:[],month:'2026-01',
  unitQuantities:[
    {building:'101동',unit:'201',process_type:'단열',quantity:22},
    {building:'101동',unit:'201',process_type:'합지',quantity:35},
    {building:'101동',unit:'201',process_type:'경량벽체',quantity:48},
  ],
};
const source=overrides=>buildConstructionSource({...config,...overrides});

test('workbook quantity edits use the existing rows, keep zero distinct from blank, and reach the exact map stage',()=>{
  const sheet=workbookQuantitySheet(source()),[home]=sheet.rows;
  assert.equal(home.id,'101동-201');
  assert.equal(sheet.rows.length,2);
  assert.equal(home[quantityKey('경량벽체')],48);
  assert.equal(home[quantityKey('단열')],22);
  const edits=updateQuantityEdits(sheet,config.unitQuantities,null,[
    {id:home.id,key:quantityKey('단열'),value:0},
    {id:home.id,key:quantityKey('경량골조'),value:48},
  ]);
  assert.equal(Object.keys(edits).length,1,'copying an unchanged inherited amount does not create a separate override');
  const changed=source({quantityEdits:edits});
  const row=process=>changed.rowsByProcess[process][0];
  assert.equal(row('단열').quantity,0);
  assert.equal(row('합지').quantity,35);
  assert.ok(!constructionPaymentUnits(changed).some(item=>item.process==='경량벽체'));
  assert.deepEqual(Object.values(rebaseQuantityEdits(null,edits)).map(({previous,quantity})=>[previous,quantity]),[[0,22]]);
  assert.throws(()=>updateQuantityEdits(sheet,config.unitQuantities,null,[
    {id:home.id,key:quantityKey('단열'),value:-1},
  ]),/0 이상/);
});

test('quantity spreadsheet import matches household and process headers and skips identical or blank values',async()=>{
  const view=workbookQuantitySheet(source());
  const workbook=createWorkbookQuantityExcel(view,'검증 현장');
  const sheet=workbook.worksheets[0];
  const column=view.columns.findIndex(item=>item.key===quantityKey('합지'))+1;
  sheet.getRow(5).getCell(column).value=42.375;
  const binary=await workbook.xlsx.writeBuffer();
  const changes=await readWorkbookQuantities({arrayBuffer:async()=>binary},view);
  assert.deepEqual(changes,[{id:'101동-201',key:quantityKey('합지'),value:42.375}]);
});
