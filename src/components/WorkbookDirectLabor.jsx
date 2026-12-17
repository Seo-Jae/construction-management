import {workbookWarningText} from '../utils/workbookWarning';
import {trackSessionPopup} from '../utils/sessionInactivity.js';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import WorkbookToast,{WorkbookToastRegion} from './WorkbookToast';
import {PROCESS_OPTIONS} from '../utils/laborWorkbookViews';
import {formatSelectionNumber} from '../utils/workbookSelectionSummary';

const processName=code=>PROCESS_OPTIONS.find(option=>option.value===code)?.label??'—';
const won=value=>formatSelectionNumber(value)+'원';

export function DirectLaborDialog({title,onClose,children,className='',warning,onDismissWarning}){
  const dialog=useRef(null),heading=useId();
  useLayoutEffect(()=>{
    const modal=dialog.current;
    if(!modal.open)modal.showModal();
    return ()=>{if(modal.open)modal.close();};
  },[]);
  return <dialog className={`lw-direct-labor-dialog ${className}`.trim()} ref={dialog} aria-labelledby={heading}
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
