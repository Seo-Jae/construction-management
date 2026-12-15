const selectionNumber=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
export const formatSelectionNumber=value=>selectionNumber.format(value);

export function selectionCellValue(value,numeric){
  if(!numeric||typeof value!=='string')return value;
  const text=value.trim();
  if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text))return value;
  const number=Number(text.replaceAll(',',''));
  return Number.isFinite(number)?number:value;
}

export function summarizeSelection(visitCells){
  let cells=0,count=0,numbers=0,sum=0,correction=0;
  visitCells(value=>{
    cells++;
    if(value==null||value==='')return;
    count++;
    if(typeof value!=='number'||!Number.isFinite(value))return;
    numbers++;
    const adjusted=value-correction;
    const next=sum+adjusted;
    correction=(next-sum)-adjusted;
    sum=next;
  });
  if(cells<2||!count)return null;
  return {count,average:numbers?sum/numbers:null,sum:numbers?sum:null};
}
