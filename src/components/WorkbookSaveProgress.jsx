import {workbookWarningText} from '../utils/workbookWarning';
import {useId,useLayoutEffect,useRef} from 'react';

export function WorkbookProgressBar({percent,label}){
  return <div className="lw-save-progress-scale">
    <progress aria-label={label} value={percent} max={100}/><strong>{percent}%</strong>
  </div>;
}

export default function WorkbookSaveProgress({progress,onDismiss,mode='save'}){
  const dialog=useRef(null);
  const titleId=useId();
  useLayoutEffect(()=>{
    const modal=dialog.current;
    modal.showModal();
    return()=>{if(modal.open)modal.close();};
  },[]);
  const {percent,detail,error}=progress;
  const done=percent===100&&!error;
  const upload=mode==='upload';
  const title=upload?(error?'엑셀을 불러오지 못했습니다':done?'엑셀 업로드 완료':'엑셀 업로드 중')
    :(error?'문서를 저장하지 못했습니다':done?'문서 저장 완료':'문서 저장 중');
  return <dialog ref={dialog} className="lw-save-progress" aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();if(error)onDismiss();}}>
    <div className="lw-save-progress-header">
      <span className="lw-save-mark" data-state={error?'error':done?'done':'working'} aria-hidden="true">{error?'!':done?'✓':upload?'↑':'↓'}</span>
      <div><h2 id={titleId}>{title}</h2>
        <p>{detail}</p></div>
    </div>
    <WorkbookProgressBar percent={percent} label={upload?'엑셀 업로드 진행률':'문서 저장 진행률'}/>
    {error&&<div className="lw-save-progress-error"><p role="alert">{workbookWarningText(error)}</p>
      <button type="button" autoFocus onClick={onDismiss}>닫기</button></div>}
  </dialog>;
}
