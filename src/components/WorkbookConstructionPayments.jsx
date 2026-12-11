import {useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {constructionPaymentScope,constructionPaymentTotals,constructionPaymentUnit,MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH} from '../utils/laborConstructionPayments.js';
import {useWorkbookPanelDrag} from './useWorkbookPanelDrag';

const money=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4});
const quantity=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:3});

export default function WorkbookConstructionPayments({popup,month,process,initialSelection,monthUnits,teams,assignments,payments,
  editable,documentDirty,minimized,onMinimize,onClose,onOpenSheet,onApply,pendingDraft}){
  const title=useId(),content=useId(),unitList=useId();
  const panel=useRef(null),titleBar=useRef(null);
  const movement=useWorkbookPanelDrag(panel,minimized);
  const [scope,setScope]=useState(initialSelection.size?'selection':'month');
  const [drafts,setDrafts]=useState({});
  const [feedback,setFeedback]=useState(null);
  const selection=scope==='selection'?initialSelection:null;
  const {lines,unassigned,eligible}=useMemo(()=>constructionPaymentScope(monthUnits,selection,teams,assignments,payments),
    [monthUnits,selection,teams,assignments,payments]);
  const unitOptions=[...new Set(['세대',...lines.flatMap(line=>[line.payment?.unit,...line.amounts.keys()]),'M2','M','EA','식','공수'].filter(Boolean))];
  const inputs=Object.values(drafts);
  const hasChanges=inputs.length>0;
  useLayoutEffect(()=>{
    pendingDraft.current=hasChanges;
    return ()=>{pendingDraft.current=false;};
  },[pendingDraft,hasChanges]);
  useLayoutEffect(()=>{titleBar.current?.focus({preventScroll:true});},[]);

  function confirmDiscard(){
    return !hasChanges||popup.confirm('아직 반영하지 않은 노무지급 입력을 버리시겠습니까?');
  }
  function chooseScope(next){
    if(next===scope||!confirmDiscard())return;
    setDrafts({});
    setFeedback(null);
    setScope(next);
  }
  function changeField(line,field,value){
    setDrafts(current=>{
      const next={...current};
      const draft=current[line.id]??{id:line.id,signature:line.signature};
      const change={...draft,[field]:value};
      if(value.trim()===String(line.payment?.[field]??''))delete change[field];
      if(change.amount===undefined&&change.unit===undefined)delete next[line.id];
      else next[line.id]=change;
      return next;
    });
    setFeedback(null);
  }
  function apply(event){
    event.preventDefault();
    if(!hasChanges||!editable||invalid||stale)return;
    try{
      onApply({month,monthUnits,selection,updates:inputs});
      setDrafts({});
      setFeedback({text:'문서에 반영했습니다.'});
    }catch(error){
      setFeedback({error:true,text:error.message});
    }
  }

  let gross=0,net=0,invalid=false,invalidAmount=false;
  const displayRows=lines.map(line=>{
    let totals=null,amountError='',unitError='';
    const draft=drafts[line.id];
    const unit=draft?.unit??line.payment?.unit??'';
    if(draft){
      try{constructionPaymentUnit(unit);}
      catch(error){unitError=error.message;}
    }
    try{
      if(draft&&draft.amount===undefined&&(line.payment?.amount==null||line.payment.amount==='')){
        throw Error('금회금액을 입력해 주세요.');
      }
      totals=constructionPaymentTotals(line,draft?.amount);
      if(totals?.net<0&&draft)throw Error('공제 후 지급액이 음수입니다.');
    }catch(error){if(draft)amountError=error.message;}
    if(amountError)invalidAmount=true;
    else if(totals){gross+=totals.gross;net+=totals.net;}
    if(amountError||unitError)invalid=true;
    return {line,unit,unitError,amountError,totals,draft};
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
      <datalist id={unitList}>{unitOptions.map(unit=><option key={unit} value={unit}/>)}</datalist>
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
          <thead><tr><th scope="col">시공팀</th><th scope="col">세대</th><th scope="col">시공 물량</th><th scope="col">지급 단위</th><th scope="col">금회금액 (원)</th></tr></thead>
          <tbody>{displayRows.map(({line,unit,unitError,amountError,totals,draft})=><tr key={line.id}>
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
            <td className="lw-payment-unit">
              {editable&&line.editable?<input type="text" list={unitList} autoComplete="off"
                aria-label={line.team.name+' '+(line.payment?'기존':'새')+' 지급 단위'} aria-invalid={Boolean(unitError)}
                value={unit} maxLength={MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH}
                onChange={event=>changeField(line,'unit',event.target.value)} placeholder="단위 입력"/>:
                <span>{unit||'–'}</span>}
              {unitError&&<small role="alert">{unitError}</small>}
            </td>
            <td className="lw-payment-amount">
              {editable&&line.editable?<input type="text" inputMode="numeric" autoComplete="off"
                aria-label={line.team.name+' '+(line.payment?'기존':'새')+' 금회금액'} aria-invalid={Boolean(amountError)}
                value={draft?.amount??(line.payment?.amount==null||line.payment.amount===''||!totals?'':money(totals.gross))}
                onChange={event=>changeField(line,'amount',event.target.value)} placeholder="금액 입력"/>:
                <span>{totals?money(totals.gross):'–'}</span>}
              {line.payment&&!line.editable&&<small>수량·단가 지급</small>}
              {amountError&&<small role="alert">{amountError}</small>}
            </td>
          </tr>)}</tbody>
        </table>:<p className="lw-payment-empty">{eligible?'금월 시공 세대에 시공팀을 배정하면 여기에 표시됩니다.':'이 범위에 금월 시공 세대가 없습니다.'}</p>}
      </div>
      <footer>
        {unassigned>0&&<p className="lw-payment-unassigned">시공팀 미배정 {money(unassigned)}건</p>}
        {stale&&<p role="alert">배정이 변경되었습니다. 입력을 초기화하고 대상과 입력값을 다시 확인해 주세요. <button type="button" onClick={()=>setDrafts({})}>입력 초기화</button></p>}
        {feedback&&<p role={feedback.error?'alert':'status'}>{feedback.text}{!feedback.error&&documentDirty&&' 상단의 문서 저장으로 확정하세요.'}</p>}
        <div className="lw-payment-totals">
          <span>금회금액 합계 <strong>{invalidAmount||stale?'입력 확인':money(gross)+'원'}</strong></span>
          <span>지급액 합계 <strong>{invalidAmount||stale?'입력 확인':money(net)+'원'}</strong></span>
          {editable&&<button type="submit" disabled={!hasChanges||invalid||stale}>문서에 반영</button>}
        </div>
      </footer>
    </form>
  </aside>;
}
