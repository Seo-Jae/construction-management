import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';

import {THEME_COLORS,TINT_COLORS,STANDARD_COLORS} from './workbookColors';

const recentByDocument=new WeakMap();
const openByDocument=new WeakMap();
function highContrast(color,againstBlack){
  const channels=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16)/255);
  const luminance=channels.reduce((sum,value,index)=>sum+[0.2126,0.7152,0.0722][index]*
    (value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4),0);
  return againstBlack?(luminance+0.05)/0.05>=4.5:1.05/(luminance+0.05)>=4.5;
}
export function ColorSwatches({colors,value,onChange,className=''}) {
  return <div className={'lw-color-swatches '+className}>{colors.map((color,index)=><button type="button"
    key={index} aria-label={color.toUpperCase()} title={color.toUpperCase()}
    aria-pressed={color.toLowerCase()===value?.toLowerCase()} style={{backgroundColor:color}}
    onClick={()=>onChange(color)}/>)}</div>;
}
const validHex=value=>typeof value==='string'&&/^#?[0-9a-f]{6}$/i.test(value);
const rgbHex=values=>'#'+values.map(value=>Number(value).toString(16).padStart(2,'0')).join('');
const hexRgb=value=>[1,3,5].map(index=>parseInt(value.slice(index,index+2),16));

