import {useEffect,useState} from 'react';
import {WorksheetMenu} from './WorkbookDimensions';
import WorkbookColorMenu from './WorkbookColorMenu';

const TAB_LAYOUT_VERSION=3;

function restoreTabs(popup,key,defaults){
  try {
    const saved=JSON.parse(popup.localStorage.getItem(key));
    const legacy=Array.isArray(saved);
    const previousLayout=saved?.version===2;
    const entries=legacy?saved:(previousLayout||saved?.version===TAB_LAYOUT_VERSION)?saved.tabs:null;
    if(!Array.isArray(entries))return defaults;
    const known=new Map(defaults.map(tab=>[tab.id,tab]));
    const result=new Map();
    for(const tab of entries){
      const original=known.get(tab?.id);
      if(!original)continue;
      known.delete(tab.id);
      const savedLabel=typeof tab.label==='string'?tab.label.trim().slice(0,31):'';
      const label=legacy&&savedLabel.replace(/^\d+\.\s*/,'')===original.label?original.label:savedLabel||original.label;
      result.set(tab.id,{...original,label,hidden:!original.alwaysVisible&&(tab.hidden===true||legacy&&original.hidden===true),
        color:/^#[0-9a-f]{6}$/i.test(tab.color)?tab.color:''});
    }
    const tabs=legacy?defaults.map(tab=>result.get(tab.id)??tab):[...result.values(),...known.values()];
    if(previousLayout){
      const processIndex=tabs.findIndex(tab=>tab.id==='process');
      if(processIndex>=0){
        const [process]=tabs.splice(processIndex,1);
        const splitIndex=tabs.findIndex(tab=>tab.id==='split');
        tabs.splice(splitIndex<0?tabs.length:splitIndex,0,process);
      }
    }
    return tabs.some(tab=>!tab.hidden)?tabs:defaults;
  } catch {return defaults;}
}

function tabTextColor(color){
  const channels=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16)/255);
  const light=channels.reduce((sum,channel,index)=>sum+(channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4)*
    [0.2126,0.7152,0.0722][index],0);
  return light>0.179?'#131d16':'#ffffff';
}

const action=(label,accessKey,run,options={})=>({label,accessKey,run,disabled:!run,...options});

