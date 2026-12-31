import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchSystemNotices } from '../utils/systemNotices.js';
import { noticeTargetsFor } from '../utils/noticeDisplay.js';

const noticeTime = notice => Date.parse(notice.published_at || notice.updated_at || notice.created_at) || 0;
const targets = noticeTargetsFor('dashboard');

export default function useDashboardNotices(canWrite, setToast) {
  const [noticeRows, setNotices] = useState([]);
  const [selectedNoticeId, setSelectedNoticeId] = useState('');
  const [editor, setEditor] = useState(null);
  const [revision, setRevision] = useState(0);
  const noticeRequestRef = useRef(null);
  const notices = useMemo(() => noticeRows.filter(row => targets.includes(row.display_target))
    .sort((a, b) => noticeTime(b) - noticeTime(a)), [noticeRows]);

  useEffect(() => () => { noticeRequestRef.current = null; }, []);

  const loadNotices = useCallback(async () => {
    const screen = canWrite ? 'manage' : 'dashboard';
    if (noticeRequestRef.current?.screen === screen) return noticeRequestRef.current.promise;
    const request = { screen, promise: fetchSystemNotices({ screen }) };
    noticeRequestRef.current = request;
    try {
      const rows = await request.promise;
      if (noticeRequestRef.current === request) setNotices(rows);
    } catch (error) {
      if (noticeRequestRef.current === request) {
        setToast({ open: true, severity: 'error', message: '공지사항을 불러오지 못했습니다. 잠시 후 다시 확인해주세요.' });
      }
      throw error;
    } finally {
      if (noticeRequestRef.current === request) noticeRequestRef.current = null;
    }
  }, [canWrite, setToast]);

  const onSaved = (saved, created) => {
    // A late response must not bring back a notice switched to login only.
    noticeRequestRef.current = null;
    setNotices(rows => [saved, ...rows.filter(row => row.id !== saved.id)]
      .sort((a, b) => noticeTime(b) - noticeTime(a)));
    if (targets.includes(saved.display_target)) {
      setSelectedNoticeId(saved.id);
      setRevision(value => value + 1);
    }
    setEditor(null);
    setToast({ open: true, severity: 'success',
      message: created ? '새 공지사항을 등록했습니다.' : '공지사항을 수정했습니다.' });
  };

  return {
    notices, selectedNoticeId, setSelectedNoticeId, loadNotices, revision,
    createNotice: canWrite ? () => setEditor({ create: true, notices: noticeRows }) : undefined,
    manageNotices: canWrite ? () => setEditor({ create: false, notices: noticeRows }) : undefined,
    editorProps: canWrite && editor ? { ...editor, onSaved, onClose: () => setEditor(null) } : null,
  };
}
