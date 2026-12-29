import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {legacy,buildDirector,carry,reportDate,serialize,sunday,sourceOf,siteText} from '../src/utils/weeklyDirector.js';
import {weeklyWorkbook} from '../src/utils/weeklyDirectorExcel.js';
const template=fs.readFileSync(new URL('../public/templates/weekly-director.xlsx',import.meta.url));
const project=(project_name,start_date,end_date)=>({project_name,start_date,end_date});
const report={project_name:'용인',payload:{form:{specialCurrent:['협의'],progressCurrent:['천장']},nextWeekHighlights:['천장','협의']}};
const input={day:'2026-07-10',registry:[project('용인'),project('원주','2026-07-10','2026-07-10'),project('예정','2026-07-11'),project('종료',null,'2026-07-09')],reports:[report]};
test('active registry includes boundary dates, no artificial fallback; Korean week matches field keys',()=>{
  assert.equal(reportDate(sunday(input.day)),'2026-07-13');
  assert.deepEqual(buildDirector(input).sites.map(s=>s.name),['용인','원주']);
  assert.equal(buildDirector({...input,registry:[]}).sites.length,0);
});
test('director edits persist by name, independent of order, live sources and archive',()=>{
  const d=buildDirector(input);
  const snap=structuredClone(report);
  assert.deepEqual(sourceOf(report),{process:'천장',special:'협의'});
  d.sites[0].process='변경';
  d.sites[1].visible=false;
  d.sites.reverse();
  const saved=legacy(JSON.parse(JSON.stringify(serialize(d))));
  assert.deepEqual(buildDirector({...input,saved}).sites,d.sites);
  assert.deepEqual(buildDirector({...input,saved,archive:true,registry:[],reports:[]}),d);
  assert.deepEqual(report,snap);
  assert.equal(serialize(d).cellValues.C7,'변경');
});
test('late submissions refresh untouched drafts while preserving edited wording and weekly archives',()=>{
  const saved=buildDirector({...input,reports:[]});
  assert.equal(buildDirector({...input,saved}).sites[0].process,'천장');
  assert.equal(buildDirector({...input,saved,archive:true}).sites[0].process,'');
  saved.sites[0].process='수기 작성';
  assert.equal(buildDirector({...input,saved}).sites[0].process,'수기 작성');
});
test('previous week fills only blanks by name and preserves manual text and schedule',()=>{
  const d=buildDirector(input),p=structuredClone(d);
  p.sites.reverse();p.sites[0].process='기존';p.sites[1].process='이전';
  p.office.labor='신고';d.schedule[0]='금주';p.schedule[0]='전주';
  const c=carry(d,p);
  assert.deepEqual(c.sites.map(s=>s.process),['천장','기존']);
  assert.equal(c.schedule[0],'금주');assert.equal(c.office.labor,'신고');
  assert.equal(legacy({cellRows:{C7:['원문']},projectSettings:{displayProjectNames:['원주']}}).sites[0].process,'원문');
});
test('public template contains no prior reports',async()=>{
 const b=await new ExcelJS.Workbook().xlsx.load(template);
 b.worksheets[0].eachRow(r=>r.eachCell(c=>assert.equal(c.value,null)));
});
for(const n of [0,1,9,10,29,31])test('weekly xlsx '+n+' sites, print layout and seven-day schedule',async()=>{
 const d=buildDirector({...input,registry:Array.from({length:n},(_,i)=>project('현장'+i))});
 d.office.safety='점검 & <준비>';d.schedule[6]='휴무';d.design=n===10;
 if(n)d.sites[0].process='몰딩';
 const bytes=await weeklyWorkbook(template,d,'2026-07-13');
 const s=(await new ExcelJS.Workbook().xlsx.load(bytes)).worksheets[0],k=Math.max(0,n-29);
 assert.equal(s.name,'26.07.13');assert.equal(s.pageSetup.printArea,'A1:N'+(50+k));assert.equal(s.pageSetup.printTitlesRow,'6:6');
 assert.equal(s.pageSetup.orientation,'portrait');assert.equal(s.pageSetup.paperSize,9);
 const rows=s.getRows(7,35+k).filter(r=>!r.hidden);
 assert.deepEqual(rows.map(r=>r.getCell(2).value),d.sites.map(s=>s.name));
 if(n===9)assert.deepEqual(rows.map(r=>r.number),[31,32,34,36,37,38,39,40,41]);
 if(n)assert.equal(rows[0].getCell(3).value,siteText(d.sites[0]));
 assert.equal(s.getRow(48+k).hidden,!d.design);
 assert.equal(s.getCell('C'+(50+k)).text,d.office.safety);
 assert.equal(s.getCell('K'+(46+k)).text,'휴무');
 assert.equal(s.getCell('K'+(45+k)).value.toISOString().slice(0,10),'2026-07-19');
 assert.equal(s.getCell('M1').text,'대표이사');
});
