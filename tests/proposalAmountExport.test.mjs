import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { downloadApprovalReportExcel } from '../src/utils/approvalReportExcel.js';
import { proposalAmount, proposalAmountText } from '../src/utils/proposalReport.js';

// node --test --test-reporter=spec tests/proposalAmountExport.test.mjs
// 품의 목록에서 저장된 문서를 수정 없이 열고, 미리보기와 내려받은 엑셀 E35를 비교한다.
test('품의보고서 저장 금액과 미리보기·엑셀 E35가 일치한다', async t => {
  const template = await readFile(new URL('../public/templates/품의보고.xlsx', import.meta.url));
  t.mock.method(globalThis, 'fetch', async path => {
    assert.equal(path, '/templates/품의보고.xlsx');
    return new Response(template);
  });

  // 브라우저가 다운로드 링크를 누르는 시점에 파일을 메모리에서 받는다.
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  let file;
  globalThis.document = {
    body: { appendChild() {} },
    createElement(tag) {
      assert.equal(tag, 'a');
      return {
        click() { file = resolveObjectURL(this.href); },
        remove() {},
      };
    },
  };

  for (const [label, amount, expectedDisplay, expectedCell] of [
    ['숫자로만 저장한 문자열', '2860000', '2,860,000', 2_860_000],
    ['숫자로 저장한 금액', 2860000, '2,860,000', 2_860_000],
    ['쉼표가 있는 문자열', '2,860,000', '2,860,000', 2_860_000],
    ['공백과 쉼표가 있는 문자열', ' 2,860,000 ', '2,860,000', 2_860_000],
    ['숫자형 0원', 0, '0', 0],
    ['문자열 0원', '0', '0', 0],
    ['미입력', '', '', ''],
    ['공백만 저장된 금액', '  ', '', ''],
    ['빈 값', null, '', ''],
    ['금액 항목 없음', undefined, '', ''],
  ]) {
    await t.test(label, async () => {
      file = undefined;
      const payload = { reportDate: '2026-12-26', title: '장비 임차', itemName: '고소작업대', amount };
      const display = proposalAmount(payload.amount);
      assert.equal(display, expectedDisplay, '품의보고서 미리보기 금액');
      assert.equal(proposalAmountText(amount), String(expectedCell), '이어서 작성할 때의 금액');
      await downloadApprovalReportExcel({
        report_type: 'proposal', project_name: '가상현장', requester_name: '시험작성자', payload,
      });
      assert.ok(file, '엑셀 파일이 생성되어야 합니다.');
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      const sheet = book.worksheets[0];
      assert.equal(sheet.getCell('C35').value, payload.itemName);
      const cell = sheet.getCell('E35');
      const actual = cell.value;
      const won = value => {
        if (value === '' || value == null) return '빈칸';
        return Number.isFinite(value) ? value.toLocaleString('ko-KR') + '원' : String(value);
      };
      assert.equal(actual, expectedCell,
        `2026-12 고소작업대 · 미리보기 ${display ? display + '원' : '빈칸'} · 엑셀 E35 기대값 ${won(expectedCell)}, 실제값 ${won(actual)}`);
      if (expectedCell !== '') assert.equal(cell.numFmt, '#,##0', '0원을 포함한 천 단위 숫자 서식');
      assert.equal(payload.amount, amount, '다운로드 후 원본 저장값 유지');
    });
  }
});
