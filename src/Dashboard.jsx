import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import {SignupInbox} from './components/SignupReview.jsx';
import BuildingStartup from './components/BuildingStartup.jsx';
import { buildingStartup } from './utils/buildingStartup.js';
import LaborStatementSettings from './page/LaborStatementSettings.jsx';
import { DashboardToastContext } from './contexts/DashboardToast.js';
import { ProcessLabelsContext } from './contexts/ProcessLabels.jsx';
import { buildMonthlyDailyReport } from './utils/monthlyDailyReportExcel.js';
import { attendanceCells, reportAttendance } from './utils/dailyReportAttendance.js';
import { splitReportNotes, withReportNotes } from './utils/dailyReportNotes.js';
import { dailyReportSuggestions } from './utils/dailyReportSuggestions.js';
// v52.48.5.44.139 자재관리 상단 관리영역·자재마스터 분리
// v52.48.5.44.118 좌측메뉴 스크롤 발생시 폭 고정
// v52.48.5.44.106 업무자료실 현장연동 시스템양식에 골구도 전달
// v52.48.5.44.89 업무자료실 메뉴·조회·최고관리자 관리
// v52.48.5.44.69 지출결의서 소속현장 기본 작성권한
// v52.48.5.44.47 가이드 설정·현재 메뉴 팝업 가이드
// v52.48.5.44.35 화면배율 Portal 목록 좌표 전역 보정
// v52.48.5.44.32 세대물량 기본 공정 정리·옵션비교 선택옵션 전용
// v52.48.5.44.31 세대 물량 관리 공정별 갑지·Excel 연동
// v52.48.5.44.30 세대 물량 관리 독립 대메뉴 분리
// v52.48.5.44.29 옵션관리 세대 물량 관리 좌·우 2분할 기본화면
// v52.48.5.44.27 90% 골구도 테두리·행간격 물리 1px 역보정
// v52.48.5.44.26 화면배율 축소분 가용높이 역보정·전체화면 채움
// v52.48.5.44.24 기본 화면 90%·사용자 배율 선택·인쇄 100% 지원
// v52.48.5.44.13 옵션현황(단열) 업로드 사용자 연결
// v52.48.5.44.12 옵션관리 메뉴·골구도 기본화면
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppBar,
  Autocomplete,
  Box,
  Button,
  Drawer,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  TextField,
  Toolbar,
  Tooltip,
  Typography,
} from '@mui/material';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import HealthAndSafetyOutlinedIcon from '@mui/icons-material/HealthAndSafetyOutlined';
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import ExcelJS from 'exceljs';
import { supabase } from './supabaseClient';
import {
  getFloorCellKeys,
  getProjectCellKeys,
} from './utils/buildingUnits.js';
import Sidebar from './components/Sidebar.jsx';
import MessengerButton from './components/MessengerButton.jsx';
import FeedbackButton from './components/FeedbackButton.jsx';
import { dashboardNavigation, isDashboardViewHidden, isDashboardViewPaused, managementAreas, resolveManagementArea } from './utils/dashboardNavigation.js';
import { StaffAlertsProvider } from './page/MainWorkAlertDialog.jsx';
import MainDashboard from './page/MainDashboard.jsx';
import './steelBlue.css';
import './workspace.css';
import DashboardToast from './components/DashboardToast.jsx';
import DashboardPageHeader from './components/DashboardPageHeader.jsx';
import DailyReport from './page/DailyReport.jsx';
import { canCloseLaborMonth } from './utils/memberPermissions.js';
import { DraftNavigation, useDraftNavigation } from './hooks/useDraftNavigation.jsx';
import { formatYYMMDD, normalizeDailyReportJob, reportDateFromKey } from './utils/dailyReportCalendar.js';
import MonthlyWorkerStatus from './page/MonthlyWorkerStatus.jsx';
import CumulativeWorkerStatus from './page/CumulativeWorkerStatus.jsx';
import ProgressInput from './page/ProgressInput.jsx';
import MultiProcessProgress from './page/MultiProcessProgress.jsx';
import ProcessSettingsPanel from './components/ProcessSettingsPanel.jsx';
import { dashboardRead } from './utils/dashboardReads.js';
import useProjectProcesses from './hooks/useProjectProcesses.js';
import { DEFAULT_PROJECT_PROCESSES } from './utils/projectProcesses.js';
import CompletionSummary from './page/CompletionSummary.jsx';
import WeeklyReport from './page/WeeklyReport.jsx';
import ProposalReport from './page/ProposalReport.jsx';
import ExpenseResolution from './page/ExpenseResolution.jsx';
import ApprovalInbox from './page/ApprovalInbox.jsx';
import WeeklyOverview from './page/WeeklyOverview.jsx';
import WeeklyOverviewArchive from './page/WeeklyOverviewArchive.jsx';
import MaterialOrderUpload from './page/MaterialOrderUpload.jsx';
import MaterialInputStatus from './page/MaterialInputStatus.jsx';
import UnitPriceAnalysis from './page/UnitPriceAnalysis.jsx';
import MaterialWallTakeoff from './page/MaterialWallTakeoff.jsx';
import LaborContractManagement from './page/LaborContractManagement.jsx';
import StatementBoard from './page/StatementBoard.jsx';
import ProgressClaimManagement from './page/ProgressClaimManagement.jsx';
import ContractItemProcessMapping from './page/ContractItemProcessMapping.jsx';
import AdminDashboard from './page/AdminDashboard.jsx';
import UserManagementWithAccessHistory from './page/UserManagementWithAccessHistory.jsx';
import ProjectManagement from './page/ProjectManagement.jsx';
import OrganizationChart from './page/OrganizationChart.jsx';
import DrawingQuantityAnalysis from './page/DrawingQuantityAnalysis.jsx';
import Messenger from './page/Messenger.jsx';
import AttendanceManagement from './page/AttendanceManagement.jsx';
import OptionManagementOverview from './page/OptionManagementOverview.jsx';
import Guide from './page/Guide.jsx';
import FeedbackCenter from './page/FeedbackCenter.jsx';
import BusinessLibrary from './page/BusinessLibrary.jsx';

const drawerWidth = 'clamp(188px, 18vw, 240px)';
const SUPABASE_PAGE_SIZE = 1000;
const PROGRESS_WRITE_CHUNK_SIZE = 500;
const ALL_PROJECTS_OPTION = '전체현장';
const EMPTY_BUILDING_CONFIGS = Object.freeze({});
const MANAGEMENT_AREA_CONSTRUCTION = 'construction';
const MANAGEMENT_AREA_SAFETY = 'safety';
const MANAGEMENT_AREA_MATERIAL = 'material';
const DEFAULT_DASHBOARD_SCALE = 0.9;
const DASHBOARD_SCALE_OPTIONS = [0.9, 1];
const DASHBOARD_SCALE_STORAGE_KEY = 'constructionManagementDashboard:uiScale';

const readStoredDashboardScale = (storageKey) => {
  try {
    const storedScale = Number(window.localStorage.getItem(storageKey));

    return DASHBOARD_SCALE_OPTIONS.includes(storedScale)
      ? storedScale
      : DEFAULT_DASHBOARD_SCALE;
  } catch (error) {
    console.warn('화면 배율 불러오기 실패:', error);
    return DEFAULT_DASHBOARD_SCALE;
  }
};

const PROJECT_DISPLAY_ORDER = [
  '한라건설 용인금어지구',
  '현대건설 용인마크밸리',
  '대우건설 용인현장',
];

const PROJECT_FREE_VIEWS = [
  'admin-dashboard',
  'user-management',
  'project-management',
  'organization-chart',
  'messenger',
  'statement-board',
  'approval-inbox',
  'weekly-overview',
  'weekly-overview-archive',
  'daily-cumulative-workers',
  'labor-worker-master',
  'business-library',
  'feedback',
  'guide',
];

const sortProjectNames = (projectNames) =>
  [...projectNames].sort((first, second) => {
    const firstIndex =
      PROJECT_DISPLAY_ORDER.indexOf(first);
    const secondIndex =
      PROJECT_DISPLAY_ORDER.indexOf(second);

    if (firstIndex !== -1 || secondIndex !== -1) {
      if (firstIndex === -1) return 1;
      if (secondIndex === -1) return -1;
      return firstIndex - secondIndex;
    }

    return String(first).localeCompare(
      String(second),
      'ko',
    );
  });

const splitIntoChunks = (items, chunkSize) => {
  const chunks = [];

  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }

  return chunks;
};

const fetchAllProgressRows = async ({
  projectName,
  processType,
}) => {
  const allRows = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('unit_progress')
      .select('building, unit, status, completion_date, completion_worker_names')
      .eq('project_name', projectName)
      .eq('process_type', processType)
      .neq('status', '작업전')
      .order('building', { ascending: true })
      .order('unit', { ascending: true })
      .range(from, from + SUPABASE_PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const rows = data || [];
    allRows.push(...rows);

    if (rows.length < SUPABASE_PAGE_SIZE) {
      break;
    }

    from += SUPABASE_PAGE_SIZE;
  }

  return allRows;
};

const fetchAllDailyReportRows = async (projectName) => {
  const allRows = [];
  let from = 0;

  while (true) {
    const { data, error } = await dashboardRead(() => supabase
      .from('daily_reports')
      .select('date,status,workers,tasks,today_task,tomorrow_task,daily_report_sheet_notes(payload)')
      .eq('project_name', projectName)
      .order('date', { ascending: true })
      .range(from, from + SUPABASE_PAGE_SIZE - 1));

    if (error) {
      throw error;
    }

    const rows = data || [];
    allRows.push(...rows);

    if (rows.length < SUPABASE_PAGE_SIZE) {
      break;
    }

    from += SUPABASE_PAGE_SIZE;
  }

  return allRows;
};

const getKoreaDateTimeParts = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const values = {};

  formatter.formatToParts(date).forEach((part) => {
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
  });

  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
};

const createKoreaCalendarDate = (date = new Date()) => {
  const parts = getKoreaDateTimeParts(date);

  /*
    Date 객체는 화면 달력 계산용으로만 사용합니다.
    연/월/일 값은 반드시 한국시간에서 추출합니다.
  */
  return new Date(parts.year, parts.month - 1, parts.day);
};

const formatYYYYMMDD = (dateStr) => {
  if (!dateStr) return '';
  return `20${dateStr.replace(/\./g, '-')}`;
};

const jobOptions = ['소장', '관리자', '직영', '먹매김', '단열', '합지', '경량벽체', '세대천정', '공용홀천정', '몰딩', '걸레받이', '수장', '외주', '기타', '용역'];

const processOptions = DEFAULT_PROJECT_PROCESSES;


const viewTitles = {
  main: '현장별 업무',
  'admin-dashboard': '전체 현장 Dashboard',
  'user-management': '회원 관리',
  'project-management': '현장 관리',
  'organization-chart': '조직도',
  messenger: '메신저',
  daily: '출력 일보 작성',
  'daily-monthly-workers': '금월 투입 현황',
  'daily-cumulative-workers': '누계 투입 조회',
  'progress-input': '공종별 현황 입력',
  'progress-multi': '다중 공종 진척 현황',
  'progress-daily': '일별 완료 집계',
  'progress-weekly': '주별 완료 집계',
  'progress-monthly': '월별 완료 집계',
  'option-insulation-status': '옵션현황(단열)',
  'option-selection-status': '옵션현황(선택)',
  'option-comparison': '옵션별 비교',
  'material-order': '자재 발주 작성',
  'material-master': '자재 마스터 관리',
  'material-input-status': '자재 투입 현황',
  'material-unit-price': '일위대가 작성',
  'material-takeoff': '자재 실행물량 산출',
  'drawing-quantity': '타입별 도면 분석',
  'payment-claim': '기성 내역서 작성',
  'payment-contract-mapping': '계약 품목 공정 연결',
  'payment-sales-status': '매입·매출 현황',
  'labor-statement-settings': '계약·실행내역',
  'labor-contract': '근로계약서 작성',
  'report-weekly': '주간 업무 보고',
  'report-expense-resolution': '지출결의서 작성',
  'report-approval': '품의 보고',
  'report-outsourcing-approval': '외주 품의 보고',
  'report-accident': '사고 경위 보고',
  'statement-board': '집계표',
  'approval-inbox': '결재함',
  'weekly-overview': '주간 업무 작성',
  'weekly-overview-archive': '주간 업무 보관',
  attendance: '근태관리',
  'business-library': '업무자료실',
  feedback: '건의·오류 제보',
  guide: '가이드 설정',
};

const VIEW_PERMISSION_KEYS = {
  'labor-statement-settings': 'labor.cost.view',
  'admin-dashboard': 'construction.dashboard.view',
  main: 'common.main.view',
  'organization-chart': 'common.organization.view',
  'approval-inbox': 'approval.inbox.view',
  'weekly-overview': 'construction.weekly_overview.view',
  'weekly-overview-archive': 'construction.weekly_archive.view',
  daily: 'construction.daily_report.view',
  'daily-monthly-workers': 'construction.daily_monthly_workers.view',
  'daily-cumulative-workers': 'construction.daily_cumulative_workers.view',
  'progress-input': 'construction.progress.view',
  'progress-multi': 'construction.progress_multi.view',
  'progress-daily': 'construction.progress_daily.view',
  'progress-weekly': 'construction.progress_weekly.view',
  'progress-monthly': 'construction.progress_monthly.view',
  'option-insulation-status': 'construction.progress.view',
  'option-selection-status': 'construction.progress.view',
  'option-comparison': 'construction.progress.view',
  'drawing-quantity': 'construction.drawing.view',
  'material-order': 'material.order.view',
  'material-master': 'material.input.view',
  'material-input-status': 'material.input.view',
  'material-unit-price': 'material.input.view',
  'material-takeoff': 'material.input.view',
  'payment-claim': 'claim.statement.view',
  'payment-contract-mapping': 'claim.process_link.view',
  'payment-sales-status': 'claim.sales.view',
  'labor-contract': 'labor.contract.view',
  'report-weekly': 'report.weekly.view',
  'report-expense-resolution': 'report.expense.view',
  'report-approval': 'report.proposal.view',
  'report-outsourcing-approval': 'report.outsourcing.view',
  'report-accident': 'safety.incident.view',
  attendance: 'attendance.management.view',
};

const GLOBAL_PERMISSION_VIEWS = new Set([
  'statement-board',
  'approval-inbox',
  'weekly-overview',
  'weekly-overview-archive',
  'organization-chart',
  'labor-worker-master',
]);

