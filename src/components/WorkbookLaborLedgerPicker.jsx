import {useCallback,useEffect,useMemo,useState} from 'react';
import LaborWorkbookGrid from './LaborWorkbookGrid';
import {WorkbookViewProvider} from './WorkbookViewState';
import {WorkbookZoom} from './WorkbookDimensions';
import {laborLedgerMatches} from '../utils/laborWorkbook.js';
import {PROCESS_OPTIONS,workbookView} from '../utils/laborWorkbookViews.js';
import {withCellFormulas} from '../utils/laborWorkbookCells.js';

export default function WorkbookLaborLedgerPicker({popup,state,projectName,author,relatedProcess,onChoose,onChooseItems,linkedItemIds,onClose}){
  const [filter,setFilter]=useState(Boolean(relatedProcess));
  const [zoom,setZoom]=useState(state.sheetSettings?.ledger?.zoom??85);
  const [selected,setSelected]=useState(()=>new Set());
  const view=useMemo(()=>workbookView(state,'ledger'),[state]);
  const rows=useMemo(()=>withCellFormulas(state,'ledger',view.rows),[state,view]);
  const matches=useCallback(row=>!filter||laborLedgerMatches(row,relatedProcess),[filter,relatedProcess]);
  const count=rows.filter(row=>!row._footer&&matches(row)).length;
  const relatedLabel=PROCESS_OPTIONS.find(option=>option.value===relatedProcess)?.label;
  const chosen=onChooseItems?rows.filter(row=>selected.has(row.id)&&!linkedItemIds.has(row.id)):[];
  useEffect(()=>{
    function dismiss(event){
      if(event.key!=='Escape'||event.defaultPrevented)return;
      event.preventDefault();
      onClose();
    }
    popup.addEventListener('keydown',dismiss);
    return ()=>popup.removeEventListener('keydown',dismiss);
  },[popup,onClose]);

  function toggleItem(row){
    if(linkedItemIds.has(row.id))return;
    setSelected(current=>{
      const next=new Set(current);
      if(next.has(row.id))next.delete(row.id);
      else next.add(row.id);
      return next;
    });
  }

  function rowHeading(row,label){
    if(row._footer)return label;
    const linked=linkedItemIds.has(row.id);
    const description=[label+'행',row.item_name,row.specification].filter(Boolean).join(' ');
    return <span className="lw-ledger-picker-row-heading">
      <input type="checkbox" checked={selected.has(row.id)&&!linked} disabled={linked}
        aria-label={description+(linked?' 이미 연결됨':' 선택')} title={linked?'이미 연결된 품목입니다':undefined}
        onClick={event=>event.stopPropagation()}
        onKeyDown={event=>{
          if(event.key===' '||event.key==='Enter')event.stopPropagation();
          if(event.key==='Enter'){
            event.preventDefault();
            toggleItem(row);
          }
        }}
        onChange={()=>toggleItem(row)}/>
      <span>{label}</span>
    </span>;
  }

  return <WorkbookViewProvider settings={state.sheetSettings}>
    <div className="lw-workspace lw-labor-ledger-picker">
      <section className="lw-main">
        <header className={'sheet-title'+(relatedLabel?' lw-title-has-tools':'')}>
          <div className="sheet-title-content"><strong>내역서 연결</strong><span>{projectName} · {state.month}</span></div>
          {relatedLabel&&<div className="lw-sheet-tools">
            <label className="lw-labor-ledger-picker-filter">
              <input type="checkbox" checked={filter} onChange={event=>setFilter(event.target.checked)}/>
              관련 공종만 보기 ({relatedLabel})
            </label>
          </div>}
          <div className="sheet-title-actions lw-title-document-actions">
            <button type="button" onClick={onClose}>닫기</button>
          </div>
        </header>
        <LaborWorkbookGrid id="ledger" columns={view.columns} rows={rows} rowFilter={matches}
          onChooseRow={onChooseItems?toggleItem:onChoose} rowHeadingAction={onChooseItems?rowHeading:undefined} editable={false}
          formats={state.formats} zoom={zoom} onZoom={setZoom} popup={popup} month={state.month} projectName={projectName} author={author}/>
      </section>
      <footer className="lw-sheet-footer">
        <div className="lw-labor-ledger-picker-status">
          <span role="status">{count}개 품목</span>
          {onChooseItems?<span role="status">{chosen.length}개 품목 선택</span>:
            <span>품목을 더블클릭하거나 선택 후 Enter를 누르세요.</span>}
        </div>
        {onChooseItems&&<button type="button" className="lw-ledger-picker-apply" disabled={!chosen.length}
          onClick={()=>onChooseItems(chosen)}>선택 품목 추가</button>}
        <WorkbookZoom value={zoom} min={30} step={5} onChange={setZoom}/>
      </footer>
    </div>
  </WorkbookViewProvider>;
}
