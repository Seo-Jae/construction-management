import { useEffect, useState } from 'react';
import { Button, Dialog, DialogContent, DialogTitle, IconButton } from '@mui/material';
import Close from '@mui/icons-material/Close';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import { supabase } from '../supabaseClient.js';
import { readDailyHistory, readDailyHistoryDetail } from '../utils/dailyReportHistory.js';
import './DailyReportHistory.css';

const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const format = value => value.toLocaleString('ko-KR', { maximumFractionDigits: 4 });

function Summary({ label, values, unit = '' }) {
  const [before, after] = values;
  return <div>
    <span>{label}</span>
    <strong>{format(before)}{unit} <span aria-label="변경 후">→</span> {format(after)}{unit}</strong>
  </div>;
}

function Detail({ project, date, item }) {
  const [diff, setDiff] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readDailyHistoryDetail(supabase, project, date, item.id, signal)
      .then(result => { if (!signal.aborted) setDiff(result); })
      .catch(() => { if (!signal.aborted) setDiff({ failed: true }); });
    return () => controller.abort();
  }, [project, date, item.id, retry]);

  if (!diff) return <div className="drh-message" role="status">변경 내용을 불러오는 중입니다.</div>;
  if (diff.failed) return <div className="drh-message" role="alert">
    변경 내용을 불러오지 못했습니다.
    <Button size="small" variant="outlined" onClick={() => { setDiff(null); setRetry(n => n + 1); }}>다시 조회</Button>
  </div>;
  return <section className="drh-detail" aria-label="변경 전후 비교">
    <div className="drh-overview">
      <Summary label="출력 인원" values={[item.before_count, item.after_count]} unit="명" />
      <Summary label="주간 공수" values={diff.day} />
      <Summary label="야간 공수" values={diff.night} />
    </div>
    <div className="drh-table">
      <table aria-label="항목별 변경 내용">
        <colgroup><col style={{ width: '23%' }} /><col style={{ width: '17%' }} /><col /><col /></colgroup>
        <thead><tr><th>대상</th><th>항목</th><th>변경 전</th><th>변경 후</th></tr></thead>
        <tbody>
          {diff.changes.map((change, i) => <tr key={i}>
            <th scope="row">{change.subject}</th><td>{change.field}</td>
            <td>{change.before || '–'}</td><td>{change.after || '–'}</td>
          </tr>)}
          {!diff.changes.length && <tr><td colSpan={4}>시트의 배치 또는 서식이 변경됐습니다.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

function HistoryBrowser({ project, date }) {
  const [items, setItems] = useState([]);
  const [selected, select] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [state, setState] = useState('loading');
  const [retry, setRetry] = useState(0);
  const item = items.find(row => row.id === selected) ?? items[0];

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readDailyHistory(supabase, project, date, cursor, signal)
      .then(page => {
        if (signal.aborted) return;
        setItems(previous => cursor == null ? page.items : [...previous, ...page.items]);
        setState(page.more ? 'more' : 'ready');
      })
      .catch(() => { if (!signal.aborted) setState('failed'); });
    return () => controller.abort();
  }, [project, date, cursor, retry]);

  const progress = state === 'loading'
    ? <div className="drh-message" role="status">변경이력을 불러오는 중입니다.</div>
    : state === 'failed' && <div className="drh-message" role="alert">
      변경이력을 불러오지 못했습니다.
      <Button size="small" variant="outlined" onClick={() => { setState('loading'); setRetry(n => n + 1); }}>다시 조회</Button>
    </div>;

  if (!item) return progress || <div className="drh-message" role="status">
    <HistoryOutlined /><strong>이 날짜에 기록된 변경이력이 없습니다.</strong>
    <span>변경이력 기능 적용 후 저장한 내용부터 표시됩니다.</span>
  </div>;
  return <div className="drh-body">
    <nav aria-label="저장 이력 최신순" className="drh-list">
      {items.map(row => <button key={row.id} type="button" aria-pressed={item.id === row.id}
        onClick={() => select(row.id)}>
        <span><b>{row.action}</b><time dateTime={row.changed_at}>{clock.format(new Date(row.changed_at))}</time></span>
        <span><strong>{row.actor_name}</strong>{row.actor_role}</span>
      </button>)}
      {progress}
      {state === 'more' && <Button size="small" fullWidth onClick={() => {
        setState('loading');
        setCursor(items.at(-1).id);
      }}>이전 이력 더 보기</Button>}
    </nav>
    <Detail key={item.id} project={project} date={date} item={item} />
  </div>;
}

export default function DailyReportHistory({ project, date, dirty, onClose }) {
  const [revision, refresh] = useState(0);
  return <Dialog open className="erp-dialog daily-history" maxWidth="md" fullWidth
    onClose={onClose} aria-labelledby="daily-history-title">
    <DialogTitle id="daily-history-title">
      <HistoryOutlined />출력일보 변경이력
      <IconButton className="erp-dialog-close" aria-label="변경이력 닫기" onClick={onClose}><Close /></IconButton>
    </DialogTitle>
    <DialogContent className="drh-content">
      <div className="drh-context">
        <strong>{project}</strong><span>20{date}</span>
        <Button size="small" variant="outlined" startIcon={<RefreshOutlined />} onClick={() => refresh(n => n + 1)}>새로고침</Button>
      </div>
      {dirty && <div className="drh-warning">저장 전인 수정 내용은 이력에 표시되지 않습니다.</div>}
      <HistoryBrowser key={JSON.stringify([project, date, revision])} project={project} date={date} />
    </DialogContent>
  </Dialog>;
}
