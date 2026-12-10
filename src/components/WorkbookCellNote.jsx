import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';

export function useWorkbookCellNotes({popup,viewport,onApply,onDocumentSave}){
  const [editor,setEditor]=useState(null),[preview,setPreview]=useState(null);
  const [visibilityOverrides,setVisibilityOverrides]=useState({});
  const generation=useRef(0),saveDocument=useRef(onDocumentSave);
  useLayoutEffect(()=>{saveDocument.current=onDocumentSave;},[onDocumentSave]);

  useEffect(()=>{
    const grid=viewport.current;
    if(!grid)return;
    let timer;
    const clear=()=>{popup.clearTimeout(timer);setPreview(null);};
    const noteCell=target=>target?.closest?.('td[data-note-text]');
    const enter=event=>{
      const cell=noteCell(event.target);
      if(!cell||cell.dataset.noteVisible||cell===noteCell(event.relatedTarget)||editor||event.buttons)return;
      popup.clearTimeout(timer);
      timer=popup.setTimeout(()=>{
        if(cell.isConnected)setPreview({address:cell.dataset.noteAddress,text:cell.dataset.noteText});
      },150);
    };
    const leave=event=>{
      const cell=noteCell(event.target);
      if(cell&&cell!==noteCell(event.relatedTarget))clear();
    };
    grid.addEventListener('pointerover',enter);
    grid.addEventListener('pointerout',leave);
    grid.addEventListener('pointerdown',clear);
    return ()=>{
      popup.clearTimeout(timer);
      grid.removeEventListener('pointerover',enter);
      grid.removeEventListener('pointerout',leave);
      grid.removeEventListener('pointerdown',clear);
    };
  },[popup,viewport,editor]);

  function open(note){
    if(!note?.address||(!note.editable&&!note.text))return;
    setPreview(null);
    setEditor({...note,generation:++generation.current});
  }
  function close(editorNote,draft,apply){
    if(apply&&editorNote.editable){
      const text=draft.trim()?draft:'';
      if(text!==editorNote.text)onApply(editorNote.target,text);
    }
    setEditor(null);
  }
  const overlay=editor?
    <WorkbookNoteCard key={editor.generation} popup={popup} viewport={viewport} note={editor} opened
      onClose={(draft,apply)=>close(editor,draft,apply)} onDocumentSave={saveDocument}/>:
    preview&&<WorkbookNoteCard key={preview.address} popup={popup} viewport={viewport} note={preview}/>;
  function isVisible(address,stored){
    return visibilityOverrides[address]??Boolean(stored);
  }
  function contextMenu(note){
    if(!note)return {};
    const {address,text,target,editable,visible}=note;
    return {
      note:editable||text?()=>open(note):null,
      ...(text?{
        noteLabel:editable?'메모 편집':'메모 보기',
        noteRemove:editable?()=>{onApply(target,'');setPreview(null);}:null,
        noteToggle:()=>{
          setPreview(null);
          const next=!isVisible(address,visible);
          if(editable)onApply(target,text,next);
          else setVisibilityOverrides(current=>({...current,[address]:next}));
        },
      }:{}),
    };
  }
  function pinned(address,text){
    if(!text||editor?.address===address)return null;
    return <WorkbookNoteCard popup={popup} viewport={viewport} note={{address,text}} pinned/>;
  }
  return {open,contextMenu,pinned,isVisible,close:()=>{setEditor(null);setPreview(null);},editing:Boolean(editor),overlay};
}

