import {useLayoutEffect,useRef,useState} from 'react';

const WINDOW_INSET=8;
const ARROW_OFFSETS={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]};

function visiblePosition(panel,left,top){
  const {innerWidth,innerHeight}=panel.ownerDocument.defaultView;
  const {width,height}=panel.getBoundingClientRect();
  return {
    left:Math.max(WINDOW_INSET,Math.min(left,innerWidth-width-WINDOW_INSET)),
    top:Math.max(WINDOW_INSET,Math.min(top,innerHeight-height-WINDOW_INSET)),
  };
}

export function useWorkbookPanelDrag(panel,size){
  const drag=useRef(null);
  const [position,setPosition]=useState(null);
  useLayoutEffect(()=>{
    const element=panel.current;
    const win=element.ownerDocument.defaultView;
    function keepVisible(){
      setPosition(current=>current&&visiblePosition(element,current.left,current.top));
    }
    keepVisible();
    win.addEventListener('resize',keepVisible);
    return ()=>win.removeEventListener('resize',keepVisible);
  },[panel,size]);

  function start(event){
    if(event.button!==0||drag.current||event.target.closest('button'))return;
    const {left,top}=panel.current.getBoundingClientRect();
    drag.current={id:event.pointerId,x:event.clientX-left,y:event.clientY-top};
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event){
    const current=drag.current;
    if(current?.id===event.pointerId)setPosition(visiblePosition(panel.current,event.clientX-current.x,event.clientY-current.y));
  }
  function stop(event){
    if(drag.current?.id===event.pointerId)drag.current=null;
  }
  function moveWithKey(event){
    const offset=ARROW_OFFSETS[event.key];
    if(!offset||event.target!==event.currentTarget)return;
    event.preventDefault();
    const {left,top}=panel.current.getBoundingClientRect();
    setPosition(visiblePosition(panel.current,left+offset[0],top+offset[1]));
  }
  return {style:position&&{...position,right:'auto',bottom:'auto',margin:0},
    header:{onPointerDown:start,onPointerMove:move,onPointerUp:stop,
      onPointerCancel:stop,onLostPointerCapture:stop,onKeyDown:moveWithKey}};
}
