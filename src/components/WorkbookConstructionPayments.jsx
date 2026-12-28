import DashboardToast from './DashboardToast.jsx';
import { confirmIn } from '../utils/erpFeedback.js';
import {useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {constructionPaymentScope,constructionPaymentBasis,constructionPaymentTotals,MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH}
  from '../utils/laborConstructionPayments.js';
import {formatLaborPaymentAmount} from '../utils/laborPaymentReview.js';

const money=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:4});
const quantity=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:6});
const detailFields=[
  ['unit','지급 단위'],['quantity','지급 수량'],['rate','단가 (원)'],['amount','금회금액 (원)'],
];

function formatWon(value){
  const text=String(value??'').trim();
  const digits=text.replaceAll(',','');
  return /^\d+$/.test(digits)?digits.replace(/\B(?=(\d{3})+(?!\d))/g,','):text;
}

function PaymentUnitInput({label,unit,options,onChange,popup}){
  const id=useId(),picker=useRef(null),menu=useRef(null),trigger=useRef(null),input=useRef(null);
  const [expanded,setExpanded]=useState(false);
  const listLabel=label+" 지급 단위 목록";

  function positionMenu(){
    const rect=picker.current.getBoundingClientRect(),edge=6,gap=3;
    const below=popup.innerHeight-rect.bottom-edge-gap,above=rect.top-edge-gap;
    const opensUp=below<Math.min(menu.current.scrollHeight,162)&&above>below;
    const width=Math.min(Math.max(rect.width,86),popup.innerWidth-2*edge);
    Object.assign(menu.current.style,{
      width:width+"px",left:Math.max(edge,Math.min(rect.left,popup.innerWidth-edge-width))+"px",
      top:opensUp?"auto":rect.bottom+gap+"px",bottom:opensUp?popup.innerHeight-rect.top+gap+"px":"auto",
      maxHeight:Math.max(0,Math.min(162,opensUp?above:below))+"px",
    });
  }
  function openMenu(last=false){
    menu.current.showPopover();
    positionMenu();
    const option=menu.current.querySelector(last?':last-child':'[aria-selected=true]')||menu.current.firstElementChild;
    option?.focus();
  }
  useLayoutEffect(()=>{
    if(!expanded)return;
    const list=menu.current;
    function dismissOnScroll(event){
      if(!(event.target instanceof popup.Node&&list.contains(event.target))&&list.matches(":popover-open"))list.hidePopover();
    }
    popup.addEventListener("scroll",dismissOnScroll,true);
    popup.addEventListener("resize",positionMenu);
    return ()=>{
      popup.removeEventListener("scroll",dismissOnScroll,true);
      popup.removeEventListener("resize",positionMenu);
    };
  },[expanded,popup]);

  function onListKeyDown(event){
    if(event.key==="Escape"){
      event.preventDefault();event.stopPropagation();
      menu.current.hidePopover();
      trigger.current.focus({preventScroll:true});
      return;
    }
    const items=[...menu.current.children],index=items.indexOf(event.target);
    const next={ArrowDown:(index+1)%items.length,ArrowUp:(index+items.length-1)%items.length,Home:0,End:items.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    items[next]?.focus();
  }
  return <div ref={picker} className="lw-payment-unit-picker" onBlur={event=>{
    if(!event.currentTarget.contains(event.relatedTarget)&&menu.current.matches(":popover-open"))menu.current.hidePopover();
  }}>
    <input ref={input} type="text" autoComplete="off" aria-label={label+" 지급 단위"} value={unit}
      maxLength={MAX_CONSTRUCTION_PAYMENT_UNIT_LENGTH} onChange={event=>onChange(event.target.value)} placeholder="단위 입력"/>
    <button ref={trigger} type="button" aria-label={listLabel} aria-haspopup="listbox" aria-controls={id} aria-expanded={expanded}
      onClick={()=>{if(menu.current.matches(":popover-open"))menu.current.hidePopover();else openMenu();}}
      onKeyDown={event=>{
        if(event.key!=="ArrowDown"&&event.key!=="ArrowUp")return;
        event.preventDefault();
        openMenu(event.key==="ArrowUp");
      }}>▾</button>
    <div ref={menu} id={id} popover="auto" role="listbox" aria-label={listLabel} className="lw-payment-unit-options"
      onToggle={event=>setExpanded(event.newState==="open")} onKeyDown={onListKeyDown}>
      {options.map(option=><button key={option} type="button" role="option" tabIndex={-1} aria-selected={unit===option}
        onClick={()=>{onChange(option);menu.current.hidePopover();input.current.focus({preventScroll:true});}}>{option}</button>)}
    </div>
  </div>;
}

function MonthlyPaymentRosterGroup({group,onInspect,inspection}){
  const [expanded,setExpanded]=useState(false);
  const teamList=useId();
  const label=group.code+' '+group.label;
  const active=inspection?.process===group.code;
  const hasLocations=group.phases.some(phase=>phase.records.some(record=>record.households.length));
  return <section aria-label={label} className="lw-monthly-roster-group">
    <div className="lw-monthly-roster-heading">
      <button type="button" className="lw-monthly-roster-disclosure"
        aria-label={label+' 팀 목록 '+(expanded?'접기':'펼치기')}
        aria-expanded={expanded} aria-controls={teamList} onClick={()=>setExpanded(value=>!value)}>
        <span aria-hidden="true">{expanded?'▼':'▶'}</span>
      </button>
      <button type="button" className="lw-monthly-roster-process" title="이 공종의 전체 지급대상 동 보기"
        aria-pressed={Boolean(active&&!inspection.teamKey)} disabled={!hasLocations}
        onClick={()=>onInspect({process:group.code,label:group.label})}>
        <span>{label}</span><strong>{formatLaborPaymentAmount(group.total)}</strong>
      </button>
    </div>
    <ul id={teamList} hidden={!expanded}>
      {group.phases.flatMap(phase=>phase.records.map(record=>{
        const name=record.name||'–';
        const row=<>
          <span><strong>{name}</strong><small>{phase.label}</small></span>
          <span>{record.households.length>0&&money(record.households.length)+'세대'}</span>
          <strong>{formatLaborPaymentAmount(record.net)}</strong>
        </>;
        return <li key={record.id}>{record.households.length?
          <button type="button" className="lw-monthly-roster-row" title="골구도에서 작업 구간 보기"
            aria-pressed={Boolean(active&&inspection.teamKey===record.teamKey)}
            onClick={()=>onInspect({process:group.code,teamKey:record.teamKey,label:group.label+' · '+name})}>{row}</button>:
          <div className="lw-monthly-roster-row">{row}</div>}</li>;
      }))}
    </ul>
  </section>;
}

function MonthlyPaymentRoster({groups,onInspect,inspection}){
  if(!groups.length)return <p className="lw-payment-empty">해당 월에 반영된 노무지급 내역이 없습니다.</p>;
  return <div className="lw-monthly-roster">
    {groups.map(group=><MonthlyPaymentRosterGroup key={group.code} group={group} onInspect={onInspect} inspection={inspection}/>)}
  </div>;
}

export default function WorkbookConstructionPayments({popup,month,process,availableSelection,selectionRequest,resetRequest,monthUnits,closedPayments,teams,assignments,assignmentMonths,payments,
  editable,documentDirty,collapsed,onToggle,onOpenSheet,monthlyRoster,onInspectMonthlyRoster,rosterInspection,onLeaveMonthlyRoster,onApply,onCancelPayments,onOpenPaymentLedger,pendingDraft,printSelection,onCancelDraft,onInspectPayment}){
  const title=useId(),content=useId();
  const [scopeChoice,setScopeChoice]=useState({mode:'month',request:null});
  const [draftContext,setDraftContext]=useState(null);
  const [drafts,setDrafts]=useState({});
  const [feedback,setFeedback]=useState(null);
  const [rowExpansion,setRowExpansion]=useState(null);
  useLayoutEffect(()=>{
    if(!resetRequest)return;
    setDrafts({});
    setDraftContext(null);
    setScopeChoice({mode:'month',request:null});
    setFeedback(null);
    setRowExpansion(null);
  },[resetRequest]);
  const inputs=Object.values(drafts);
  const hasChanges=inputs.length>0;
  const requestedMode=selectionRequest&&scopeChoice.request!==selectionRequest?'selection':scopeChoice.mode;
  const activeRange=hasChanges?draftContext:{mode:requestedMode,keys:availableSelection,process,request:selectionRequest};
  const selection=activeRange.mode==='selection'&&activeRange.keys.size?activeRange.keys:null;
  const writeRequest=selection?[selectionRequest,activeRange.request].find(request=>
    request?.expandDetails&&request!==scopeChoice.request&&request.keys.size===selection.size&&
    [...selection].every(key=>request.keys.has(key)))??null:null;
  const expandedIds=rowExpansion?.request===writeRequest?rowExpansion.ids:null;
  const isExpanded=id=>expandedIds?.has(id)??Boolean(writeRequest);
  const switchQueued=hasChanges&&selectionRequest&&draftContext.request!==selectionRequest&&
    (!selection||draftContext.keys!==availableSelection);
  useLayoutEffect(()=>{
    if(hasChanges&&writeRequest&&draftContext.request!==writeRequest)setDraftContext({...draftContext,request:writeRequest});
  },[hasChanges,writeRequest,draftContext]);
  const scopeProcess=printSelection?process:activeRange.process;
  const {lines,unassigned}=useMemo(()=>constructionPaymentScope(monthUnits,selection,{
    month,teams,payments,constructionTeams:assignments,constructionAssignmentMonths:assignmentMonths,
  },printSelection,scopeProcess,closedPayments),[monthUnits,selection,month,teams,assignments,assignmentMonths,payments,printSelection,scopeProcess,closedPayments]);
  const unitOptions=[...new Set(['세대',...lines.flatMap(line=>[line.payment?.unit,...line.amounts.keys()]),'M2','M','EA','식','공수'].filter(Boolean))];
  useLayoutEffect(()=>{
    pendingDraft.current=hasChanges;
    return ()=>{pendingDraft.current=false;};
  },[pendingDraft,hasChanges]);

  function confirmDiscard(){
    return !hasChanges||confirmIn(popup, '아직 반영하지 않은 노무지급 입력을 버리시겠습니까?');
  }
  async function chooseScope(next){
    if(next===(selection?"selection":"month")){
      onLeaveMonthlyRoster();
      return;
    }
    if(!await confirmDiscard())return;
    onLeaveMonthlyRoster();
    setDrafts({});
    setFeedback(null);
    setRowExpansion(null);
    setScopeChoice({mode:next,request:selectionRequest});
    onInspectPayment(null);
  }
  function changeField(line,field,value){
    if(!hasChanges)setDraftContext(activeRange);
    setDrafts(current=>{
      const next={...current};
      const change={...(current[line.id]??{id:line.id,signature:line.signature}),[field]:value};
      if(field==='unit')delete change.quantity;
      if(field==='rate')delete change.amount;
      if(field==='amount')delete change.rate;
      const initial=constructionPaymentBasis(line,field==='quantity'?{unit:change.unit,rate:change.rate}:undefined);
      let original=String(initial[field]??'');
      if(field==='rate')original=formatWon(original);
      if(field==='amount'){
        try{original=formatWon(constructionPaymentTotals(line)?.gross);}
        catch{/* A replacement amount can correct an invalid saved line. */}
      }
      const changesBasis=line.payment&&(field==='rate'&&initial.directAmount||field==='amount'&&!initial.directAmount);
      if(value.trim()===original&&!changesBasis)delete change[field];
      if(change.rate===undefined&&change.amount===undefined&&change.quantity===undefined&&change.unit===undefined)delete next[line.id];
      else next[line.id]=change;
      return next;
    });
    setFeedback(null);
  }
  function changeMoney(line,field,event){
    const input=event.currentTarget;
    const raw=input.value,formatted=formatWon(raw);
    changeField(line,field,formatted);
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
    if(monthlyRoster||!hasChanges||!editable||firstError||stale)return;
    try{
      onApply({month,monthUnits,selection,updates:inputs,process:scopeProcess});
      setDrafts({});
      setRowExpansion({request:writeRequest,ids:new Set()});
      onInspectPayment(null);
      setFeedback({text:'문서에 반영했습니다.',pendingSave:true});
    }catch(error){
      setFeedback({error:true,text:error.message});
    }
  }

  let gross=0,net=0,firstError='';
  const displayRows=lines.map(line=>{
    const draft=drafts[line.id]?.signature===line.signature?drafts[line.id]:null;
    const basis=constructionPaymentBasis(line,draft);
    let totals=null;
    try{totals=constructionPaymentTotals(line,draft);}
    catch(error){if(draft&&!firstError)firstError=error.message;}
    if(totals){gross+=totals.gross;net+=totals.net;}
    return {line,basis,totals,draft};
  });
  const expandedPayments=displayRows.filter(({line})=>line.payment&&isExpanded(line.id));
  const incompleteCancellation=expandedPayments.some(({line})=>line.outside||line.incompleteCoverage);
  const otherDraft=inputs.some(({id,signature})=>!expandedPayments.some(({line})=>line.id===id&&line.signature===signature));
  const canCancel=editable&&!printSelection&&!otherDraft&&!switchQueued&&expandedPayments.length>0&&!incompleteCancellation;
  const cancellationHelp=otherDraft||switchQueued?'다른 지급 내역에 입력 중인 값을 먼저 처리해 주세요.':incompleteCancellation
    ?'지급에 포함된 세대를 모두 선택하거나 현재 공정 전체에서 해당 내역을 펼쳐 주세요.'
    :'취소할 기존 지급 내역을 펼쳐 주세요.';
  async function cancelPayments(){
    if(!canCancel||monthlyRoster)return;
    let total='';
    try{total=' · 지급액 '+money(expandedPayments.reduce((sum,{line})=>sum+constructionPaymentTotals(line).net,0))+'원';}
    catch{/* An invalid saved amount must still be cancellable. */}
    const details=expandedPayments.map(({line})=>line.team.name+' '+money(line.households)+'세대');
    const summary=details.slice(0,4).join(', ')+(details.length>4?' 외 '+(details.length-4)+'건':'');
    if(!await confirmIn(popup, `${scopeProcess} 지급 내역을 취소하시겠습니까?\n${summary}${total}\n취소한 세대는 최신 물량으로 다시 작성할 수 있습니다.`))return;
    try{
      const requests=expandedPayments.map(({line:{id,signature}})=>({id,signature}));
      onCancelPayments({month,monthUnits,selection,requests,process:scopeProcess});
      setDrafts({});
      setDraftContext(null);
      setRowExpansion(null);
      setFeedback({text:'지급을 취소했습니다. 최신 물량으로 다시 작성할 수 있습니다.',pendingSave:true});
    }catch(error){
      setFeedback({error:true,text:error.message});
    }
  }
  const stale=!printSelection&&inputs.some(draft=>!lines.some(line=>line.id===draft.id&&line.signature===draft.signature));
  const notice=stale?'배정이 변경되었습니다. 입력을 초기화하고 대상을 확인해 주세요.':
    firstError||(switchQueued?'입력 중인 지급 내역을 반영하면 선택 범위로 이동합니다.':
      feedback?.error?feedback.text:feedback?.pendingSave&&documentDirty?'상단의 문서 저장으로 확정하세요.':'');

  const headingProcess=monthlyRoster?'전체 공정':selection&&!printSelection?activeRange.process:process;
  function toggleRow(line){
    const opening=!isExpanded(line.id);
    const ids=new Set(writeRequest?lines.filter(item=>isExpanded(item.id)).map(item=>item.id):[]);
    if(opening)ids.add(line.id);
    else ids.delete(line.id);
    setRowExpansion({request:writeRequest,ids});
    onInspectPayment(opening?{keys:line.keys,processes:line.processes}:null);
  }
  function teamName(line){
    return <span className="lw-payment-team">
      <i style={{backgroundColor:line.team.color||'#217346'}} aria-hidden="true"/>
      <span title={line.team.name}>{line.team.name}</span>
    </span>;
  }
  function paymentNote(line,basis){
    return <small>{printSelection?process:line.processes.join(' · ')} · {line.payment?(basis.directAmount?'기존 총액':'기존 지급 내역'):'새 지급 내역'}
      {line.closed&&' · 이전 월 지급 이력 있음'}{line.members.length>1&&' '+line.members.length+'건 합산'}{line.outside>0&&' · 범위 밖 '+line.outside+'건 포함'}</small>;
  }
  function linkedHouseholds(line){
    return line.payment&&line.linkedHousehold&&!(printSelection&&line.outside>0)&&<small>
      {line.linkedHousehold}{line.households>1&&' 외 '+(line.households-1)+'세대'}
    </small>;
  }
  function measurements(line){
    return [...line.amounts].map(([unit,value])=>quantity(value)+(unit?' '+unit:'')).join(' · ');
  }
  function paymentFields({line,basis,totals,draft}){
    const label=line.team.name+' '+(line.payment?'기존':'새');
    const grossValue=formatWon(draft?.amount??totals?.gross);
    const storedRate=Number(String(basis.rate).replaceAll(',',''));
    const rateValue=formatWon(draft?.rate===undefined&&basis.rate!==''&&Number.isFinite(storedRate)?Math.round(storedRate):basis.rate);
    const canEdit=editable&&!line.closed;
    return {
      unit:canEdit?<PaymentUnitInput label={label} unit={basis.unit} options={unitOptions} popup={popup}
        onChange={value=>changeField(line,'unit',value)}/>:<span>{basis.unit||'–'}</span>,
      quantity:canEdit&&basis.manualQuantity?<input type="text" inputMode="decimal" autoComplete="off" aria-label={label+' 지급 수량'}
        value={basis.quantity??''} onChange={event=>changeField(line,'quantity',event.target.value)} placeholder="수량 입력"/>:
        <output aria-label={label+' 지급 수량'}>{typeof basis.quantity==='number'?quantity(basis.quantity):basis.quantity??'–'}</output>,
      rate:canEdit?<input type="text" inputMode="numeric" autoComplete="off" aria-label={label+' 단가'}
        value={rateValue} onChange={event=>changeMoney(line,'rate',event)} placeholder="단가 입력"
        title={basis.directAmount?'금회금액을 지급 수량으로 나눈 원 단위 표시값':undefined}/>:<span>{rateValue||'–'}</span>,
      amount:canEdit?<input type="text" inputMode="numeric" autoComplete="off" aria-label={label+' 금회금액'}
        value={grossValue} onChange={event=>changeMoney(line,'amount',event)} placeholder="금회금액 입력"/>:
        <output aria-label={label+' 금회금액'}>{grossValue||'–'}</output>,
    };
  }
  function paymentTable(){
    return <table aria-label="시공팀별 단가와 지급금액">
      <colgroup><col/><col/><col/><col/><col/><col/></colgroup>
      <thead><tr><th scope="col">시공팀</th><th scope="col">시공 물량</th>
        {detailFields.map(([key,label])=><th scope="col" key={key}>{label}</th>)}</tr></thead>
      <tbody>{displayRows.map(row=>{
        const {line,basis}=row,fields=paymentFields(row);
        return <tr key={line.id}>
          <th scope="row">{teamName(line)}{paymentNote(line,basis)}{linkedHouseholds(line)}</th>
          <td className="lw-payment-quantity">
            <span>{measurements(line)||'–'}</span>
            <small>{money(line.households)}세대{line.missing>0&&' · 물량 미등록 '+money(line.missing)+'건'}</small>
            {line.outsideCompletionMonth>0&&<small>금월 완료 기록 외 {money(line.outsideCompletionMonth)}세대</small>}
          </td>
          {detailFields.map(([key])=><td key={key} className={key==='amount'?'lw-payment-number lw-payment-result':key==='unit'?'':'lw-payment-number'}>{fields[key]}</td>)}
        </tr>;
      })}</tbody>
    </table>;
  }
  function paymentList(){
    return <ul className="lw-payment-list" aria-label="시공팀별 노무지급">
      {displayRows.map((row,index)=>{
        const {line,basis,totals}=row;
        const expanded=isExpanded(line.id);
        const detailsId=content+'-team-'+index;
        const fields=expanded?paymentFields(row):null;
        return <li className="lw-payment-list-item" key={line.id}>
          <button type="button" className="lw-payment-list-toggle" aria-expanded={expanded} aria-controls={detailsId}
            onClick={()=>toggleRow(line)}>
            {teamName(line)}
            <span className="lw-payment-list-count">{money(line.households)}세대</span>
            <strong>{totals?money(totals.gross)+'원':'–'}</strong>
            <span className="lw-payment-list-chevron" aria-hidden="true"/>
          </button>
          <div className="lw-payment-details" id={detailsId} hidden={!expanded}>
            {expanded&&<>
              <div className="lw-payment-detail-note">{paymentNote(line,basis)}{linkedHouseholds(line)}</div>
              <div className="lw-payment-detail-quantity">
                <span>시공 물량</span><b>{measurements(line)||'–'}</b>
                {line.missing>0&&<small>물량 미등록 {money(line.missing)}건</small>}
                {line.outsideCompletionMonth>0&&<small>금월 완료 기록 외 {money(line.outsideCompletionMonth)}세대</small>}
              </div>
              <dl className="lw-payment-detail-fields">
                {detailFields.map(([key,label])=><div key={key}>
                  <dt>{label}</dt><dd className={key==='unit'?undefined:'lw-payment-number'}>{fields[key]}</dd>
                </div>)}
              </dl>
              {line.payment&&totals?.net>0&&<div className="lw-payment-ledger-action">
                {line.members.some(({payment})=>payment.ledgerLinks?.length)&&<span>내역서 연결됨</span>}
                <button type="button" disabled={hasChanges} title={hasChanges?'입력 중인 지급액을 문서에 반영해 주세요.':undefined}
                  onClick={()=>onOpenPaymentLedger?.({paymentIds:line.members.map(({payment})=>payment.id),readOnly:line.closed})}>
                  {editable&&!line.closed?'내역서 연결':'내역서 연결 내역'}
                </button>
              </div>}
            </>}
          </div>
        </li>;
      })}
    </ul>;
  }
  return <section className="lw-construction-payments" data-collapsed={collapsed} data-sidebar={!printSelection||undefined}
    aria-labelledby={title}
    onKeyDown={event=>{
      if(event.key!=='Escape'||event.repeat||event.isComposing||event.defaultPrevented||collapsed)return;
      event.preventDefault();event.stopPropagation();
      if(!monthlyRoster&&onCancelDraft())return;
      event.currentTarget.querySelector('.lw-payment-toggle')?.focus({preventScroll:true});
      onToggle();
    }}>
    <header>
      <div className="lw-payment-heading">
        <h2 id={title}>노무지급 작성</h2>
        <p><time>{month?month.replace("-","년 ")+"월":"시작월 미설정"}</time>{headingProcess&&<span>{headingProcess}</span>}</p>
      </div>
      <button type="button" className="lw-payment-toggle" aria-expanded={!collapsed} aria-controls={content}
        onClick={onToggle}>{collapsed?"펼치기":"접기"}</button>
    </header>
    <form id={content} hidden={collapsed} onSubmit={apply}>
      <div className="lw-payment-scope">
        <div role="group" aria-label="노무지급 작성 범위">
          <button type="button" aria-pressed={!monthlyRoster&&Boolean(selection)} onClick={()=>chooseScope("selection")}
            disabled={!availableSelection.size&&!selection}>선택 범위</button>
          <button type="button" aria-pressed={!monthlyRoster&&!selection} onClick={()=>chooseScope("month")}>현재 공정 전체</button>
        </div>
        <div>
          <button type="button" onClick={async ()=>{if(await confirmDiscard())onOpenSheet();}}>지급 내역 시트</button>
        </div>
      </div>
      <div className="lw-payment-table-scroll">
        {monthlyRoster?<MonthlyPaymentRoster groups={monthlyRoster} onInspect={onInspectMonthlyRoster} inspection={rosterInspection}/>:displayRows.length?(printSelection?paymentTable():paymentList()):
          <p className="lw-payment-empty">{selection?'선택 범위에 지급 내역이 없습니다.':'해당 월의 노무지급 내역이 없습니다.'}
            {editable&&' 지급할 세대에 시공팀을 배정해 주세요.'}</p>}
      </div>
      {monthlyRoster?<footer><div className="lw-payment-totals"><span>지급액 합계
        <strong>{formatLaborPaymentAmount(monthlyRoster.reduce((sum,group)=>sum+group.total,0))}</strong>
      </span></div></footer>:<footer>
        <div className="lw-payment-footer-notes">
          {unassigned>0&&<p className="lw-payment-unassigned">시공팀 미배정 {money(unassigned)}건</p>}
          <DashboardToast severity="success" message={!feedback?.error && feedback?.text}
            onClose={()=>setFeedback(previous=>previous?.error?previous:{...previous,text:''})}/>
          <div className="lw-payment-status" role={stale||feedback?.error?'alert':'status'}>
            <span title={notice}>{notice}</span>
            {stale&&<button type="button" onClick={()=>setDrafts({})}>입력 초기화</button>}
          </div>
        </div>
        <div className="lw-payment-totals">
          <span>금회금액 합계 <strong>{firstError||stale?'입력 확인':money(gross)+'원'}</strong></span>
          <span>지급액 합계 <strong>{firstError||stale?'입력 확인':money(net)+'원'}</strong></span>
          {editable&&<div className="lw-payment-actions">
            <button type="button" className="lw-payment-cancel" disabled={!canCancel} title={canCancel?undefined:cancellationHelp}
              onClick={cancelPayments}>지급 취소</button>
            <button type="submit" disabled={!hasChanges||!!firstError||stale}>문서에 반영</button>
          </div>}
        </div>
      </footer>}
    </form>
  </section>;
}
