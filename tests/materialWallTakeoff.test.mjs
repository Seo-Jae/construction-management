import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateWalls, changeAllocation, persistedLinks, changeWallLinks, wallTemplates, autoLinkWalls, matchWallProfile } from '../src/utils/materialWallTakeoff.js';

// Yongin, revision 1. Shape assignments are illustrative, not site approvals.
const areas = [16137,1537,369,3823,21423,831,1331,262,10843,21346,10980,5445,3573,1968];
const shapes = [50,50,50,60,50,50,70,100,100,100,60,110,150,170];
const walls = areas.map((area,i) => ({ area: String(area), line: i + 12, unit: 'M2' }));
const spec = shape => ({
  id: String(shape), detail_category: 'C-STUD(' + shape + '형)',
  items: ['RUNNER','STUD'].map((type,i) => ({ item_name:'C-' + type + '(' + shape + '형) ㉿',
    unit: 'M', specification: shape + (i ? '*45*0.8T' : '*40*0.8T'), net_quantity:i ? '2.700000' : '0.800000' })),
});
const raw = [...new Set(shapes)].map(spec);
const templates = wallTemplates(raw, []);
const links = Object.fromEntries(walls.map((w,i) => [w.line, String(shapes[i])]));
const draft = { rate:0, runnerMM:3000, studMM:2600, links };

test('14 wall specifications total by profile without rounding stock pieces per row', () => {
  const result = calculateWalls(walls,templates,draft);
  assert.equal(result.linked,14);
  assert.deepEqual(result.total,{ area:99868, runner:79894.4, stud:269643.6, runnerCount:26633, studCount:103713 });
  assert.equal(result.rows[4].runner,17138.4);
  assert.equal(result.rows[4].stud,57842.1);
  assert.equal(result.summary[0].area,40297);
  assert.equal(result.summary[0].runnerCount,10746);
  assert.deepEqual(calculateWalls(walls, templates, JSON.parse(JSON.stringify(draft))).total,result.total);
});

test('unlinked preview is separate, bulk assignment replaces rather than adds, unlink stays local', () => {
  const initial = calculateWalls(walls, templates, {...draft,links:{}});
  assert.equal(initial.estimate.runner,79894.4);
  assert.equal(initial.total.runner,0);
  assert.equal(initial.summary.length,0);
  const assigned = changeWallLinks(links,[12,13],'60');
  assert.equal(links[12],'50');
  assert.deepEqual(changeWallLinks(assigned,[12,13],'60'),assigned);
  const result = calculateWalls(walls,templates,{...draft,links:assigned});
  assert.equal(result.total.runner,79894.4);
  assert.equal(result.summary.find(g=>g.id==='50').items.length,3);
  const partial = calculateWalls(walls,templates,{...draft,links: changeWallLinks(assigned,[12,13],'')});
  assert.equal(partial.linked,12);
  assert.equal(partial.total.runner,65755.2);
  assert.equal(partial.total.stud,221923.8);
});

test('actual rates are read per spec, markup applied exactly once, different rates suppress shared estimate', () => {
  const changed = spec(50);
  changed.items[0].net_quantity = 1.25;
  const actual = wallTemplates([changed, spec(60)],[]);
  const result = calculateWalls(walls,actual,{...draft,rate:5,runnerMM:2600});
  assert.equal(result.estimate,null);
  assert.equal(result.rows[0].runner,21179.8125);
  assert.equal(result.rows[0].stud,45748.395);
  assert.equal(result.rows[3].runner,3211.32);
  assert.equal(calculateWalls(walls,templates,{...draft,rate:5}).total.runner,83889.12);
  assert.equal(calculateWalls(walls,templates,{...draft,runnerMM:2600}).total.runnerCount,30732);
});

