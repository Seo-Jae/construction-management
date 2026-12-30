import { useWorkLoading } from '../hooks/useWorkLoading.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import Refresh from '@mui/icons-material/RefreshRounded';
import Launch from '@mui/icons-material/OpenInNewRounded';
import Search from '@mui/icons-material/SearchRounded';
import Calendar from '@mui/icons-material/CalendarMonthOutlined';
import { supabase } from '../supabaseClient';
import { useDashboardToast } from '../contexts/DashboardToast';
import { boardLabels, boardMonths, boardRows, filters, matchFilter, submissionTotals, won } from '../utils/statementBoard';
import ProgressClaimManagement from './ProgressClaimManagement';
import LaborStatementSettings from './LaborStatementSettings';
import ClaimSubmissionDialog from './ClaimSubmissionDialog';
import './StatementBoard.css';

function DocumentCell({ row, kind, open, month }) {
  const state = row[kind + 'State'];
  const doc = row[kind];
  const claim = kind === 'claim';
  const label = claim ? '기성내역서' : '노임내역서';
  const disabled = state === 'blocked' || (month && !doc);
  const metadata = [doc?.month?.replace('-', '.'), claim && doc && doc.number + '회차', doc?.author].filter(Boolean);
  const description = [row.project, label, boardLabels[state], ...metadata].join(' · ');
  return <td className="sb-doc">
    <button type="button" aria-label={description} disabled={Boolean(disabled)}
      title={disabled ? description : description + ' · 새 창으로 열기'}
      onClick={() => open(row, kind)}>
      <span className="sb-doc-top">
        <span className="sb-doc-title">{label}{!disabled && <Launch />}</span>
        <span className={'sb-chip sb-' + state}>{boardLabels[state]}</span>
      </span>
      {doc && <small>{metadata.join(' · ')}{doc.temporary && ' · 임시저장'}</small>}
    </button>
  </td>;
}

function SubmissionCell({ row, onOpen }) {
  const { claim, submission } = row;
  if (!claim || !['completed', 'confirmed'].includes(claim.status)) return <td className="sb-empty">—</td>;
  const status = submission?.phase === 'confirmed' ? '확정' : '미확정';
  return <td className="sb-sub">
    <button type="button" onClick={() => onOpen(claim.id)} title="원청사 제출 내역 및 결재 보기">
      {submission ? <><span>원청사 제출완료 / <b className={'sb-' + submission.phase}>{status}</b></span>
        <small>{submission.submittedOn?.replaceAll('-', '.')}<span data-print-exclude=""> · 상세 보기</span></small></> :
        <><span>제출 기록 없음</span><small data-print-exclude="">제출 내역 관리 ›</small></>}
    </button>
  </td>;
}

