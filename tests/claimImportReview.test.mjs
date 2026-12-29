import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { reviewClaimImport } from '../src/utils/claimImportReview.js';
import { restoreClaimFormulas, serializeClaimFormulas } from '../src/utils/claimWorksheet.js';
import { populateClaimTemplate, parseStandardClaimWorkbook } from '../src/utils/progressClaimTemplate.js';

const fixture = (count=5) => {
  const wb = new ExcelJS.Workbook();
  const contractRows=Array.from({length:count},(_,i)=>{
    const k=i+1;
    return {source_key:'key'+k,item_name:'품목'+k,classification:'L01 / P05',specification:'75T',unit:'M2',
      contract_quantity:100,sort_order:k,material_unit_price:300+k,labor_unit_price:600+2*k,expense_unit_price:100+k};
  });
  populateClaimTemplate(wb,{projectName:'Test현장',claimNo:1,baseMonth:'2026-12',contractVersionLabel:'최초계약',contractRows});
  for(let k=1;k<=count;k++){
    const f=k===2?'U7*2':k===3?'SUM(U7:U8)':k%5===0?'$U$7+'+(k%13):'';
    wb.worksheets[0].getCell('U'+(k+6)).value=f?{formula:f}:k===1?5:k%17;
  }
  return wb;
};
function preview(wb,existing=[],master=[]) {
  const template=parseStandardClaimWorkbook(wb,{reviewChanges:true});
  return reviewClaimImport({incoming:template.items,template,existing,master,saved:!!existing.length});
}
const reload=items=>restoreClaimFormulas(JSON.parse(JSON.stringify(serializeClaimFormulas(items))));

test('520개 품목 · 캐시 없는 수식 106건 복원, 재업로드 동일, 변경한 참조값만 연쇄 계산',()=>{
  const wb=fixture(520),first=preview(wb);
  assert.equal(first.imported,106);
  assert.deepEqual(first.sums.map(x=>x.after),[106184000,9117864,9117864]);
  const original=reload(first.next);
  original[1].process_type='P05';
  const again=preview(wb,original);
  assert.equal(again.kept,106);
  assert.equal(again.changed,false);
  assert.equal(again.next[1].process_type,'P05');
  assert.ok(again.details.every(d=>d.kind==='동일'));
  assert.equal(again.details[519].formula,'=$O$6+0');
  wb.worksheets[0].getCell('U7').value=8;
  wb.worksheets[0].getCell('U8').value=999;
  const revised=preview(wb,original);
  assert.deepEqual(revised.next.slice(0,3).map(r=>r.current_quantity),[8,16,24]);
  assert.equal(revised.details.filter(d=>d.kind==='변경').length,107);
  assert.equal(revised.warnings.length,0);
  assert.equal(revised.sums[1].after-revised.sums[1].before,revised.details.reduce((n,x)=>n+x.delta,0));
  assert.equal(original[0].current_quantity,5);
});

test('새 품목과 누락 품목을 분리하고 누락된 품목의 수식·연결·금액을 유지',()=>{
  const wb=fixture(),original=preview(wb).next;
  const sheet=wb.worksheets[0];
  sheet.getCell('E11').value=null;
  ['L01','P05','기본','추가','100T','M2',100,100,200,0].forEach((x,j)=>sheet.getRow(12).getCell(j+2).value=x);
  sheet.getCell('U12').value=3;
  const p=preview(wb,original);
  assert.equal(p.details.filter(x=>x.kind==='삭제 후보').length,1);
  assert.equal(p.details.filter(x=>x.kind==='추가').length,1);
  assert.equal(p.details[4].formula,'=$O$6+5');
  assert.equal(p.sums[1].after-p.sums[1].before,900);
  assert.equal(p.sync.length,5);
});

test('저장된 계약 변경 및 중복 키, 순환 참조 보호',()=>{
  const wb=fixture(),orig=preview(wb).next;
  const sheet=wb.worksheets[0];
  sheet.getCell('H7').value=105;
  assert.match(preview(wb,orig).warnings[0],/새 계약 버전/);
  sheet.getCell('U7').value={formula:'U8'};
  assert.throws(()=>preview(wb),/순환/);
  sheet.getCell('AF8').value='key1';
  assert.throws(()=>preview(wb),/중복/);
});
