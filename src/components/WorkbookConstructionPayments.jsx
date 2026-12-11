import {useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {constructionPaymentScope,constructionPaymentBasis,constructionPaymentTotals,MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH}
  from '../utils/laborConstructionPayments.js';
import {useWorkbookPanelDrag} from './useWorkbookPanelDrag';

const money=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4});
const quantity=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:6});

function formatRate(value){
  const text=String(value).trim();
  const digits=text.replaceAll(',','');
  return /^\d+$/.test(digits)?digits.replace(/\B(?=(\d{3})+(?!\d))/g,','):text;
}

function PaymentUnitInput({label,unit,options,onChange}){
  return <div className="lw-payment-unit-picker">
    <input type="text" autoComplete="off" aria-label={label+' 지급 단위'} value={unit}
      maxLength={MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH} onChange={event=>onChange(event.target.value)} placeholder="단위 입력"/>
    <div>
      <select aria-label={label+' 지급 단위 목록'} value="" onChange={event=>onChange(event.target.value)}
        onKeyDown={event=>{if(event.key==='Escape')event.stopPropagation();}}>
        <option value="" disabled hidden>단위 선택</option>
        {options.map(option=><option key={option}>{option}</option>)}
      </select>
      <span aria-hidden="true">▾</span>
    </div>
  </div>;
}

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
      const change={...(current[line.id]??{id:line.id,signature:line.signature}),[field]:value};
      if(field==='unit')delete change.quantity;
      const initial=constructionPaymentBasis(line,field==='quantity'?{unit:change.unit,rate:change.rate}:undefined);
      const original=field==='rate'?formatRate(initial.rate):String(initial[field]??'');
      if(value.trim()===original)delete change[field];
      if(change.rate===undefined&&change.quantity===undefined&&change.unit===undefined)delete next[line.id];
      else next[line.id]=change;
      return next;
    });
    setFeedback(null);
  }
  function changeRate(line,event){
    const input=event.currentTarget;
    const raw=input.value,formatted=formatRate(raw);
    changeField(line,'rate',formatted);
    if(raw===formatted||input.selectionStart==null)return;
    const digitsBefore=raw.slice(0,input.selectionStart).replaceAll(',','').length;
    popup.requestAnimationFrame(()=>{
      if(input.ownerDocument.activeElement!==input||input.value!==formatted)return;
      let caret=0,count=0;
      while(caret<formatted.length&&count<digitsBefore){
        if(formatted[caret]!==',')count++;
        caret++;
      }
      input.setSelectionRange(caret,caret);
    });
  }
  function apply(event){
    event.preventDefault();
    if(!hasChanges||!editable||firstError||stale)return;
    try{
      onApply({month,monthUnits,selection,updates:inputs});
      setDrafts({});
      setFeedback({text:'문서에 반영했습니다.'});
    }catch(error){
      setFeedback({error:true,text:error.message});
    }
  }

  let gross=0,net=0,firstError='';
  const displayRows=lines.map(line=>{
    const draft=drafts[line.id];
    const basis=constructionPaymentBasis(line,draft);
    let totals=null;
    try{totals=constructionPaymentTotals(line,draft);}
    catch(error){if(draft&&!firstError)firstError=error.message;}
    if(totals){gross+=totals.gross;net+=totals.net;}
    return {line,basis,totals};
  });
  const stale=inputs.some(draft=>!lines.some(line=>line.id===draft.id&&line.signature===draft.signature));
  const notice=stale?'배정이 변경되었습니다. 입력을 초기화하고 대상을 확인해 주세요.':
    feedback?feedback.text+(!feedback.error&&documentDirty?' 상단의 문서 저장으로 확정하세요.':''):firstError;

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
        {displayRows.length?<table aria-label="시공팀별 단가와 지급금액">
          <colgroup><col/><col/><col/><col/><col/><col/></colgroup>
          <thead><tr><th scope="col">시공팀</th><th scope="col">시공 물량</th><th scope="col">지급 단위</th>
            <th scope="col">지급 수량</th><th scope="col">단가 (원)</th><th scope="col">금회금액 (원)</th></tr></thead>
          <tbody>{displayRows.map(({line,basis,totals})=>{
            const label=line.team.name+' '+(line.payment?'기존':'새');
            return <tr key={line.id}>
              <th scope="row">
                <span className="lw-payment-team"><i style={{backgroundColor:line.team.color||'#217346'}} aria-hidden="true"/>{line.team.name}</span>
                <small>{line.processes.join(' · ')}</small>
                <small>{line.payment?(basis.directAmount?'기존 총액':'기존 지급 내역'):'새 지급 내역'}{line.outside>0&&' · 범위 밖 '+line.outside+'건 포함'}</small>
                {line.payment&&line.linkedHousehold&&<small>{line.linkedHousehold}{line.households>1&&' 외 '+(line.households-1)+'세대'}</small>}
              </th>
              <td>
                {[...line.amounts].map(([unit,value])=><span key={unit}>{quantity(value)}{unit?' '+unit:''}</span>)}
                <small>{money(line.households)}세대{line.missing>0&&' · 물량 미등록 '+money(line.missing)+'건'}</small>
              </td>
              <td className="lw-payment-unit">
                {editable?<PaymentUnitInput label={label} unit={basis.unit} options={unitOptions}
                  onChange={value=>changeField(line,'unit',value)}/>:<span>{basis.unit||'–'}</span>}
              </td>
              <td className="lw-payment-number">
                {editable&&basis.manualQuantity?
                  <input type="text" inputMode="decimal" autoComplete="off" aria-label={label+' 지급 수량'}
                    value={basis.quantity??''} onChange={event=>changeField(line,'quantity',event.target.value)} placeholder="수량 입력"/>:
                  <output aria-label={label+' 지급 수량'}>{typeof basis.quantity==='number'?quantity(basis.quantity):basis.quantity??'–'}</output>}
              </td>
              <td className="lw-payment-number">
                {editable?<input type="text" inputMode="numeric" autoComplete="off" aria-label={label+' 단가'}
                  value={formatRate(basis.rate)} onChange={event=>changeRate(line,event)} placeholder="단가 입력"/>:
                  <span>{formatRate(basis.rate)||'–'}</span>}
              </td>
              <td className="lw-payment-number lw-payment-result">
                <output aria-label={label+' 금회금액'}>{totals?money(totals.gross):'–'}</output>
              </td>
            </tr>;
          })}</tbody>
        </table>:<p className="lw-payment-empty">{eligible?'금월 시공 세대에 시공팀을 배정하면 여기에 표시됩니다.':'이 범위에 금월 시공 세대가 없습니다.'}</p>}
      </div>
      <footer>
        {unassigned>0&&<p className="lw-payment-unassigned">시공팀 미배정 {money(unassigned)}건</p>}
        <div className="lw-payment-status" role={stale||feedback?.error?'alert':'status'}>
          <span title={notice}>{notice}</span>
          {stale&&<button type="button" onClick={()=>setDrafts({})}>입력 초기화</button>}
        </div>
        <div className="lw-payment-totals">
          <span>금회금액 합계 <strong>{firstError||stale?'입력 확인':money(gross)+'원'}</strong></span>
          <span>지급액 합계 <strong>{firstError||stale?'입력 확인':money(net)+'원'}</strong></span>
          {editable&&<button type="submit" disabled={!hasChanges||!!firstError||stale}>문서에 반영</button>}
        </div>
      </footer>
    </form>
  </aside>;
}
