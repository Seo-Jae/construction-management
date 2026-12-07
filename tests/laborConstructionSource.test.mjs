import test from 'node:test';
import assert from 'node:assert/strict';
import {buildConstructionSource,readConstructionSource} from '../src/utils/laborConstructionSource.js';
const configs={'101동':{floors:2,unitsPerFloor:2,pilotiFloors:[1]}};
const q=(process_type,unit,quantity)=>({process_type,building:'101동',unit,quantity});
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
test('quantity read paginates and scopes every query to the selected project',async()=>{
 const calls=[];const quantities=Array.from({length:1001},(_,i)=>({...q('아트월',String(i+201),i),id:i}));
 const client={from(table){const filters={};const chain={select(){return chain},eq(key,value){filters[key]=value;return chain},in(){return chain},order(){return chain},range(start,end){calls.push({table,filters:{...filters},start,end});return Promise.resolve({data:table==='labor_unit_quantities'?quantities.slice(start,end+1):[]})},then(resolve){return Promise.resolve({data:[]}).then(resolve)}};return chain}};
 const result=await readConstructionSource(client,'선택 현장',configs,'2025-07');
 assert.equal(calls.filter(c=>c.table==='labor_unit_quantities').length,2);
 assert.ok(calls.every(c=>c.filters.project_name==='선택 현장'));
 assert.equal(result.rowsByProcess.아트월[0].quantity,0);
});
