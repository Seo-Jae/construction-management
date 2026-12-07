import test from 'node:test';
import assert from 'node:assert/strict';
import {constructionGroups} from '../src/utils/laborConstructionLayout.js';
test('all buildings retain floor 1 and piloti without adding payable households',()=>{
 const configs={'101동':{floors:3,unitsPerFloor:2,pilotiFloors:[1]},'102동':{floors:2,unitsPerFloor:2,linePilotiFloors:{1:[1],2:[]},aliasUnits:{2:{2:1}}}};
 const rows=[{building:'101동',floor:2,unit:'201',quantity:10},{building:'102동',floor:1,unit:'102',quantity:4},{building:'102동',floor:2,unit:'201',quantity:5}];
 const groups=constructionGroups(rows,configs);
 assert.deepEqual(groups.map(g=>g.floors.map(f=>f[0])),[[3,2,1],[2,1]]);
 assert.ok(groups[0].floors.at(-1)[1].every(c=>c.type==='piloti'&&!c.record));
 assert.equal(groups[1].floors.at(-1)[1][0].type,'piloti');
 assert.equal(groups[1].floors.at(-1)[1][1].record.quantity,4);
 assert.equal(groups[1].floors[0][1][0].span,2);
 assert.equal(groups[1].floors[0][1][0].record.unit,'201');
 assert.equal(rows.length,3);
});
