import {useEffect,useRef,useState} from 'react';

export default function WorkbookFormulaBar({address,hidden,inputRef,disabled,editing,value,placeholder,onChange,onCommit,onCancel,onJump,onF2}){
  const [draft,setDraft]=useState(null),[expanded,setExpanded]=useState(false);
  const name=useRef(null),fallback=useRef(null);
  const field=inputRef||fallback;
  const bar=useRef(null);
  useEffect(()=>{
    const root=bar.current?.closest('.lw-page-sheet,.sheet-app');
    if(!root)return;
    const expand=event=>{
      if((!event.ctrlKey&&!event.metaKey)||!event.shiftKey||event.altKey||event.isComposing||
        event.code!=='KeyU'||bar.current.hidden||event.target.closest?.('[aria-modal="true"]'))return;
      event.preventDefault();
      event.stopPropagation();
      if(!event.repeat)setExpanded(open=>!open);
    };
    root.addEventListener('keydown',expand,true);
    return ()=>root.removeEventListener('keydown',expand,true);
  },[]);
  const selectName=()=>{name.current.focus();name.current.select();};
  return <div ref={bar} className="sheet-formula lw-formula-bar" hidden={hidden}>
    <div className="lw-formula-name">
      <input ref={name} aria-label="셀 주소" value={draft??address} disabled={!onJump}
        onFocus={event=>event.target.select()} onChange={event=>setDraft(event.target.value)}
        onBlur={()=>setDraft(null)} onKeyDown={event=>{
          if(event.key==='Escape'){event.currentTarget.blur();return;}
          if(event.key!=='Enter')return;
          event.preventDefault();
          if(onJump?.((draft??address).trim())!==false)setDraft(null);
        }}/>
      <button type="button" aria-label="셀 주소 선택" disabled={!onJump} tabIndex={-1} onClick={selectName}><span aria-hidden="true">▾</span></button>
    </div>
    <div className="lw-formula-commands" role="group" aria-label="수식 명령">
      <button type="button" aria-label="입력 취소" disabled={!editing} onMouseDown={event=>event.preventDefault()} onClick={onCancel}><span aria-hidden="true">×</span></button>
      <button type="button" aria-label="입력 확인" disabled={!editing} onMouseDown={event=>event.preventDefault()} onClick={onCommit}><span aria-hidden="true">✓</span></button>
      <button type="button" className="lw-formula-fx" aria-label="수식 입력줄로 이동" onClick={()=>field.current.focus()}>ƒx</button>
    </div>
    <div className="lw-formula-entry" data-expanded={expanded}>
      <textarea ref={field} className="sheet-value" aria-label="수식 입력줄" rows={expanded?3:1} readOnly={disabled}
        placeholder={placeholder} value={value} onChange={event=>onChange(event.target.value)} onBlur={onCommit}
        onKeyDown={event=>{
          if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
          if(event.key==='Enter'&&!event.altKey){event.preventDefault();onCommit();}
          if(event.key==='Escape'&&editing){event.preventDefault();onCancel();}
          if(event.key==='F2'&&!disabled&&onF2){
            event.preventDefault();event.stopPropagation();
            if(!event.repeat)onF2();
          }
        }}/>
      <button type="button" aria-expanded={expanded} aria-label={expanded?'수식 입력줄 접기':'수식 입력줄 펼치기'}
        onMouseDown={event=>event.preventDefault()} onClick={()=>setExpanded(open=>!open)}>
        <span aria-hidden="true">{expanded?'▴':'▾'}</span>
      </button>
    </div>
  </div>;
}
