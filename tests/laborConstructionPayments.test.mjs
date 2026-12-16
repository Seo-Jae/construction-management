import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankWorkbook,paymentResult,validateWorkbook} from '../src/utils/laborWorkbook.js';
import {patchWorkbookCells,upgradeProcessReportWorksheet} from '../src/utils/laborWorkbookCells.js';
import {workbookView} from '../src/utils/laborWorkbookViews.js';
import {monthlyLaborPaymentGroups,monthlyLaborPaymentMap,monthlyLaborPaymentTargets} from '../src/utils/laborPaymentReview.js';
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';
import {constructionAssignmentKey,constructionProcessGroups,withRequiredConstructionProcesses} from '../src/utils/laborConstructionLayout.js';
import {applyConstructionPaymentAmounts,closedConstructionPayments,removeConstructionPayments,setConstructionTeam,constructionPaymentUnits,constructionPaymentKeys,constructionPaymentScope,constructionPaymentBasis,constructionPaymentTotals}
  from '../src/utils/laborConstructionPayments.js';

const record=(unit,status,quantity)=>({building:'101',unit,status,quantity,measurementUnit:'M2'});
const standaloneInsulation='단열재 붙이기';
const units=constructionPaymentUnits({rowsByProcess:{
  [standaloneInsulation]:[record('101','current',22),record('102','current',null),record('103','previous',12),record('104','current',17)],
  합지:[record('101','current',35)],
  미등록공정:[record('101','current',90)],
}});
const key=(unit,process=standaloneInsulation)=>constructionAssignmentKey({building:'101',unit},process);
const selected=new Set([key('101'),key('102'),key('103')]);
function setup(){
  const state=blankWorkbook('2026-02');
  state.teams=[{id:'a',process:'P02',name:'단열팀'},{id:'b',process:'P04',name:'합지팀'}];
  setConstructionTeam(state,key('101'),'a',state.month);
  setConstructionTeam(state,key('102'),'a',state.month);
  setConstructionTeam(state,key('101','합지'),'b',state.month);
  return state;
}
const scope=(state,selection)=>constructionPaymentScope(units,selection,state);
const update=(line,fields)=>({id:line.id,signature:line.signature,...fields});

test('company process groups retain site steps and pay a newly linked step against its company code',()=>{
  const links=new Map([['현장 몰딩 마감','P11'],['바닥먹','P20'],['연결 오류','P99']]);
  const steps=['1차몰딩','허리먹','경량석고','경량골조','바닥먹','2차몰딩','현장 몰딩 마감','합지석고','단열재 붙이기','연결 오류','미등록','constructor'];
  const {groups,unlinked}=constructionProcessGroups(steps,links);
  assert.deepEqual(groups.map(({code,details})=>[code,details]),[
    ['P01',['허리먹','바닥먹']],['P02',['단열재 붙이기']],['P04',['합지석고']],
    ['P05',['경량석고','경량골조']],['P11',['1차몰딩','2차몰딩','현장 몰딩 마감']],
  ]);
  assert.equal(groups[2].label,'합지(단열+석고)');
  assert.deepEqual(unlinked,['연결 오류','미등록','constructor']);

  const state=blankWorkbook('2026-02');
  state.teams=[{id:'a',process:'P11',name:'몰딩팀'}];
  const source={rowsByProcess:{'1차몰딩':[record('101','current',12)],'현장 몰딩 마감':[record('101','previous',22)]}};
  const siteKey=key('101','현장 몰딩 마감');
  setConstructionTeam(state,siteKey,'a',state.month);
  const monthUnits=constructionPaymentUnits(source,links);
  const selection=new Set([siteKey]);
  const [line]=constructionPaymentScope(monthUnits,selection,state).lines;
  assert.deepEqual(line.keys,[siteKey]);
  applyConstructionPaymentAmounts(state,monthUnits,selection,[update(line,{unit:'세대',rate:'50,000'})]);
  assert.deepEqual(state.payments.map(row=>[row.process,constructionPaymentKeys(row),paymentResult(row).gross]),
    [['P11',[siteKey],50000]]);
});

