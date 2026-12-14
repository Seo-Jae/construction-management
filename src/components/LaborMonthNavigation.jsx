import {useId,useRef,useState} from 'react';
import {currentMonth} from '../utils/laborWorkbook';

const FUTURE_MONTHS=18;
const PICK_MONTH='pick-month';
const formatMonth=(year,month)=>`${year}-${String(month).padStart(2,'0')}`;

function shiftMonth(month,offset){
  const [year,value]=month.split('-').map(Number);
  const date=new Date(year,value-1+offset,1);
  return formatMonth(date.getFullYear(),date.getMonth()+1);
}

export default function LaborMonthNavigation({month,activeMonth,drafts=[],archives=[],unconfigured=false,disabled,onChange}){
  const picker=useRef(null);
  const pickerTitle=useId();
  const [year,setYear]=useState('');
  const today=currentMonth();
  const closed=new Set(archives.map(row=>row.month));
  const latestClosed=[...closed].sort().at(-1);
  const beforeFirstClose=!unconfigured&&!latestClosed;
  const listStart=beforeFirstClose?activeMonth:today;
  const limit=shiftMonth(listStart,FUTURE_MONTHS);
  const saved=new Set(drafts.map(row=>row.month));
  const accessibleDrafts=beforeFirstClose?[...saved]:[];
  const lastYear=Math.max(...[limit,activeMonth,latestClosed||limit,...accessibleDrafts].map(value=>Number(value.slice(0,4))));
  const selected=unconfigured?'':month;
  const options=new Set(unconfigured?[]:[activeMonth,month,...accessibleDrafts]);
  const canOpen=value=>closed.has(value)||(!unconfigured&&value===activeMonth)||
    (beforeFirstClose&&saved.has(value))||((!latestClosed||value>latestClosed)&&value<=limit);

  for(let offset=0;offset<=FUTURE_MONTHS;offset++){
    const value=shiftMonth(listStart,offset);
    if((unconfigured||value>=activeMonth)&&canOpen(value))options.add(value);
  }
  const months=[...options].sort();
  const previous=months.findLast(value=>value<month);
  const next=months.find(value=>value>month);
  const status=value=>closed.has(value)?'마감본':!unconfigured&&value===activeMonth?'작성 중':saved.has(value)?'저장본':'';
  const calendarYear=Number(year);
  const validYear=Number.isInteger(calendarYear)&&calendarYear>=1000&&calendarYear<=lastYear;

  function select(value){
    if(value===PICK_MONTH){
      setYear((selected||today).slice(0,4));
      picker.current.showModal();
      return;
    }
    onChange(value);
  }

  return <div className="lw-month-navigation" role="group" aria-label="작성월 이동">
    <button type="button" disabled={disabled||!previous} aria-label="이전 월" onClick={()=>onChange(previous)}>‹</button>
    <select aria-label="작성월" disabled={disabled} value={selected} onChange={event=>select(event.target.value)}>
      {unconfigured&&<option value="" disabled>시작월 선택</option>}
      {months.map(value=>{
        const [optionYear,optionMonth]=value.split('-');
        const label=status(value);
        return <option key={value} value={value}>{optionYear}년 {optionMonth}월{label?' · '+label:''}</option>;
      })}
      <option value={PICK_MONTH}>다른 연월 선택…</option>
    </select>
    <button type="button" disabled={disabled||!next} aria-label="다음 월" onClick={()=>onChange(next)}>›</button>
    <dialog ref={picker} className="lw-month-picker" aria-modal="true" aria-labelledby={pickerTitle}>
      <h2 id={pickerTitle}>연월 선택</h2>
      <div className="lw-month-picker-year">
        <button type="button" aria-label="이전 연도" disabled={!validYear||calendarYear===1000} onClick={()=>setYear(String(calendarYear-1))}>‹</button>
        <input aria-label="연도" type="number" min={1000} max={lastYear} step={1} value={year} onChange={event=>setYear(event.target.value)}/>
        <button type="button" aria-label="다음 연도" disabled={!validYear||calendarYear===lastYear} onClick={()=>setYear(String(calendarYear+1))}>›</button>
      </div>
      <div className="lw-month-picker-months">
        {Array.from({length:12},(_,index)=>{
          const value=formatMonth(calendarYear,index+1);
          const label=status(value);
          return <button key={index} type="button" aria-pressed={value===selected} disabled={disabled||!validYear||!canOpen(value)}
            onClick={()=>{picker.current.close();onChange(value);}}>
            {index+1}월{label&&<small>{label}</small>}
          </button>;
        })}
      </div>
      <button type="button" className="lw-month-picker-close" onClick={()=>picker.current.close()}>닫기</button>
    </dialog>
  </div>;
}
