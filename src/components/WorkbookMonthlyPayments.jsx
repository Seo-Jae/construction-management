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

export default function WorkbookMonthlyPayments({popup,month,groups,process,onClose,onInspect,inspection}){
  const dialog=useRef(null);
  const title=useId();
  useLayoutEffect(()=>{
    const modal=dialog.current;
    if(onInspect)modal.show();
    else modal.showModal();
    return ()=>{if(modal.open)modal.close();};
  },[]);
  const shown=process?groups.filter(group=>group.code===process):groups;
  const total=shown.reduce((sum,group)=>sum+group.total,0);
  return createPortal(<dialog ref={dialog} className="lw-monthly-payment-dialog" data-map-review={onInspect?true:undefined}
    aria-modal={onInspect?undefined:true} aria-labelledby={title}
    onKeyDown={event=>{if(onInspect&&event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}}}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <div><h2 id={title}>금월 노무지급 내역</h2><p>{month.replace('-','년 ')}월</p></div>
      <button type="button" onClick={onClose} autoFocus>닫기</button>
    </header>
    <div className="lw-monthly-payment-body">
      {shown.length?shown.map(group=><details key={group.code} className="lw-monthly-payment-group" open={Boolean(process)}>
        <summary data-inspecting={inspection?.process===group.code||undefined}
          onClick={onInspect?()=>onInspect({process:group.code,label:group.label}):undefined}>
          <span>{group.code} {group.label}</span><strong>{money(group.total)}</strong>
        </summary>
        {group.phases.map(phase=><details key={phase.id} className="lw-monthly-payment-phase">
          <summary><span>{phase.label}</span><strong>{money(phase.total)}</strong></summary>
          <table>
            <thead><tr><th scope="col">지급대상</th><th scope="col">세대</th><th scope="col">지급액</th></tr></thead>
            <tbody>{phase.records.map(record=><tr key={record.id}>
              <td>{onInspect&&record.households.length?<button type="button" className="lw-monthly-payment-team"
                aria-pressed={inspection?.process===group.code&&inspection?.teamKey===record.teamKey}
                onClick={()=>onInspect({process:group.code,teamKey:record.teamKey,label:record.name||group.label})}>
                {record.name||'–'}
              </button>:record.name||'–'}</td><td>{householdLabel(record.households)}</td><td>{money(record.net)}</td>
            </tr>)}</tbody>
          </table>
        </details>)}
      </details>):<p>해당 월에 반영된 노무지급 내역이 없습니다.</p>}
    </div>
    <footer><span>지급액 합계</span><strong>{money(total)}</strong></footer>
  </dialog>,popup.document.body);
}
