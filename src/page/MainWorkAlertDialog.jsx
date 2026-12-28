import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { StaffAlertsContext } from '../components/StaffAlertsContext.js';
import { Badge, Dialog, IconButton, Tooltip } from '@mui/material';
import Bell from '@mui/icons-material/NotificationsNoneOutlined';
import Close from '@mui/icons-material/CloseRounded';
import Refresh from '@mui/icons-material/RefreshRounded';
import Arrow from '@mui/icons-material/ArrowForwardRounded';
import Next from '@mui/icons-material/ChevronRightRounded';
import Check from '@mui/icons-material/CheckCircleOutlineRounded';
import Report from '@mui/icons-material/AssignmentOutlined';
import Progress from '@mui/icons-material/QueryStatsOutlined';
import Contract from '@mui/icons-material/DescriptionOutlined';
import { supabase } from '../supabaseClient';
import { dashboardRead } from '../utils/dashboardReads.js';
import { monthContracts, monthReports } from '../utils/dashboardMonth.js';
import { ALERT_SESSION_KEY, hiddenKey, readPreference, workAlertRows } from '../utils/staffWorkAlerts.js';
import './MainWorkAlertDialog.css';

const icons = { daily: Report, 'progress-input': Progress, 'labor-contract': Contract };

// Keep the login decision and query results across per-page toolbar remounts.
export function StaffAlertsProvider({ enabled, userId, projectName, today, view, skipLogin = false,
  canDaily, canProgress, canContract, children }) {
  const [host, setHost] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  const active = enabled && userId && projectName && (canDaily || canProgress || canContract);
  const scope = JSON.stringify([userId, projectName, today, canDaily, canProgress, canContract]);
  const key = hiddenKey(userId, today);
  const onDashboard = view === 'main';

  const [preference, setPreference] = useState(() => readPreference(userId, today));
  if (preference.key !== key) setPreference(readPreference(userId, today));
  const { login, hidden, storageError } = preference;
  useEffect(() => {
    if (!active) return;
    try { sessionStorage.setItem(ALERT_SESSION_KEY, userId); }
    catch { /* The provider still remembers dismissal until the next reload. */ }
  }, [active, userId]);

  const toggleHidden = (checked) => {
    try {
      if (checked) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
      setPreference(prev => ({ ...prev, hidden: checked, storageError: false }));
    } catch { setPreference(prev => ({ ...prev, storageError: true })); }
  };

  useEffect(() => {
    if (!active) return;
    let valid = true;
    const request = { scope, revision, onDashboard };
    const month = today.slice(0, 7);
    Promise.all([
      (canDaily || canContract) && monthReports(userId, projectName, month),
      canProgress && dashboardRead(() => supabase.from('unit_progress')
        .select('building', { count: 'exact', head: true })
        .eq('project_name', projectName).eq('completion_date', today).neq('status', '작업전')),
      canContract && monthContracts(userId, projectName, month),
    ]).then(([reports, progress, contracts]) => {
      if (valid) setSnapshot({ ...request, rows: workAlertRows({
        today, reports, progress, contracts, canDaily, canProgress, canContract,
      }) });
    }).catch(() => {
      if (valid) setSnapshot({ ...request, rows: workAlertRows({ today, canDaily, canProgress, canContract }) });
    });
    return () => { valid = false; };
  }, [active, scope, userId, projectName, today, canDaily, canProgress, canContract, revision, onDashboard]);

  const loading = snapshot?.scope !== scope || snapshot.revision !== revision || snapshot.onDashboard !== onDashboard;
  const value = active ? {
    host, login: login && !skipLogin, closeLogin: () => setPreference(prev => ({ ...prev, login: false })), hidden, toggleHidden, storageError,
    today, projectName, rows: snapshot?.scope === scope ? snapshot.rows : null, loading, refresh,
  } : null;
  return <StaffAlertsContext.Provider value={value}>
    {children}
    {active && !onDashboard && <div className="wa-slot" ref={setHost} />}
  </StaffAlertsContext.Provider>;
}

