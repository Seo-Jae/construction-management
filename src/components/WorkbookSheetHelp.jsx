import {useEffect,useRef,useState} from 'react';

export default function WorkbookSheetHelp({text}){
  const [open,setOpen]=useState(false);
  const root=useRef(null),trigger=useRef(null);
  useEffect(()=>{
    if(!open)return;
    const doc=root.current.ownerDocument;
    const outside=event=>{if(!root.current?.contains(event.target))setOpen(false);};
    const escape=event=>{if(event.key==='Escape'){setOpen(false);trigger.current?.focus();}};
    doc.addEventListener('pointerdown',outside);
    doc.addEventListener('keydown',escape);
    return()=>{doc.removeEventListener('pointerdown',outside);doc.removeEventListener('keydown',escape);};
  },[open]);
  return <div className="lw-sheet-help" ref={root}>
    <button ref={trigger} type="button" aria-label="집계 도움말" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>!</button>
    {open&&<div className="lw-sheet-help-card" role="note">{text}</div>}
  </div>;
}
