import {payrollRows,splitRows,otherPayout,splitTotals,teamLaborReconciliation,restoreExpenseCategories,uid} from './laborWorkbook.js';
import {PROCESS_STANDARDS} from '../config/laborStatementStandards.js';

export const MIN_PAYROLL_ROWS=200;
export function payrollTemplateRows(state){
  const rows=payrollRows(state);
  return [...rows,...Array.from({length:Math.max(1,MIN_PAYROLL_ROWS-rows.length)},(_,i)=>({id:'__blank:payroll:'+i,_placeholder:true,workerId:''}))];
}
export function splitTeamPaymentRows(state){
  return teamLaborReconciliation(state).entries.filter(entry=>entry.standalone>0).map(entry=>({
    id:'team-payment:'+entry.paymentId,_readonly:true,_source:'teamPayment',process:'시공팀 지급',name:entry.name,
    amount:entry.standalone,payout:entry.standalone,
  }));
}
export function splitTemplateRows(state){
  const labor=splitRows(state).map(r=>({...r,process:PROCESS_STANDARDS.find(p=>p.code===r.process)?.label||r.process,_source:'split',_sourceId:r.id}));
  const padding=Array.from({length:Math.max(0,20-labor.length)},(_,i)=>({id:'__blank:payroll:'+i,_placeholder:true,_source:'split'}));
  const total=splitTotals(state);
  const teamRows=total.team?splitTeamPaymentRows(state):[];
  const section=(id,label)=>({id,_heading:label,_readonly:true});
  const subtotal=(id,label,value)=>({id,process:label,payout:value,_readonly:true,_subtotal:true});
  const other=(kind,count)=>{
    const rows=state[kind].map(r=>({...r,id:kind+':'+r.id,_source:kind,_sourceId:r.id,process:r.category,payout:otherPayout(r)}));
    return [...rows,...Array.from({length:Math.max(1,count-rows.length)},(_,i)=>({id:'__blank:'+kind+':'+i,_source:kind,_placeholder:true}))];
  };
  return [section('__labor','[ 노 임 ]'),...labor,...teamRows,...padding,subtotal('__laborTotal','노임 소계',total.labor+total.team),section('__expenses','[ 경 비 ]'),...other('expenses',20),subtotal('__expenseTotal','경비 소계',total.expenses),subtotal('__combined','노임 + 경비 합계',total.labor+total.team+total.expenses),section('__adjustments','[ 공 제 분 ]'),...other('adjustments',10),subtotal('__adjustmentTotal','공제 소계',total.adjustments),subtotal('__payout','최종 지급합계',total.total)];
}
const expenseRecipientFields=['category','name','phone','english','residentId','bank','holder','account'];
const expenseRecipientKey=row=>JSON.stringify(expenseRecipientFields.map(field=>String(row[field]??'').trim()));

export function previousExpenseRows(current,previous){
  const remaining=new Map();
  for(const row of current){
    const key=expenseRecipientKey(row);
    remaining.set(key,(remaining.get(key)??0)+1);
  }
  const additions=[];
  for(const row of restoreExpenseCategories({expenses:previous}).expenses){
    if(!expenseRecipientFields.some(field=>String(row[field]??'').trim()))continue;
    const key=expenseRecipientKey(row);
    const matches=remaining.get(key)??0;
    if(matches){
      remaining.set(key,matches-1);
      continue;
    }
    additions.push({id:uid(),...Object.fromEntries(expenseRecipientFields.filter(field=>row[field]!=null).map(field=>[field,row[field]]))});
  }
  return additions;
}

export function patchSplitTemplate(state,changes){
  // Resolve all display IDs before inserting rows: placeholder IDs must not shift mid-paste.
  const rows=new Map(splitTemplateRows(state).map(r=>[r.id,r])),created=new Map();
  for(const {id,key,value} of changes){
    const row=rows.get(id);if(!row||row._readonly)continue;
    if(row._source==='split'){if(!row._placeholder&&['lodging','meal','construction','note'].includes(key))state.split[row._sourceId]={...state.split[row._sourceId],[key]:value};continue;}
    if(!['process','name','phone','english','residentId','bank','holder','account','amount','lodging','meal','construction','note'].includes(key))continue;
    let item=row._sourceId?state[row._source].find(r=>r.id===row._sourceId):created.get(id);
    if(!item){if(value===''||value==null)continue;item={id:uid()};state[row._source].push(item);created.set(id,item);moveFormats(state,'split',id,row._source+':'+item.id);}
    item[key==='process'?'category':key]=value;
  }
  return state;
}
export function searchPayrollWorkers(workers,query){
  const text=query.trim().toLowerCase();
  if(!text)return workers;
  const digits=text.replace(/\D/g,'');
  // Normalize typed compatibility jamo to the same leading jamo as decomposed names.
  const jamo=text.normalize('NFKC').replace(/\s/g,'');
  const initials=/^[\u1100-\u1112]+$/u.test(jamo)?jamo:'';
  return workers.filter(worker=>{
    const {name,english,job,id,phone,residentId}=worker;
    const fields=[name,english,job,id,phone,residentId?.slice(0,6)];
    return fields.some(value=>String(value??'').toLowerCase().includes(text))||
      (digits.length>2&&String(phone??'').replace(/\D/g,'').includes(digits))||
      (initials!==''&&String(name??'').normalize('NFKD').replace(/[\u1161-\u1175\u11a8-\u11c2\s]/gu,'').includes(initials));
  });
}

export function insertPayrollWorkers(state,workerIds,targetId){
  const people=new Map(state.workers.map(w=>[w.id,w]));
  const target=state.payroll.find(r=>r.id===targetId);
  const ids=[...new Set(workerIds)];
  if(!ids.length)throw Error('근로자를 선택하세요.');
  for(const id of ids){if(!people.has(id))throw Error('등록된 근로자를 선택하세요.');}
  ids.forEach((id,i)=>{const worker=people.get(id);const process=PROCESS_STANDARDS.find(p=>p.code===worker.job||p.label===worker.job)?.label||worker.job||'';if(i===0&&target){target.workerId=id;if(!target.process)target.process=process;}else {const row={id:uid(),workerId:id,process,rate:'',days:[]};state.payroll.push(row);if(i===0&&targetId?.startsWith('__blank:'))for(const sheet of ['payroll','split'])moveFormats(state,sheet,targetId,row.id);}});
  return state;
}

function moveFormats(state,sheet,from,to){const prefix=sheet+':'+from+':';for(const key of Object.keys(state.formats||{}))if(key.startsWith(prefix)){state.formats[sheet+':'+to+':'+key.slice(prefix.length)]=state.formats[key];delete state.formats[key];}}
