import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';

const limits={columns:[28,720],rows:[24,160]};

function readDimensions(popup,key){
  try{
    const settings=JSON.parse(popup.localStorage.getItem(key)||'{}');
    return Object.fromEntries(Object.entries(limits).map(([axis,[min,max]])=>[
      axis,Object.fromEntries(Object.entries(settings?.[axis]||{}).filter(([,value])=>Number.isInteger(value)&&value>=min&&value<=max))
    ]));
  }catch{return {columns:{},rows:{}};}
}

export function useWorkbookDimensions(popup,projectName,view){
  const key=JSON.stringify(['labor-sheet-dimensions',projectName,view]);
  const [settings,setSettings]=useState(()=>readDimensions(popup,key));
  const current=useRef(settings);
  function setSize(axis,ids,value){
    const [min,max]=limits[axis];
    const next={...current.current,[axis]:{...current.current[axis]}};
    for(const id of ids){
      if(value===null)delete next[axis][id];
      else next[axis][id]=Math.round(Math.max(min,Math.min(max,value)));
    }
    current.current=next;
    setSettings(next);
    try{popup.localStorage.setItem(key,JSON.stringify(next));}catch{/* Keep the current view usable. */}
  }
  return {settings,setSize};
}

export function WorkbookZoom({value,min,step,disabled,onChange}){
  return <div className="lw-footer-zoom" role="group" aria-label="시트 배율">
    <input type="range" aria-label="배율" aria-valuetext={value+'%'} min={min} max={150} step={step}
      value={value} disabled={disabled} onChange={event=>onChange(Number(event.target.value))}/>
    <button type="button" title="100% 배율로 복원" aria-label={'현재 배율 '+value+'%, 100%로 복원'}
      disabled={disabled} onClick={()=>onChange(100)}>{value}%</button>
  </div>;
}

export function rowOffsets(rows,height){
  const offsets=[0];
  rows.forEach((row,index)=>offsets.push(offsets.at(-1)+height(row,index)));
  return offsets;
}

export function rowAtOffset(offsets,position){
  let start=0,end=offsets.length-1;
  while(start<end){
    const mid=Math.ceil((start+end)/2);
    if(offsets[mid]<=position)start=mid;
    else end=mid-1;
  }
  return Math.min(start,Math.max(0,offsets.length-2));
}

export function SizeHandle({axis,label,size,scale,onSize}){
  const origin=useRef(null);
  const coordinate=event=>axis==='columns'?event.clientX:event.clientY;
  return <span aria-hidden="true" title={label+' 크기 조절'} className={'lw-size-handle '+axis}
    onPointerDown={event=>{
      if(event.button!==0)return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      origin.current=coordinate(event);
    }}
    onPointerCancel={()=>{origin.current=null;}}
    onPointerUp={event=>{
      if(origin.current===null)return;
      const delta=(coordinate(event)-origin.current)/scale;
      origin.current=null;
      if(Math.abs(delta)>=1)onSize(size+delta);
    }}
    onDoubleClick={()=>onSize(null)}/>;
}

export function WorksheetMenu({popup,menu,onClose,returnFocus}){
  const element=useRef(null);
  useEffect(()=>{
    const closeOutside=event=>{if(!element.current?.contains(event.target))onClose();};
    popup.document.addEventListener('pointerdown',closeOutside);
    return ()=>popup.document.removeEventListener('pointerdown',closeOutside);
  },[popup,onClose]);
  const left=Math.max(4,Math.min(menu.x,popup.innerWidth-204));
  const top=Math.max(4,Math.min(menu.y,popup.innerHeight-menu.actions.length*30-18));
  return createPortal(<div ref={element} className="lw-header-menu" role="menu" aria-label={menu.label} style={{left,top}}
    onKeyDown={event=>{
      const keys=['ArrowUp','ArrowDown','Home','End','Escape'];
      if(!keys.includes(event.key))return;
      event.preventDefault();
      event.stopPropagation();
      if(event.key==='Escape'){onClose();returnFocus();return;}
      const buttons=[...element.current.querySelectorAll('button:not(:disabled)')];
      const index=buttons.indexOf(popup.document.activeElement);
      const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
        (index+(event.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length;
      buttons[next]?.focus();
    }}>
    {menu.actions.map(({label,run,disabled,shortcut,divider},index)=><button key={label} type="button" role="menuitem"
      disabled={disabled} data-divider={divider||undefined} autoFocus={index===menu.actions.findIndex(action=>!action.disabled)}
      onClick={()=>{onClose();returnFocus();run();}}><span>{label}</span>{shortcut&&<kbd>{shortcut}</kbd>}</button>)}
  </div>,popup.document.body);
}

export function DimensionEditor({target,onClose,onSave}){
  const [min,max]=limits[target.axis];
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form className="sheet-dialog lw-dimension-dialog" role="dialog" aria-modal="true" aria-label={target.label}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}
      onSubmit={event=>{event.preventDefault();onSave(event.currentTarget.elements.namedItem('size').valueAsNumber);}}>
      <h3>{target.label}</h3>
      <label>{target.axis==='columns'?'열 너비':'행 높이'} (px)
        <input autoFocus name="size" type="number" min={min} max={max} step="1" required defaultValue={target.size} onFocus={event=>event.target.select()}/>
      </label>
      <footer><button type="submit" className="primary">적용</button><button type="button" onClick={()=>onSave(null)}>기본값</button><button type="button" onClick={onClose}>취소</button></footer>
    </form>
  </div>;
}