export default function StatementBoard({ sortProjects, canAccess, onSelectProject, activeProject,
  dashboardScale, processOptions, laborProps }) {
  const [sites, setSites] = useState([]);
  const [loaded, setLoaded] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [month, setMonth] = useState('');
  const [search, setSearch] = useState('');
  const [submissionId, setSubmissionId] = useState(null);
  const [launch, setLaunch] = useState(null);
  const sequence = useRef({ value: 0 });
  const notify = useDashboardToast();

  const [foreground, setForeground] = useState(true);
  useWorkLoading(busy && foreground);
  const reload = useCallback(async (background = false) => {
    setForeground(background !== true);
    const id = ++sequence.current.value;
    setBusy(true);
    try {
      const { data, error: fault } = await supabase.rpc('statement_status_board_v1');
      if (id !== sequence.current.value) return;
      if (fault || !Array.isArray(data)) throw fault || Error();
      const index = new Map(data.map(site => [site.project, site]));
      setSites(sortProjects([...index.keys()]).map(name => index.get(name)));
      setLoaded(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle:'h23', timeZone: 'Asia/Seoul' }));
      setError('');
    } catch (fault) {
      if (id !== sequence.current.value) return;
      setSites([]);
      setLoaded('');
      setError(fault?.code === '42501' ? '관리자 권한을 확인해 주세요.' : '집계표를 불러오지 못했습니다. 새로고침을 눌러 다시 시도하세요.');
    } finally {
      if (id === sequence.current.value) setBusy(false);
    }
  }, [sortProjects]);

  useEffect(() => {
    const counter = sequence.current;
    const firstRead = window.setTimeout(reload, 0);
    const refresh = () => { if (!document.hidden) reload(true); };
    window.addEventListener('focus', refresh);
    window.addEventListener('approval-workflow-changed', refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      window.clearTimeout(firstRead);
      counter.value++;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('approval-workflow-changed', refresh);
      window.clearInterval(timer);
    };
  }, [reload]);

  useEffect(() => {
    if (!launch) return;
    const timer = window.setInterval(() => { if (launch.window.closed) launch.onEnd(); }, 500);
    return () => window.clearInterval(timer);
  }, [launch]);

  const open = (row, kind) => {
    if (launch && !launch.window.closed) {
      launch.window.focus();
      if (launch.projectName !== row.project || launch.kind !== kind)
        notify('열린 내역서를 닫은 뒤 다른 내역서를 선택하세요.', 'info');
      return;
    }
    const labor = kind === 'labor';
    if (!canAccess(labor ? 'labor-statement-settings' : 'payment-claim', row.project))
      return notify('이 현장의 내역서 조회 권한이 없습니다.', 'warning');
    const win = window.open('', '_blank', 'popup=yes,resizable=yes,scrollbars=yes,width=' +
      Math.max(960, window.screen.availWidth - 16) + ',height=' + Math.max(620, window.screen.availHeight - 48));
    if (!win) return notify('팝업 차단을 해제한 뒤 다시 눌러 주세요.', 'warning');
    win.document.title = row.project + (labor ? ' · 노임내역서' : ' · 기성내역서');
    win.document.body.textContent = win.document.title + ' 불러오는 중…';
    onSelectProject(row.project);
    let ended = false;
    setLaunch({ kind, projectName: row.project, document: row[kind], window: win,
      review: labor && row.labor ? { fromBoard: true, code: row.labor.source, period: row.labor.month } : undefined,
      onEnd: message => {
        if (ended) return;
        ended = true;
        if (message && !win.closed) win.close();
        setLaunch(current => current?.window === win ? null : current);
        if (message) notify(message, 'error');
        reload();
      },
    });
  };

  const rows = boardRows(sites, month).filter(row => row.project.toLowerCase().includes(search.trim().toLowerCase()));
  const visible = rows.filter(row => matchFilter(row, filter));
  const totals = submissionTotals(visible);
  const months = boardMonths(sites);
  return <section className="sb-page" aria-label="현장별 집계표">
    <header className="sb-head">
      <h1>집계표 <span>기성·노임 내역서</span></h1>
      <div className="sb-controls">
        {loaded && <small>{loaded} 기준</small>}
        <label><Calendar /><select aria-label="조회 기준월" value={month}
          onChange={e => { setMonth(e.target.value); setFilter('all'); }}>
          <option value="">현장별 최신</option>
          {months.map(m => <option key={m} value={m}>{m.replace('-', '년 ')}월</option>)}
        </select></label>
        <label><Search /><input aria-label="현장명 검색" type="search" placeholder="현장명 검색"
          value={search} onChange={e => setSearch(e.target.value)} /></label>
        <button type="button" onClick={reload} disabled={busy}><Refresh />새로고침</button>
      </div>
    </header>
    <div className="sb-summary" aria-label="상태별 현장 필터">
      {filters.map(([key, label]) => <button type="button" key={key} aria-pressed={key === filter}
        onClick={() => setFilter(key === filter ? 'all' : key)}>
        <span><i className={'sb-' + key} />{label}</span>
        <strong>{loaded ? rows.filter(row => matchFilter(row, key)).length : '—'}<small>개소</small></strong>
      </button>)}
    </div>
    <div className="sb-list">
      <div className="sb-list-head">
        <h2>현장별 작성 현황 <b>{visible.length}</b></h2>
        {launch ? <button onClick={() => launch.window.focus()}>{launch.projectName} · 열린 내역서로 이동 <Launch /></button> :
          <span>{month ? month.replace('-', '년 ') + '월 기준' : '내역서별 최신 회차·월 기준'} · 내역서 이름을 누르면 새 창에서 열립니다.</span>}
      </div>
      <div className="sb-scroll" aria-busy={busy}>
        <table aria-label="현장별 기성·노임 작성 및 원청사 제출 현황">
          <colgroup>{[19,18,11,14,10.5,10.5,17].map((width,i) => <col key={i} style={{width: width + '%'}} />)}</colgroup>
          <thead><tr>
            <th rowSpan="2" className="sb-site">현장명 <small>공사기간</small></th>
            <th colSpan="5">기성내역서</th><th rowSpan="2">노임내역서</th>
          </tr><tr><th>작성·결재 상태</th><th>금회 기성</th><th>원청사 제출 상태</th><th>요청금액</th><th>반영금액</th></tr></thead>
          <tbody>
            {visible.map(row => <tr key={row.project}>
              <th scope="row" className="sb-site">{row.project}<small>{row.period}</small></th>
              <DocumentCell row={row} kind="claim" open={open} month={month}/>
              <td className="sb-num">{won(row.claim?.amount)}</td>
              <SubmissionCell row={row} onOpen={setSubmissionId} />
              <td className="sb-num">{won(row.submission?.requested)}</td>
              <td className="sb-num">{row.submission?.applied == null && row.submission
                ? <span className="sb-missing">미입력</span> : won(row.submission?.applied)}</td>
              <DocumentCell row={row} kind="labor" open={open} month={month}/>
            </tr>)}
            {!visible.length && <tr><td colSpan="7" className="sb-message" role="status">
              {error || (busy ? '현장별 작성 상태를 확인하고 있습니다…' : '조회 조건에 맞는 현장이 없습니다.')}
            </td></tr>}
          </tbody>
          {!!visible.length && <tfoot><tr><th colSpan="4">조회 현장 제출금액 합계</th>
            <td className="sb-num">{won(totals.requested)}</td><td className="sb-num">{won(totals.applied)}</td>
            <td>{totals.missing > 0 && '반영금액 미입력 ' + totals.missing + '건 제외'}</td></tr></tfoot>}
        </table>
      </div>
    </div>
    <footer>상태별 현장 수는 중복될 수 있습니다. 원청사 제출금액은 제출 기록이 있는 회차만 합산합니다.</footer>
    {submissionId && <ClaimSubmissionDialog claimId={submissionId} onClose={() => setSubmissionId(null)}
      onSaved={message => { setSubmissionId(null); notify(message, 'success'); reload(); }} />}
    <div hidden>
      {launch && activeProject === launch.projectName && (launch.kind === 'labor'
        ? <LaborStatementSettings {...laborProps} launchRequest={launch} projectName={activeProject}/>
        : <ProgressClaimManagement boardLaunch={launch} projectName={activeProject}
          dashboardScale={dashboardScale} processOptions={processOptions} />)}
    </div>
  </section>;
}
