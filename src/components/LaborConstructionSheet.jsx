import {excelColumn} from '../utils/laborWorkbookLayout';
import {useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import {readConstructionSource} from '../utils/laborConstructionSource';
import LaborWorkbookRibbon from './LaborWorkbookRibbon';
const EMPTY_ROWS=[];
const LABELS={previous:'전월시공',current:'금월시공',pending:'미시공',working:'작업중',undated:'완료일 미등록',future:'작성월 이후 완료'};
const amount=value=>Number(value).toLocaleString('ko',{maximumFractionDigits:3});
export default function LaborConstructionSheet({projectName,buildingConfigs,month,history,source,onSource,popup,zoom,onZoom}){
  const [data,setData]=useState(source||null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0),[process,setProcess]=useState(''),[building,setBuilding]=useState(''),[query,setQuery]=useState(''),[selected,setSelected]=useState(null);
  const report=useRef(onSource);useEffect(()=>{report.current=onSource;},[onSource]);
  useEffect(()=>{let cancelled=false;async function load(){if(history){setData(source||null);return;}setBusy(true);setError('');await readConstructionSource(supabase,projectName,buildingConfigs,month).then(result=>{if(cancelled)return;setData(result);report.current(result);setProcess(p=>result.processes.includes(p)?p:result.processes[0]||'');}).catch(e=>{if(!cancelled)setError('시공현황을 불러오지 못했습니다: '+e.message);}).finally(()=>{if(!cancelled)setBusy(false);});}load();return()=>{cancelled=true;};},[projectName,buildingConfigs,month,history,source,refresh]);
  const actual=process||data?.processes?.[0]||'';
  const rows=data?.rowsByProcess?.[actual]||EMPTY_ROWS;
  const buildings=useMemo(()=>[...new Set(rows.map(r=>r.building))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})),[rows]);
  const shown=useMemo(()=>rows.filter(r=>(!building||r.building===building)&&(!query||`${r.building} ${r.unit} ${r.unitType}`.includes(query))),[rows,building,query]);
  const groups=useMemo(()=>{const map=new Map();for(const row of shown){if(!map.has(row.building))map.set(row.building,new Map());const floors=map.get(row.building);if(!floors.has(row.floor))floors.set(row.floor,[]);floors.get(row.floor).push(row);}return [...map].map(([name,floors])=>({name,floors:[...floors].sort((a,b)=>b[0]-a[0]),max:Math.max(...[...floors.values()].map(list=>list.length))}));},[shown]);
  const metrics=useMemo(()=>['all','previous','current','remaining'].map(kind=>{const chosen=rows.filter(r=>kind==='all'||kind==='remaining'?kind==='all'||!['previous','current'].includes(r.status):r.status===kind);const missing=chosen.filter(r=>r.quantity==null).length;return {count:chosen.length,quantity:chosen.reduce((t,r)=>t+(r.quantity??0),0),missing};}),[rows]);
  return <div className="lw-construction-sheet"><LaborWorkbookRibbon readonly onRefresh={()=>setRefresh(v=>v+1)} onSearch={setQuery} query={query} onPrint={()=>popup.print()} onFit={()=>onZoom(70)}/><div className="lw-construction-tools"><label>공정선택 <select aria-label="시스템 공정 선택" value={actual} onChange={e=>{setProcess(e.target.value);setSelected(null);}}>{data?.processes.map(p=><option key={p}>{p}</option>)}</select></label><select aria-label="시공현황 동 선택" value={building} onChange={e=>setBuilding(e.target.value)}><option value="">전체 동</option>{buildings.map(b=><option key={b}>{b}</option>)}</select><span>{busy?'시스템 자료 불러오는 중…':history?'마감 당시 시스템 자료':data?'시스템 연결 · '+new Date(data.loadedAt).toLocaleTimeString('ko-KR'):''}</span></div>
    {error&&<div role="alert" className="sheet-error">{error} <button onClick={()=>setRefresh(v=>v+1)}>다시 불러오기</button></div>}
    {!data&&!busy&&<div className="lw-empty">{history?'이 마감본에는 시스템 시공자료가 저장되어 있지 않습니다.':'연결된 시공자료가 없습니다.'}</div>}
    {data&&<div className="lw-construction-scroll"><div className="lw-construction-paper" style={{zoom:zoom/100}}><h2>공종별 시공현황</h2><div className="lw-construction-caption"><strong>{projectName} · {actual}</strong><span>{month.replace('-','년 ')}월</span></div><div className="lw-construction-metrics">{metrics.map((m,i)=><div key={i}><b>{['전체물량','전월누계','금월시공','잔여물량'][i]}</b><strong>{m.missing?'물량 확인 필요':amount(m.quantity)}</strong><span>{m.count.toLocaleString()}세대{m.missing?` · 미등록 ${m.missing}세대`:''}</span></div>)}</div>
    <div className="lw-construction-legend">{Object.entries(LABELS).map(([id,label])=><span key={id}><i className={'lw-state-'+id}/>{label}</span>)}</div>
    {!data.quantityConfigured&&<div className="lw-notice">세대물량 관리에 저장된 물량이 없습니다. 시공상태는 표시하며, 물량을 0으로 처리하지 않습니다.</div>}
    <div className="lw-buildings">{groups.map((group,groupIndex)=><table className="lw-building" key={group.name}><caption>{group.name.replace(/동$/,'')}동</caption><thead><tr><th className="lw-map-row-number"/><th>A</th>{Array.from({length:group.max},(_,i)=><th key={i}>{excelColumn(i+1)}</th>)}</tr></thead><tbody>{group.floors.map(([floor,units],rowIndex)=><tr key={floor}><th className="lw-map-row-number">{groups.slice(0,groupIndex).reduce((n,g)=>n+g.floors.length,0)+rowIndex+1}</th><th>{floor}F</th>{units.map(unit=><td key={unit.id}><button className={'lw-state-'+unit.status} onClick={()=>setSelected(unit)} title={`${unit.unit}호 · ${LABELS[unit.status]} · ${unit.date||'완료일 없음'}`}><b>{unit.unit}호</b><span>{unit.quantity==null?'물량 미등록':amount(unit.quantity)+' '+unit.measurementUnit}</span></button></td>)}{Array.from({length:group.max-units.length},(_,i)=><td key={'empty'+i}/>)}</tr>)}</tbody></table>)}</div>
    {!rows.length&&<div className="lw-empty">현재 현장의 골구도 또는 공정진척 자료가 없습니다.</div>}
    </div></div>}
    {selected&&<div className="lw-source-detail"><b>{selected.building}동 {selected.unit}호 · {selected.unitType}</b><span>{LABELS[selected.status]} · 완료일 {selected.date||'미등록'}</span><span>{selected.quantity==null?selected.missing:amount(selected.quantity)+' '+selected.measurementUnit}</span><button onClick={()=>setSelected(null)}>닫기</button></div>}
  </div>;
}