function WorkbookNoteCard({popup,viewport,note,opened=false,pinned=false,onClose,onDocumentSave}){
  const [draft,setDraft]=useState(note.text),[position,setPosition]=useState(null);
  const card=useRef(null),textarea=useRef(null),focused=useRef(false),settled=useRef(false);
  const editable=opened&&note.editable;

  useEffect(()=>{
    const grid=viewport.current;
    if(!grid||!card.current)return;
    let frame=0;
    const place=()=>{
      const anchor=grid.querySelector(`td[data-note-address="${note.address}"]`);
      const rect=anchor?.getBoundingClientRect(),bounds=grid.getBoundingClientRect();
      if(!rect||!rect.width||rect.bottom<=Math.max(0,bounds.top)||rect.top>=Math.min(popup.innerHeight,bounds.bottom)||
        rect.right<=Math.max(0,bounds.left)||rect.left>=Math.min(popup.innerWidth,bounds.right)){
        setPosition(null);return;
      }
      const width=card.current.offsetWidth,height=card.current.offsetHeight,gap=9;
      const alignLeft=rect.right+width+gap>popup.innerWidth-8&&rect.left-width-gap>=8;
      const top=Math.max(8,Math.min(rect.top-3,popup.innerHeight-height-8));
      const left=Math.max(8,Math.min(alignLeft?rect.left-width-gap:rect.right+gap,popup.innerWidth-width-8));
      const arrow=Math.max(7,Math.min(height-7,(rect.top+rect.bottom)/2-top));
      setPosition(current=>current?.top===top&&current.left===left&&current.arrow===arrow&&current.alignLeft===alignLeft?
        current:{top,left,arrow,alignLeft});
    };
    const schedule=()=>{
      popup.cancelAnimationFrame(frame);
      frame=popup.requestAnimationFrame(place);
    };
    const resize=new popup.ResizeObserver(schedule);
    resize.observe(grid);
    resize.observe(card.current);
    const mutations=new popup.MutationObserver(schedule);
    mutations.observe(grid,{childList:true,subtree:true,attributes:true,attributeFilter:['style','class']});
    popup.addEventListener('resize',schedule);
    popup.document.addEventListener('scroll',schedule,true);
    place();
    return ()=>{
      popup.cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      popup.removeEventListener('resize',schedule);
      popup.document.removeEventListener('scroll',schedule,true);
    };
  },[popup,viewport,note.address]);

  useLayoutEffect(()=>{
    if(!position||!opened||focused.current)return;
    focused.current=true;
    (textarea.current||card.current)?.focus({preventScroll:true});
    if(editable)textarea.current.setSelectionRange(draft.length,draft.length);
  },[position,opened,editable,draft]);

  function settle(apply){
    if(settled.current)return;
    settled.current=true;
    onClose(draft,apply);
  }

  useEffect(()=>{
    if(!opened)return;
    const outside=event=>{if(!card.current?.contains(event.target))settle(true);};
    const save=event=>{
      if(!editable||!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s'||!card.current?.contains(event.target))return;
      event.preventDefault();
      event.stopPropagation();
      flushSync(()=>settle(true));
      onDocumentSave.current?.();
    };
    popup.document.addEventListener('pointerdown',outside,true);
    popup.document.addEventListener('keydown',save,true);
    return ()=>{
      popup.document.removeEventListener('pointerdown',outside,true);
      popup.document.removeEventListener('keydown',save,true);
    };
  },[popup,opened,editable,draft,onClose,onDocumentSave]);

  function finish(apply){
    settle(apply);
    viewport.current?.focus({preventScroll:true});
  }

  return createPortal(<div ref={card} className={'lw-cell-note-card'+(opened?' lw-cell-note-open':'')}
    role={opened?'dialog':pinned?'note':'tooltip'} aria-label={(opened?'셀 메모 편집 ':pinned?'고정 메모 ':'셀 메모 미리보기 ')+note.address}
    tabIndex={opened?-1:undefined} data-side={position?.alignLeft?'left':'right'}
    style={position?{left:position.left,top:position.top,'--lw-note-arrow':position.arrow+'px'}:{visibility:'hidden'}}
    onKeyDown={event=>{
      event.stopPropagation();
      if(!opened||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
      if(event.key==='Escape'){event.preventDefault();finish(false);}
      if(editable&&event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();finish(true);}
    }}
    onBlur={event=>{if(opened&&event.relatedTarget&&!card.current?.contains(event.relatedTarget))settle(true);}}
    onPaste={event=>event.stopPropagation()} onCopy={event=>event.stopPropagation()} onCut={event=>event.stopPropagation()}>
    {opened&&<header><strong>{note.address}</strong><button type="button" aria-label="메모 닫기" onClick={()=>finish(true)}>×</button></header>}
    {editable?<textarea ref={textarea} lang="ko" aria-label="셀 메모 내용" placeholder="메모를 입력하세요" maxLength={2000}
      value={draft} onChange={event=>setDraft(event.target.value)}/>:
      <div className="lw-cell-note-text">{note.text}</div>}
    {editable&&<footer><button type="button" onClick={()=>finish(true)}>완료</button></footer>}
  </div>,popup.document.body);
}
