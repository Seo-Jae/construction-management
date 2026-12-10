export default function WorkbookColumnGroup({collapsed,onChange,disabled,gutterWidth,groupWidth,children}){
  return <div className="lw-outline" role="group" aria-label="A~F 열 그룹">
    <div className="lw-outline-levels">
      <button type="button" aria-label="1단계: A~F열 접기" aria-pressed={collapsed} disabled={disabled} onClick={()=>onChange(true)}>1</button>
      <button type="button" aria-label="2단계: A~F열 펼치기" aria-pressed={!collapsed} disabled={disabled} onClick={()=>onChange(false)}>2</button>
    </div>
    <div className="lw-outline-marker" style={{'--outline-gutter':gutterWidth+'px','--outline-width':groupWidth+'px'}}>
      {!collapsed&&<span className="lw-outline-bracket" aria-hidden="true"/>}
      <button type="button" aria-label={collapsed?'A~F열 펼치기':'A~F열 접기'} aria-expanded={!collapsed}
        disabled={disabled} onClick={()=>onChange(!collapsed)}>{collapsed?'+':'−'}</button>
    </div>
    {children}
  </div>;
}
