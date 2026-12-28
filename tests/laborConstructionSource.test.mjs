import test from 'node:test';
import assert from 'node:assert/strict';
import {buildConstructionSource,readConstructionSource,readConstructionRecords,QuantityLoadTimeout} from '../src/utils/laborConstructionSource.js';
import {packConstructionSource,restoreWorkbookConstruction} from '../src/utils/laborConstructionSnapshot.js';
const configs={'101동':{floors:2,unitsPerFloor:2,pilotiFloors:[1]}};
const q=(process_type,unit,quantity)=>({process_type,building:'101동',unit,quantity});
const timeout={code:'57014',message:'canceling statement due to statement timeout'};
function pagedClient(onPage) {
  return {from(table) {
    return {
      select(){return this},eq(){return this},order(){return this},in(){return Promise.resolve({data:[]})},
      range(start){return table==='labor_unit_quantities'?onPage(start):{data:[]}},
    };
  }};
}
test('only the timed-out quantity page is retried, with no duplicate rows',async()=>{
  const offsets=[];
  const records=await readConstructionRecords(pagedClient(start=>{
    offsets.push(start);
    if(!start)return {count:1001,data:Array.from({length:1000},(_,id)=>({id}))};
    return offsets.length===2?{error:timeout}:{data:[{id:1000}]};
  }),'용인');
  assert.deepEqual(offsets,[0,1000,1000]);
  assert.equal(records.unitQuantities.length,1001);
  assert.equal(records.unitQuantities.at(-1).id,1000);
});
test('persistent timeout stops after one retry and access errors never retry',async()=>{
  let calls=0;
  await assert.rejects(readConstructionRecords(pagedClient(()=>{calls++;throw timeout}),'용인'),
    e=>e instanceof QuantityLoadTimeout && e.message.includes('다시 불러와') && e.cause===timeout);
  assert.equal(calls,2);
  const denied={code:'42501',message:'조회 권한이 없습니다.'};
  await assert.rejects(readConstructionRecords(pagedClient(()=>{calls++;return {error:denied}}),'용인'),e=>e===denied);
  assert.equal(calls,3);
});
test('stored applied quantities keep zero, missing, process-specific values and construction dates',()=>{
 const result=buildConstructionSource({buildingConfigs:configs,documents:[],month:'2025-07',progress:[{...q('경량골조','201',0),status:'작업완료',completion_date:'2025-07-03'}],unitQuantities:[q('경량벽체','201',99),q('경량골조','201',12),q('경량석고','201',15),q('아트월','201',0),q('몰딩','201','71.0000'),q('단열','201',null)]});
 assert.equal(result.rowsByProcess.경량골조[0].quantity,12);
 assert.equal(result.rowsByProcess.경량석고[0].quantity,15);
 assert.equal(result.rowsByProcess.경량골조[0].status,'current');
 assert.equal(result.rowsByProcess.아트월[0].quantity,0);
 assert.equal(result.rowsByProcess.아트월[1].quantity,null);
 assert.equal(result.rowsByProcess.단열[0].quantity,null);
 assert.equal(result.rowsByProcess['1차몰딩'][0].quantity,71);
 assert.equal(result.rowsByProcess['2차몰딩'][0].measurementUnit,'M');
 assert.ok(result.quantityConfigured);
});
test('packed construction keeps the archive quantities, completion dates and household geometry',async()=>{
 const month='2025-09';
 const source=buildConstructionSource({buildingConfigs:configs,documents:[],month,
   progress:[{...q('합지','201',0),status:'작업완료',completion_date:'2025-09-15'}],
   unitQuantities:[q('합지','201',0),q('합지','202',null),q('단열','201',55)]});
 const sourceForDatabase=await packConstructionSource(source);
 assert.equal(sourceForDatabase.month,month);
 assert.equal(sourceForDatabase.encoding,'zip-json-v1');
 assert.ok(!Object.hasOwn(sourceForDatabase,'rowsByProcess'));
 const oldSnapshot={month,systemConstruction:source};
 assert.equal(await restoreWorkbookConstruction(oldSnapshot),oldSnapshot);
 const stored=JSON.parse(JSON.stringify({month,systemConstruction:sourceForDatabase}));
 assert.deepEqual(await restoreWorkbookConstruction(stored),JSON.parse(JSON.stringify(oldSnapshot)));
 await assert.rejects(restoreWorkbookConstruction({...stored,systemConstruction:{...sourceForDatabase,month:'2025-08'}}),/저장된 시공현황/);
});
test('quantity read batches subsequent pages and scopes every query to the selected project',async()=>{
 const calls=[];let pending=0,peak=0;const quantities=Array.from({length:3001},(_,i)=>({...q('아트월',String(i+201),i),id:i}));
 const client={from(table){const filters={};let withCount=false;const chain={select(_,options){withCount=options?.count==='exact';return chain},eq(key,value){filters[key]=value;return chain},in(){return chain},order(){return chain},range(start,end){calls.push({table,filters:{...filters},start,end});if(table!=='labor_unit_quantities')return Promise.resolve({data:[]});
 pending++;
 peak=Math.max(peak,pending);
 return Promise.resolve().then(()=>{
   pending--;
   return {data:quantities.slice(start,end+1),count:withCount?quantities.length:null};
 });},then(resolve){return Promise.resolve({data:[]}).then(resolve)}};return chain}};
 const result=await readConstructionSource(client,'선택 현장',configs,'2025-07');
 assert.equal(calls.filter(c=>c.table==='labor_unit_quantities').length,4);
 assert.equal(peak,3);
 assert.ok(calls.every(c=>c.filters.project_name==='선택 현장'));
 assert.equal(result.rowsByProcess.아트월[0].quantity,0);
});
