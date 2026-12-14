import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import {buildSetupConfig} from '../utils/buildingSetupDraft';
import {createSetupSaveChanges,sameGeometry} from '../utils/buildingSetupPersistence';
import {buildFloorVisualCells,countUniqueUnits,getUnitCode,getUnitType} from '../utils/buildingUnits';

const newDraft=()=>({id:crypto.randomUUID(),name:'',floors:'',lines:'',baseType:'',rooms:{},merges:[]});
const standardRoom={kind:'unit',type:''};
const lineLabel=line=>String(line).padStart(2,'0')+'호';
const lineRange=(start,end)=>Array.from({length:end-start+1},(_,index)=>start+index);

function geometry(draft){
  if(draft.unsupported)return {name:draft.name,config:draft.originalConfig,count:countUniqueUnits(draft.originalConfig),unsupported:true};
  const floors=Number(draft.floors),columns=Number(draft.lines);
  if(!Number.isInteger(floors)||floors<1||floors>100||!Number.isInteger(columns)||columns<1||columns>30)return null;
  const baseType=draft.baseType.trim();
  const mergeStarts=new Map(draft.merges.filter(({floor,end})=>floor<=floors&&end<=columns)
    .map(({floor,start,end})=>[getUnitCode(floor,start),lineRange(start+1,end).join(',')]));
  const lines=Array.from({length:columns},(_,index)=>{
    const line=index+1,piloti=[],specialFloors=[];
    for(let floor=1;floor<=floors;floor++){
      const code=getUnitCode(floor,line),edit=draft.rooms[code],mergeLines=mergeStarts.get(code);
      const type=edit?.type.trim()||'';
      if(edit?.kind==='piloti')piloti.push(floor);
      else if(edit?.kind==='excluded')specialFloors.push({floor,type:'',excluded:true});
      else if(mergeLines)specialFloors.push({floor,type:type||baseType,excluded:false,mergeLines});
      else if(type)specialFloors.push({floor,type,excluded:false});
    }
    return {floors:String(floors),type:baseType,piloti:piloti.join(','),specialFloors};
  });
  const config=buildSetupConfig({lines});
  return {name:draft.name.trim(),lines,config,count:countUniqueUnits(config),originalConfig:draft.originalConfig};
}

function restoreDraft(name,config){
  const draft={...newDraft(),name,floors:String(config.floors),lines:String(config.unitsPerFloor),originalConfig:config};
  const floors=Number(draft.floors),lines=Number(draft.lines);
  if(!Number.isInteger(floors)||floors<1||floors>100||!Number.isInteger(lines)||lines<1||lines>30)return {...draft,unsupported:true};
  const baseTypes=new Set(lineRange(1,lines).map(line=>String(config.unitTypes?.[line]||'').trim()));
  draft.baseType=baseTypes.size===1?[...baseTypes][0]:'';
  for(let floor=1;floor<=floors;floor++){
    for(const cell of buildFloorVisualCells(config,floor)){
      const type=cell.type==='valid'?getUnitType(config,floor,cell.visualStart):'';
      const kind=cell.type==='valid'?'unit':cell.type==='piloti'?'piloti':'excluded';
      if(cell.span>1)draft.merges.push({floor,start:cell.visualStart,end:cell.visualEnd});
      if(kind!=='unit'||type!==draft.baseType){
        for(const line of lineRange(cell.visualStart,cell.visualEnd)){
          draft.rooms[getUnitCode(floor,line)]={kind,type};
        }
      }
    }
  }
  const restored=geometry(draft);
  return sameGeometry(config,restored.config)?draft:{...draft,unsupported:true};
}

