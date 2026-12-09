import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';

const PALETTE=[
  '#ffffff','#e7e6e6','#a5a5a5','#595959','#000000','#002060','#4472c4','#70ad47','#ffc000','#c00000',
  '#f2f2f2','#d9e1f2','#b4c6e7','#8ea9db','#305496','#203864','#d9ead3','#fff2cc','#fce4d6','#f4cccc',
  '#ff0000','#ff7f00','#ffff00','#92d050','#00b050','#00b0f0','#0070c0','#003399','#7030a0','#e83e8c',
];
const validHex=value=>typeof value==='string'&&/^#?[0-9a-f]{6}$/i.test(value);
const rgbHex=values=>'#'+values.map(value=>Number(value).toString(16).padStart(2,'0')).join('');
const hexRgb=value=>[1,3,5].map(index=>parseInt(value.slice(index,index+2),16));

export default function WorkbookColorMenu({label,icon,value,fallback,resetLabel,disabled,onChange}){
  const [last,setLast]=useState(fallback),[panel,setPanel]=useState(null),[custom,setCustom]=useState(false);
  const [hex,setHex]=useState(fallback),[rgb,setRgb]=useState(()=>hexRgb(fallback));
  const trigger=useRef(null),menu=useRef(null);
  const current=validHex(value)?'#'+value.replace(/^#/,''):last;
  const validRgb=rgb.every(channel=>/^\d{1,3}$/.test(String(channel))&&Number(channel)<=255);
  useEffect(()=>{
    if(!panel)return;
    const doc=trigger.current.ownerDocument,win=doc.defaultView;
    function outside(event){
      if(!menu.current?.contains(event.target)&&!trigger.current?.contains(event.target))setPanel(null);
    }
    function close(){setPanel(null);}
    doc.addEventListener('pointerdown',outside,true);
    win.addEventListener('resize',close);
    return()=>{doc.removeEventListener('pointerdown',outside,true);win.removeEventListener('resize',close);};
  },[panel]);
  function apply(color){
    onChange(color);
    if(color)setLast(color);
    setPanel(null);
    trigger.current?.focus({preventScroll:true});
  }
  function open(){
    if(panel){setPanel(null);return;}
    const button=trigger.current,rect=button.getBoundingClientRect(),win=button.ownerDocument.defaultView;
    setCustom(false);
    setHex(current);
    setRgb(hexRgb(current));
    setPanel({left:Math.max(4,Math.min(rect.left,win.innerWidth-280)),top:rect.bottom+4});
  }
  function editHex(text){
    setHex(text);
    if(validHex(text))setRgb(hexRgb('#'+text.replace(/^#/,'')));
  }
  function editRgb(index,text){
    const next=rgb.map((value,i)=>i===index?text:value);
    setRgb(next);
    if(next.every(channel=>/^\d{1,3}$/.test(String(channel))&&Number(channel)<=255))setHex(rgbHex(next));
  }
  return <span className="lw-color-control">
    <button type="button" className="lw-color-apply" title={label+' 적용'} aria-label={label+' 적용'} disabled={disabled} onClick={()=>apply(current)}>
      {icon}<i style={{backgroundColor:current}}/>
    </button>
    <button type="button" ref={trigger} className="lw-color-arrow" aria-label={label+' 선택'} aria-expanded={Boolean(panel)} title={label+' 선택'} disabled={disabled} onClick={open}>▾</button>
    {panel&&createPortal(<div ref={menu} className="lw-color-popup" role="dialog" aria-label={label} style={panel}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();setPanel(null);trigger.current?.focus({preventScroll:true});}}}>
      <header>{custom?'사용자 지정 색':label}</header>
      {custom?<form onSubmit={event=>{event.preventDefault();if(validHex(hex)&&validRgb)apply('#'+hex.replace(/^#/,''));}}>
        <div className="lw-color-previews"><span><i style={{backgroundColor:current}}/>현재 색</span><span><i style={{backgroundColor:validHex(hex)&&validRgb?'#'+hex.replace(/^#/,''):'transparent'}}/>새 색</span></div>
        <div className="lw-color-rgb">{['R','G','B'].map((channel,index)=><label key={channel}>{channel}<input type="number" inputMode="numeric" min="0" max="255" value={rgb[index]} onChange={event=>editRgb(index,event.target.value)}/></label>)}</div>
        <label className="lw-color-hex">HEX<input autoFocus maxLength={7} value={hex} onChange={event=>editHex(event.target.value)}/></label>
        <footer><button type="button" onClick={()=>setCustom(false)}>뒤로</button><button type="submit" disabled={!validHex(hex)||!validRgb}>적용</button></footer>
      </form>:<>
        <div className="lw-color-swatches">{PALETTE.map(color=><button type="button" key={color} aria-label={color} title={color}
          aria-pressed={color.toLowerCase()===current.toLowerCase()} style={{backgroundColor:color}} onClick={()=>apply(color)}/>)}</div>
        <footer>{resetLabel&&<button type="button" onClick={()=>apply('')}>{resetLabel}</button>}
          <button type="button" onClick={()=>setCustom(true)}>사용자 지정…</button></footer>
      </>}
    </div>,trigger.current.ownerDocument.body)}
  </span>;
}
