import {useMemo,useState} from 'react';
import {DirectLaborDialog} from './WorkbookDirectLabor';
import {laborDeductionCover,LABOR_COVER_AMOUNTS,PAYROLL_DEDUCTION_CATEGORIES,payrollDeductionCategory,splitRows,uid} from '../utils/laborWorkbook';
import {PAYROLL_FIRST_ROW} from '../utils/laborWorkbookLayout';
import {formatLaborPaymentAmount as won} from '../utils/laborPaymentReview';
import {workbookWarningText} from '../utils/workbookWarning';

const categories=Object.entries(PAYROLL_DEDUCTION_CATEGORIES);
const draftEntries=entries=>entries.map(entry=>({
  key:uid(),category:payrollDeductionCategory(entry),reason:entry.reason,amount:entry.amount.toLocaleString('ko-KR'),
}));

export function WorkbookPayrollDeductions({state,initialRowId,editable,onApply,onClose}){
  const rows=useMemo(()=>splitRows(state).flatMap((row,index)=>row.name?
    [{...row,sheetRow:PAYROLL_FIRST_ROW+2*index}]:[]),[state]);
  const initial=rows.find(row=>row.id===initialRowId)??rows[0];
  const [id,setId]=useState(initial?.id??'');
  const [expected,setExpected]=useState(initial?.settlementDeductions??[]);
  const [entries,setEntries]=useState(()=>draftEntries(initial?.settlementDeductions??[]));
  const [error,setError]=useState('');
  const row=rows.find(item=>item.id===id);
  const draftAmount=entries.reduce((total,entry)=>{
    const amount=Number(entry.amount.replaceAll(',',''));
    return total+(Number.isSafeInteger(amount)&&amount>0?amount:0);
  },0);
  function selectRow(nextId){
    const deductions=rows.find(item=>item.id===nextId)?.settlementDeductions??[];
    setId(nextId);
    setExpected(deductions);
    setEntries(draftEntries(deductions));
    setError('');
  }
  function changeEntry(key,field,value){
    setEntries(list=>list.map(entry=>entry.key===key?{...entry,[field]:value}:entry));
    setError('');
  }
  function apply(event){
    event.preventDefault();
    if(!editable||!row)return;
    try{
      const changes=entries.flatMap(({category,reason,amount})=>reason.trim()||amount.trim()?[{category,reason,amount}]:[]);
      onApply(id,expected,changes);
    }catch(issue){setError(workbookWarningText(issue.message));}
  }
  return <DirectLaborDialog title="공제 내역" onClose={onClose} className="lw-payroll-deduction-dialog">
    <form onSubmit={apply}>
      <div className="lw-payroll-deduction-body">
        {row?<label className="lw-payroll-deduction-worker">
          명세서 근로자
          <select value={id} onChange={event=>selectRow(event.target.value)}>
            {rows.map(item=><option key={item.id} value={item.id}>
              {item.sheetRow}행 · {item.name}{item.process?' · '+item.process:''}
            </option>)}
          </select>
        </label>:<p>일용노무비명세서에 입력된 근로자가 없습니다.</p>}
        {row&&<>
          <DeductionTotals amounts={[
            ['공제 전 노임',row.amount],['공제액',draftAmount],['명세서 총액',row.amount-draftAmount],
          ]}/>
          <div className="lw-payroll-deduction-list" tabIndex={0} aria-label="공제 항목">
            <table>
              <thead><tr><th scope="col">공제 분류</th><th scope="col">공제 사유</th><th scope="col">공제액 (원)</th>
                {editable&&<th scope="col">삭제</th>}</tr></thead>
              <tbody>
                {entries.map(({key,category,reason,amount},index)=><tr key={key}>
                  <td className="lw-payroll-deduction-category">{editable?
                    <select aria-label={index+1+'번째 공제 분류'} value={category}
                      onChange={event=>changeEntry(key,'category',event.target.value)}>
                      {categories.map(([value,label])=><option key={value} value={value}>{label}</option>)}
                    </select>:PAYROLL_DEDUCTION_CATEGORIES[category]}</td>
                  <td>{editable?<input type="text" aria-label={index+1+'번째 공제 사유'} value={reason}
                    onChange={event=>changeEntry(key,'reason',event.target.value)}/>:reason}</td>
                  <td className="lw-payroll-deduction-amount">{editable?<input type="text" inputMode="numeric"
                    aria-label={index+1+'번째 공제액'} value={amount}
                    onChange={event=>changeEntry(key,'amount',event.target.value)}
                    onBlur={()=>{const value=Number(amount.replaceAll(',',''));
                      if(/^[\d,]+$/.test(amount.trim())&&Number.isSafeInteger(value)&&value>0)changeEntry(key,'amount',value.toLocaleString('ko-KR'));
                    }}/>:amount}</td>
                  {editable&&<td><button type="button" aria-label={index+1+'번째 공제 항목 삭제'}
                    onClick={()=>{setEntries(list=>list.filter(entry=>entry.key!==key));setError('');}}>삭제</button></td>}
                </tr>)}
                {!entries.length&&<tr><td colSpan={editable?4:3}>입력한 공제 내역이 없습니다.</td></tr>}
              </tbody>
            </table>
          </div>
          {editable&&<div><button type="button" onClick={()=>setEntries(list=>[...list,{key:uid(),category:'other',reason:'',amount:''}])}>
            공제 추가
          </button></div>}
        </>}
        {error&&<p className="lw-payroll-deduction-error" role="alert">{error}</p>}
      </div>
      <footer>
        <button type="button" onClick={onClose}>{editable?'취소':'닫기'}</button>
        {editable&&<button type="submit" disabled={!row||(!expected.length&&!entries.length)} className="lw-direct-labor-primary">문서에 반영</button>}
      </footer>
    </form>
  </DirectLaborDialog>;
}

function DeductionTotals({amounts}){
  return <dl className="lw-payroll-deduction-totals">
    {amounts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{won(value)}</dd></div>)}
  </dl>;
}

export function WorkbookLaborCover({state,projectName,onClose}){
  const cover=laborDeductionCover(state);
  return <DirectLaborDialog title="노임현황 갑지" onClose={onClose} className="lw-payroll-deduction-dialog lw-labor-cover-dialog">
    <div className="lw-payroll-deduction-body">
      <p>{projectName} · {state.month}</p>
      <DeductionTotals amounts={LABOR_COVER_AMOUNTS.map(([key,label])=>[label,cover[key]])}/>
      <div className="lw-payroll-deduction-list" tabIndex={0} aria-label="명세서 공제 내역">
        <table>
          <thead><tr><th scope="col">명세서</th><th scope="col">성명</th><th scope="col">공제 분류</th><th scope="col">공제 사유</th><th scope="col">공제액 (원)</th></tr></thead>
          <tbody>
            {cover.details.map((entry,index)=><tr key={entry.payrollId+':'+index}>
              <td>{entry.sheetRow}행</td><td>{entry.name}</td><td>{PAYROLL_DEDUCTION_CATEGORIES[entry.category]}</td>
              <td>{entry.reason}</td><td className="lw-payroll-deduction-amount">{won(entry.amount)}</td>
            </tr>)}
            {!cover.details.length&&<tr><td colSpan={5}>이번 달에 입력한 명세서 공제 내역이 없습니다.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
    <footer><button type="button" onClick={onClose}>닫기</button></footer>
  </DirectLaborDialog>;
}
