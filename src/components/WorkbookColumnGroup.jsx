const stopWorksheetKey=event=>event.stopPropagation();

export function WorkbookOutlineLevels({label,collapsed,onChange,disabled}){
  return <div className="lw-outline-levels" role="group" aria-label={label+' 그룹 단계'}>
    <button type="button" className="lw-outline-button" aria-label={'1단계: '+label+' 접기'} aria-pressed={collapsed}
      disabled={disabled} onKeyDown={stopWorksheetKey} onClick={()=>onChange(true)}>1</button>
    <button type="button" className="lw-outline-button" aria-label={'2단계: '+label+' 펼치기'} aria-pressed={!collapsed}
      disabled={disabled} onKeyDown={stopWorksheetKey} onClick={()=>onChange(false)}>2</button>
  </div>;
}

export function WorkbookOutlineToggle({label,collapsed,onChange,disabled}){
  return <button type="button" className="lw-outline-button" aria-label={label+(collapsed?' 펼치기':' 접기')}
    aria-expanded={!collapsed} disabled={disabled} onKeyDown={stopWorksheetKey}
    onClick={event=>{event.stopPropagation();onChange(!collapsed);}}>{collapsed?'+':'−'}</button>;
}

export default function WorkbookColumnGroup({range='A~F',collapsed,onChange,disabled,gutterWidth,groupWidth,children}){
  return <div className="lw-outline" role="group" aria-label={range+' 열 그룹'}>
    <WorkbookOutlineLevels label={range+'열'} collapsed={collapsed} onChange={onChange} disabled={disabled}/>
    <div className="lw-outline-marker" style={{'--outline-gutter':gutterWidth+'px','--outline-width':groupWidth+'px'}}>
      {!collapsed&&<span className="lw-outline-bracket" aria-hidden="true"/>}
      <WorkbookOutlineToggle label={range+'열'} collapsed={collapsed} onChange={onChange} disabled={disabled}/>
    </div>
    {children}
  </div>;
}
