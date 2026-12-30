import { useWorkLoading } from '../hooks/useWorkLoading.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { fetchReportDocuments, toApprovalRequest } from '../utils/reportDocuments.js';
import ProposalReportList from './ProposalReportList.jsx';
import WeeklyReportList from './WeeklyReportList.jsx';
import { fetchWeeklyArchive, mergeWeeklyReports } from '../utils/weeklyReportArchive.js';
import ApprovalReportViewer from './ApprovalReportViewer.jsx';
import { downloadApprovalReportExcel } from '../utils/approvalReportExcel.js';

const formatDate = (value) => {
  if (!value) return '-';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
};

export default function ReportDocumentList({
  reviewLink,
  reportType,
  reportName,
  projectName,
  onCreate,
  onEdit,
}) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const requestId = useRef(0);
  const [previewDocument, setPreviewDocument] = useState(null);
  const [downloadingId, setDownloadingId] = useState('');
  const [currentUserId, setCurrentUserId] = useState('');
  const [currentUserRole, setCurrentUserRole] = useState('');

  useEffect(() => {
    let active = true;

    const loadCurrentUser = async () => {
      const {
        data,
        error,
      } = await supabase.auth.getUser();

      if (error) {
        console.error('보고서 목록 사용자 확인 실패:', error);
        return;
      }

      const userId = data?.user?.id || '';

      if (!active) return;
      setCurrentUserId(userId);

      if (!userId || reportType === 'weekly') return;

      const {
        data: profile,
        error: profileError,
      } = await supabase
        .from('user_profiles')
        .select('role')
        .eq('auth_user_id', userId)
        .maybeSingle();

      if (profileError) {
        console.error('보고서 목록 사용자 권한 확인 실패:', profileError);
        return;
      }

      if (active) {
        setCurrentUserRole(profile?.role || '');
      }
    };

    loadCurrentUser();

    return () => {
      active = false;
    };
  }, [reportType]);

  const [foreground, setForeground] = useState(true);
  useWorkLoading(loading && foreground);
  const loadDocuments = useCallback(async (background = false) => {
    setForeground(background !== true);
    if (!projectName) return;

    const id = ++requestId.current;
    setLoading(true);
    setErrorMessage('');

    try {
      const [rows, archive] = await Promise.all([
        fetchReportDocuments({ reportType, projectName }),
        reportType === 'weekly' ? fetchWeeklyArchive(supabase, projectName).catch(error => {
          console.error('주간 업무 보고 보관본 조회 실패', error);
          if (id === requestId.current) setErrorMessage('기존 주간보고 보관본을 불러오지 못했습니다. 새로고침해 주세요.');
          return [];
        }) : null,
      ]);
      if (id !== requestId.current) return;
      if (reviewLink?.recordId && reportType === 'weekly') {
        const source = archive.filter(row => row.id === reviewLink.recordId &&
          row.week_start === reviewLink.period && row.project_name === projectName);
        const original = mergeWeeklyReports([], source, projectName);
        if (!original.length) setErrorMessage('해당 주차의 완료 보고서를 찾지 못했습니다. 회원 관리에서 다시 점검해 주세요.');
        setDocuments(original);
      } else {
        setDocuments(archive ? mergeWeeklyReports(rows, archive, projectName) : rows);
      }
    } catch (error) {
      if (id !== requestId.current) return;
      console.error(`${reportName} 목록 조회 실패:`, error);
      setErrorMessage(
        error?.message || `${reportName} 목록을 불러오지 못했습니다.`,
      );
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [projectName, reportName, reportType, reviewLink]);

  useEffect(() => {
    const initial = window.setTimeout(loadDocuments, 0);

    const handleChanged = () => loadDocuments(true);
    const timer = window.setInterval(handleChanged, 30 * 1000);

    window.addEventListener('focus', handleChanged);
    window.addEventListener('report-documents-changed', handleChanged);
    window.addEventListener('approval-workflow-changed', handleChanged);

    return () => {
      requestId.current = 0;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener('focus', handleChanged);
      window.removeEventListener('report-documents-changed', handleChanged);
      window.removeEventListener('approval-workflow-changed', handleChanged);
    };
  }, [loadDocuments]);

  const previewRequest = useMemo(
    () =>
      previewDocument
        ? toApprovalRequest(
            previewDocument,
            previewDocument.approval_steps || [],
          )
        : null,
    [previewDocument],
  );

  const handleDownload = async (event, document) => {
    event.stopPropagation();
    setDownloadingId(document.id);
    setErrorMessage('');

    try {
      await downloadApprovalReportExcel(
        toApprovalRequest(document, document.approval_steps || []),
      );
    } catch (error) {
      console.error(`${reportName} 다운로드 실패:`, error);
      setErrorMessage(
        error?.message || `${reportName} 파일을 만들지 못했습니다.`,
      );
    } finally {
      setDownloadingId('');
    }
  };

  const List = reportType === 'weekly' ? WeeklyReportList : ProposalReportList;
  return (
    <>
      <List
        initialArchiveId={reviewLink?.recordId}
        documents={documents} currentUserId={currentUserId} currentUserRole={currentUserRole}
        loading={loading} errorMessage={errorMessage} downloadingId={downloadingId}
        onRefresh={loadDocuments} formatDate={formatDate} onCreate={onCreate}
        onEdit={onEdit} onPreview={setPreviewDocument} onDownload={handleDownload}
      />
      {previewRequest && (
        <ApprovalReportViewer open request={previewRequest} onClose={() => setPreviewDocument(null)} />
      )}
    </>
  );
}
