import { useEffect, useMemo, useState } from 'react';
import { Alert, CircularProgress, IconButton } from '@mui/material';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import History from '@mui/icons-material/History';
import Refresh from '@mui/icons-material/Refresh';
import TableChartOutlined from '@mui/icons-material/TableChartOutlined';
import { supabase } from '../supabaseClient';
import { WorkerSearch, WorkforceFilters, WorkforcePanel, WorkforceTitle } from '../components/WorkforceView.jsx';
import { buildCumulative, durationGroup, normalizeSearch, recentMonths, totalDays } from '../utils/workforceAttendance.js';

const allProjects = '전체현장';
const filters = [['all', '전체'], ['10', '10개월'], ['11', '11개월'], ['12', '12개월'], ['over', '초과자']];
const monthLabel = month => month.slice(0, 4) + '년 ' + Number(month.slice(5)) + '월';

async function loadAttendance(scope, signal) {
  if (!scope) throw new Error('담당자 현장정보를 확인하지 못했습니다.');
  const reports = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let query = supabase.from('daily_reports').select('project_name, date, workers')
      .order('date').order('project_name').range(from, from + size - 1);
    if (scope !== allProjects) query = query.eq('project_name', scope);
    const { data, error } = await query.abortSignal(signal);
    if (error) throw error;
    reports.push(...data);
    if (data.length < size) return buildCumulative(reports);
  }
}

function MonthCount({ worker }) {
  return <span className="wf-badge" data-duration={durationGroup(worker.months.size)}>{worker.months.size}개월</span>;
}

function SiteHistory({ worker, onClose }) {
  const sites = [...worker.sites].sort(([a], [b]) => Number(b === worker.latestSite) - Number(a === worker.latestSite));
  return (
    <WorkforcePanel title="현장별 투입 이력" icon={<History />} onClose={onClose}>
      <div className="wf-id"><strong>{worker.name}</strong>{worker.job}<span className="wf-end"><MonthCount worker={worker} /></span></div>
      <h3>투입 현장 {sites.length}곳 · 누계 {totalDays(worker.months).toLocaleString()}일</h3>
      {sites.map(([site, months]) => (
        <section className="wf-history" key={site}>
          <div><strong>{site}</strong><b>{months.size}개월</b></div>
          <ul className={site === worker.latestSite ? '' : 'wf-other'}>
            {[...months.keys()].sort().map(key => <li key={key}>{key.replace('-', '.')}<strong>{months.get(key).size}일</strong></li>)}
          </ul>
        </section>
      ))}
    </WorkforcePanel>
  );
}