export default function WorkbookSheetTabs({definitions,popup,projectName,active,onChange,onVisibleTabs,ready}){
  const storageKey='labor-sheet-tabs:'+projectName;
  const [tabs,setTabs]=useState(()=>restoreTabs(popup,storageKey,definitions.map(([id,label,options])=>({id,label,...options}))));
  const [group,setGroup]=useState([]);
  const [menu,setMenu]=useState(null),[dialog,setDialog]=useState(null),[palette,setPalette]=useState(null);
  const visible=tabs.filter(tab=>!tab.hidden||tab.id===active&&!ready);
  const hidden=tabs.filter(tab=>tab.hidden);
  useEffect(()=>{
    if(ready&&!visible.some(tab=>tab.id===active))onChange(visible[0].id);
  },[active,ready,visible,onChange]);
  useEffect(()=>{
    try{popup.localStorage.setItem(storageKey,JSON.stringify({version:TAB_LAYOUT_VERSION,tabs}));}catch{/* Keep the layout for this window. */}
  },[popup,storageKey,tabs]);
  useEffect(()=>{onVisibleTabs?.(tabs.filter(tab=>!tab.hidden));},[onVisibleTabs,tabs]);
  useEffect(()=>{
    if(!ready)return;
    async function pageKey(event){
      if((!event.ctrlKey&&!event.metaKey)||event.shiftKey||event.altKey||event.isComposing||
        (event.key!=='PageUp'&&event.key!=='PageDown'))return;
      const workspace=popup.document.querySelector('.lw-workspace');
      if(!workspace||[...popup.document.querySelectorAll('[aria-modal="true"],.sheet-dialog-backdrop')].some(node=>node.getClientRects().length))return;
      const index=visible.findIndex(sheet=>sheet.id===active);
      if(index<0)return;
      event.preventDefault();event.stopPropagation();
      const next=visible[index+(event.key==='PageUp'?-1:1)];
      if(next&&await onChange(next.id,{keyboard:true}))setGroup([]);
    }
    popup.addEventListener('keydown',pageKey,true);
    return ()=>popup.removeEventListener('keydown',pageKey,true);
  },[ready,popup,visible,active,onChange]);

  function openMenu(event,sheet){
    event.preventDefault();
    const target=event.currentTarget;
    const rect=target.getBoundingClientRect();
    if(!group.includes(sheet.id))setGroup([]);
    setMenu({sheet,target,x:event.type==='keydown'?rect.left:event.clientX,y:rect.top});
  }
  function updateTabs(ids,patch){
    setTabs(current=>current.map(tab=>ids.includes(tab.id)?{...tab,...patch}:tab));
  }
  async function hideTabs(ids){
    const hideable=visible.filter(tab=>ids.includes(tab.id)&&!tab.alwaysVisible).map(tab=>tab.id);
    const remaining=visible.filter(tab=>!hideable.includes(tab.id));
    if(!hideable.length||!remaining.length)return;
    if(hideable.includes(active)&&!await onChange(remaining[0].id))return;
    updateTabs(hideable,{hidden:true});setGroup([]);
  }
  function showColor(menu,ids){
    const rect=menu.target.getBoundingClientRect();
    setPalette({ids,document:popup.document,focus:menu.target,
      position:{left:Math.max(4,Math.min(rect.right,popup.innerWidth-227)),top:Math.max(4,rect.top-323)}});
  }
  function menuActions(menu){
    const {sheet}=menu;
    const ids=group.includes(sheet.id)?group:[sheet.id];
    return [
      action('삽입…','I',null,{description:'이 통합 문서는 고정 업무 시트로 구성됩니다.'}),
      action('삭제','D',null,{description:'업무 시트는 숨기기로 정리할 수 있습니다.'}),
      action('이름 바꾸기','R',()=>setDialog({kind:'rename',sheet})),
      action('이동/복사…','M',()=>setDialog({kind:'move',sheet})),
      action('코드 보기','V',null,{description:'매크로 코드는 제공하지 않습니다.',divider:true}),
      action('시트 보호…','P',null,{description:'편집 권한은 문서 권한으로 관리합니다.'}),
      action('탭 색','T',()=>showColor(menu,ids),{submenu:true}),
      action('숨기기','H',visible.some(tab=>ids.includes(tab.id)&&!tab.alwaysVisible)&&
        visible.some(tab=>!ids.includes(tab.id))?()=>hideTabs(ids):null,{divider:true}),
      action('숨기기 취소…','U',hidden.length?()=>setDialog({kind:'unhide'}):null),
      action(group.length?'시트 그룹 해제':'모든 시트 선택','S',
        ()=>setGroup(group.length?[]:visible.map(tab=>tab.id)),{divider:true}),
    ];
  }
  return <>
    <nav className="lw-tabs" aria-label="노임 업무 시트">
      {visible.map(sheet=><button key={sheet.id} type="button" className={active===sheet.id?'active':''}
        aria-current={active===sheet.id?'page':undefined} data-grouped={group.includes(sheet.id)||undefined}
        data-colored={sheet.color?true:undefined}
        style={sheet.color?{'--lw-sheet-tab-color':sheet.color,'--lw-sheet-tab-text':tabTextColor(sheet.color)}:undefined}
        disabled={sheet.id!=='contract'&&!ready}
        onClick={()=>{setGroup([]);onChange(sheet.id);}}
        onContextMenu={event=>openMenu(event,sheet)}
        onKeyDown={event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')openMenu(event,sheet);}}>
        {sheet.label}
      </button>)}
    </nav>
    {menu&&<WorksheetMenu popup={popup} menu={{...menu,label:'시트 탭 메뉴',placement:'above',compact:true,actions:menuActions(menu)}}
      onClose={()=>setMenu(null)} returnFocus={()=>menu.target.focus({preventScroll:true})}/>}
    {dialog&&<SheetTabDialog dialog={dialog} tabs={tabs} onClose={()=>setDialog(null)} onConfirm={value=>{
      if(dialog.kind==='rename')updateTabs([dialog.sheet.id],{label:value});
      if(dialog.kind==='unhide')updateTabs([value],{hidden:false});
      if(dialog.kind==='move')setTabs(current=>{
        const next=current.filter(tab=>tab.id!==dialog.sheet.id);
        const index=next.findIndex(tab=>tab.id===value);
        next.splice(index<0?next.length:index,0,current.find(tab=>tab.id===dialog.sheet.id));
        return next;
      });
      setDialog(null);
    }}/>}
    {palette&&<WorkbookColorMenu label="탭 색" resetLabel="색 없음" fallback="#217346" launch={palette}
      value={tabs.find(tab=>tab.id===palette.ids[0])?.color}
      onChange={color=>updateTabs(palette.ids,{color})} onDismiss={()=>setPalette(null)}/>}
  </>;
}

function SheetTabDialog({dialog,tabs,onClose,onConfirm}){
  const {kind,sheet}=dialog;
  const choices=kind==='unhide'?tabs.filter(tab=>tab.hidden):tabs.filter(tab=>tab.id!==sheet?.id);
  const title=kind==='rename'?'시트 이름 바꾸기':kind==='move'?'시트 이동/복사':'시트 숨기기 취소';
  const [value,setValue]=useState(kind==='rename'?sheet.label:choices[0]?.id||'');
  const [error,setError]=useState('');
  function submit(event){
    event.preventDefault();
    const entered=value.trim();
    if(kind==='rename'&&(!entered||/[[\]\\/*?:]/.test(entered)||
      tabs.some(tab=>tab.id!==sheet.id&&tab.label.toLowerCase()===entered.toLowerCase()))){
      setError('중복 이름과 [ ] \\ / * ? : 문자를 제외하고 시트 이름을 입력하세요.');
      return;
    }
    onConfirm(entered);
  }
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form role="dialog" aria-modal="true" aria-label={title} className="sheet-dialog lw-sheet-tab-dialog" onSubmit={submit}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}>
      <h3>{title}</h3>
      {kind==='rename'?<label>이름<input autoFocus maxLength={31} value={value} onFocus={event=>event.target.select()}
        onChange={event=>{setValue(event.target.value);setError('');}}/></label>:
        <label>{kind==='move'?'다음 시트 앞으로 이동':'숨기기를 취소할 시트'}
          <select autoFocus size={Math.min(6,choices.length+(kind==='move'?1:0))} value={value}
            onChange={event=>setValue(event.target.value)}>
            {choices.map(tab=><option key={tab.id} value={tab.id}>{tab.label}</option>)}
            {kind==='move'&&<option value="">(맨 끝으로 이동)</option>}
          </select>
        </label>}
      {kind==='move'&&<label className="lw-tab-copy-option"><input type="checkbox" disabled/>복사본 만들기</label>}
      {error&&<p role="alert">{error}</p>}
      <footer><button type="submit" className="primary">확인</button><button type="button" onClick={onClose}>취소</button></footer>
    </form>
  </div>;
}
