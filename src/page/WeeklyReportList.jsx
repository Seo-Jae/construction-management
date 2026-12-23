import { useEffect, useState } from 'react';
import { Alert, Button } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RefreshIcon from '@mui/icons-material/Refresh';
import EditIcon from '@mui/icons-material/EditOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import ViewIcon from '@mui/icons-material/VisibilityOutlined';
import ListIcon from '@mui/icons-material/FormatListBulleted';
import { REPORT_STATUS_META } from '../utils/reportDocuments.js';
import { savedWeeklyHighlights } from '../utils/weeklyReportForm.js';
import WeeklyReportSummary from './WeeklyReportSummary.jsx';

function Status({ status }) {
  return <span className="wr-status" data-status={status}>{REPORT_STATUS_META[status]?.label || status}</span>;
}

export default function WeeklyReportList({
  documents, currentUserId, loading, errorMessage, downloadingId, onRefresh,
  onCreate, onEdit, onPreview, onDownload, formatDate,
}) {
  const [selectedId, setSelectedId] = useState(null);
  const active = documents.find(item => item.id === selectedId);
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
      <header className="wr-heading">
        <h1>주간 업무 보고</h1>
        <div className="wr-actions">
          <Button variant="outlined" startIcon={<RefreshIcon />} disabled={loading} onClick={onRefresh}>새로고침</Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={onCreate}>새 보고 작성</Button>
        </div>
      </header>
      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
      <div className={'wr-list-layout' + (active ? ' has-detail' : '')}>
        <div className="wr-panel">
          <div className="wr-panel-title"><h2><ListIcon />보고 목록</h2><span>전체 {documents.length}건</span></div>
          <div className="wr-scroll" aria-busy={loading}>
            <div className="wr-list-grid wr-list-header">
              <span>보고 기간</span><span className="wr-author">작성자</span>
              <span className="wr-written">작성일</span><span className="wr-requested">결재 요청일</span>
              <span className="wr-completed">결재 완료일</span><span>결재 상태</span>
              {!active && <span className="wr-quick">문서 작업</span>}
            </div>
            {!documents.length && <div className="wr-empty">{loading ? '보고서 조회 중…' : '작성된 주간 업무 보고가 없습니다.'}</div>}
            {documents.map(item => {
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
