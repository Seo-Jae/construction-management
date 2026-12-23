import { dashboardRead } from '../utils/dashboardReads.js';
import { useEffect, useState } from 'react';
import { Alert, CircularProgress, Paper, Typography } from '@mui/material';
import FieldPanel from './FieldPanel.jsx';
import FieldWeekHeader from './FieldWeekHeader.jsx';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import MainProcessSettingsDialog from './MainProcessSettingsDialog.jsx';
import { getDashboardReportPeriod } from '../utils/dashboardReportTasks.js';
import { normalizeWorkforceDate } from '../utils/workforceSummary.js';
import { supabase } from '../supabaseClient';

const colors = ['#14b8a6', '#4388ff', '#f59e0b', '#a855f7', '#ef4444', '#64748b', '#84cc16', '#ec4899', '#06b6d4', '#92400e', '#6366f1'];
export default function DashboardWeeklyProgress({ projectName, userId, names, canView, panel }) {
  const preferenceKey = `main-weekly-processes:${userId}:${projectName}`;
  const [selected, setSelected] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem(preferenceKey)); return Array.isArray(saved) ? saved : Array.isArray(saved?.selected) ? saved.selected : null; } catch { return null; }
  });
  const [axisStep, setAxisStep] = useState(() => {
    try { const step = JSON.parse(localStorage.getItem(preferenceKey))?.axisStep; return Number.isSafeInteger(step) && step > 0 && Number.isSafeInteger(step * 5) ? step : 10; } catch { return 10; }
  });
  const detail = panel.active === 'weekly';
  const showDetail = () => panel.show('weekly');
  const [offset, setOffset] = useState(0);
  const [week, setWeek] = useState(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selectedDate, setSelectedDate] = useState(null);
  const today = getDashboardReportPeriod().today;
  const monday = new Date(`${today}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7 + offset * 7);
  const dates = Array.from({ length: 7 }, (_, index) => new Date(monday.getTime() + index * 86400000).toISOString().slice(0, 10));
  const weekStart = dates[0];
  const weekEnd = dates[6];
  const rows = week?.start === weekStart ? week.rows : null;
  const activeDay = dates.includes(selectedDate) ? dates.indexOf(selectedDate) : Math.max(0, dates.indexOf(today));
  useEffect(() => {
    if (!canView || !projectName) return;
    let active = true;
    const load = async () => {
      try {
        const result = [];
        for (let start = 0; ; start += 500) {
          const { data, error: queryError } = await dashboardRead(() =>
            supabase.from('unit_progress').select('building,unit,process_type,completion_date')
              .eq('project_name', projectName).eq('status', '작업완료')
              .gte('completion_date', weekStart).lte('completion_date', weekEnd)
              .order('completion_date').order('process_type').order('building').order('unit')
              .range(start, start + 499), { active: () => active });
          if (!active) return;
          if (queryError) throw queryError;
          result.push(...(data || []));
          if (!data || data.length < 500) break;
        }
        setWeek({ start: weekStart, rows: result }); setError(false);
      } catch { if (active) setError(true); }
    };
    load();
    return () => { active = false; };
  }, [projectName, canView, refresh, weekStart, weekEnd]);
  useEffect(() => {
    const reload = () => setRefresh((value) => value + 1);
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, []);
  const effectiveSelected = selected ?? names.slice(0, 6);
  const visible = names.filter((name) => effectiveSelected.includes(name));
  const axisMaximum = axisStep * 5;
  const series = visible.map((name) => ({ name, color: colors[names.indexOf(name) % colors.length], values: dates.map((date) => new Set((rows || []).filter((row) => row.process_type === name && normalizeWorkforceDate(row.completion_date) === date && date <= today).map((row) => `${row.building}::${row.unit}`)).size) }));
  const x = (index) => 38 + index * 42;
  const y = (value) => 144 - Math.min(axisMaximum, value) / axisMaximum * 124;
  const totals = series.map(item => ({ name: item.name, total: item.values.reduce((a, v) => a + v, 0) }));
  const maximum = Math.max(1, ...totals.map(item => item.total));
  return <Paper variant="outlined" className="main-weekly-progress">
    <FieldWeekHeader title="주요공정 현황" icon={<TrendingUpOutlinedIcon />} start={weekStart} end={weekEnd}
      onMove={amount => { setError(false); setOffset(value => Math.min(0, value + amount)); }}
      isCurrent={offset === 0} canView={canView} active={detail}
      detailLabel="일별 추이" onDetail={showDetail} disabled={!rows || error}
      actionLabel="주요공정 현황 범례 설정" actionIcon={<SettingsOutlinedIcon />}
      onAction={() => panel.show('weekly-settings')} />
    {!canView ? <Typography>공정 현황 조회 권한이 없습니다.</Typography>
      : error ? <Alert severity="error">공정 현황을 불러오지 못했습니다.</Alert>
      : !rows ? <CircularProgress size={24} sx={{ m: 2 }} />
      : !visible.length ? <Typography sx={{ fontSize: 13, mt: 2 }}>설정에서 표시할 공정을 선택하세요.</Typography>
      : <div className="field-process-bars" data-split={totals.length > 6 || undefined}>
        {totals.map(item =>
          <button type="button" key={item.name} onClick={showDetail} aria-label={item.name + ' · 주간 시공 ' + item.total.toLocaleString() + '세대'}>
            <span>{item.name}</span><span className="field-track"><i style={{ width: item.total / maximum * 100 + '%' }} /></span>
            <b>{item.total.toLocaleString()}세대</b>
          </button>
        )}
      </div>}
    {detail && <FieldPanel panel={panel} title="주요공정 일별 추이"
      subtitle={<><strong>{projectName}</strong><span>{weekStart} – {weekEnd}</span></>}>
      {error ? <Alert severity="error">공정 현황을 불러오지 못했습니다.</Alert>
        : !rows ? <CircularProgress size={24} />
        : !visible.length ? <Typography>설정에서 표시할 공정을 선택하세요.</Typography>
        : <>
        <svg viewBox="0 0 312 174" className="field-trend" role="group" aria-label={`월요일부터 일요일까지 공정별 완료 세대 수, 세로축 0부터 ${axisMaximum}세대. 마우스 또는 탭 키로 날짜별 수량을 확인하세요.`}>
          <rect x={x(activeDay) - 15} y="12" width="30" height="141" rx="4" fill="#e6f0f8" pointerEvents="none" />
          {Array.from({ length: 6 }, (_, index) => index * axisStep).map((value) => <g key={value}><line x1="32" x2="303" y1={y(value)} y2={y(value)} stroke="#e2e8f0" /><text x="24" y={y(value) + 3} textAnchor="end" fontSize="10" fill="#526a7e">{value}</text></g>)}
          {['월', '화', '수', '목', '금', '토', '일'].map((day, index) => <text key={day} x={x(index)} y="166" textAnchor="middle" fontSize="11" fontWeight={activeDay === index ? 700 : 400} fill={activeDay === index ? '#225f90' : '#526a7e'}>{day}</text>)}
          {series.map((item) => <g key={item.name}><polyline points={item.values.map((value, index) => `${x(index)},${y(value)}`).join(' ')} fill="none" stroke={item.color} strokeWidth="2" />{item.values.map((value, index) => <g key={index}>
            {activeDay === index && <circle cx={x(index)} cy={y(value)} r="10" fill={item.color} opacity="0.2" />}
            <circle cx={x(index)} cy={y(value)} r={activeDay === index ? 5 : 3} fill={item.color} stroke={activeDay === index ? '#fff' : 'none'} strokeWidth="1.5" />
          </g>)}</g>)}
          {dates.map((date, index) => <rect key={date} x={x(index) - 21} y="8" width="42" height="164" fill="transparent"
            tabIndex={0} role="button" style={{ cursor: 'pointer' }}
            aria-label={`${date}: ${date > today ? '집계 전' : series.map(item => `${item.name} ${item.values[index]}세대`).join(', ')}`}
            onPointerEnter={() => setSelectedDate(date)} onClick={() => setSelectedDate(date)}
            onFocus={() => setSelectedDate(date)} aria-pressed={activeDay === index}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') setSelectedDate(date);
              if (event.key === 'ArrowRight') event.currentTarget.nextElementSibling?.focus();
              if (event.key === 'ArrowLeft') event.currentTarget.previousElementSibling?.focus();
            }} />)}
        </svg>
        {series.some(item => item.values.some(v => v > axisMaximum)) &&
          <p className="field-trend-limit">{axisMaximum}세대 초과 값은 그래프 상단에 표시됩니다.</p>}
        <table className="field-details field-trend-values">
          <caption>{dates[activeDay]} ({'월화수목금토일'[activeDay]})</caption>
          <thead><tr><th>공정</th><th>선택일 시공</th><th>주간 시공</th></tr></thead>
          <tbody>{series.map((item, i) => <tr key={item.name}>
            <td><i style={{ backgroundColor: item.color }} />{item.name}</td>
            <td>{dates[activeDay] > today ? '집계 전' : item.values[activeDay].toLocaleString() + '세대'}</td>
            <td>{totals[i].total.toLocaleString()}세대</td>
          </tr>)}</tbody>
        </table>
      </>}
    </FieldPanel>}
    {panel.active === 'weekly-settings' && <MainProcessSettingsDialog panel={panel} names={names}
      selected={effectiveSelected} axisStep={axisStep} onSave={(next, step) => {
        localStorage.setItem(preferenceKey, JSON.stringify({ selected: next, axisStep: step }));
        setSelected(next); setAxisStep(step); panel.close();
      }} />}
  </Paper>;
}
