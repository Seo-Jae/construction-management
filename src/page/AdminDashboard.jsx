import { hasMeaningfulDailyReport } from '../utils/dashboardReportTasks.js';
// v52.48.5.44.8.1 Admin Dashboard 날짜 parser 안전수정
// v52.48.5.44.8 현장관리 시작일·종료일 연동
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  CircularProgress,
  IconButton,
  Paper,
  SvgIcon,
  Tooltip,
} from '@mui/material';
import { supabase } from '../supabaseClient';
import { countUniqueUnits } from '../utils/buildingUnits.js';
import AdminDashboardReportPreview from './AdminDashboardReportPreview.jsx';
import AdminDashboardScheduleBoard from './AdminDashboardScheduleBoard.jsx';

import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined';
import DashboardToast from '../components/DashboardToast.jsx';
import { parseDateKeyToUtc } from '../utils/dashboardTimeline.js';
import AdminProjectOverview, { DashboardSummary } from './AdminProjectOverview.jsx';
import './AdminDashboard.css';

const PAGE_SIZE = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const LEGACY_PROJECT_SCHEDULES = {
  '한라건설 용인금어지구': {
    startDate: '25.06.30',
    endDate: '26.12.31',
  },
  '현대건설 용인마크밸리': {
    startDate: '25.10.31',
    endDate: '27.12.07',
  },
  '대우건설 용인현장': {
    startDate: '26.04.15',
    endDate: '28.02.29',
  },
};

const formatAdminScheduleDate = (
  value,
) => {
  const text =
    String(value || '').trim();

  if (!text) return '';

  const normalized =
    text.replace(/-/g, '.');
  const parts =
    normalized.split('.');

  if (parts.length !== 3) {
    return '';
  }

  const [
    year,
    month,
    day,
  ] = parts;

  const yy =
    year.length === 4
      ? year.slice(2)
      : year;

  if (
    !/^\d{2}$/.test(yy) ||
    !/^\d{2}$/.test(month) ||
    !/^\d{2}$/.test(day)
  ) {
    return '';
  }

  return `${yy}.${month}.${day}`;
};

const pad2 = (value) => String(value).padStart(2, '0');

const getProjectSchedule = (
  projectName,
  todayKey,
  projectBuildings = [],
  registry = {},
) => {
  const configs = (
    Array.isArray(
      projectBuildings,
    )
      ? projectBuildings
      : []
  )
    .map(
      (row) =>
        row?.config_json || {},
    )
    .filter(Boolean);

  const configuredStartDate =
    configs
      .map((config) =>
        formatAdminScheduleDate(
          config.projectStartDate ||
            config.project_start_date ||
            config.startDate ||
            config.start_date,
        ),
      )
      .find(Boolean);

  const configuredEndDate =
    configs
      .map((config) =>
        formatAdminScheduleDate(
          config.projectEndDate ||
            config.project_end_date ||
            config.endDate ||
            config.end_date,
        ),
      )
      .find(Boolean);

  const legacy =
    LEGACY_PROJECT_SCHEDULES[
      projectName
    ] || {};

  const schedule = {
    startDate:
      formatAdminScheduleDate(registry.start_date) || configuredStartDate ||
      formatAdminScheduleDate(
        legacy.startDate,
      ),
    endDate:
      formatAdminScheduleDate(registry.end_date) || configuredEndDate ||
      formatAdminScheduleDate(
        legacy.endDate,
      ),
  };

  if (
    !schedule.startDate ||
    !schedule.endDate
  ) {
    return {
      startDate: '-',
      endDate: '-',
      startSort:
        Number.MAX_SAFE_INTEGER,
      dDayLabel: '일정 미등록',
      dDayState: 'unknown',
    };
  }

  const todayUtc =
    parseDateKeyToUtc(todayKey);
  const startUtc =
    parseDateKeyToUtc(
      schedule.startDate,
    );
  const endUtc =
    parseDateKeyToUtc(
      schedule.endDate,
    );

  let dDayLabel = 'D-000';
  let dDayState = 'active';

  if (
    todayUtc !== null &&
    endUtc !== null
  ) {
    const remainingDays =
      Math.round(
        (endUtc - todayUtc) /
          DAY_MS,
      );

    if (remainingDays > 0) {
      dDayLabel =
        `D-${String(
          remainingDays,
        ).padStart(3, '0')}`;
    } else if (
      remainingDays === 0
    ) {
      dDayLabel = 'D-DAY';
      dDayState = 'today';
    } else {
      dDayLabel =
        `D+${String(
          Math.abs(
            remainingDays,
          ),
        ).padStart(3, '0')}`;
      dDayState = 'expired';
    }
  }

  return {
    ...schedule,
    startSort:
      startUtc === null
        ? Number.MAX_SAFE_INTEGER
        : startUtc,
    dDayLabel,
    dDayState,
  };
};

