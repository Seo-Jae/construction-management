import {useEffect,useRef,useState} from 'react';
import {fillArea} from '../utils/workbookFill';

export function WorkbookSelectAll({onSelect,pressed}){
  return <button className="lw-select-all" type="button" aria-label="전체 셀 선택" title="전체 셀 선택"
    aria-pressed={pressed} onClick={onSelect}/>;
}

export function withinSelection(bounds,row,column,lastRow=row,lastColumn=column){
  return bounds&&lastRow>=bounds[0]&&row<=bounds[1]&&lastColumn>=bounds[2]&&column<=bounds[3];
}

export function WorkbookSelectionMark({bounds,preview,row,lastRow=row,column,lastColumn=column,handle}){
  function edges(area){
    return {
      'data-top':row<=area[0]||undefined,'data-bottom':lastRow>=area[1]||undefined,
      'data-left':column<=area[2]||undefined,'data-right':lastColumn>=area[3]||undefined,
    };
  }
  return <>
    {withinSelection(bounds,row,column,lastRow,lastColumn)&&<span aria-hidden="true" className="lw-selection-edge" {...edges(bounds)}/>}
    {withinSelection(preview,row,column,lastRow,lastColumn)&&<span aria-hidden="true" className="lw-selection-edge lw-fill-preview" {...edges(preview)}/>}
    {handle&&lastRow>=bounds[1]&&row<=bounds[1]&&column<=bounds[3]&&lastColumn>=bounds[3]&&
      <span role="button" tabIndex={-1} aria-label="채우기 핸들" className="lw-fill-handle"
        onPointerDown={handle.start} onMouseDown={event=>{event.preventDefault();event.stopPropagation();}}
        onDoubleClick={handle.doubleClick} onContextMenu={event=>{event.preventDefault();event.stopPropagation();}}/>}
  </>;
}

export function useWorkbookFill({popup,viewport,source,onFill,onAutoFill,cellSelector="td[data-fill-row]"}){
  const [preview,setPreview]=useState(null);
  const gesture=useRef(null);
  useEffect(()=>()=>gesture.current?.(false),[]);
  function start(event){
    if(event.button!==0||!source)return;
    event.preventDefault();
    event.stopPropagation();
    gesture.current?.(false);
    const scroller=viewport.current;
    const doc=popup.document;
    const origin={x:event.clientX,y:event.clientY};
    let {x,y}=origin;
    let next=null,frame,alternate=event.ctrlKey;
    scroller.dataset.filling='true';
    const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
    const speed=distance=>Math.sign(distance)*Math.min(24,Math.ceil(Math.abs(distance)));
    function detect(scroll){
      const rect=scroller.getBoundingClientRect();
      const right=rect.left+scroller.clientWidth,bottom=rect.top+scroller.clientHeight;
      if(Math.hypot(x-origin.x,y-origin.y)<3)return;
      if(scroll){
        scroller.scrollLeft+=speed(x<rect.left+15?x-rect.left-15:Math.max(0,x-right+15));
        scroller.scrollTop+=speed(y<rect.top+15?y-rect.top-15:Math.max(0,y-bottom+15));
      }
      const cell=doc.elementFromPoint(clamp(x,rect.left+2,right-2),clamp(y,rect.top+2,bottom-2))?.closest(cellSelector);
      if(cell&&scroller.contains(cell)){
        const row=Number(cell.dataset.extraRow??cell.dataset.fillRow),column=Number(cell.dataset.extraColumn??cell.dataset.fillColumn);
        const box=cell.getBoundingClientRect();
        const last=Number(cell.dataset.fillLastRow??row);
        next=fillArea(source,y>box.top+box.height/2?last:row,column);
        setPreview(previous=>String(previous)===String(next)?previous:next);
      }
    }
    function update(){
      detect(true);
      frame=popup.requestAnimationFrame(update);
    }
    function move(e){x=e.clientX;y=e.clientY;alternate=e.ctrlKey;}
    function finish(apply){
      popup.cancelAnimationFrame(frame);
      delete scroller.dataset.filling;
      popup.removeEventListener('pointermove',move);
      popup.removeEventListener('pointerup',up);
      popup.removeEventListener('pointercancel',cancel);
      popup.removeEventListener('blur',cancel);
      popup.removeEventListener('keydown',key,true);
      gesture.current=null;
      if(!apply)return;
      if(next)onFill(source,next,alternate);
    }
    function up(e){move(e);detect(false);finish(true);setPreview(null);}
    function cancel(){finish(false);setPreview(null);}
    function key(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}}
    gesture.current=finish;
    popup.addEventListener('pointermove',move);
    popup.addEventListener('pointerup',up);
    popup.addEventListener('pointercancel',cancel);
    popup.addEventListener('blur',cancel);
    popup.addEventListener('keydown',key,true);
    frame=popup.requestAnimationFrame(update);
  }
  return {preview,handle:{start,doubleClick(event){
    event.preventDefault();
    event.stopPropagation();
    if(source)onAutoFill(source,event.ctrlKey);
  }}};
}

export function adjacentFillEnd(source,rowCount,columnCount,read){
  const [,bottom,left,right]=source;
  for(const column of [left-1,right+1]){
    if(column<0||column>=columnCount)continue;
    let row=bottom+1;
    while(row<rowCount&&String(read(row,column)??'')!=='')row++;
    if(row>bottom+1)return row-1;
  }
  return bottom;
}
