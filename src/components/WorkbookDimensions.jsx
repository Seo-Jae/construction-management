import PastePalette from './PastePalette';
import {useWorksheetSetting} from './WorkbookViewState';
import {isTextClipboardTarget} from './workbookClipboard';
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

export function isWorksheetMenuKey(event){
  return event.key==='ContextMenu'||event.code==='ContextMenu'||event.shiftKey&&event.key==='F10';
}

export function WorksheetMenu({popup,menu,onClose,returnFocus}){
  const element=useRef(null);
  const [top,setTop]=useState(menu.y),[query,setQuery]=useState('');
  const actions=menu.actions.filter(action=>action.label.replace(/\s/g,'').includes(query.trim().replace(/\s/g,'')));
  const canOpenPaste=Boolean(menu.pasteModes&&menu.actions.some(action=>action.label==='붙여넣기'&&!action.disabled));
  const canPaste=canOpenPaste&&actions.some(action=>action.label==='붙여넣기'&&!action.disabled);
  const special=menu.actions.find(action=>action.label==='선택하여 붙여넣기…'&&!action.disabled)?.run;
  function finish(action){
    onClose();
    returnFocus();
    action?.();
  }
  const runPaste=mode=>finish(()=>menu.pasteModes(mode));
  const openSpecial=()=>finish(special);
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
    function invoke(event,run){
      event.preventDefault();
      event.stopImmediatePropagation();
      if(!event.repeat)run();
    }
    const route=event=>{
      const target=event.target;
      if(!target?.nodeType)return;
      const inside=root.contains(target);
      if(!inside&&target!==popup.document.body&&!target.closest?.('.sheet-scroll,.lw-grid-scroll'))return;
      if(event.isComposing||target.closest?.('.lw-color-popup'))return;
      const search=target.matches?.('.lw-menu-search input');
      const textInput=isTextClipboardTarget(target);
      const physicalLetter=/^Key[A-Z]$/.test(event.code);
      if(event.keyCode===229&&(textInput||!physicalLetter&&!isWorksheetMenuKey(event)))return;
      const letter=physicalLetter?event.code.slice(3):event.key.toUpperCase();
      const command=event.ctrlKey||event.metaKey;
      if(event.key==='Escape'||isWorksheetMenuKey(event)){
        invoke(event,()=>finish());
        return;
      }
      if(canPaste&&!textInput&&command&&letter==='V'&&!(event.shiftKey&&event.altKey)){
        if(!event.altKey||special)invoke(event,event.altKey?openSpecial:()=>runPaste(event.shiftKey?'values':'all'));
        return;
      }
      const shortcut=command&&!event.altKey&&!event.shiftKey?{X:'Ctrl+X',C:'Ctrl+C',V:'Ctrl+V','1':'Ctrl+1'}[letter]:
        !command&&!event.altKey&&!event.shiftKey?event.key==='Backspace'?'Delete':event.key:null;
      const action=!textInput&&shortcut&&actions.find(item=>!item.disabled&&item.shortcut===shortcut);
      if(action){invoke(event,()=>finish(action.run));return;}
      if(!command&&(!textInput||search&&event.altKey)&&/^[A-Z]$/.test(letter)){
        const palette=canPaste&&root.querySelector('.lw-paste-palette');
        const quick=palette&&palette.querySelector(letter==='S'?'[data-menu-key="S"]':'[data-paste-key="'+letter+'"]');
        const buttons=quick?[quick]:[...root.querySelectorAll('[data-menu-key="'+letter+'"]:not(:disabled)')];
        if(buttons.length){
          invoke(event,()=>{
            const active=buttons.indexOf(popup.document.activeElement);
            const button=buttons[(active+1)%buttons.length];
            button.focus({preventScroll:true});
            if(buttons.length===1)button.click();
          });
          return;
        }
      }
      if(command||event.altKey||textInput&&!search)return;
      const arrow=['ArrowDown','ArrowUp'].includes(event.key);
      const navigation=arrow||!search&&['Home','End'].includes(event.key);
      if(navigation||search&&event.key==='Enter'){
        const buttons=[...root.querySelectorAll('[role="menuitem"]:not(:disabled)')];
        if(!navigation){
          if(buttons.length===1)invoke(event,()=>buttons[0].click());
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const index=buttons.indexOf(popup.document.activeElement);
        const backward=event.key==='ArrowUp';
        const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
          index<0?(backward?buttons.length-1:0):(index+(backward?-1:1)+buttons.length)%buttons.length;
        buttons[next]?.focus();
      }else if(!inside&&!textInput&&(physicalLetter||event.key.length===1)){
        invoke(event,()=>root.focus({preventScroll:true}));
      }
    };
    popup.addEventListener('keydown',route,true);
    return ()=>popup.removeEventListener('keydown',route,true);
  });
  const menuHost=canOpenPaste?(popup.document.querySelector('.lw-workspace')??popup.document.body):popup.document.body;
  return createPortal(<div ref={element} tabIndex={-1} data-workbook-paste-menu={canPaste||undefined}
    className={'lw-worksheet-menu-popup'+(menu.toolbar?' lw-header-popup':'')+(menu.compact?' lw-sheet-tab-popup':'')} style={{left,top}}>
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
        onClick={()=>finish(run)}>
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
