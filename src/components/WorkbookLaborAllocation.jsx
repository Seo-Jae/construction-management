import {Fragment,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {DirectLaborDialog,useLaborLinkWindow} from './WorkbookDirectLabor';
import WorkbookLaborLedgerPicker from './WorkbookLaborLedgerPicker';
import {PROCESS_OPTIONS} from '../utils/laborWorkbookViews.js';
import {DIRECT_LABOR_CODES,LABOR_COST_ASSIGNMENT_LABEL,directLaborAssignmentIssue,n,payrollAllocationRows,
  teamLaborReconciliation} from '../utils/laborWorkbook.js';
import {PAYROLL_FIRST_ROW} from '../utils/laborWorkbookLayout.js';
import {LABOR_ALLOCATION_EPSILON,LABOR_ALLOCATION_SHORTFALL,laborAllocationDraft,laborAllocationTotals,
  laborAllocationBalances,fillLaborAllocationBalances,laborAllocationPosting,
  laborAllocationAmountWithRemainder} from '../utils/laborAllocation.js';

const money=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
const won=value=>money.format(value)+'원';

function formatAllocationInput(value){
  const text=String(value??'').replaceAll(',','');
  const number=/^([+-]?)(\d+)(\.\d*)?$/.exec(text);
  if(!number)return String(value??'');
  const [,sign,whole,fraction='']=number;
  return sign+whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+fraction;
}
const reasonOrCode=(row,key)=>row.directLabor?.[key]??'';

export default function WorkbookLaborAllocation({
  state,ids,owner,projectName,author,editable,openLedgerWindow,onApply,onUnassign,onClose,onOpenTeamPayment,
}){
  const workers=useMemo(()=>{
    const selected=new Set(ids);
    return payrollAllocationRows(state).flatMap((row,index)=>selected.has(row.id)?
      [{...row,sheetRow:PAYROLL_FIRST_ROW+index*2}]:[]);
  },[ids,state]);
  const [baseline]=useState(()=>new Map(workers.map(row=>[row.id,{expected:row.directLabor,payout:row.payout}])));
  const [activeId,setActiveId]=useState(ids[0]);
  const [common,setCommon]=useState({});
  const [drafts,setDrafts]=useState(()=>new Map());
  const [itemIds,setItemIds]=useState(()=>[...new Set(workers.flatMap(row=>[...laborAllocationDraft(row).amounts.keys()]))]);
  const [error,setError]=useState('');
  const [shortfall,setShortfall]=useState(null);
  const [pendingItems,setPendingItems]=useState(()=>new Map());
  const initialAmount=useRef('');
  const lastEditedItem=useRef(new Map());
  const {picker,open,close}=useLaborLinkWindow(owner,openLedgerWindow);
  const balances=useMemo(()=>laborAllocationBalances(state,drafts),[state,drafts]);
  const teamItemsByWorker=useMemo(()=>teamLaborReconciliation(state).payrollItems,[state]);
  const workerTotals=workers.map(row=>({...row,
    ...laborAllocationTotals(row,drafts.get(row.id)??laborAllocationDraft(row),teamItemsByWorker.get(row.id)),
  }));
  const subtotal=workerTotals.reduce((total,row)=>({
    payout:total.payout+row.payout,linked:total.linked+row.linked,unallocated:total.unallocated+row.unallocated,
  }),{payout:0,linked:0,unallocated:0});
  const active=workers.find(row=>row.id===activeId)??workers[0];
  const draft=active&&(drafts.get(active.id)??laborAllocationDraft(active));
  const activeTotals=workerTotals.find(row=>row.id===active?.id);
  const single=workers.length===1;
  const remainingWorker=shortfall&&workerTotals.find(row=>row.id===shortfall.workerId);
  const pending=active&&pendingItems.has(active.id)&&activeTotals.unallocated>LABOR_ALLOCATION_EPSILON;
  const pendingAfter=pending&&pendingItems.get(active.id);
  const canOpenTeamPayment=onOpenTeamPayment&&active?.payout>0&&state.payments.some(payment=>payment.team);
  const linkedToTeam=active&&teamItemsByWorker.has(active.id);

  function initialSharedValue(key){
    const first=reasonOrCode(workers[0]??{},key);
    return workers.every(row=>reasonOrCode(row,key)===first)?first:null;
  }
  function sharedValue(key){
    return Object.hasOwn(common,key)?common[key]:initialSharedValue(key);
  }
  function changeCommon(key,value){
    setCommon(previous=>{
      if(value!=='__keep')return {...previous,[key]:value};
      const next={...previous};
      delete next[key];
      return next;
    });
    setError('');
  }
  function updateWorker(worker,change){
    setDrafts(previous=>{
      const next=new Map(previous);
      const current=previous.get(worker.id)??laborAllocationDraft(worker);
      next.set(worker.id,change(current));
      return next;
    });
    setError('');
  }
  function changeAmount(event,itemId){
    const input=event.currentTarget;
    const raw=input.value;
    const formatted=formatAllocationInput(raw);
    lastEditedItem.current.set(active.id,itemId);
    updateWorker(active,current=>({...current,amounts:new Map(current.amounts).set(itemId,formatted)}));
    if(raw===formatted||input.selectionStart==null)return;
    const before=raw.slice(0,input.selectionStart).replaceAll(',','').length;
    owner.requestAnimationFrame(()=>{
      if(input.ownerDocument.activeElement!==input||input.value!==formatted)return;
      let caret=0,count=0;
      while(caret<formatted.length&&count<before){
        if(formatted[caret]!==',')count++;
        caret++;
      }
      input.setSelectionRange(caret,caret);
    });
  }
  function commitAmount(event,itemId){
    if(event.relatedTarget?.closest('button')||initialAmount.current===event.currentTarget.value)return;
    try{
      if(n(event.currentTarget.value)<0){
        setError('연결 금액은 0 이상이어야 합니다.');
        return;
      }
    }catch(problem){
      setError(problem.message);
      return;
    }
    if(activeTotals.unallocated<=LABOR_ALLOCATION_EPSILON){
      if(pendingItems.has(active.id))discardPendingItem(active.id);
    }else if(!pending){
      setShortfall({workerId:active.id,afterItemId:itemId});
    }
  }
  function addItem(remainderWorker=null){
    const relatedProcess=sharedValue('relatedProcess')??active?.directLabor?.relatedProcess??'';
    setError(open({relatedProcess,remainderWorker,workerId:active?.id})?'':'내역서 연결 창을 열 수 없습니다. 팝업 허용 설정을 확인해 주세요.');
  }
  function choose(item){
    const worker=workers.find(row=>row.id===picker.workerId);
    if(!worker){close();return;}
    const afterItemId=picker.remainderWorker?pendingItems.get(worker.id):null;
    if(item.id===afterItemId){
      setError('남은 금액을 반영할 다른 내역서 품목을 선택해 주세요.');
      close();
      return;
    }
    const current=drafts.get(worker.id)??laborAllocationDraft(worker);
    const teamItems=teamItemsByWorker.get(worker.id);
    const {unallocated}=laborAllocationTotals(worker,current,teamItems);
    if(unallocated>LABOR_ALLOCATION_EPSILON&&(picker.remainderWorker||!current.amounts.has(item.id))){
      try{
        const amount=laborAllocationAmountWithRemainder(current,teamItems,item.id,unallocated);
        updateWorker(worker,value=>({...value,amounts:new Map(value.amounts).set(item.id,formatAllocationInput(amount))}));
      }catch(problem){
        setError(problem.message);
        close();
        return;
      }
    }
    setItemIds(previous=>{
      if(afterItemId==null)return previous.includes(item.id)?previous:[...previous,item.id];
      const next=previous.filter(id=>id!==item.id);
      const index=next.indexOf(afterItemId);
      next.splice(index<0?next.length:index+1,0,item.id);
      return next;
    });
    discardPendingItem(worker.id);
    close();
  }
  function discardPendingItem(workerId){
    setPendingItems(previous=>{
      const next=new Map(previous);
      next.delete(workerId);
      return next;
    });
  }
  function addPendingItem(){
    const {workerId,afterItemId}=shortfall;
    setActiveId(workerId);
    setPendingItems(previous=>new Map(previous).set(workerId,afterItemId));
    setShortfall(null);
  }
  function moveItem(index,delta){
    setItemIds(previous=>{
      const next=previous.slice();
      const neighbor=index+delta;
      [next[index],next[neighbor]]=[next[neighbor],next[index]];
      return next;
    });
  }
  function suggest(){
    setDrafts(previous=>fillLaborAllocationBalances(state,workers,previous,itemIds,teamItemsByWorker));
    setError('');
  }
  function apply(event){
    event.preventDefault();
    if(!editable)return;
    let savingWorker;
    try{
      const changes=[];
      for(const row of workers){
        const hasDraft=drafts.has(row.id);
        if(!single&&!hasDraft&&!Object.keys(common).length)continue;
        savingWorker=row;
        let assignment={...row.directLabor,...common};
        assignment.reason=String(assignment.reason??'').trim();
        if(!single&&!hasDraft&&JSON.stringify(assignment)===JSON.stringify(row.directLabor))continue;
        const classificationIssue=directLaborAssignmentIssue({...assignment,posting:''});
        if(classificationIssue)throw Error(row.sheetRow+'행 '+row.name+' · '+classificationIssue);
        const posting=laborAllocationPosting(row,drafts.get(row.id)??laborAllocationDraft(row),teamItemsByWorker.get(row.id));
        if(hasDraft){
          delete assignment.ledgerLinks;
          delete assignment.outsideRemainder;
          assignment={...assignment,...posting};
        }
        if(JSON.stringify(assignment)===JSON.stringify(row.directLabor))continue;
        const issue=directLaborAssignmentIssue(assignment);
        if(issue)throw Error(row.sheetRow+'행 '+row.name+' · '+issue);
        changes.push({id:row.id,assignment,...baseline.get(row.id)});
      }
      if(changes.length)onApply(changes);
      else onClose();
    }catch(error){
      if(error.code===LABOR_ALLOCATION_SHORTFALL&&savingWorker){
        const workerDraft=drafts.get(savingWorker.id)??laborAllocationDraft(savingWorker);
        const afterItemId=lastEditedItem.current.get(savingWorker.id)
          ??itemIds.findLast(id=>workerDraft.amounts.has(id))??itemIds.at(-1)??null;
        setShortfall({workerId:savingWorker.id,afterItemId});
        return;
      }
      setError(error.message);
    }
  }
  function unassign(){
    try{onUnassign([{id:active.id,assignment:null,...baseline.get(active.id)}]);}
    catch(problem){setError(problem.message);}
  }
  const pendingRow=pending&&<tr className="lw-labor-allocation-remainder">
    <th scope="row"><strong>잔여 배분</strong>
      <button type="button" onClick={()=>addItem(active.id)}>내역서 연결</button>
    </th>
    <td colSpan={3}>연결할 품목을 선택해 주세요.</td>
    <td><strong>{won(activeTotals.unallocated)}</strong>
      <button type="button" className="lw-labor-allocation-remove-remainder" aria-label="잔여 배분 행 닫기"
        onClick={()=>discardPendingItem(active.id)}>×</button>
    </td>
  </tr>;

  return <>
    <DirectLaborDialog title={single?LABOR_COST_ASSIGNMENT_LABEL:'선택 인원 노무비 배분'} onClose={onClose} className="lw-labor-allocation"
      warning={error} onDismissWarning={()=>setError('')}>
      <form onSubmit={apply}>
        <fieldset className="lw-labor-allocation-fields" disabled={!editable}>
          <legend>공통 원가 지정</legend>
          <label>원가 공종<select aria-label="원가 공종" value={sharedValue('costProcess')??'__keep'} onChange={event=>changeCommon('costProcess',event.target.value)}>
            {initialSharedValue('costProcess')===null&&<option value="__keep">개별 원가 유지</option>}
            <option value="">선택</option>
            {PROCESS_OPTIONS.filter(option=>DIRECT_LABOR_CODES.includes(option.value)).map(option=>
              <option key={option.value} value={option.value}>{option.label}</option>)}
          </select></label>
          <label>관련 공종<select aria-label="관련 공종" value={sharedValue('relatedProcess')??'__keep'} onChange={event=>changeCommon('relatedProcess',event.target.value)}>
            {initialSharedValue('relatedProcess')===null&&<option value="__keep">개별 관련 공종 유지</option>}
            <option value="">없음</option>
            {PROCESS_OPTIONS.filter(option=>option.value!==sharedValue('costProcess')).map(option=>
              <option key={option.value} value={option.value}>{option.label}</option>)}
          </select></label>
          <label>사유<textarea aria-label="사유" rows={1} value={sharedValue('reason')??''} placeholder={sharedValue('reason')===null?'개별 사유 유지':undefined}
            onChange={event=>changeCommon('reason',event.target.value)}/></label>
        </fieldset>
        <div className="lw-labor-allocation-body">
          <section aria-label="선택 인원">
            <h3>선택 인원 {workers.length}명</h3>
            <div className="lw-labor-allocation-scroll">
              <table aria-label="인원별 배분">
                <thead><tr><th scope="col">명세서 행</th><th scope="col">공제 전 지급액</th><th scope="col">연결액</th><th scope="col">미배분액</th></tr></thead>
                <tbody>{workerTotals.map(row=><tr key={row.id} data-active={active?.id===row.id||undefined}>
                  <th scope="row"><button type="button" className="lw-labor-allocation-person" aria-pressed={active?.id===row.id}
                    onClick={()=>{setActiveId(row.id);setError('');}}>
                    <span>{row.name}</span><small>{row.sheetRow}행</small>
                  </button></th>
                  <td>{won(row.payout)}</td><td>{won(row.linked)}</td>
                  <td data-unallocated={Math.abs(row.unallocated)>0.000001||undefined}>{won(row.unallocated)}</td>
                </tr>)}</tbody>
                <tfoot><tr>
                  <th scope="row">소계</th><td>{won(subtotal.payout)}</td><td>{won(subtotal.linked)}</td>
                  <td data-unallocated={Math.abs(subtotal.unallocated)>0.000001||undefined}>{won(subtotal.unallocated)}</td>
                </tr></tfoot>
              </table>
            </div>
            {canOpenTeamPayment&&<div className="lw-payment-ledger-action lw-labor-allocation-team">
              {linkedToTeam&&<span>시공팀 지급과 연결됨</span>}
              <button type="button" aria-haspopup="dialog" onClick={()=>onOpenTeamPayment(active.id)}>같은 시공팀 지급건 연결</button>
            </div>}
          </section>
          <section aria-label="내역서 배분">
            <div className="lw-labor-allocation-toolbar">
              <h3>품목별 잔액</h3>
              <button type="button" disabled={!editable} onClick={()=>addItem()}>내역서 품목 추가</button>
              <button type="button" disabled={!editable||!itemIds.length} onClick={suggest}>잔액 순서대로 채우기</button>
            </div>
            <div className="lw-labor-allocation-scroll">
              {itemIds.length||pending?<table aria-label="품목별 연결액과 잔액">
                <thead><tr><th scope="col">내역서 품목</th><th scope="col">금회 기성</th><th scope="col">전체 연결액</th>
                  <th scope="col">품목 잔액</th><th scope="col">{active?.name||'선택 인원'} 배분액</th></tr></thead>
                <tbody>{itemIds.map((id,index)=>{
                  const item=balances.get(id);
                  const itemName=item?.item_name??'변경되거나 삭제된 품목';
                  return <Fragment key={id}><tr>
                    <th scope="row">
                      <div className="lw-labor-allocation-item">
                        <div><strong>{itemName}</strong>{item&&<small>{[item.location,item.specification,item.outsideExpense?'계약 외 경비':null]
                          .filter(Boolean).join(' · ')}</small>}</div>
                        {itemIds.length>1&&<div className="lw-labor-allocation-order">
                          <button type="button" aria-label={itemName+' 배분 순서 올리기'} disabled={!editable||index===0}
                            onClick={()=>moveItem(index,-1)}>↑</button>
                          <button type="button" aria-label={itemName+' 배분 순서 내리기'} disabled={!editable||index===itemIds.length-1}
                            onClick={()=>moveItem(index,1)}>↓</button>
                        </div>}
                      </div>
                    </th>
                    <td>{item?won(item.currentAmount):'–'}</td><td>{item?won(item.linked):'–'}</td>
                    <td data-unallocated={item&&!item.automaticCurrent&&item.available<0||undefined}>
                      {item?.automaticCurrent?'자동 반영':item?won(item.available):'–'}</td>
                    <td><input type="text" inputMode="decimal" autoComplete="off" placeholder="0"
                      aria-label={(active?.name??'선택 인원')+' '+itemName+' 배분액'}
                      disabled={!editable||!active} value={formatAllocationInput(draft?.amounts.get(id))}
                      onFocus={event=>{initialAmount.current=event.currentTarget.value;}}
                      onBlur={event=>commitAmount(event,id)}
                      onKeyDown={event=>{
                        if(event.key==='Enter'&&!event.nativeEvent.isComposing){
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      onChange={event=>changeAmount(event,id)}/></td>
                  </tr>{id===pendingAfter&&pendingRow}</Fragment>;
                })}{pending&&!itemIds.includes(pendingAfter)&&pendingRow}</tbody>
              </table>:<p className="lw-labor-allocation-empty">배분할 내역서 품목을 추가해 주세요.</p>}
            </div>
            {active&&<label className="lw-labor-allocation-outside">
              <input type="checkbox" checked={Boolean(draft.outside)} disabled={!editable}
                onChange={event=>{const outside=event.target.checked;updateWorker(active,current=>({...current,outside}));}}/>
              {active.name}의 잔여 지급액을 별도 집행
              {activeTotals.outside>0&&<strong>{won(activeTotals.outside)}</strong>}
            </label>}
          </section>
        </div>
        <footer>
          {editable&&single&&active?.directLabor&&<button type="button" className="lw-direct-labor-unassign" onClick={unassign}>지정 해제</button>}
          <button type="button" onClick={onClose}>{editable?'취소':'닫기'}</button>
          {editable&&<button type="submit" className="lw-direct-labor-primary" disabled={!workers.length}>
            {single?'명세서에 반영':'한 번에 반영'}
          </button>}
        </footer>
      </form>
    </DirectLaborDialog>
    {remainingWorker&&<DirectLaborDialog title="미배분액 확인" className="lw-labor-allocation-confirm" onClose={()=>setShortfall(null)}>
      <div className="lw-labor-allocation-confirm-body">
        <p><strong>지급액과 배분액이 일치하지 않습니다.</strong></p>
        <p>{remainingWorker.name}의 배분내역을 추가하시겠습니까?</p>
        <dl>
          <div><dt>공제 전 지급액</dt><dd>{won(remainingWorker.payout)}</dd></div>
          <div><dt>배분액</dt><dd>{won(remainingWorker.linked+remainingWorker.outside)}</dd></div>
          <div><dt>미배분액</dt><dd>{won(remainingWorker.unallocated)}</dd></div>
        </dl>
        <p className="lw-labor-allocation-confirm-note">지급액과 배분액이 일치해야 저장할 수 있습니다.</p>
      </div>
      <footer>
        <button type="button" onClick={()=>setShortfall(null)}>아니오</button>
        <button type="button" autoFocus className="lw-direct-labor-primary" onClick={addPendingItem}>예</button>
      </footer>
    </DirectLaborDialog>}
    {picker&&createPortal(<WorkbookLaborLedgerPicker popup={picker.popup} state={state} projectName={projectName} author={author}
      relatedProcess={picker.relatedProcess} onChoose={choose} onClose={close}/>,picker.container)}
  </>;
}