export default function WorkbookBuildingSetup({projectName,buildingConfigs={},onClose,onSaved,onBeforeSave}){
  const [drafts,setDrafts]=useState(()=>{
    const rows=Object.entries(buildingConfigs).sort(([a],[b])=>a.localeCompare(b,'ko',{numeric:true}));
    return rows.length?rows.map(([name,config])=>restoreDraft(name,config)):[newDraft()];
  });
  const [editing]=useState(()=>drafts.some(draft=>draft.originalConfig));
  const [activeId,setActiveId]=useState(()=>drafts[0].id);
  const [selection,setSelection]=useState(null);
  const [multiSelect,setMultiSelect]=useState(false);
  const [typeDraft,setTypeDraft]=useState(null);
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
  const previewFloors=useMemo(()=>layout&&!layout.unsupported?Array.from({length:layout.config.floors},(_,index)=>{
    const floor=layout.config.floors-index;
    return {floor,cells:buildFloorVisualCells(layout.config,floor)};
  }):[],[layout]);
  const selectedLines=selection?.lines??(selection?.line?[selection.line]:null);
  const selectedCells=selection?previewFloors.flatMap(({floor,cells})=>
    selection.floor&&selection.floor!==floor?[]:cells.filter(cell=>!selectedLines||
      selectedLines.some(line=>cell.visualStart<=line&&line<=cell.visualEnd)).map(cell=>({...cell,floor}))
  ):[];
  const highlighted=new Set(selectedCells.map(cell=>cell.unitCode));
  const selectedCodes=new Set(selectedCells.flatMap(cell=>lineRange(cell.visualStart,cell.visualEnd)
    .map(line=>getUnitCode(cell.floor,line))));
  const selectedKinds=new Set(selectedCells.map(cell=>cell.span>1?'merged':(draft.rooms[cell.unitCode]||standardRoom).kind));
  const selectedTypes=new Set(selectedCells.filter(cell=>cell.type==='valid').map(cell=>draft.rooms[cell.unitCode]?.type||''));
  const mixedTypes=selectedTypes.size>1;
  const [firstKind]=selectedKinds;
  const selectedKind=selectedKinds.size===1&&(firstKind!=='merged'||selectedCells.length===1)?firstKind:'mixed';
  const selectedType=selectedTypes.size===1?[...selectedTypes][0]:'';
  const typeInput=typeDraft??selectedType;
  const singleRoom=Boolean(selection?.lines&&selectedCells.length===1);
  const mergeable=Boolean(selection?.lines&&selectedCells.length>1&&selectedCells.every((cell,index)=>
    cell.type==='valid'&&(!index||cell.visualStart===selectedCells[index-1].visualEnd+1)));
  const canUnmerge=Boolean(selection?.lines&&selectedCells.some(cell=>cell.span>1));
  const selectionLabel=singleRoom ? selectedCells[0].unitCode+'호'+(selectedKind==='merged'?' 병합 세대':'')
    : selection?.lines ? selection.floor+'층 선택 세대'
    : selection?.floor ? selection.floor+'층 전체'
    : selection ? lineLabel(selection.line)+' 라인' : '';
  const total=layouts.reduce((sum,layout)=>sum+(layout?.count||0),0);

  function updateDraft(changes){
    setDrafts(previous=>previous.map(item=>item.id===activeId?{...item,...changes}:item));
    setError('');
  }

  function chooseSelection(next){
    setSelection(next);
    setTypeDraft(null);
    setError('');
  }

  function selectBuilding(id){
    setActiveId(id);
    chooseSelection(null);
  }

  function resize(field,value){
    chooseSelection(null);
    const limit=Number(value);
    const valid=Number.isInteger(limit)&&limit>=1&&limit<=(field==='floors'?100:30);
    const edge=field==='floors'?'floor':'end';
    updateDraft({[field]:value,merges:valid?draft.merges.filter(group=>group[edge]<=limit):draft.merges});
  }

  function selectCell(event,floor,cell){
    const current=selection?.floor===floor&&selection.lines?selection:null;
    const lines=lineRange(cell.visualStart,cell.visualEnd);
    if(event.shiftKey&&current){
      chooseSelection({floor,anchor:current.anchor,
        lines:lineRange(Math.min(current.anchor,cell.visualStart),Math.max(current.anchor,cell.visualEnd))});
    }else if(current&&(multiSelect||event.ctrlKey||event.metaKey)){
      const both=new Set(current.lines);
      const alreadySelected=lines.every(line=>both.has(line));
      for(const line of lines){
        if(alreadySelected)both.delete(line);
        else both.add(line);
      }
      chooseSelection(both.size?{floor,anchor:cell.visualStart,lines:[...both]}:null);
    }else chooseSelection({floor,anchor:cell.visualStart,lines});
  }

  function addBuilding(copy=false){
    const next=copy?{...structuredClone(draft),id:crypto.randomUUID(),name:'',originalConfig:undefined}:newDraft();
    setDrafts(previous=>[...previous,next]);
    selectBuilding(next.id);
  }

  function removeBuilding(){
    const next=drafts.filter(item=>item.id!==activeId);
    setDrafts(next);
    selectBuilding(next[Math.min(activeIndex,next.length-1)].id);
  }

  function intersectsSelection({floor,start,end}){
    return lineRange(start,end).some(line=>selectedCodes.has(getUnitCode(floor,line)));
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
    updateDraft({rooms,merges:changes.kind?draft.merges.filter(group=>!intersectsSelection(group)):draft.merges});
    setTypeDraft(null);
  }

  function mergeSelectedRooms(){
    if(!mergeable)return;
    const first=selectedCells[0],last=selectedCells.at(-1);
    const {floor,visualStart:start}=first,end=last.visualEnd;
    const type=draft.rooms[first.unitCode]?.type||'';
    const rooms={...draft.rooms};
    for(const code of selectedCodes)rooms[code]={kind:'unit',type};
    const merges=draft.merges.filter(group=>!intersectsSelection(group));
    updateDraft({rooms,merges:[...merges,{floor,start,end}]});
    setSelection({floor,anchor:start,lines:lineRange(start,end)});
  }

  function unmergeSelectedRooms(){
    updateDraft({merges:draft.merges.filter(group=>!intersectsSelection(group))});
  }

  async function save(){
    if(writing.current)return;
    if(typeDraft!==null&&typeDraft.trim()!==selectedType){
      setError('입력한 타입은 적용을 눌러 반영해 주세요.');
      return;
    }
    const modal=dialog.current;
    const names=new Set();
    for(let index=0;index<drafts.length;index++){
      const current=layouts[index];
      const key=current?.name.replace(/\s*동$/u,'').trim().toLocaleLowerCase('ko');
      let message='';
      if(!current)message='층 수는 1~100, 층당 세대 수는 1~30으로 입력해 주세요.';
      else if(!key||current.name.length>80)message='동 이름을 1~80자로 입력해 주세요.';
      else if(names.has(key))message='같은 이름의 동이 있습니다. 동 이름을 확인해 주세요.';
      else if(!current.count&&!current.unsupported)message='저장하려면 동마다 실제 세대가 한 세대 이상 있어야 합니다.';
      if(message){selectBuilding(drafts[index].id);setError(message);return;}
      names.add(key);
    }
    writing.current=true;
    setSaving(true);
    setError('');
    try{
      const changes=createSetupSaveChanges(layouts);
      if(!changes.length){onClose();return;}
      await onBeforeSave?.(changes);
      if(!modal.isConnected)return;
      const {data,error}=await supabase.rpc('save_building_setup_v199',{
        p_project:projectName,p_changes:changes,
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
      <div><h2 id="lw-building-setup-title">{editing?'골구도 수정':'골구도 만들기'}</h2><span>{projectName}</span></div>
      <button type="button" aria-label="골구도 창 닫기" disabled={saving} onClick={onClose}>×</button>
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
            <button type="button" disabled={!layout||draft.unsupported||drafts.length>=500} onClick={()=>addBuilding(true)}>현재 동 복제</button>
            {drafts.length>1&&!draft.originalConfig&&<button type="button" onClick={removeBuilding}>현재 동 제거</button>}
          </div>
          <div className="lw-building-setup-fields">
            <label>동 이름<input ref={nameInput} readOnly={Boolean(draft.originalConfig)} value={draft.name} maxLength={80} placeholder="예: 101동" onChange={event=>updateDraft({name:event.target.value})}/></label>
            <label>기본 세대 타입<input readOnly={Boolean(draft.unsupported)} value={draft.baseType} maxLength={30} placeholder="예: 84A" onChange={event=>updateDraft({baseType:event.target.value.toUpperCase()})}/></label>
            <label>층 수<input type="number" readOnly={Boolean(draft.unsupported)} min={1} max={100} value={draft.floors} onChange={event=>resize('floors',event.target.value)}/></label>
            <label>층당 세대 수<input type="number" readOnly={Boolean(draft.unsupported)} min={1} max={30} value={draft.lines} onChange={event=>resize('lines',event.target.value)}/></label>
          </div>
          {selection&&<div className="lw-building-setup-room">
            <h3>{selectionLabel} 설정 {!singleRoom&&<span>· {selectedCodes.size}칸</span>}</h3>
            <div className="lw-building-setup-fields">
              {selection.floor&&<label>세대 구분<select aria-label="세대 구분" value={selectedKind} onChange={event=>{
                const kind=event.target.value;
                if(kind==='merged')mergeSelectedRooms();
                else updateSelectedRooms({kind});
              }}>
                {selectedKind==='mixed'&&<option value="mixed" disabled>여러 구분</option>}
                <option value="unit">일반 세대</option><option value="piloti">필로티</option><option value="excluded">세대 제외</option>
                <option value="merged" disabled={!mergeable&&selectedKind!=='merged'}>병합</option>
              </select></label>}
              <label>{singleRoom?'이 세대의 타입':'선택 세대 타입'}<input disabled={!selectedTypes.size} maxLength={30} value={typeInput}
                placeholder={mixedTypes?'여러 타입':draft.baseType||'예: 84A'}
                onChange={event=>{setTypeDraft(event.target.value.toUpperCase());setError('');}}
                onKeyDown={event=>{
                  if(event.key==='Enter'&&!event.nativeEvent.isComposing&&typeDraft!==null){
                    event.preventDefault();
                    updateSelectedRooms({type:typeInput.trim()});
                  }
                }}/></label>
            </div>
            <div className="lw-building-setup-room-actions">
              <button type="button" disabled={!selectedTypes.size||typeDraft===null} onClick={()=>updateSelectedRooms({type:typeInput.trim()})}>적용</button>
              {canUnmerge&&<button type="button" onClick={unmergeSelectedRooms}>병합 해제</button>}
            </div>
          </div>}
        </section>
        <section className="lw-building-setup-preview" aria-label="골구도 미리보기">
          <div className="lw-building-setup-preview-title">
            <h3>골구도 미리보기 {layout&&<span>{layout.count}세대</span>}</h3>
            {layout&&!layout.unsupported&&<button type="button" aria-pressed={multiSelect} onClick={()=>setMultiSelect(value=>!value)}>다중 선택</button>}
          </div>
          {layout?.unsupported?<p>이 동은 별도 골구도 형식입니다. 기존 현장관리에서 수정해 주세요.</p>
            :!layout?<p>층 수와 층당 세대 수를 입력해 주세요.</p>:<>
            <p>층·호수 머리글로 전체를 선택하거나, 같은 층의 호를 다중 선택해 병합할 수 있습니다.</p>
            <div className="lw-building-setup-scroll">
              <table aria-label="층별 세대 구성"><tbody>
              {previewFloors.map(({floor,cells})=>{
                return <tr key={floor}><th scope="row"><button type="button" aria-label={floor+'층 전체 선택'}
                  aria-pressed={selection?.floor===floor&&!selection.lines} onClick={()=>chooseSelection({floor})}>{floor}층</button></th>
                  {cells.map(cell=>{
                    const id=cell.unitCode,entry=draft.rooms[id]||standardRoom;
                    const label=entry.kind==='piloti'?'필로티':entry.kind==='excluded'?'제외':entry.type||draft.baseType;
                    const merged=cell.span>1;
                    const roomLabel=merged?id+'~'+getUnitCode(floor,cell.visualEnd)+'호':id+'호';
                    return <td key={cell.visualStart} colSpan={cell.span}><button type="button" data-kind={merged?'merged':entry.kind}
                      style={merged?{'--lw-setup-unit-span':cell.span}:undefined}
                      aria-label={merged?roomLabel+' 병합 세대':roomLabel} title={roomLabel+(label?' · '+label:'')}
                      aria-pressed={highlighted.has(id)} onClick={event=>selectCell(event,floor,cell)}>
                      <strong>{roomLabel}</strong>{(label||merged)&&<span>{label||'병합'}</span>}
                    </button></td>;
                  })}
                </tr>;
              })}
              </tbody>
              <tfoot><tr><th scope="row">호수</th>{layout.lines.map((_,index)=>{
                const line=index+1,label=lineLabel(line);
                return <td key={line}><button type="button" aria-label={label+' 라인 전체 선택'}
                  aria-pressed={selection?.line===line} onClick={()=>chooseSelection({line})}>{label}</button></td>;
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