const normalizeRuntimeAccess = (value) => {
  if (!value || typeof value !== 'object') return null;

  return {
    accessScope: String(value.access_scope || '').trim(),
    projectNames: Array.isArray(value.project_names)
      ? value.project_names.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    templatePermissions: Array.isArray(value.template_permissions)
      ? value.template_permissions.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    permissionOverrides: Array.isArray(value.permission_overrides)
      ? value.permission_overrides
          .map((item) => ({
            scopeKey: String(item?.scope_key || '').trim(),
            permissionKey: String(item?.permission_key || '').trim(),
            effect: String(item?.effect || '').trim(),
          }))
          .filter((item) => item.scopeKey && item.permissionKey && ['allow', 'deny'].includes(item.effect))
      : [],
    specialPermissions: Array.isArray(value.special_permissions)
      ? value.special_permissions.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    permissionTemplateCode: String(value.permission_template_code || '').trim(),
    runtimeSource: String(value.runtime_source || '').trim(),
  };
};

function ReportPlaceholder({ title }) {
  return (
    <Paper
      variant="outlined"
      sx={{
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1,
        borderColor: '#cbd5e1',
        bgcolor: '#ffffff',
        boxShadow: 'none',
      }}
    >
      <Typography variant="h6" fontWeight={800} color="#334155">
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        메뉴 연결 완료 / 테스트 후 적용 예정
      </Typography>
    </Paper>
  );
}

const normalizeUserRole = (role) => {
  const normalized = String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-()[\]{}<>]/g, '');

  if (
    normalized.includes('최고관리자') ||
    normalized.includes('superadmin') ||
    normalized.includes('masteradmin')
  ) {
    return '최고관리자';
  }

  if (
    normalized === '관리자' ||
    normalized === 'admin' ||
    normalized.includes('administrator')
  ) {
    return '관리자';
  }

  if (
    normalized === '안전관리자' ||
    normalized === 'safetymanager' ||
    normalized === 'safetyadmin'
  ) {
    return '안전관리자';
  }

  return '담당자';
};

const resolveUserRole = (profile) => {
  if (
    profile?.is_super_admin === true ||
    profile?.isSuperAdmin === true
  ) {
    return '최고관리자';
  }

  const roleCandidates = [
    profile?.role,
    profile?.user_role,
    profile?.userRole,
    profile?.permission,
    profile?.authority,
    profile?.access_level,
  ];

  for (const candidate of roleCandidates) {
    const resolved = normalizeUserRole(candidate);
    if (resolved === '최고관리자') return resolved;
  }

  for (const candidate of roleCandidates) {
    const resolved = normalizeUserRole(candidate);
    if (resolved === '관리자') return resolved;
  }

  for (const candidate of roleCandidates) {
    const resolved = normalizeUserRole(candidate);
    if (resolved === '안전관리자') return resolved;
  }

  return '담당자';
};

