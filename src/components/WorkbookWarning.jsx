import {useId,useLayoutEffect,useRef,useState} from 'react';
import {workbookWarningText} from '../utils/workbookWarning';

export function WorkbookFormulaAlert({address,value,detail,onOpen,style}){
  return <button type="button" className="lw-formula-alert" aria-haspopup="dialog" style={style}
    aria-label={address+' 수식 오류 확인'} title={detail}
    onClick={event=>{if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey)onOpen();}}
    onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}}>{value}</button>;
}

export default function WorkbookWarning({error,onDismiss,onRetry}){
  const dialog=useRef(null),title=useId(),details=useId();
  const [dismissed,setDismissed]=useState(null);
  const show=Boolean(error)&&error!==dismissed;
  useLayoutEffect(()=>{
    if(!show)return;
    const modal=dialog.current;
    modal.showModal();
    return()=>{if(modal.open)modal.close();};
  },[show]);
  if(!show)return null;
  function dismiss(){
    if(onDismiss)onDismiss();
    else setDismissed(error);
  }
  return <dialog ref={dialog} className="lw-close-dialog lw-workbook-warning" role="alertdialog"
    aria-modal="true" aria-labelledby={title} aria-describedby={details} onCancel={event=>{event.preventDefault();dismiss();}}>
    <div className="lw-close-dialog-content">
      <h2 id={title}>작업 확인</h2>
      <p id={details}>{workbookWarningText(Array.isArray(error)?error.join('\n'):error)}</p>
    </div>
    <div className="lw-close-dialog-actions">
      {onRetry&&<button type="button" onClick={onRetry}>다시 불러오기</button>}
      <button type="button" autoFocus className="lw-close-save" onClick={dismiss}>확인</button>
    </div>
  </dialog>;
}
