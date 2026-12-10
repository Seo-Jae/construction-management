import {useState} from 'react';
import {FONTS,FONT_SIZES,NUMBER_FORMATS} from '../utils/laborSheetFormatting';

export function cellMenuAt(event,cell){
  if(event.type==='keydown'){
    const rect=cell?.getBoundingClientRect();
    return {x:rect?.left??0,y:rect?.bottom??0};
  }
  return {x:event.clientX,y:event.clientY};
}

export function cellMenuActions({cut,copy,paste,insert,remove,clear,edit,format,note}){
  const commands=[
    ['잘라내기',cut,'Ctrl+X'],
    ['복사',copy,'Ctrl+C'],
    ['붙여넣기',paste,'Ctrl+V'],
    ...(insert||remove?[['행 삽입',insert,null,true],['행 삭제',remove]]:[]),
    ['내용 지우기',clear,'Delete',true],
    ['셀 편집',edit,'F2'],
    ['셀 서식',format,null,true],
    ['셀 메모',note],
  ];
  return commands.map(([label,run,shortcut,divider])=>({label,run,shortcut,divider,disabled:!run}));
}

export default function WorkbookCellFormat({meta,onClose,onSave}){
  const [patch,setPatch]=useState({});
  const fields=[
    ['font','글꼴',FONTS.map(font=>[font,font]),meta.font||'맑은 고딕'],
    ['fontSize','글씨 크기',FONT_SIZES.map(size=>[size,size]),meta.fontSize||11],
    ['numberFormat','표시 형식',NUMBER_FORMATS,meta.numberFormat||''],
    ['align','가로 맞춤',[['','일반'],['left','왼쪽'],['center','가운데'],['right','오른쪽']],meta.align||''],
  ];
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form className="sheet-dialog lw-cell-format-dialog" role="dialog" aria-modal="true" aria-label="셀 서식"
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}
      onSubmit={event=>{event.preventDefault();onSave(patch);}}>
      <h3>셀 서식</h3>
      {fields.map(([key,label,options,current],index)=><label key={key}>{label}
        <select autoFocus={index===0} value={patch[key]??current}
          onChange={event=>setPatch({...patch,[key]:key==='fontSize'?Number(event.target.value):event.target.value})}>
          {options.map(([value,caption])=><option key={value} value={value} style={key==='font'?{fontFamily:value}:undefined}>{caption}</option>)}
        </select>
      </label>)}
      <footer><button type="submit" className="primary">적용</button><button type="button" onClick={onClose}>취소</button></footer>
    </form>
  </div>;
}
