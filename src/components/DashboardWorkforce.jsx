import { dashboardRead } from '../utils/dashboardReads.js';
import { monthReports } from '../utils/dashboardMonth.js';
import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import RefreshIcon from '@mui/icons-material/Refresh';
import { supabase } from '../supabaseClient';
import { getDashboardReportPeriod } from '../utils/dashboardReportTasks.js';
import { summarizeWeeklyWorkforce, workforceWeek } from '../utils/workforceSummary.js';

export default function DashboardWorkforce({ userId, projectName, canView }) {
  const { today } = getDashboardReportPeriod();
  const [weekOffset, setWeekOffset] = useState(0);
  const dates = workforceWeek(today, weekOffset);
  const weekStart = dates[0];
  const weekEnd = dates[6];
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [detailOpen, setDetailOpen] = useState(false);
  const [activeDate, setActiveDate] = useState(null);
  useEffect(() => { setActiveDate(null); }, [projectName, weekStart, refresh]);
  useEffect(() => {
    if (!canView || !projectName) return;
    let active = true;
    const load = async () => {
      try {
        const dates = workforceWeek(weekStart);
        const months = [...new Set(dates.filter(date => date <= today).map(date => date.slice(0, 7)))];
        const results = await Promise.all(months.map(month => monthReports(userId, projectName, month)));
        if (!active) return;
        if (results.some(result => result.error)) throw new Error('월별 출력일보 조회 실패');
        let rows = results.flatMap(result => result.data);
        // Only a week with workers needs prior history to distinguish first-time arrivals.
        if (summarizeWeeklyWorkforce(rows, projectName, dates, today).some(day => day.added > 0)) {
          rows = [];
          for (let offset = 0; ; offset += 500) {
            const { data, error: queryError } = await dashboardRead(() => supabase.from('daily_reports')
              .select('project_name,date,workers').eq('project_name', projectName)
              .order('date').order('id').range(offset, offset + 499), { active: () => active });
            if (!active) return;
            if (queryError) throw queryError;
            rows.push(...(data || []));
            if (!data || data.length < 500) break;
          }
        }
        setResult({ projectName, weekStart, today, refresh, values: summarizeWeeklyWorkforce(rows, projectName, workforceWeek(weekStart), today) });
        setError(false);
      } catch { if (active) setError(true); }
    };
    load();
    return () => { active = false; };
  }, [userId, projectName, canView, weekStart, today, refresh]);
  useEffect(() => {
    const reload = () => setRefresh((value) => value + 1);
    window.addEventListener('daily-reports-changed', reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener('daily-reports-changed', reload);
      window.removeEventListener('focus', reload);
    };
  }, []);
  const values = result?.projectName === projectName && result?.weekStart === weekStart && result?.today === today && result?.refresh === refresh ? result.values : null;
  const move = (amount) => { setWeekOffset(value => Math.min(0, value + amount)); setError(false); };
  const maximum = Math.max(4, ...(values || []).flatMap((row) => [row.total, row.added]));
  const step = Math.ceil(maximum / 4);
  const y = (value) => 220 - value / (step * 4) * 180;
  const x = (index) => 44 + index * 36;
  const activeIndex = values?.findIndex(row => row.date === activeDate && !row.future) ?? -1;
  const activeRow = activeIndex >= 0 ? values[activeIndex] : null;
  return <Paper variant="outlined" className="main-overview-placeholder main-overview-workforce">
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, pb: 1, borderBottom: '1px solid #e2e8f0' }}>
      <GroupsOutlinedIcon sx={{ color: '#00a5b5', fontSize: 20 }} />
      <Typography component="h2" sx={{ flex: 1, fontSize: 15, fontWeight: 700 }}>인력 현황</Typography>
      <IconButton size="small" aria-label="인력 현황 새로고침" disabled={!canView} onClick={() => { setError(false); setRefresh((value) => value + 1); }}><RefreshIcon sx={{ fontSize: 18 }} /></IconButton>
    </Box>
    {!canView ? <Typography sx={{ py: 3, fontSize: 12 }}>인력 현황 조회 권한이 없습니다.</Typography>
      : error ? <Alert severity="error">인력 현황을 불러오지 못했습니다. 새로고침해 주세요.</Alert>
      : !values ? <Box sx={{ p: 3, textAlign: 'center' }}><CircularProgress size={24} /></Box>
      : <>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', pt: 2 }}>
          {[['투입 인원', '#34c98a'], ['신규 투입', '#4388ff']].map(([label, color]) => <Typography key={label} sx={{ fontSize: 11, color: '#64748b' }}><Box component="span" sx={{ display: 'inline-block', width: 8, height: 8, mr: 0.4, borderRadius: 0.5, bgcolor: color }} />{label}</Typography>)}
        </Box>
        <Box sx={{ flex: 1, minHeight: 120, display: 'flex', alignItems: 'center' }}>
          <svg viewBox="0 0 286 252" width="100%" style={{ height: '100%', maxHeight: 230 }} role="group" onPointerLeave={() => setActiveDate(null)} aria-label={`${projectName} ${weekStart}부터 ${weekEnd}까지 일별 투입 인원 추이. 그래프에 마우스를 올리거나 탭 키로 날짜별 인원을 확인하세요.`}>
            {activeRow && <rect x={x(activeIndex) - 17} y="32" width="34" height="193" rx="5" fill="#eff6ff" pointerEvents="none" />}
            {Array.from({ length: 5 }, (_, index) => <g key={index}><line x1="28" x2="276" y1={y(index * step)} y2={y(index * step)} stroke="#e2e8f0" /><text x="22" y={y(index * step) + 4} textAnchor="end" fontSize="10" fill="#64748b">{index * step}</text></g>)}
            {values.map((row, index) => <g key={row.date}>{!row.future && <rect x={x(index) - (activeIndex === index ? 6 : 4)} y={y(row.added)} width={activeIndex === index ? 12 : 8} height={220 - y(row.added)} fill={activeIndex === index ? '#1d4ed8' : '#4388ff'} />}<text x={x(index)} y="241" textAnchor="middle" fontSize="11" fontWeight={activeIndex === index ? 700 : 400} fill={activeIndex === index ? '#1d4ed8' : '#64748b'}>{['월', '화', '수', '목', '금', '토', '일'][index]}</text></g>)}
            <polyline fill="none" stroke="#34c98a" strokeWidth="2" points={values.filter(row => !row.future).map((row, index) => `${x(index)},${y(row.total)}`).join(' ')} />
            {activeRow && <circle cx={x(activeIndex)} cy={y(activeRow.total)} r="10" fill="#34c98a" opacity="0.2" pointerEvents="none" />}
            {values.map((row, index) => !row.future && <circle key={row.date} cx={x(index)} cy={y(row.total)} r={activeIndex === index ? 5 : 3} fill={activeIndex === index ? '#34c98a' : '#fff'} stroke={activeIndex === index ? '#168653' : '#34c98a'} strokeWidth={activeIndex === index ? 2 : 1} />)}
            {values.map((row, index) => !row.future && <rect key={`hit:${row.date}`}
              x={x(index) - 18} y="28" width="36" height="219" fill="transparent"
              tabIndex={0} role="button" style={{ cursor: 'pointer' }}
              aria-label={`${row.date}: 투입 인원 ${row.total}명, 신규 투입 ${row.added}명`}
              onPointerEnter={() => setActiveDate(row.date)} onPointerMove={() => setActiveDate(row.date)}
              onClick={() => setActiveDate(row.date)} onFocus={() => setActiveDate(row.date)} onBlur={() => setActiveDate(null)}
              onKeyDown={event => { if (event.key === 'Escape') setActiveDate(null); }} />)}
            {activeRow && <g pointerEvents="none" transform={`translate(${Math.max(28, Math.min(116, x(activeIndex) - 76))},${Math.max(0, y(activeRow.total) - 82)})`}>
              <rect width="160" height="72" rx="6" fill="#0f172a" opacity="0.96" />
              <text x="10" y="19" fill="#fff" fontSize="12" fontWeight="700">{activeRow.date} ({['월', '화', '수', '목', '금', '토', '일'][activeIndex]})</text>
              <circle cx="13" cy="36" r="4" fill="#34c98a" /><text x="24" y="40" fill="#fff" fontSize="12">투입 인원: {activeRow.total}명</text>
              <rect x="9" y="51" width="8" height="8" fill="#4388ff" /><text x="24" y="59" fill="#fff" fontSize="12">신규 투입: {activeRow.added}명</text>
            </g>}
          </svg>
        </Box>
        <Typography sx={{ fontSize: 11, color: '#64748b', mb: 1 }}>출력일보 기준 · 월~일 · 금주는 오늘까지 집계</Typography>
        <Button variant="outlined" fullWidth onClick={() => setDetailOpen(true)}>상세 보기</Button>
      </>}
    {canView && <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', mt: 1 }}><IconButton aria-label="인력 현황 이전 주" onClick={() => move(-1)}><ChevronLeftIcon /></IconButton><Typography sx={{ fontSize: 11 }}>{weekStart.slice(5).replace('-', '.')} ~ {weekEnd.slice(5).replace('-', '.')}</Typography><IconButton aria-label="인력 현황 다음 주" disabled={weekOffset >= 0} onClick={() => move(1)}><ChevronRightIcon /></IconButton></Box>}
    <Dialog open={detailOpen && canView} onClose={() => setDetailOpen(false)} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontSize: 20, fontWeight: 800 }}>인력 현황 · {projectName}<Typography variant="body2">{weekStart} ~ {weekEnd}</Typography></DialogTitle>
      <DialogContent dividers>
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ borderCollapse: 'collapse', '& .MuiTableCell-root': { border: '1px solid #cbd5e1', fontSize: '14px !important', py: 1.25, px: 1.5, whiteSpace: 'nowrap' }, '& .MuiTableCell-head': { bgcolor: '#f8fafc', fontWeight: 700 } }}>
            <TableHead><TableRow>{['일자', '투입 인원', '주간 누계 인원', '신규 투입 인원'].map((label) => <TableCell key={label} align="center">{label}</TableCell>)}</TableRow></TableHead>
            <TableBody>{values?.map((row) => <TableRow key={row.date}>
              <TableCell align="center">{row.date}</TableCell>
              <TableCell align="right">{row.future ? '-' : `${row.total.toLocaleString()}명`}</TableCell>
              <TableCell align="right">{row.future ? '-' : `${row.cumulative.toLocaleString()}명`}</TableCell>
              <TableCell align="right">{row.future ? '-' : `${row.added.toLocaleString()}명`}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </Box>
      </DialogContent><DialogActions><Button onClick={() => setDetailOpen(false)}>닫기</Button></DialogActions>
    </Dialog>
  </Paper>;
}
