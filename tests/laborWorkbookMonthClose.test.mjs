import assert from 'node:assert/strict';
import test from 'node:test';
import {submitWorkbookMonthClose} from '../src/utils/laborWorkbookMonthClose.js';

const construction={month:'2025-09',encoding:'zip-json-v1',data:'packed'};
const request={project:'검증 현장',month:'2025-09',revision:46,posting:{18:1000},construction,author:'검증 작성자'};
const document={snapshot:{month:'2025-10'},revision:47};
const archive={month:'2025-09',closed_at:'2026-12-16T04:11:00Z',close_summary:{paymentAmount:1000},payments:[]};

function clientFor(result,archiveRow=archive,activeDocument=document){
  const calls=[];
  const client={
    async rpc(name,args){
      calls.push([name,args]);
      if(result instanceof Error)throw result;
      return result;
    },
    from(table){
      calls.push(table);
      return {select(){return this;},eq(){return this;},async maybeSingle(){
        return {data:table==='labor_workbook_months'?archiveRow:activeDocument};
      }};
    },
  };
  return {client,calls};
}

test('a successful month close uses the server result directly',async()=>{
  const data={...document,closed_month:archive.month};
  const {client,calls}=clientFor({data});
  assert.equal(await submitWorkbookMonthClose(client,request,()=>assert.fail('unexpected status check')),data);
  assert.deepEqual(calls,[['close_labor_workbook_month_v2',{
    p_project:request.project,p_expected_revision:request.revision,p_posting:request.posting,
    p_construction:construction,p_author:request.author,
  }]]);
});

test('a lost close response recovers the archive and active revision without resending the close',async()=>{
  for(const failure of [new TypeError('Failed to fetch'),{status:0,error:{message:'TypeError: Failed to fetch'}},{status:520,error:{message:'Gateway error'}}]){
    const {client,calls}=clientFor(failure);
    let confirmations=0;
    const result=await submitWorkbookMonthClose(client,request,()=>{confirmations++;});
    assert.deepEqual(result,{...document,closed_month:archive.month,closed_at:archive.closed_at,
      close_summary:archive.close_summary,closed_payments:archive.payments});
    assert.equal(confirmations,1);
    assert.deepEqual(calls.slice(1),['labor_workbook_months','labor_workbooks']);
  }
});

test('a lost response without an archive or a newer active revision remains unconfirmed',async()=>{
  for(const [archiveRow,activeDocument] of [[null,document],[archive,{snapshot:{month:'2025-09'},revision:46}]]){
    const {client,calls}=clientFor({status:0,error:{message:'Failed to fetch'}},archiveRow,activeDocument);
    await assert.rejects(submitWorkbookMonthClose(client,request,()=>{}),/연월 목록에서 마감 여부/);
    assert.equal(calls.filter(Array.isArray).length,1);
    assert.equal(calls.includes('labor_workbooks'),Boolean(archiveRow));
  }
});

test('a database timeout has a distinct message and validation errors are retained',async()=>{
  for(const [error,expected] of [
    [{code:'57014',message:'canceling statement due to statement timeout'},/처리 시간이 초과/],
    [{code:'23514',message:'이전 월에 이미 지급이 확정된 세대'},/이미 지급이 확정/],
    [{code:'40001',message:'문서가 변경되었습니다'},/문서가 변경/],
  ]){
    const {client,calls}=clientFor({error,status:500});
    await assert.rejects(submitWorkbookMonthClose(client,request,()=>assert.fail('unexpected status check')),expected);
    assert.equal(calls.length,1);
  }
});
