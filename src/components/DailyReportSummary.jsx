import { useMemo, useState } from 'react';
import { IconButton } from '@mui/material';
import BarChartOutlined from '@mui/icons-material/BarChartOutlined';
import Close from '@mui/icons-material/Close';
import { dailyReportSummary } from '../utils/dailyReportSummary.js';
import { reportDateFromKey } from '../utils/dailyReportCalendar.js';
import './DailyReportSummary.css';

const views = [['summary', '공정 요약'], ['weekly', '주차별 비교'], ['cross', '교차표']];
const bases = [['process', '공정별', 'D열'], ['job', '구분별', 'B열']];
const number = value => value.toLocaleString('ko-KR');
const share = (value, total) => (100 * value / total).toFixed(1) + '%';
const display = value => value ? number(value) : <span className="drm-zero">–</span>;

function Ranking({ data, rows, current, byJob, select }) {
  const label = byJob ? '구분' : '공정';
  const parts = [...current.breakdown.entries()].sort((a, b) => b[1].total - a[1].total);
  return <>
    <div className="drm-scroll">
      <table className="drm-ranking" aria-label={'월 ' + label + '별 집계'}>
        <thead><tr><th scope="col">{label}</th><th scope="col">투입일</th><th scope="col">누계</th><th scope="col">비중</th></tr></thead>
        <tbody>
          {rows.map(row => <tr key={row.name} data-selected={current === row} onClick={() => select(row.name)}>
            <th scope="row">
              <button type="button" aria-pressed={current === row}>{row.name}</button>
            </th>
            <td>{row.workDays}일</td>
            <td className="drm-count">{number(row.total)}</td>
            <td><div className="drm-ratio">
              <span aria-hidden="true"><i style={{ width: share(row.total, data.total) }} /></span>
              {share(row.total, data.total)}
            </div></td>
          </tr>)}
        </tbody>
        <tfoot><tr><th scope="row">합계</th><td>{data.workDays}일</td><td>{number(data.total)}</td><td>100%</td></tr></tfoot>
      </table>
    </div>
    <section className="drm-detail" aria-live="polite">
      <h3>{current.name} {label} · {byJob ? '공정' : '구분'}별 내역 <b>{number(current.total)}인일</b></h3>
      <dl className="drm-parts">
        {parts.map(([name, part]) => <div key={name}><dt>{name}</dt><dd>{number(part.total)}</dd></div>)}
      </dl>
    </section>
  </>;
}

function Weekly({ data, rows, current, byJob, select, date, onSelectDate }) {
  // A week cell only previews its breakdown. Changing the report date still
  // goes through the editor's unsaved-changes guard.
  const [preview, setPreview] = useState(null);
  const selected = date.getDate();
  const week = preview ?? data.weeks.findIndex(w => w.days.some(d => d?.num === selected));
  return <>
    <div className="drm-scroll">
      <table className="drm-matrix drm-week" aria-label="주차별 투입 비교">
        <thead><tr>
          <th scope="col">{byJob ? '구분' : '공정'}</th>
          {data.weeks.map(({ days }, index) => {
            const range = days.filter(Boolean);
            return <th scope="col" key={index}>{index + 1}주차
              <small>{range[0].num === range.at(-1).num ? '' : range[0].num + '–'}{range.at(-1).num}일</small>
            </th>;
          })}
          <th scope="col">월 누계</th>
        </tr></thead>
        <tbody>
          {rows.map(row => <tr key={row.name} data-selected={current === row}>
            <th scope="row">{row.name}</th>
            {row.weekly.map((value, i) => <td key={i}>
              <button type="button" aria-pressed={current === row && i === week}
                aria-label={row.name + ' ' + (i + 1) + '주차 ' + number(value) + '인일'}
                onClick={() => { select(row.name); setPreview(i); }}>
                {display(value)}
              </button>
            </td>)}
            <td>{number(row.total)}</td>
          </tr>)}
        </tbody>
        <tfoot><tr><th scope="row">합계</th>
          {data.weeks.map((item, i) => <td key={i}>{display(item.total)}</td>)}
          <td>{number(data.total)}</td>
        </tr></tfoot>
      </table>
    </div>
    <section className="drm-detail" aria-live="polite">
      <h3>{current.name} · {week + 1}주차 일별 투입 <b>{number(current.weekly[week])}인일</b></h3>
      <div className="drm-days">
        {data.weeks[week].days.map((cell, i) => cell ? (
          <button type="button" key={cell.key} aria-pressed={cell.num === selected}
            aria-label={cell.num + '일 ' + current.name + ' ' + current.daily[cell.num] + '명 일보 선택'}
            onClick={() => onSelectDate(reportDateFromKey(cell.key))}>
            <span>{cell.num}일 {'일월화수목금토'[i]}</span>
            <strong>{display(current.daily[cell.num])}</strong>
          </button>
        ) : <span key={i} />)}
      </div>
    </section>
  </>;
}

