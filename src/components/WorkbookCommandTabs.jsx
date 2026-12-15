import {useState} from 'react';
import WorkbookCommandIcon from './WorkbookCommandIcon';
import {formulaReferences,splitReference,referencesWorksheetCell} from '../utils/workbookExpression';

export const FUNCTION_GROUPS={
  math:[['SUM','범위'],['ABS','수'],['ROUND','수, 자릿수']],
  stats:[['AVERAGE','범위'],['MIN','범위'],['MAX','범위'],['COUNT','범위']],
  logic:[['IF','조건, 참일 때, 거짓일 때']],
};

function Command({label,icon,action,pressed}){
  return <button type="button" className="lw-tab-command" aria-label={label} title={label} disabled={!action}
    aria-pressed={pressed} onClick={action}><WorkbookCommandIcon kind={icon}/><span>{label}</span></button>;
}

export function commandTabGroups({tab,group,commands,onFind,onSort,onAutoSum,onFormula,onDimensions,onNormalZoom,onFit,canSelect,
  gridlines,onGridlines,formulaBar,onFormulaBar,freeze,onFreeze,pageLayout,onNewWindow}){
  const {formula={},data={},review={},view={}}=commands||{};
  const tools=(caption,items)=>group(caption,<div className="lw-tab-command-list">
    {items.map(([label,icon,action,pressed])=><Command key={label} label={label} icon={icon} action={action} pressed={pressed}/>)}
  </div>,'lw-command-group');
  const toggle=(label,value,action)=>action&&<label><input type="checkbox" checked={Boolean(value)} onChange={action}/>{label}</label>;
  if(tab==='수식')return <>
    {tools('함수 라이브러리',[
      ['함수 삽입','formula',formula.insert],['자동 합계','sum',onAutoSum],
      ['수학','math',formula.math],['통계','stats',formula.stats],['논리','logic',formula.logic],
    ])}
    {tools('수식 분석',[
      ['참조되는 셀 추적','links',formula.precedents],['참조하는 셀 추적','links',formula.dependents],
      ['수식 표시','formula',formula.toggle,formula.shown],['오류 검사','audit',formula.audit],['수식 입력줄','formula',onFormula],
    ])}
    {formula.recalculate&&tools('계산',[['지금 계산','recalc',formula.recalculate]])}
  </>;
  if(tab==='데이터')return <>
    {tools('정렬 및 필터',[
      ['찾기','search',onFind],['오름차순','asc',onSort&&canSelect&&(()=>onSort('asc'))],['내림차순','desc',onSort&&canSelect&&(()=>onSort('desc'))],
      ['필터','filter',data.filter],['필터 지우기','reset',data.clearFilter],['원래 순서','reset',onSort&&(()=>onSort('reset'))],
    ])}
    {data.duplicates&&tools('데이터 도구',[['중복값 확인','audit',data.duplicates]])}
    {(data.expand||data.collapse)&&tools('개요',[['그룹 펼치기','group',data.expand],['그룹 접기','ungroup',data.collapse]])}
  </>;
  if(tab==='검토')return <>
    {review.statistics&&tools('통합 문서 검사',[['시트 통계','stats',review.statistics],['수식 오류 확인','audit',formula.audit]])}
    {tools('메모',[
      [review.addLabel||'새 메모','note',review.add],['메모 삭제','eraseNote',review.remove],
      ['이전 메모','previous',review.previous],['다음 메모','next',review.next],['메모 모두 보기','notes',review.list],
    ])}
  </>;
  if(tab==='보기')return <>
    {view.setMode&&tools('통합 문서 보기',[
      ['기본','normal',()=>view.setMode('normal'),view.mode==='normal'],
      ['페이지 나누기 미리 보기','breaks',()=>view.setMode('breaks'),view.mode==='breaks'],
      ['페이지 레이아웃','page',()=>view.setMode('page'),view.mode==='page'],
    ])}
    {(onGridlines||onFormulaBar||pageLayout)&&group('표시',<div className="lw-command-options">
      {toggle('눈금선',gridlines,onGridlines)}
      {toggle('수식 입력줄',formulaBar,onFormulaBar)}
      {toggle('머리글',pageLayout?.settings.headings,pageLayout&&(()=>pageLayout.update('headings',!pageLayout.settings.headings)))}
    </div>,'lw-command-group')}
    {tools('확대/축소',[
      ['확대/축소','zoom',view.zoom],['100%','page',onNormalZoom],['화면 너비에 맞춤','fit',onFit],['선택 영역 확대/축소','fit',view.fitSelection],
    ])}
    {(onNewWindow||onFreeze)&&tools('창',[
      ...(onNewWindow?[['새 창','page',onNewWindow]]:[]),
      ...(onFreeze?[['틀 고정','freeze',onFreeze,freeze]]:[]),
    ])}
  </>;
  return null;
}

