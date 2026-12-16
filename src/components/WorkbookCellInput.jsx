import {useImperativeHandle,useLayoutEffect,useRef} from 'react';

export default function WorkbookCellInput({ref,className='',expanded=true,scale=1,autoFocus=false,...props}){
  const input=useRef(null);
  useImperativeHandle(ref,()=>input.current,[]);
  useLayoutEffect(()=>{if(autoFocus&&expanded)input.current?.focus({preventScroll:true});},[autoFocus,expanded]);
  useLayoutEffect(()=>{
    const element=input.current,view=element.closest('.sheet-scroll,.lw-grid-scroll');
    if(!expanded||!view)return;
    const update=()=>{
      const right=view.getBoundingClientRect().left+view.clientWidth-2;
      const available=Math.max(0,(right-element.getBoundingClientRect().left)/scale);
      element.style.setProperty('--lw-edit-width',available+'px');
    };
    update();
    const observer=new view.ownerDocument.defaultView.ResizeObserver(update);
    observer.observe(view);
    view.addEventListener('scroll',update,{passive:true});
    return ()=>{observer.disconnect();view.removeEventListener('scroll',update);};
  },[expanded,scale]);
  return <input {...props} ref={input} className={className+(expanded?' lw-expanded-cell-input':'')}/>;
}