test('ambiguity, missing quantities and wrong units never yield a false zero or a duplicate', () => {
  const broken = spec(50);
  broken.items.push(broken.items[0]);
  const wrong = spec(60);
  wrong.items[0].unit='EA';
  assert.ok(wallTemplates([broken,wrong],[]).every(t=>!t.valid));
  const input = [0, null, '-2', 'NaN', '', '1,000'].map((area,i)=>({...walls[i],area}));
  input.push({...walls[6],unit:'EA'});
  const result = calculateWalls(input,templates,draft);
  assert.equal(result.total.area,1000);
  assert.equal(result.linked,1);
  assert.equal(result.estimate,null);
  assert.equal(result.unlinked.length,6);
});

test('master specification mismatch is displayed without modifying net rate', () => {
  const master = [{standard_name:'RUNNER 110형', specification:'0.8T 112*40',unit:'EA'},
    {standard_name:'STUD 110형', specification:'0.8T 110*45',unit:'EA'}];
  const [template]=wallTemplates([spec(110)],master);
  assert.equal(template.runner.mismatch,true);
  assert.equal(template.stud.mismatch,false);
  assert.equal(template.runner.net,.8);
});

test('Yongin wall boards narrow 14 finished widths to four exact one-profile matches', () => {
  const catalog = [30,50,60,65,70,75,80,90,100,110,120,125,130,140,150,160,170,180,200,210];
  const specs = catalog.map(n => {
    const s = spec(n);
    if (![110,120,125].includes(n)) s.items[0].specification=(n+2)+'*40*0.8T';
    return s;
  });
  const masters = catalog.slice(1).flatMap(n => [
    {standard_name:'RUNNER '+n+'형', specification:'0.8T '+(n+2)+'*40',unit:'EA'},
    {standard_name:'STUD '+n+'형', specification:'0.8T '+n+'*45',unit:'EA'},
  ]);
  const rates = wallTemplates(specs, masters);
  const labels = ['63T,방수석고12.5*1P,단열무','72T,석고,9.51P+12.51P,단열무',
    '75T,방수석고12.5*2P,단열무','80T석고12.5*2P,단열무','100T석고12.5*2P,단열무',
    '100T,석고12.5*2P,단열유','120T,석고12.5*2P,단열무','122T,석고,9.51P+12.51P,단열무',
    '150T,석고12.5*2P,단열무','150T,석고12.5*2P,단열유','85T,방균석고9.5+12.5*1P,방수석고12.51P,단열무',
    '135T,방균석고9.5+12.5*1P,방수석고12.51P,단열무','200T,석고9.5*2P,석고12.5*2P,단열유',
    '200T,방균석고9.5+12.5*1P,방수석고12.51P,단열유'];
  const site = walls.map((w,i)=>({...w,spec:labels[i]}));
  const actual = autoLinkWalls(site,rates,{});
  assert.deepEqual(actual,{13:'50',14:'50',18:'70',19:'100'});
  assert.deepEqual(autoLinkWalls(site,rates,{13:'70'}),{...actual,13:'70'});
  assert.deepEqual(autoLinkWalls(site,rates,actual),actual);
  assert.match(matchWallProfile(site[4],rates).reason,/50형 \/ 75형/);
  assert.match(matchWallProfile(site[0],rates).reason,/50\.5/);
  assert.equal(matchWallProfile({...site[0],spec:'스터드 110형'},rates).id,undefined);
  assert.equal(matchWallProfile({...site[0],spec:'C-STUD(70형)'},rates).id,'70');
  assert.equal(matchWallProfile({...site[1],unit:'EA'},rates).id,undefined);
  assert.equal(matchWallProfile(site[1],wallTemplates(specs,[...masters, masters[0]])).id,undefined);
  const result = calculateWalls(site,rates,{...draft,links:actual});
  assert.deepEqual(result.total,{area:3499,runner:2799.2,stud:9447.3,runnerCount:934,studCount:3636});
  assert.equal(result.unlinked.length,10);
  assert.deepEqual(result.summary.map(g=>[g.runnerCount,g.studCount]),[[509,1980],[355,1383],[70,273]]);
});