export function formulaTrace({expression,address,formulas,getAddress,jump,direction}){
  if(direction==='precedents')return formulaReferences(expression).map(({from,to})=>{
    const reference=splitReference(from);
    return {label:to?from+':'+to:from,action:!reference.sheet&&getAddress(reference.address)?()=>jump(reference.address):null};
  });
  if(!address)return [];
  return formulas.filter(item=>formulaReferences(item.value).some(reference=>referencesWorksheetCell(reference,address)))
    .slice(0,200).map(item=>({label:item.address,value:item.value,
      action:getAddress(item.address)?()=>jump(item.address):null}));
}

export function fitWorksheetSelection(viewport,width,height,min=30){
  if(!width||!height)return 100;
  return Math.max(min,Math.min(150,Math.floor(Math.min(viewport.clientWidth/width,viewport.clientHeight/height)*100)));
}

export function duplicateItems(values){
  const counts=new Map();
  for(const value of values){
    const text=String(value??'').trim();
    if(text)counts.set(text,(counts.get(text)||0)+1);
  }
  return [...counts].filter(([,count])=>count>1).slice(0,200).map(([label,count])=>({label,value:count+'개'}));
}

export function WorksheetValueFilter({label,values,checked,caption=value=>value||'(빈 셀)',onApply,onClose}){
  const [search,setSearch]=useState(''),[selected,setSelected]=useState(()=>new Set(checked??values));
  const displayed=values.filter(value=>String(caption(value)).toLowerCase().includes(search.trim().toLowerCase()));
  function toggle(items,include){
    setSelected(current=>{
      const next=new Set(current);
      items.forEach(value=>{if(include)next.add(value);else next.delete(value);});
      return next;
    });
  }
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="sheet-dialog lw-command-dialog lw-command-list-dialog" role="dialog" aria-modal="true" aria-label={label+' 필터'}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}>
      <h3>{label} 필터</h3>
      <input autoFocus aria-label="필터 값 검색" placeholder="값 검색" value={search} onChange={event=>setSearch(event.target.value)}/>
      <div className="lw-team-filter-values">
        <label><input type="checkbox" checked={displayed.length>0&&displayed.every(value=>selected.has(value))}
          onChange={event=>toggle(displayed,event.target.checked)}/>모두 선택</label>
        {displayed.map(value=><label key={value}><input type="checkbox" checked={selected.has(value)}
          onChange={event=>toggle([value],event.target.checked)}/>{caption(value)}</label>)}
      </div>
      <footer><button type="button" className="primary" onClick={()=>onApply(selected.size===values.length?null:[...selected])}>적용</button>
        <button type="button" onClick={()=>onApply(null)}>필터 해제</button><button type="button" onClick={onClose}>취소</button></footer>
    </section>
  </div>;
}

export function SelectionsDialog({title,summary,items=[],onClose}){
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="sheet-dialog lw-command-dialog lw-command-list-dialog" role="dialog" aria-modal="true" aria-label={title}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}>
      <h3>{title}</h3>
      {summary&&<p>{summary}</p>}
      {!!items.length&&<ul>{items.map(({label,value,action},index)=><li key={index}>
        {action?<button type="button" onClick={()=>{onClose();action();}}>{label}</button>:<strong>{label}</strong>}
        {value!=null&&<span>{value}</span>}
      </li>)}</ul>}
      <button autoFocus type="button" onClick={onClose}>닫기</button>
    </section>
  </div>;
}

export function ZoomDialog({current,min,onApply,onClose}){
  const [zoom,setZoom]=useState(current);
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form className="sheet-dialog lw-command-dialog" role="dialog" aria-modal="true" aria-label="확대/축소"
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}
      onSubmit={event=>{event.preventDefault();onApply(Number(zoom));onClose();}}>
      <h3>확대/축소</h3>
      <label>배율 (%) <input autoFocus type="number" min={min} max={150} required value={zoom} onChange={event=>setZoom(event.target.value)}/></label>
      <footer><button type="submit" className="primary">적용</button><button type="button" onClick={onClose}>취소</button></footer>
    </form>
  </div>;
}
