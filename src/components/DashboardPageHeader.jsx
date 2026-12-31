import { useState } from 'react';
import { createPortal } from 'react-dom';
import DashboardToast from './DashboardToast.jsx';
import HeaderMenuTitle from './HeaderMenuTitle.jsx';
import MainToolbar from './MainToolbar.jsx';
import SystemNoticeDetailDialog from './SystemNoticeDialog.jsx';
import useDashboardNotices from '../hooks/useDashboardNotices.js';
import SystemNoticeEditor from './SystemNoticeEditor.jsx';

export default function DashboardPageHeader({ container, title, view, userId, projectName, canApprove, canWriteNotices, onNavigate }) {
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const { notices, selectedNoticeId, setSelectedNoticeId, loadNotices, revision,
    createNotice, editorProps } = useDashboardNotices(canWriteNotices, setToast);
  if (!container) return null;
  return <>
    {createPortal(<>
      <HeaderMenuTitle title={title} view={view} userId={userId} />
      <MainToolbar userId={userId} projectName={projectName}
        canApprove={canApprove} onNavigate={onNavigate} onReloadNotices={loadNotices}
        onNotice={(id) => { setSelectedNoticeId(id); setNoticeOpen(true); }} />
    </>, container)}
    <SystemNoticeDetailDialog key={revision} open={noticeOpen && !editorProps} notices={notices}
      selectedId={selectedNoticeId} onSelect={setSelectedNoticeId} onCreate={createNotice}
      onClose={() => setNoticeOpen(false)} />
    {editorProps && <SystemNoticeEditor {...editorProps} />}
    <DashboardToast severity={toast?.severity} message={toast?.message || ''} onClose={() => setToast(null)} />
  </>;
}
