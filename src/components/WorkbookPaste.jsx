import {useState} from 'react';
import {readPasteSource,readWorkbookCopy} from './workbookClipboard';
import {pasteGroups} from './PastePalette';

export function isPasteValuesShortcut(event){
  return (event.ctrlKey||event.metaKey)&&event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='v';
}

export function useWorkbookPaste(popup,apply,onError,focus){
  const [pending,setPending]=useState(null);

  async function paste(mode='all',provided){
    try{
      const data=provided??await readPasteSource(popup);
      if(!data){setPending({mode,apply});return;}
      apply(data,mode);
    }catch(error){onError(error.message);}
    focus();
  }

  function close(){
    setPending(null);
    focus();
  }

  const label=pending&&pasteGroups.flatMap(group=>group[1]).find(([mode])=>mode===pending.mode)?.[1];
  const capture=pending&&<div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <div className="sheet-dialog" role="dialog" aria-modal="true" aria-label="외부 엑셀 붙여넣기"
      onKeyDown={event=>{
        event.stopPropagation();
        if(event.key==='Escape'){event.preventDefault();close();}
      }}>
      <h3>외부 엑셀 붙여넣기</h3>
      <p><strong>{label}</strong> 옵션을 적용하려면 아래 입력란에서 <kbd>Ctrl+V</kbd>를 누르세요.</p>
      <textarea autoFocus aria-label="엑셀에서 복사한 데이터" rows={2} value="" onChange={()=>{}}
        onPaste={event=>{
          event.preventDefault();event.stopPropagation();
          try{pending.apply(readWorkbookCopy(popup,event.clipboardData),pending.mode);}
          catch(error){onError(error.message);}
          close();
        }}/>
      <button type="button" onClick={close}>취소</button>
    </div>
  </div>;

  return {paste,capture};
}