export default function StaffWorkAlerts({ dashboardPanel, alerts, onNavigate, approvals, unreadCount, refreshApprovals }) {
  const { rows, projectName, today, loading, refresh, login, closeLogin, host: pageHost,
    hidden, toggleHidden, storageError } = alerts;
  const [pageOpen, setPageOpen] = useState(false);
  const panel = dashboardPanel ? dashboardPanel.active === 'work-alerts' : pageOpen;
  const host = dashboardPanel?.host || pageHost;
  const [tab, setTab] = useState('pending');
  const bell = useRef(null);
  const closeDashboard = dashboardPanel?.close;
  const dismiss = useCallback(() => {
    if (closeDashboard) closeDashboard();
    else {
      setPageOpen(false);
      bell.current?.focus({ preventScroll: true });
    }
  }, [closeDashboard]);
  useEffect(() => {
    if (!panel) return;
    const escape = event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[aria-modal="true"]')) {
        dismiss();
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [panel, dismiss]);

  const date = today.replaceAll('-', '.') + ' (' + '일월화수목금토'[new Date(today).getUTCDay()] + ')';
  const pending = (rows || []).filter(row => row.pending);
  const unknown = rows?.some(row => row.pending == null);
  const total = pending.length + unreadCount;
  const move = target => {
    closeLogin();
    if (panel) dismiss();
    onNavigate(target);
  };
  const toggle = () => {
    if (panel) return dismiss();
    setTab(pending.length || !rows ? 'pending' : unknown || !approvals || !unreadCount ? 'all' : 'approval');
    if (dashboardPanel) dashboardPanel.show('work-alerts');
    else setPageOpen(true);
    refresh();
    refreshApprovals();
  };
  const status = row => row.pending == null ? '확인 필요'
    : row.pending ? row.detail || '미작성' : row.complete;
  const reload = <button type="button" className="wa-control" aria-label="새로고침" title="새로고침"
    disabled={loading} onClick={() => { refresh(); if (panel) refreshApprovals(); }}>
    <Refresh />{!panel && '새로고침'}
  </button>;
  const footer = <>
    {storageError && <p className="wa-note" role="alert">오늘 하루 보지 않기 설정을 저장할 수 없습니다.</p>}
    <footer>
      <label><input type="checkbox" checked={hidden}
        onChange={event => toggleHidden(event.target.checked)} />오늘 하루 보지 않기</label>
      {!panel && reload}
      <button type="button" className="wa-control wa-primary" onClick={panel ? dismiss : closeLogin}>확인</button>
    </footer>
  </>;
  const notice = !rows ? <p className="wa-note" role="status">업무를 확인하고 있습니다.</p>
    : unknown && <p className="wa-note" role="status">일부 업무를 조회하지 못했습니다. 새로고침해 주세요.</p>;
  const site = <span className="wa-site" title={projectName}>{projectName}</span>;
  const time = <time dateTime={today}>{date}</time>;
  const line = (row) => {
    const Icon = icons[row.view];
    return <button type="button" className="wa-line" key={row.view} onClick={() => move(row.view)}>
      {panel ? <Icon /> : row.pending === false ? <Check className="wa-done" /> : <Icon />}
      <strong>{!panel && row.view === 'labor-contract' ? '근로계약서' : row.title}</strong>
      <span className={row.pending === false ? 'wa-done' : 'wa-todo'}>{status(row)}</span>
      <b>{!panel && '조회'}<Next /></b>
    </button>;
  };
  return <>
    <Tooltip title={`업무 알림 · 미작성 ${pending.length}건 · 안 읽은 결재 ${unreadCount}건`}>
      <IconButton aria-label="업무 알림" aria-expanded={panel} aria-controls={panel ? 'wa-panel' : undefined}
        ref={bell} onClick={toggle}>
        <Badge badgeContent={total || (unknown ? '!' : 0)} color="error" max={99}><Bell /></Badge>
      </IconButton>
    </Tooltip>
    <Dialog open={login} onClose={closeLogin} maxWidth={false} aria-labelledby="wa-title"
      slotProps={{ paper: { className: 'wa wa-login' } }}>
      <header>
        <div>{site}<h2 id="wa-title">오늘 작성할 업무 {rows && <span>{unknown && !pending.length ? '확인 필요' : pending.length + '건'}</span>}</h2></div>
        {time}
        <button className="wa-control" type="button" aria-label="닫기" onClick={closeLogin}><Close /></button>
      </header>
      <div className="wa-body" aria-busy={loading}>
        {notice}
        {!!pending.length && <div className="wa-cards">
          {pending.map(row => {
            const Icon = icons[row.view];
            return <button type="button" key={row.view} onClick={() => move(row.view)}>
              <Icon /><strong>{row.title}</strong>
              <span>{row.detail || row.action}<Arrow /></span>
            </button>;
          })}
        </div>}
        {rows?.filter(row => !row.pending).map(line)}
      </div>
      {footer}
    </Dialog>
    {panel && host && createPortal(<aside className="wa wa-panel" id="wa-panel" aria-label="업무 알림">
      <header><Bell /><h2>업무 알림</h2>{reload}
        <button className="wa-control" type="button" aria-label="알림 닫기" onClick={dismiss}><Close /></button>
      </header>
      <div className="wa-meta">{site}{time}</div>
      <div className="wa-tabs">
        <button aria-pressed={tab === 'pending'} onClick={() => setTab('pending')}>미작성 {pending.length}</button>
        <button aria-pressed={tab === 'all'} onClick={() => setTab('all')}>전체 {rows?.length}</button>
        {approvals && <button aria-pressed={tab === 'approval'} onClick={() => setTab('approval')}>결재 {unreadCount}</button>}
      </div>
      <div className="wa-body" aria-busy={loading}>
        {tab === 'approval' && approvals ? approvals : <>
          {notice}
          {rows && (tab === 'all' ? rows : pending).map(line)}
          {tab === 'pending' && rows && !pending.length && !unknown &&
            <p className="wa-note">미작성 업무가 없습니다.</p>}
        </>}
      </div>
      {footer}
    </aside>, host)}
  </>;
}
