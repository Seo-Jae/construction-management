import {useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {DirectLaborDialog,useLaborLedgerWindow} from './WorkbookDirectLabor';
import WorkbookLaborLedgerPicker from './WorkbookLaborLedgerPicker';
import {formatLaborPaymentAmount as won,monthlyLaborPaymentGroups} from '../utils/laborPaymentReview';
import {laborAllocationBalances} from '../utils/laborAllocation';
import {sameTeamPayrollCandidates} from '../utils/laborTeamLedger';
import {combinedLaborProcess,n,splitRows} from '../utils/laborWorkbook';
import {PAYROLL_FIRST_ROW} from '../utils/laborWorkbookLayout';
import {workbookWarningText} from '../utils/workbookWarning';

const inputAmount=value=>{
  const text=String(value??'').replaceAll(',','');
  if(!/^\d+(?:\.\d*)?$/.test(text))return text;
  const [whole,fraction]=text.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction===undefined?'':'.'+fraction);
};
function amount(value){
  try{return n(value);}catch{return 0;}
}
const payrollProcess=row=>combinedLaborProcess(row.directLabor)||row.process||row.job;

export default function WorkbookTeamLaborAllocation({
  state,paymentIds,initialPayrollId,editable,owner,projectName,author,openLedgerWindow,onApply,onClose,
}){
  const payments=useMemo(()=>monthlyLaborPaymentGroups(state.payments).flatMap(group=>group.phases.flatMap(phase=>
    phase.records.filter(record=>record.teamId&&record.net>0&&(!paymentIds||paymentIds.includes(record.id)))
      .map(record=>{
        const first=record.households[0];
        const scope=first&&String(first.building).replace(/동$/,'')+'동 '+String(first.unit).replace(/호$/,'')+'호'+
          (record.households.length>1?' 외 '+(record.households.length-1)+'세대':'');
        const trade=group.code+' '+group.label;
        return {...record,label:[record.name,trade,phase.label===group.label?'':phase.label,scope,won(record.net)].filter(Boolean).join(' · ')};
      }))),[state.payments,paymentIds]);
  const payroll=useMemo(()=>splitRows(state).map((row,index)=>({...row,sheetRow:PAYROLL_FIRST_ROW+2*index}))
    .filter(row=>row.payout>0),[state]);
  const byPayrollId=useMemo(()=>new Map(payroll.map(row=>[row.id,row])),[payroll]);
  const [paymentId,setPaymentId]=useState(()=>
    (state.payments.find(payment=>payments.some(record=>record.id===payment.id)&&
      payment.payrollLinks?.some(link=>link.payrollId===initialPayrollId))??payments[0])?.id??'');
  const [draft,setDraft]=useState(null);
  const [error,setError]=useState('');
  const [payrollId,setPayrollId]=useState(initialPayrollId??'');
  const [review,setReview]=useState(null);
  const {picker,open,close}=useLaborLedgerWindow(owner,openLedgerWindow);
  const record=payments.find(row=>row.id===paymentId);
  const payment=state.payments.find(row=>row.id===paymentId);
  const links=draft?.links??payment?.ledgerLinks??[];
  const matches=draft?.matches??payment?.payrollLinks??[];
  const allocated=links.reduce((total,link)=>total+linkAmount(link),0);
  const shared=matches.reduce((total,link)=>total+amount(link.amount),0);
  const candidates=review&&record?sameTeamPayrollCandidates(record,payroll,state.payments,allocated):[];
  const preview=useMemo(()=>draft&&payment?{...state,payments:state.payments.map(row=>row===payment?
    {...row,ledgerLinks:draft.links.length?draft.links:undefined,payrollLinks:draft.matches.length?draft.matches:undefined}:row)}:state,
  [state,payment,draft]);
  const balances=useMemo(()=>laborAllocationBalances(preview),[preview]);

  function linkAmount(link){
    return links.length===1&&(link.amount==null||link.amount==='')?record?.net??0:amount(link.amount);
  }
  function change(nextLinks,nextMatches=matches){
    setDraft({links:nextLinks,matches:nextMatches,expected:draft?.expected??payment});
    setError('');
  }
  function choosePayment(event){
    if(draft&&!owner.confirm('아직 반영하지 않은 연결 내용을 버리시겠습니까?'))return;
    setPaymentId(event.target.value);
    setDraft(null);
    setError('');
    close();
  }
  const itemName=id=>{
    const item=balances.get(id);
    return item?[item.item_name,item.specification,item.location].filter(Boolean).join(' · '):'품목 확인 필요';
  };
  const payrollName=id=>{
    const row=byPayrollId.get(id);
    return row?[row.sheetRow+'행',row.name,payrollProcess(row),won(row.payout)].filter(Boolean).join(' · '):'명세서 행 확인 필요';
  };
  function chooseItem(item){
    close();
    if(links.some(link=>link.itemId===item.id)){
      setError('같은 품목이 이미 연결되어 있습니다.');
      return;
    }
    change([...links.map(link=>({...link,amount:linkAmount(link)})),{itemId:item.id,amount:''}]);
  }
  function appendMatch(){
    const person=byPayrollId.get(payrollId);
    const candidates=links.filter(link=>!matches.some(match=>match.payrollId===payrollId&&match.itemId===link.itemId));
    const target=candidates.find(link=>person?.directLabor?.ledgerLinks?.some(item=>item.itemId===link.itemId))??candidates[0];
    if(!person||!target){setError('연결할 명세서 행과 품목을 확인해 주세요.');return;}
    const alreadyShared=state.payments.filter(row=>row.id!==paymentId)
      .flatMap(row=>row.payrollLinks??[]).concat(matches).filter(link=>link.payrollId===payrollId)
      .reduce((total,link)=>total+amount(link.amount),0);
    const assigned=matches.filter(link=>link.itemId===target.itemId).reduce((total,link)=>total+amount(link.amount),0);
    const available=Math.max(0,Math.min(person.payout-alreadyShared,linkAmount(target)-assigned));
    change(links,[...matches,{payrollId,itemId:target.itemId,amount:available||''}]);
  }
  function submit(event){
    event.preventDefault();
    if(!draft||!payment||!editable)return;
    try{
      const change={
        id:paymentId,expected:draft.expected,
        ledgerLinks:links.map(link=>({...link,amount:links.length===1&&(link.amount==null||link.amount==='')?null:n(link.amount)})),
        payrollLinks:matches.map(link=>({...link,amount:n(link.amount)})),
      };
      const shouldReview=!change.payrollLinks.length&&change.ledgerLinks.every(link=>link.amount===null||link.amount>0);
      const possible=shouldReview?sameTeamPayrollCandidates(record,payroll,state.payments,allocated):[];
      if(possible.length){
        const available=possible.filter(row=>row.canMatch);
        setReview({change,payrollId:available.length===1?available[0].id:'',error:''});
        return;
      }
      apply(change);
    }catch(problem){setError(problem.message);}
  }
  function apply(change){
    try{
      onApply(change);
      setReview(null);
      setDraft(null);
    }catch(problem){
      if(review)setReview({...review,error:problem.message});
      else setError(problem.message);
    }
  }

  return <>
    <DirectLaborDialog title="시공팀 지급 · 내역서 연결" onClose={onClose} className="lw-team-ledger-dialog">
      <form onSubmit={submit}>
        <div className="lw-direct-labor-fields lw-team-ledger-fields">
          {record?<><div className="lw-team-ledger-section">
            <label className="lw-team-ledger-payment">
              <span className="lw-team-ledger-section-title">시공팀 지급건</span>
              <select value={paymentId} onChange={choosePayment}>{payments.map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select>
            </label>
            <dl className="lw-team-ledger-totals">
              <div><dt>지급액</dt><dd>{won(record.net)}</dd></div><div><dt>배분액</dt><dd>{won(allocated)}</dd></div>
              <div><dt>미배분액</dt><dd>{won(record.net-allocated)}</dd></div><div><dt>명세서와 같은 지급</dt><dd>{won(shared)}</dd></div>
            </dl>
          </div>
          <section className="lw-team-ledger-section" aria-label="내역서 품목별 배분">
            <h3 className="lw-team-ledger-section-title">내역서 품목</h3>
            <div className="lw-team-ledger-table-scroll">
              <table className="lw-team-ledger-items" aria-label="품목별 금회기성과 차액">
                <colgroup><col/><col className="lw-team-ledger-money-column" span={4}/>
                  {editable&&<col className="lw-team-ledger-action-column"/>}
                </colgroup>
                <thead><tr><th scope="col">품목</th><th scope="col">금회기성</th><th scope="col">전체 배분액</th><th scope="col">차액</th><th scope="col">팀 배분액</th>{editable&&<th scope="col"><span className="lw-team-ledger-visually-hidden">제거</span></th>}</tr></thead>
                <tbody>{links.map((link,index)=>{
                  const item=balances.get(link.itemId),name=itemName(link.itemId);
                  const balance=item?.automaticCurrent?item.linked:item?.currentAmount;
                  return <tr key={link.itemId}>
                    <td title={name}>{name}{draft&&item?.automaticCurrent&&balance!==item.currentAmount&&<small>자동 반영 예정</small>}</td>
                    <td>{balance==null?'–':won(balance)}</td><td>{item?won(item.linked):'–'}</td><td>{item?won(balance-item.linked):'–'}</td>
                    <td>{editable?<input type="text" inputMode="decimal" aria-label={name+' 팀 배분액'} value={inputAmount(link.amount)}
                      placeholder={links.length===1?'전액':'금액 입력'} onChange={event=>change(links.map((part,i)=>i===index?{...part,amount:inputAmount(event.target.value)}:part))}/>:won(linkAmount(link))}</td>
                    {editable&&<td><button type="button" aria-label={name+' 제거'}
                      onClick={()=>change(links.filter(part=>part.itemId!==link.itemId),matches.filter(part=>part.itemId!==link.itemId))}>제거</button></td>}
                  </tr>;
                })}</tbody>
              </table>
            </div>
            {editable?<div className="lw-team-ledger-actions lw-team-ledger-item-actions">
              <button type="button" onClick={()=>setError(open({relatedProcess:payment.process})?'':'내역서 연결 창을 열 수 없습니다.')}>품목 추가</button>
              {!links.length&&<p className="lw-team-ledger-empty">지급액을 반영할 내역서 품목을 선택해 주세요.</p>}
            </div>:!links.length&&<p className="lw-team-ledger-empty">연결된 내역서 품목이 없습니다.</p>}
          </section>
          <section className="lw-team-ledger-section" aria-label="명세서와 같은 지급">
            <h3 className="lw-team-ledger-section-title">명세서와 같은 지급</h3>
            {matches.length>0&&<div className="lw-team-ledger-table-scroll">
              <table className="lw-team-ledger-matches" aria-label="같은 지급으로 연결한 명세서 행">
                <colgroup><col/><col className="lw-team-ledger-match-item-column"/><col className="lw-team-ledger-money-column"/>
                  {editable&&<col className="lw-team-ledger-action-column"/>}
                </colgroup>
                <thead><tr><th scope="col">명세서</th><th scope="col">품목</th><th scope="col">연결액</th>{editable&&<th scope="col"><span className="lw-team-ledger-visually-hidden">해제</span></th>}</tr></thead>
                <tbody>{matches.map((match,index)=><tr key={match.payrollId+':'+index}>
                  <td>{payrollName(match.payrollId)}</td>
                  <td>{editable?<select aria-label={payrollName(match.payrollId)+' 연결 품목'} value={match.itemId}
                    onChange={event=>change(links,matches.map((part,i)=>i===index?{...part,itemId:event.target.value}:part))}>
                    {links.map(link=><option key={link.itemId} value={link.itemId}>{itemName(link.itemId)}</option>)}
                  </select>:itemName(match.itemId)}</td>
                  <td>{editable?<input type="text" inputMode="decimal" aria-label={payrollName(match.payrollId)+' 연결액'}
                    value={inputAmount(match.amount)} onChange={event=>change(links,matches.map((part,i)=>i===index?{...part,amount:inputAmount(event.target.value)}:part))}/>:won(amount(match.amount))}</td>
                  {editable&&<td><button type="button" onClick={()=>change(links,matches.filter((_,i)=>i!==index))}>해제</button></td>}
                </tr>)}</tbody>
              </table>
            </div>}
            {editable?<div className="lw-team-ledger-actions">
              <div className="lw-team-ledger-match-controls">
                <select aria-label="같은 지급의 명세서 행" value={payrollId} onChange={event=>setPayrollId(event.target.value)}>
                  <option value="">명세서 행 선택</option>{payroll.map(row=><option key={row.id} value={row.id}>{payrollName(row.id)}</option>)}
                </select>
                <button type="button" disabled={!links.length||!payrollId} onClick={appendMatch}>연결</button>
              </div>
              <p className="lw-team-ledger-guide">일용노무비명세서에도 같은 지급건이 있을 때만 연결하세요.</p>
            </div>:!matches.length&&<p className="lw-team-ledger-empty">연결된 명세서 행이 없습니다.</p>}
          </section>
          </>:<p>연결할 시공팀 지급 내역이 없습니다.</p>}
          {error&&<p className="lw-direct-labor-error" role="alert">{workbookWarningText(error)}</p>}
        </div>
        <footer>
          <button type="button" onClick={onClose}>{editable?'취소':'닫기'}</button>
          {editable&&<button type="submit" className="lw-direct-labor-primary" disabled={!draft||!record}>문서에 반영</button>}
        </footer>
      </form>
    </DirectLaborDialog>
    {review&&<DirectLaborDialog title="같은 지급 확인" onClose={()=>setReview(null)} className="lw-team-ledger-dialog lw-team-match-confirm">
      <div className="lw-direct-labor-fields lw-team-match-fields">
        <p>같은 달 명세서에 성명과 지급액이 일치하는 행이 있습니다. 같은 지급이면 해당 행을 연결해 주세요.</p>
        <fieldset>
          <legend className="lw-team-ledger-visually-hidden">연결할 일용노무비명세서 행</legend>
          {candidates.map(row=><label key={row.id} data-selected={review.payrollId===row.id||undefined}>
            <input type="radio" name="team-payroll-match" value={row.id} disabled={!row.canMatch}
              checked={review.payrollId===row.id} onChange={()=>setReview({...review,payrollId:row.id,error:''})}/>
            <span>
              <strong>{row.name}</strong>
              <small>{[row.sheetRow+'행',payrollProcess(row)].filter(Boolean).join(' · ')}</small>
              {!row.canMatch&&<small>다른 시공팀에 연결되어 남은 연결액이 부족합니다.</small>}
            </span>
            <b>{won(row.payout)}</b>
          </label>)}
        </fieldset>
        {!candidates.length&&<p role="status">명세서의 성명 또는 지급액이 변경되었습니다.</p>}
        {review.error&&<p className="lw-direct-labor-error" role="alert">{workbookWarningText(review.error)}</p>}
      </div>
      <footer>
        <button type="button" autoFocus onClick={()=>setReview(null)}>돌아가기</button>
        <button type="button" onClick={()=>apply(review.change)}>별도 지급으로 반영</button>
        <button type="button" className="lw-direct-labor-primary"
          disabled={!candidates.some(row=>row.id===review.payrollId&&row.canMatch)}
          onClick={()=>apply({...review.change,confirmedPayrollId:review.payrollId})}>연결하여 반영</button>
      </footer>
    </DirectLaborDialog>}
    {picker&&createPortal(<WorkbookLaborLedgerPicker popup={picker.popup} state={state} projectName={projectName}
      author={author} relatedProcess={picker.relatedProcess} onChoose={chooseItem} onClose={close}/>,picker.container)}
  </>;
}