const twoFrames = spec(70);
twoFrames.detail_category = 'C-STUD(70형 더블)';
twoFrames.id = 'double';
twoFrames.items[0].net_quantity = 1.6;
twoFrames.items[1].net_quantity = 5.4;
const rates = wallTemplates([...raw,twoFrames], [
  ...[50,60,70,100].flatMap(n => ['RUNNER','STUD'].map((kind,i) => ({
    standard_name:kind+' '+n+'형', specification:'0.8T '+n+'*'+(i?45:40),unit:'EA',
  }))),
]);
const siteLinks = {13:'50',14:'50',15:'60',17:'60',18:'70',19:'100',20:'100',21:'100',23:'100',24:'double',25:'double'};

test('Yongin 200T double rate shares the 70 stock with the existing single rate', () => {
  const pair = calculateWalls(walls, rates, {...draft,links:{24:'double',25:'double'}});
  assert.deepEqual(pair.total,{area:5541,runner:8865.6,stud:29921.4,runnerCount:2956,studCount:11509});
  const all = calculateWalls(walls,rates,{...draft,links:siteLinks});
  assert.equal(all.linked,11);
  assert.deepEqual(all.unlinked.map(w=>w.line),[12,16,22]);
  assert.deepEqual(all.total,{area:51328,runner:45495.2,stud:153546.3,runnerCount:15168,studCount:59058});
  const group = all.summary.find(g => g.template.shape==='70');
  assert.deepEqual([group.area,group.runnerCount,group.studCount,group.lineCount],[6872,3311,12891,3]);
  assert.equal(group.subtotals.length,2);
  assert.equal(matchWallProfile({...walls[0],spec:'120T,석고12.5*2P,단열무'},rates).id,'70');
  assert.equal(matchWallProfile({...walls[0],spec:'C-STUD(70형 더블)'},rates).id,'double');
  assert.equal(matchWallProfile({...walls[0],spec:'200T 더블'},rates).id,undefined);
});

test('splits fill the balance, survive reload, preserve bulk actions, and count one wall only', () => {
  const split = changeAllocation([{id:'50',area:16137},{id:'60',area:''}],16137,0,{area:'11000.125'});
  assert.equal(split[1].area,5136.875);
  const saved = persistedLinks({...siteLinks,12:split});
  assert.equal(saved[12][0].area,11000.125);
  const params = {...draft,links:saved,rate:5};
  const result = calculateWalls(walls,rates,JSON.parse(JSON.stringify(params)));
  assert.equal(result.total.area,67465);
  assert.equal(result.linked,12);
  assert.deepEqual(result.rows[0].entries.map(e=>e.area),[11000.125,5136.875]);
  assert.equal(result.rows[0].runner,13555.08);
  assert.deepEqual(autoLinkWalls(walls,rates,saved)[12],saved[12]);
  assert.equal(changeWallLinks(saved,[12],'50')[12],'50');
  assert.deepEqual(changeWallLinks(saved,[12],''),siteLinks);
  const mixed = calculateWalls(walls,rates,{...draft,links:{12:[{id:'70',area:137},{id:'double',area:16000}]}});
  assert.equal(mixed.summary[0].lineCount,1);
  assert.equal(mixed.total.runner,25709.6);
});

test('an invalid split never contributes partial metres', () => {
  for (const [id,area] of [['60',5136],['60',5138],['50',5137],['60',0],['60',-10],['',5137],['expired',5137],['60','5137.0000001']]) {
    const links = {12:[{id:'50',area:11000},{id,area}]};
    const result = calculateWalls(walls,rates,{...draft,links});
    assert.ok(result.rows[0].problem);
    assert.equal(result.linked,0);
    assert.equal(result.total.area,0);
    assert.equal(result.summary.length,0);
  }
});

test('three profiles including a double keep their rates when the last allocation auto-fills', () => {
  const a = changeAllocation([{id:'50',area:'5000'},{id:'60',area:11137},{id:'double',area:''}],16137,1,{area:'10000'});
  assert.equal(a[2].area,1137);
  const result=calculateWalls(walls,rates,{...draft,links:persistedLinks({12:a})});
  assert.deepEqual(result.summary.map(g=>g.area),[5000,10000,1137]);
  assert.deepEqual([result.total.area,result.total.runner,result.total.stud],[16137,13819.2,46639.8]);
});
