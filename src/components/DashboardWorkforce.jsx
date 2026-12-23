import { dashboardRead } from '../utils/dashboardReads.js';
import { monthReports } from '../utils/dashboardMonth.js';
import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Paper, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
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
  const sum = key => values?.reduce((acc, row) => acc + (row[key] || 0), 0);
  return <Paper variant="outlined" className="main-overview-workforce">
    <header className="field-panel-head">
      <h2><GroupsOutlinedIcon />인력 현황</h2>
      {canView && <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5 }}><IconButton aria-label="인력 현황 이전 주" onClick={() => move(-1)}><ChevronLeftIcon /></IconButton><Typography sx={{ fontSize: 11 }}>{weekStart.slice(5).replace('-', '.')} ~ {weekEnd.slice(5).replace('-', '.')}</Typography><IconButton aria-label="인력 현황 다음 주" disabled={weekOffset >= 0} onClick={() => move(1)}><ChevronRightIcon /></IconButton></Box>}
      <Button size="small" disabled={!values || error} onClick={() => setDetailOpen(true)}>상세 보기</Button>
      <IconButton size="small" aria-label="인력 현황 새로고침" disabled={!canView} onClick={() => { setError(false); setRefresh(value => value + 1); }}><RefreshIcon /></IconButton>
    </header>
    {!canView ? <Typography>인력 현황 조회 권한이 없습니다.</Typography>
      : error ? <Alert severity="error">인력 현황을 불러오지 못했습니다. 새로고침해 주세요.</Alert>
      : !values ? <CircularProgress size={24} sx={{ m: 2 }} />
      : <>
        <div className="field-legend">
          <span>투입 인원 <b>{sum('total').toLocaleString()}명</b></span>
          <span>신규 투입 <b>{sum('added').toLocaleString()}명</b></span>
          <small>출력일보 기준 · {weekOffset === 0 ? '오늘까지' : '주간'} 집계</small>
        </div>
        <div className="field-chart" role="group" aria-label={projectName + ' 일별 투입 인원'}>
          <div className="field-axis">{[4, 3, 2, 1, 0].map(n => <span key={n}>{(n * step).toLocaleString()}</span>)}</div>
          <div className="field-bars">{values.map((row, i) => {
            const day = '월화수목금토일'[i];
            const label = row.date + ' (' + day + ') ' + (row.future ? '집계 전' : '투입 인원 ' + row.total + '명 · 신규 투입 ' + row.added + '명');
            return <Tooltip key={row.date} title={label} arrow>
              <button type="button" aria-label={label} onClick={() => setDetailOpen(true)}>
                <span className="field-bar" style={{ height: (row.total || 0) / (step * 4) * 100 + '%' }}>
                  <b>{row.future ? '–' : row.total.toLocaleString()}</b>
                  <i style={{ height: (row.total ? row.added / row.total * 100 : 0) + '%' }} />
                </span>
                <span className="field-weekday">{day}</span>
              </button>
            </Tooltip>;
          })}</div>
        </div>
      </>}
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
