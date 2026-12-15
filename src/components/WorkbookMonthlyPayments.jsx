import {useId,useLayoutEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {formatLaborPaymentAmount as money} from '../utils/laborPaymentReview';

const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:0});

function householdLabel(households){
  const [first]=households;
  if(!first)return '–';
  const location=String(first.building).replace(/동$/,'')+'동 '+String(first.unit).replace(/호$/,'')+'호';
  return households.length>1?location+' 외 '+number.format(households.length-1)+'세대':location;
}

export default function WorkbookMonthlyPayments({popup,month,groups,reportRows=[],process,onClose}){
  const dialog=useRef(null);
  const title=useId();
  useLayoutEffect(()=>{
    const modal=dialog.current;
    modal.showModal();
    return ()=>{if(modal.open)modal.close();};
  },[]);
  const constructionByCode=new Map(groups.map(group=>[group.code,group]));
  const shown=reportRows.filter(row=>!row._footer&&row._hasLaborPayments&&(!process||row.code===process));
  const total=shown.reduce((sum,row)=>sum+row.laborPaymentAmount,0);
  return createPortal(<dialog ref={dialog} className="lw-monthly-payment-dialog" aria-modal="true" aria-labelledby={title}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <div><h2 id={title}>금월 노무지급 내역</h2><p>{month.replace('-','년 ')}월</p></div>
      <button type="button" onClick={onClose} autoFocus>닫기</button>
    </header>
    <div className="lw-monthly-payment-body">
      {shown.length?shown.map(row=>{
        const construction=constructionByCode.get(row.code);
        return <details key={row.code} className="lw-monthly-payment-group" open={Boolean(process)}>
          <summary>
            <span>{row.code===row.label?row.label:row.code+' '+row.label}</span>
            <strong>{row.laborPaymentAmount?money(row.laborPaymentAmount):'–'}</strong>
          </summary>
          {row.currentDetails.length>0&&<div className="lw-monthly-payment-phase">
            <table aria-label={row.label+' 금월 집계 품목'}>
              <thead><tr><th scope="col">집계 품목</th><th scope="col">금월 집행액</th></tr></thead>
              <tbody>{row.currentDetails.map(detail=><tr key={detail.id}>
                <td>{detail.label}{detail.description&&<small>{detail.description}</small>}
                  {detail.linkedAmount>0&&<small>명세서 연결액 {money(detail.linkedAmount)}</small>}</td>
                <td>{money(detail.amount)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          {construction&&<section className="lw-monthly-payment-phase">
            <h3><span>시공팀 지급작성</span><strong>{money(construction.total)}</strong></h3>
            {construction.phases.map(phase=><details key={phase.id} className="lw-monthly-payment-phase">
              <summary><span>{phase.label}</span><strong>{money(phase.total)}</strong></summary>
              <table aria-label={phase.label+' 시공팀 지급작성'}>
                <thead><tr><th scope="col">지급대상</th><th scope="col">세대</th><th scope="col">지급액</th></tr></thead>
                <tbody>{phase.records.map(record=><tr key={record.id}>
                  <td>{record.name||'–'}</td><td>{householdLabel(record.households)}</td><td>{money(record.net)}</td>
                </tr>)}</tbody>
              </table>
            </details>)}
          </section>}
        </details>;
      }):<p>해당 월에 반영된 노무지급 내역이 없습니다.</p>}
    </div>
    <footer><span>금월 집행액 합계</span><strong>{money(total)}</strong></footer>
  </dialog>,popup.document.body);
}
