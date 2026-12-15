import {useEffect,useRef} from 'react';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {ARROW_STEPS,arrowDestination,isWorksheetFormula} from '../utils/workbookNavigation';

const address=p=>excelColumn(p.column)+p.row;

function insideFunctionArguments(prefix){
  const stack=[];
  for(const token of prefix.matchAll(/"(?:[^"]|"")*"|[()]/g)){
    if(token[0]==='(')stack.push(token.index);
    if(token[0]===')')stack.pop();
  }
  const open=stack.at(-1);
  return open!==undefined&&/[A-Z_][A-Z0-9_.]*\s*$/i.test(prefix.slice(0,open));
}

export function useFormulaPicking(viewport,popup,origin,value,change,navigation,textMode){
  const latest=useRef(null);
  latest.current={value,change,navigation};
  const enabled=Boolean(origin&&isWorksheetFormula(value));
  useEffect(()=>{
    const view=viewport.current;
    if(!enabled||!view)return;
    const ranges=[],seen=new Set(),colors=['#2563dc','#c13248','#14834a','#8852b4','#bd7011','#00818c'];
    const tokens=String(value).matchAll(/"(?:[^"]|"")*"|(?:'[^']+'|[\w가-힣.]+)!\$?[a-z]{1,3}\$?\d+(?::\$?[a-z]{1,3}\$?\d+)?|(?<![\w.])\$?[a-z]{1,3}\$?[1-9]\d*(?::\$?[a-z]{1,3}\$?[1-9]\d*)?(?![\w.(])/gi);
    for(const [token] of tokens){
      if(token.startsWith('"')||token.includes('!'))continue;
      const [start,end=start]=token.replaceAll('$','').toUpperCase().split(':');
      const a=parseInsertAddress(start),b=parseInsertAddress(end);
      if(!a||!b)continue;
      const bounds=[Math.min(a.row,b.row),Math.max(a.row,b.row),Math.min(a.column,b.column),Math.max(a.column,b.column)];
      if(seen.has(String(bounds)))continue;
      seen.add(String(bounds));ranges.push(bounds);
    }
    const marked=[];
    function clear(){
      for(const td of marked){td.removeAttribute('data-formula-reference');td.style.removeProperty('--ref-color');td.style.removeProperty('--ref-lines');}
      marked.length=0;
    }
    function draw(){
      clear();
      for(const td of view.querySelectorAll('td[data-extra-address],td[data-note-address]')){
        const p=parseInsertAddress(td.dataset.extraAddress||td.dataset.noteAddress);
        if(!p)continue;
        const lines=[];
        ranges.forEach(([t,b,l,r],i)=>{
          if(p.row<t||p.row>b||p.column<l||p.column>r)return;
          const color=colors[i%colors.length];
          td.dataset.formulaReference=String(i);td.style.setProperty('--ref-color',color);
          if(p.row===t)lines.push('inset 0 2px '+color);
          if(p.row===b)lines.push('inset 0 -2px '+color);
          if(p.column===l)lines.push('inset 2px 0 '+color);
          if(p.column===r)lines.push('inset -2px 0 '+color);
        });
        if(td.hasAttribute('data-formula-reference')){marked.push(td);td.style.setProperty('--ref-lines',lines.join(',')||'none');}
      }
    }
    draw();const observer=new popup.MutationObserver(draw);observer.observe(view,{childList:true,subtree:true});
    return ()=>{observer.disconnect();clear();};
  },[enabled,value,viewport,popup]);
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
      const token=/(?:^|[=(,+*/^<>;&%\s-])(\$?[A-Z]{1,3}\$?[1-9]\d*(?::(?:\$?[A-Z]{1,3}\$?[1-9]\d*)?)?)$/i.exec(prefix);
      if(token&&start===end&&!/[A-Z0-9_$]/i.test(text.charAt(end)||' ')){
        const [first,last]=token[1].split(':');
        const point=ref=>({...parseInsertAddress(ref.replaceAll('$','')),lockCol:ref.startsWith('$'),lockRow:/\$\d/.test(ref)});
        pick={prefix:prefix.slice(0,-token[1].length),suffix:text.slice(end),
          anchor:point(first),end:point(last||first),pickingEnd:last===''};
        return true;
      }
      if(!/[=(,+*/^<>;&%-]\s*$/.test(prefix))return false;
      pick={prefix,suffix:text.slice(end)};
      return true;
    }
    function update(anchor,end){
      const lo={row:Math.min(anchor.row,end.row),column:Math.min(anchor.column,end.column)};
      const hi={row:Math.max(anchor.row,end.row),column:Math.max(anchor.column,end.column)};
      const format=(p,colLock,rowLock)=>(colLock?'$':'')+excelColumn(p.column)+(rowLock?'$':'')+p.row;
      const colForward=anchor.column<=end.column,rowForward=anchor.row<=end.row;
      const first=format(lo,(colForward?anchor:end).lockCol,(rowForward?anchor:end).lockRow);
      const last=format(hi,(colForward?end:anchor).lockCol,(rowForward?end:anchor).lockRow);
      const ref=first+(first===last&&!pick.pickingEnd?'':':'+last);
      Object.assign(pick,{anchor,end,text:pick.prefix+ref+pick.suffix,caret:pick.prefix.length+ref.length});
      latest.current.change(pick.text);
      const current=pick,field=input();
      queueMicrotask(()=>{if(field?.value===current.text)field.setSelectionRange(current.caret,current.caret);});
    }
    function key(e){
      if(e.defaultPrevented||e.altKey||e.isComposing||e.keyCode===229)return;
      if(e.key!=='F4'&&(textMode||!ARROW_STEPS[e.key]))return;
      if(!begin())return;
      if(e.key==='F4'){
        if(!pick.anchor)return;
        e.preventDefault();e.stopPropagation();
        const toggle=p=>{const i=(p.lockCol?1:0)+(p.lockRow?2:0),n=[3,0,1,2][i];return {...p,lockCol:!!(n&1),lockRow:!!(n&2)};};
        update(toggle(pick.anchor),toggle(pick.end));return;
      }
      const from=pick.end??parseInsertAddress(origin);
      if(!from)return;
      e.preventDefault();e.stopPropagation();
      const target=arrowDestination(from,ARROW_STEPS[e.key],latest.current.navigation,e.ctrlKey||e.metaKey);
      const end={...from,...target};
      update((e.shiftKey||pick.pickingEnd)&&pick.anchor?pick.anchor:end,end);
      const a=address(end);
      view.querySelector('[data-extra-address="'+a+'"],[data-note-address="'+a+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function down(e){
      const target=cell(e);
      if(e.button!==0||!target||e.target.closest('input,textarea')||!begin())return;
      if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&pick.anchor&&insideFunctionArguments(pick.prefix)){
        const text=latest.current.value,caret=pick.caret??input()?.selectionStart??text.length;
        pick={prefix:text.slice(0,caret)+',',suffix:text.slice(caret)};
      }
      e.preventDefault();e.stopPropagation();drag=true;update((e.shiftKey||pick.pickingEnd)&&pick.anchor?pick.anchor:target,target);
    }
    function over(e){
      const target=cell(e);
      if(drag&&e.buttons&&target){e.stopPropagation();update(pick.anchor,target);}
    }
    const up=()=>{drag=false;};
    popup.addEventListener('keydown',key,true);view.addEventListener('mousedown',down,true);
    view.addEventListener('mouseover',over,true);popup.addEventListener('mouseup',up);
    return ()=>{popup.removeEventListener('keydown',key,true);view.removeEventListener('mousedown',down,true);
      view.removeEventListener('mouseover',over,true);popup.removeEventListener('mouseup',up);};
  },[enabled,origin,viewport,popup,textMode]);
}
