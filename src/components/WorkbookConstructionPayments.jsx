import {useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {constructionPaymentScope,constructionPaymentTotals} from '../utils/laborConstructionPayments.js';
import {useWorkbookPanelDrag} from './useWorkbookPanelDrag';

const money=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4});
const quantity=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:3});

export default function WorkbookConstructionPayments({popup,month,process,initialSelection,monthUnits,teams,assignments,payments,
  editable,documentDirty,minimized,onMinimize,onClose,onOpenSheet,onApply,pendingDraft}){
  const title=useId(),content=useId();
  const panel=useRef(null),titleBar=useRef(null);
  const movement=useWorkbookPanelDrag(panel,minimized);
  const [scope,setScope]=useState(initialSelection.size?'selection':'month');
  const [drafts,setDrafts]=useState({});
  const [feedback,setFeedback]=useState(null);
  const selection=scope==='selection'?initialSelection:null;
  const {lines,unassigned,eligible}=useMemo(()=>constructionPaymentScope(monthUnits,selection,teams,assignments,payments),
    [monthUnits,selection,teams,assignments,payments]);
  const inputs=Object.values(drafts);
  const hasChanges=inputs.length>0;
  useLayoutEffect(()=>{
    pendingDraft.current=hasChanges;
    return ()=>{pendingDraft.current=false;};
  },[pendingDraft,hasChanges]);
  useLayoutEffect(()=>{titleBar.current?.focus({preventScroll:true});},[]);

  function confirmDiscard(){
    return !hasChanges||popup.confirm('아직 반영하지 않은 노무지급 금액을 버리시겠습니까?');
  }
  function chooseScope(next){
    if(next===scope||!confirmDiscard())return;
    setDrafts({});
    setFeedback(null);
    setScope(next);
  }
  function changeAmount(line,value){
    setDrafts(current=>{
      const next={...current};
      const previous=line.payment?.amount;
      if(!value.trim()&&(previous==null||previous===''))delete next[line.id];
      else next[line.id]={id:line.id,signature:line.signature,value};
      return next;
    });
    setFeedback(null);
  }
  function apply(event){
    event.preventDefault();
    if(!hasChanges||!editable)return;
    try{
      onApply({month,monthUnits,selection,updates:inputs});
      setDrafts({});
      setFeedback({text:'문서에 반영했습니다.'});
    }catch(error){
      setFeedback({error:true,text:error.message});
    }
  }

  let gross=0,net=0,invalid=0;
  const displayRows=lines.map(line=>{
    let totals=null,error='';
    const draft=drafts[line.id];
    try{
      totals=constructionPaymentTotals(line,draft?.value);
      if(totals?.net<0&&draft)throw Error('공제 후 지급액이 음수입니다.');
    }catch(exception){if(draft)error=exception.message;}
    if(error)invalid++;
    else if(totals){gross+=totals.gross;net+=totals.net;}
    return {line,error,totals,draft};
  });
  const stale=inputs.some(draft=>!lines.some(line=>line.id===draft.id&&line.signature===draft.signature));
  return <aside ref={panel} className="lw-construction-payments" data-minimized={minimized}
    role="dialog" aria-labelledby={title} style={movement.style}
    onKeyDown={event=>{
      if(event.key!=='Escape')return;
      event.preventDefault();event.stopPropagation();
      if(confirmDiscard())onClose();
    }}>
    <header ref={titleBar} tabIndex={0} title="제목 표시줄을 끌거나 방향키로 창 이동" {...movement.header}>
      <div><h2 id={title}>노무지급 작성</h2><p>{month.replace('-','년 ')}월{selection&&process?' · '+process:''}</p></div>
      <div className="lw-payment-window-actions">
        <button type="button" aria-expanded={!minimized} aria-controls={content}
          onClick={onMinimize}>{minimized?'펼치기':'최소화'}</button>
        <button type="button" className="lw-payment-close" aria-label="노무지급 작성 닫기"
          onClick={()=>{if(confirmDiscard())onClose();}}>×</button>
      </div>
    </header>
    <form id={content} hidden={minimized} onSubmit={apply}>
      <div className="lw-payment-scope">
        <div role="group" aria-label="노무지급 작성 범위">
          <button type="button" aria-pressed={scope==='selection'} onClick={()=>chooseScope('selection')}
            disabled={!initialSelection.size}>선택 범위</button>
          <button type="button" aria-pressed={scope==='month'} onClick={()=>chooseScope('month')}>해당 월 전체</button>
        </div>
        <button type="button" onClick={()=>{if(confirmDiscard())onOpenSheet();}}>지급 내역 시트</button>
      </div>
      <div className="lw-payment-table-scroll">
        {displayRows.length?<table aria-label="시공팀별 금액 입력">
          <thead><tr><th scope="col">시공팀</th><th scope="col">세대</th><th scope="col">시공 물량</th><th scope="col">금회금액 (원)</th></tr></thead>
          <tbody>{displayRows.map(({line,error,totals,draft})=><tr key={line.id}>
            <th scope="row">
              <span className="lw-payment-team"><i style={{backgroundColor:line.team.color||'#217346'}} aria-hidden="true"/>{line.team.name}</span>
              <small>{line.processes.join(' · ')}</small>
              <small>{line.payment?'기존 지급 내역':'새 지급 내역'}{line.outside>0&&' · 범위 밖 '+line.outside+'건 포함'}</small>
              {line.payment&&line.linkedHousehold&&<small>{line.linkedHousehold}{line.households>1&&' 외 '+(line.households-1)+'세대'}</small>}
            </th>
            <td>{money(line.households)}세대</td>
            <td>
              {[...line.amounts].map(([unit,value])=><span key={unit}>{quantity(value)}{unit?' '+unit:''}</span>)}
              {line.missing>0&&<small>물량 미등록 {money(line.missing)}건</small>}
              {!line.amounts.size&&!line.missing&&'–'}
            </td>
            <td className="lw-payment-amount">
              {editable&&line.editable?<input type="text" inputMode="numeric" autoComplete="off"
                aria-label={line.team.name+' '+(line.payment?'기존':'새')+' 금회금액'} aria-invalid={Boolean(error)}
                value={draft?.value??(line.payment?.amount==null||line.payment.amount===''||!totals?'':money(totals.gross))}
                onChange={event=>changeAmount(line,event.target.value)} placeholder="금액 입력"/>:
                <span>{totals?money(totals.gross):'–'}</span>}
              {line.payment&&!line.editable&&<small>수량·단가 지급</small>}
              {error&&<small role="alert">{error}</small>}
            </td>
          </tr>)}</tbody>
        </table>:<p className="lw-payment-empty">{eligible?'금월 시공 세대에 시공팀을 배정하면 여기에 표시됩니다.':'이 범위에 금월 시공 세대가 없습니다.'}</p>}
      </div>
      <footer>
        {unassigned>0&&<p className="lw-payment-unassigned">시공팀 미배정 {money(unassigned)}건</p>}
        {stale&&<p role="alert">배정이 변경되었습니다. 입력을 초기화하고 대상과 금액을 다시 확인해 주세요. <button type="button" onClick={()=>setDrafts({})}>입력 초기화</button></p>}
        {feedback&&<p role={feedback.error?'alert':'status'}>{feedback.text}{!feedback.error&&documentDirty&&' 상단의 문서 저장으로 확정하세요.'}</p>}
        <div className="lw-payment-totals">
          <span>금회금액 합계 <strong>{invalid||stale?'금액 확인':money(gross)+'원'}</strong></span>
          <span>지급액 합계 <strong>{invalid||stale?'금액 확인':money(net)+'원'}</strong></span>
          {editable&&<button type="submit" disabled={!hasChanges||Boolean(invalid)||stale}>문서에 반영</button>}
        </div>
      </footer>
    </form>
  </aside>;
}
