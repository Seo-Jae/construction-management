import {useState} from 'react';

const all=['all','붙여넣기','▤','P'];
const values=['values','값','123','V'];
const formulas=['formulas','수식','ƒx','F'];
const transpose=['transpose','행/열 바꿈','⇄','T'];
const formats=['formats','서식만','▨','R'];
const link=['link','연결하여 붙여넣기','↗','N'];
const quick=[all,values,formulas,transpose,formats,link];

export const pasteGroups=[
  ['붙여넣기',[all,formulas,['formulaNumbers','수식 및 숫자 서식','ƒ%','O'],['sourceTheme','원본 서식 유지','▧','K'],
    ['noBorders','테두리만 제외','▢','B'],['withWidths','원본 열 너비 유지','↔','W'],transpose]],
  ['값 붙여넣기',[values,['numbers','값 및 숫자 서식','%','A'],['valuesFormats','값 및 원본 서식','123▨','E']]],
  ['기타 붙여넣기 옵션',[formats,link]],
];

export const pasteSpecialChoices=[
  ['all','모두','A'],['formulas','수식','F'],['values','값','V'],['formats','서식','T'],['notes','메모','C'],
  ['validation','유효성 검사','N',true],['sourceTheme','원본 테마 사용','H'],['noBorders','테두리만 제외','X'],
  ['widths','열 너비','W'],['formulaNumbers','수식 및 숫자 서식','R'],['numbers','값 및 숫자 서식','U'],
  ['conditionalMerge','조건부 서식 모두 병합','G',true],
];

export const pasteOperations=[
  ['none','없음','O'],['add','더하기','D'],['subtract','빼기','S'],['multiply','곱하기','M'],['divide','나누기','I'],
];

export function pasteLabel(option){
  const mode=option?.mode??option;
  return pasteGroups.flatMap(group=>group[1]).find(item=>item[0]===mode)?.[1]??
    pasteSpecialChoices.find(item=>item[0]===mode)?.[1]??'붙여넣기';
}

export default function PastePalette({apply,openSpecial,leftward}){
  const [open,setOpen]=useState(false),[offset,setOffset]=useState(0);
  function expand(event){
    const panel=event.currentTarget.parentElement;
    setOffset(Math.min(0,panel.ownerDocument.defaultView.innerHeight-panel.getBoundingClientRect().top-204));
    setOpen(true);
  }
  const icons=items=>items.map(([mode,label,glyph,key])=><button key={mode} type="button" role="menuitem"
    data-workbook-paste-trigger data-paste-key={key} title={label+' ('+key+')'} aria-label={label} aria-keyshortcuts={key}
    onClick={()=>apply(mode)}><b aria-hidden="true">{glyph}</b></button>);
  return <div className="lw-paste-palette" onMouseLeave={()=>setOpen(false)}>
    <small>붙여넣기 옵션</small>
    <div className="lw-paste-icons">{icons(quick)}</div>
    {openSpecial&&<button type="button" role="menuitem" data-menu-key="S" aria-haspopup="menu" aria-expanded={open}
      onMouseEnter={expand} onClick={event=>{if(open&&event.detail===0)openSpecial();else expand(event);}}>선택하여 붙여넣기(S)…　▸</button>}
    {open&&<div className="lw-paste-flyout" data-left={leftward||undefined} style={{top:offset}} role="menu" aria-label="붙여넣기 종류">
      {pasteGroups.map(([label,items])=><section key={label}><small>{label}</small><div className="lw-paste-icons">{icons(items)}</div></section>)}
      <button type="button" role="menuitem" onClick={openSpecial}>선택하여 붙여넣기(S)…</button>
    </div>}
  </div>;
}