export default function Dashboard({ user, userProfile, onLogout }) {
  const [entrance, setEntrance] = useState('pending');
  useEffect(() => {
    // The Windows shell uses its local title bar on sign-in and offline pages.
    const syncFrame = () => window.dispatchEvent(new Event('wooklim-frame-change'));
    syncFrame();
    return syncFrame;
  }, [entrance]);
  const [mainHeaderContainer, setMainHeaderContainer] = useState(null);
  const [progressActions, setProgressActions] = useState(null);
  const dashboardScaleStorageKey = `${DASHBOARD_SCALE_STORAGE_KEY}:${
    user?.id || user?.email || 'anonymous'
  }`;
  const [dashboardScale, setDashboardScale] = useState(() =>
    readStoredDashboardScale(dashboardScaleStorageKey),
  );
  const [dashboardScaleMenuAnchor, setDashboardScaleMenuAnchor] =
    useState(null);
  const profileUserRole = resolveUserRole(userProfile);
  const [authenticatedUserRole, setAuthenticatedUserRole] =
    useState('');
  const userRole = authenticatedUserRole || profileUserRole;
  const isSuperAdmin = userRole === '최고관리자';
  const [reviewerId, setReviewerId] = useState('');
  const hasSignupReview = userRole === '관리자' && Boolean(user?.id) && reviewerId === user.id;
  useEffect(() => {
    if (userRole !== '관리자' || !user?.id) return;
    let active = true;
    const refresh = async () => {
      const {data,error} = await supabase.rpc('can_review_signup');
      if (active) setReviewerId(!error && data === true ? user.id : '');
    };
    refresh();
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [user?.id, userRole]);
  const isManagementRole = ['관리자', '최고관리자'].includes(userRole);
  const [runtimeAccess, setRuntimeAccess] = useState(null);
  const [runtimeAccessReady, setRuntimeAccessReady] = useState(false);
  const [startupRetry, setStartupRetry] = useState(0);

  useEffect(() => {
    const documentElement = document.documentElement;
    const previousZoom = documentElement.style.zoom;
    const previousViewportHeight = documentElement.style.getPropertyValue(
      '--wooklim-dashboard-viewport-height',
    );
    const previousGridBorderWidth = documentElement.style.getPropertyValue(
      '--wooklim-building-grid-border-width',
    );
    const previousGridRowGap = documentElement.style.getPropertyValue(
      '--wooklim-building-grid-row-gap',
    );
    const previousDashboardScale = documentElement.style.getPropertyValue(
      '--wooklim-dashboard-scale',
    );
    const previousOverlayInverseScale = documentElement.style.getPropertyValue(
      '--wooklim-dashboard-overlay-inverse-scale',
    );
    const hadScaleClass = documentElement.classList.contains(
      'wooklim-dashboard-scaled',
    );

    const applyScale = (scale) => {
      documentElement.style.zoom = String(scale);
      documentElement.style.setProperty(
        '--wooklim-dashboard-viewport-height',
        `${(100 / scale).toFixed(6)}vh`,
      );
      documentElement.style.setProperty(
        '--wooklim-building-grid-border-width',
        `${(1 / scale).toFixed(6)}px`,
      );
      documentElement.style.setProperty(
        '--wooklim-building-grid-row-gap',
        `${(1 / scale).toFixed(6)}px`,
      );
      documentElement.style.setProperty(
        '--wooklim-dashboard-scale',
        String(scale),
      );
      documentElement.style.setProperty(
        '--wooklim-dashboard-overlay-inverse-scale',
        String(1 / scale),
      );
      documentElement.classList.add('wooklim-dashboard-scaled');
    };

    applyScale(dashboardScale);

    try {
      window.localStorage.setItem(
        dashboardScaleStorageKey,
        String(dashboardScale),
      );
    } catch (error) {
      console.warn('화면 배율 저장 실패:', error);
    }

    const handleBeforePrint = () => {
      documentElement.style.zoom = '1';
      documentElement.style.setProperty(
        '--wooklim-dashboard-viewport-height',
        '100vh',
      );
      documentElement.style.setProperty(
        '--wooklim-building-grid-border-width',
        '1px',
      );
      documentElement.style.setProperty(
        '--wooklim-building-grid-row-gap',
        '1px',
      );
      documentElement.style.setProperty('--wooklim-dashboard-scale', '1');
      documentElement.style.setProperty(
        '--wooklim-dashboard-overlay-inverse-scale',
        '1',
      );
    };
    const handleAfterPrint = () => {
      applyScale(dashboardScale);
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      documentElement.style.zoom = previousZoom;

      if (previousViewportHeight) {
        documentElement.style.setProperty(
          '--wooklim-dashboard-viewport-height',
          previousViewportHeight,
        );
      } else {
        documentElement.style.removeProperty(
          '--wooklim-dashboard-viewport-height',
        );
      }

      if (previousGridBorderWidth) {
        documentElement.style.setProperty(
          '--wooklim-building-grid-border-width',
          previousGridBorderWidth,
        );
      } else {
        documentElement.style.removeProperty(
          '--wooklim-building-grid-border-width',
        );
      }

      if (previousGridRowGap) {
        documentElement.style.setProperty(
          '--wooklim-building-grid-row-gap',
          previousGridRowGap,
        );
      } else {
        documentElement.style.removeProperty(
          '--wooklim-building-grid-row-gap',
        );
      }

      if (previousDashboardScale) {
        documentElement.style.setProperty(
          '--wooklim-dashboard-scale',
          previousDashboardScale,
        );
      } else {
        documentElement.style.removeProperty('--wooklim-dashboard-scale');
      }

      if (previousOverlayInverseScale) {
        documentElement.style.setProperty(
          '--wooklim-dashboard-overlay-inverse-scale',
          previousOverlayInverseScale,
        );
      } else {
        documentElement.style.removeProperty(
          '--wooklim-dashboard-overlay-inverse-scale',
        );
      }

      if (!hadScaleClass) {
        documentElement.classList.remove('wooklim-dashboard-scaled');
      }
    };
  }, [dashboardScale, dashboardScaleStorageKey]);

  useEffect(() => {
    let active = true;

    const loadAuthenticatedUserRole = async () => {
      if (!user?.id) {
        if (active) setAuthenticatedUserRole('');
        return;
      }

      const { data, error } = await supabase
        .from('user_profiles')
        .select('auth_user_id, role, account_status')
        .eq('auth_user_id', user.id)
        .maybeSingle();

      if (!active) return;

      if (error) {
        console.warn(
          '현재 로그인 사용자 권한 확인 실패:',
          error,
        );
        setAuthenticatedUserRole('');
        return;
      }

      if (!data || data.account_status === 'disabled') {
        setAuthenticatedUserRole('');
        return;
      }

      setAuthenticatedUserRole(resolveUserRole(data));
    };

    loadAuthenticatedUserRole();

    return () => {
      active = false;
    };
  }, [user?.id, userProfile?.role, userProfile?.account_status]);

  useEffect(() => {
    let active = true;

    const loadRuntimeAccess = async () => {
      if (!user?.id) {
        if (active) {
          setRuntimeAccess(null);
          setRuntimeAccessReady(true);
        }
        return;
      }

      try {
        const { data, error } = await supabase.rpc(
          'get_my_runtime_access_v2',
        );

        if (error) throw error;
        if (!active) return;

        setRuntimeAccess(normalizeRuntimeAccess(data));
      } catch (error) {
        console.warn(
          '런타임 권한 조회 실패 - 기존 역할 기준으로 임시 동작합니다:',
          error,
        );

        if (active) {
          setRuntimeAccess(null);
        }
      } finally {
        if (active) {
          setRuntimeAccessReady(true);
        }
      }
    };

    loadRuntimeAccess();

    const timer = window.setInterval(
      loadRuntimeAccess,
      60 * 1000,
    );
    const handleFocus = () => {
      loadRuntimeAccess();
    };

    window.addEventListener('focus', handleFocus);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
    };
  }, [user?.id, startupRetry]);

  const dashboardStorageBase = `constructionManagementDashboard:${
    user?.id || user?.email || 'anonymous'
  }`;

  const readDashboardSessionValue = (key) => {
    try {
      return window.sessionStorage.getItem(
        `${dashboardStorageBase}:${key}`,
      ) || '';
    } catch (error) {
      console.warn('화면 상태 불러오기 실패:', error);
      return '';
    }
  };

  const [selectedProjectName, setSelectedProjectName] =
    useState(() =>
      readDashboardSessionValue('selectedProjectName'),
    );

  const [
    lastSelectedProjectName,
    setLastSelectedProjectName,
  ] = useState(() =>
    readDashboardSessionValue('lastSelectedProjectName'),
  );

  const [projectOptions, setProjectOptions] =
    useState([]);
  const [projectOptionsLoading, setProjectOptionsLoading] =
    useState(false);

  const runtimeProjectNames = runtimeAccess
    ? sortProjectNames(runtimeAccess.projectNames || [])
    : [];
  const runtimeProjectKey = runtimeProjectNames.join('\u0001');
  const hasAllProjectAccess = Boolean(
    runtimeAccess && runtimeAccess.accessScope === 'all',
  );
  const fallbackProjectName = String(
    userProfile?.project_name || '',
  ).trim();
  const accessibleProjectNames = runtimeAccess
    ? runtimeProjectNames
    : (
        fallbackProjectName &&
        fallbackProjectName !== '본사' &&
        fallbackProjectName !== ALL_PROJECTS_OPTION
          ? [fallbackProjectName]
          : []
      );

  const permissionTemplateSet = new Set(
    runtimeAccess?.templatePermissions || [],
  );
  const specialPermissionSet = new Set(
    runtimeAccess?.specialPermissions || [],
  );
  const permissionOverrideMap = new Map(
    (runtimeAccess?.permissionOverrides || []).map((item) => [
      `${item.scopeKey}:${item.permissionKey}`,
      item.effect,
    ]),
  );

  const hasPermission = (
    permissionKey,
    projectName = '',
  ) => {
    if (!permissionKey) return true;
    if (isSuperAdmin) return true;

    if (!runtimeAccessReady || !runtimeAccess) {
      return null;
    }

    let granted =
      permissionTemplateSet.has(permissionKey) ||
      specialPermissionSet.has(permissionKey);

    const commonEffect = permissionOverrideMap.get(
      `*:${permissionKey}`,
    );
    if (commonEffect) {
      granted = commonEffect === 'allow';
    }

    const normalizedProjectName = String(
      projectName || '',
    ).trim();

    if (normalizedProjectName) {
      const projectEffect = permissionOverrideMap.get(
        `${normalizedProjectName}:${permissionKey}`,
      );
      if (projectEffect) {
        granted = projectEffect === 'allow';
      }
    }

    return granted;
  };

  const legacyCanAccessView = (view) => {
    if (['user-management', 'project-management', 'guide'].includes(view)) return isSuperAdmin;
    if (
      [
        'admin-dashboard',
        'weekly-overview',
        'weekly-overview-archive',
      ].includes(view)
    ) {
      return isManagementRole;
    }
    return true;
  };

  const canShowMenu = (
    view,
    projectName = '',
  ) => {
    if (isDashboardViewHidden(userRole, view)) return false;
    if (view === 'user-management') return isSuperAdmin || hasSignupReview;
    if (['messenger', 'feedback', 'business-library'].includes(view)) return true;
    if (['project-management', 'guide'].includes(view)) return isSuperAdmin;

    // v52.48.5.44.69
    // 지출결의서는 현장 담당자/현장 관리자가 자기 소속현장에서는
    // 별도 ACL 설정이 없어도 기본적으로 조회·작성·수정·삭제 화면에 접근할 수 있습니다.
    // 다른 현장은 기존 report.expense.view 권한 판정을 그대로 사용합니다.
    const normalizedExpenseProjectName = String(
      projectName || '',
    ).trim();
    const hasOwnExpenseProjectAccess =
      view === 'report-expense-resolution' &&
      ['담당자', '관리자'].includes(userRole) &&
      normalizedExpenseProjectName &&
      fallbackProjectName &&
      normalizedExpenseProjectName === fallbackProjectName;

    if (hasOwnExpenseProjectAccess) return true;

    if (
      view === 'admin-dashboard' &&
      runtimeAccessReady &&
      runtimeAccess &&
      !isSuperAdmin
    ) {
      if (hasAllProjectAccess) {
        return Boolean(
          hasPermission('construction.dashboard.view', ''),
        );
      }

      return accessibleProjectNames.some((project) =>
        hasPermission('construction.dashboard.view', project),
      );
    }

    const permissionKey = VIEW_PERMISSION_KEYS[view];
    if (!permissionKey) return true;

    const scopeProjectName = GLOBAL_PERMISSION_VIEWS.has(view)
      ? ''
      : projectName;

    const permissionResult = hasPermission(
      permissionKey,
      scopeProjectName,
    );

    return permissionResult === null
      ? legacyCanAccessView(view)
      : permissionResult;
  };

  // A paused menu still appears in its folder but cannot open from a link or a restored session.
  const canAccessView = (view, projectName) =>
    !isDashboardViewPaused(view) && canShowMenu(view, projectName);

  const dashboardAllowedProjectNames =
    hasAllProjectAccess
      ? (
          canAccessView('admin-dashboard')
            ? null
            : []
        )
      : accessibleProjectNames.filter((projectName) =>
          hasPermission(
            'construction.dashboard.view',
            projectName,
          ) !== false,
        );

  const canEditAdminDashboard = Boolean(
    isSuperAdmin || (
      hasAllProjectAccess
        ? hasPermission('construction.dashboard.manage', '') === true
        : dashboardAllowedProjectNames.length > 0 &&
          dashboardAllowedProjectNames.every(
            (projectName) =>
              hasPermission(
                'construction.dashboard.manage',
                projectName,
              ) === true,
          )
    ),
  );

  const selectedProjectIsAccessible =
    selectedProjectName &&
    selectedProjectName !== ALL_PROJECTS_OPTION &&
    (
      hasAllProjectAccess ||
      accessibleProjectNames.includes(selectedProjectName)
    );

  const activeProjectName =
    selectedProjectName === ALL_PROJECTS_OPTION
      ? ''
      : selectedProjectIsAccessible
        ? selectedProjectName
        : (
            accessibleProjectNames.includes(fallbackProjectName)
              ? fallbackProjectName
              : accessibleProjectNames[0] || ''
          );

  const canWriteLabor = Boolean(isSuperAdmin || hasPermission('labor.statement.manage', activeProjectName) === true);

  const canManageAttendance = Boolean(
    isSuperAdmin ||
      hasPermission(
        'attendance.management.manage',
        activeProjectName,
      ) === true,
  );

  const cumulativeProjectScope =
    selectedProjectName === ALL_PROJECTS_OPTION &&
    hasAllProjectAccess
      ? ALL_PROJECTS_OPTION
      : activeProjectName;

  const projectProcesses = useProjectProcesses(activeProjectName);
  const activeProcessOptions = projectProcesses.options;
  const processLabels = useMemo(() => Object.fromEntries(projectProcesses.catalog.map(row => [row.process_type, row.display_name || row.process_type])), [projectProcesses.catalog]);

  const activeUserProfile = {
    ...(userProfile || {}),
    role: userRole,
    project_name: activeProjectName,
  };

  /*
    한국시간 기준 시계입니다.
    브라우저를 계속 열어둬도 자정과 23시 59분이 지나면
    오늘 표시와 자동 마감 상태가 1분 이내에 갱신됩니다.
  */
  const [koreaClock, setKoreaClock] = useState(() => new Date());
  const koreaNow = getKoreaDateTimeParts(koreaClock);
  const todayMidnight = new Date(
    koreaNow.year,
    koreaNow.month - 1,
    koreaNow.day,
  );

  const [open, setOpen] = useState(true);
  const [managementMenuAnchor, setManagementMenuAnchor] = useState(null);
  const dailyReportRef = useRef(null);
  const [buildingConfigSnapshot, setBuildingConfigSnapshot] = useState(null);
  const buildingLoadFailed = buildingConfigSnapshot?.projectName === activeProjectName && buildingConfigSnapshot.failed;
  const buildingConfigsReady = buildingConfigSnapshot?.projectName === activeProjectName && !buildingLoadFailed;
  const buildingConfigs = buildingConfigsReady
    ? buildingConfigSnapshot.configs
    : EMPTY_BUILDING_CONFIGS;
  const [buildingSetupVersion, setBuildingSetupVersion] = useState(0);
  const [progressRevision, setProgressRevision] = useState(0);

  const [reportDate, setReportDate] = useState(() => createKoreaCalendarDate());
  const viewYear = reportDate.getFullYear();
  const viewMonth = reportDate.getMonth();

  const [currentView, setCurrentView] = useState(() => {
    const requestedView = new URLSearchParams(
      window.location.search,
    ).get('view');

    if (
      requestedView === 'approval-inbox' &&
      isManagementRole
    ) {
      return 'approval-inbox';
    }

    if (
      [
        'weekly-overview',
        'weekly-overview-archive',
      ].includes(
        requestedView,
      ) &&
      isManagementRole
    ) {
      return requestedView;
    }

    const storedView =
      readDashboardSessionValue('currentView');

    if (
      storedView &&
      !isDashboardViewPaused(storedView) &&
      !isDashboardViewHidden(userRole, storedView) &&
      !(userRole === '담당자' && storedView === 'admin-dashboard') &&
      storedView !== 'messenger' &&
      Object.prototype.hasOwnProperty.call(
        viewTitles,
        storedView,
      )
    ) {
      return storedView;
    }

    return isManagementRole
      ? 'admin-dashboard'
      : 'main';
  });

  const previousViewBeforeMessengerRef = useRef(
    isManagementRole ? 'admin-dashboard' : 'main',
  );
  const messengerWindowRef = useRef(null);

  // v52.18:
  // 권한 정보는 포커스 복귀/주기 갱신 때 계속 새로 읽되,
  // 현재 업무 화면 자동 보정은 로그인 후 최초 1회만 수행합니다.
  // 다른 프로그램/브라우저 탭을 사용했다가 돌아와도
  // 작성 중인 화면이 Main으로 변경되지 않도록 보호합니다.
  const navigationAccessInitializedRef = useRef(false);

  useEffect(() => {
    navigationAccessInitializedRef.current = false;
  }, [user?.id]);

  const [selectedArea, setManagementArea] = useState(() => {
    const requestedView = new URLSearchParams(
      window.location.search,
    ).get('view');

    if (requestedView) {
      return MANAGEMENT_AREA_CONSTRUCTION;
    }

    return readDashboardSessionValue('managementArea');
  });
  const availableArea = area => resolveManagementArea(area, view =>
    runtimeAccessReady && canAccessView(view, activeProjectName));
  // Restoring one of the four site tools must never leave the master workspace open.
  const managementArea = selectedArea === MANAGEMENT_AREA_MATERIAL && currentView !== 'material-master'
    ? MANAGEMENT_AREA_CONSTRUCTION
    : availableArea(selectedArea);

  const workAlertTodayKey = [
    koreaNow.year,
    String(koreaNow.month).padStart(2, '0'),
    String(koreaNow.day).padStart(2, '0'),
  ].join('-');

  const [savedData, setSavedData] = useState({});
  const [savedDataProject, setSavedDataProject] = useState('');
  const [reportLoadError, setReportLoadError] = useState('');
  const [reportRetry, setReportRetry] = useState(0);
  const needsReportHistory = currentView === 'daily' || currentView === 'daily-monthly-workers';
  const workerOptions = useMemo(() => ({
    job: dailyReportSuggestions(savedData, 'job', jobOptions, normalizeDailyReportJob),
    process: dailyReportSuggestions(savedData, 'process', [...jobOptions, ...activeProcessOptions.map(name => processLabels[name] || name)]),
  }), [savedData, activeProcessOptions, processLabels]);
  const [manualStatus, setManualStatus] = useState({});


  const [selectedProcess, setSelectedProcess] = useState(() =>
    readDashboardSessionValue('selectedProcess') || processOptions[0],
  );
  const [selectedCells, setSelectedCells] = useState(new Set());
  const [selectedStatusAction, setSelectedStatusAction] = useState('작업완료'); 
  const [progressDate, setProgressDate] = useState(() =>
    formatYYYYMMDD(formatYYMMDD(createKoreaCalendarDate())),
  );
  const [dashboardToast, setDashboardToast] = useState(null);

  const showDashboardToast = React.useCallback((text, severity = 'info') => {
    setDashboardToast({ severity, text });
  }, [setDashboardToast]);
  const drafts = useDraftNavigation(showDashboardToast);
  const afterEdits = action => (dailyReportRef.current || drafts.context).navigate(action);
  
  const [unitProgressData, setUnitProgressData] = useState({});
  const [unitProgressProjectName, setUnitProgressProjectName] = useState('');
  const [unitProgressProcess, setUnitProgressProcess] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => {
      setKoreaClock(new Date());
    }, 60 * 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        `${dashboardStorageBase}:currentView`,
        currentView,
      );
      window.sessionStorage.setItem(
        `${dashboardStorageBase}:selectedProjectName`,
        selectedProjectName || '',
      );
      window.sessionStorage.setItem(
        `${dashboardStorageBase}:lastSelectedProjectName`,
        lastSelectedProjectName || '',
      );
      window.sessionStorage.setItem(
        `${dashboardStorageBase}:managementArea`,
        managementArea,
      );
      window.sessionStorage.setItem(
        `${dashboardStorageBase}:selectedProcess`,
        selectedProcess || processOptions[0],
      );
    } catch (error) {
      console.warn('화면 상태 저장 실패:', error);
    }
  }, [
    currentView,
    dashboardStorageBase,
    lastSelectedProjectName,
    managementArea,
    selectedProcess,
    selectedProjectName,
  ]);

  useEffect(() => {
    let active = true;

    const loadProjectOptions = async () => {
      if (runtimeAccessReady && runtimeAccess && !hasAllProjectAccess) {
        setProjectOptions(runtimeProjectNames);
        setProjectOptionsLoading(false);
        return;
      }

      if (
        runtimeAccessReady &&
        runtimeAccess &&
        hasAllProjectAccess
      ) {
        setProjectOptionsLoading(true);
      } else if (!isManagementRole) {
        setProjectOptions(accessibleProjectNames);
        setProjectOptionsLoading(false);
        return;
      } else {
        setProjectOptionsLoading(true);
      }

      try {
        const allRows = [];
        let from = 0;

        while (true) {
          const { data, error } = await supabase
            .from('project_registry')
            .select('project_name')
            .not('project_name', 'is', null)
            .order('project_name', {
              ascending: true,
            })
            .range(
              from,
              from + SUPABASE_PAGE_SIZE - 1,
            );

          if (error) throw error;

          const rows = data || [];
          allRows.push(...rows);

          if (rows.length < SUPABASE_PAGE_SIZE) break;
          from += SUPABASE_PAGE_SIZE;
        }

        const names = sortProjectNames(
          Array.from(
            new Set(
              allRows
                .map((row) => String(row?.project_name || '').trim())
                .filter(Boolean),
            ),
          ),
        );

        if (active) setProjectOptions(names);
      } catch (error) {
        console.error('접근 현장목록 조회 오류:', error);

        if (active) {
          setProjectOptions(
            runtimeAccess ? runtimeProjectNames : accessibleProjectNames,
          );
        }
      } finally {
        if (active) setProjectOptionsLoading(false);
      }
    };

    loadProjectOptions();

    const handleFocus = () => {
      loadProjectOptions();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('project-registry-changed', handleFocus);

    return () => {
      active = false;
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('project-registry-changed', handleFocus);
    };
  }, [
    accessibleProjectNames.join('\u0001'),
    hasAllProjectAccess,
    isManagementRole,
    runtimeAccessReady,
    runtimeProjectKey,
  ]);

  useEffect(() => {
    if (!userProfile) return;

    if (runtimeAccessReady && runtimeAccess && !hasAllProjectAccess) {
      const nextProjectName =
        selectedProjectIsAccessible
          ? selectedProjectName
          : (
              accessibleProjectNames.includes(fallbackProjectName)
                ? fallbackProjectName
                : accessibleProjectNames[0] || ''
            );

      if (nextProjectName !== selectedProjectName) {
        setSelectedProjectName(nextProjectName);
      }

      if (nextProjectName) {
        setLastSelectedProjectName(nextProjectName);
      }
    } else if (!runtimeAccess && !isManagementRole) {
      setSelectedProjectName(fallbackProjectName);
      if (fallbackProjectName) {
        setLastSelectedProjectName(fallbackProjectName);
      }
    }

    const requestedView = new URLSearchParams(
      window.location.search,
    ).get('view');

    /*
      v52.18:
      runtimeAccess는 창 focus 및 60초 주기로 갱신됩니다.
      기존에는 갱신할 때마다 아래 화면 보정 로직까지 다시 실행되어
      일반 담당자의 현장별 권한 판정 순간에 현재 화면이 Main으로
      변경될 수 있었습니다.

      화면 보정은 권한정보가 준비된 뒤 최초 1회만 수행하고,
      이후 focus/visibility/주기 갱신은 현재 currentView를 건드리지 않습니다.
    */
    if (
      !runtimeAccessReady ||
      navigationAccessInitializedRef.current
    ) {
      return;
    }

    if (
      requestedView &&
      Object.prototype.hasOwnProperty.call(viewTitles, requestedView) &&
      requestedView !== 'messenger' &&
      canAccessView(requestedView, activeProjectName)
    ) {
      if (requestedView === 'material-master') setManagementArea(MANAGEMENT_AREA_MATERIAL);
      setCurrentView(requestedView);
      navigationAccessInitializedRef.current = true;
      return;
    }

    setCurrentView((previousView) => {
      const storedView = readDashboardSessionValue('currentView');
      const candidates = [
        previousView,
        storedView,
        'main',
        'admin-dashboard',
        'approval-inbox',
        'weekly-overview',
        'weekly-overview-archive',
        'organization-chart',
        'daily',
        'progress-input',
      ];

      const allowedView = candidates.find(
        (view) =>
          view &&
          view !== 'messenger' &&
          Object.prototype.hasOwnProperty.call(viewTitles, view) &&
          canAccessView(view, activeProjectName),
      );

      return allowedView || 'main';
    });

    navigationAccessInitializedRef.current = true;
  }, [
    accessibleProjectNames.join('\u0001'),
    activeProjectName,
    fallbackProjectName,
    hasAllProjectAccess,
    isManagementRole,
    runtimeAccess,
    runtimeAccessReady,
    selectedProjectIsAccessible,
    selectedProjectName,
    userProfile,
  ]);

  const handleOpenAdminProject = (projectName) => {
    const normalizedProjectName = String(projectName || '').trim();

    if (
      !normalizedProjectName ||
      (
        runtimeAccess &&
        !hasAllProjectAccess &&
        !accessibleProjectNames.includes(normalizedProjectName)
      )
    ) {
      return;
    }

    setSelectedProjectName(normalizedProjectName);
    setLastSelectedProjectName(normalizedProjectName);

    if (canAccessView('main', normalizedProjectName)) {
      setCurrentView('main');
    }
  };

  const handleHistoricalUploadComplete = async (
    uploadedRows,
  ) => {
    if (
      !Array.isArray(uploadedRows) ||
      uploadedRows.length === 0
    ) {
      return;
    }

    setSavedData((previous) => {
      const next = {
        ...previous,
      };

      uploadedRows.forEach((row) => {
        next[row.date] = {
          workers:
            row.workers || [],
          tasks:
            row.tasks || [],
          todayTask:
            row.today_task || '',
          tomorrowTask:
            row.tomorrow_task || '',
        };
      });

      return next;
    });

    setManualStatus((previous) => {
      const next = {
        ...previous,
      };

      uploadedRows.forEach((row) => {
        next[row.date] =
          row.status || 'closed';
      });

      return next;
    });

    const firstDate = reportDateFromKey(uploadedRows[0]?.date);
    if (firstDate) setReportDate(firstDate);
  };

  const [laborSheetLaunch,setLaborSheetLaunch]=useState(null);
  const [memberReview, setMemberReview] = useState(null);
  const reviewLink = isSuperAdmin && memberReview?.actor === user?.id && memberReview?.view === currentView &&
    (!memberReview?.link?.project || memberReview.link.project === activeProjectName) ? memberReview.link : null;
  const openProgressGrid = canAccessView('progress-input', activeProjectName) ? process => {
    setSelectedProcess(process);
    setSelectedCells(new Set());
    handleSidebarViewChange('progress-input');
  } : undefined;

  const handleSidebarViewChange = (nextView, review = null) => {
    if (
      ['user-management', 'project-management', 'guide'].includes(nextView) &&
      !(nextView === 'user-management' && hasSignupReview) &&
      !isSuperAdmin
    ) {
      return;
    }

    const reviewSite = review?.link?.project || '';
    if (reviewSite && !(hasAllProjectAccess ? projectOptions : accessibleProjectNames).includes(reviewSite)) {
      showDashboardToast('연결된 현장의 접근 권한과 등록 상태를 확인해 주세요.', 'warning');
      return;
    }
    const permissionProjectName =
      GLOBAL_PERMISSION_VIEWS.has(nextView)
        ? ''
        : reviewSite || activeProjectName;

    if (
      !canAccessView(
        nextView,
        permissionProjectName,
      )
    ) {
      showDashboardToast(
        '이 메뉴에 대한 조회 권한이 없습니다.',
        'warning',
      );
      return;
    }

    setMemberReview(previous => review?.link ? review : previous?.view ? { actor: previous.actor, id: previous.id } : previous);
    let targetProjectName = reviewSite || activeProjectName;
    if (reviewSite) {
      setSelectedProjectName(reviewSite);
      setLastSelectedProjectName(reviewSite);
    } else if (
      !['statement-board', 'daily-cumulative-workers', 'guide', 'business-library'].includes(nextView) &&
      selectedProjectName === ALL_PROJECTS_OPTION
    ) {
      const restoreProjectName =
        (
          hasAllProjectAccess &&
          lastSelectedProjectName
        )
          ? lastSelectedProjectName
          : accessibleProjectNames[0] || '';

      targetProjectName = restoreProjectName;
      setSelectedProjectName(restoreProjectName);
    }

    if(nextView==='labor-statement-settings' && targetProjectName) {
      const win=window.open('', 'laborStatementSheet', 'popup=yes,width=1480,height=860,resizable=yes,scrollbars=yes');
      setLaborSheetLaunch({window:win,projectName:targetProjectName,review:review?.link});
    }
    setCurrentView(nextView);
  };

  const handleSelectManagementProject = (
    event,
    projectName,
  ) => {
    const nextProjectName =
      projectName || '';

    setSelectedProjectName(
      nextProjectName,
    );

    if (
      nextProjectName &&
      nextProjectName !==
        ALL_PROJECTS_OPTION
    ) {
      setLastSelectedProjectName(
        nextProjectName,
      );
    }
  };

  // 💡 공정이 변경될 때마다 화면에 선택되어 있던 세대와 팝업창을 즉시 지워줍니다.
  useEffect(() => {
    setSelectedCells(new Set());
  }, [selectedProcess]);

  /*
    마크밸리에서 조적단열을 선택한 뒤 다른 현장으로 이동하면
    해당 현장에는 조적단열이 없으므로 첫 번째 공정으로 되돌립니다.
  */
  useEffect(() => {
    const nextProcessOptions = projectProcesses.inputOptions;

    if (
      !nextProcessOptions.includes(
        selectedProcess,
      )
    ) {
      setSelectedProcess(
        nextProcessOptions[0],
      );
    }
  }, [
    activeProjectName,
    selectedProcess,
    projectProcesses.inputOptions,
  ]);

  useEffect(() => {
    if (!activeProjectName) return;
    let active = true;
    dashboardRead(() => supabase.from('building_settings').select('building_name,config_json')
      .eq('project_name', activeProjectName), { priority: true, active: () => active })
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !Array.isArray(data)) {
          setBuildingConfigSnapshot(previous => previous?.projectName === activeProjectName && !previous.failed
            ? previous : { projectName: activeProjectName, failed: true });
          return;
        }
        const configs = Object.fromEntries(data.map(row => [row.building_name, row.config_json]));
        setBuildingConfigSnapshot({ projectName: activeProjectName, configs });
      });
    return () => { active = false; };
  }, [activeProjectName, buildingSetupVersion]);

  // The dashboard uses a summary. Per-unit worker details belong only to the input grid.
  const progressInputProject = currentView === 'progress-input' ? activeProjectName : '';
  useEffect(() => {
    if (!progressInputProject || !selectedProcess) return;
    let active = true;
    const fetchUnitProgress = async () => {
      try {
        /*
          Supabase REST 조회는 프로젝트 설정에 따라 한 번에
          최대 1,000행까지만 반환될 수 있습니다.

          1,275세대처럼 1,000건을 넘는 현장도 전부 표시되도록
          1,000건 단위로 마지막 페이지까지 반복 조회합니다.
        */
        const data = await fetchAllProgressRows({
          projectName: progressInputProject,
          processType: selectedProcess,
        });

        const mapped = {};

        data.forEach((row) => {
          mapped[`${row.building}-${row.unit}`] = {
            status: row.status,
            date: row.completion_date,
            workerNames: Array.isArray(row.completion_worker_names)
              ? row.completion_worker_names
              : [],
          };
        });

        if (!active) return;
        setUnitProgressData(mapped);
        setUnitProgressProjectName(progressInputProject);
        setUnitProgressProcess(selectedProcess);
      } catch (error) {
        if (active) {
          console.error('공정 데이터 전체 조회 오류:', error);
        }
      }
    };

    fetchUnitProgress();
    return () => {
      active = false;
      setUnitProgressData({});
      setUnitProgressProjectName('');
      setUnitProgressProcess('');
    };
  }, [progressInputProject, selectedProcess, buildingSetupVersion]);

  // Clear a previous site's editable history before rendering the next site.
  if (savedDataProject && savedDataProject !== activeProjectName) {
    setSavedDataProject('');
    setSavedData({});
    setManualStatus({});
  }

  // Avoid fetching years of reports on login or when changing processes.
  useEffect(() => {
    if (!needsReportHistory || !activeProjectName || savedDataProject === activeProjectName) return;
    let active = true;
    const fetchReports = async () => {
      try {
        const data = await fetchAllDailyReportRows(
          activeProjectName,
        );

        const newData = {};
        const newStatus = {};

        data.forEach((row) => {
          const notes = row.daily_report_sheet_notes;
          const sheetNotes = (Array.isArray(notes) ? notes[0] : notes)?.payload;
          newData[row.date] = {
            workers: withReportNotes(row.workers || [], sheetNotes),
            sheetNotes,
            tasks: row.tasks || [],
            todayTask: row.today_task || '',
            tomorrowTask: row.tomorrow_task || '',
          };

          if (row.status) {
            newStatus[row.date] = row.status;
          }
        });

        if (!active) return;
        setReportLoadError('');
        setSavedData(newData);
        setSavedDataProject(activeProjectName);
        setManualStatus(newStatus);
      } catch (error) {
        if (active) {
          console.error('공사일보 전체 조회 오류:', error);
          setReportLoadError(activeProjectName);
        }
      }
    };
    fetchReports();
    return () => { active = false; };
  }, [activeProjectName, needsReportHistory, savedDataProject, reportRetry]);

  const syncDataToDB = async (
    dateKey,
    dataOverrides = {},
    statusOverride = null,
  ) => {
    if (!activeProjectName || !user?.email) return false;

    const currentData = {
      ...(savedData[dateKey] || {}),
      ...dataOverrides,
    };
    const currentStatus =
      statusOverride !== null
        ? statusOverride
        : manualStatus[dateKey] || 'open';

    const { error } = await supabase
      .from('daily_reports')
      .upsert(
        {
          date: dateKey,
          project_name: activeProjectName,
          author_email: user.email,
          workers: splitReportNotes(currentData.workers || []).roster,
          tasks: currentData.tasks || [],
          today_task: currentData.todayTask || '',
          tomorrow_task: currentData.tomorrowTask || '',
          status: currentStatus,
        },
        {
          onConflict: 'date, project_name',
        },
      );

    if (error) {
      throw error;
    }

    return true;
  };

  const updateDeadlineStatus = async (dateKey, newStatus) => {
    if (!activeProjectName) {
      throw new Error('선택된 현장이 없습니다.');
    }

    /*
      마감 상태는 관리자 화면의 로컬 상태에만 저장하면 안 됩니다.
      모든 사용자가 다시 로그인했을 때도 같은 상태를 읽을 수 있도록
      daily_reports에 open 또는 closed 상태가 반드시 존재해야 합니다.

      기존 일보 행:
      status만 수정하여 작성자와 기존 입력내용을 보존합니다.

      일보 행이 없는 날짜:
      빈 일보 행을 새로 생성하면서 status를 저장합니다.
      빈 행은 관리자 Dashboard에서 '일보 등록'으로 계산되지 않습니다.
    */
    const hasExistingReport =
      Object.prototype.hasOwnProperty.call(savedData, dateKey) ||
      Object.prototype.hasOwnProperty.call(manualStatus, dateKey);

    if (!hasExistingReport) {
      const inserted = await syncDataToDB(
        dateKey,
        {
          workers: [],
          tasks: [],
          todayTask: '',
          tomorrowTask: '',
        },
        newStatus,
      );

      if (!inserted) {
        throw new Error('마감 상태 행을 생성하지 못했습니다.');
      }

      return true;
    }

    const { data, error } = await supabase
      .from('daily_reports')
      .update({
        status: newStatus,
      })
      .eq('date', dateKey)
      .eq('project_name', activeProjectName)
      .select('date, status');

    if (error) {
      throw error;
    }

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error(
        '마감 상태가 데이터베이스에 반영되지 않았습니다. Supabase UPDATE 권한을 확인해주세요.',
      );
    }

    return true;
  };

  const toggleDrawer = () => setOpen(!open);

  const handleOpenManagementMenu = (event) => {
    setManagementMenuAnchor(event.currentTarget);
  };

  const handleCloseManagementMenu = () => {
    setManagementMenuAnchor(null);
  };

  const handleOpenDashboardScaleMenu = (event) => {
    setDashboardScaleMenuAnchor(event.currentTarget.closest('.erp-scale-anchor'));
  };

  const handleCloseDashboardScaleMenu = () => {
    setDashboardScaleMenuAnchor(null);
  };

  const handleSelectDashboardScale = (scale) => {
    setDashboardScale(scale);
    handleCloseDashboardScaleMenu();
  };

  const handleToggleMessenger = () => {
    try {
      if (
        messengerWindowRef.current &&
        !messengerWindowRef.current.closed
      ) {
        messengerWindowRef.current.focus();
        return;
      }

      const targetUrl = new URL(window.location.href);
      targetUrl.searchParams.set('view', 'messenger-window');
      const messengerWindowName = 'wooklim-construction-messenger';
      const messengerFeatures =
        'popup=yes,width=1480,height=880,resizable=yes,scrollbars=yes';

      // v52.10: 같은 이름의 메신저 창이 이미 살아 있으면 URL을 다시 열어
      // 새로고침하지 않고 그 창만 앞으로 가져온다. Dashboard가 재렌더링되어
      // ref가 사라졌더라도 작성 중 메시지와 현재 대화방을 유지할 수 있다.
      const messengerWindow = window.open(
        '',
        messengerWindowName,
        messengerFeatures,
      );

      if (!messengerWindow) {
        showDashboardToast(
          '메신저 창을 열지 못했습니다. 브라우저의 팝업 차단을 해제해주세요.',
          'warning',
        );
        return;
      }

      try {
        const currentHref = messengerWindow.location?.href || '';
        const currentUrl =
          currentHref && currentHref !== 'about:blank'
            ? new URL(currentHref)
            : null;
        const alreadyMessenger =
          currentUrl?.searchParams?.get('view') === 'messenger-window';

        if (!alreadyMessenger) {
          messengerWindow.location.replace(targetUrl.toString());
        }
      } catch {
        // 동일 출처 확인이 불가능한 예외 상황에서만 메신저 주소로 이동한다.
        messengerWindow.location.href = targetUrl.toString();
      }

      messengerWindowRef.current = messengerWindow;
      messengerWindow.focus();
    } catch (error) {
      console.error('메신저 별도창 열기 오류:', error);
      showDashboardToast('메신저 창을 열지 못했습니다.', 'error');
    }
  };

  const handleSelectManagementArea = (area) => {
    handleCloseManagementMenu();
    if (availableArea(area) !== area) return;
    if (area !== managementArea) afterEdits(() => switchManagementArea(area));
  };

  const switchManagementArea = (area) => {
    const { primary } = dashboardNavigation(userRole, (view) => canAccessView(view, activeProjectName));
    setManagementArea(area);

    if (area === MANAGEMENT_AREA_MATERIAL) {
      setCurrentView('material-master');
    } else if (currentView === 'material-master') {
      handleSidebarViewChange(primary?.value || 'main');
    }

    if (currentView === 'messenger') {
      setCurrentView(
        previousViewBeforeMessengerRef.current ||
          primary?.value || 'main',
      );
    }
  };

  const handlePrevMonth = () => setReportDate(date => new Date(date.getFullYear(), date.getMonth() - 1, 1));
  const handleNextMonth = () => setReportDate(date => new Date(date.getFullYear(), date.getMonth() + 1, 1));
  const handleGoToMonth = (year, month) => {
    const y = Number(year);
    const m = Number(month);
    if (!Number.isInteger(y) || !Number.isInteger(m) || m < 0 || m > 11) return;
    if (y !== viewYear || m !== viewMonth) setReportDate(new Date(y, m, 1));
  };
  const isClosed = (dateStr) => {
    if (!dateStr) return false;

    // 사용자가 취소한 open 상태를 자동 마감보다 우선합니다.
    if (manualStatus[dateStr] === 'open') return false;
    if (manualStatus[dateStr] === 'closed') return true;

    const parts = dateStr.split('.');
    const targetDate = new Date(
      2000 + parseInt(parts[0], 10),
      parseInt(parts[1], 10) - 1,
      parseInt(parts[2], 10),
    );

    const targetTime = targetDate.getTime();
    const todayTime = todayMidnight.getTime();

    // 한국시간 기준 지난 날짜는 자동 마감입니다.
    if (targetTime < todayTime) return true;

    // 한국시간 기준 오늘은 23시 59분부터 자동 마감합니다.
    if (
      targetTime === todayTime &&
      koreaNow.hour === 23 &&
      koreaNow.minute >= 59
    ) {
      return true;
    }

    return false;
  };
  const handleToggleDeadline = async (dateStr, currentlyClosed) => {
    if (currentlyClosed !== isClosed(dateStr)) {
      showDashboardToast('마감 상태가 변경되었습니다. 일보를 다시 확인해 주세요.', 'warning');
      return;
    }
    const newStatus = currentlyClosed ? 'open' : 'closed';

    try {
      await updateDeadlineStatus(dateStr, newStatus);

      setManualStatus((prev) => ({
        ...prev,
        [dateStr]: newStatus,
      }));

      showDashboardToast(
        currentlyClosed
          ? '마감이 취소되었습니다. 근로자 추가/수정이 가능합니다.'
          : '마감 처리되었습니다.',
        'success',
      );
    } catch (error) {
      console.error('마감 상태 변경 오류:', error);

      showDashboardToast(
        `마감 상태를 변경하지 못했습니다. ${
          error?.message || 'Supabase 권한 설정을 확인해주세요.'
        }`,
        'error',
      );
    }
  };
  
  const cloneWorksheetData = (value) => {
    if (value === null || value === undefined) {
      return value;
    }

    if (value instanceof Date) {
      return new Date(value.getTime());
    }

    if (typeof value !== 'object') {
      return value;
    }

    if (typeof structuredClone === 'function') {
      return structuredClone(value);
    }

    return JSON.parse(JSON.stringify(value));
  };

  const getWorksheetMergeRanges = (worksheet) => {
    const modelMerges = worksheet?.model?.merges;

    if (Array.isArray(modelMerges)) {
      return [...modelMerges];
    }

    /*
      ExcelJS 버전에 따라 model.merges 대신 내부 _merges에
      병합정보가 들어 있는 경우를 대비합니다.
    */
    if (worksheet?._merges) {
      return Object.values(worksheet._merges)
        .map((merge) => merge?.range)
        .filter(Boolean);
    }

    return [];
  };

  const createWorksheetFromTemplate = (
    workbook,
    templateWorksheet,
    sheetName,
  ) => {
    /*
      worksheet.model을 통째로 대입하면 두 번째 시트부터
      병합셀, 열 너비, 행 높이가 엑셀 저장 과정에서 깨질 수 있습니다.

      시트를 새로 만든 뒤 원본 양식의 각 구성요소를 명시적으로
      복사하여 모든 날짜 시트가 동일한 모양을 유지하도록 합니다.
    */
    const worksheet = workbook.addWorksheet(sheetName);

    worksheet.state = 'visible';
    worksheet.properties = cloneWorksheetData(
      templateWorksheet.properties,
    );
    worksheet.pageSetup = cloneWorksheetData(
      templateWorksheet.pageSetup,
    );
    worksheet.headerFooter = cloneWorksheetData(
      templateWorksheet.headerFooter,
    );
    worksheet.views = cloneWorksheetData(
      templateWorksheet.views || [],
    );

    if (templateWorksheet.autoFilter) {
      worksheet.autoFilter = cloneWorksheetData(
        templateWorksheet.autoFilter,
      );
    }

    for (
      let columnNumber = 1;
      columnNumber <= templateWorksheet.columnCount;
      columnNumber += 1
    ) {
      const sourceColumn =
        templateWorksheet.getColumn(columnNumber);
      const targetColumn = worksheet.getColumn(columnNumber);

      targetColumn.width = sourceColumn.width;
      targetColumn.hidden = sourceColumn.hidden;
      targetColumn.outlineLevel = sourceColumn.outlineLevel;
      targetColumn.style = cloneWorksheetData(
        sourceColumn.style || {},
      );
    }

    templateWorksheet.eachRow(
      { includeEmpty: true },
      (sourceRow, rowNumber) => {
        const targetRow = worksheet.getRow(rowNumber);

        targetRow.height = sourceRow.height;
        targetRow.hidden = sourceRow.hidden;
        targetRow.outlineLevel = sourceRow.outlineLevel;

        sourceRow.eachCell(
          { includeEmpty: true },
          (sourceCell, columnNumber) => {
            /*
              병합된 보조 셀은 나중에 mergeCells()로 다시 생성합니다.
              보조 셀의 값을 먼저 넣으면 병합 마스터 값이 덮어써질 수
              있으므로 제외합니다.
            */
            if (sourceCell.type === ExcelJS.ValueType.Merge) {
              return;
            }

            const targetCell =
              targetRow.getCell(columnNumber);

            targetCell.value = cloneWorksheetData(
              sourceCell.value,
            );
            targetCell.style = cloneWorksheetData(
              sourceCell.style || {},
            );

            if (sourceCell.dataValidation) {
              targetCell.dataValidation =
                cloneWorksheetData(
                  sourceCell.dataValidation,
                );
            }

            if (sourceCell.note) {
              targetCell.note = cloneWorksheetData(
                sourceCell.note,
              );
            }
          },
        );
      },
    );

    const mergeRanges =
      getWorksheetMergeRanges(templateWorksheet);

    mergeRanges.forEach((range) => {
      worksheet.mergeCells(range);
    });

    /*
      병합 후 마스터 셀의 스타일과 값을 한 번 더 적용합니다.
      mergeCells() 과정에서 병합셀 스타일이 재정리되는 ExcelJS
      동작 때문에 테두리나 정렬이 달라지는 것을 방지합니다.
    */
    mergeRanges.forEach((range) => {
      const startAddress = String(range).split(':')[0];
      const sourceCell =
        templateWorksheet.getCell(startAddress);
      const targetCell =
        worksheet.getCell(startAddress);

      targetCell.value = cloneWorksheetData(
        sourceCell.value,
      );
      targetCell.style = cloneWorksheetData(
        sourceCell.style || {},
      );
    });

    const sourceValidations =
      templateWorksheet?.dataValidations?.model;

    if (sourceValidations) {
      worksheet.dataValidations.model =
        cloneWorksheetData(sourceValidations);
    }

    return worksheet;
  };

  const clearDailyWorkerRows = (worksheet) => {
    for (let row = 18; row <= 57; row += 1) {
      ['B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'L'].forEach(
        (column) => {
          worksheet.getCell(`${column}${row}`).value = null;
        },
      );
    }
  };

  const fillDailyReportWorksheet = ({
    worksheet,
    dateStr,
    dayName,
    workers = [],
  }) => {
    const parts = dateStr.split('.');
    const formattedDateForExcel = `20${parts[0]}년 ${parseInt(
      parts[1],
      10,
    )}월 ${parseInt(parts[2], 10)}일 ${dayName}요일`;

    worksheet.getCell('C3').value =
      activeProjectName || '현장명 미지정';
    worksheet.getCell('C4').value = '(주)욱림건설';
    worksheet.getCell('C5').value = formattedDateForExcel;

    clearDailyWorkerRows(worksheet);

    const summary = attendanceCells(reportAttendance(dateStr, savedData), 57);
    for (const [address, value] of Object.entries(summary)) {
      worksheet.getCell(address).value = value;
    }

    workers.forEach((worker, index) => {
      if (index < 40) {
        const row = 18 + index;

        worksheet.getCell(`B${row}`).value = normalizeDailyReportJob(worker.job) || (worker.name ? '미지정' : null);
        worksheet.getCell(`C${row}`).value = worker.name || '';
        worksheet.getCell(`D${row}`).value =
          worker.process || worker.job || '';
        worksheet.getCell(`E${row}`).value = worker.location || '';
        worksheet.getCell(`F${row}`).value =
          worker.workContent || worker.work_content || '';
      } else {
        const row = 18 + (index - 40);

        worksheet.getCell(`H${row}`).value = normalizeDailyReportJob(worker.job) || (worker.name ? '미지정' : null);
        worksheet.getCell(`I${row}`).value = worker.name || '';
        worksheet.getCell(`J${row}`).value =
          worker.process || worker.job || '';
        worksheet.getCell(`K${row}`).value = worker.location || '';
        worksheet.getCell(`L${row}`).value =
          worker.workContent || worker.work_content || '';
      }
    });
  };

  const downloadExcelWorkbook = async (workbook, fileName) => {
    workbook.calcProperties.fullCalcOnLoad = true;
    workbook.calcProperties.forceFullCalc = true;
    workbook.calcProperties.calcMode = 'auto';

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    link.setAttribute('href', url);
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const loadDailyReportTemplate = async () => {
    const response = await fetch('/templates/출력일보.xlsx');

    if (!response.ok) {
      throw new Error('출력일보 양식 파일을 찾지 못했습니다.');
    }

    const arrayBuffer = await response.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer);

    if (!workbook.worksheets[0]) {
      throw new Error('출력일보 양식에 시트가 없습니다.');
    }

    return workbook;
  };

  const handleDownloadExcel = async (dayObj) => {
    const dateStr = dayObj.date;
    const workers = savedData[dateStr]?.workers || [];

    if (workers.length === 0) {
      showDashboardToast(
        `[${dateStr}] 일자에 등록된 인원이 없습니다.`,
        'warning',
      );
      return;
    }
    // The daily XLSX has two 40-row lists. Never silently drop the rest of the roster.
    if (workers.length > 80) {
      showDashboardToast(
        `일별 양식은 80명까지 지원합니다. ${dateStr} 전체 ${workers.length}명은 미리보기에서 확인해 주세요.`,
        'warning',
      );
      return;
    }

    try {
      const workbook = await loadDailyReportTemplate();
      const worksheet = workbook.worksheets[0];

      fillDailyReportWorksheet({
        worksheet,
        dateStr,
        dayName: dayObj.dayName,
        workers,
      });

      await downloadExcelWorkbook(
        workbook,
        `출력일보_${dateStr}.xlsx`,
      );
    } catch (error) {
      console.error(error);
      showDashboardToast(
        '양식 파일을 불러오지 못했습니다. templates 폴더를 확인해주세요.',
        'error',
      );
    }
  };

  const handleDownloadMonthlyExcel = async () => {
    try {
      // v52.48.5.42: 화면에서 선택한 월을 기준으로 월간 출력일보를 생성합니다.
      // 현재월은 오늘까지, 과거/미래월은 해당 월 말일까지 생성합니다.
      // 미래월은 savedData가 없으므로 자연스럽게 빈 출력일보 양식으로 생성됩니다.
      const year = viewYear;
      const monthIndex = viewMonth;
      const month = monthIndex + 1;
      const currentYear = todayMidnight.getFullYear();
      const currentMonthIndex = todayMidnight.getMonth();
      const currentMonthValue = currentYear * 12 + currentMonthIndex;
      const selectedMonthValue = year * 12 + monthIndex;
      const isCurrentMonth = selectedMonthValue === currentMonthValue;
      const isFutureMonth = selectedMonthValue > currentMonthValue;
      const lastDay = isCurrentMonth
        ? todayMidnight.getDate()
        : new Date(year, monthIndex + 1, 0).getDate();
      const response = await fetch('/templates/daily-report-monthly.xlsm');
      if (!response.ok) throw new Error('Monthly template not found');
      const buffer = await buildMonthlyDailyReport(await response.arrayBuffer(), {
        projectName: activeProjectName, year, month, lastDay,
        reports: isFutureMonth ? {} : savedData,
      });
      const blob = new Blob([buffer], { type: 'application/vnd.ms-excel.sheet.macroEnabled.12' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `출력일보_${year}년_${String(month).padStart(2, '0')}월_1-${lastDay}일.xlsm`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('금월 출력일보 생성 오류:', error);
      showDashboardToast(
        error?.message || '금월 출력일보를 만들지 못했습니다. 양식 파일과 데이터를 확인해주세요.',
        'error',
      );
    }
  };

  const handleSetNoTask = async (dateKey) => {
    if (isClosed(dateKey)) return;

    const overrides = {
      workers: [],
      tasks: [],
      todayTask: '작업없음',
      tomorrowTask: '작업없음',
    };

    try {
      if (!await syncDataToDB(dateKey, overrides, 'closed')) throw new Error('일보 저장 실패');
    } catch (error) {
      console.error('작업 없음 처리 오류', error);
      showDashboardToast('작업 없음 처리를 저장하지 못했습니다. 다시 시도해 주세요.', 'error');
      return;
    }
    setSavedData((prev) => ({
      ...prev,
      [dateKey]: {
        ...(prev[dateKey] || {}),
        ...overrides,
      },
    }));

    setManualStatus((prev) => ({
      ...prev,
      [dateKey]: 'closed',
    }));

    window.dispatchEvent(new Event('daily-reports-changed'));
    showDashboardToast('작업 없음으로 마감했습니다.', 'success');
  };
  const saveDailyWorkers = async (dateKey, workers, sheetNotes) => {
    if (isClosed(dateKey)) {
      showDashboardToast('마감된 일보입니다. 마감을 취소한 후 수정해 주세요.', 'warning');
      return false;
    }
    // syncDataToDB preserves the report's other fields, including the legacy task list.
    const previous = savedData[dateKey];
    const { roster, payload } = splitReportNotes(workers, sheetNotes ?? previous?.sheetNotes);
    const overrides = { workers, sheetNotes: payload };
    if (workers.length && !previous?.workers?.length && previous?.todayTask === '작업없음') {
      overrides.todayTask = '';
      if (previous.tomorrowTask === '작업없음') overrides.tomorrowTask = '';
    }
    try {
      if (Object.keys(payload).length || Object.keys(previous?.sheetNotes ?? {}).length) {
        const { error } = await supabase.rpc('save_daily_report_with_sheet', {
          p_project: activeProjectName, p_date: dateKey, p_workers: roster, p_sheet: payload,
        });
        if (error) throw error;
      } else if (!await syncDataToDB(dateKey, overrides)) throw new Error('일보 저장 실패');
      setSavedData(prev => ({
        ...prev,
        [dateKey]: { ...prev[dateKey], ...overrides },
      }));
      window.dispatchEvent(new Event('daily-reports-changed'));
      showDashboardToast('근로자 명단을 저장했습니다.', 'success');
      return true;
    } catch (error) {
      console.error('근로자 명단 저장 오류', error);
      showDashboardToast('저장하지 못했습니다. 작성한 명단을 확인하고 다시 시도해 주세요.', 'error');
      return false;
    }
  };

  const isCompletedProgressCell = (
    cellKey,
  ) =>
    unitProgressData?.[
      cellKey
    ]?.status === '작업완료';

  /*
    기존 완료일 보호는 새로운 완료 처리에서만 적용합니다.

    완료:
    기존 완료 세대 선택·저장 제외

    작업전 / 작업중:
    완료 세대도 선택 가능
    잘못 처리한 완료 상태를 되돌리거나 변경할 수 있음
  */
  const shouldProtectCompletedProgress =
    selectedStatusAction ===
    '작업완료';

  // 공정 진척 관리: 현재 선택한 상태에 맞는 세대만 선택합니다.
  const handleFloorClick = (buildingName, floor) => {
    const config = buildingConfigs[buildingName];
    if (!config) return;

    const validCellKeys = getFloorCellKeys(
      buildingName,
      config,
      floor,
    );

    const editableCellKeys =
      shouldProtectCompletedProgress
        ? validCellKeys.filter(
            (cellKey) =>
              !isCompletedProgressCell(
                cellKey,
              ),
          )
        : validCellKeys;

    if (
      editableCellKeys.length ===
      0
    ) {
      return;
    }

    setSelectedCells((prev) => {
      const next = new Set(prev);
      const allSelected =
        editableCellKeys.length > 0 &&
        editableCellKeys.every(
          (key) =>
            next.has(key),
        );

      editableCellKeys.forEach((key) => {
        if (allSelected) next.delete(key);
        else next.add(key);
      });

      return next;
    });
  };

  const handleGridCellClick = (
    cellKey,
  ) => {
    if (
      shouldProtectCompletedProgress &&
      isCompletedProgressCell(
        cellKey,
      )
    ) {
      return;
    }

    setSelectedCells(prev => {
      const next = new Set(prev);
      if (next.has(cellKey)) next.delete(cellKey);
      else next.add(cellKey);
      return next;
    });
  };

  const splitProgressCellKey = (cellKey) => {
    const separatorIndex = cellKey.lastIndexOf('-');

    if (separatorIndex === -1) {
      return {
        building: '',
        unit: cellKey,
      };
    }

    return {
      building: cellKey.slice(0, separatorIndex),
      unit: cellKey.slice(separatorIndex + 1),
    };
  };

  const handleSaveProgress = async () => {
    if (!activeProjectName) {
      setDashboardToast({
        severity: 'error',
        text: '선택된 현장이 없습니다.',
      });
      return;
    }

    if (selectedCells.size === 0) {
      setDashboardToast({
        severity: 'warning',
        text: '변경할 세대를 선택해주세요.',
      });
      return;
    }

    const todayProgressDate =
      formatYYYYMMDD(
        formatYYMMDD(
          createKoreaCalendarDate(),
        ),
      );

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(
        progressDate,
      )
    ) {
      setDashboardToast({
        severity: 'warning',
        text: '공정 완료일을 올바르게 선택해주세요.',
      });
      return;
    }

    if (
      progressDate >
      todayProgressDate
    ) {
      setProgressDate(
        todayProgressDate,
      );
      setDashboardToast({
        severity: 'warning',
        text: '공정 완료일은 오늘 이후 날짜로 저장할 수 없습니다.',
      });
      return;
    }

    const allSelectedCellKeys =
      Array.from(
        selectedCells,
      );

    /*
      화면 선택 상태가 오래 남아 있거나
      다른 선택 기능을 통해 완료 세대가 포함되더라도,
      저장 직전에 다시 제외해 기존 완료일을 보호합니다.
    */
    const protectedCompletedCellKeys =
      shouldProtectCompletedProgress
        ? allSelectedCellKeys.filter(
            (cellKey) =>
              isCompletedProgressCell(
                cellKey,
              ),
          )
        : [];

    const selectedCellKeys =
      shouldProtectCompletedProgress
        ? allSelectedCellKeys.filter(
            (cellKey) =>
              !isCompletedProgressCell(
                cellKey,
              ),
          )
        : allSelectedCellKeys;

    if (
      selectedCellKeys.length ===
      0
    ) {
      setSelectedCells(
        new Set(),
      );

      setDashboardToast({
        severity: 'warning',
        text:
          '선택한 세대는 모두 이미 작업완료 상태입니다. 기존 완료일은 변경되지 않습니다.',
      });
      return;
    }

    try {
      /*
        작업전은 Supabase에 저장하지 않습니다.

        DB 행 없음 = 작업전
        작업중 = DB 저장
        작업완료 = DB 저장
      */
      if (selectedStatusAction === '작업전') {
        const unitsByBuilding = selectedCellKeys.reduce(
          (groups, cellKey) => {
            const { building, unit } = splitProgressCellKey(cellKey);

            if (!building || !unit) return groups;

            if (!groups[building]) {
              groups[building] = [];
            }

            groups[building].push(unit);
            return groups;
          },
          {},
        );

        const deleteResults = await Promise.all(
          Object.entries(unitsByBuilding).map(
            async ([building, units]) =>
              supabase
                .from('unit_progress')
                .delete()
                .eq('project_name', activeProjectName)
                .eq('process_type', selectedProcess)
                .eq('building', building)
                .in('unit', units),
          ),
        );

        const failedDelete = deleteResults.find(
          (result) => result.error,
        );

        if (failedDelete?.error) {
          throw failedDelete.error;
        }

        setUnitProgressData((prev) => {
          const next = {
            ...prev,
          };

          selectedCellKeys.forEach((cellKey) => {
            delete next[cellKey];
          });

          return next;
        });

        setProgressRevision(v => v + 1);
        setSelectedCells(new Set());

        const protectedMessage =
          protectedCompletedCellKeys.length >
          0
            ? `\n이미 완료된 ${protectedCompletedCellKeys.length.toLocaleString()}세대는 변경하지 않았습니다.`
            : '';

        return `${selectedCellKeys.length.toLocaleString()}세대를 작업전으로 되돌렸습니다.${protectedMessage}`;
      }

      const updates = selectedCellKeys.map((cellKey) => {
        const { building, unit } = splitProgressCellKey(cellKey);

        return {
          project_name: activeProjectName,
          building,
          unit,
          process_type: selectedProcess,
          status: selectedStatusAction,
          completion_date: progressDate,
          completion_worker_ids: [],
          completion_worker_names: [],
          completion_source: 'manual',
          completion_approval_group_id: null,
        };
      });

      /*
        여러 동을 한 번에 수정해도 안정적으로 저장되도록
        한 번에 모두 보내지 않고 500건 단위로 나눠서 저장합니다.
      */
      const updateChunks = splitIntoChunks(
        updates,
        PROGRESS_WRITE_CHUNK_SIZE,
      );

      for (const updateChunk of updateChunks) {
        const { error } = await supabase
          .from('unit_progress')
          .upsert(updateChunk, {
            onConflict:
              'project_name, building, unit, process_type',
          });

        if (error) {
          throw error;
        }
      }

      setUnitProgressData((prev) => {
        const next = {
          ...prev,
        };

        selectedCellKeys.forEach((cellKey) => {
          next[cellKey] = {
            status: selectedStatusAction,
            date: progressDate,
            workerNames: [],
          };
        });

        return next;
      });

      setProgressRevision(v => v + 1);
      setSelectedCells(new Set());

      const protectedMessage =
        protectedCompletedCellKeys.length >
        0
          ? `\n이미 완료된 ${protectedCompletedCellKeys.length.toLocaleString()}세대는 기존 완료일을 유지했습니다.`
          : '';

      return `${selectedCellKeys.length.toLocaleString()}세대가 저장되었습니다.${protectedMessage}`;
    } catch (error) {
      console.error('공정 상태 저장 오류:', error);
      setDashboardToast({
        severity: 'error',
        text:
          `저장 실패: ${error?.message || '알 수 없는 오류'}`,
      });
    }
  };

  const validProjectCellKeys = getProjectCellKeys(buildingConfigs);
  const totalUnits = validProjectCellKeys.size;
  const completedUnits = Array.from(validProjectCellKeys).filter(
    (cellKey) => unitProgressData[cellKey]?.status === '작업완료',
  ).length;
  const progressPercentage =
    totalUnits === 0
      ? 0
      : ((completedUnits / totalUnits) * 100).toFixed(2);


  const managementAreaLabel = managementAreas.find(area => area.value === managementArea).label;

  const workspaceView = managementArea === MANAGEMENT_AREA_SAFETY
    ? 'safety'
    : managementArea === MANAGEMENT_AREA_MATERIAL ? 'material-master' : currentView;
  const isDashboard = ['admin-dashboard', 'main'].includes(workspaceView);
  const isWorkPage = !isDashboard && workspaceView !== 'labor-statement-settings';
  const viewTitle = (view) => view === 'feedback' && isSuperAdmin ? '건의·오류 관리' : viewTitles[view];
  const pageTitle = workspaceView === 'safety' ? managementAreaLabel : viewTitle(workspaceView);

  // Resolve once per login. Later site switches and background refreshes must
  // never unmount a working document, even if a read temporarily fails.
  if (entrance === 'pending' || entrance === 'required') {
    const status = entrance === 'required' && activeProjectName === fallbackProjectName
      && hasPermission('construction.progress.view', activeProjectName) !== false
      ? 'required' : buildingStartup({
      role: userRole, organization: userProfile?.organization_type,
      home: fallbackProjectName, project: activeProjectName,
      accessReady: runtimeAccessReady,
      canSetUp: hasPermission('construction.progress.view', activeProjectName),
      ready: buildingConfigsReady, failed: buildingLoadFailed, units: totalUnits,
    });
    if (status !== 'ready') {
      if (status === 'required' && entrance === 'pending') setEntrance('required');
      return <BuildingStartup key={activeProjectName} status={status}
        projectName={activeProjectName} onLogout={onLogout}
        onRetry={() => {
          setRuntimeAccessReady(false);
          setStartupRetry(count => count + 1);
          setBuildingConfigSnapshot(null);
          setBuildingSetupVersion(version => version + 1);
        }}
        onSaved={(projectName, configs) => {
          if (projectName !== activeProjectName) return;
          setBuildingConfigSnapshot({ projectName, configs });
          setBuildingSetupVersion(version => version + 1);
          setCurrentView('main');
          setManagementArea(MANAGEMENT_AREA_CONSTRUCTION);
          setEntrance('configured');
        }}/>;
    }
    setEntrance('normal');
  }

  return (
    <DashboardToastContext.Provider value={showDashboardToast}>
    <DraftNavigation.Provider value={drafts.context}>
    {drafts.dialog}
    <ProcessLabelsContext.Provider value={processLabels}>
    <Box
      sx={{
        display: 'flex',
        height: 'var(--wooklim-dashboard-viewport-height, 100vh)',
        overflow: 'hidden',
      }}
    >
      <StaffAlertsProvider
        skipLogin={entrance === 'configured'}
        enabled={userRole === '담당자' && runtimeAccessReady}
        userId={user?.id || activeUserProfile?.auth_user_id}
        projectName={activeProjectName}
        today={workAlertTodayKey}
        view={workspaceView}
        canDaily={canAccessView('daily', activeProjectName)}
        canProgress={canAccessView('progress-input', activeProjectName)}
        canContract={canAccessView('labor-contract', activeProjectName)}
      >
      <DashboardToast
        message={dashboardToast?.text}
        severity={dashboardToast?.severity}
        onClose={() => setDashboardToast(null)}
      />
      <AppBar
        position="absolute"
        className="erp-bar"
        data-window-bar=""
        sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}
        elevation={0}
      >
        <Toolbar disableGutters>
          <Box className="erp-brand" sx={{ width: open ? drawerWidth : 72 }}>
            <img src="/images/wooklim-logo-transparent.png" alt="욱림건설" />
            {open && <strong>욱림건설 ERP</strong>}
            <IconButton aria-label={open ? '메뉴 접기' : '메뉴 펼치기'} onClick={toggleDrawer}>
              {open ? <ChevronLeftRoundedIcon /> : <ChevronRightRoundedIcon />}
            </IconButton>
          </Box>
          <Button
            id="management-area-button"
            aria-controls={managementMenuAnchor ? 'management-area-menu' : undefined}
            aria-haspopup="true"
            aria-expanded={Boolean(managementMenuAnchor)}
            onClick={handleOpenManagementMenu}
            endIcon={<KeyboardArrowDownRoundedIcon />}
          >
            {managementAreaLabel}
          </Button>
          <Menu
            id="management-area-menu"
            anchorEl={managementMenuAnchor}
            open={Boolean(managementMenuAnchor)}
            onClose={handleCloseManagementMenu}
            className="erp-menu"
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            slotProps={{ list: { 'aria-labelledby': 'management-area-button', dense: true } }}
          >
            {managementAreas.map(({ value, label, statusLabel }) => (
              <MenuItem
                key={value}
                selected={managementArea === value}
                disabled={availableArea(value) !== value}
                onClick={() => handleSelectManagementArea(value)}
                sx={{ fontSize: '0.82rem', fontWeight: 700, justifyContent: 'space-between',
                  '&.Mui-disabled': { opacity: 1, color: 'var(--erp-muted)' } }}
              >
                {label}
                {statusLabel && <span className="erp-menu-status">{statusLabel}</span>}
              </MenuItem>
            ))}
          </Menu>

          {managementArea !== MANAGEMENT_AREA_SAFETY &&
            (
              hasAllProjectAccess ||
              projectOptions.length > 1 ||
              (!runtimeAccessReady && isManagementRole)
            ) &&
            ![
              'weekly-overview',
              'weekly-overview-archive',
              'statement-board',
              'user-management',
              'organization-chart',
              'messenger',
              'labor-worker-master',
            ].includes(
              currentView,
            ) && (
            <Box className="erp-site-select">
              <Autocomplete
                slotProps={{ paper: { className: 'erp-menu' } }}
                size="small"
                options={
                  currentView === 'daily-cumulative-workers' &&
                  hasAllProjectAccess
                    ? [
                        ALL_PROJECTS_OPTION,
                        ...projectOptions,
                      ]
                    : projectOptions
                }
                value={
                  currentView ===
                  'daily-cumulative-workers'
                    ? cumulativeProjectScope
                    : activeProjectName ||
                      null
                }
                loading={projectOptionsLoading}
                disableClearable
                onChange={(event, name) => name !== selectedProjectName && afterEdits(() => handleSelectManagementProject(event, name))}
                noOptionsText="등록된 현장이 없습니다."
                loadingText="현장목록 불러오는 중..."
                isOptionEqualToValue={(
                  option,
                  value,
                ) => option === value}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder="현장 선택"
                    slotProps={{
                      ...params.slotProps,
                      htmlInput: { ...params.slotProps?.htmlInput, readOnly: true, 'aria-label': '현장 선택' },
                    }}
                  />
                )}
              />
            </Box>
          )}
          {managementArea === MANAGEMENT_AREA_CONSTRUCTION && currentView === 'main' &&
            !hasAllProjectAccess && projectOptions.length <= 1 && (runtimeAccessReady || !isManagementRole) &&
            <span className="erp-current-site" title={activeProjectName}>{activeProjectName}</span>}
          <Box ref={setMainHeaderContainer} className={isDashboard || isWorkPage ? 'erp-tools is-overview' : 'erp-tools'} />

          <Button className="erp-screen-update" data-window-command="update" size="small" aria-live="polite" aria-atomic="true">
            <span data-update-label="current">최신 버전</span>
            <span data-update-label="unknown">업데이트 확인</span>
            <span data-update-label="available">일반 업데이트</span>
            <span data-update-label="important">중요 업데이트</span>
          </Button>
          <Box className="dashboard-header-actions" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, flexShrink: 0 }}>
            <span className="erp-scale-anchor">
              <Tooltip
                disableInteractive
                title={dashboardScaleMenuAnchor ? '' : `화면 배율 설정 (현재 ${Math.round(dashboardScale * 100)}%)`}
                slotProps={{ transition: { timeout: 0 } }}
              >
                <IconButton id="dashboard-scale-button" aria-label="화면 배율 설정"
                  aria-controls={dashboardScaleMenuAnchor ? 'dashboard-scale-menu' : undefined}
                  aria-haspopup="menu" aria-expanded={Boolean(dashboardScaleMenuAnchor)}
                  onClick={handleOpenDashboardScaleMenu} sx={{ color: '#475569' }}>
                  <SettingsOutlinedIcon />
                </IconButton>
              </Tooltip>
            </span>

            <Menu
              id="dashboard-scale-menu"
              anchorEl={dashboardScaleMenuAnchor}
              open={Boolean(dashboardScaleMenuAnchor)}
              onClose={handleCloseDashboardScaleMenu}
              className="erp-menu"
              transitionDuration={0}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
              transformOrigin={{ vertical: 'top', horizontal: 'center' }}
              slotProps={{ list: { 'aria-labelledby': 'dashboard-scale-button', dense: true } }}
            >
              {DASHBOARD_SCALE_OPTIONS.map((scale) => (
                <MenuItem
                  key={scale}
                  selected={dashboardScale === scale}
                  onClick={() => handleSelectDashboardScale(scale)}
                  sx={{ fontSize: '0.78rem', fontWeight: 700 }}
                >
                  {Math.round(scale * 100)}%
                  {scale === DEFAULT_DASHBOARD_SCALE ? ' (기본)' : ''}
                </MenuItem>
              ))}
            </Menu>

            <FeedbackButton
              userId={user?.id || userProfile?.auth_user_id || ''}
              userProfile={activeUserProfile}
              currentView={currentView}
              currentViewLabel={viewTitle(currentView) || currentView}
              dashboardScale={dashboardScale}
            />

            <MessengerButton
              userId={user?.id || userProfile?.auth_user_id || ''}
              active={false}
              onOpen={handleToggleMessenger}
            />

            <Tooltip disableInteractive title="로그아웃">
              <IconButton aria-label="로그아웃" onClick={() => afterEdits(onLogout)} sx={{ color: '#475569' }}>
                <LogoutOutlinedIcon />
              </IconButton>
            </Tooltip>
          </Box>
          <div className="erp-window-tools">
            <Tooltip disableInteractive title="최근 다운로드 (Ctrl+J)">
              <IconButton aria-label="최근 다운로드" data-window-command="recentDownloads">
                <FileDownloadOutlinedIcon />
              </IconButton>
            </Tooltip>
            <Tooltip disableInteractive title="더보기 · 새로고침, 인쇄, PDF 저장, 업데이트">
              <IconButton aria-label="프로그램 더보기" aria-haspopup="menu" data-window-command="menu">
                <MoreHorizIcon />
              </IconButton>
            </Tooltip>
          </div>
        </Toolbar>
      </AppBar>

      <Drawer
        className={open ? 'erp-nav' : 'erp-nav is-closed'}
        variant="permanent"
        open={open}
        sx={{
          width: open ? drawerWidth : 72,
          minWidth: open ? drawerWidth : 72,
          maxWidth: open ? drawerWidth : 72,
          flexShrink: 0,
          '& .MuiDrawer-paper': {
            width: open ? drawerWidth : 72,
            minWidth: open ? drawerWidth : 72,
            maxWidth: open ? drawerWidth : 72,
            top: 'var(--erp-header-height)',
            height: 'calc(var(--wooklim-dashboard-viewport-height, 100vh) - var(--erp-header-height))',
            boxSizing: 'border-box',
            overflowX: 'hidden',
            overflowY: 'auto',
            scrollbarWidth: 'thin',
            scrollbarColor: '#bacbda #fff',
            borderRight: '1px solid var(--erp-line)',
          },
        }}
      >
        {managementArea === MANAGEMENT_AREA_CONSTRUCTION ? (
          <Sidebar
            key={user?.id || userProfile?.auth_user_id || ''}
            currentView={currentView}
            onViewChange={view => {
              if (view === currentView && view !== 'labor-statement-settings' && !reviewLink) return;
              afterEdits(() => handleSidebarViewChange(view));
            }}
            drawerOpen={open}
            onExpandDrawer={() => setOpen(true)}
            userId={user?.id || ''}
            userRole={userRole}
            canView={(view) =>
              canShowMenu(
                view,
                GLOBAL_PERMISSION_VIEWS.has(view)
                  ? ''
                  : activeProjectName,
              )
            }
          />
        ) : (
          <Tooltip title={open ? '' : managementAreaLabel} placement="right">
            <ListItemButton
              selected
              disabled={managementArea === MANAGEMENT_AREA_SAFETY}
              className="erp-area-link"
              onClick={() => managementArea === MANAGEMENT_AREA_MATERIAL && setCurrentView('material-master')}
              aria-label={managementArea === MANAGEMENT_AREA_MATERIAL ? '자재 마스터 관리' : '안전 관리'}
            >
              <ListItemIcon>
                {managementArea === MANAGEMENT_AREA_MATERIAL ? <InventoryOutlinedIcon /> : <HealthAndSafetyOutlinedIcon />}
              </ListItemIcon>
              {open && <ListItemText primary={managementArea === MANAGEMENT_AREA_MATERIAL ? '자재 마스터 관리' : '안전 관리'} />}
            </ListItemButton>
          </Tooltip>
        )}
      </Drawer>

      <Box
        component="main"
        className={isWorkPage ? 'wooklim-admin-ui erp-interior' : 'wooklim-admin-ui'}
        data-view={workspaceView}
        sx={{
          flexGrow: 1,
          minWidth: 0,
          height: 'var(--wooklim-dashboard-viewport-height, 100vh)',
          display: 'flex',
          flexDirection: 'column',
          bgcolor: '#ffffff',
        }}
      >
        <Toolbar sx={{ minHeight: 'var(--erp-header-height) !important', flexShrink: 0 }} />
        {reviewLink && (
          <div style={{display:'flex',alignItems:'center',gap:12,padding:'5px 16px',background:'#eff5fa',color:'#16334d',fontSize:13}}>
            <strong>회원 삭제 사전 점검</strong>
            {[reviewLink.project, reviewLink.period].filter(Boolean).join(' · ')}
            <Button size="small" variant="outlined" sx={{ml:'auto'}}
              onClick={() => afterEdits(() => handleSidebarViewChange('user-management'))}>회원 관리로 돌아가기</Button>
          </div>
        )}
        {isWorkPage && !['user-management', 'statement-board', 'approval-inbox', 'daily-cumulative-workers', 'report-weekly', 'report-expense-resolution', 'report-approval'].includes(workspaceView) &&
          !(activeProjectName && ['material-unit-price', 'material-takeoff', 'material-order', 'material-input-status', 'payment-claim'].includes(workspaceView)) &&
          !(workspaceView === 'labor-contract' && activeProjectName) &&
          !(['daily', 'daily-monthly-workers'].includes(workspaceView) && activeProjectName && savedDataProject === activeProjectName) && (
          <header className="erp-heading erp-page-heading">
            <h1>{pageTitle}</h1>
            {currentView === 'progress-input' && <div className="pc-action-slot" ref={setProgressActions} />}
            <time dateTime={workAlertTodayKey}>
              <CalendarTodayOutlinedIcon />
              {koreaClock.toLocaleDateString('ko-KR', {
                timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
              })}
            </time>
          </header>
        )}

        <Box
          className={isDashboard ? 'erp-workspace' : isWorkPage ? 'erp-work-content' : undefined}
          sx={{
            px: 2,
            pb: 2,
            pt: 1,
            flexGrow: 1,
            minHeight: 0,
            overflow:
              [
                'weekly-overview',
                'weekly-overview-archive',
              ].includes(
                currentView,
              )
                ? 'auto'
                : 'hidden',
          }}
        >
          {currentView === 'messenger' ? (
            <Messenger
              currentUserId={user?.id || userProfile?.auth_user_id || ''}
            />
          ) : currentView.startsWith('material-') && (!runtimeAccessReady || !canAccessView(currentView, activeProjectName)) ? (
            <Typography sx={{ p: 3, textAlign: 'center', color: 'var(--erp-muted)' }} role="status">
              {runtimeAccessReady ? '이 현장의 자재 조회 권한이 없습니다.' : '자재 조회 권한을 확인하고 있습니다.'}
            </Typography>
          ) : managementArea === MANAGEMENT_AREA_MATERIAL ? (
            <MaterialOrderUpload
              key={'material-master:' + activeProjectName}
              pageMode="master"
              projectName={activeProjectName}
              userProfile={activeUserProfile}
              canManageMaster={Boolean(
                isSuperAdmin ||
                  hasPermission(
                    'material.input.manage',
                    activeProjectName,
                  ) === true
              )}
            />
          ) : managementArea === MANAGEMENT_AREA_SAFETY ? (
            <Paper
              variant="outlined"
              sx={{
                height: '100%',
                minHeight: 320,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 1,
                borderColor: '#cbd5e1',
                bgcolor: '#ffffff',
              }}
            >
              <HealthAndSafetyOutlinedIcon sx={{ fontSize: 34, color: 'var(--erp-muted)' }} />
              <Typography sx={{ fontSize: 15, color: 'var(--erp-ink)', fontWeight: 600 }}>
                안전 관리 메뉴를 준비하고 있습니다.
              </Typography>
            </Paper>
          ) : (
            <>
          {currentView === 'admin-dashboard' &&
            canAccessView('admin-dashboard') && (
            <AdminDashboard
              processOptions={processOptions}
              onOpenProject={handleOpenAdminProject}
              allowedProjectNames={dashboardAllowedProjectNames}
              canEdit={canEditAdminDashboard}
            />
          )}

          {currentView === 'user-management' && isSuperAdmin && (
            <UserManagementWithAccessHistory currentUserId={user?.id || ''}
              reviewId={memberReview?.actor === user?.id ? memberReview?.id : ''}
              onReviewMenu={(view, id, project, link) => afterEdits(() =>
                handleSidebarViewChange(view, { actor: user?.id, id, view, link: { ...link, project } }))}
            />
          )}
          {currentView === 'user-management' && hasSignupReview && (
            <SignupInbox projects={hasAllProjectAccess ? projectOptions : accessibleProjectNames} />
          )}

          {currentView === 'project-management' && isSuperAdmin && (
            <ProjectManagement />
          )}

          {currentView === 'attendance' && activeProjectName &&
            canAccessView('attendance', activeProjectName) && (
              <AttendanceManagement
                key={reviewLink?.code || 'normal'}
                reviewLink={reviewLink}
                projectName={activeProjectName}
                canManage={canManageAttendance && !reviewLink}
                onLogout={onLogout}
              />
            )}

          {currentView === 'organization-chart' && (
            <OrganizationChart
              userRole={userRole}
              currentUserId={user?.id || ''}
            />
          )}

          {currentView === 'feedback' && (
            <FeedbackCenter
              userId={user?.id || userProfile?.auth_user_id || ''}
              userProfile={activeUserProfile}
              dashboardScale={dashboardScale}
            />
          )}

          {currentView === 'business-library' && (
            <BusinessLibrary
              projectName={activeProjectName}
              buildingConfigs={buildingConfigs}
              userId={user?.id || userProfile?.auth_user_id || ''}
              userProfile={activeUserProfile}
            />
          )}

          {currentView === 'guide' && isSuperAdmin && (
            <Guide />
          )}

          {currentView === 'statement-board' && isManagementRole && (
            <StatementBoard key={user?.id} sortProjects={sortProjectNames}
              onSelectProject={name => handleSelectManagementProject(null, name)}
              canAccess={canAccessView} activeProject={activeProjectName}
              dashboardScale={dashboardScale} processOptions={activeProcessOptions}
              laborProps={{
                currentUserId: user?.id || userProfile?.auth_user_id || '',
                currentUserName: activeUserProfile?.manager_name || '',
                buildingConfigs, canManage: canWriteLabor,
                canCloseMonth: canCloseLaborMonth(userRole,activeProjectName,canWriteLabor,runtimeAccess?.permissionOverrides),
                canCreateBuildingSetup: buildingConfigsReady && Boolean(isSuperAdmin || hasPermission('construction.progress.view',activeProjectName) === true),
                onBuildingSetupSaved: (projectName, configs) => {
                  setBuildingConfigSnapshot(current => current?.projectName === projectName ? {projectName,configs} : current);
                  setBuildingSetupVersion(version => version+1);
                },
              }} />
          )}

          {currentView === 'approval-inbox' &&
            canAccessView('approval-inbox') && (
            <ApprovalInbox title={pageTitle} />
          )}

          {currentView === 'weekly-overview' &&
            canAccessView('weekly-overview') && (
              <WeeklyOverview
                key={reviewLink?.recordId || 'normal'}
                readOnly={Boolean(reviewLink)}
                weekStartOverride={reviewLink?.period || ''}
                userProfile={activeUserProfile}
              />
            )}

          {currentView === 'weekly-overview-archive' &&
            canAccessView('weekly-overview-archive') && (
              <WeeklyOverviewArchive
                userProfile={activeUserProfile}
              />
            )}

          {currentView === 'main' && activeProjectName && (
            <MainDashboard
              key={activeProjectName}
              onSetupSaved={() => setBuildingSetupVersion(value => value + 1)}
              headerContainer={mainHeaderContainer}
              projectName={activeProjectName}
              userName={activeUserProfile?.manager_name || ''}
              canViewWeekly={canAccessView('report-weekly', activeProjectName)}
              canViewDaily={canAccessView('daily', activeProjectName)}
              canViewWorkforce={canAccessView('daily-monthly-workers', activeProjectName) || canAccessView('daily-cumulative-workers', activeProjectName)}
              canViewProgress={canAccessView('progress-input', activeProjectName)}
              canViewContract={canAccessView('labor-contract', activeProjectName)}
              canViewProposal={canAccessView('report-approval')}
              canViewApprovals={canAccessView('approval-inbox')}
              userId={user?.id || activeUserProfile?.auth_user_id || ''}
              userPosition={activeUserProfile?.position_title || ''}
              userRole={userRole}
              buildingConfigs={buildingConfigs}
              processOptions={activeProcessOptions}
              setupReady={buildingConfigsReady && projectProcesses.ready}
              setupError={buildingLoadFailed || Boolean(projectProcesses.error)}
              retrySetup={() => {
                if (buildingLoadFailed) {
                  setBuildingConfigSnapshot(null);
                  setBuildingSetupVersion(value => value + 1);
                }
                if (projectProcesses.error) projectProcesses.refresh();
              }}
              viewYear={viewYear}
              viewMonth={viewMonth}
              handlePrevMonth={handlePrevMonth}
              handleNextMonth={handleNextMonth}
              onNavigate={handleSidebarViewChange}
            />
          )}

          {currentView !== 'main' && (
            <DashboardPageHeader key={`${user?.id}:${activeProjectName}:${canAccessView('approval-inbox')}`}
              container={mainHeaderContainer} view={currentView} title={viewTitle(currentView) || ''}
              userId={user?.id || activeUserProfile?.auth_user_id || ''} projectName={activeProjectName}
              canApprove={canAccessView('approval-inbox')} onNavigate={view => afterEdits(() => handleSidebarViewChange(view))} />
          )}

          {needsReportHistory && activeProjectName && savedDataProject !== activeProjectName && (
            <Box role="status" sx={{ p: 2 }}>
              {reportLoadError === activeProjectName ? (
                <>출력일보를 불러오지 못했습니다. <Button size="small" onClick={() => {
                  setReportLoadError('');
                  setReportRetry(n => n + 1);
                }}>다시 조회</Button></>
              ) : '출력일보를 불러오는 중입니다.'}
            </Box>
          )}
          {currentView === 'daily' && activeProjectName && savedDataProject === activeProjectName && (
            <DailyReport
              key={activeProjectName}
              ref={dailyReportRef}
              workerOptions={workerOptions}
              reportDate={reportDate}
              onSelectDate={setReportDate}
              savedData={savedData}
              isClosed={isClosed}
              handlePrevMonth={handlePrevMonth}
              handleNextMonth={handleNextMonth}
              handleGoToMonth={handleGoToMonth}
              onSaveWorkers={saveDailyWorkers}
              handleDownloadExcel={handleDownloadExcel}
              handleDownloadMonthlyExcel={handleDownloadMonthlyExcel}
              handleToggleDeadline={handleToggleDeadline}
              handleSetNoTask={handleSetNoTask}
              todayMidnight={todayMidnight}
              userProfile={activeUserProfile}
              onHistoricalUploadComplete={
                handleHistoricalUploadComplete
              }
            />
          )}

          {currentView === 'daily-monthly-workers' &&
            activeProjectName && savedDataProject === activeProjectName && (
              <MonthlyWorkerStatus
                key={activeProjectName}
                projectName={activeProjectName}
                savedData={savedData}
                viewYear={viewYear}
                viewMonth={viewMonth}
                todayMidnight={todayMidnight}
                handleGoToMonth={handleGoToMonth}
              />
            )}

          {currentView ===
            'daily-cumulative-workers' && (
              <CumulativeWorkerStatus
                key={cumulativeProjectScope}
                todayMidnight={todayMidnight}
                projectScope={
                  cumulativeProjectScope
                }
                userRole={userRole}
              />
            )}

          {currentView === 'progress-input' && activeProjectName && (
            <Box sx={{ display: 'flex', gap: 1, height: '100%', minHeight: 0 }}>
            <Box sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {projectProcesses.inputOptions.length > 0 ? <ProgressInput
              hideProcessSelector
              onBuildingSetupSaved={() => setBuildingSetupVersion(version => version + 1)}
              projectName={activeProjectName || ''}
              selectedCells={selectedCells}
              progressDate={progressDate}
              setProgressDate={setProgressDate}
              handleSaveProgress={handleSaveProgress}
              actionContainer={progressActions}
              setSelectedCells={setSelectedCells}
              selectedStatusAction={selectedStatusAction}
              setSelectedStatusAction={setSelectedStatusAction}
              protectCompleted={
                shouldProtectCompletedProgress
              }
              completedUnits={completedUnits}
              totalUnits={totalUnits}
              progressPercentage={progressPercentage}
              setSelectedProcess={setSelectedProcess}
              selectedProcess={selectedProcess}
              processOptions={projectProcesses.inputOptions}
              buildingConfigs={buildingConfigs}
              unitProgressData={unitProgressData}
              unitProgressProjectName={unitProgressProjectName}
              unitProgressProcess={unitProgressProcess}
              handleGridCellClick={handleGridCellClick}
              handleFloorClick={handleFloorClick}
            /> : <Typography sx={{ p: 2 }}>오른쪽 + 버튼으로 공종을 추가해주세요.</Typography>}
            </Box>
            <ProcessSettingsPanel key={activeProjectName} userId={user?.id}
              catalog={projectProcesses.catalog} selectedProcess={selectedProcess} onSelect={setSelectedProcess}
              onUpdate={projectProcesses.update} ready={projectProcesses.ready} error={projectProcesses.error}
              projectName={activeProjectName} totalUnits={totalUnits} completedUnits={completedUnits} progressRevision={progressRevision}
              currentReady={unitProgressProjectName === activeProjectName && unitProgressProcess === selectedProcess}
              onRefresh={() => {
                projectProcesses.refresh();
                setBuildingSetupVersion(version => version + 1);
              }} />
            </Box>
          )}

          {currentView === 'progress-multi' && activeProjectName && (
            <MultiProcessProgress
              onOpenGrid={openProgressGrid}
              key={activeProjectName}
              projectName={activeProjectName || ''}
              processOptions={activeProcessOptions}
              buildingConfigs={buildingConfigs}
            />
          )}

          {['progress-daily', 'progress-weekly', 'progress-monthly'].includes(currentView) && activeProjectName && (
              <CompletionSummary
                key={currentView + activeProjectName}
                mode={currentView.slice('progress-'.length)}
                projectName={activeProjectName}
                processOptions={activeProcessOptions}
                buildingConfigs={buildingConfigs}
                onOpenGrid={openProgressGrid}
              />
          )}

          {currentView === 'option-insulation-status' &&
            activeProjectName && (
              <OptionManagementOverview
                mode="insulation"
                key={activeProjectName}
                projectName={activeProjectName}
                buildingConfigs={buildingConfigs}
                currentUserId={user?.id || ''}
              />
            )}

          {['option-selection-status', 'option-comparison'].includes(currentView) &&
            activeProjectName && (
              <OptionManagementOverview
                key={activeProjectName}
                mode={currentView === 'option-comparison' ? 'comparison' : 'selection'}
                projectName={activeProjectName}
                buildingConfigs={buildingConfigs}
                currentUserId={user?.id || ''}
                onNavigate={handleSidebarViewChange}
              />
            )}

          {currentView === 'drawing-quantity' && activeProjectName && canAccessView(currentView, activeProjectName) && (
            <DrawingQuantityAnalysis
              projectName={activeProjectName}
              userProfile={activeUserProfile}
            />
          )}

          {currentView === 'material-takeoff' && activeProjectName && (
            <MaterialWallTakeoff
              key={activeProjectName}
              projectName={activeProjectName}
              canManage={isSuperAdmin || hasPermission('material.input.edit', activeProjectName) === true}
            />
          )}
          {currentView ===
            'material-order' &&
            activeProjectName && (
              <MaterialOrderUpload
                key={`material-order:${activeProjectName}`}
                pageMode="order"
                projectName={activeProjectName}
                userProfile={activeUserProfile}
                canManageMaster={Boolean(
                  isSuperAdmin ||
                    hasPermission(
                      'material.input.manage',
                      activeProjectName,
                    ) === true
                )}
              />
            )}

          {currentView ===
            'material-input-status' &&
            activeProjectName && (
              <MaterialInputStatus
                key={activeProjectName}
                projectName={activeProjectName}
              />
            )}

          {currentView ===
            'material-unit-price' &&
            activeProjectName && (
              <UnitPriceAnalysis
                key={activeProjectName}
                projectName={activeProjectName}
                userProfile={activeUserProfile}
                projectOptions={accessibleProjectNames}
                isSuperAdmin={isSuperAdmin}
                canManage={Boolean(
                  isSuperAdmin ||
                    hasPermission(
                      'material.input.manage',
                      activeProjectName,
                    ) === true
                )}
                canManageTechnicalImages={Boolean(
                  isSuperAdmin ||
                    hasPermission(
                      'material.unit_price.tech_image.manage',
                      activeProjectName,
                    ) === true
                )}
              />
            )}

          {currentView === 'labor-statement-settings' && activeProjectName &&
            canAccessView('labor-statement-settings', activeProjectName) && (
              <LaborStatementSettings
                currentUserId={user?.id || userProfile?.auth_user_id || ''}
                currentUserName={activeUserProfile?.manager_name || ''}
                buildingConfigs={buildingConfigs}
                key={activeProjectName + ':' + user?.id + ':' + (reviewLink?.code || 'normal')}
                projectName={activeProjectName}
                launchRequest={laborSheetLaunch?.projectName === activeProjectName ? laborSheetLaunch : null}
                canCreateBuildingSetup={buildingConfigsReady && Boolean(isSuperAdmin || hasPermission('construction.progress.view', activeProjectName) === true)}
                onBuildingSetupSaved={(projectName, configs) => {
                  setBuildingConfigSnapshot(current => current?.projectName === projectName ? { projectName, configs } : current);
                  setBuildingSetupVersion(version => version + 1);
                }}
                canManage={canWriteLabor && !reviewLink}
                canCloseMonth={!reviewLink && canCloseLaborMonth(userRole, activeProjectName, canWriteLabor, runtimeAccess?.permissionOverrides)}
              />
            )}

          {currentView ===
            'labor-contract' &&
            activeProjectName && (
              <LaborContractManagement
                key={activeProjectName}
                projectName={activeProjectName}
              />
            )}

          {currentView ===
            'payment-claim' &&
            activeProjectName && (
              <ProgressClaimManagement
                key={activeProjectName}
                projectName={activeProjectName}
                dashboardScale={dashboardScale}
                userProfile={activeUserProfile}
                processOptions={activeProcessOptions}
              />
            )}

          {currentView ===
            'payment-contract-mapping' &&
            !isDashboardViewPaused(currentView) &&
            activeProjectName && (
              <ContractItemProcessMapping
                projectName={activeProjectName}
                userProfile={activeUserProfile}
                processOptions={activeProcessOptions}
              />
            )}

          {currentView === 'report-weekly' && activeProjectName && (
            <WeeklyReport
              key={activeProjectName + ':' + (reviewLink?.recordId || 'normal')}
              reviewLink={reviewLink}
              processOptions={activeProcessOptions}
              userProfile={activeUserProfile}
              buildingConfigs={buildingConfigs}
            />
          )}

          {currentView === 'report-expense-resolution' && activeProjectName && (
            <ExpenseResolution key={activeProjectName} userProfile={activeUserProfile} currentUserId={user?.id} />
          )}

          {currentView === 'report-approval' && activeProjectName && (
            <ProposalReport key={activeProjectName} userProfile={activeUserProfile} />
          )}

          {currentView === 'report-outsourcing-approval' && activeProjectName && (
            <ReportPlaceholder title="외주 품의 보고" />
          )}

          {currentView === 'report-accident' && activeProjectName && (
            <ReportPlaceholder title="사고 경위 보고" />
          )}

          {!PROJECT_FREE_VIEWS.includes(
              currentView,
            ) &&
            !activeProjectName && (
              <Paper
                variant="outlined"
                sx={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 1,
                  borderColor: '#cbd5e1',
                  bgcolor: '#ffffff',
                }}
              >
                <Typography
                  fontWeight={900}
                  color="#334155"
                >
                  상단 현장목록에서 현장을 선택해주세요.
                </Typography>
                <Typography
                  sx={{
                    color: '#64748b',
                    fontSize: '0.76rem',
                  }}
                >
                  현장 선택 후 현재 메뉴가 바로 표시됩니다.
                </Typography>
              </Paper>
            )}
            </>
          )}
        </Box>
      </Box>
      </StaffAlertsProvider>
    </Box>
    </ProcessLabelsContext.Provider>
    </DraftNavigation.Provider>
    </DashboardToastContext.Provider>
  );
}