test('P04 includes both phases and keeps standalone P02 and P03 separate',()=>{
  const gypsum='석고보드 붙이기';
  const insulation={...record('101','current',22),id:'101-101',floor:1,unitType:'84A',date:'2026-02-04'};
  const source={processes:['단열'],rowsByProcess:{단열:[insulation]}};
  const view=withRequiredConstructionProcesses(source);
  assert.deepEqual(source.processes,['단열']);
  const {groups}=constructionProcessGroups(view.processes);
  assert.deepEqual(groups.map(group=>[group.code,group.details]),[['P02',[standaloneInsulation]],['P03',[gypsum]],['P04',['단열','합지']]]);
  assert.equal(view.rowsByProcess.단열[0].quantity,22);
  assert.equal(view.rowsByProcess[standaloneInsulation][0].quantity,null);
  assert.equal(view.rowsByProcess[standaloneInsulation][0].date,'');
  assert.equal(view.rowsByProcess.합지[0].quantity,null);
  const [projected]=view.rowsByProcess[gypsum];
  assert.deepEqual([projected.id,projected.floor,projected.unitType,projected.quantity,projected.status,projected.date],
    ['101-101',1,'84A',null,'pending','']);
  assert.equal(constructionPaymentUnits(view).find(unit=>unit.process===gypsum).code,'P03');

  const laminate={...record('101','previous',35),date:'2026-01-28'};
  const existing={processes:[standaloneInsulation,gypsum,'단열','합지'],rowsByProcess:{
    [standaloneInsulation]:[record('101','current',70)],[gypsum]:[record('101','current',84)],단열:[insulation],합지:[laminate],
  }};
  assert.equal(withRequiredConstructionProcesses(existing),existing);
  assert.deepEqual(constructionPaymentUnits(existing).map(entry=>[entry.code,entry.process,entry.unit.quantity]),
    [['P02',standaloneInsulation,70],['P03',gypsum,84],['P04','단열',22],['P04','합지',35]]);
  const laminateOnly={processes:['합지'],rowsByProcess:{합지:[laminate]}};
  const fromLaminate=withRequiredConstructionProcesses(laminateOnly);
  assert.equal(fromLaminate.rowsByProcess.합지,laminateOnly.rowsByProcess.합지);
  assert.equal(fromLaminate.rowsByProcess.단열[0].quantity,null);
  const linked=new Map([['현장 석고 마감','P03']]);
  const linkedSource={processes:['현장 석고 마감'],rowsByProcess:{'현장 석고 마감':[insulation]}};
  assert.equal(withRequiredConstructionProcesses(linkedSource,linked).processes.includes(gypsum),false);
});

test('the payment panel shows only teams and eligible units for the displayed site process',()=>{
  const state=setup();
  const assigned=key('101','합지');
  const [insulation]=constructionPaymentScope(units,new Set([key('101')]),state,null,standaloneInsulation).lines;
  applyConstructionPaymentAmounts(state,units,new Set([key('101')]),[update(insulation,{unit:'세대',rate:'50000'})],standaloneInsulation);
  const {lines,unassigned}=constructionPaymentScope(units,null,state,null,'합지');
  assert.deepEqual(lines.map(line=>[line.team.id,line.keys]),[['b',[assigned]]]);
  assert.equal(unassigned,0);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,new Set([key('101')]),[update(insulation,{unit:'세대',rate:'60000'})],'합지'),/다시 확인/);
  assert.equal(state.payments.length,1);
});

