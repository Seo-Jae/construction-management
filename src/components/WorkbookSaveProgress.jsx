import {useLayoutEffect,useRef} from 'react';

export default function WorkbookSaveProgress({progress,onDismiss}){
  const dialog=useRef(null);
  useLayoutEffect(()=>{
    const modal=dialog.current;
    modal.showModal();
    return()=>{if(modal.open)modal.close();};
  },[]);
  const {percent,detail,error}=progress;
  const done=percent===100&&!error;
  return <dialog ref={dialog} className="lw-save-progress" aria-labelledby="lw-save-progress-title"
    onCancel={event=>{event.preventDefault();if(error)onDismiss();}}>
    <div className="lw-save-progress-header">
      <span className="lw-save-mark" data-state={error?'error':done?'done':'working'} aria-hidden="true">{error?'!':done?'✓':'↓'}</span>
      <div><h2 id="lw-save-progress-title">{error?'문서를 저장하지 못했습니다':done?'문서 저장 완료':'문서 저장 중'}</h2>
        <p>{detail}</p></div>
    </div>
    <div className="lw-save-progress-scale"><progress aria-label="문서 저장 진행률" value={percent} max={100}/><strong>{percent}%</strong></div>
    {error&&<div className="lw-save-progress-error"><p role="alert">{error}</p>
      <button type="button" autoFocus onClick={onDismiss}>닫기</button></div>}
  </dialog>;
}
