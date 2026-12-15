import { COMPOSITE_PROCESS_FIELDS, COMPOSITE_PROCESS_GUIDE, PROCESS_ITEM_GUIDE, PROCESS_STANDARDS, STANDARD_FIELDS, standardIssues } from '../config/laborStatementStandards';

export default function LaborStandardsPanel({ fieldKey, row, cellAddress, canManage, busy, onSelect, onClear, onToggleComposite, query, onQuery }) {
  const field=STANDARD_FIELDS[fieldKey];
  const issues=standardIssues(row);
  const compositionField=fieldKey==='composition';
  const compositePicker=compositionField&&row.composition==='복합'&&onToggleComposite;
  const matches=item=>(item.code+' '+item.label).toLowerCase().includes(query.trim().toLowerCase());
  const items=compositionField?field.items:(field?.items||[]).filter(matches);
  const fieldDisabled=(fieldKey==='process'&&row.composition==='복합')||(fieldKey?.startsWith('process_')&&row.composition==='단독');
  const otherCodes=COMPOSITE_PROCESS_FIELDS.filter(key=>key!==fieldKey).map(key=>row[key]).filter(Boolean);
  const compositeItems=compositePicker?PROCESS_STANDARDS.filter(matches):[];
  return <aside className="standards-panel" aria-label="당사 기준 선택">
    <div className="standards-heading"><span className="standards-badge">회사 공통</span><h2>당사 기준 선택</h2><div className="standards-target">{cellAddress} <b>{field?.title||'직접 입력 항목'}</b></div></div>
    {field ? <>
      {(!compositionField||compositePicker)&&<input className="standards-search" aria-label="기준 코드 또는 명칭 검색" placeholder="코드 또는 명칭 검색" value={query} onChange={event=>onQuery(event.target.value)} />}
      {!compositionField&&<div className="standards-count">{items.length}개 기준</div>}
      {(compositionField||COMPOSITE_PROCESS_FIELDS.includes(fieldKey))&&<p className="standards-guide">{PROCESS_ITEM_GUIDE}</p>}
      {fieldDisabled&&<div className="standards-warning">{row.composition==='단독'?'단독 공종은 C열에서 선택하세요.':'복합공종은 D~F열에서 선택하세요.'}</div>}
      <div className={compositePicker?'standards-composition-options':'standards-list'}>{items.map(item=>{
        const duplicate=fieldKey.startsWith('process_')&&otherCodes.includes(item.code);
        return <button key={item.code} className={'standard-option '+(row[fieldKey]===item.code?'chosen':'')} disabled={!canManage||busy||fieldDisabled||duplicate}
          onClick={()=>onSelect(item.code)} title={duplicate?'이미 선택한 복합공종':item.label}>
          <span className="standard-code">{item.code}</span><span className="standard-label">{item.label}</span><span className="standard-check">{row[fieldKey]===item.code?'✓':duplicate?'사용 중':'＋'}</span>
        </button>;
      })}{!items.length&&<div className="standards-empty">일치하는 기준이 없습니다.</div>}</div>
      {compositePicker&&<>
        <div className="standards-count" title={COMPOSITE_PROCESS_GUIDE}>복합공종 {otherCodes.length}/3개 선택 · 2~3개 필요</div>
        <div className="standards-list" role="group" aria-label="복합공종 선택">
          {compositeItems.map(item=>{
            const selected=otherCodes.includes(item.code);
            return <button type="button" key={item.code} className={'standard-option '+(selected?'chosen':'')}
              aria-pressed={selected} disabled={!canManage||busy||(!selected&&otherCodes.length===3)}
              onClick={()=>onToggleComposite(item.code)}>
              <span className="standard-code">{item.code}</span><span className="standard-label">{item.label}</span><span className="standard-check" aria-hidden="true">{selected?'✓':'＋'}</span>
            </button>;
          })}
          {!compositeItems.length&&<div className="standards-empty">일치하는 공종이 없습니다.</div>}
        </div>
      </>}
      {compositionField&&row.composition==='복합'&&otherCodes.length>1&&<div className="standards-count">단독으로 바꾸면 첫 번째 공종을 사용합니다.</div>}
      <button className="standard-clear" disabled={!canManage||busy} onClick={onClear}>선택 셀 비우기</button>
    </>:<div className="standards-empty">공사위치 · 공종구성 · 공종 셀을 선택하면 해당 기준이 표시됩니다.</div>}
    {issues.length>0&&<div className="standards-issues" aria-label="분류 확인">
      {issues.map((issue,i)=><p className="standards-warning" key={i}>{issue.message}</p>)}
    </div>}
  </aside>;
}
