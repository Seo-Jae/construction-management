import {WORKER_COLUMNS} from './laborWorkbookViews.js';
import {formatWorkerRegistrationField} from './laborWorkerRegistration.js';

const importFields=WORKER_COLUMNS.filter(column=>!column.readonly&&column.key!=='residentId');
const comparableText=value=>String(value??'').normalize('NFKC').trim();
const numberText=value=>comparableText(value).replace(/[-.\s\u2010-\u2015\u2212]/g,'');
const residentNumber=({residentId})=>{
  const number=numberText(residentId);
  return /^\d{13}$/.test(number)?number:'';
};
const comparableField=(key,value)=>['phone','account'].includes(key)?numberText(value):comparableText(value);

export function reviewWorkerImport(workers,imported){
  const existingByNumber=new Map();
  for(const worker of workers){
    const number=residentNumber(worker);
    if(!number)continue;
    const matches=existingByNumber.get(number)??[];
    matches.push(worker);
    existingByNumber.set(number,matches);
  }
  const groups=new Map();
  let repeated=0;
  for(const row of imported){
    const number=residentNumber(row);
    const key=number?'number:'+number:'row:'+row.id;
    if(groups.has(key))repeated++;
    else groups.set(key,{number,source:row,values:new Map()});
    const values=groups.get(key).values;
    for(const {key:field} of importFields){
      const value=String(row[field]??'').trim();
      if(!value)continue;
      const choices=values.get(field)??new Map();
      choices.set(comparableField(field,value),value);
      values.set(field,choices);
    }
  }
  const registrations=[],comparisons=[];
  let unchanged=0,ambiguous=0,updates=0;
  for(const {number,source,values} of groups.values()){
    const matches=existingByNumber.get(number)??[];
    if(matches.length>1){ambiguous++;continue;}
    const existing=matches[0];
    const worker=existing??{
      id:source.id,
      ...(number?{residentId:formatWorkerRegistrationField('residentId',number)}:
        source.residentId?{residentId:source.residentId}:{}),
    };
    const fields=[];
    for(const {key,label} of importFields){
      const choices=[...(values.get(key)?.values()??[])];
      if(!choices.length)continue;
      if(!existing&&(choices.length===1||key==='name'))worker[key]=choices[0];
      const current=worker[key]??'';
      const candidates=choices.filter(value=>comparableField(key,value)!==comparableField(key,current));
      if(candidates.length)fields.push({key,label,current,candidates});
    }
    if(!existing)registrations.push(worker);
    if(fields.length){
      comparisons.push({
        id:worker.id,name:worker.name,
        maskedNumber:number?number.slice(0,6)+'-*******':'',
        existing:!!existing,fields,
      });
      if(existing)updates++;
    }else if(existing)unchanged++;
  }
  return {registrations,comparisons,updates,repeated,unchanged,ambiguous,duplicates:repeated+unchanged+ambiguous};
}

export function applyWorkerImport(workers,review,selected){
  const changes=new Map();
  for(const {id,fields} of review.comparisons){
    const choices=selected.get(id);
    if(!choices)continue;
    const patch=Object.fromEntries(fields.filter(({key,candidates})=>candidates.includes(choices[key])).map(({key})=>[key,choices[key]]));
    if(Object.keys(patch).length)changes.set(id,patch);
  }
  return [...workers,...review.registrations].map(worker=>
    changes.has(worker.id)?{...worker,...changes.get(worker.id)}:worker);
}
