import {workbookWarningText} from '../utils/workbookWarning';
import {trackSessionPopup} from '../utils/sessionInactivity.js';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import WorkbookLaborLedgerPicker from './WorkbookLaborLedgerPicker';
import WorkbookToast,{WorkbookToastRegion} from './WorkbookToast';
import {DIRECT_LABOR_CODES,LABOR_COST_ASSIGNMENT_LABEL,directLaborAssignmentIssue,n} from '../utils/laborWorkbook';
import {PROCESS_OPTIONS} from '../utils/laborWorkbookViews';
import {formatSelectionNumber} from '../utils/workbookSelectionSummary';
import {laborAllocationBalances} from '../utils/laborAllocation';

const emptyAssignment={costProcess:'',relatedProcess:'',reason:''};
const processName=code=>PROCESS_OPTIONS.find(option=>option.value===code)?.label??'—';
const won=value=>formatSelectionNumber(value)+'원';

export function DirectLaborDialog({title,onClose,children,editor=false,className='',warning,onDismissWarning}){
  const dialog=useRef(null),heading=useId();
  useLayoutEffect(()=>{
    const modal=dialog.current;
    if(!modal.open)modal.showModal();
    return ()=>{if(modal.open)modal.close();};
  },[]);
  return <dialog className={'lw-direct-labor-dialog'+(editor?' lw-direct-labor-editor':'')+(className?' '+className:'')} ref={dialog} aria-labelledby={heading}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <h2 id={heading}>{title}</h2><button type="button" onClick={onClose} aria-label="닫기">×</button>
      {warning&&<WorkbookToastRegion belowTitle>
        <WorkbookToast tone="warning" role="alert" onDismiss={onDismissWarning}>{workbookWarningText(warning)}</WorkbookToast>
      </WorkbookToastRegion>}
    </header>
    {children}
  </dialog>;
}

export function useLaborLinkWindow(owner,openWindow){
  const [picker,setPicker]=useState(null);
  useEffect(()=>{
    if(!picker)return;
    const {popup}=picker;
    const dismiss=()=>setPicker(null);
    const stopActivity=trackSessionPopup(popup);
    popup.addEventListener('pagehide',dismiss);
    return ()=>{
      stopActivity();
      popup.removeEventListener('pagehide',dismiss);
      if(!popup.closed)popup.close();
      if(!owner.closed)owner.focus();
    };
  },[picker,owner]);
  function open(options){
    if(picker&&!picker.popup.closed){picker.popup.focus();return true;}
    const window=openWindow(options);
    if(!window)return false;
    setPicker({...window,...options});
    return true;
  }
  return {picker,open,close:()=>setPicker(null)};
}

