import { useState } from 'react';
import { Button } from '@mui/material';
import TableRowsOutlined from '@mui/icons-material/TableRowsOutlined';
import DateRangeOutlined from '@mui/icons-material/DateRangeOutlined';
import OpenInNewOutlined from '@mui/icons-material/OpenInNewOutlined';
import { dashboardTimeline } from '../utils/dashboardTimeline.js';

function SummaryMetric({ label, value, unit, children }) {
  return (
    <div className="erp-metric">
      <dt>{label}</dt>
      <dd><strong>{value}</strong>{unit}{children}</dd>
    </div>
  );
}

export function DashboardSummary({ totals, compact }) {
  const { totalProjects, todayWorkers, submittedReports, averageProgress } = totals;
  const missing = totalProjects - submittedReports;
  return (
    <dl className={compact ? 'erp-metrics is-compact' : 'erp-metrics'} aria-label="전체 현장 요약">
      <SummaryMetric label="전체 현장" value={totalProjects} unit="개" />
      <SummaryMetric label="금일 총출력" value={todayWorkers.toLocaleString()} unit="명" />
      <SummaryMetric label="금일 일보 등록" value={submittedReports} unit={'/ ' + totalProjects}>
        {missing > 0 && <span className="erp-missing">미등록 {missing}</span>}
      </SummaryMetric>
      <SummaryMetric label="평균 작업 공정률" value={averageProgress.toFixed(1)} unit="%">
        {!compact && <small>전체 공정 · 전체 세대 기준</small>}
      </SummaryMetric>
    </dl>
  );
}

function PeriodCell({ timeline, index }) {
  const isHeading = index === undefined;
  const bar = timeline.bars[index];
  const Tag = isHeading ? 'th' : 'td';
  return (
    <Tag className="erp-time">
      <div className="erp-scale">
        {timeline.years.map(({ year, left, width }) => (
          <span key={year} style={{ left: left + '%', width: width + '%' }}>
            {isHeading && year}
          </span>
        ))}
        {bar && (
          <div className="erp-period" style={{ left: bar.left + '%', width: bar.width + '%' }}>
            <div style={{ width: bar.elapsed + '%' }} />
          </div>
        )}
        <i className="erp-today" style={{ left: timeline.marker + '%' }} />
      </div>
      {!isHeading && !bar && <span className="erp-no-date">일정 미등록</span>}
    </Tag>
  );
}

function ReportLink({ project, label, registered, onPreview }) {
  const status = registered ? '등록' : '미등록';
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={[project.projectName, label, status, '미리보기'].join(' ')}
      className={registered ? 'erp-link' : 'erp-link erp-missing'}
      onClick={() => onPreview(project)}
    >
      {status}
    </button>
  );
}

export default function AdminProjectOverview({
  projects, todayKey, onOpenProject, onPreviewDaily, onPreviewWeekly,
}) {
  const [details, setDetails] = useState(false);
  const timeline = dashboardTimeline(projects, todayKey);
  const showPeriod = !details && timeline;
  const title = showPeriod ? '현장별 공사 기간' : '현장별 세부 현황';

  return (
    <section className="erp-projects">
      <header className="erp-section-heading">
        <h2>{title}</h2>
        <div className="erp-actions admin-dashboard-no-print">
          {timeline && (
            <Button size="small" startIcon={details ? <DateRangeOutlined /> : <TableRowsOutlined />}
              onClick={() => setDetails(!details)}>
              {details ? '공사 기간 보기' : '세부 현황 보기'}
            </Button>
          )}
        </div>
      </header>
      <div className="erp-project-scroll">
        <table aria-label={title} className={showPeriod ? 'erp-project-table' : 'erp-project-table is-detailed'}>
          <thead>
            <tr>
              <th className="erp-site">현장명</th>
              {showPeriod ? <PeriodCell timeline={timeline} /> : (
                <>
                  <th>동 수</th><th>전체 세대</th><th>완료 공정</th><th>전일 누계</th>
                </>
              )}
              <th>공정률</th><th>금일 출력</th>
              {!showPeriod && <th>누계 출력</th>}
              <th>금일 일보</th>
              <th>주간 업무</th>
              <th className="admin-dashboard-no-print">바로가기</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((project, index) => (
              <tr key={project.projectName}>
                <th scope="row" className="erp-site">
                  <div>{project.projectName}</div>
                  <small>
                    {timeline?.bars[index] && <span>{project.startDate} – {project.endDate}</span>}
                    <span className={project.dDayState === 'expired' ? 'erp-missing' : undefined}>
                      {timeline?.bars[index] ? project.dDayLabel : '일정 미등록'}
                    </span>
                  </small>
                  {showPeriod && (
                    <span className="erp-print-detail">
                      {project.buildingCount}개 동 · {project.totalUnits.toLocaleString()}세대 · 공정 완료 {project.fullyCompletedProcessCount}건
                      <br />전일 누계 {project.previousWorkers.toLocaleString()}명 · 누계 출력 {project.cumulativeWorkers.toLocaleString()}명
                    </span>
                  )}
                </th>
                {showPeriod ? <PeriodCell timeline={timeline} index={index} /> : (
                  <>
                    <td>{project.buildingCount}동</td>
                    <td>{project.totalUnits.toLocaleString()}세대</td>
                    <td>{project.fullyCompletedProcessCount.toLocaleString()}건</td>
                    <td>{project.previousWorkers.toLocaleString()}명</td>
                  </>
                )}
                <td className="erp-rate">{project.progressRate.toFixed(1)}%</td>
                <td>
                  <button type="button" className="erp-worker-link" aria-haspopup="dialog"
                    aria-label={`${project.projectName} 금일 출력 ${project.todayWorkers.toLocaleString()}명 명단`}
                    onClick={() => onPreviewDaily(project, true)}>
                    {project.todayWorkers.toLocaleString()}명
                  </button>
                </td>
                {!showPeriod && <td>{project.cumulativeWorkers.toLocaleString()}명</td>}
                <td><ReportLink project={project} label="일보" registered={project.hasTodayReport} onPreview={onPreviewDaily} /></td>
                <td><ReportLink project={project} label="주간 업무" registered={project.hasWeeklyReport} onPreview={onPreviewWeekly} /></td>
                <td className="admin-dashboard-no-print">
                  <Button size="small" variant="outlined" onClick={() => onOpenProject(project.projectName)}
                    endIcon={<OpenInNewOutlined />}>현장 열기</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showPeriod && (
        <div className="erp-legend">
          <span>경과 기간</span><span>잔여 기간</span><span>기준일</span>
        </div>
      )}
    </section>
  );
}
