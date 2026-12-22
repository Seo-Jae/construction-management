import { useId, useState } from 'react';
import { Alert, Button, Drawer, IconButton } from '@mui/material';
import CloseOutlined from '@mui/icons-material/CloseOutlined';
import ExpandMoreOutlined from '@mui/icons-material/ExpandMoreOutlined';
import { dailyRoster } from '../utils/dashboardDailyWorkers.js';
import ApprovalReportViewer from './ApprovalReportViewer.jsx';

function ReportPanel({ open, onClose, type, projectName, dateLabel, busy, action, children }) {
  const titleId = useId();
  const title = type === 'weekly' ? '주간 업무' : '금일 일보';

  return (
    <Drawer
      anchor="right"
      sx={{ zIndex: (theme) => theme.zIndex.modal }}
      open={open}
      onClose={busy ? undefined : onClose}
      className={`erp-dialog erp-report-panel is-${type}`}
      slotProps={{
        paper: { role: 'dialog', 'aria-modal': true, 'aria-labelledby': titleId },
        backdrop: { sx: { bgcolor: 'rgba(14, 37, 58, .22)' } },
      }}
    >
      <header>
        <div>
          <h2 id={titleId}>{title} <span>{projectName}</span></h2>
          {dateLabel && <time>{dateLabel}</time>}
        </div>
        <IconButton color="inherit" size="small" onClick={onClose} disabled={busy} aria-label="미리보기 닫기">
          <CloseOutlined fontSize="small" />
        </IconButton>
      </header>
      <div className={`erp-report-body is-${type}`}>{children}</div>
      <footer>
        <Button variant="outlined" size="small" disabled={busy} onClick={onClose}>닫기</Button>
        {action}
      </footer>
    </Drawer>
  );
}

function DailyPanelBody({ project, showWorkers, onOpenProject, onClose }) {
  const [expanded, setExpanded] = useState(showWorkers);
  const listId = useId();
  const workers = expanded ? dailyRoster(project.todayReport?.workers) : [];
  const formatCount = (value) => value.toLocaleString('ko-KR') + '명';

  return (
    <>
      <button type="button" className="erp-today-toggle" aria-expanded={expanded} aria-controls={listId}
        onClick={() => setExpanded(!expanded)}>
        금일 출력
        <strong>{formatCount(project.todayWorkers)}</strong>
        <ExpandMoreOutlined fontSize="small" />
      </button>
      <div id={listId} className="erp-roster" hidden={!expanded}>
        {workers.length ? (
          <table aria-label="금일 출력 명단">
            <thead><tr><th>공정</th><th>성명</th><th>세부공정</th></tr></thead>
            <tbody>
              {workers.map(({job, name, process}, index) => (
                <tr key={index}><td>{job}</td><td>{name}</td><td>{process}</td></tr>
              ))}
            </tbody>
          </table>
        ) : project.todayReport && <p>금일 출력 인원이 없습니다.</p>}
      </div>
      {!project.todayReport && <Alert severity="info">금일 공사일보가 아직 등록되지 않았습니다.</Alert>}
      <dl className="erp-report-totals">
        <div><dt>전일 누계</dt><dd>{formatCount(project.previousWorkers)}</dd></div>
        <div><dt>누계 출력</dt><dd>{formatCount(project.cumulativeWorkers)}</dd></div>
      </dl>
      <Button fullWidth variant="outlined" onClick={() => {
        onClose();
        onOpenProject(project.projectName);
      }}>현장 상세</Button>
    </>
  );
}

export default function AdminDashboardReportPreview({
  open, type, projectName, dateKey, report, onClose, project, showWorkers, onOpenProject,
}) {
  if (type === 'weekly' && report) {
    const weeklyRequest = {
      display_period: report.display_period,
      id: report.id,
      report_type: 'weekly',
      report_title: `주간 업무 보고 ${
        report.display_period ||
        report?.payload?.period?.display ||
        ''
      }`,
      report_key: `weekly:${report.week_start}`,
      project_name:
        report.project_name || projectName,
      requester_name:
        report.author_name ||
        report?.payload?.managerName ||
        '',
      payload: report.payload || {},
      status: 'approved',
      approval_steps: [],
    };

    return (
      <ApprovalReportViewer
        weeklyPanel={ReportPanel}
        open={open}
        request={weeklyRequest}
        onClose={onClose}
      />
    );
  }

  return (
    <ReportPanel open={open} onClose={onClose} type={type} projectName={projectName} dateLabel={dateKey}>
      {type === 'weekly' ? (
        <Alert severity="info">이번 주 주간 업무 보고가 아직 등록되지 않았습니다.</Alert>
      ) : project && (
        <DailyPanelBody key={projectName} project={project} showWorkers={showWorkers}
          onClose={onClose} onOpenProject={onOpenProject} />
      )}
    </ReportPanel>
  );
}
