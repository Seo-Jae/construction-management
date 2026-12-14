import {useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {currentMonth} from '../utils/laborWorkbook';

const FUTURE_MONTHS=18;
const PICK_MONTH='pick-month';
const formatMonth=(year,month)=>`${year}-${String(month).padStart(2,'0')}`;

function shiftMonth(month,offset){
  const [year,value]=month.split('-').map(Number);
  const date=new Date(year,value-1+offset,1);
  return formatMonth(date.getFullYear(),date.getMonth()+1);
}

export default function LaborMonthNavigation({popup,month,activeMonth,drafts=[],archives=[],unconfigured=false,disabled,onChange}){
  const picker=useRef(null);
  const yearInput=useRef(null);
  const pickerTitle=useId();
  const [year,setYear]=useState('');
  const today=currentMonth();
  const closed=new Set(archives.map(row=>row.month));
  const latestClosed=[...closed].sort().at(-1);
  const limit=shiftMonth(activeMonth>today?activeMonth:today,FUTURE_MONTHS);
  const saved=new Set(drafts.map(row=>row.month));
  const lastYear=Math.max(...[limit,...saved,...closed].map(value=>Number(value.slice(0,4))));
  const selected=unconfigured?'':month;
  const canOpen=value=>closed.has(value)||(!unconfigured&&value===activeMonth)||
    ((!latestClosed||value>latestClosed)&&(value<=limit||saved.has(value)));
  const earlierMonths=[...closed,...saved].filter(value=>value<activeMonth);
  const months=unconfigured?[]:[...new Set([...earlierMonths,activeMonth,month])].sort();
  const previous=months.findLast(value=>value<month&&canOpen(value));
  const next=months.find(value=>value>month&&canOpen(value));
  const status=value=>closed.has(value)?'마감본':!unconfigured&&value===activeMonth?'작성 중':saved.has(value)?'저장본':'';
  const calendarYear=Number(year);
  const validYear=Number.isInteger(calendarYear)&&calendarYear>=1000&&calendarYear<=lastYear;

  function openPicker(){
    setYear((selected||today).slice(0,4));
    picker.current.showModal();
    yearInput.current.focus();
  }

  return <>
    <div className="lw-month-navigation" role="group" aria-label="작성월 이동">
      <button type="button" disabled={disabled||!previous} aria-label="이전 월" onClick={()=>onChange(previous)}>‹</button>
      {unconfigured?<button type="button" className="lw-month-choose" aria-haspopup="dialog" disabled={disabled} onClick={openPicker}>
        다른 연월 선택 <span aria-hidden="true">▾</span>
      </button>:<select aria-label="작성월" disabled={disabled} value={selected} onChange={event=>{
        const value=event.target.value;
        if(value===PICK_MONTH)openPicker();
        else onChange(value);
      }}>
        {months.map(value=>{
          const [optionYear,optionMonth]=value.split('-');
          const label=status(value);
          return <option key={value} value={value} disabled={!canOpen(value)}>{optionYear}년 {optionMonth}월{label?' · '+label:''}</option>;
        })}
        <option value={PICK_MONTH}>다른 연월 선택</option>
      </select>}
      <button type="button" disabled={disabled||!next} aria-label="다음 월" onClick={()=>onChange(next)}>›</button>
    </div>
    {createPortal(<dialog ref={picker} className="lw-month-picker" aria-labelledby={pickerTitle}>
      <header className="lw-month-picker-header">
        <h2 id={pickerTitle}>연월 선택</h2>
        <button type="button" aria-label="닫기" onClick={()=>picker.current.close()}>×</button>
      </header>
      <div className="lw-month-picker-body">
        <div className="lw-month-picker-year">
          <button type="button" aria-label="이전 연도" disabled={disabled||!validYear||calendarYear===1000}
            onClick={()=>setYear(String(calendarYear-1))}>‹</button>
          <label>
            <input ref={yearInput} aria-label="연도" type="number" min={1000} max={lastYear} step={1}
              value={year} onChange={event=>setYear(event.target.value)}/>
            <span aria-hidden="true">년</span>
          </label>
          <button type="button" aria-label="다음 연도" disabled={disabled||!validYear||calendarYear===lastYear}
            onClick={()=>setYear(String(calendarYear+1))}>›</button>
        </div>
        <div className="lw-month-picker-months" role="group" aria-label="월">
          {Array.from({length:12},(_,index)=>{
            const value=formatMonth(calendarYear,index+1);
            const label=status(value);
            return <button key={index} type="button" aria-pressed={value===selected}
              disabled={disabled||!validYear||!canOpen(value)} onClick={()=>{picker.current.close();onChange(value);}}>
              {index+1}월{label&&<small data-status={label}>{label}</small>}
            </button>;
          })}
        </div>
      </div>
    </dialog>,popup.document.body)}
  </>;
}