function CrossTable({ data, selection, onSelect }) {
  const column = data.processes.find(p => p.name === selection?.process) || data.processes[0];
  const parts = [...column.breakdown.values()].sort((a, b) => b.total - a.total);
  const current = column.breakdown.get(selection?.job) || parts.find(pair => pair.job !== column.name) || parts[0];
  return <>
    <div className="drm-scroll">
      <table className="drm-matrix drm-cross" aria-label="구분과 공정 교차 집계">
        <thead><tr>
          <th scope="col">구분</th>
          {data.processes.map(row => <th scope="col" key={row.name}>{row.name}</th>)}
          <th scope="col">합계</th>
        </tr></thead>
        <tbody>
          {data.crossRows.map(row => <tr key={row.name} data-selected={current.job === row.name}>
            <th scope="row">{row.name}</th>
            {data.processes.map(({ name }) => {
              const pair = row.breakdown.get(name);
              return <td key={name}>{pair ?
                <button type="button" aria-pressed={pair === current}
                  aria-label={row.name + ' 구분, ' + name + ' 공정 ' + number(pair.total) + '인일'}
                  onClick={() => onSelect({ job: row.name, process: name })}>
                  {number(pair.total)}
                </button> : display(0)}</td>;
            })}
            <td>{number(row.total)}</td>
          </tr>)}
        </tbody>
        <tfoot><tr><th scope="row">합계</th>
          {data.processes.map(row => <td key={row.name}>{number(row.total)}</td>)}
          <td>{number(data.total)}</td>
        </tr></tfoot>
      </table>
    </div>
    <section className="drm-detail" aria-live="polite">
      <h3>{current.job} 구분 → {current.process} 공정 <b>{number(current.total)}인일</b></h3>
      <div className="drm-pair">
        <span>투입일 <b>{current.workDays}일</b></span>
        <span>{column.name} 공정 {number(column.total)}인일 중 <b>{share(current.total, column.total)}</b></span>
      </div>
    </section>
  </>;
}

export default function DailyReportSummary({ month, reports, date, onSelectDate, view, setView, onClose, dirty }) {
  const data = useMemo(() => dailyReportSummary(month, reports), [month, reports]);
  const update = changes => setView(previous => ({ ...previous, ...changes }));
  const byJob = view.basis === 'job';
  const rows = byJob ? data.jobs : data.processes;
  const current = rows.find(row => row.name === view[view.basis]) || rows[0];
  const select = name => update({ [view.basis]: name });
  const props = { data, rows, current, byJob, select };
  return (
    <aside className="daily-card daily-month-summary" id="daily-month-summary" aria-label="출력일보 월 집계"
      onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <header className="daily-head">
        <BarChartOutlined /><h2>월 집계</h2>
        <span>{date.getFullYear()}년 {date.getMonth() + 1}월</span>
        {dirty && <strong>저장 전 포함</strong>}
        <IconButton size="small" aria-label="월 집계 닫기" onClick={onClose}><Close fontSize="small" /></IconButton>
      </header>
      <div className="drm-views" role="group" aria-label="월 집계 보기 전환">
        {views.map(([key, label]) => <button type="button" key={key} aria-pressed={view.mode === key}
          onClick={() => update({ mode: key })}>{label}</button>)}
      </div>
      <div className="drm-body">
        <div className="drm-tools">
          {view.mode === 'cross' ? <b>구분 (B열) → 공정 (D열)</b> :
            <div className="drm-bases" role="group" aria-label="집계 기준">
              {bases.map(([key, label, column]) => <button type="button" key={key} aria-pressed={view.basis === key}
                onClick={() => update({ basis: key })}>{label} <small>{column}</small></button>)}
            </div>}
          <span title="매일 출력일보에 등록된 인원을 합산합니다. 같은 사람이 이틀 출역하면 2인일입니다.">단위 · 인일</span>
        </div>
        <dl className="drm-totals" aria-live="polite">
          <div><dt>월 누계</dt><dd>{number(data.total)}<small>인일</small></dd></div>
          <div><dt>출역일</dt><dd>{data.workDays}<small>일</small></dd></div>
          <div><dt>일평균 인원</dt><dd>{data.average.toFixed(1)}<small>명</small></dd></div>
        </dl>
        {!data.total ? <p className="drm-empty">이 달에 등록된 출력 인원이 없습니다.</p>
          : view.mode === 'cross' ? <CrossTable data={data} selection={view.pair} onSelect={pair => update({ pair })} />
          : view.mode === 'weekly' ? <Weekly {...props} date={date} onSelectDate={onSelectDate} />
          : <Ranking {...props} />}
      </div>
    </aside>
  );
}
