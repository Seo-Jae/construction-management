import PastePalette from './PastePalette';
import {useWorksheetSetting} from './WorkbookViewState';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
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
  const [settings,setSettings]=useWorksheetSetting(view,'dimensions',()=>readDimensions(popup,key));
  const current=useRef(settings);
  current.current=settings;
  function setSizes(axis,sizes){
    if(!sizes.length)return;
    const [min,max]=limits[axis];
    const next={...current.current,[axis]:{...current.current[axis]}};
    for(const [id,value] of sizes){
      if(value===null)delete next[axis][id];
      else next[axis][id]=Math.round(Math.max(min,Math.min(max,value)));
    }
    current.current=next;
    setSettings(next);
    try{popup.localStorage.setItem(key,JSON.stringify(next));}catch{/* Keep the current view usable. */}
  }
  const setSize=(axis,ids,value)=>setSizes(axis,ids.map(id=>[id,value]));
  return {settings,setSize,setSizes};
}

export function useWorksheetVisibility(sheet){
  const [hidden,setHidden]=useWorksheetSetting(sheet,'hidden',()=>({rows:new Set(),columns:new Set()}));
  function hide(axis,ids){
    setHidden(current=>({...current,[axis]:new Set([...current[axis],...ids])}));
  }
  function unhide(axis,ids){
    setHidden(current=>({...current,[axis]:ids?new Set([...current[axis]].filter(id=>!ids.includes(id))):new Set()}));
  }
  return {hidden,hide,unhide};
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
  const [top,setTop]=useState(menu.y),[query,setQuery]=useState('');
  const actions=menu.actions.filter(action=>action.label.replace(/\s/g,'').includes(query.trim().replace(/\s/g,'')));
  const canOpenPaste=Boolean(menu.pasteModes&&menu.actions.some(action=>action.label==='붙여넣기'&&!action.disabled));
  const canPaste=canOpenPaste&&actions.some(action=>action.label==='붙여넣기'&&!action.disabled);
  const special=menu.actions.find(action=>action.label==='선택하여 붙여넣기…'&&!action.disabled)?.run;
  function runPaste(mode){onClose();returnFocus();menu.pasteModes(mode);}
  function openSpecial(){onClose();returnFocus();special();}
  useLayoutEffect(()=>{
    const root=element.current,pane=root.querySelector('.lw-header-menu');
    const offset=menu.toolbar?root.firstElementChild.offsetHeight+5:0;
    if(menu.searchable){
      pane.style.height=pane.getBoundingClientRect().height+'px';
      pane.style.maxHeight='calc(100dvh - '+(offset+8)+'px)';
    }
    function position(){
      const height=root.getBoundingClientRect().height;
      const preferred=menu.placement==='above'?menu.y-height-2:menu.y-offset;
      setTop(Math.max(4,Math.min(preferred,popup.innerHeight-height-4)));
    }
    position();
    popup.addEventListener('resize',position);
    return ()=>popup.removeEventListener('resize',position);
  },[menu.x,menu.y,menu.placement,Boolean(menu.toolbar),menu.searchable,popup]);
  useEffect(()=>{
    const closeOutside=event=>{
      if(!element.current?.contains(event.target)&&!event.target.closest?.('.lw-color-popup'))onClose();
    };
    popup.document.addEventListener('pointerdown',closeOutside);
    return ()=>popup.document.removeEventListener('pointerdown',closeOutside);
  },[popup,onClose]);
  const left=Math.max(4,Math.min(menu.x,popup.innerWidth-(menu.toolbar?252:menu.compact?180:204)));
  useLayoutEffect(()=>{
    if(canOpenPaste)element.current?.focus({preventScroll:true});
  },[popup,menu.x,menu.y,canOpenPaste]);
  useLayoutEffect(()=>{
    const root=element.current;
    if(!canPaste||!root)return;
    const route=event=>{
      if(event.isComposing||event.keyCode===229||event.target.closest?.('input:not(.lw-ime-ready):not(.lw-extra-ime-ready),textarea,select,.lw-color-popup,[contenteditable]'))return;
      const letter=/^Key[A-Z]$/.test(event.code)?event.code.slice(3):event.key.toUpperCase();
      const command=event.ctrlKey||event.metaKey;
      if(command&&letter==='V'&&!(event.shiftKey&&event.altKey)){
        if(event.altKey&&!special)return;
        event.preventDefault();event.stopImmediatePropagation();
        if(event.altKey)openSpecial();
        else runPaste(event.shiftKey?'values':'all');
        return;
      }
      if(command||!/^[A-Z]$/.test(letter))return;
      const palette=root.querySelector('.lw-paste-palette');
      const button=palette?.querySelector(letter==='S'?'[data-menu-key="S"]':'[data-paste-key="'+letter+'"]');
      if(button){
        event.preventDefault();event.stopImmediatePropagation();
        if(!event.repeat){button.focus({preventScroll:true});button.click();}
      }else if(!root.contains(event.target)&&event.key.length===1){
        event.preventDefault();event.stopImmediatePropagation();root.focus({preventScroll:true});
      }
    };
    popup.addEventListener('keydown',route,true);
    return ()=>popup.removeEventListener('keydown',route,true);
  },[popup,menu.x,menu.y,canPaste,special,menu.pasteModes,onClose,returnFocus]);
  function keyCommand(event){
    if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return false;
    const search=event.target.matches?.('.lw-menu-search input');
    if((event.ctrlKey||event.metaKey)&&!search){
      const shortcut={x:'Ctrl+X',c:'Ctrl+C',v:'Ctrl+V'}[event.key.toLowerCase()];
      const action=shortcut&&actions.find(action=>!action.disabled&&action.shortcut===shortcut);
      if(!action)return false;
      event.preventDefault();event.stopPropagation();onClose();returnFocus();action.run();
      return true;
    }
    if(search&&!event.altKey||event.ctrlKey||event.metaKey||event.key.length!==1)return false;
    const buttons=[...element.current.querySelectorAll('[data-menu-key]:not(:disabled)')]
      .filter(button=>button.dataset.menuKey===event.key.toUpperCase());
    if(!buttons.length)return false;
    event.preventDefault();event.stopPropagation();
    if(buttons.length===1)buttons[0].click();
    else buttons[(buttons.indexOf(popup.document.activeElement)+1)%buttons.length].focus();
    return true;
  }
  const menuHost=canOpenPaste?(popup.document.querySelector('.lw-workspace')??popup.document.body):popup.document.body;
  return createPortal(<div ref={element} tabIndex={-1} data-workbook-paste-menu={canPaste||undefined}
    className={'lw-worksheet-menu-popup'+(menu.toolbar?' lw-header-popup':'')+(menu.compact?' lw-sheet-tab-popup':'')} style={{left,top}}
    onKeyDown={event=>{
      if(event.key==='Escape'){event.stopPropagation();onClose();returnFocus();return;}
      if(keyCommand(event))return;
      const search=event.target.matches?.('.lw-menu-search input');
      if(search&&event.key==='Enter'){
        const buttons=element.current.querySelectorAll('[role="menuitem"]:not(:disabled)');
        if(buttons.length===1){event.preventDefault();buttons[0].click();}
        return;
      }
      if((search&&!['ArrowDown','ArrowUp'].includes(event.key))||
        (!search&&!['ArrowUp','ArrowDown','Home','End'].includes(event.key)))return;
      if(!search&&!event.target.closest?.('[role="menu"]'))return;
      event.preventDefault();
      event.stopPropagation();
      const buttons=[...element.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
      const index=buttons.indexOf(popup.document.activeElement);
      const next=event.key==='Home'||search&&event.key==='ArrowDown'?0:event.key==='End'||search?buttons.length-1:
        (index+(event.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length;
      buttons[next]?.focus();
    }}>
    {menu.toolbar}
    <div className="lw-header-menu" role="menu" aria-label={menu.label}>
      {menu.searchable&&<div className="lw-menu-search"><input aria-label="메뉴 검색" placeholder="메뉴 검색"
        value={query} onChange={event=>setQuery(event.target.value)}/></div>}
      {!actions.length&&<span className="lw-menu-empty">일치하는 명령이 없습니다.</span>}
      {actions.map(({label,run,disabled,shortcut,divider,icon,description,accessKey,submenu},index)=>canPaste&&label==='붙여넣기'?<PastePalette key={label} leftward={left+430>popup.innerWidth}
        apply={runPaste} openSpecial={special?openSpecial:undefined}/>:canPaste&&label==='선택하여 붙여넣기…'?null:<button key={label}
        type="button" role="menuitem" disabled={disabled} title={description||shortcut} data-divider={divider||undefined}
        data-menu-key={accessKey} aria-label={label} aria-keyshortcuts={accessKey?'Alt+'+accessKey:undefined}
        autoFocus={index===actions.findIndex(action=>!action.disabled)}
        onClick={()=>{onClose();returnFocus();run();}}>
        {menu.toolbar&&<span className="lw-header-menu-icon" aria-hidden="true">{icon}</span>}
        <span>{accessKey&&label.endsWith('…')?label.slice(0,-1):label}{accessKey&&<>(<u>{accessKey}</u>){label.endsWith('…')?'…':''}</>}</span>{submenu&&<span aria-hidden="true">›</span>}{shortcut&&!accessKey&&<kbd>{shortcut}</kbd>}
      </button>)}
    </div>
  </div>,menuHost);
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
