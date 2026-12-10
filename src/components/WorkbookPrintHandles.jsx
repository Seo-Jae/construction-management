import {useEffect,useRef,useState} from 'react';

export default function WorkbookPrintHandles({layer,bounds,guides,onAreaChange,onBreakChange}){
  const drag=useRef(null),frame=useRef(null),[draft,setDraft]=useState(null);
  useEffect(()=>stopScroll,[]);
  function stopScroll(){
    if(frame.current)frame.current.win.cancelAnimationFrame(frame.current.id);
    frame.current=null;
  }
  function limits(axis,kind,index){
    const guide=guides[axis];
    if(kind==='start')return [0,Math.min(guide.last,guide.startable-1)];
    if(kind==='end')return [guide.first+1,guide.available];
    return [(guide.splits[index-1]??guide.first)+1,
      Math.min((guide.splits[index+1]??guide.last+1)-1,guide.available-1)];
  }
  function commit({axis,kind,index,position}){
    const {first,last,keys,splits,available}=guides[axis];
    if(kind==='break'){
      if(position!==splits[index])onBreakChange(axis,splits.map((value,i)=>keys[i===index?position:value]).filter(key=>key!=null));
    }else if(position!==index){
      const start=kind==='start'?position:first,end=kind==='end'?position:last+1;
      onAreaChange(axis,keys.slice(start,Math.min(end,available)));
    }
  }
  function snap(current){
    const {axis,kind,index}=current;
    const area=layer.current.getBoundingClientRect(),table=layer.current.previousElementSibling;
    const scale=table.currentCSSZoom||area.width/table.offsetWidth||1;
    const location=(axis==='columns'?current.x-area.left:current.y-area.top)/scale;
    const {positions}=guides[axis];
    const [min,max]=limits(axis,kind,index);
    let position=min;
    for(let i=min+1;i<=max;i++){
      if(Math.abs(positions[i]-location)<Math.abs(positions[position]-location))position=i;
    }
    if(position===current.position)return;
    current.position=position;setDraft({...current});
  }
  function place(event){
    const current=drag.current;
    if(!current||current.pointerId!==event.pointerId)return;
    current.x=event.clientX;current.y=event.clientY;
    snap(current);
    stopScroll();
    const viewport=layer.current.closest('.sheet-scroll,.lw-grid-scroll,.lw-construction-scroll');
    const bounds=viewport?.getBoundingClientRect();
    if(!bounds)return;
    const horizontal=current.axis==='columns';
    const distance=horizontal?Math.min(current.x-bounds.left,bounds.right-current.x):
      Math.min(current.y-bounds.top,bounds.bottom-current.y);
    if(distance>24)return;
    const center=horizontal?(bounds.left+bounds.right)/2:(bounds.top+bounds.bottom)/2;
    const direction=(horizontal?current.x:current.y)<center?-1:1;
    const win=viewport.ownerDocument.defaultView;
    function tick(){
      const live=drag.current;
      if(!live)return;
      const axis=horizontal?'scrollLeft':'scrollTop',before=viewport[axis];
      viewport[axis]+=direction*12;
      snap(live);
      if(viewport[axis]!==before)frame.current={win,id:win.requestAnimationFrame(tick)};
    }
    frame.current={win,id:win.requestAnimationFrame(tick)};
  }
  function end(event,apply){
    if(drag.current?.pointerId!==event.pointerId)return;
    const current=drag.current;drag.current=null;stopScroll();setDraft(null);
    if(apply)commit(current);
  }
  function guideButton(axis,kind,index,position){
    const vertical=axis==='columns';
    const {left,top,width,height}=bounds;
    const coordinate=guides[axis].positions[position];
    const style=vertical?{left:coordinate,top:top+4,height:Math.max(1,height-8)}
      :{left:left+4,top:coordinate,width:Math.max(1,width-8)};
    const labels={start:vertical?'인쇄 영역 왼쪽':'인쇄 영역 위쪽',
      end:vertical?'인쇄 영역 오른쪽':'인쇄 영역 아래쪽',
      break:(vertical?'열':'행')+' 페이지 나누기 '+(index+1)};
    return <button type="button" key={axis+'-'+kind+'-'+index} className="lw-preview-guide"
      data-axis={axis} data-kind={kind} style={style} aria-label={labels[kind]} title={labels[kind]}
      onPointerDown={event=>{
        if(event.button!==0)return;
        event.preventDefault();event.stopPropagation();
        event.currentTarget.focus({preventScroll:true});
        drag.current={axis,kind,index,position,pointerId:event.pointerId,x:event.clientX,y:event.clientY};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={place} onPointerUp={event=>end(event,true)}
      onPointerCancel={event=>end(event,false)} onLostPointerCapture={event=>end(event,false)}
      onKeyDown={event=>{
        const step=vertical?{ArrowLeft:-1,ArrowRight:1}[event.key]:{ArrowUp:-1,ArrowDown:1}[event.key];
        if(event.key==='Escape'&&drag.current){event.preventDefault();drag.current=null;stopScroll();setDraft(null);}
        if(!step)return;
        event.preventDefault();event.stopPropagation();
        const [min,max]=limits(axis,kind,index);
        commit({axis,kind,index,position:Math.max(min,Math.min(max,position+step))});
      }}/>;
  }
  const coordinate=draft&&guides[draft.axis].positions[draft.position];
  return <>
    {['columns','rows'].flatMap(axis=>{
      const {first,last,splits,startable}=guides[axis];
      return first>=startable?[]:[
        guideButton(axis,'start',first,first),
        guideButton(axis,'end',last+1,last+1),
        ...splits.flatMap((position,index)=>{
          const [min,max]=limits(axis,'break',index);
          return min<=max?[guideButton(axis,'break',index,position)]:[];
        }),
      ];
    })}
    {draft&&<div className="lw-preview-drag-line" data-axis={draft.axis}
      style={draft.axis==='columns'?{left:coordinate,top:bounds.top,height:bounds.height}
        :{top:coordinate,left:bounds.left,width:bounds.width}}/>}
  </>;
}
