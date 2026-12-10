import {createPortal} from 'react-dom';

const integer=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:0});
const decimal=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:10});

export default function WorkbookSelectionSummary({target,summary,meta}){
  if(!target||!summary)return null;
  const precision=Number.isInteger(meta?.decimals)?Math.max(0,Math.min(10,meta.decimals)):
    ['accounting','currency'].includes(meta?.numberFormat)?0:null;
  const format=precision===null?decimal:new Intl.NumberFormat('ko-KR',{maximumFractionDigits:precision});
  return createPortal(<div className="lw-selection-summary" role="status" aria-label="선택 범위 요약">
    {summary.average!==null&&<span>평균: <b>{format.format(summary.average)}</b></span>}
    <span>개수: <b>{integer.format(summary.count)}</b></span>
    {summary.sum!==null&&<span>합계: <b>{format.format(summary.sum)}</b></span>}
  </div>,target);
}
