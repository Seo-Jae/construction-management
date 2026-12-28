import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { checkProjectFormat, getProjectFormat, saveProjectFormat } from '../src/utils/projectClaimFormat.js';
import {
  auditClaim, detectFormat, makeRegistration, readContractorClaim,
} from '../src/utils/contractorClaim.js';

const read = readContractorClaim;
function workbook(round, quantities=[10,20], offsets=[0,0]) {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('00. 기성갑지').getCell('A1').value = '('+round+')차 기성 청구서 (기간:2026.02.26~2026.03.25)';
  const sheet = book.addWorksheet('01. 기성내역서');
  sheet.getCell('A1').value = '(2)차 기성 청구서';
  sheet.getCell('B2').value = '현장명 : 시험 현장';
  for (const [cell,value] of Object.entries({ B3:'품 명',C3:'규 격',D3:'단위',E3:'계약금액',N3:'전회기성금액',S3:'금회기성금액',X3:'누계기성금액',B6:'[직접공사비]' })) {
    sheet.getCell(cell).value = value;
  }
  const costs = ['재료비','노무비','경비','금액'];
  const section = ['수량',...costs];
  sheet.getRow(5).values = [null,null,null,null,'수량',...costs.slice(0,3),'단가',...costs,...section,...section,...section];
  sheet.addRow([null,'1. APT']);
  for (const [index,q] of quantities.entries()) {
    const prev = q+round-6+(offsets[index]||0);
    const parts = n => [n,n*100,0,0,n*100];
    sheet.addRow(['기타공용_1공구','인써트설치',null,'EA',q,100,0,0,100,
      (q*100).toLocaleString('en-US'),0,0,q*100,...parts(prev),...parts(1),...parts(prev+1)]);
  }
  sheet.addRow([null,'소 계']);
  sheet.addRow(['간접비','기타',null,'식']);
  sheet.addRow([null,'공사비 합계']);
  sheet.addRow(['다른항목','무시',null,'식']);
  return book;
}
const first = read(workbook(6));
const saved = JSON.parse(JSON.stringify(makeRegistration(first)));
const upload = book => read(book,saved.format,saved);

test('공유 양식은 현장 단위로 읽고 등록 버전을 확인한 뒤 반영한다', async () => {
  const sites = new Map();
  const client = () => ({ async rpc(method, args) {
    const site = args.p_project_name;
    const state = sites.get(site) || { revision:0, registration:null, canCreate:true, canEdit:true };
    if (method === 'get_project_claim_format') return {data:structuredClone(state)};
    assert.equal(method,'save_project_claim_format');
    if (state.revision !== args.p_revision) return {error:{code:'PT409'}};
    sites.set(site,{...state,registration:structuredClone(args.p_registration),revision:state.revision+1});
    return {data:state.revision+1};
  }});
  const first = client(), second = client();
  const blank = await getProjectFormat(first,'A');
  const shared = await saveProjectFormat(first,'A',blank,saved);
  assert.deepEqual(await getProjectFormat(second,'A'),shared);
  assert.equal((await getProjectFormat(second,'B')).registration,null);
  await assert.rejects(saveProjectFormat(second,'A',blank,saved),/변경/);
  await checkProjectFormat(second,'A',1);
  await saveProjectFormat(first,'A',shared,saved);
  await assert.rejects(checkProjectFormat(second,'A',1),/변경/);
});

test('권한 오류나 비정상 공유 양식은 미등록으로 간주하지 않는다', async () => {
  const denied = {rpc:async()=>({error:{code:'42501'}})};
  await assert.rejects(getProjectFormat(denied,'B'),/권한/);
  const incomplete = {rpc:async()=>({data:{revision:1,registration:{...saved,rows:[{}]}}})};
  await assert.rejects(getProjectFormat(incomplete,'A'),/확인/);
  const viewer = {rpc:async()=>({data:{revision:1,registration:saved,canCreate:false,canEdit:false}})};
  await assert.rejects(checkProjectFormat(viewer,'A',1),/권한/);
  await assert.rejects(saveProjectFormat(viewer,'A',{revision:1,canEdit:false},saved),/권한/);
});

test('갑지 회차를 사용하고 제목 불일치와 직접비 소계·간접비를 구분한다', () => {
  assert.equal(first.round,6);
  assert.equal(first.detailRound,2);
  assert.equal(first.month,'2026-03');
  assert.deepEqual(first.totals,[3000,3000,200,3200]);
  assert.equal(first.items.length,2);
});

test('계약 수량으로 동명 품목을 구분하고 행 재정렬에도 원래 등록 키를 찾는다', () => {
  const book = workbook(7,[20,10]);
  const audit = auditClaim(saved,upload(book));
  assert.equal(audit.matched,2);
  assert.equal(audit.blocked,false);
  assert.equal(audit.rows[0].ref.source,first.items[1].source_key);
  assert.equal(audit.differences,0);
  assert.equal(audit.delta,0);
});

test('등록본과 조정된 저장본을 별도로 비교하고 어느 자료도 수정하지 않는다', () => {
  const claim = upload(workbook(7,[10,20],[-1,0]));
  const prior = read(workbook(6,[10,20],[-1,0])).items;
  const snapshot = JSON.stringify([prior,saved,claim]);
  const audit = auditClaim(saved,claim,prior);
  assert.equal(audit.differences,1);
  assert.equal(audit.delta,-100);
  assert.equal(audit.savedDelta,0);
  assert.equal(audit.blocked,false);
  assert.equal(auditClaim(saved,claim).blocked,true);
  assert.equal(auditClaim(saved,claim,first.items).blocked,true);
  assert.equal(JSON.stringify([prior,saved,claim]),snapshot);
});

test('합계 0으로 상쇄되거나 수량만 다르더라도 각 행의 이월 오류가 남는다', () => {
  const audit = auditClaim(saved,upload(workbook(7,[10,20],[1,-1])),first.items);
  assert.equal(audit.savedDelta,0);
  assert.equal(audit.differences,2);
  assert.equal(audit.blocked,true);
  const prior = structuredClone(first.items);
  prior[0].cumulative_quantity++;
  assert.equal(auditClaim(saved,upload(workbook(7)),prior).blocked,true);
});

test('누락·중복·단가 변경 및 직전 회차가 없는 이월은 보류한다', () => {
  assert.throws(()=>makeRegistration(read(workbook(6,[10,10]))),/중복/);
  for (const q of [[10],[10,10],[10,21]]) assert.equal(auditClaim(saved,upload(workbook(7,q))).blocked,true);
  const changed = workbook(7);
  changed.worksheets[1].getCell('F8').value = 150;
  assert.equal(auditClaim(saved,upload(changed)).blocked,true);
  const eighth = upload(workbook(8));
  assert.equal(auditClaim(saved,eighth).blocked,true);
  assert.equal(auditClaim(saved,eighth,upload(workbook(7)).items).blocked,false);
});

test('잘못된 현장·열·동일 회차를 거부하고 0인 수식과 계산값 없는 수식을 구분한다', () => {
  assert.throws(()=>upload(workbook(6)),/이후/);
  const book = workbook(7);
  const sheet = book.worksheets[1];
  const format = detectFormat(book);
  format.starts[1] = 19;
  assert.throws(()=>read(book,format),/머리글/);
  sheet.getCell('U8').value = {formula:'1-1',result:0};
  assert.equal(auditClaim(saved,upload(book)).blocked,false);
  sheet.getCell('U8').value = {formula:'1-1'};
  assert.equal(auditClaim(saved,upload(book)).blocked,true);
  sheet.getCell('B2').value = '다른 현장';
  assert.throws(()=>upload(book),/현장/);
});
