import test from 'node:test';
import assert from 'node:assert/strict';
import { isDashboardViewHidden } from '../src/utils/dashboardNavigation.js';
import { boardMonths, boardRows, constructionPeriod, documentState, matchFilter, submissionFields,
  submissionTotals, todayInSeoul, validateSubmission, won } from '../src/utils/statementBoard.js';

const site = {project:'A', claimAccess:true, laborAccess:true, start:'2025-06-30', end:'2026-12-31',
  claims:[{number:11,month:'2026-07',status:'completed',amount:147761200},
    {number:10,month:'2026-06',status:'completed',submission:{phase:'confirmed',requested:8500000,applied:0,approval:'pending'}}],
  labor:[{month:'2025-12',status:'draft'}, {month:'2025-11',status:'closed'}]};

test('only administrators have the board menu, including restoration and search',()=>{
  for (const role of ['담당자',null,'관리','']) assert.equal(isDashboardViewHidden(role,'statement-board'),true);
  for (const role of ['최고관리자','관리자']) assert.equal(isDashboardViewHidden(role,'statement-board'),false);
});
test('latest claim and payroll use independent actual periods, completed is not submission',()=>{
  const [row] = boardRows([site]);
  assert.equal(row.claim.number,11);
  assert.equal(row.labor.month,'2025-12');
  assert.equal(row.claimState,'completed');
  assert.equal(row.laborState,'draft');
  assert.equal(row.submission,null);
  assert.deepEqual(submissionTotals([row]),{requested:null,applied:null,missing:0});
  assert.deepEqual(boardMonths([site],'2026-07'),['2026-07','2026-06','2025-12','2025-11']);
});
test('filters do not carry over neighboring months, permissions or over-count a site',()=>{
  const [row,limited] = boardRows([site,{...site,claimAccess:false,laborAccess:false}],'2026-06');
  assert.equal(row.claimState,'pending');
  assert.equal(row.laborState,'empty');
  assert.ok(matchFilter(row,'pending') && matchFilter(row,'confirmed'));
  assert.equal(limited.claimState,'blocked');
  assert.equal(limited.laborState,'blocked');
  assert.ok(!matchFilter(limited,'empty'));
  assert.equal(limited.submission,null);
  assert.equal(limited.labor,undefined);
  assert.equal(boardRows([site],'2025-11')[0].laborState,'closed');
  assert.equal(documentState({status:'completed',submission:{approval:'rejected'}},true),'rejected');
  assert.equal(documentState({status:'completed',submission:{approval:'approved'}},true),'approved');
});
test('zero, blank and pending reflection are distinct, totals sum recorded fields only',()=>{
  const [row] = boardRows([site],'2026-06');
  assert.equal(won(row.submission.applied),'0원');
  assert.equal(won(null),'—');
  assert.equal(won(site.claims[0].amount),'147,761,200원');
  assert.deepEqual(submissionTotals([row,{submission:{phase:'submitted',requested:1000,applied:null}}]),
    {requested:8501000,applied:0,missing:1});
  const fields=submissionFields(site.claims[1]);
  assert.equal(fields.applied,'0');
  assert.equal(validateSubmission(fields),'');
  assert.ok(validateSubmission({...fields,applied:''}));
  assert.equal(validateSubmission({...fields,phase:'submitted',applied:''}),'');
  assert.ok(validateSubmission({...fields,submittedOn:'9999-01-01'}));
  assert.ok(validateSubmission({...fields,requested:'xx'}));
});
test('site date uses registry before building config and dashboard schedule, missing dates explicit',()=>{
  assert.equal(constructionPeriod(site),'2025.06.30 – 2026.12.31');
  assert.equal(constructionPeriod({project:'새 현장'}),'공사기간 미등록');
  assert.equal(constructionPeriod({project:'한라건설 용인금어지구',configStart:'2024-1-1'}),'2024.01.01 – 2026.12.31');
  assert.equal(todayInSeoul(new Date('2026-12-31T15:00:00Z')),'2027-01-01');
});