const formatKoreaISODate = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const values = {};

  formatter.formatToParts(date).forEach((part) => {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  });

  return `${values.year}-${values.month}-${values.day}`;
};

const formatUtcDateToISO = (utcValue) => {
  const date = new Date(utcValue);

  return [
    date.getUTCFullYear(),
    pad2(date.getUTCMonth() + 1),
    pad2(date.getUTCDate()),
  ].join('-');
};

const getKoreaWeekRange = (date = new Date()) => {
  const isoDate = formatKoreaISODate(date);
  const [year, month, day] = isoDate
    .split('-')
    .map(Number);
  const todayUtc = Date.UTC(
    year,
    month - 1,
    day,
  );
  const dayOfWeek = new Date(todayUtc).getUTCDay();
  const weekStartUtc =
    todayUtc - dayOfWeek * DAY_MS;
  const weekEndUtc =
    weekStartUtc + 6 * DAY_MS;

  return {
    weekStart: formatUtcDateToISO(weekStartUtc),
    weekEnd: formatUtcDateToISO(weekEndUtc),
  };
};

const formatKoreaLongDate = (
  date = new Date(),
) =>
  new Intl.DateTimeFormat(
    'ko-KR',
    {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    },
  ).format(date);

const formatKoreaYYMMDD = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const values = {};

  formatter.formatToParts(date).forEach((part) => {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  });

  const yy = String(values.year).slice(2);
  return `${yy}.${values.month}.${values.day}`;
};

const dateKeyToNumber = (dateKey) => {
  const parts = String(dateKey || '')
    .split('.')
    .map(Number);

  if (
    parts.length !== 3 ||
    parts.some((value) => !Number.isFinite(value))
  ) {
    return null;
  }

  const [yy, mm, dd] = parts;
  return (2000 + yy) * 10000 + mm * 100 + dd;
};

function PrinterIcon(props) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path d="M6 9V3h12v6h1a3 3 0 0 1 3 3v5h-4v4H6v-4H2v-5a3 3 0 0 1 3-3h1Zm2-4v4h8V5H8Zm8 14v-5H8v5h8Zm3-4h1v-3a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v3h2v-3h12v3h1Z" />
    </SvgIcon>
  );
}

function RefreshIcon(props) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.75 10h-2.1A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z" />
    </SvgIcon>
  );
}

function CollapseIcon(props) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path d="m7.41 14.59 4.59-4.58 4.59 4.58L18 13.17l-6-6-6 6 1.41 1.42Z" />
    </SvgIcon>
  );
}

const calculateProjectUnits = (settings) =>
  settings.reduce(
    (total, row) =>
      total + countUniqueUnits(row?.config_json || {}),
    0,
  );

const calculateWorkerCount = (workers) =>
  (Array.isArray(workers) ? workers : []).reduce((total, worker) => {
    const day = Number(worker?.day) || 0;
    const night = Number(worker?.night) || 0;
    return total + day + night;
  }, 0);

const fetchAllRows = async (table, columns, queryBuilder) => {
  const rows = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from(table)
      .select(columns)
      .range(from, from + PAGE_SIZE - 1);

    if (typeof queryBuilder === 'function') {
      query = queryBuilder(query);
    }

    const { data, error } = await query;

    if (error) throw error;

    const page = Array.isArray(data) ? data : [];
    rows.push(...page);

    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
};

