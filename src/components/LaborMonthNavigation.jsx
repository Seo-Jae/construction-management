import {useMemo} from 'react';

export function shiftMonth(month, offset) {
  const [year,value]=month.split('-').map(Number), date=new Date(year,value-1+offset,1);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
}
export default function LaborMonthNavigation({month,activeMonth,drafts=[],archives=[],disabled,onChange}) {
  const options=useMemo(()=>{
    const years=[Number(month.slice(0,4)),Number(activeMonth.slice(0,4)),new Date().getFullYear(),...drafts.map(r=>Number(r.month.slice(0,4))),...archives.map(r=>Number(r.month.slice(0,4)))];
    const first=Math.min(...years)-2,last=Math.max(...years)+2;
    return Array.from({length:(last-first+1)*12},(_,i)=>`${first+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`);
  },[month,activeMonth,drafts,archives]);
  const closed=new Set(archives.map(r=>r.month)),saved=new Set(drafts.map(r=>r.month));
  return <div className="lw-month-navigation" role="group" aria-label="작성월 이동">
    <button disabled={disabled} aria-label="이전 월" title="현재 내용 저장 후 이전 월로 이동" onClick={()=>onChange(shiftMonth(month,-1))}>‹</button>
    <select aria-label="작성월" disabled={disabled} value={month} onChange={e=>onChange(e.target.value)}>{options.map(value=><option key={value} value={value}>{Number(value.slice(0,4))}년 {Number(value.slice(5))}월{closed.has(value)?' · 마감본':value===activeMonth?' · 작성 중':saved.has(value)?' · 저장본':''}</option>)}</select>
    <button disabled={disabled} aria-label="다음 월" title="현재 내용 저장 후 다음 월로 이동" onClick={()=>onChange(shiftMonth(month,1))}>›</button>
  </div>;
}
