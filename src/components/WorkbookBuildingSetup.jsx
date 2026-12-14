import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import {buildSetupConfig} from '../utils/buildingSetupDraft';
import {createSetupSaveChanges} from '../utils/buildingSetupPersistence';
import {countUniqueUnits,getUnitCode} from '../utils/buildingUnits';

const newDraft=()=>({id:crypto.randomUUID(),name:'',floors:'',lines:'',baseType:'',rooms:{}});
const standardRoom={kind:'unit',type:''};
const lineLabel=line=>String(line).padStart(2,'0')+'호';

function geometry(draft){
  const floors=Number(draft.floors),columns=Number(draft.lines);
  if(!Number.isInteger(floors)||floors<1||floors>100||!Number.isInteger(columns)||columns<1||columns>30)return null;
  const lines=Array.from({length:columns},(_,index)=>{
    const line=index+1,piloti=[],specialFloors=[];
    for(let floor=1;floor<=floors;floor++){
      const edit=draft.rooms[getUnitCode(floor,line)];
      const type=edit?.type.trim();
      if(edit?.kind==='piloti')piloti.push(floor);
      else if(edit?.kind==='excluded')specialFloors.push({floor,type:'',excluded:true});
      else if(type)specialFloors.push({floor,type,excluded:false});
    }
    return {floors:String(floors),type:draft.baseType.trim(),piloti:piloti.join(','),specialFloors};
  });
  const config=buildSetupConfig({lines});
  return {name:draft.name.trim(),lines,config,count:countUniqueUnits(config)};
}

