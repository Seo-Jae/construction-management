import {createPortal} from 'react-dom';
import {formatSelectionNumber} from '../utils/workbookSelectionSummary';

export default function WorkbookSelectionSummary({target,summary}){
  if(!target||!summary)return null;
  return createPortal(<div className="lw-selection-summary" role="status" aria-label="선택 범위 요약">
    {summary.average!==null&&<span>평균: <b>{formatSelectionNumber(summary.average)}</b></span>}
    <span>개수: <b>{formatSelectionNumber(summary.count)}</b></span>
    {summary.sum!==null&&<span>합계: <b>{formatSelectionNumber(summary.sum)}</b></span>}
  </div>,target);
}
