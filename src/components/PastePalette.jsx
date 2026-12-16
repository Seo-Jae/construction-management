import {useState} from 'react';

export const pasteGroups=[
  ['붙여넣기',[['all','붙여넣기','▤'],['formulas','수식','ƒx'],['formulaNumbers','수식 및 숫자 서식','ƒ%'],['transpose','행/열 바꿈','⇄']]],
  ['값 붙여넣기',[['values','값','123'],['numbers','값 및 숫자 서식','%']]],
  ['기타 붙여넣기 옵션',[['formats','서식만','▨'],['link','연결하여 붙여넣기','↗']]],
];
export const pasteKeys={all:'A',formulas:'F',values:'V',numbers:'U',formats:'T',link:'L',transpose:'E',formulaNumbers:'R'};
export default function PastePalette({apply,leftward}){
  const [open,setOpen]=useState(false),[offset,setOffset]=useState(0);
  function expand(event){
    const row=event.currentTarget.parentElement;
    setOffset(Math.min(0,row.ownerDocument.defaultView.innerHeight-row.getBoundingClientRect().top-175));
    setOpen(true);
  }
  const icons=items=>items.map(([mode,label,glyph])=><button key={mode} type="button" role="menuitem" data-workbook-paste-trigger data-paste-key={pasteKeys[mode]} title={label+" ("+pasteKeys[mode]+")"} aria-label={label} onClick={()=>apply(mode)}><b aria-hidden="true">{glyph}</b></button>);
  return <div className="lw-paste-palette" onMouseLeave={()=>setOpen(false)}>
    <small>붙여넣기 옵션</small><div className="lw-paste-icons">{icons(pasteGroups.flatMap(g=>g[1]))}</div>
    <button type="button" role="menuitem" data-menu-key="S" aria-haspopup="menu" aria-expanded={open} onMouseEnter={expand} onClick={expand}>선택하여 붙여넣기(S)…　▸</button>
    {open&&<div className="lw-paste-flyout" data-left={leftward||undefined} style={{top:offset}} role="menu">{pasteGroups.map(([label,items])=><section key={label}><small>{label}</small><div className="lw-paste-icons">{icons(items)}</div></section>)}</div>}
  </div>;
}
