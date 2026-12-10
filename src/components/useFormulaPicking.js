import {useEffect,useRef} from 'react';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {excelColumn} from '../utils/laborWorkbookLayout';

const steps={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
const address=p=>excelColumn(p.column)+p.row;

export function useFormulaPicking(viewport,popup,origin,value,change){
  const latest=useRef(null);
  latest.current={value,change};
  const enabled=Boolean(origin&&String(value??'').startsWith('='));
  useEffect(()=>{
    const view=viewport.current;
    if(!enabled||!view)return;
    let pick=null,drag=false;
    const input=()=>popup.document.activeElement;
    const cell=e=>parseInsertAddress(e.target.closest?.('td')?.dataset.extraAddress||e.target.closest?.('td')?.dataset.noteAddress);
    function begin(){
      const field=input(),text=latest.current.value;
      if(!field?.matches('.sheet-value,.lw-cell-input,.lw-extra-editor'))return false;
      const start=field.selectionStart??text.length,end=field.selectionEnd??start;
      if(pick&&pick.text===text&&start===pick.caret&&end===start)return true;
      const prefix=text.slice(0,start);
      pick=null;
      if(!/[=(,+*/^<>;&%-]\s*$/.test(prefix))return false;
      pick={prefix,suffix:text.slice(end)};
      return true;
    }
    const marked=new Set();
    function clearMarks(){
      for(const td of marked)td.removeAttribute('data-formula-reference');
      marked.clear();
    }
    function update(anchor,end){
      const lo={row:Math.min(anchor.row,end.row),column:Math.min(anchor.column,end.column)};
      const hi={row:Math.max(anchor.row,end.row),column:Math.max(anchor.column,end.column)};
      clearMarks();
      for(const td of view.querySelectorAll('td[data-extra-address],td[data-note-address]')){
        const p=parseInsertAddress(td.dataset.extraAddress||td.dataset.noteAddress);
        if(p&&p.row>=lo.row&&p.row<=hi.row&&p.column>=lo.column&&p.column<=hi.column){
          td.setAttribute('data-formula-reference','');marked.add(td);
        }
      }
      const ref=address(lo)+(address(lo)===address(hi)?'':':'+address(hi));
      Object.assign(pick,{anchor,end,text:pick.prefix+ref+pick.suffix,caret:pick.prefix.length+ref.length});
      latest.current.change(pick.text);
      const current=pick,field=input();
      queueMicrotask(()=>{if(field?.value===current.text)field.setSelectionRange(current.caret,current.caret);});
    }
    function key(e){
      if(!steps[e.key]||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||!begin())return;
      const from=pick.end??parseInsertAddress(origin);
      if(!from)return;
      e.preventDefault();e.stopPropagation();
      const [dr,dc]=steps[e.key],end={row:Math.max(1,from.row+dr),column:Math.max(0,from.column+dc)};
      update(e.shiftKey&&pick.anchor?pick.anchor:end,end);
      const a=address(end);
      view.querySelector('[data-extra-address="'+a+'"],[data-note-address="'+a+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function down(e){
      const target=cell(e);
      if(e.button!==0||!target||e.target.closest('input,textarea')||!begin())return;
      e.preventDefault();e.stopPropagation();drag=true;update(target,target);
    }
    function over(e){
      const target=cell(e);
      if(drag&&e.buttons&&target){e.stopPropagation();update(pick.anchor,target);}
    }
    const up=()=>{drag=false;};
    popup.addEventListener('keydown',key,true);view.addEventListener('mousedown',down,true);
    view.addEventListener('mouseover',over,true);popup.addEventListener('mouseup',up);
    return ()=>{clearMarks();popup.removeEventListener('keydown',key,true);view.removeEventListener('mousedown',down,true);
      view.removeEventListener('mouseover',over,true);popup.removeEventListener('mouseup',up);};
  },[enabled,origin,viewport,popup]);
}
