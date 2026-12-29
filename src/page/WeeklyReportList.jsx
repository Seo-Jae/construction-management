import { useEffect, useState } from 'react';
import { Alert, Button } from '@mui/material';
import EditIcon from '@mui/icons-material/EditOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import ViewIcon from '@mui/icons-material/VisibilityOutlined';
import { ReportFilter, ReportListHeader, ReportStatus as Status } from './ReportChrome.jsx';
import { savedWeeklyHighlights } from '../utils/weeklyReportForm.js';
import WeeklyReportSummary from './WeeklyReportSummary.jsx';

export default function WeeklyReportList({
  documents, currentUserId, loading, errorMessage, downloadingId, onRefresh,
  onCreate, onEdit, onPreview, onDownload, formatDate, initialArchiveId,
}) {
  const [selectedId, setSelectedId] = useState(initialArchiveId ? 'archive:' + initialArchiveId : null);
  const [filter, setFilter] = useState('all');
  const rows = documents.filter(item => filter === 'all' || item.status === filter);
  const active = rows.find(item => item.id === selectedId);
  const canEdit = item => !item.archived && currentUserId && item.author_user_id === currentUserId;

  useEffect(() => {
    if (!active) return;
    const dismiss = e => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"]')) setSelectedId(null);
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [active]);

  const actions = item => (
    <div className="wr-actions">
      <Button variant="outlined" startIcon={<ViewIcon />} onClick={() => onPreview(item)}>미리보기</Button>
      <Button variant="outlined" startIcon={<DownloadIcon />} disabled={downloadingId === item.id}
        onClick={e => onDownload(e, item)}>엑셀</Button>
      {canEdit(item) && <Button variant={active ? 'contained' : 'outlined'} startIcon={<EditIcon />}
        onClick={() => onEdit(item)}>{item.status === 'approved' ? '수정' : '이어서 작성'}</Button>}
    </div>
  );

  return (
    <section className="wr-page">
      {initialArchiveId ? <div className="wr-panel-title"><h2>주간 업무 보고 · 원본 조회</h2>
        <Button size="small" variant="outlined" disabled={loading} onClick={onRefresh}>새로고침</Button>
      </div> : <ReportListHeader title="주간 업무 보고" createLabel="새 보고 작성" loading={loading}
        onRefresh={onRefresh} onCreate={onCreate} />}
      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
      <div className={'wr-list-layout' + (active ? ' has-detail' : '')}>
        <div className="wr-panel">
          <ReportFilter documents={documents} value={filter}
            onChange={key => { setFilter(key); setSelectedId(null); }} />
          <div className="wr-scroll" aria-busy={loading}>
            <div className="wr-list-grid wr-list-header">
              <span>보고 기간</span><span className="wr-author">작성자</span>
              <span className="wr-written">작성일</span><span className="wr-requested">결재 요청일</span>
              <span className="wr-completed">결재 완료일</span><span>결재 상태</span>
              {!active && <span className="wr-quick">문서 작업</span>}
            </div>
            {!rows.length && <div className="report-empty">{loading ? '보고서 조회 중…' : '해당하는 주간 업무 보고가 없습니다.'}</div>}
            {rows.map(item => {
              const highlight = savedWeeklyHighlights(item.payload)[0];
              return (
                <div className="wr-list-grid wr-list-row" key={item.id} data-selected={selectedId === item.id}>
                  <button type="button" className="wr-open" aria-pressed={selectedId === item.id}
                    onClick={() => setSelectedId(selectedId === item.id ? null : item.id)}>
                    <strong>{item.payload?.period?.display || item.title}</strong>
                    {highlight && <span title={highlight}>{highlight}</span>}
                  </button>
                  <span className="wr-author">{item.author_name} {item.author_position}</span>
                  <span className="wr-written">{formatDate(item.created_at)}</span>
                  <span className="wr-requested">{formatDate(item.submitted_at)}</span>
                  <span className="wr-completed">{item.status === 'approved' ? formatDate(item.completed_at) : '–'}</span>
                  <span><Status status={item.status} /></span>
                  {!active && <div className="wr-quick">{actions(item)}</div>}
                </div>
              );
            })}
          </div>
        </div>
        {active && (
          <aside className="wr-panel wr-detail">
            <div className="wr-panel-title">
              <h2>{active.archived ? '보고 상세 · 보관본 (읽기 전용)' : '보고 상세'}</h2>
              <button type="button" className="wr-close" aria-label="보고 상세 닫기" onClick={() => setSelectedId(null)}><CloseIcon /></button>
            </div>
            <div className="wr-detail-tools"><Status status={active.status} />{actions(active)}</div>
            <div className="wr-scroll" key={active.id}>
              <div className="wr-list-info">
                <span>작성자 <b>{active.author_name} {active.author_position}</b></span>
                <span>작성일 {formatDate(active.created_at)}</span>
                {active.submitted_at && <span>결재 요청일 {formatDate(active.submitted_at)}</span>}
                {active.status === 'approved' && <span>결재 완료일 {formatDate(active.completed_at)}</span>}
              </div>
              <WeeklyReportSummary compact payload={active.payload || {}} />
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}