export default function WorkbookBuildingSetup({projectName,onClose,onSaved}){
  const [drafts,setDrafts]=useState(()=>[newDraft()]);
  const [activeId,setActiveId]=useState(()=>drafts[0].id);
  const [selection,setSelection]=useState(null);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const dialog=useRef(null),writing=useRef(false),nameInput=useRef(null);
  useLayoutEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return()=>{if(el.open)el.close();};
  },[]);
  useLayoutEffect(()=>{nameInput.current.focus({preventScroll:true});},[activeId]);

  const layouts=useMemo(()=>drafts.map(geometry),[drafts]);
  const activeIndex=drafts.findIndex(draft=>draft.id===activeId);
  const draft=drafts[activeIndex],layout=layouts[activeIndex];
  const selectedCodes=selection&&layout
    ? Array.from({length:selection.floor?1:layout.config.floors},(_,i)=>selection.floor||i+1)
      .flatMap(floor=>Array.from({length:selection.line?1:layout.lines.length},(_,i)=>getUnitCode(floor,selection.line||i+1)))
    : [];
  const selectedRooms=selectedCodes.map(code=>draft.rooms[code]||standardRoom);
  const selectedKinds=new Set(selectedRooms.map(room=>room.kind));
  const selectedTypes=new Set(selectedRooms.filter(room=>room.kind==='unit').map(room=>room.type));
  const mixedTypes=selectedTypes.size>1;
  const selectedKind=selectedKinds.size===1?[...selectedKinds][0]:'mixed';
  const selectedType=selectedTypes.size===1?[...selectedTypes][0]:'';
  const singleRoom=Boolean(selection?.floor&&selection?.line);
  const selectionLabel=singleRoom ? selectedCodes[0]+'호'
    : selection?.floor ? selection.floor+'층 전체'
    : selection ? lineLabel(selection.line)+' 라인' : '';
  const total=layouts.reduce((sum,layout)=>sum+(layout?.count||0),0);

  function updateDraft(changes){
    setDrafts(previous=>previous.map(item=>item.id===activeId?{...item,...changes}:item));
    setError('');
  }

  function selectBuilding(id){
    setActiveId(id);
    setSelection(null);
    setError('');
  }

  function addBuilding(copy=false){
    const next=copy?{...structuredClone(draft),id:crypto.randomUUID(),name:''}:newDraft();
    setDrafts(previous=>[...previous,next]);
    selectBuilding(next.id);
  }

  function removeBuilding(){
    const next=drafts.filter(item=>item.id!==activeId);
    setDrafts(next);
    selectBuilding(next[Math.min(activeIndex,next.length-1)].id);
  }

  function updateSelectedRooms(changes){
    const rooms={...draft.rooms};
    for(const code of selectedCodes){
      const room=rooms[code]||standardRoom;
      if(!changes.kind&&room.kind!=='unit')continue;
      const next={...room,...changes};
      if(next.kind!=='unit')next.type='';
      if(next.kind==='unit'&&!next.type)delete rooms[code];
      else rooms[code]=next;
    }
    updateDraft({rooms});
  }

  async function save(){
    if(writing.current)return;
    const modal=dialog.current;
    const names=new Set();
    for(let index=0;index<drafts.length;index++){
      const current=layouts[index];
      const key=current?.name.replace(/\s*동$/u,'').trim().toLocaleLowerCase('ko');
      let message='';
      if(!current)message='층 수는 1~100, 층당 세대 수는 1~30으로 입력해 주세요.';
      else if(!key||current.name.length>80)message='동 이름을 1~80자로 입력해 주세요.';
      else if(names.has(key))message='같은 이름의 동이 있습니다. 동 이름을 확인해 주세요.';
      else if(!current.count)message='저장하려면 동마다 실제 세대가 한 세대 이상 있어야 합니다.';
      if(message){selectBuilding(drafts[index].id);setError(message);return;}
      names.add(key);
    }
    writing.current=true;
    setSaving(true);
    setError('');
    try{
      const {data,error}=await supabase.rpc('save_building_setup_v199',{
        p_project:projectName,p_changes:createSetupSaveChanges(layouts),
      });
      if(error)throw error;
      if(!Array.isArray(data)||layouts.some(layout=>!data.some(row=>row.building_name===layout.name)))throw new Error('저장 결과를 확인하지 못했습니다. 화면을 새로고침해 확인해 주세요.');
      if(!modal.isConnected)return;
      onSaved(projectName,Object.fromEntries(data.map(row=>[row.building_name,row.config_json])));
      onClose();
    }catch(error){
      if(modal.isConnected)setError('골구도를 저장하지 못했습니다. '+error.message);
    }finally{
      writing.current=false;
      if(modal.isConnected)setSaving(false);
    }
  }

  return <dialog ref={dialog} className="lw-building-setup" aria-labelledby="lw-building-setup-title"
    onCancel={event=>{event.preventDefault();if(!writing.current)onClose();}}>
    <header>
      <div><h2 id="lw-building-setup-title">골구도 만들기</h2><span>{projectName}</span></div>
      <button type="button" aria-label="골구도 만들기 닫기" disabled={saving} onClick={onClose}>×</button>
    </header>
    <fieldset disabled={saving}>
      <div className="lw-building-setup-body">
        <section aria-label="동 기본 설정">
          <div className="lw-building-setup-list" role="group" aria-label="동 목록">
            {drafts.map((item,index)=><button key={item.id} type="button" aria-pressed={item.id===activeId} onClick={()=>selectBuilding(item.id)}>
              {item.name.trim()||'새 동 '+(index+1)} <span>{layouts[index]?.count??'–'}세대</span>
            </button>)}
          </div>
          <div className="lw-building-setup-actions">
            <button type="button" disabled={drafts.length>=500} onClick={()=>addBuilding()}>동 추가</button>
            <button type="button" disabled={!layout||drafts.length>=500} onClick={()=>addBuilding(true)}>현재 동 복제</button>
            {drafts.length>1&&<button type="button" onClick={removeBuilding}>현재 동 제거</button>}
          </div>
          <div className="lw-building-setup-fields">
            <label>동 이름<input ref={nameInput} value={draft.name} maxLength={80} placeholder="예: 101동" onChange={event=>updateDraft({name:event.target.value})}/></label>
            <label>기본 세대 타입<input value={draft.baseType} maxLength={30} placeholder="예: 84A" onChange={event=>updateDraft({baseType:event.target.value.toUpperCase()})}/></label>
            <label>층 수<input type="number" min={1} max={100} value={draft.floors} onChange={event=>{setSelection(null);updateDraft({floors:event.target.value});}}/></label>
            <label>층당 세대 수<input type="number" min={1} max={30} value={draft.lines} onChange={event=>{setSelection(null);updateDraft({lines:event.target.value});}}/></label>
          </div>
          {selection&&<div className="lw-building-setup-room">
            <h3>{selectionLabel} 설정 {!singleRoom&&<span>· {selectedCodes.length}칸</span>}</h3>
            <div className="lw-building-setup-fields">
              {selection.floor&&<label>세대 구분<select aria-label="세대 구분" value={selectedKind} onChange={event=>updateSelectedRooms({kind:event.target.value})}>
                {selectedKind==='mixed'&&<option value="mixed" disabled>여러 구분</option>}
                <option value="unit">일반 세대</option><option value="piloti">필로티</option><option value="excluded">세대 제외</option>
              </select></label>}
              <label>{singleRoom?'이 세대의 타입':'선택 세대 타입'}<input disabled={!selectedTypes.size} maxLength={30} value={selectedType}
                placeholder={mixedTypes?'여러 타입':draft.baseType||'예: 84A'}
                onChange={event=>updateSelectedRooms({type:event.target.value.toUpperCase()})}/></label>
            </div>
            {!singleRoom&&selectedTypes.size>0&&<button className="lw-building-setup-reset-type" type="button"
              disabled={!mixedTypes&&!selectedType} onClick={()=>updateSelectedRooms({type:''})}>기본 타입 적용</button>}
          </div>}
        </section>
        <section className="lw-building-setup-preview" aria-label="골구도 미리보기">
          <h3>골구도 미리보기 {layout&&<span>{layout.count}세대</span>}</h3>
          {!layout?<p>층 수와 층당 세대 수를 입력해 주세요.</p>:<>
            <p>왼쪽 층 번호는 층 전체, 아래 호수는 같은 호 라인을 선택합니다.</p>
            <div className="lw-building-setup-scroll">
              <table aria-label="층별 세대 구성"><tbody>
              {Array.from({length:layout.config.floors},(_,index)=>{
                const floor=layout.config.floors-index;
                return <tr key={floor}><th scope="row"><button type="button" aria-label={floor+'층 전체 선택'}
                  aria-pressed={selection?.floor===floor&&!selection.line} onClick={()=>setSelection({floor})}>{floor}층</button></th>
                  {layout.lines.map((_,index)=>{
                    const line=index+1,id=getUnitCode(floor,line),entry=draft.rooms[id]||standardRoom;
                    const label=entry.kind==='piloti'?'필로티':entry.kind==='excluded'?'제외':entry.type||draft.baseType;
                    return <td key={line}><button type="button" data-kind={entry.kind} aria-label={id+'호'} title={id+'호'+(label?' · '+label:'')}
                      aria-pressed={Boolean(selection&&(!selection.floor||selection.floor===floor)&&(!selection.line||selection.line===line))}
                      onClick={()=>setSelection({floor,line})}>
                      <strong>{id}호</strong>{label&&<span>{label}</span>}
                    </button></td>;
                  })}
                </tr>;
              })}
              </tbody>
              <tfoot><tr><th scope="row">호수</th>{layout.lines.map((_,index)=>{
                const line=index+1,label=lineLabel(line);
                return <td key={line}><button type="button" aria-label={label+' 라인 전체 선택'}
                  aria-pressed={selection?.line===line&&!selection.floor} onClick={()=>setSelection({line})}>{label}</button></td>;
              })}</tr></tfoot>
              </table>
            </div>
          </>}
        </section>
      </div>
      {error&&<p className="lw-building-setup-error" role="alert">{error}</p>}
      <footer>
        <strong aria-live="polite">{drafts.length}개 동 · {total.toLocaleString('ko-KR')}세대</strong>
        <button type="button" onClick={onClose}>취소</button>
        <button type="button" className="lw-building-setup-save" onClick={save}>{saving?'저장 중…':'골구도 저장'}</button>
      </footer>
    </fieldset>
  </dialog>;
}