test('P04 preserves both same-household payments in the detail and reports the ledger amount once',()=>{
  const state=blankWorkbook('2026-02');
  state.teams=[{id:'team',process:'P04',name:'합지팀'}];
  state.basis=[{id:'ledger-p04',composition:'단독',process:'P04',item_name:'합지',
    contract_quantity:10,contract_labor:20000,execution_quantity:10,execution_labor:20000}];
  state.ledger['ledger-p04']={current:2};
  const phases=[['단열',52500],['합지',73500]];
  const work=constructionPaymentUnits({rowsByProcess:{단열:[record('101','current',22)],합지:[record('101','current',35)]}});
  for(const [phase,amount] of phases){
    const sourceKey=key('101',phase);
    setConstructionTeam(state,sourceKey,'team',state.month);
    const [line]=constructionPaymentScope(work,null,state,null,phase).lines;
    assert.deepEqual(line.keys,[sourceKey]);
    applyConstructionPaymentAmounts(state,work,null,[update(line,{unit:'세대',amount:String(amount)})],phase);
  }
  assert.deepEqual(state.payments.map(row=>[row.process,constructionPaymentKeys(row),paymentResult(row).net]),
    phases.map(([phase,amount])=>['P04',[key('101',phase)],amount]));
  for(const [phase,amount] of phases){
    const [line]=constructionPaymentScope(work,null,state,null,phase).lines;
    assert.equal(constructionPaymentTotals(line).net,amount);
    assert.deepEqual(line.processes,[phase]);
  }
  const report=workbookView(state,'process');
  const p04=report.rows.find(row=>row.code==='P04');
  const total=report.rows.at(-1);
  const [details]=monthlyLaborPaymentGroups(state.payments);
  assert.equal(details.total,126000);
  assert.equal(p04._hasLaborPayments,true);
  assert.equal(p04._hasConstructionPayments,true);
  assert.equal(p04.constructionPaymentAmount,126000);
  assert.equal(total.constructionPaymentAmount,126000);
  assert.equal(p04.laborPaymentAmount,40000);
  assert.equal(total.laborPaymentAmount,40000);
  assert.equal(p04.spent,40000);
  assert.equal(report.rows.find(row=>row.code==='P02').laborPaymentAmount,0);

  const exportSheet=createLaborWorkbook(state,'검증 현장').getWorksheet('4.공종별집계표');
  const exportedP04=report.rows.indexOf(p04)+5;
  assert.equal(exportSheet.getCell('K4').value,'내역서 기준 집행액');
  assert.equal(exportSheet.getCell('L4').value,'시공팀 지급작성액');
  assert.equal(exportSheet.getCell('K'+exportedP04).result,40000);
  assert.match(exportSheet.getCell('K'+exportedP04).formula,/SUMIF\('연동기준'!/);
  assert.equal(exportSheet.lastRow.getCell('K').result,40000);
  assert.match(exportSheet.getCell('L'+exportedP04).formula,/SUMIF\('00\.노무지급작성'!/);
  assert.equal(exportSheet.getCell('L'+exportedP04).result,126000);
  assert.equal(exportSheet.lastRow.getCell('L').result,126000);
});

test('the monthly review lists reflected payments by stage while counting each payment only once',()=>{
  const payments=[
    {id:'shared',process:'P04',name:'합지팀',amount:126000,extra:10000,deduction:5000,
      sourceUnits:[key('101','단열'),key('101','합지')]},
    {id:'other',process:'P02',name:'별도 단열팀',amount:18500,sourceUnit:key('102')},
    {id:'unpriced',process:'P04',name:'미입력 행',amount:'',quantity:''},
  ];
  const groups=monthlyLaborPaymentGroups(payments);
  assert.deepEqual(groups.map(({code,total,phases})=>[code,total,phases.map(phase=>[phase.label,phase.records.length])]),[
    ['P02',18500,[[standaloneInsulation,1]]],['P04',131000,[['단열 · 합지',1]]],
  ]);
  assert.equal(groups[1].phases[0].records[0].households.length,1);
  assert.deepEqual([...monthlyLaborPaymentTargets(groups).keys()],['101-102','101-101']);
  assert.deepEqual([...monthlyLaborPaymentTargets(groups,{process:'P04'}).keys()],['101-101']);
  assert.deepEqual([...monthlyLaborPaymentTargets(groups,{process:'P04',teamKey:'name:합지팀'}).keys()],['101-101']);
  assert.equal(monthlyLaborPaymentTargets(groups,{process:'P04',teamKey:'name:별도 단열팀'}).size,0);
  assert.deepEqual(monthlyLaborPaymentGroups(),[]);
});

test('monthly map shows only paid buildings and uses the paid construction stages and teams',()=>{
  const cell=(building,unit,quantity,status='current')=>({...record(unit,status,quantity),building});
  const first=cell('101','101',22),second=cell('102','201',33),third=cell('103','301',44);
  const overlap=cell('101','101',55,'previous'),neighbor=cell('101','102',66,'previous');
  const unrelated=cell('104','401',99);
  const payment=(id,team,phase,unit,process='P01')=>({
    id,team,name:team,process,amount:20000,sourceUnit:constructionAssignmentKey(unit,phase),
  });
  const groups=monthlyLaborPaymentGroups([
    payment('p1','팀A','바닥먹',first),payment('p2','팀B','허리먹',second),
    payment('p3','팀A','허리먹',third),payment('p4','팀B','허리먹',overlap),
    payment('p5','팀C','합지',unrelated,'P04'),
  ]);
  const source={바닥먹:[first],허리먹:[overlap,neighbor,second,third],합지:[unrelated]};
  const whole=monthlyLaborPaymentMap(source,'합지',monthlyLaborPaymentTargets(groups,{process:'P01'}));
  assert.deepEqual([...whole.buildings].sort(),['101','102','103']);
  assert.equal(whole.matches.size,3);
  assert.equal(whole.matches.get('102-201').unit.quantity,33);
  assert.equal(whole.matches.get('102-201').entry.teamId,'팀B');
  assert.equal(whole.matches.get('101-101').payments.length,2);
  const team=monthlyLaborPaymentMap(source,'바닥먹',monthlyLaborPaymentTargets(groups,{process:'P01',teamKey:'team:팀B'}));
  assert.deepEqual([...team.buildings].sort(),['101','102']);
  assert.equal(team.matches.get('101-101').unit.quantity,55);
  assert.equal(team.matches.get('101-101').unit.status,'previous');
  assert.equal(team.phase,'허리먹');
  assert.ok(team.shown.includes(neighbor));
  assert.equal(team.matches.has('101-102'),false);
});

test('adding the report columns preserves original formulas and extra cells in both previous layouts',()=>{
  const right='["right","P04:0",0]',newBottom='["bottom",1,12]';
  for(const [version,oldColumn,oldIndex] of [[undefined,'K',10],[1,'L',11]]){
    const state=blankWorkbook('2026-02');
    state.processReportLayoutVersion=version;
    state.cellFormulas={month:state.month,entries:[
      {sheet:'ledger',row:'test',key:'current',expression:"='공종별집계표'!"+oldColumn+'11'},
      {sheet:'ledger',row:'safe',key:'current',expression:"='공종별집계표'!"+(version===1?'K':'J')+'11'},
    ]};
    state.extraCells={process:{[right]:{value:20},[JSON.stringify(['bottom',1,oldIndex])]:{value:'='+oldColumn+'11+5'}}};
    upgradeProcessReportWorksheet(state);
    upgradeProcessReportWorksheet(state);
    assert.equal(state.cellFormulas.entries[0].expression,"='공종별집계표'!M11");
    assert.equal(state.cellFormulas.entries[1].expression,"='공종별집계표'!"+(version===1?'K':'J')+'11');
    assert.deepEqual(state.extraCells.process,{[right]:{value:20},[newBottom]:{value:'=M11+5'}});
  }
});

test('unassigned work from other months is counted only within an explicit selection',()=>{
  const state=setup();
  const {lines,unassigned}=scope(state,selected);
  assert.equal(unassigned,1);
  assert.deepEqual(lines.map(row=>[row.team.id,row.households,row.missing,[...row.amounts]]),[['a',2,1,[['M2',22]]]]);
  const month=scope(state,null);
  assert.equal(month.unassigned,1);
  assert.equal(month.lines.length,2);
  const printed=constructionPaymentScope(units,null,state,selected);
  assert.equal(printed.unassigned,0);
  assert.deepEqual(printed.lines[0].keys,[key('101'),key('102')]);
});

test('all assigned households can be paid in the document month regardless of construction dates',()=>{
  const state=setup();
  const statuses=['previous','future','pending'];
  const rows=Array.from({length:16},(_,index)=>({building:'106',unit:String((2+Math.floor(index/4))*100+index%4+1),
    status:index<10?'current':statuses[index%statuses.length],quantity:100,measurementUnit:'M2'}));
  const keys=rows.map(unit=>constructionAssignmentKey(unit,standaloneInsulation));
  const selection=new Set(keys);
  const monthUnits=constructionPaymentUnits({rowsByProcess:{[standaloneInsulation]:rows}});
  const paymentScope=range=>constructionPaymentScope(monthUnits,range,state);
  assert.equal(paymentScope(null).unassigned,10);
  assert.equal(paymentScope(selection).unassigned,16);
  for(const key of keys)setConstructionTeam(state,key,'a',state.month);
  const [wholeTeam]=paymentScope(selection).lines;
  assert.deepEqual([wholeTeam.households,wholeTeam.amounts.get('M2'),wholeTeam.outsideCompletionMonth],[16,1600,6]);

  const existing={id:'saved',sourceUnits:keys.slice(0,10),team:'a',process:'P02',name:'단열팀',
    unit:'세대',quantity:10,rate:55000,amount:'',cut:1};
  state.payments=[existing];
  const [saved,newPayment]=paymentScope(null).lines;
  assert.equal(saved.households,10);
  assert.deepEqual(newPayment.keys,keys.slice(10));
  assert.equal(constructionPaymentBasis(newPayment,{unit:'세대'}).quantity,6);
  applyConstructionPaymentAmounts(state,monthUnits,selection,[update(newPayment,{unit:'세대',rate:'55,000'})]);
  assert.deepEqual(state.payments[0],existing);
  assert.deepEqual(state.payments.flatMap(constructionPaymentKeys),keys);
  const [grouped]=paymentScope(null).lines;
  assert.equal(paymentScope(null).lines.length,1);
  assert.equal(constructionPaymentBasis(grouped).quantity,16);
  assert.equal(constructionPaymentTotals(grouped).gross,880000);
  assert.equal(grouped.outsideCompletionMonth,6);
  assert.throws(()=>applyConstructionPaymentAmounts(state,monthUnits,selection,[update(newPayment,{unit:'세대',rate:'55,000'})]),/다시 확인/);
  assert.equal(state.payments.length,2);
});

test('monthly payment lists exclude carried teams and retain only that month’s draft and saved payments',()=>{
  const july=setup();
  july.month='2025-07';
  setConstructionTeam(july,key('101'),'a',july.month);
  setConstructionTeam(july,key('103'),'a',july.month);
  setConstructionTeam(july,key('102'),'a'); // Older snapshots had no assignment month.
  const [julyDraft]=scope(july,new Set([key('101'),key('103')])).lines;
  applyConstructionPaymentAmounts(july,units,new Set(julyDraft.keys),[update(julyDraft,{unit:'세대',rate:'50,000'})]);
  assert.deepEqual(scope(july,null).lines.map(line=>[line.households,constructionPaymentTotals(line).gross]),[[2,100000]]);

  const august={...structuredClone(july),month:'2025-08',payments:[]};
  assert.deepEqual(scope(august,null),{lines:[],unassigned:1});
  const [selected]=scope(august,new Set([key('103')])).lines;
  assert.equal(selected.payment,undefined);
  assert.equal(selected.households,1);

  // An August assignment can be paid even if the construction status is previous.
  setConstructionTeam(august,key('103'),'a',august.month);
  const [augustDraft]=scope(august,null).lines;
  assert.deepEqual(augustDraft.keys,[key('103')]);
  applyConstructionPaymentAmounts(august,units,null,[update(augustDraft,{unit:'세대',rate:'60,000'})]);
  assert.deepEqual(scope(august,null).lines.map(line=>[line.keys,constructionPaymentTotals(line).gross]),[[[key('103')],60000]]);
  assert.equal(constructionPaymentTotals(scope(july,null).lines[0]).gross,100000);
});

test('closed household payments exclude only their exact stage and stale drafts cannot restore them',()=>{
  const state=blankWorkbook('2026-02');
  state.teams=[{id:'team',process:'P04',name:'금월 팀'}];
  const work=constructionPaymentUnits({rowsByProcess:{
    단열:[record('101','previous',22),record('102','previous',33)],
    합지:[record('101','current',35)],
  }});
  for(const entry of work)setConstructionTeam(state,entry.key,'team',state.month);
  const history=closedConstructionPayments([
    {month:'2026-01',payments:[
      {id:'first',name:'전월 팀',process:'P04',amount:90000,
        sourceUnit:key('101','단열'),sourceUnits:[key('101','단열'),key('103','단열')]},
      {id:'zero',name:'미지급',amount:0,sourceUnit:key('102','단열')},
    ]},
    {month:'2026-03',payments:[{id:'future',amount:5000,sourceUnit:key('101','합지')}]},
  ],state.month);
  assert.deepEqual([...history.paidKeys],[key('101','단열'),key('103','단열')]);
  assert.deepEqual(history.byKey.get(key('101','단열')),[
    {month:'2026-01',id:'first',team:'전월 팀',amount:90000,shared:true},
  ]);
  assert.equal(history.byKey.has(key('101','합지')),false);

  const mixed=new Set([key('101','단열'),key('102','단열')]);
  const [stale]=constructionPaymentScope(work,mixed,state,null,'단열').lines;
  assert.throws(()=>applyConstructionPaymentAmounts(state,work,mixed,[update(stale,{unit:'세대',rate:'5000'})],
    '단열',history.paidKeys),/다시 확인/);
  assert.deepEqual(state.payments,[]);
  const [eligible]=constructionPaymentScope(work,mixed,state,null,'단열',history.paidKeys).lines;
  assert.deepEqual(eligible.keys,[key('102','단열')]);
  applyConstructionPaymentAmounts(state,work,mixed,[update(eligible,{unit:'세대',rate:'5000'})],
    '단열',history.paidKeys);
  const [separate]=constructionPaymentScope(work,null,state,null,'합지',history.paidKeys).lines;
  assert.deepEqual(separate.keys,[key('101','합지')]);
  applyConstructionPaymentAmounts(state,work,null,[update(separate,{unit:'세대',rate:'6000'})],
    '합지',history.paidKeys);
  assert.deepEqual(state.payments.map(row=>[row.process,row.sourceUnits,paymentResult(row).net]),[
    ['P04',[key('102','단열')],5000],['P04',[key('101','합지')],6000],
  ]);
});

test('cancelling a complete current payment preserves teams and reopens its scope using the latest quantity',()=>{
  const state=blankWorkbook('2026-02');
  const team={id:'team',process:'P04',name:'합지팀'};
  state.teams=[team];
  const scopeKeys=[key('101','합지'),key('102','합지')];
  const work=constructionPaymentUnits({rowsByProcess:{
    합지:[record('101','current',81),record('102','current',70)],
    단열:[record('101','current',100)],
  }});
  const archive={month:'2026-01',payments:[
    {id:'prior',name:'전월 단열팀',quantity:15,rate:2300,unit:'M2',sourceUnits:[key('102','단열')]},
    {id:'mixed',name:'복수 공정팀',amount:4000,sourceUnits:[key('103','단열'),key('103','합지')]},
  ]};
  const history=closedConstructionPayments([archive],state.month);
  assert.equal(history.byKey.get(key('102','합지')),undefined);
  assert.equal(history.byKey.get(key('103','합지'))[0].shared,true);
  assert.equal(history.byKey.get(key('103','단열'))[0].amount,4000);
  const archiveBefore=structuredClone(archive);
  for(const {key:cell} of work)setConstructionTeam(state,cell,team.id,state.month);
  state.payments=[
    {id:'same-stage',team:team.id,process:'P04',name:team.name,quantity:106,rate:2300,unit:'M2',sourceUnits:scopeKeys},
    {id:'other-stage',team:team.id,process:'P04',name:team.name,quantity:100,rate:2300,unit:'M2',sourceUnits:[key('101','단열')]},
  ];
  patchWorkbookCells(state,'payments',[{id:'same-stage',key:'rate',value:'=2000+300'}]);
  const all=new Set(scopeKeys),partial=new Set(scopeKeys.slice(0,1));
  const [original]=constructionPaymentScope(work,all,state,null,'합지').lines;
  assert.equal(constructionPaymentBasis(original).quantity,106);
  assert.throws(()=>removeConstructionPayments(state,work,partial,[update(original,{})],'합지',history.paidKeys),/세대를 모두/);
  assert.throws(()=>removeConstructionPayments(state,work,all,[update(original,{signature:'stale'})],'합지',history.paidKeys),/변경/);
  assert.equal(state.payments.length,2);
  assert.deepEqual(removeConstructionPayments(state,work,all,[update(original,{})],'합지',history.paidKeys),scopeKeys);
  assert.deepEqual(state.payments.map(row=>row.id),['other-stage']);
  assert.equal(state.cellFormulas.entries.some(formula=>formula.row==='same-stage'),false);
  assert.ok(scopeKeys.every(cell=>state.constructionTeams[cell]===team.id));
  const [draft]=constructionPaymentScope(work,all,state,null,'합지',history.paidKeys).lines;
  assert.equal(constructionPaymentBasis(draft).quantity,151);
  applyConstructionPaymentAmounts(state,work,all,[update(draft,{rate:'2300'})],'합지',history.paidKeys);
  assert.deepEqual(state.payments.map(row=>[row.quantity,paymentResult(row).net]),[[100,230000],[151,347300]]);
  assert.deepEqual(archive,archiveBefore);
});

test('new payment lines show a default quantity while keeping the payment unit editable',()=>{
  const state=setup();
  const [incomplete]=scope(state,selected).lines;
  assert.deepEqual([constructionPaymentBasis(incomplete).unit,constructionPaymentBasis(incomplete).quantity],['세대',2]);

  const complete=new Set([key('101')]);
  const [measured]=scope(state,complete).lines;
  const defaultBasis=constructionPaymentBasis(measured);
  assert.equal(defaultBasis.unit,'M2');
  assert.equal(defaultBasis.quantity,22);
  assert.equal(constructionPaymentBasis(measured,{unit:'세대'}).quantity,1);
  const paid=applyConstructionPaymentAmounts(state,units,complete,[update(measured,{rate:'1000'})]);
  assert.deepEqual([paid.payments[0].unit,paid.payments[0].quantity,paymentResult(paid.payments[0]).gross],['M2',22,22000]);

  const aliases={...measured,households:2,amounts:new Map([['M2',22],['㎡',0]])};
  assert.equal(constructionPaymentBasis(aliases).quantity,22);
  const mixed={...aliases,amounts:new Map([['M2',22],['EA',5]])};
  assert.deepEqual([constructionPaymentBasis(mixed).unit,constructionPaymentBasis(mixed).quantity],['세대',2]);
});

test('entering the exact payment total preserves won amounts and the original quantity after reopening',()=>{
  const state=setup(),one=new Set([key('101')]);
  const work=units.filter(item=>item.key===key('101')).map(item=>({...item,unit:{...item.unit,quantity:3591}}));
  const getLine=()=>constructionPaymentScope(work,one,state).lines[0];
  const line=getLine(),draft=update(line,{amount:'14,566,000'});
  assert.deepEqual([constructionPaymentBasis(line,draft).rate,constructionPaymentTotals(line,draft).gross],[4056,14566000]);
  applyConstructionPaymentAmounts(state,work,one,[draft]);
  const payment=state.payments[0];
  assert.deepEqual([payment.amount,payment.rate,payment.quantity],[14566000,4056,'']);
  assert.deepEqual([paymentResult(payment).settled,paymentResult(payment).gross],[3591,14566000]);
  assert.equal(constructionPaymentBasis(getLine()).quantity,3591);
  assert.deepEqual(validateWorkbook(state),[]);
  applyConstructionPaymentAmounts(state,work,one,[update(getLine(),{rate:'4,056'})]);
  assert.deepEqual([payment.amount,payment.quantity,payment.amountBasis,paymentResult(payment).gross],['',3591,null,14565096]);
});

test('saved records at the same team, unit and rate share one row without combining the underlying payments',()=>{
  const state=setup();
  const work=[...units,{key:constructionAssignmentKey({building:'102',unit:'101'},standaloneInsulation),unit:{building:'102',unit:'101',status:'current',quantity:78,measurementUnit:'M2'},process:standaloneInsulation,code:'P02'}];
  state.constructionTeams[work.at(-1).key]='a';
  state.constructionTeams[key('104')]='a';
  state.payments=[
    {id:'one',sourceUnits:[key('101')],team:'a',process:'P02',name:'단열팀',unit:'M2',quantity:22,rate:4000,amount:'',extra:100,cut:1},
    {id:'two',sourceUnits:[work.at(-1).key],team:'a',process:'P02',name:'단열팀',unit:'㎡',quantity:78,rate:4000,amount:'',deduction:40,cut:1},
    {id:'different-rate',sourceUnits:[key('104')],team:'a',process:'P02',name:'단열팀',unit:'M2',quantity:17,rate:6000,amount:'',cut:1},
  ];
  const scopeFor=selection=>constructionPaymentScope(work,selection,state);
  const group=scopeFor(null).lines.find(line=>line.members.length===2);
  assert.deepEqual(group.keys,[key('101'),work.at(-1).key]);
  assert.equal(scopeFor(null).lines.filter(line=>line.payment).length,2);
  assert.equal(scopeFor(new Set([work.at(-1).key])).lines[0].members.length,1);
  assert.equal(constructionPaymentTotals(group).gross,400000);
  const draft=update(group,{amount:'400,057'});
  assert.deepEqual([constructionPaymentBasis(group,draft).rate,constructionPaymentTotals(group,draft).net],[4001,400117]);
  applyConstructionPaymentAmounts(state,work,null,[draft]);
  assert.deepEqual(state.payments.map(payment=>[payment.id,payment.amount,paymentResult(payment).settled]),
    [['one',88013,22],['two',312044,78],['different-rate','',17]]);
  const reopened=scopeFor(null).lines.find(line=>line.members.length===2);
  assert.equal(constructionPaymentTotals(reopened).gross,400057);
  assert.deepEqual(state.payments.map(payment=>[payment.extra,payment.deduction]),[[100,undefined],[undefined,40],[undefined,undefined]]);
  assert.deepEqual(validateWorkbook(state),[]);
});

test('a household rate covers the selected households once and subset edits preserve the saved quantity',()=>{
  let state=setup();
  state=applyConstructionPaymentAmounts(state,units,selected,[update(scope(state,selected).lines[0],{unit:'세대',rate:'50,000'})]);
  const [payment]=state.payments;
  assert.equal(payment.amount,'');
  assert.equal(payment.quantity,2);
  assert.equal(payment.rate,50000);
  assert.equal(payment.unit,'세대');
  assert.equal(paymentResult(payment).gross,100000);
  assert.deepEqual(constructionPaymentKeys(payment),[key('101'),key('102')]);
  assert.deepEqual(validateWorkbook(state),[]);

  const subset=new Set([key('102')]);
  const [existing]=scope(state,subset).lines;
  assert.equal(existing.outside,1);
  assert.equal(existing.households,2);
  state=applyConstructionPaymentAmounts(state,units,subset,[update(existing,{rate:'60,000'})]);
  assert.equal(state.payments.length,1);
  assert.equal(state.payments[0].id,payment.id);
  assert.equal(paymentResult(state.payments[0]).net,120000);
});

test('quantity pricing reuses matching measured units and supports manually entered quantities for other units',()=>{
  let state=setup();
  const [line]=scope(state,selected).lines;
  assert.equal(constructionPaymentBasis(line,{unit:'㎡'}).quantity,null,'partial measured totals must not be used');
  const subset=new Set([key('101')]);
  const [unpaid]=scope(state,subset).lines;
  assert.equal(constructionPaymentBasis(unpaid,{unit:'㎡'}).quantity,22);
  assert.equal(constructionPaymentBasis(unpaid,{unit:'EA'}).manualQuantity,true);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,subset,[update(unpaid,{unit:'EA',rate:'100'})]),/지급 수량/);
  state=applyConstructionPaymentAmounts(state,units,subset,[update(unpaid,{unit:'EA',quantity:'1.5',rate:'1,021'})]);
  assert.equal(paymentResult(state.payments[0]).gross,1531);
  assert.deepEqual(validateWorkbook(state),[]);
});