export default function CumulativeWorkerStatus({ projectScope, userRole, todayMidnight }) {
  const management = ['관리자', '최고관리자'].includes(userRole);
  const scope = projectScope || (management ? allProjects : '');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const year = todayMidnight.getFullYear();
  const month = todayMidnight.getMonth();
  const months = useMemo(() => recentMonths(year, month), [year, month]);
  const loading = !result || result.refresh !== refresh || result.scope !== scope;
  const workers = result?.workers;

  useEffect(() => {
    const controller = new AbortController();
    loadAttendance(scope, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ scope, refresh, workers: data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ scope, refresh, error: true });
    });
    return () => controller.abort();
  }, [scope, refresh]);

  const names = useMemo(() => [...new Set(workers?.map(w => w.name))].sort((a, b) => a.localeCompare(b, 'ko')), [workers]);
  const matches = useMemo(() => {
    const query = normalizeSearch(search);
    return (workers || []).filter(w => normalizeSearch(w.name).includes(query) || normalizeSearch(w.job).includes(query));
  }, [workers, search]);
  const rows = useMemo(() => matches.filter(w => filter === 'all' || durationGroup(w.months.size) === filter), [matches, filter]);
  const counts = useMemo(() => months.map(m => rows.filter(w => w.months.has(m)).length), [months, rows]);
  const active = rows.find(w => w.key === selected);
  const current = months.at(-1);
  const years = [...new Set(months.map(key => key.slice(0, 4)))];
  const options = filters.map(([id, title]) => [id, title,
    id === 'all' ? matches.length : matches.filter(w => durationGroup(w.months.size) === id).length]);
  return (
    <div className="wf-page wf-cumulative">
      <WorkforceTitle title="누계 투입 조회" project={scope}>
        <CalendarMonthOutlined />{monthLabel(months[0])} – {monthLabel(current)}
      </WorkforceTitle>
      <div className="wf-toolbar">
        <WorkforceFilters label="누계 투입 기간" value={filter} options={options} onChange={setFilter} />
        <div className="wf-end wf-search">
          <WorkerSearch label="성명·직종 검색" value={search} options={names} onChange={setSearch} />
          <IconButton size="small" aria-label="새로고침" onClick={() => setRefresh(n => n + 1)} disabled={loading}><Refresh /></IconButton>
        </div>
      </div>
      {loading ? <div role="status" className="wf-loading"><CircularProgress size={20} />누계 투입 내역을 불러오는 중입니다.</div>
        : result.error ? <Alert severity="error">누계 투입 내역을 불러오지 못했습니다. 현장 선택과 조회 권한을 확인한 뒤 다시 시도해 주세요.</Alert>
        : <div className="wf-split">
          <section className="wf-card">
            <header className="wf-head">
              <TableChartOutlined /><h2>월별 투입일수</h2>
              {scope === allProjects && <span className="wf-site-label">타 현장 투입</span>}
              <span className="wf-end">조회 <b>{rows.length.toLocaleString()}명</b> / 전체 {workers.length.toLocaleString()}명</span>
            </header>
            <div className="wf-grid">
              <table className="wf-table wf-compare" aria-label="최근 19개월 투입일수와 전체 누계 개월 수">
                <colgroup><col className="wf-job" /><col className="wf-person" /><col className="wf-site" />
                  <col span={months.length} /><col className="wf-sum" /></colgroup>
                <thead>
                  <tr>
                    <th className="wf-job" rowSpan={2}>직종</th>
                    <th className="wf-person" rowSpan={2}>성명</th>
                    <th rowSpan={2}>최근 투입 현장</th>
                    {years.map(y => <th key={y} colSpan={months.filter(m => m.startsWith(y)).length}>{y}년</th>)}
                    <th className="wf-sum" rowSpan={2}>전체 누계</th>
                  </tr>
                  <tr>{months.map(m => <th key={m} aria-label={monthLabel(m)} className={m === current ? 'wf-today' : ''}>
                    {Number(m.slice(5))}<span>월</span>
                  </th>)}</tr>
                </thead>
                <tbody>
                  {rows.map(w => (
                    <tr key={w.key} data-selected={w === active} onClick={() => setSelected(w === active ? null : w.key)}>
                      <td className="wf-job">{w.job}</td>
                      <th className="wf-person" scope="row"><button type="button" aria-expanded={w === active}>{w.name}</button></th>
                      <td className="wf-site-name">{w.latestSite}{w.sites.size > 1 && <b> 외 {w.sites.size - 1}곳</b>}</td>
                      {months.map(m => {
                        const other = w.sites.size > 1 && [...w.sites].some(([site, log]) => site !== w.latestSite && log.has(m));
                        return <td key={m} className={other ? 'wf-other' : m === current ? 'wf-today' : ''}
                          title={other ? '최근 투입 현장 외 근무 포함' : undefined}>{w.months.get(m)?.size}</td>;
                      })}
                      <td className="wf-sum"><MonthCount worker={w} /></td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td className="wf-empty" colSpan={months.length + 4}>조회 조건에 맞는 근로자가 없습니다.</td></tr>}
                </tbody>
                <tfoot><tr>
                  <th className="wf-fixed" colSpan={2}>월별 투입 인원</th><td>조회 기준</td>
                  {months.map((m, i) => <td key={m}>{counts[i] || '–'}</td>)}
                  <td className="wf-sum">{rows.length.toLocaleString()}명</td>
                </tr></tfoot>
              </table>
            </div>
            <footer className="wf-footer">
              <span>전체 누계는 조회 기간 이전을 포함하며 같은 달은 한 번만 집계합니다.</span>
              <span className="wf-end">금월 합계 <b>{rows.reduce((n, w) => n + (w.months.get(current)?.size || 0), 0).toLocaleString()}인일</b></span>
            </footer>
          </section>
          {active && <SiteHistory worker={active} onClose={() => setSelected(null)} />}
        </div>}
    </div>
  );
}