export default function AdminDashboard({
  processOptions = [],
  onOpenProject,
  allowedProjectNames = null,
  canEdit = false,
}) {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [previewState, setPreviewState] = useState({
    open: false,
    type: 'daily',
    projectName: '',
    dateKey: '',
    report: null,
  });
  const [koreaTodayKey, setKoreaTodayKey] = useState(() =>
    formatKoreaYYMMDD(),
  );
  const allowedProjectsKey = Array.isArray(allowedProjectNames)
    ? [...new Set(
        allowedProjectNames
          .map((projectName) => String(projectName || '').trim())
          .filter(Boolean),
      )]
        .sort((first, second) =>
          first.localeCompare(second, 'ko', { numeric: true }),
        )
        .join('\u0001')
    : '*';

  const [
    headerCollapsed,
    setHeaderCollapsed,
  ] = useState(
    () =>
      window.localStorage.getItem(
        'admin-dashboard-header-collapsed',
      ) === 'true',
  );

  const [
    summaryCollapsed,
    setSummaryCollapsed,
  ] = useState(
    () =>
      window.localStorage.getItem(
        'admin-dashboard-summary-collapsed',
      ) === 'true',
  );

  const [
    projectsCollapsed,
    setProjectsCollapsed,
  ] = useState(
    () =>
      window.localStorage.getItem(
        'admin-dashboard-projects-collapsed',
      ) === 'true',
  );

  useEffect(() => {
    window.localStorage.setItem(
      'admin-dashboard-header-collapsed',
      String(headerCollapsed),
    );
  }, [headerCollapsed]);

  useEffect(() => {
    window.localStorage.setItem(
      'admin-dashboard-summary-collapsed',
      String(summaryCollapsed),
    );
  }, [summaryCollapsed]);

  useEffect(() => {
    window.localStorage.setItem(
      'admin-dashboard-projects-collapsed',
      String(projectsCollapsed),
    );
  }, [projectsCollapsed]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKey = formatKoreaYYMMDD();

      setKoreaTodayKey((currentKey) =>
        currentKey === nextKey ? currentKey : nextKey,
      );
    }, 60 * 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    setLoadFailed(false);

    try {
      const todayKey = koreaTodayKey;

      const currentWeek = getKoreaWeekRange();
      const scopedProjectNames =
        allowedProjectsKey === '*'
          ? null
          : allowedProjectsKey
            ? allowedProjectsKey.split('\u0001')
            : [];
      const applyProjectScope = (query) => {
        if (scopedProjectNames === null) return query;
        if (scopedProjectNames.length === 0) {
          return query.eq('project_name', '__NO_PROJECT_ACCESS__');
        }
        return query.in('project_name', scopedProjectNames);
      };

      const [
        buildingRows,
        dailyReports,
        progressRows,
        weeklyReports,
        registryRows,
      ] = await Promise.all([
        fetchAllRows(
          'building_settings',
          'project_name, building_name, config_json',
          applyProjectScope,
        ),
        fetchAllRows(
          'daily_reports',
          'project_name, date, workers, tasks, today_task, tomorrow_task, status',
          applyProjectScope,
        ),
        fetchAllRows(
          'unit_progress',
          'project_name, building, unit, process_type, status',
          applyProjectScope,
        ),
        fetchAllRows(
          'weekly_reports',
          'id, project_name, week_start, week_end, display_period, author_name, payload, status, completed_at, created_at',
          (query) =>
            applyProjectScope(query).eq(
              'week_start',
              currentWeek.weekStart,
            ),
        ),
        fetchAllRows('project_registry', 'project_name, start_date, end_date', applyProjectScope),
      ]);

      const projectNames = new Set();
      registryRows.forEach((row) => projectNames.add(row.project_name));

      buildingRows.forEach((row) => {
        if (row?.project_name) projectNames.add(row.project_name);
      });
      dailyReports.forEach((row) => {
        if (row?.project_name) projectNames.add(row.project_name);
      });
      progressRows.forEach((row) => {
        if (row?.project_name) projectNames.add(row.project_name);
      });
      weeklyReports.forEach((row) => {
        if (row?.project_name) projectNames.add(row.project_name);
      });

      const projectList = Array.from(projectNames)
        .map((projectName) => {
          const projectBuildings = buildingRows.filter(
            (row) => row.project_name === projectName,
          );

          const projectSchedule = getProjectSchedule(
            projectName,
            todayKey,
            projectBuildings,
            registryRows.find((row) => row.project_name === projectName),
          );
          const todayDateNumber = dateKeyToNumber(todayKey);

          const projectAllReports = dailyReports.filter(
            (row) => row.project_name === projectName,
          );

          const projectReports = projectAllReports.filter(
            (row) =>
              row.date === todayKey &&
              hasMeaningfulDailyReport(row),
          );

          const todayReport =
            projectReports.length === 0
              ? null
              : {
                  project_name: projectName,
                  date: todayKey,
                  workers: projectReports.flatMap(
                    (row) =>
                      Array.isArray(row?.workers)
                        ? row.workers
                        : [],
                  ),
                  tasks: projectReports.flatMap(
                    (row) =>
                      Array.isArray(row?.tasks)
                        ? row.tasks
                        : [],
                  ),
                  today_task: projectReports
                    .map((row) =>
                      String(
                        row?.today_task || '',
                      ).trim(),
                    )
                    .filter(Boolean)
                    .join('\n'),
                  tomorrow_task: projectReports
                    .map((row) =>
                      String(
                        row?.tomorrow_task || '',
                      ).trim(),
                    )
                    .filter(Boolean)
                    .join('\n'),
                };

          const projectWeeklyReports = weeklyReports
            .filter(
              (row) =>
                row.project_name === projectName &&
                row.status === 'completed',
            )
            .sort((a, b) =>
              String(
                b.completed_at || b.created_at || '',
              ).localeCompare(
                String(
                  a.completed_at || a.created_at || '',
                ),
              ),
            );

          const weeklyReport =
            projectWeeklyReports[0] || null;

          const previousReports = projectAllReports.filter((row) => {
            const reportDateNumber = dateKeyToNumber(row.date);

            return (
              reportDateNumber !== null &&
              todayDateNumber !== null &&
              reportDateNumber < todayDateNumber
            );
          });

          const projectProgress = progressRows.filter(
            (row) => row.project_name === projectName,
          );

          const totalUnits = calculateProjectUnits(projectBuildings);
          const processCount = Math.max(1, processOptions.length);
          const totalProgressTargets = totalUnits * processCount;

          /*
            전체 공정률:
            전체 세대 × 전체 공정 수를 기준으로 계산합니다.

            공정 완료:
            해당 공정이 현장의 전체 세대에서 100% 완료됐을 때만
            공정 1건 완료로 집계합니다.
          */
          const uniqueCompleted = new Set();
          const completedUnitsByProcess = {};

          projectProgress.forEach((row) => {
            if (row?.status !== '작업완료' || !row?.process_type) return;

            const unitKey = [
              row.building,
              row.unit,
            ].join('|');

            const fullKey = [
              row.project_name,
              row.building,
              row.unit,
              row.process_type,
            ].join('|');

            uniqueCompleted.add(fullKey);

            if (!completedUnitsByProcess[row.process_type]) {
              completedUnitsByProcess[row.process_type] = new Set();
            }

            completedUnitsByProcess[row.process_type].add(unitKey);
          });

          const fullyCompletedProcessCount = Object.values(
            completedUnitsByProcess,
          ).filter(
            (completedUnits) =>
              totalUnits > 0 && completedUnits.size >= totalUnits,
          ).length;

          const completedProgress = uniqueCompleted.size;
          const progressRate =
            totalProgressTargets === 0
              ? 0
              : (completedProgress / totalProgressTargets) * 100;

          const previousWorkers = previousReports.reduce(
            (total, report) =>
              total + calculateWorkerCount(report?.workers),
            0,
          );

          const todayWorkers = projectReports.reduce(
            (total, report) =>
              total + calculateWorkerCount(report?.workers),
            0,
          );

          const cumulativeWorkers =
            previousWorkers + todayWorkers;

          return {
            projectName,
            buildingCount: projectBuildings.length,
            totalUnits,
            previousWorkers,
            todayWorkers,
            cumulativeWorkers,
            completedProgress,
            fullyCompletedProcessCount,
            progressRate,
            hasTodayReport: Boolean(todayReport),
            todayReport,
            hasWeeklyReport: Boolean(weeklyReport),
            weeklyReport,
            ...projectSchedule,
          };
        })
        .sort((a, b) => {
          if (a.startSort !== b.startSort) {
            return a.startSort - b.startSort;
          }

          return a.projectName.localeCompare(
            b.projectName,
            'ko',
            {
              numeric: true,
            },
          );
        });

      setProjects(projectList);
    } catch (error) {
      console.error('관리자 Dashboard 조회 오류:', error);
      setProjects([]);
      setLoadFailed(true);
      setErrorMessage('전체 현장 데이터를 불러오지 못했습니다. 잠시 후 다시 조회해 주세요.');
    } finally {
      setLoading(false);
    }
  }, [processOptions, koreaTodayKey, allowedProjectsKey]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const today = new Date(parseDateKeyToUtc(koreaTodayKey));
  const koreaTodayLabel = formatKoreaLongDate(today);
  const koreaTodayIsoLabel = formatKoreaISODate(today);

  const totals = useMemo(() => {
    const totalProjects = projects.length;
    const todayWorkers = projects.reduce(
      (sum, project) => sum + project.todayWorkers,
      0,
    );
    const submittedReports = projects.filter(
      (project) => project.hasTodayReport,
    ).length;
    const averageProgress =
      totalProjects === 0
        ? 0
        : projects.reduce(
            (sum, project) => sum + project.progressRate,
            0,
          ) / totalProjects;

    return {
      totalProjects,
      todayWorkers,
      submittedReports,
      averageProgress,
    };
  }, [projects]);

  const handlePrintDashboard = () => {
    window.print();
  };

  const handlePreviewDaily = (project) => {
    setPreviewState({
      open: true,
      type: 'daily',
      projectName: project.projectName,
      dateKey: koreaTodayKey,
      report: project.todayReport || null,
    });
  };

  const handlePreviewWeekly = (project) => {
    setPreviewState({
      open: true,
      type: 'weekly',
      projectName: project.projectName,
      dateKey: '',
      report: project.weeklyReport || null,
    });
  };

  const handleClosePreview = () => {
    setPreviewState((previous) => ({
      ...previous,
      open: false,
    }));
  };

  if (loading) {
    return (
      <Paper
        variant="outlined"
        sx={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderColor: '#cbd5e1',
        }}
      >
        <CircularProgress size={30} />
      </Paper>
    );
  }

  return (
    <>
      <style>
        {`
          @media print {
            @page {
              size: A4 landscape;
              margin: 10mm;
            }

            html,
            body {
              background: #ffffff !important;
            }

            body * {
              visibility: hidden !important;
            }

            #admin-dashboard-print-area,
            #admin-dashboard-print-area * {
              visibility: visible !important;
            }

            #admin-dashboard-print-area {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              height: auto !important;
              min-height: 0 !important;
              overflow: visible !important;
              padding: 0 !important;
              margin: 0 !important;
              background: #ffffff !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }

            #admin-dashboard-print-area .admin-dashboard-no-print {
              display: none !important;
            }

            #admin-dashboard-print-area .MuiPaper-root {
              break-inside: avoid;
              page-break-inside: avoid;
              box-shadow: none !important;
            }
          }
        `}
      </style>

      <DashboardToast message={errorMessage} severity="error" onClose={() => setErrorMessage('')} />
      <div id="admin-dashboard-print-area" className="erp-overview">
        <header className={headerCollapsed ? 'erp-heading is-compact' : 'erp-heading'}>
          <h1>전체 현장 Dashboard</h1>
          <div className="erp-actions">
            <time dateTime={koreaTodayIsoLabel}>
              <CalendarTodayOutlined />
              {headerCollapsed ? koreaTodayIsoLabel : koreaTodayLabel}
            </time>
            <Tooltip title="새로고침">
              <IconButton className="admin-dashboard-no-print" aria-label="Dashboard 새로고침" onClick={loadDashboard}>
                <RefreshIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="인쇄">
              <IconButton className="admin-dashboard-no-print" aria-label="Dashboard 인쇄" onClick={handlePrintDashboard}>
                <PrinterIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title={headerCollapsed ? '상단 펼치기' : '상단 최소화'}>
              <IconButton className="admin-dashboard-no-print" aria-label={headerCollapsed ? '전체현장 Dashboard 펼치기' : '상단 Dashboard 최소화'}
                aria-expanded={!headerCollapsed} onClick={() => setHeaderCollapsed(!headerCollapsed)}>
                <CollapseIcon sx={{ transform: headerCollapsed ? 'rotate(180deg)' : undefined }} />
              </IconButton>
            </Tooltip>
          </div>
        </header>
        <section className="erp-summary">
          <DashboardSummary totals={totals} compact={summaryCollapsed} />
          <Tooltip title={summaryCollapsed ? '요약 펼치기' : '요약 최소화'}>
            <IconButton className="admin-dashboard-no-print" aria-label={summaryCollapsed ? '요약 펼치기' : '요약 최소화'}
              aria-expanded={!summaryCollapsed} onClick={() => setSummaryCollapsed(!summaryCollapsed)}>
              <CollapseIcon sx={{ transform: summaryCollapsed ? 'rotate(180deg)' : undefined }} />
            </IconButton>
          </Tooltip>
        </section>

        {projects.length === 0 ? (
          <div className="erp-empty">
            {loadFailed ? '현장 목록을 불러오지 못했습니다.' : '조회 가능한 현장이 없습니다.'}
            <Button variant="outlined" onClick={loadDashboard} className="admin-dashboard-no-print">다시 조회</Button>
          </div>
        ) : (
          <>
            <AdminProjectOverview
              projects={projects}
              todayKey={koreaTodayKey}
              compact={projectsCollapsed}
              onToggleCompact={() => setProjectsCollapsed(!projectsCollapsed)}
              onOpenProject={onOpenProject}
              onPreviewDaily={handlePreviewDaily}
              onPreviewWeekly={handlePreviewWeekly}
            />
            <AdminDashboardScheduleBoard canEdit={canEdit} />
          </>
        )}
      </div>

      <AdminDashboardReportPreview
        open={previewState.open}
        type={previewState.type}
        projectName={previewState.projectName}
        dateKey={previewState.dateKey}
        report={previewState.report}
        onClose={handleClosePreview}
      />
    </>
  );
}