test('a legacy quantity payment is preserved when a separate rate prices the unpaid teammate units',()=>{
  let state=setup();
  state.payments=[{id:'legacy',sourceUnit:key('101'),process:'P02',team:'a',name:'단열팀',unit:'M2',quantity:22,rate:1000,amount:'',cut:1}];
  const [legacy,unpaid]=scope(state,selected).lines;
  assert.equal(legacy.payment.id,'legacy');
  assert.deepEqual(unpaid.keys,[key('102')]);
  state=applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,{unit:'세대',rate:'500'})]);
  assert.deepEqual(state.payments.map(row=>paymentResult(row).gross),[22000,500]);
  assert.deepEqual(validateWorkbook(state),[]);
});

test('stale scope and invalid rates leave every team unchanged',()=>{
  const state=setup();
  const [first,second]=scope(state,null).lines;
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,null,[update(first,{unit:'세대',rate:'1000'}),update(second,{unit:'M2',rate:'-1'})]),/단가/);
  assert.deepEqual(state.payments,[]);
  delete state.constructionTeams[key('102')];
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,null,[update(first,{unit:'세대',rate:'1000'})]),/다시 확인/);
  assert.deepEqual(state.payments,[]);
});

test('unit-only changes preserve legacy totals and formulas until a rate is entered explicitly',()=>{
  let state=setup();
  const [unpaid]=scope(state,selected).lines;
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,{unit:'  ',rate:'1000'})]),/지급 단위/);
  assert.throws(()=>applyConstructionPaymentAmounts(state,units,selected,[update(unpaid,{unit:'세대',rate:''})]),/단가/);
  assert.deepEqual(state.payments,[]);
  state.payments=[{id:'legacy-total',sourceUnits:[key('101'),key('102')],process:'P02',team:'a',name:'단열팀',unit:'M2',quantity:'',amount:1000,cut:1}];
  patchWorkbookCells(state,'payments',[{id:'legacy-total',key:'amount',value:'=600+400'}]);
  const [existing]=scope(state,selected).lines;
  state=applyConstructionPaymentAmounts(state,units,selected,[update(existing,{unit:' 세대 '})]);
  const [saved]=workbookView(state,'payments').rows;
  assert.equal(saved.unit,'세대');
  assert.equal(saved.gross,1000);
  assert.deepEqual([...scope(state,selected).lines[0].amounts],[['M2',22]]);
  assert.equal(state.cellFormulas.entries.find(cell=>cell.sheet==='payments'&&cell.key==='amount').expression,'=600+400');
  const [converted]=scope(state,selected).lines;
  state=applyConstructionPaymentAmounts(state,units,selected,[update(converted,{rate:'1200'})]);
  assert.equal(paymentResult(state.payments[0]).gross,2400);
  assert.equal(state.cellFormulas.entries.filter(cell=>cell.sheet==='payments'&&cell.key==='amount').length,0);
  assert.deepEqual(validateWorkbook(state),[]);
});
