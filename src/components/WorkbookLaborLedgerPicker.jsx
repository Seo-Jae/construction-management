import {useCallback,useEffect,useMemo,useState} from 'react';
import LaborWorkbookGrid from './LaborWorkbookGrid';
import {WorkbookViewProvider} from './WorkbookViewState';
import {WorkbookZoom} from './WorkbookDimensions';
import {laborLedgerMatches} from '../utils/laborWorkbook.js';
import {PROCESS_OPTIONS,workbookView} from '../utils/laborWorkbookViews.js';
import {withCellFormulas} from '../utils/laborWorkbookCells.js';

export default function WorkbookLaborLedgerPicker({popup,state,projectName,author,relatedProcess,onChoose,onClose}){
  const [filter,setFilter]=useState(Boolean(relatedProcess));
  const [zoom,setZoom]=useState(state.sheetSettings?.ledger?.zoom??85);
  const view=useMemo(()=>workbookView(state,'ledger'),[state]);
  const rows=useMemo(()=>withCellFormulas(state,'ledger',view.rows),[state,view]);
  const matches=useCallback(row=>!filter||laborLedgerMatches(row,relatedProcess),[filter,relatedProcess]);
  const count=rows.filter(row=>!row._footer&&matches(row)).length;
  const relatedLabel=PROCESS_OPTIONS.find(option=>option.value===relatedProcess)?.label;
  useEffect(()=>{
    function dismiss(event){
      if(event.key!=='Escape'||event.defaultPrevented)return;
      event.preventDefault();
      onClose();
    }
    popup.addEventListener('keydown',dismiss);
    return ()=>popup.removeEventListener('keydown',dismiss);
  },[popup,onClose]);

  return <WorkbookViewProvider settings={state.sheetSettings}>
    <div className="lw-workspace lw-labor-ledger-picker">
      <header className="sheet-title">
        <div className="sheet-title-content"><strong>내역서 연결</strong><span>{projectName} · {state.month}</span></div>
        <button type="button" onClick={onClose}>닫기</button>
      </header>
      <div className="lw-labor-ledger-picker-controls">
        {relatedLabel&&<label><input type="checkbox" checked={filter} onChange={event=>setFilter(event.target.checked)}/>
          관련 공종만 보기 ({relatedLabel})
        </label>}
        <span role="status">{count}개 품목</span>
        <span>연결할 품목을 더블클릭하거나 선택 후 Enter를 누르세요.</span>
        <WorkbookZoom value={zoom} min={30} step={5} onChange={setZoom}/>
      </div>
      <LaborWorkbookGrid id="ledger" columns={view.columns} rows={rows} rowFilter={matches} onChooseRow={onChoose} editable={false}
        formats={state.formats} zoom={zoom} onZoom={setZoom} popup={popup} month={state.month} projectName={projectName} author={author}/>
    </div>
  </WorkbookViewProvider>;
}