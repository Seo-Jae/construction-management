export const offset = (day,n) => new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
export const reportDate = start => offset(start,8);
export const sunday = day => offset(day,-new Date(day).getUTCDay());
export const fields = [
  ['bidSubmitted','입찰 · 제출'],['bidExpected','입찰 · 제출 예정'],
  ['estimateSubmitted','예가 및 견적 · 제출'],['estimateExpected','예가 및 견적 · 제출 예정'],
  ['repair','하자보수 · 특이사항'],['design','설계 · 실시 및 계획'],
  ['labor','관리 · 노무 및 세무'],['accounts','관리 · 회계 및 경리'],['safety','안전'],
];
const text = x => Array.isArray(x) ? x.join('\n') : String(x??'');
const lines = x => text(x).split('\n').map(v=>v.trim()).filter(Boolean);
const unique = xs => [...new Set(xs.filter(Boolean))];
export function section(label,items) {
  return [label,...items.filter(([,value])=>lines(value).length).map(([title,value],i)=>
    (i+1)+'. '+title+'\n'+lines(value).map((v,j)=>'    '+(j+1)+') '+v).join('\n'))].filter(Boolean).join('\n');
}
export const siteText = item => section('',[['공정',item.process],['특이사항',item.special]]);
export function officeText(doc){
  const o=doc.office;
  return [
    section('[입찰]',[['제출',o.bidSubmitted],['제출 예정',o.bidExpected]]),
    section('[예가 및 견적]',[['제출',o.estimateSubmitted],['제출 예정',o.estimateExpected]]),
    '[하자보수]',o.repair?'1. 특이사항 : '+o.repair:'',
    ['[실시/계획]',o.design].filter(Boolean).join('\n'),
    ['[노무,세무]',o.labor,'[회계,경리]',o.accounts].join('\n'),o.safety
  ];
}
export function sourceOf(report){
  const {form={},nextWeekHighlights=[]}=report?.payload??{};
  const list=keys=>new Set(keys.flatMap(k=>lines(form[k])));
  const p=list(['progressCurrent','progressNext','materialCurrent','materialNext']);
  const s=list(['publicCurrent','publicNext','meetingCurrent','meetingNext','directiveCurrent','directiveNext','specialCurrent','specialNext']);
  const h=lines(nextWeekHighlights);
  const special=v=>s.has(v)&&!p.has(v);
  return {process:(h.length?h.filter(v=>!special(v)):lines(form.progressCurrent)).join('\n'),
    special:(h.length?h.filter(special):lines(form.specialCurrent)).join('\n')};
}
export function legacy(payload){
  if(!payload)return null;
  if(payload.director)return payload.director;
  const settings=payload.projectSettings??{};
  const get=k=>text(payload.cellRows?.[k]??payload.cellValues?.[k]);
  const names=settings.displayProjectNames??payload.projects?.map(x=>x.projectName)??[];
  const sites=names.map((name,i)=>({name,process:get('C'+(7+i*4)),special:get('C'+(9+i*4)),visible:true}));
  return {sites,office:Object.fromEntries(fields.map(([k])=>[k,text(payload.officeRows?.[k])])),
    schedule:Array.from({length:7},(_,i)=>payload.scheduleValues?.[i]??''),design:false,
    excluded:settings.excludedSystemProjectNames??[]};
}
export function buildDirector({registry,reports,day,saved,previous,archive=false}){
  if(archive&&saved)return saved;
  const active=registry.filter(p=>(!p.start_date||p.start_date<=day)&&(!p.end_date||p.end_date>=day)).map(p=>p.project_name);
  const byName=new Map();
  for(const report of reports)if(!byName.has(report.project_name))byName.set(report.project_name,report);
  const prior=previous?.sites??[];
  const order=prior.map(x=>x.name).filter(n=>active.includes(n));
  const names=archive?[...byName.keys()]:unique([...(saved?.sites.map(x=>x.name)??[]),...order,...active]);
  const sites=names.map(name=>{
    const old=saved?.sites.find(x=>x.name===name);
    const source=sourceOf(byName.get(name));
    if(old){
      // Newly completed reports refresh only text that the director never edited.
      if(!old.source||!byName.has(name)||old.manual||old.process!==old.source.process||old.special!==old.source.special)return old;
      return {...old,...source,source};
    }
    return {name,...source,source,visible:!saved?.excluded?.includes(name)&&(prior.find(x=>x.name===name)?.visible??true)};
  });
  return {...(saved??legacy({})),sites};
}
export function serialize(doc){
  const shown=doc.sites.filter(s=>s.visible);
  const cellRows={};
  shown.forEach((s,i)=>{
    cellRows['C'+(7+i*4)]=s.process.split('\n');
    cellRows['C'+(9+i*4)]=s.special.split('\n');
  });
  return {director:doc,cellRows,cellValues:Object.fromEntries(Object.entries(cellRows).map(([k,v])=>[k,text(v)])),
    projectSettings:{displayProjectNames:shown.map(s=>s.name),excludedSystemProjectNames:doc.sites.filter(s=>!s.visible).map(s=>s.name),manualProjectNames:[]},
    officeRows:Object.fromEntries(fields.map(([k])=>[k,doc.office[k].split('\n')])),scheduleValues:doc.schedule};
}
export function carry(doc,previous){
  const fill=(now,old)=>now.trim()?now:old??now;
  return {...doc,sites:doc.sites.map(s=>{
    const old=previous.sites.find(p=>p.name===s.name);
    return {...s,process:fill(s.process,old?.process),special:fill(s.special,old?.special)};
  }),office:Object.fromEntries(fields.map(([k])=>[k,fill(doc.office[k],previous.office[k])])),
  schedule:doc.schedule.map((v,i)=>fill(v,previous.schedule[i]))};
}
