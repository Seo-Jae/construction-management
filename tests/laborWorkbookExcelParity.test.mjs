import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {
  blankWorkbook, ledgerRows, monthDays, paymentResult, payrollRows, payrollSummary, splitRows, syncBasis, trunc, validateWorkbook,
} from '../src/utils/laborWorkbook.js';
import {amountFor} from '../src/utils/laborStatementExcel.js';
import {createLaborWorkbook} from '../src/utils/laborWorkbookExcel.js';
import {patchWorkbookCells,workbookFormulaReferences} from '../src/utils/laborWorkbookCells.js';
import {contractFormulaAddress,evaluateSheet} from '../src/utils/laborSheetFormula.js';

test('Windows Excel reproduces the familiar workbook calculations and exported report', {
  skip: process.platform !== 'win32', timeout: 60000,
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'labor-excel-parity-'));
  const reportPath = join(directory, 'report.xlsx');
  try {
    const item = {
      location: 'L01', composition: '단독', process: 'P01', item_name: '검증품목', specification: '', unit: 'M2',
      contract_quantity: 1.25, contract_material: 40.1, contract_labor: 50.2, contract_expense: 10.1,
      execution_quantity: 8.125, execution_labor: 25000.125,
    };
    item.contract_amount = amountFor(item, 'contract');
    const completed = {...item,item_name:'완료 검증품목',execution_quantity:10,execution_labor:100};
    const overrun = {...completed,item_name:'초과 검증품목'};
    const state = syncBasis(blankWorkbook('2024-02'), [item,completed,overrun], 'excel-parity');
    const [basisId,completedId,overrunId] = state.basis.map(row=>row.id);
    state.ledger[basisId] = {previous: 1.625};
    state.ledger[completedId] = {previous:10};
    state.ledger[overrunId] = {previous:11};
    patchWorkbookCells(state, 'ledger', [
      {id:basisId,key:'current',value:'=M4+0.5625'},
      {id:basisId,key:'previousAmount',value:'=IF(AA60="",37000.25,0)'},
    ]);
    state.formats[`ledger:${basisId}:current`] = {
      note:'검증 메모', numberFormat:'comma', decimals:2, align:'center', bold:true,
      fill:'#e2f0d9', borderBottom:'2px solid #223344',
    };
    state.workers = [{id: 'worker1', name: '가상 근로자 A'}, {id: 'worker2', name: '가상 근로자 B'}];
    state.payroll = [
      {id: 'row1', workerId: 'worker1', process: 'P01', rate: 205003, days: [4.25, 2.125, 1.625], meal: 1500, construction: 1000,
        settlementDeductions:[
          {category:'lodging',reason:'숙소비',amount:1000},{category:'meal',reason:'식대',amount:2000},
          {category:'construction',reason:'시공',amount:3000},{reason:'주차비',amount:30000},
        ]},
      {id: 'row2', workerId: 'worker1', process: 'P02', rate: 198000, days: [.5]},
      {id: 'row3', workerId: 'worker2', process: 'P01', rate: 181000, days: [.5], income: 0},
    ];
    state.split.row1={meal:1500};
    state.extraCells={ledger:{
      [JSON.stringify(['right',basisId+':0',0])]:{value:'25'},
      [JSON.stringify(['right',basisId+':0',1])]:{value:'=V4+M4'},
      [JSON.stringify(['right',basisId+':0',2])]:{value:'확장 입력 검증',format:{bold:true,fill:'#fff2cc'}},
      [JSON.stringify(['right',basisId+':0',3])]:{value:'=1/0'},
      [JSON.stringify(['bottom',0,0])]:{value:'아래 메모'},
    }};
    state.expenses=[{id:'expense',category:'지게차',amount:0}];
    patchWorkbookCells(state,'expenses',[{
      id:'expense',key:'amount',value:"=SUM('일용노무비명세서'!I5:I7)*1000+'내역서'!W4",
    }]);
    const contractFormula=contractFormulaAddress("=SUM('내역서'!V:V)+'내역서'!M4",false);
    const contractAmount=()=>evaluateSheet(
      [{contract_quantity:contractFormula}],{references:workbookFormulaReferences(state)},
    ).rows[0].contract_quantity;
    const statement = createLaborWorkbook(state, '가상 현장');
    await statement.xlsx.writeFile(reportPath);
    const script = fileURLToPath(new URL('./laborWorkbookExcelParity.ps1', import.meta.url));
    const execution = execFileSync('pwsh', ['-NoProfile','-File',script,'-ReportPath',reportPath], {
      encoding: 'utf8', timeout: 50000, windowsHide: true,
    });
    const excel = JSON.parse(execution.trim());
    const ledger = ledgerRows(state)[0];
    assert.deepEqual(excel.money, {
      K1: item.contract_amount, L2: ledger.budget, M2: ledger.currentAmount, N2: ledger.cumulative,
      O2: ledger.cumulativeAmount, P2: ledger.remaining, Q2: ledger.remainingAmount,
      I3: paymentResult({quantity: 199.95, rate: 749.99, cut: 100}).gross,
      J3: trunc(.9999*1.0001),
      K3: trunc(.29*100),
    });
    const pay = payrollRows(state)[0];
    const summary = payrollSummary(state);
    assert.deepEqual(excel.payroll, {
      K5: pay.workDays, L5: pay.gross, M5: pay.income, N5: pay.resident, O5: pay.pension, P5: pay.health,
      Q5: pay.care, R5: pay.employment, U5: pay.deduction, V5: pay.net,
      K6: monthDays('2025-02'), L6: monthDays('2024-02'), M6: monthDays('2025-04'), N6: monthDays('2025-07'),
      K7: 1.25, K8: summary.attendance[0],
    });
    assert.deepEqual(excel.report.ledger, {
      '노무비 예산': ledger.budget, '금회 금액': ledger.currentAmount, '누계 수량': ledger.cumulative,
      '누계 금액': ledger.cumulativeAmount, '잔여 수량': ledger.remaining, '잔여 금액': ledger.remainingAmount,
    });
    assert.deepEqual(excel.report.payroll, {
      '공수 합계': pay.workDays, '공제 내역': pay.settlementAdjustment, '총액': pay.statementTotal, '소득세': pay.income, '주민세': pay.resident,
      '국민연금': pay.pension, '건강보험': pay.health, '장기요양': pay.care, '고용보험': pay.employment,
      '공제합계': pay.deduction, '수령액': pay.net,
    });
    const split=splitRows(state)[0];
    assert.deepEqual(excel.report.split,{I5:split.amount,J5:split.lodging,K5:split.meal,L5:split.construction,M5:split.otherDeduction,N5:split.payout});
    assert.deepEqual(excel.report.attendance, {'1일':2,'2일':1,'3일':1,'공수 합계':summary.totalAttendance});
    assert.deepEqual(excel.report.aggregate, {B3:summary.workDays,E3:summary.statementTotal});
    const progressStyles=excel.report.progressStyles;
    for(const address of ['S6','T6','U6']){
      assert.equal(progressStyles[address].fill,0xebe7e5);
      assert.equal(progressStyles[address].font,0x8b7464);
    }
    assert.equal(progressStyles.U6.value,1);
    assert.equal(progressStyles.U7.value,1.1);
    assert.equal(progressStyles.U7.font,0x2828c6);
    assert.equal(progressStyles.U7.fill,progressStyles.U7.baseFill);
    assert.equal(excel.report.current.value, 2.1875);
    assert.match(excel.report.current.formula, /M5/);
    assert.equal(excel.report.current.numberFormat, '#,##0.00;-#,##0.00;"-"');
    assert.equal(excel.report.current.align, -4108);
    assert.equal(excel.report.current.bold, true);
    assert.equal(excel.report.current.fill, 0xd9f0e2);
    assert.equal(excel.report.current.borderWeight, -4138);
    assert.equal(excel.report.current.note, '검증 메모');
    assert.deepEqual(excel.report.unmapped, {
      value:37000.25,isFormula:true,
    });
    assert.match(excel.report.extended.formula,/수식 참조/);
    assert.equal(excel.report.extended.value,state.expenses[0].amount);
    assert.equal(excel.report.extended.after,state.expenses[0].amount+1);
    assert.deepEqual(excel.report.extension, {
      originalAddress:'V4',entered:25,formulaValue:26.625,text:'확장 입력 검증',
      bold:true,fill:0xccf2ff,error:'#DIV/0!',below:'아래 메모',expenseAfterEditing:state.expenses[0].amount+3,
    });
    assert.equal(excel.report.contract.value,contractAmount());
    const changed=structuredClone(state);
    patchWorkbookCells(changed,'ledger',[{id:basisId,key:'previous',value:2.625}]);
    assert.equal(excel.report.extended.after,changed.expenses[0].amount);
    assert.equal(excel.report.contract.after,evaluateSheet(
      [{contract_quantity:contractFormula}],{references:workbookFormulaReferences(changed)},
    ).rows[0].contract_quantity);
    assert.deepEqual(excel.persistence, {
      formula: '=G10*2',value:22,bold:true,format:'#,##0.00',note:'Parity note',merge:'H10:I10',
      printArea:'$A$1:$I$20',paperSize:8,orientation:2,breakRow:12,
    });
    assert.deepEqual(validateWorkbook(state), []);
    state.payroll[0].days[29] = .5;
    assert.match(validateWorkbook(state).join('\n'), /없는 날짜/);
  } finally {
    await rm(reportPath, {force:true});
    await rmdir(directory);
  }
});
