import {workbookWarningText} from '../utils/workbookWarning';
import {useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {DirectLaborDialog,useLaborLinkWindow} from './WorkbookDirectLabor';
import WorkbookLaborLedgerPicker from './WorkbookLaborLedgerPicker';
import {PROCESS_OPTIONS} from '../utils/laborWorkbookViews.js';
import {DIRECT_LABOR_CODES,directLaborAssignmentIssue,payrollAllocationRows} from '../utils/laborWorkbook.js';
import {PAYROLL_FIRST_ROW} from '../utils/laborWorkbookLayout.js';
import {laborAllocationDraft,laborAllocationTotals,laborAllocationBalances,fillLaborAllocationBalances,laborAllocationPosting} from '../utils/laborAllocation.js';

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

export default function WorkbookLaborAllocation({state,ids,owner,projectName,author,editable,openLedgerWindow,onApply,onClose}){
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
  const {picker,open,close}=useLaborLinkWindow(owner,openLedgerWindow);
  const balances=useMemo(()=>laborAllocationBalances(state,drafts),[state,drafts]);
  const workerTotals=workers.map(row=>({...row,...laborAllocationTotals(row,drafts.get(row.id)??laborAllocationDraft(row))}));
  const subtotal=workerTotals.reduce((total,row)=>({
    payout:total.payout+row.payout,linked:total.linked+row.linked,unallocated:total.unallocated+row.unallocated,
  }),{payout:0,linked:0,unallocated:0});
  const active=workers.find(row=>row.id===activeId)??workers[0];
  const draft=active&&(drafts.get(active.id)??laborAllocationDraft(active));
  const activeTotals=active&&laborAllocationTotals(active,draft);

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
  function updateActive(change){
    setDrafts(previous=>{
      const next=new Map(previous);
      const current=previous.get(active.id)??laborAllocationDraft(active);
      next.set(active.id,change(current));
      return next;
    });
    setError('');
  }
  function changeAmount(event,itemId){
    const input=event.currentTarget;
    const raw=input.value;
    const formatted=formatAllocationInput(raw);
    updateActive(current=>({...current,amounts:new Map(current.amounts).set(itemId,formatted)}));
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
  function addItem(){
    setError(open({relatedProcess:sharedValue('relatedProcess')??''})?'':'내역서 연결 창을 열 수 없습니다. 팝업 허용 설정을 확인해 주세요.');
  }
  function choose(item){
    setItemIds(previous=>previous.includes(item.id)?previous:[...previous,item.id]);
    close();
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
    setDrafts(previous=>fillLaborAllocationBalances(state,workers,previous,itemIds));
    setError('');
  }
  function apply(event){
    event.preventDefault();
    if(!editable)return;
    try{
      const changes=[];
      for(const row of workers){
        const hasDraft=drafts.has(row.id);
        if(!hasDraft&&!Object.keys(common).length)continue;
        const base=row.directLabor??{};
        let assignment={...base,...common};
        if(hasDraft){
          delete assignment.ledgerLinks;
          delete assignment.outsideRemainder;
          assignment={...assignment,...laborAllocationPosting(row,drafts.get(row.id))};
        }
        assignment={...assignment,reason:String(assignment.reason??'').trim()};
        if(JSON.stringify(assignment)===JSON.stringify(row.directLabor))continue;
        const issue=directLaborAssignmentIssue(assignment);
        if(issue)throw Error(row.sheetRow+'행 '+row.name+' · '+issue);
        changes.push({id:row.id,assignment,...baseline.get(row.id)});
      }
      if(changes.length)onApply(changes);
      else onClose();
    }catch(error){
      setError(error.message);
    }
  }

  return <>
    <DirectLaborDialog title="선택 인원 노무비 배분" onClose={onClose} className="lw-labor-allocation">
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
          </section>
          <section aria-label="내역서 배분">
            <div className="lw-labor-allocation-toolbar">
              <h3>품목별 잔액</h3>
              <button type="button" disabled={!editable} onClick={addItem}>내역서 품목 추가</button>
              <button type="button" disabled={!editable||!itemIds.length} onClick={suggest}>잔액 순서대로 채우기</button>
            </div>
            <div className="lw-labor-allocation-scroll">
              {itemIds.length?<table aria-label="품목별 연결액과 잔액">
                <thead><tr><th scope="col">내역서 품목</th><th scope="col">금회 기성</th><th scope="col">전체 연결액</th>
                  <th scope="col">품목 잔액</th><th scope="col">{active?.name||'선택 인원'} 배분액</th></tr></thead>
                <tbody>{itemIds.map((id,index)=>{
                  const item=balances.get(id);
                  const itemName=item?.item_name??'변경되거나 삭제된 품목';
                  return <tr key={id}>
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
                      onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing)event.preventDefault();}}
                      onChange={event=>changeAmount(event,id)}/></td>
                  </tr>;
                })}</tbody>
              </table>:<p className="lw-labor-allocation-empty">배분할 내역서 품목을 추가해 주세요.</p>}
            </div>
            {active&&<label className="lw-labor-allocation-outside">
              <input type="checkbox" checked={Boolean(draft.outside)} disabled={!editable}
                onChange={event=>{const outside=event.target.checked;updateActive(current=>({...current,outside}));}}/>
              {active.name}의 잔여 지급액을 별도 집행
              {activeTotals.outside>0&&<strong>{won(activeTotals.outside)}</strong>}
            </label>}
          </section>
        </div>
        {error&&<p className="lw-direct-labor-error lw-labor-allocation-error" role="alert">{workbookWarningText(error)}</p>}
        <footer>
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="lw-direct-labor-primary" disabled={!editable||!workers.length}>한 번에 반영</button>
        </footer>
      </form>
    </DirectLaborDialog>
    {picker&&createPortal(<WorkbookLaborLedgerPicker popup={picker.popup} state={state} projectName={projectName} author={author}
      relatedProcess={picker.relatedProcess} onChoose={choose} onClose={close}/>,picker.container)}
  </>;
}
