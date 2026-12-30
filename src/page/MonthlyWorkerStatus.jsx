import { useWorkLoading } from '../hooks/useWorkLoading.js';
import { useMemo, useState } from 'react';
import { Alert, Button, IconButton } from '@mui/material';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import { useWorkforceDirectory } from '../hooks/useWorkforceDirectory.js';
import RestartAlt from '@mui/icons-material/RestartAlt';
import TableChartOutlined from '@mui/icons-material/TableChartOutlined';
import { WorkerName, WorkforceCounts, WorkerSearch, WorkforceMonth, WorkforcePanel, WorkforceTitle } from '../components/WorkforceView.jsx';
import { formatYYMMDD } from '../utils/dailyReportCalendar.js';
import { buildMonth, normalizeSearch, workforceCounts } from '../utils/workforceAttendance.js';

const weekdays = [...'일월화수목금토'];
const dayStyle = (day, today) => [
  day.weekDay === 0 ? 'wf-sun' : day.weekDay === 6 ? 'wf-sat' : '',
  day.key === today ? 'wf-today' : '',
].join(' ');

function WorkerCalendar({ worker, days, today, year, month, onClose }) {
  const dates = [...worker.days];
  return (
    <WorkforcePanel title="근로자 출역 상세" icon={<CalendarMonthOutlined />} onClose={onClose}>
      <div className="wf-id"><strong><WorkerName worker={worker} /></strong>{worker.job}<b className="wf-end">{dates.length}일</b></div>
      <h3>{year}년 {month}월</h3>
      <div className="wf-calendar">
        {weekdays.map((label, i) => <b key={label} className={dayStyle({ weekDay: i }, today)}>{label}</b>)}
        {days.map(day => {
          const worked = worker.days.has(day.num);
          return (
            <span key={day.key} style={day.num === 1 ? { gridColumnStart: day.weekDay + 1 } : undefined}
              aria-current={day.key === today ? 'date' : undefined}
              className={dayStyle(day, today) + (worked ? ' wf-worked' : '')}>
              {day.num}{worked && <span className="wf-sr">일 출역</span>}
            </span>
          );
        })}
      </div>
      <div className="wf-legend"><span>출역일</span>{days.some(d => d.key === today) && <span>오늘</span>}</div>
      <dl className="wf-facts">
        <dt>첫 투입일</dt><dd>{month}월 {dates[0]}일</dd>
        <dt>최근 투입일</dt><dd>{month}월 {dates.at(-1)}일</dd>
      </dl>
    </WorkforcePanel>
  );
}

