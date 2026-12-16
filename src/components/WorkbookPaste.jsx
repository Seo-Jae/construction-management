import {useRef,useState} from 'react';
import {readPasteSource,readWorkbookCopy,takeDesktopPaste} from './workbookClipboard';
import {pasteGroups} from './PastePalette';

export function useWorkbookPaste(popup,apply,onError,focus){
  const [pending,setPending]=useState(null);
  const valuesShortcut=useRef(0),accessKey=useRef(null);

  function shortcut(event,showOptions){
    if(event.nativeEvent?.isComposing||event.keyCode===229)return false;
    const command=event.ctrlKey||event.metaKey;
    const key=/^Key[A-Z]$/.test(event.code)?event.code.slice(3).toLowerCase():event.key.toLowerCase();
    const now=Date.now();
    const last=accessKey.current;
    accessKey.current=null;
    if(command&&key==='v'&&!event.altKey&&event.shiftKey){
      // Allow the browser's paste event to supply the clipboard without a read-permission prompt.
      valuesShortcut.current=now+1000;
      return true;
    }
    if(command&&key==='v'&&event.altKey&&!event.shiftKey||
      !command&&!event.shiftKey&&key==='s'&&last?.key==='e'&&last.until>=now){
      event.preventDefault();
      showOptions();
      return true;
    }
    if(!command&&!event.shiftKey&&event.key==='Alt'){
      accessKey.current={key:'alt',until:now+2500};
      event.preventDefault();
      return true;
    }
    if(!command&&!event.shiftKey&&key==='e'&&
      (event.altKey||last?.key==='alt'&&last.until>=now)){
      accessKey.current={key:'e',until:now+2500};
      event.preventDefault();
      return true;
    }
    return false;
  }

  function nativePaste(event){
    event.preventDefault();
    const mode=valuesShortcut.current>=Date.now()?'values':'all';
    valuesShortcut.current=0;
    paste(mode,readWorkbookCopy(popup,event.clipboardData));
  }

  async function paste(mode='all',provided){
    try{
      const data=provided?await provided:(await takeDesktopPaste(popup))??await readPasteSource(popup);
      if(!data){setPending({mode,apply});return;}
      apply(data,mode);
    }catch(error){onError(error.message);}
    focus();
  }

  function close(){
    setPending(null);
    focus();
  }

  const label=pending&&pasteGroups.flatMap(group=>group[1]).find(([mode])=>mode===(pending.mode?.mode??pending.mode))?.[1];
  const capture=pending&&<div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <div className="sheet-dialog" role="dialog" aria-modal="true" aria-label="외부 엑셀 붙여넣기"
      onKeyDown={event=>{
        event.stopPropagation();
        if(event.key==='Escape'){event.preventDefault();close();}
      }}>
      <h3>외부 엑셀 붙여넣기</h3>
      <p><strong>{label}</strong> 옵션을 적용하려면 아래 입력란에서 <kbd>Ctrl+V</kbd>를 누르세요.</p>
      <textarea autoFocus aria-label="엑셀에서 복사한 데이터" rows={2} value="" onChange={()=>{}}
        data-workbook-paste-capture onPaste={async event=>{
          event.preventDefault();event.stopPropagation();
          try{pending.apply(await readWorkbookCopy(popup,event.clipboardData),pending.mode);}
          catch(error){onError(error.message);}
          close();
        }}/>
      <button type="button" onClick={close}>취소</button>
    </div>
  </div>;

  return {paste,capture,shortcut,nativePaste};
}
