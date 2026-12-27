import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateWalls, changeWallLinks, wallTemplates, autoLinkWalls, matchWallProfile } from '../src/utils/materialWallTakeoff.js';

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
