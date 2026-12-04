import { STANDARD_FIELDS, standardIssues } from '../config/laborStatementStandards';

export default function LaborStandardsPanel({ fieldKey, row, cellAddress, selectionCount, canManage, busy, onSelect, onClear, query, onQuery }) {
  const field=STANDARD_FIELDS[fieldKey];
  const issues=standardIssues(row);
  const items=(field?.items||[]).filter(item=>(item.code+' '+item.label).toLowerCase().includes(query.trim().toLowerCase()));
  const fieldDisabled=(fieldKey==='process'&&row.composition==='복합')||(fieldKey?.startsWith('process_')&&row.composition==='단독');
  const otherCodes=['process_a','process_b','process_c'].filter(key=>key!==fieldKey).map(key=>row[key]).filter(Boolean);
  return <aside className="standards-panel" aria-label="당사 기준 선택">
    <div className="standards-heading"><span className="standards-badge">회사 공통</span><h2>당사 기준 선택</h2><div className="standards-target">{cellAddress} <b>{field?.title||'직접 입력 항목'}</b></div></div>
    {field ? <>
      <input className="standards-search" aria-label="기준 코드 또는 명칭 검색" placeholder="코드 또는 명칭 검색" value={query} onChange={event=>onQuery(event.target.value)} />
      <div className="standards-count">{items.length}개 기준 <span>{selectionCount>1?selectionCount+'개 셀에 적용':'선택 셀에 입력'}</span></div>
      {fieldDisabled&&<div className="standards-warning">{row.composition==='단독'?'단독 공종은 C열에서 선택하세요.':'복합공종은 D~F열에서 선택하세요.'}</div>}
      <div className="standards-list">{items.map(item=>{
        const duplicate=fieldKey.startsWith('process_')&&otherCodes.includes(item.code);
        return <button key={item.code} className={'standard-option '+(row[fieldKey]===item.code?'chosen':'')} disabled={!canManage||busy||fieldDisabled||duplicate}
          onClick={()=>onSelect(item.code)} title={duplicate?'이미 선택한 복합공종':item.label}>
          <span className="standard-code">{item.code}</span><span className="standard-label">{item.label}</span><span className="standard-check">{row[fieldKey]===item.code?'✓':duplicate?'사용 중':'＋'}</span>
        </button>;
      })}{!items.length&&<div className="standards-empty">일치하는 기준이 없습니다.</div>}</div>
      <button className="standard-clear" disabled={!canManage||busy} onClick={onClear}>선택 셀 비우기</button>
    </>:<div className="standards-empty">공사위치 · 공종구성 · 공종 셀을 선택하면 해당 기준이 표시됩니다.</div>}
    <div className="standards-row-summary"><strong>현재 행 분류</strong>
      {['location','composition','process','process_a','process_b','process_c'].filter(key=>row[key]).map(key=><div key={key}><span>{STANDARD_FIELDS[key].title}</span><b>{STANDARD_FIELDS[key].items.find(item=>item.code===row[key])?.label||row[key]}</b></div>)}
      {issues.map((issue,i)=><p className="standards-warning" key={i}>{issue.message}</p>)}
    </div>
  </aside>;
}
