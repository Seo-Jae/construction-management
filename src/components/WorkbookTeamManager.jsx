import {useLayoutEffect,useRef} from 'react';
import {useWorkbookPanelDrag} from './useWorkbookPanelDrag';
import {workbookSignatureLabel} from '../utils/laborWorkbook';

export default function WorkbookTeamManager({children,processLabel,error,onSave,onClose,author,approver}){
  const dialog=useRef(null);
  const movement=useWorkbookPanelDrag(dialog);
  useLayoutEffect(()=>{
    const modal=dialog.current;
    modal.showModal();
    return()=>{if(modal.open)modal.close();};
  },[]);

  return <dialog ref={dialog} className="lw-team-manager" aria-labelledby="lw-team-manager-title"
    style={movement.style}
    onKeyDownCapture={event=>{
      if(event.key==='Escape'&&event.target.closest('.lw-cell-input:not(.lw-ime-ready),[role="dialog"]'))event.preventDefault();
    }}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header tabIndex={0} aria-label="시공팀 관리 창 이동" title="제목 표시줄을 끌거나 방향키로 창 이동"
      {...movement.header}>
      <h2 id="lw-team-manager-title">시공팀 관리</h2>
      <span>{workbookSignatureLabel({author,approver})}</span>
      <button type="button" autoFocus aria-label="시공팀 관리 닫기" onClick={onClose}>×</button>
    </header>
    {error&&<div className="sheet-error" role="alert">{error}</div>}
    {children}
    <footer>
      {onSave&&processLabel&&<span>새 팀 공종 {processLabel}</span>}
      <div>
        {onSave&&<button type="button" className="lw-team-manager-save" onClick={onSave}>문서 저장</button>}
        <button type="button" onClick={onClose}>닫기</button>
      </div>
    </footer>
  </dialog>;
}
