import {useLayoutEffect,useRef,useState} from 'react';

const WINDOW_INSET=8;
const ARROW_OFFSETS={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]};

function visiblePosition(dialog,left,top){
  const {innerWidth,innerHeight}=dialog.ownerDocument.defaultView;
  const {width,height}=dialog.getBoundingClientRect();
  return {
    left:Math.max(WINDOW_INSET,Math.min(left,innerWidth-width-WINDOW_INSET)),
    top:Math.max(WINDOW_INSET,Math.min(top,innerHeight-height-WINDOW_INSET)),
  };
}

export default function WorkbookTeamManager({children,processLabel,error,onSave,onClose}){
  const dialog=useRef(null),drag=useRef(null);
  const [position,setPosition]=useState(null);
  useLayoutEffect(()=>{
    const modal=dialog.current;
    const win=modal.ownerDocument.defaultView;
    modal.showModal();
    function keepVisible(){
      setPosition(current=>current&&visiblePosition(modal,current.left,current.top));
    }
    win.addEventListener('resize',keepVisible);
    return()=>{
      win.removeEventListener('resize',keepVisible);
      if(modal.open)modal.close();
    };
  },[]);

  function startDrag(event){
    if(event.button!==0||drag.current||event.target.closest('button'))return;
    const {left,top}=dialog.current.getBoundingClientRect();
    drag.current={id:event.pointerId,x:event.clientX-left,y:event.clientY-top};
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveDrag(event){
    const current=drag.current;
    if(current?.id!==event.pointerId)return;
    setPosition(visiblePosition(dialog.current,event.clientX-current.x,event.clientY-current.y));
  }
  function stopDrag(event){
    if(drag.current?.id===event.pointerId)drag.current=null;
  }
  function moveWithKey(event){
    const offset=ARROW_OFFSETS[event.key];
    if(!offset||event.target!==event.currentTarget)return;
    event.preventDefault();
    const {left,top}=dialog.current.getBoundingClientRect();
    setPosition(visiblePosition(dialog.current,left+offset[0],top+offset[1]));
  }

  return <dialog ref={dialog} className="lw-team-manager" aria-labelledby="lw-team-manager-title"
    style={position&&{...position,right:'auto',bottom:'auto',margin:0}}
    onKeyDownCapture={event=>{
      if(event.key==='Escape'&&event.target.closest('.lw-cell-input:not(.lw-ime-ready),[role="dialog"]'))event.preventDefault();
    }}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header tabIndex={0} aria-label="시공팀 관리 창 이동" title="제목 표시줄을 끌거나 방향키로 창 이동"
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopDrag}
      onPointerCancel={stopDrag} onLostPointerCapture={stopDrag} onKeyDown={moveWithKey}>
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
