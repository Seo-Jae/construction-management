import {useLayoutEffect,useRef} from 'react';

export default function WorkbookTeamManager({children,processLabel,error,onSave,onClose}){
  const dialog=useRef(null);
  useLayoutEffect(()=>{
    const modal=dialog.current;
    modal.showModal();
    return()=>{if(modal.open)modal.close();};
  },[]);

  return <dialog ref={dialog} className="lw-team-manager" aria-labelledby="lw-team-manager-title"
    onKeyDownCapture={event=>{
      if(event.key==='Escape'&&event.target.closest('.lw-cell-input:not(.lw-ime-ready),[role="dialog"]'))event.preventDefault();
    }}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <h2 id="lw-team-manager-title">시공팀 관리</h2>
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
