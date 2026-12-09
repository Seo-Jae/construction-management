import {constructionGroups, constructionPaymentProcess, constructionAssignmentKey} from '../utils/laborConstructionLayout';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {Fragment,useEffect,useMemo,useState} from 'react';
import LaborWorkbookRibbon from './LaborWorkbookRibbon';
const EMPTY_ROWS=[];
const LABELS={previous:'전월시공',current:'금월시공',pending:'미시공',working:'작업중',undated:'완료일 미등록',future:'작성월 이후 완료'};
const amount=value=>Number(value).toLocaleString('ko',{maximumFractionDigits:3});
export default function LaborConstructionSheet({projectName,buildingConfigs,month,history,source,loadSource,popup,zoom,onZoom,teams,assignments,editable,onAssign,onPayment,onManageTeams}){
  const [data,setData]=useState(source||null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0),[process,setProcess]=useState(''),[building,setBuilding]=useState(''),[query,setQuery]=useState(''),[selected,setSelected]=useState(null);
  useEffect(()=>{
    let cancelled=false;
    setSelected(null);
    setError('');
    if(history){setData(source||null);setBusy(false);return;}
    setData(current=>current?.month===month?current:null);
    setBusy(true);
    loadSource().then(result=>{
      if(cancelled)return;
      setData(result);
      setProcess(value=>result.processes.includes(value)?value:'');
    }).catch(error=>{
      if(!cancelled)setError('시공현황을 불러오지 못했습니다: '+error.message);
    }).finally(()=>{if(!cancelled)setBusy(false);});
    return()=>{cancelled=true;};
  },[projectName,buildingConfigs,month,history,source,refresh]);
  function refreshSource(){
    if(history)return;
    loadSource(true).catch(()=>{});
    setRefresh(value=>value+1);
  }
  function openUnit(event,unit){
    const rect=event.currentTarget.getBoundingClientRect();
    const width=Math.min(270,popup.innerWidth-16);
    const left=rect.right+width+8<=popup.innerWidth?rect.right+6:rect.left-width-6;
    setSelected({unit,left:Math.max(8,left),top:Math.max(8,Math.min(rect.top,popup.innerHeight-235)),width});
  }
  useEffect(()=>{
    if(!selected)return;
    const dismiss=event=>{if(event.type==='resize'||event.key==='Escape')setSelected(null);};
    popup.addEventListener('keydown',dismiss);
    popup.addEventListener('resize',dismiss);
    return()=>{popup.removeEventListener('keydown',dismiss);popup.removeEventListener('resize',dismiss);};
  },[popup,selected]);
  const actual=process||data?.processes?.[0]||'';
  const teamOptions=teams.filter(team=>team.process===constructionPaymentProcess(actual)&&team.name?.trim());
  const assigned=selected?assignments?.[constructionAssignmentKey(selected.unit,actual)]||'':'';
  const rows=data?.rowsByProcess?.[actual]||EMPTY_ROWS;
  const buildings=useMemo(()=>[...new Set(rows.map(r=>r.building))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})),[rows]);
  const shown=useMemo(()=>rows.filter(r=>(!building||r.building===building)&&(!query||`${r.building} ${r.unit} ${r.unitType}`.includes(query))),[rows,building,query]);
  const groups=useMemo(()=>{
    let start=0;
    return constructionGroups(shown,buildingConfigs).map(group=>{
      const positioned={...group,start};
      start+=group.max+2;
      return positioned;
    });
  },[shown,buildingConfigs]);
  const maxFloor=Math.max(0,...groups.map(group=>group.floors.length));
  const columnCount=Math.max(1,groups.reduce((count,group)=>count+group.max+2,0)-1);
  const metrics=useMemo(()=>['all','previous','current','remaining'].map(kind=>{const chosen=rows.filter(r=>kind==='all'||kind==='remaining'?kind==='all'||!['previous','current'].includes(r.status):r.status===kind);const missing=chosen.filter(r=>r.quantity==null).length;return {count:chosen.length,quantity:chosen.reduce((t,r)=>t+(r.quantity??0),0),missing};}),[rows]);
  return <div className="lw-construction-sheet"><LaborWorkbookRibbon readonly onRefresh={history?undefined:refreshSource} onSearch={value=>{setQuery(value);setSelected(null);}} query={query} onPrint={()=>popup.print()} onFit={()=>onZoom(70)}/><div className="lw-construction-tools"><label>공정선택 <select aria-label="시스템 공정 선택" value={actual} onChange={e=>{setProcess(e.target.value);setSelected(null);}}>{data?.processes.map(p=><option key={p}>{p}</option>)}</select></label><select aria-label="시공현황 동 선택" value={building} onChange={e=>{setBuilding(e.target.value);setSelected(null);}}><option value="">전체 동</option>{buildings.map(b=><option key={b}>{b}</option>)}</select><span>{busy?'시스템 자료 불러오는 중…':history?'마감 당시 시스템 자료':data?'시스템 연결 · '+new Date(data.loadedAt).toLocaleTimeString('ko-KR'):''}</span></div>
    {error&&<div role="alert" className="sheet-error">{error} <button onClick={refreshSource}>다시 불러오기</button></div>}
    {!data&&!busy&&<div className="lw-empty">{history?'이 마감본에는 시스템 시공자료가 저장되어 있지 않습니다.':'연결된 시공자료가 없습니다.'}</div>}
    {data&&<div className="lw-construction-scroll" onScroll={()=>setSelected(null)}>
      <div className="lw-construction-grid" style={{zoom:zoom/100}}>
        <table aria-label="공종별 시공현황 골구도">
          <colgroup>
            <col className="lw-map-index"/>
            {groups.flatMap((group,index)=>[
              ...(index?[<col key={group.name+'-gap'} className="lw-map-gap"/>]:[]),
              <col key={group.name+'-floor'} className="lw-map-index"/>,
              ...Array.from({length:group.max},(_,i)=><col key={group.name+'-'+i}/>),
            ])}
          </colgroup>
          <thead>
            <tr className="lw-construction-letters">
              <th className="lw-construction-row-index" aria-label="행 번호"/>
              {Array.from({length:columnCount},(_,i)=><th key={i} scope="col" className={i===0?'lw-construction-first-column':undefined}>{excelColumn(i)}</th>)}
            </tr>
            <tr><th className="lw-construction-row-index" scope="row">1</th><td colSpan={columnCount} className="lw-construction-sheet-title"><h2>공종별 시공현황</h2></td></tr>
            <tr><th className="lw-construction-row-index" scope="row">2</th><td colSpan={columnCount}><div className="lw-construction-caption"><strong>{projectName} · {actual}</strong><span>{month.replace('-','년 ')}월</span></div></td></tr>
            <tr><th className="lw-construction-row-index" scope="row">3</th><td colSpan={columnCount}><div className="lw-construction-metrics">{metrics.map((m,i)=><div key={i}><b>{['전체물량','전월누계','금월시공','잔여물량'][i]}</b><strong>{m.missing?'물량 확인 필요':amount(m.quantity)}</strong><span>{m.count.toLocaleString()}세대{m.missing?` · 미등록 ${m.missing}세대`:''}</span></div>)}</div></td></tr>
            <tr><th className="lw-construction-row-index" scope="row">4</th><td colSpan={columnCount}><div className="lw-construction-legend">{Object.entries(LABELS).map(([id,label])=><span key={id}><i className={'lw-state-'+id}/>{label}</span>)}</div></td></tr>
          </thead>
          <tbody>
            {Array.from({length:maxFloor},(_,index)=>{
              const floor=maxFloor-index;
              return <tr key={floor}>
                <th scope="row" className="lw-construction-row-index">{index+5}</th>
                {groups.map((group,groupIndex)=>{
                  const cells=group.floors[group.floors.length-floor]?.[1];
                  const first=groupIndex===0?'lw-construction-first-column':'';
                  return <Fragment key={group.name}>
                    {groupIndex>0&&<td className="lw-map-empty"/>}
                    <td className={cells?`lw-construction-floor ${first}`:`lw-map-empty ${first}`}>{cells?`${floor}F`:''}</td>
                    {cells?cells.map(cell=>{
                      const unit=cell.record;
                      const address=excelColumn(group.start+cell.visualStart)+(index+5);
                      return <td key={cell.visualStart} colSpan={cell.span} className={cell.type==='piloti'?'lw-piloti':unit?'lw-construction-unit':'lw-map-empty'}>
                        {cell.type==='piloti'?<span>필로티</span>:unit?<button className={'lw-state-'+unit.status} aria-expanded={selected?.unit.id===unit.id} onClick={event=>selected?.unit.id===unit.id?setSelected(null):openUnit(event,unit)} title={`${address} · ${unit.unit}호 · ${LABELS[unit.status]} · ${unit.date||'완료일 없음'}`}>{unit.quantity==null?'물량 미등록':amount(unit.quantity)+' '+unit.measurementUnit}</button>:null}
                      </td>;
                    }):<td colSpan={group.max} className="lw-map-empty"/>}
                  </Fragment>;
                })}
              </tr>;
            })}
            {groups.length>0&&<tr className="lw-construction-building-names"><th scope="row" className="lw-construction-row-index">{maxFloor+5}</th>{groups.map((group,index)=><Fragment key={group.name}>{index>0&&<td className="lw-map-empty"/>}<td colSpan={group.max+1}>{group.name.replace(/동$/,'')}동</td></Fragment>)}</tr>}
          </tbody>
        </table>
        {!data.quantityConfigured&&<div className="lw-notice">세대물량 관리에 저장된 물량이 없습니다. 시공상태는 표시하며, 물량을 0으로 처리하지 않습니다.</div>}
        {!rows.length&&<div className="lw-empty">현재 현장의 골구도 또는 공정진척 자료가 없습니다.</div>}
      </div>
    </div>}
    {selected&&<aside className="lw-map-popover" aria-label="세대 시공 정보" style={{left:selected.left,top:selected.top,width:selected.width}}>
      <header><strong>{selected.unit.building} {selected.unit.unit}호</strong><button aria-label="세대 정보 닫기" onClick={()=>setSelected(null)}>×</button></header>
      <div>{selected.unit.unitType} · {LABELS[selected.unit.status]}</div>
      <div>완료일 {selected.unit.date||'미등록'}</div>
      <div>물량 {selected.unit.quantity==null?'미등록':amount(selected.unit.quantity)+' '+selected.unit.measurementUnit}</div>
      {constructionPaymentProcess(actual)&&<label>시공팀 <select value={assigned} disabled={!editable||!teamOptions.length}
        onChange={event=>onAssign(selected.unit,actual,event.target.value)}>
        <option value="">{teamOptions.length?'미지정':'등록된 팀 없음'}</option>
        {teamOptions.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}
      </select></label>}
      {editable&&constructionPaymentProcess(actual)&&<button onClick={()=>onManageTeams(actual)}>시공팀 관리</button>}
      {editable&&assigned&&selected.unit.status==='current'&&selected.unit.quantity!=null&&
        <button onClick={()=>onPayment(selected.unit,actual,assigned)}>노무지급 행 만들기</button>}
    </aside>}
  </div>;
}