export default function MonthlyWorkerStatus({
  projectName, savedData, viewYear, viewMonth, handleGoToMonth, todayMidnight,
}) {
  const [name, setName] = useState('');
  const [job, setJob] = useState('');
  const [selected, setSelected] = useState(null);
  const directory = useWorkforceDirectory(projectName, 'monthly');
  useWorkLoading(directory.loading);
  const today = formatYYMMDD(todayMidnight);
  const month = viewMonth + 1;
  const { days, workers } = useMemo(() => buildMonth(viewYear, viewMonth, savedData, directory.index, projectName),
    [viewYear, viewMonth, savedData, directory.index, projectName]);
  const names = useMemo(() => [...new Set(workers.map(w => w.name))].sort((a, b) => a.localeCompare(b, 'ko')), [workers]);
  const jobs = useMemo(() => [...new Set(workers.map(w => w.job))], [workers]);
  const rows = useMemo(() => workers.filter(w =>
    normalizeSearch(w.name).includes(normalizeSearch(name)) && normalizeSearch(w.job).includes(normalizeSearch(job))
  ), [workers, name, job]);
  const totals = useMemo(() => {
    const counts = days.map(() => 0);
    for (const worker of rows) for (const day of worker.days) counts[day - 1]++;
    return counts;
  }, [rows, days]);
  const counts = workforceCounts(rows);
  const total = totals.reduce((sum, count) => sum + count, 0);
  const worker = rows.find(w => w.key === selected);
  const day = days.find(d => d.num === selected);
  const toggle = key => setSelected(prev => prev === key ? null : key);
  const close = () => setSelected(null);

  return (
    <div className="wf-page wf-monthly">
      <WorkforceTitle title="금월 투입 현황" project={projectName}>
        <WorkforceMonth value={viewYear + '-' + String(month).padStart(2, '0')} onChange={value => {
          const [y, m] = value.split('-').map(Number);
          close();
          handleGoToMonth(y, m - 1);
        }} />
      </WorkforceTitle>
      <div className="wf-toolbar">
        {directory.loading ? <span role="status">근로자 확인 중…</span> : directory.error ?
          <Alert severity="warning" action={<Button onClick={directory.reload}>다시 조회</Button>}>근로자DB 조회 실패 · 실인원 확인 불가</Alert> :
          <WorkforceCounts counts={counts} filtered={!!(name || job)}>
            <span>{name || job ? '조회 누계' : '월 누계'} <b>{total.toLocaleString()}인일</b></span>
          </WorkforceCounts>}
        <div className="wf-search wf-end">
          <WorkerSearch label="성명 검색" options={names} value={name} onChange={setName} />
          <WorkerSearch label="직종 검색" options={jobs} value={job} onChange={setJob} />
          <IconButton size="small" aria-label="조회 조건 초기화" onClick={() => { setName(''); setJob(''); close(); }}><RestartAlt /></IconButton>
        </div>
      </div>
      <div className="wf-split">
        <section className="wf-card">
          <header className="wf-head"><TableChartOutlined /><h2>일별 투입 현황</h2>
            {directory.index && <span className="wf-sources">근로자DB {counts.database}명 · 현장 계약 등록부 {counts.contract}명</span>}
            <span className="wf-end">투입일 <b>{totals.filter(Boolean).length}일</b></span>
          </header>
          <div className="wf-grid">
            <table className="wf-table wf-month" aria-label="금월 근로자별 일별 투입 현황"
              style={{ minWidth: 'calc(var(--wf-job) + var(--wf-person) + var(--wf-sum) + ' + days.length + ' * var(--wf-day))' }}>
              <colgroup><col className="wf-job" /><col className="wf-person" /><col span={days.length} /><col className="wf-sum" /></colgroup>
              <thead><tr>
                <th className="wf-job">직종</th><th className="wf-person">성명</th>
                {days.map(d => (
                  <th key={d.key} className={dayStyle(d, today)} aria-current={d.key === today ? 'date' : undefined}>
                    <button type="button" aria-label={d.num + '일 투입 명단'} aria-pressed={day === d}
                      onClick={() => toggle(d.num)}>{d.num}<small>{weekdays[d.weekDay]}</small></button>
                  </th>
                ))}
                <th className="wf-sum">합계</th>
              </tr></thead>
              <tbody>
                {rows.map(w => (
                  <tr key={w.key} data-selected={worker === w} onClick={() => toggle(w.key)}>
                    <td className="wf-job">{w.job}</td>
                    <th className="wf-person" scope="row"><button type="button" aria-expanded={worker === w}><WorkerName worker={w} /></button></th>
                    {days.map(d => <td className={dayStyle(d, today)} key={d.key}>{w.days.has(d.num) ? 1 : ''}</td>)}
                    <td className="wf-sum">{w.days.size}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td className="wf-empty" colSpan={days.length + 3}>
                  {workers.length ? '검색 조건에 맞는 근로자가 없습니다.' : '해당 월에 등록된 근로자가 없습니다.'}
                </td></tr>}
              </tbody>
              <tfoot><tr>
                <th colSpan={2} className="wf-fixed">일별 소계</th>
                {totals.map((count, i) => <td key={days[i].key}>{count || (days[i].key > today ? '' : '–')}</td>)}
                <td className="wf-sum">{total.toLocaleString()}</td>
              </tr></tfoot>
            </table>
          </div>
        </section>
        {worker && <WorkerCalendar worker={worker} days={days} month={month} year={viewYear} today={today} onClose={close} />}
        {day && (
          <WorkforcePanel title="일별 투입 명단" icon={<GroupsOutlined />} onClose={close}>
            <div className="wf-id">{month}월 {day.num}일 ({weekdays[day.weekDay]})<b className="wf-end">{totals[day.num - 1]}건</b></div>
            {rows.filter(w => w.days.has(day.num)).map(w => (
              <button type="button" key={w.key} className="wf-roster" onClick={() => toggle(w.key)}>
                <span>{w.job}</span><b><WorkerName worker={w} /></b><CalendarMonthOutlined />
              </button>
            ))}
            {!totals[day.num - 1] && <p className="wf-empty">해당하는 투입 인원이 없습니다.</p>}
          </WorkforcePanel>
        )}
      </div>
    </div>
  );
}