export default function WorkbookColorMenu({label,icon,value,fallback,resetLabel,disabled,onChange,compact=false,accessKey,launch,onDismiss}){
  const [last,setLast]=useState(fallback),[panel,setPanel]=useState(launch?.position??null),[custom,setCustom]=useState(false);
  const [contrastOnly,setContrastOnly]=useState(false);
  const [hex,setHex]=useState(fallback),[rgb,setRgb]=useState(()=>hexRgb(fallback));
  const trigger=useRef(null),menu=useRef(null);
  const ownerDocument=launch?.document||trigger.current?.ownerDocument;
  const recent=ownerDocument?recentByDocument.get(ownerDocument)??[]:[];
  const current=validHex(value)?'#'+value.replace(/^#/,''):last;
  const validRgb=rgb.every(channel=>/^\d{1,3}$/.test(String(channel))&&Number(channel)<=255);
  useLayoutEffect(()=>{
    if(!panel)return;
    const doc=trigger.current.ownerDocument;
    openByDocument.get(doc)?.();
    const close=()=>{setPanel(null);onDismiss?.();};
    openByDocument.set(doc,close);
    if(launch){
      const active=menu.current?.querySelector('.lw-color-swatches button[aria-pressed=true]')||
        menu.current?.querySelector('.lw-color-swatches button');
      active?.focus({preventScroll:true});
    }
    return()=>{if(openByDocument.get(doc)===close)openByDocument.delete(doc);};
  },[Boolean(panel),launch,onDismiss]);

  function close(restoreFocus=false){
    setPanel(null);
    onDismiss?.();
    if(restoreFocus)(launch?.focus||trigger.current)?.focus({preventScroll:true});
  }

  useEffect(()=>{
    if(!panel)return;
    const doc=trigger.current.ownerDocument,win=doc.defaultView;
    function outside(event){
      if(!menu.current?.contains(event.target)&&!trigger.current?.contains(event.target))close();
    }
    function onResize(){close();}
    function keys(event){
      if(!menu.current||!menu.current.contains(event.target)&&event.target!==trigger.current)return;
      const letter=event.code==='KeyN'?'n':event.code==='KeyM'?'m':event.key.toLowerCase();
      const canUseMenuKey=!custom&&!event.ctrlKey&&!event.metaKey&&
        !event.target.matches?.('textarea,input:not([type=checkbox]),[contenteditable="true"]');
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();close(true);
      }else if(canUseMenuKey&&(letter==='m'||letter==='n'&&resetLabel)){
        event.preventDefault();event.stopPropagation();
        if(letter==='m')setCustom(true);
        else apply('');
      }else if(!custom&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
        const swatches=[...menu.current.querySelectorAll('.lw-color-swatches button')];
        const index=swatches.indexOf(event.target);
        if(index<0)return;
        event.preventDefault();event.stopPropagation();
        const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-10,ArrowDown:10}[event.key];
        swatches[Math.max(0,Math.min(swatches.length-1,index+offset))]?.focus({preventScroll:true});
      }
    }
    doc.addEventListener('pointerdown',outside,true);
    doc.addEventListener('keydown',keys,true);
    win.addEventListener('resize',onResize);
    return()=>{doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',keys,true);win.removeEventListener('resize',onResize);};
  },[panel,custom,resetLabel,onChange,launch,onDismiss]);
  function apply(color){
    onChange(color);
    if(color){
      setLast(color);
      const doc=trigger.current.ownerDocument;
      recentByDocument.set(doc,[color,...(recentByDocument.get(doc)??[]).filter(item=>item!==color)].slice(0,10));
    }
    close(true);
  }
  function open(){
    if(panel){close();return;}
    const button=trigger.current,rect=button.getBoundingClientRect(),win=button.ownerDocument.defaultView;
    setCustom(false);
    setHex(current);
    setRgb(hexRgb(current));
    const height=323,width=223;
    setPanel({left:Math.max(4,Math.min(rect.left,win.innerWidth-width-4)),
      top:Math.max(4,rect.bottom+height>win.innerHeight&&rect.top>=height?rect.top-height-3:rect.bottom+3)});
  }
  const palette=colors=>contrastOnly?colors.filter(color=>highContrast(color,resetLabel==='채우기 없음')):colors;
  function editHex(text){
    setHex(text);
    if(validHex(text))setRgb(hexRgb('#'+text.replace(/^#/,'')));
  }
  function editRgb(index,text){
    const next=rgb.map((value,i)=>i===index?text:value);
    setRgb(next);
    if(next.every(channel=>/^\d{1,3}$/.test(String(channel))&&Number(channel)<=255))setHex(rgbHex(next));
  }
  return <span className={"lw-color-control"+(compact?" lw-color-compact":"")} style={launch?{display:'none'}:undefined}>
    {!compact&&<button type="button" className="lw-color-apply" title={label+' 적용'} aria-label={label+' 적용'} disabled={disabled} onClick={()=>apply(current)}>
      {icon}<i style={{backgroundColor:current}}/>
    </button>}
    <button type="button" ref={trigger} className="lw-color-arrow" aria-label={label+' 선택'} aria-expanded={Boolean(panel)} title={label+' 선택'+(accessKey?' (Alt+'+accessKey+')':'')} aria-keyshortcuts={accessKey?'Alt+'+accessKey:undefined} disabled={disabled} onClick={open}>{compact?<><i style={{background:value||'#fff'}}/>{value||resetLabel||label} ▾</>:'▾'}</button>
    {panel&&createPortal(<div ref={menu} className="lw-color-popup" data-workbook-shortcut={launch&&accessKey?true:undefined} role="dialog" aria-label={label} style={{...panel,maxHeight:'calc(100vh - '+(panel.top+4)+'px)'}}>
      {custom&&<header>사용자 지정 색</header>}
      {custom?<form onSubmit={event=>{event.preventDefault();event.stopPropagation();if(validHex(hex)&&validRgb)apply('#'+hex.replace(/^#/,''));}}>
        <div className="lw-color-previews"><span><i style={{backgroundColor:current}}/>현재 색</span><span><i style={{backgroundColor:validHex(hex)&&validRgb?'#'+hex.replace(/^#/,''):'transparent'}}/>새 색</span></div>
        <div className="lw-color-rgb">{['R','G','B'].map((channel,index)=><label key={channel}>{channel}<input type="number" inputMode="numeric" min="0" max="255" value={rgb[index]} onChange={event=>editRgb(index,event.target.value)}/></label>)}</div>
        <label className="lw-color-hex">HEX<input autoFocus maxLength={7} value={hex} onChange={event=>editHex(event.target.value)}/></label>
        <footer><button type="button" onClick={()=>setCustom(false)}>뒤로</button><button type="submit" disabled={!validHex(hex)||!validRgb}>적용</button></footer>
      </form>:<>
        <label className="lw-palette-contrast"><input type="checkbox" checked={contrastOnly}
          onChange={event=>setContrastOnly(event.target.checked)}/>고대비 전용</label>
        <section aria-label="테마 색">
          <h4>테마 색</h4>
          <ColorSwatches colors={palette(THEME_COLORS)} value={value} onChange={apply}/>
          <ColorSwatches className="lw-theme-tints" colors={palette(TINT_COLORS)} value={value} onChange={apply}/>
        </section>
        <section aria-label="표준 색">
          <h4>표준 색</h4>
          <ColorSwatches colors={palette(STANDARD_COLORS)} value={value} onChange={apply}/>
        </section>
        {recent.length>0&&<section aria-label="최근에 사용한 색">
          <h4>최근에 사용한 색</h4>
          <ColorSwatches colors={palette(recent)} value={value} onChange={apply}/>
        </section>}
        <div className="lw-palette-actions">{resetLabel&&<button type="button" onClick={()=>apply('')}><i/> {resetLabel}(<u>N</u>)</button>}
          <button type="button" aria-label="다른 색…" onClick={()=>setCustom(true)}><i className="lw-color-spectrum"/> 다른 색(<u>M</u>)…</button></div>
      </>}
    </div>,(launch?.focus||trigger.current)?.closest('dialog[open]')||ownerDocument.body)}
  </span>;
}