export function WorkbookDirectLaborEditor({rows,state,projectName,author,openLedgerWindow,initialRowId,editable,owner,onOpenTeamPayment,onApply,onClose}){
  const [rowId,setRowId]=useState(initialRowId??rows[0]?.id??'');
  const row=rows.find(item=>item.id===rowId);
  const [draft,setDraft]=useState(row?.directLabor??emptyAssignment);
  const [error,setError]=useState('');
  const {picker,open,close}=useLaborLinkWindow(owner,openLedgerWindow);
  const links=draft.ledgerLinks??[];
  const ledger=laborAllocationBalances(state);
  function selectRow(event){
    close();
    const id=event.target.value;
    setRowId(id);
    setDraft(rows.find(item=>item.id===id)?.directLabor??emptyAssignment);
    setError('');
  }
  function change(key,value){
    setDraft(previous=>({...previous,[key]:value,
      ...(key==='costProcess'&&previous.relatedProcess===value?{relatedProcess:''}:{})}));
    setError('');
  }
  function openLedgerPicker(index=null){
    setError(open({index,relatedProcess:draft.relatedProcess})?'':'내역서 연결 창을 열 수 없습니다. 팝업 허용 설정을 확인해 주세요.');
  }
  function chooseItem(item){
    if(links.some((link,index)=>link.itemId===item.id&&index!==picker.index)){
      setError('같은 품목이 이미 연결되어 있습니다.');
      close();
      return;
    }
    const next=links.slice();
    if(picker.index==null)next.push({itemId:item.id,amount:''});
    else next[picker.index]={...next[picker.index],itemId:item.id};
    setDraft({...draft,posting:'linked',ledgerLinks:next});
    close();
  }
  function removeLink(index){
    const next=links.filter((_,position)=>position!==index);
    setDraft({...draft,posting:next.length?'linked':'',ledgerLinks:next,outsideRemainder:next.length?draft.outsideRemainder:false});
    setError('');
  }
  function apply(event){
    event.preventDefault();
    try{
      const issue=directLaborAssignmentIssue(draft);
      if(issue){setError(issue);return;}
      const {ledgerLinks,outsideRemainder,...assignment}=draft;
      const links=draft.posting==='linked'?ledgerLinks.map(link=>({
        itemId:link.itemId,amount:link.amount==null||String(link.amount).trim()===''?null:n(link.amount),
      })):null;
      onApply(row.id,{...assignment,reason:draft.reason.trim(),...(links&&{ledgerLinks:links,outsideRemainder:Boolean(outsideRemainder)})});
    }catch(problem){setError(problem.message);}
  }
  function unassign(){
    try{onApply(row.id,null);}
    catch(error){setError(error.message);}
  }
  return <>
  <DirectLaborDialog title={LABOR_COST_ASSIGNMENT_LABEL} onClose={onClose} editor warning={error} onDismissWarning={()=>setError('')}>
    <form onSubmit={apply}>
      <div className="lw-direct-labor-fields">
        {rows.length>0?<><label>명세서 행
          <select value={rowId} onChange={selectRow}>
            {rows.map((item,index)=><option value={item.id} key={item.id}>
              {5+index*2}행 · {item.name} · {item.process||'직종 미입력'}{item.directLabor?' · 지정됨':''}
            </option>)}
          </select>
        </label>
        {row&&<>
          <p>이 행의 연결 기준액 <strong>{won(row.payout)}</strong>을 반영합니다.
            {row.settlementDeduction>0&&<> 실지급액은 <strong>{won(row.netPayout)}</strong>입니다.</>}
          </p>
          {onOpenTeamPayment&&row.payout>0&&state.payments.some(payment=>payment.team)&&<div className="lw-payment-ledger-action">
            {state.payments.some(payment=>payment.payrollLinks?.some(link=>link.payrollId===row.id))&&<span>시공팀 지급과 연결됨</span>}
            <button type="button" onClick={()=>onOpenTeamPayment(row.id)}>같은 시공팀 지급건 연결</button>
          </div>}
          <div className="lw-direct-labor-process-fields">
            <label>원가 공종
              <select value={draft.costProcess} disabled={!editable} onChange={event=>change('costProcess',event.target.value)}>
                <option value="">선택</option>
                {PROCESS_OPTIONS.filter(option=>DIRECT_LABOR_CODES.includes(option.value)).map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label>관련 공종
              <select value={draft.relatedProcess} disabled={!editable} onChange={event=>change('relatedProcess',event.target.value)}>
                <option value="">없음</option>
                {PROCESS_OPTIONS.filter(option=>option.value!==draft.costProcess).map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>
          <div className="lw-labor-ledger-posting">
            <label>내역서 반영
              <select value={draft.posting||''} disabled={!editable}
                onChange={event=>{const posting=event.target.value;if(posting==='linked'&&!links.length)openLedgerPicker();else change('posting',posting);}}>
                <option value="">미확인</option><option value="linked">기성에 포함</option><option value="outside">별도 집행</option>
              </select>
            </label>
            {editable&&<button type="button" aria-haspopup="dialog" onClick={()=>openLedgerPicker()}>내역서 연결</button>}
          </div>
          {draft.posting==='linked'&&<div className="lw-labor-ledger-links">
            {links.map((link,index)=>{
              const item=ledger.get(link.itemId);
              const title=item?[item.item_name,item.specification,item.location].filter(Boolean).join(' · '):'연결 품목 확인 필요';
              return <div key={link.itemId}>
                <div className="lw-labor-ledger-link-description">
                  <span title={title}>{title}</span>
                  {item&&<small>금회 기성 {won(item.currentAmount)} · 전체 연결 {won(item.linked)}
                    {item.automaticCurrent?' · 연결액 자동 반영':' · 잔액 '+won(item.available)}</small>}
                </div>
                <input type="text" inputMode="decimal" value={link.amount??''} disabled={!editable}
                  aria-label={title+' 연결 금액'} placeholder={links.length===1?'전액':'금액 입력'}
                  onChange={event=>change('ledgerLinks',links.map((value,i)=>i===index?{...value,amount:event.target.value}:value))}/>
                {editable&&<><button type="button" onClick={()=>openLedgerPicker(index)}>변경</button>
                  <button type="button" onClick={()=>removeLink(index)}>제거</button></>}
              </div>;
            })}
            <label><input type="checkbox" disabled={!editable} checked={Boolean(draft.outsideRemainder)}
              onChange={event=>change('outsideRemainder',event.target.checked)}/> 연결 후 남은 지급액은 별도 집행</label>
          </div>}
          <label>사유
            <textarea value={draft.reason} rows={3} disabled={!editable} onChange={event=>change('reason',event.target.value)}/>
          </label>
        </>}</>:<p>일용노무비명세서에 근로자와 지급 내역을 입력해 주세요.</p>}
      </div>
      <footer>
        {editable&&row?.directLabor&&<button className="lw-direct-labor-unassign" type="button" onClick={unassign}>지정 해제</button>}
        <button type="button" onClick={onClose}>{editable?'취소':'닫기'}</button>
        {editable&&<button className="lw-direct-labor-primary" disabled={!row} type="submit">명세서에 반영</button>}
      </footer>
    </form>
  </DirectLaborDialog>
  {picker&&createPortal(<WorkbookLaborLedgerPicker popup={picker.popup} state={state} projectName={projectName} author={author}
    relatedProcess={picker.relatedProcess} onChoose={chooseItem} onClose={close}/>,picker.container)}
  </>;
}

export function WorkbookRelatedLabor({records,month,onClose}){
  const [relatedProcess,setRelatedProcess]=useState('');
  const filtered=records.filter(entry=>!relatedProcess||entry.relatedProcess===relatedProcess);
  const total=filtered.reduce((sum,entry)=>sum+entry.amount,0);
  const current=filtered.reduce((sum,entry)=>sum+(entry.month===month?entry.amount:0),0);
  return <DirectLaborDialog title="공종별 관련 노무비" onClose={onClose}>
    <div className="lw-related-labor-controls">
      <label>관련 공종
        <select value={relatedProcess} onChange={event=>setRelatedProcess(event.target.value)}>
          <option value="">전체</option>
          {PROCESS_OPTIONS.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <div aria-live="polite">금월 <strong>{won(current)}</strong> · 누계 <strong>{won(total)}</strong></div>
    </div>
    <div className="lw-related-labor-list">
      {filtered.length>0?<table>
        <thead><tr><th>발생월</th><th>원가 공종</th><th>관련 공종</th><th>사유</th><th>지급액</th></tr></thead>
        <tbody>{filtered.map(entry=><tr key={entry.month+':'+entry.payrollId}>
          <td>{entry.month}</td><td>{processName(entry.costProcess)}</td><td>{processName(entry.relatedProcess)}</td>
          <td>{entry.reason}</td><td>{won(entry.amount)}</td>
        </tr>)}</tbody>
      </table>:<p>조회할 계약 외 노무비가 없습니다.</p>}
    </div>
    <footer><button type="button" onClick={onClose}>닫기</button></footer>
  </DirectLaborDialog>;
}
