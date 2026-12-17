import {createContext,useContext,useState} from 'react';
import {createPortal} from 'react-dom';

const ToastTarget=createContext(null);

export function WorkbookToastRegion({children,belowTitle=false}){
  const [target,setTarget]=useState(null);
  return <ToastTarget.Provider value={target}>
    {children}
    <div ref={setTarget} className={'lw-toast-stack'+(belowTitle?' lw-toast-stack-below-title':'')}/>
  </ToastTarget.Provider>;
}

export default function WorkbookToast({children,action,onDismiss,tone='notice',role='status'}){
  const target=useContext(ToastTarget);
  const [dismissed,setDismissed]=useState(false);
  if(!target||dismissed)return null;
  return createPortal(<div className="lw-toast" data-tone={tone}>
    <p role={role}>{children}</p>
    {action}
    <button type="button" className="lw-toast-close" aria-label="알림 닫기"
      onClick={()=>onDismiss?onDismiss():setDismissed(true)}>×</button>
  </div>,target);
}
