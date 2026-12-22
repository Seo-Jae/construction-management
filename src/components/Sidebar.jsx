// v52.48.5.44.120 자재발주작성 1차 메뉴 활성화
// v52.48.5.44.119 Dashboard 차단계정 Main 최상단
// v52.48.5.44.118 좌측메뉴 목록 폭 고정
// v52.48.5.44.89 업무자료실 대메뉴
// v52.48.5.44.47 가이드 설정 최고관리자 전용
// v52.48.5.44.30 세대 물량 관리 독립 대메뉴 분리
// v52.48.5.44.29 옵션관리 세대 물량 관리 메뉴 추가
// v52.48.5.44.12 옵션관리 메뉴 추가
import { useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Collapse,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Tooltip,
} from '@mui/material';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import BusinessCenterOutlinedIcon from '@mui/icons-material/BusinessCenterOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import AssignmentIcon from '@mui/icons-material/AssignmentOutlined';
import AssessmentIcon from '@mui/icons-material/AssessmentOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import DomainAddOutlinedIcon from '@mui/icons-material/DomainAddOutlined';
import AccessTimeOutlinedIcon from '@mui/icons-material/AccessTimeOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import FeedbackOutlinedIcon from '@mui/icons-material/FeedbackOutlined';
import FolderCopyOutlinedIcon from '@mui/icons-material/FolderCopyOutlined';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { fetchPendingApprovalSummary } from '../utils/approvalQueries.js';
import { supabase } from '../supabaseClient';
import SidebarMyMenu from './SidebarMyMenu.jsx';
import useSidebarFolder from '../hooks/useSidebarFolder.js';

const INACTIVE_MENU_STATUS = '준비중';

const dailyMenus = [
  { value: 'daily', label: '출력 일보 작성' },
  {
    value: 'daily-monthly-workers',
    label: '금월 투입 현황',
  },
  {
    value: 'daily-cumulative-workers',
    label: '누계 투입 조회',
  },
  { value: 'labor-contract', label: '근로계약서 작성' },
];

const weeklyOverviewMenus = [
  {
    value: 'weekly-overview',
    label: '주간 업무 작성',
  },
  {
    value: 'weekly-overview-archive',
    label: '주간 업무 보관',
  },
];

const progressMenus = [
  { value: 'progress-input', label: '공종별 현황 입력' },
  { value: 'progress-multi', label: '다중 공종 진척 현황' },
  { value: 'progress-daily', label: '일별 완료 집계' },
  { value: 'progress-weekly', label: '주별 완료 집계' },
  { value: 'progress-monthly', label: '월별 완료 집계' },
];

const optionMenus = [
  { value: 'option-insulation-status', label: '옵션현황(단열)' },
  { value: 'option-selection-status', label: '옵션현황(선택)' },
  { value: 'option-comparison', label: '옵션별 비교' },
];

const materialMenus = [
  {
    value: 'material-unit-price',
    label: '일위대가 작성',
  },
  {
    value: 'material-order',
    label: '자재 발주 작성',
  },
  {
    value: 'material-input-status',
    label: '자재 투입 현황',
  },
];

const laborMenus = [{ value: 'labor-statement-settings', label: '계약·실행내역' }];

const paymentMenus = [
  {
    value: 'payment-claim',
    label: '기성 내역서 작성',
  },
  {
    value: 'payment-contract-mapping',
    label: '계약 품목 공정 연결',
  },
  {
    value: 'payment-sales-status',
    label: '매입·매출 현황',
    disabled: true,
    statusLabel: INACTIVE_MENU_STATUS,
  },
];

const reportMenus = [
  {
    value: 'report-weekly',
    label: '주간 업무 보고',
  },
  {
    value: 'report-expense-resolution',
    label: '지출결의서 작성',
  },
  {
    value: 'report-approval',
    label: '품의 보고',
  },
  {
    value: 'report-outsourcing-approval',
    label: '외주 품의 보고',
    disabled: true,
    statusLabel: INACTIVE_MENU_STATUS,
  },
  {
    value: 'report-accident',
    label: '사고 경위 보고',
    disabled: true,
    statusLabel: INACTIVE_MENU_STATUS,
  },
];

const shortcutMenus = [
  { value: 'main', label: 'Main' },
  { value: 'admin-dashboard', label: 'Dashboard' },
  { value: 'project-management', label: '현장 관리', adminOnly: true },
  { value: 'user-management', label: '회원 관리', adminOnly: true },
  { value: 'attendance', label: '근태관리' },
  { value: 'approval-inbox', label: '결재함' },
  { value: 'organization-chart', label: '조직도' },
  { value: 'drawing-quantity', label: '타입별 도면 분석', group: '공무 관리' },
  { value: 'business-library', label: '업무자료실' },
  { value: 'feedback', label: '건의·오류 제보' },
  { value: 'guide', label: '가이드 설정', adminOnly: true },
  ...[
    [dailyMenus, '공사 관리 · 공사 일보 관리'],
    [progressMenus, '공사 관리 · 공정 진척 관리'],
    [optionMenus, '공사 관리 · 옵션 관리'],
    [weeklyOverviewMenus, '주간 업무 총괄'],
    [materialMenus, '자재 관리'],
    [laborMenus, '공무 관리 · 노임 관리'],
    [paymentMenus, '공무 관리 · 기성 관리'],
    [reportMenus, '업무 보고 관리'],
  ].flatMap(([items, group]) => items.map((item) => ({ ...item, group }))),
];
const topMenuSx = { px: 1.25 };
const constructionSectionSx = { pl: '44px' };

function SubMenuList({ items, currentView, onViewChange, canView, indented = false }) {
  const visibleItems = items.filter((item) => (
    typeof canView !== 'function' || canView(item.value)
  ));

  if (visibleItems.length === 0) return null;

  return (
    <Box
      sx={{
        ml: indented ? 5.5 : 2.25,
        mr: 0.25,
        pl: 0.7,
        py: 0.5,
        borderLeft: '1px solid #d5dde1',
      }}
    >
      {visibleItems.map((item) => {
        const selected = currentView === item.value;

        return (
          <ListItemButton
            key={item.value}
            selected={
              selected &&
              !item.disabled
            }
            disabled={
              Boolean(
                item.disabled,
              )
            }
            onClick={() => {
              if (
                item.disabled
              ) {
                return;
              }

              onViewChange(
                item.value,
              );
            }}
            sx={{
              pl: 1.35, pr: 0.75,
            }}
          >
            <ListItemText
              primary={
                item.label
              }
            />

            {item.statusLabel && (
              <Box
                component="span"
                sx={{
                  ml: 0.5,
                  px: 0.55,
                  py: 0.05,
                  borderRadius:
                    10,
                  bgcolor:
                    '#f1f5f9',
                  color:
                    '#000000',
                  fontSize:
                    '0.58rem',
                  fontWeight:
                    800,
                  lineHeight:
                    1.4,
                  whiteSpace:
                    'nowrap',
                }}
              >
                {
                  item.statusLabel
                }
              </Box>
            )}
          </ListItemButton>
        );
      })}
    </Box>
  );
}

export default function Sidebar({
  currentView,
  onViewChange,
  drawerOpen = true,
  onExpandDrawer,
  userRole = '담당자',
  userId = '',
  canView,
}) {
  const isSuperAdmin = userRole === '최고관리자';
  const canAccessView = (view) => (
    typeof canView !== 'function' || canView(view)
  );
  const hasDashboardAccess = canAccessView('admin-dashboard');
  const hasApprovalAccess = canAccessView('approval-inbox');
  const hasDailyMenu = dailyMenus.some((item) => canAccessView(item.value));
  const hasWeeklyOverviewMenu = weeklyOverviewMenus.some((item) => canAccessView(item.value));
  const hasProgressMenu = progressMenus.some((item) => canAccessView(item.value));
  const hasOptionMenu = optionMenus.some((item) => canAccessView(item.value));
  const hasMaterialMenu = materialMenus.some((item) => canAccessView(item.value));
  const hasLaborMenu = laborMenus.some((item) => canAccessView(item.value));
  const hasPaymentMenu = paymentMenus.some((item) => canAccessView(item.value));
  const hasReportMenu = reportMenus.some((item) => canAccessView(item.value));
  const isDailyView = [
    'daily',
    'daily-monthly-workers',
    'daily-cumulative-workers',
    'labor-contract',
  ].includes(currentView);
  const isWeeklyOverviewView = [
    'weekly-overview',
    'weekly-overview-archive',
  ].includes(currentView);

  const isProgressView =
    currentView?.startsWith(
      'progress-',
    );

  const isOptionView =
    currentView?.startsWith(
      'option-',
    );

  const isMaterialView =
    currentView?.startsWith(
      'material-',
    );

  const isLaborView = currentView !== 'labor-contract' &&
    currentView?.startsWith(
      'labor-',
    );

  const isPaymentView =
    currentView?.startsWith(
      'payment-',
    );

  const isReportView =
    currentView?.startsWith(
      'report-',
    );

  const isOfficeView = isPaymentView || isLaborView || currentView === 'drawing-quantity';
  const hasOfficeMenu = hasPaymentMenu || hasLaborMenu || canAccessView('drawing-quantity');
  const [favoritesContainer, setFavoritesContainer] = useState(null);
  const [dailyOpen, setDailyOpen] = useSidebarFolder(userId, 'daily');
  const [constructionOpen, setConstructionOpen] = useSidebarFolder(userId, 'construction');
  const [weeklyOverviewOpen, setWeeklyOverviewOpen] = useSidebarFolder(userId, 'weeklyOverview');
  const [progressOpen, setProgressOpen] = useSidebarFolder(userId, 'progress');
  const [optionOpen, setOptionOpen] = useSidebarFolder(userId, 'option');
  const [materialOpen, setMaterialOpen] = useSidebarFolder(userId, 'material');
  const [laborOpen, setLaborOpen] = useSidebarFolder(userId, 'labor');
  const [paymentOpen, setPaymentOpen] = useSidebarFolder(userId, 'payment');
  const [reportOpen, setReportOpen] = useSidebarFolder(userId, 'report');
  const [officeOpen, setOfficeOpen] = useSidebarFolder(userId, 'office');
  const toggleFolder = (setExpanded) => {
    if (!drawerOpen) {
      onExpandDrawer?.();
      setExpanded(true);
    } else {
      setExpanded((previous) => !previous);
    }
  };

  const [approvalPendingCount, setApprovalPendingCount] =
    useState(0);
  const [registrationPendingCount, setRegistrationPendingCount] =
    useState(0);

  useEffect(() => {
    let active = true;
    let inFlight = false;

    if (!hasApprovalAccess) return undefined;

    const loadApprovalCount = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const result =
          await fetchPendingApprovalSummary();

        if (active) {
          setApprovalPendingCount(
            result.counts.total,
          );
        }
      } catch (error) {
        console.error(
          '사이드 결재 대기 건수 조회 오류:',
          error,
        );

        if (active) {
          setApprovalPendingCount(0);
        }
      } finally {
        inFlight = false;
      }
    };

    loadApprovalCount();

    const timer = window.setInterval(
      loadApprovalCount,
      20 * 1000,
    );

    const handleFocus = () => {
      loadApprovalCount();
    };

    const handleApprovalChanged = () => {
      loadApprovalCount();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener(
      'approval-workflow-changed',
      handleApprovalChanged,
    );

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener(
        'approval-workflow-changed',
        handleApprovalChanged,
      );
    };
  }, [userId, hasApprovalAccess]);

  useEffect(() => {
    if (!isSuperAdmin) {
      setRegistrationPendingCount(0);
      return undefined;
    }

    let active = true;

    const loadRegistrationCount = async () => {
      try {
        const { data, error } = await supabase.rpc(
          'admin_get_pending_user_count',
        );

        if (error) throw error;

        if (active) {
          setRegistrationPendingCount(Number(data || 0));
        }
      } catch (error) {
        console.error('회원 승인대기 건수 조회 오류:', error);

        if (active) {
          setRegistrationPendingCount(0);
        }
      }
    };

    loadRegistrationCount();

    const timer = window.setInterval(
      loadRegistrationCount,
      20 * 1000,
    );

    window.addEventListener('focus', loadRegistrationCount);
    window.addEventListener(
      'user-account-changed',
      loadRegistrationCount,
    );

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', loadRegistrationCount);
      window.removeEventListener(
        'user-account-changed',
        loadRegistrationCount,
      );
    };
  }, [isSuperAdmin]);

  const handleViewChange = (view) => {
    if (typeof onViewChange === 'function') onViewChange(view);
  };

  return (
    <List
      component="nav"
      aria-label="업무 메뉴"
      sx={{
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        px: 0,
        py: 1.5,
      }}
    >
      <SidebarMyMenu
        key={userId}
        userId={userId}
        favoritesContainer={favoritesContainer}
        drawerOpen={drawerOpen}
        currentView={currentView}
        onNavigate={handleViewChange}
        menus={shortcutMenus.filter((menu) => !menu.disabled && (!menu.adminOnly || isSuperAdmin) && canAccessView(menu.value))
          .map((menu) => menu.value === 'feedback' && isSuperAdmin ? { ...menu, label: '건의·오류 관리' } : menu)}
      />
      {!hasDashboardAccess && canAccessView('main') && (
        <Tooltip
          title={drawerOpen ? '' : 'Main'}
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'main'}
            onClick={() => handleViewChange('main')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <HomeOutlinedIcon fontSize="small" />
            </ListItemIcon>

            <ListItemText
              primary="Main"
              sx={{ opacity: drawerOpen ? 1 : 0 }}
            />
          </ListItemButton>
        </Tooltip>
      )}

      {hasDashboardAccess && (
        <Tooltip
          title={drawerOpen ? '' : 'Dashboard'}
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'admin-dashboard'}
            onClick={() => handleViewChange('admin-dashboard')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <DashboardOutlinedIcon fontSize="small" />
            </ListItemIcon>

            <ListItemText
              primary="Dashboard"
              sx={{ opacity: drawerOpen ? 1 : 0 }}
            />
          </ListItemButton>
        </Tooltip>
      )}

      {isSuperAdmin && (
        <Tooltip
          title={drawerOpen ? '' : '현장 관리'}
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'project-management'}
            onClick={() => handleViewChange('project-management')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <DomainAddOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary="현장 관리"
            />
          </ListItemButton>
        </Tooltip>
      )}

      {isSuperAdmin && (
        <Tooltip
          title={
            drawerOpen
              ? ''
              : `회원 관리${
                  registrationPendingCount > 0
                    ? ` (${registrationPendingCount})`
                    : ''
                }`
          }
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'user-management'}
            onClick={() => handleViewChange('user-management')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <Badge
                badgeContent={registrationPendingCount}
                color="error"
                max={99}
                invisible={registrationPendingCount === 0}
                sx={{
                  '& .MuiBadge-badge': {
                    minWidth: 16,
                    height: 16,
                    px: 0.35,
                    fontSize: '0.58rem',
                    fontWeight: 900,
                  },
                }}
              >
                <ManageAccountsOutlinedIcon fontSize="small" />
              </Badge>
            </ListItemIcon>

            <ListItemText
              primary="회원 관리"
              sx={{ opacity: drawerOpen ? 1 : 0 }}
            />
          </ListItemButton>
        </Tooltip>
      )}

      {canAccessView('attendance') && (
        <Tooltip
          title={drawerOpen ? '' : '근태관리'}
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'attendance'}
            onClick={() => handleViewChange('attendance')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <AccessTimeOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary="근태관리"
              sx={{ opacity: drawerOpen ? 1 : 0 }}
            />
          </ListItemButton>
        </Tooltip>
      )}

      {canAccessView('approval-inbox') && (
      <Tooltip
        title={
          drawerOpen
            ? ''
            : `결재함${
                approvalPendingCount > 0
                  ? ` (${approvalPendingCount})`
                  : ''
              }`
        }
        placement="right"
        arrow
      >
        <ListItemButton
          selected={currentView === 'approval-inbox'}
          onClick={() =>
            handleViewChange('approval-inbox')
          }
          sx={topMenuSx}
        >
          <ListItemIcon
            sx={{
              minWidth: 34,
              color: 'inherit',
              justifyContent: 'center',
            }}
          >
            <Badge
              badgeContent={approvalPendingCount}
              color="error"
              max={99}
              invisible={drawerOpen || approvalPendingCount === 0}
              sx={{
                '& .MuiBadge-badge': {
                  minWidth: 16,
                  height: 16,
                  px: 0.35,
                  fontSize: '0.58rem',
                  fontWeight: 900,
                },
              }}
            >
              <FactCheckOutlinedIcon fontSize="small" />
            </Badge>
          </ListItemIcon>

          <ListItemText
            primary="결재함"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />

          {drawerOpen && approvalPendingCount > 0 && (
            <Box className="erp-count">
              {approvalPendingCount > 99
                ? '99+'
                : approvalPendingCount}
            </Box>
          )}
        </ListItemButton>
      </Tooltip>
      )}


      {hasWeeklyOverviewMenu && (
        <>
          <Tooltip
            title={
              drawerOpen
                ? ''
                : '주간 업무 총괄'
            }
            placement="right"
            arrow
          >
            <ListItemButton
              selected={
                isWeeklyOverviewView
              }
              onClick={() => toggleFolder(setWeeklyOverviewOpen)}
              sx={topMenuSx}
            >
              <ListItemIcon
                sx={{
                  minWidth: 34,
                  color: 'inherit',
                  justifyContent:
                    'center',
                }}
              >
                <AssessmentIcon fontSize="small" />
              </ListItemIcon>

              <ListItemText
                primary="주간 업무 총괄"
                sx={{ opacity: drawerOpen ? 1 : 0 }}
              />

              {drawerOpen &&
                (weeklyOverviewOpen ? (
                  <ExpandLessIcon fontSize="small" />
                ) : (
                  <ExpandMoreIcon fontSize="small" />
                ))}
            </ListItemButton>
          </Tooltip>

          <Collapse
            in={
              drawerOpen &&
              weeklyOverviewOpen
            }
            timeout={0}
            unmountOnExit
          >
            <SubMenuList
              items={
                weeklyOverviewMenus
              }
              currentView={
                currentView
              }
              onViewChange={
                handleViewChange
              }
              canView={canAccessView}
            />
          </Collapse>
        </>
      )}

      {hasDashboardAccess && canAccessView('main') && (
      <Tooltip
        title={drawerOpen ? '' : 'Main'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={currentView === 'main'}
          onClick={() => handleViewChange('main')}
          sx={topMenuSx}
        >
          <ListItemIcon
            sx={{
              minWidth: 34,
              color: 'inherit',
              justifyContent: 'center',
            }}
          >
            <HomeOutlinedIcon fontSize="small" />
          </ListItemIcon>

          <ListItemText
            primary="Main"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />
        </ListItemButton>
      </Tooltip>
      )}


      {canAccessView('organization-chart') && (
      <Tooltip
        title={drawerOpen ? '' : '조직도'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={currentView === 'organization-chart'}
          onClick={() => handleViewChange('organization-chart')}
          sx={topMenuSx}
        >
          <ListItemIcon
            sx={{
              minWidth: 34,
              color: 'inherit',
              justifyContent: 'center',
            }}
          >
            <AccountTreeOutlinedIcon fontSize="small" />
          </ListItemIcon>

          <ListItemText
            primary="조직도"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />
        </ListItemButton>
      </Tooltip>
      )}


      {drawerOpen && (hasDailyMenu || hasProgressMenu || hasOptionMenu || hasMaterialMenu || hasOfficeMenu) &&
        <div className="erp-nav-group">현장 업무</div>}
      {(hasDailyMenu || hasProgressMenu || hasOptionMenu) && <>
        <Tooltip title={drawerOpen ? '' : '공사 관리'} placement="right" arrow>
        <ListItemButton
          onClick={() => toggleFolder(setConstructionOpen)}
          aria-label="공사 관리" aria-expanded={drawerOpen && constructionOpen} aria-controls="construction-menu-sections"
          selected={isDailyView || isProgressView || isOptionView} sx={topMenuSx}>
          <ListItemIcon sx={{ minWidth: 34, color: 'inherit', justifyContent: 'center' }}><AssignmentIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="공사 관리" sx={{ opacity: drawerOpen ? 1 : 0 }} />
          {drawerOpen && (constructionOpen ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />)}
        </ListItemButton>
        </Tooltip>
        <Collapse in={drawerOpen && constructionOpen} timeout={0} unmountOnExit>
          <Box id="construction-menu-sections" sx={{ position: 'relative', pb: 0.5, mb: 0.5, '&::after': { content: '""', position: 'absolute', left: 26, top: 0, bottom: 4, borderLeft: '1px solid #d5dde1', pointerEvents: 'none' }, '& > .MuiCollapse-root': { mb: 0.5 } }}>
      {hasDailyMenu && (
        <>
      <Tooltip
        title={drawerOpen ? '' : '공사 일보 관리'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={isDailyView}
          onClick={() =>
            setDailyOpen((previous) => !previous)
          }
          sx={constructionSectionSx}
          aria-expanded={drawerOpen && dailyOpen}
        >
          <ListItemText
            primary="공사 일보 관리"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />

          {drawerOpen &&
            (dailyOpen ? (
              <ExpandLessIcon fontSize="small" />
            ) : (
              <ExpandMoreIcon fontSize="small" />
            ))}
        </ListItemButton>
      </Tooltip>

      <Collapse
        in={drawerOpen && dailyOpen}
        timeout={0}
        unmountOnExit
      >
        <SubMenuList
          items={dailyMenus}
          indented
          currentView={currentView}
          onViewChange={handleViewChange}
          canView={canAccessView}
        />
      </Collapse>        </>
      )}


      {hasProgressMenu && (
        <>
      <Tooltip
        title={drawerOpen ? '' : '공정 진척 관리'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={isProgressView}
          onClick={() => setProgressOpen((previous) => !previous)}
          sx={constructionSectionSx}
          aria-expanded={drawerOpen && progressOpen}
        >
          <ListItemText
            primary="공정 진척 관리"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />

          {drawerOpen &&
            (progressOpen ? (
              <ExpandLessIcon fontSize="small" />
            ) : (
              <ExpandMoreIcon fontSize="small" />
            ))}
        </ListItemButton>
      </Tooltip>

      <Collapse in={drawerOpen && progressOpen} timeout={0} unmountOnExit>
        <SubMenuList
          items={progressMenus}
          indented
          currentView={currentView}
          onViewChange={handleViewChange}
          canView={canAccessView}
        />
      </Collapse>        </>
      )}


      {hasOptionMenu && (
        <>
      <Tooltip
        title={drawerOpen ? '' : '옵션 관리'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={isOptionView}
          onClick={() => setOptionOpen((previous) => !previous)}
          sx={constructionSectionSx}
          aria-expanded={drawerOpen && optionOpen}
        >
          <ListItemText
            primary="옵션 관리"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />

          {drawerOpen &&
            (optionOpen ? (
              <ExpandLessIcon fontSize="small" />
            ) : (
              <ExpandMoreIcon fontSize="small" />
            ))}
        </ListItemButton>
      </Tooltip>

      <Collapse in={drawerOpen && optionOpen} timeout={0} unmountOnExit>
        <SubMenuList
          items={optionMenus}
          indented
          currentView={currentView}
          onViewChange={handleViewChange}
          canView={canAccessView}
        />
      </Collapse>        </>
      )}


          </Box>
        </Collapse>
      </>}

      {hasMaterialMenu && (
        <>
      <Tooltip
        title={
          drawerOpen
            ? ''
            : '자재 관리'
        }
        placement="right"
        arrow
      >
        <ListItemButton
          selected={
            isMaterialView
          }
          onClick={() => toggleFolder(setMaterialOpen)}
          sx={topMenuSx}
        >
          <ListItemIcon
            sx={{
              minWidth: 34,
              color: 'inherit',
              justifyContent:
                'center',
            }}
          >
            <Inventory2OutlinedIcon fontSize="small" />
          </ListItemIcon>

          <ListItemText
            primary="자재 관리"
            sx={{
              opacity:
                drawerOpen
                  ? 1
                  : 0,
            }}
          />

          {drawerOpen &&
            (materialOpen ? (
              <ExpandLessIcon fontSize="small" />
            ) : (
              <ExpandMoreIcon fontSize="small" />
            ))}
        </ListItemButton>
      </Tooltip>

      <Collapse
        in={
          drawerOpen &&
          materialOpen
        }
        timeout={0}
        unmountOnExit
      >
        <SubMenuList
          items={
            materialMenus
          }
          currentView={
            currentView
          }
          onViewChange={
            handleViewChange
          }
          canView={canAccessView}
        />
      </Collapse>        </>
      )}


      {hasReportMenu && (
        <>
      <Tooltip
        title={drawerOpen ? '' : '업무 보고 관리'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={isReportView}
          onClick={() => toggleFolder(setReportOpen)}
          sx={topMenuSx}
        >
          <ListItemIcon
            sx={{ minWidth: 34, color: 'inherit', justifyContent: 'center' }}
          >
            <AssessmentIcon fontSize="small" />
          </ListItemIcon>

          <ListItemText
            primary="업무 보고 관리"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />

          {drawerOpen &&
            (reportOpen ? (
              <ExpandLessIcon fontSize="small" />
            ) : (
              <ExpandMoreIcon fontSize="small" />
            ))}
        </ListItemButton>
      </Tooltip>

      <Collapse in={drawerOpen && reportOpen} timeout={0} unmountOnExit>
        <SubMenuList
          items={reportMenus}
          currentView={currentView}
          onViewChange={handleViewChange}
          canView={canAccessView}
        />
      </Collapse>        </>
      )}

      {hasOfficeMenu && <>
        <Tooltip title={drawerOpen ? '' : '공무 관리'} placement="right" arrow>
          <ListItemButton onClick={() => toggleFolder(setOfficeOpen)} aria-label="공무 관리" aria-expanded={drawerOpen && officeOpen} aria-controls="office-menu-sections"
            selected={isOfficeView} sx={topMenuSx}>
            <ListItemIcon sx={{ minWidth: 34, color: 'inherit', justifyContent: 'center' }}><BusinessCenterOutlinedIcon fontSize="small" /></ListItemIcon>
            <ListItemText primary="공무 관리" sx={{ opacity: drawerOpen ? 1 : 0 }} />
            {drawerOpen && (officeOpen ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />)}
          </ListItemButton>
        </Tooltip>
        <Collapse in={drawerOpen && officeOpen} timeout={0} unmountOnExit>
          <Box id="office-menu-sections" sx={{ position: 'relative', '&::after': { content: '""', position: 'absolute', left: 26, top: 0, bottom: 4, borderLeft: '1px solid #d5dde1', pointerEvents: 'none' } }}>
      {hasPaymentMenu && (
        <>
      <Tooltip
        title={drawerOpen ? '' : '기성 관리'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={isPaymentView}
          onClick={() =>
            setPaymentOpen(
              (previous) => !previous,
            )
          }
          sx={constructionSectionSx}
        >

          <ListItemText
            primary="기성 관리"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />

          {drawerOpen &&
            (paymentOpen ? (
              <ExpandLessIcon fontSize="small" />
            ) : (
              <ExpandMoreIcon fontSize="small" />
            ))}
        </ListItemButton>
      </Tooltip>

      <Collapse
        in={drawerOpen && paymentOpen}
        timeout={0}
        unmountOnExit
      >
        <SubMenuList
          indented
          items={paymentMenus}
          currentView={currentView}
          onViewChange={handleViewChange}
          canView={canAccessView}
        />
      </Collapse>        </>
      )}


      {hasLaborMenu && (
        <>
      <Tooltip
        title={drawerOpen ? '' : '노임 관리'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={isLaborView}
          onClick={() =>
            setLaborOpen(
              (previous) => !previous,
            )
          }
          sx={constructionSectionSx}
        >

          <ListItemText
            primary="노임 관리"
            sx={{
              opacity: drawerOpen ? 1 : 0,
            }}
          />

          {drawerOpen &&
            (laborOpen ? (
              <ExpandLessIcon fontSize="small" />
            ) : (
              <ExpandMoreIcon fontSize="small" />
            ))}
        </ListItemButton>
      </Tooltip>

      <Collapse
        in={drawerOpen && laborOpen}
        timeout={0}
        unmountOnExit
      >
        <SubMenuList
          indented
          items={laborMenus}
          currentView={currentView}
          onViewChange={handleViewChange}
          canView={canAccessView}
        />
      </Collapse>        </>
      )}




      {canAccessView('drawing-quantity') && (
      <Tooltip
        title={drawerOpen ? '' : '타입별 도면 분석'}
        placement="right"
        arrow
      >
        <ListItemButton
          selected={currentView === 'drawing-quantity'}
          onClick={() => handleViewChange('drawing-quantity')}
          sx={constructionSectionSx}
        >

          <ListItemText
            primary="타입별 도면 분석"
            sx={{ opacity: drawerOpen ? 1 : 0 }}
          />
        </ListItemButton>
      </Tooltip>
      )}



          </Box>
        </Collapse>
      </>}
      {drawerOpen && (canAccessView('business-library') || canAccessView('feedback') || isSuperAdmin) &&
        <div className="erp-nav-group">업무 지원</div>}
      {canAccessView('business-library') && (
        <Tooltip
          title={drawerOpen ? '' : '업무자료실'}
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'business-library'}
            onClick={() => handleViewChange('business-library')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <FolderCopyOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary="업무자료실"
              sx={{ opacity: drawerOpen ? 1 : 0 }}
            />
          </ListItemButton>
        </Tooltip>
      )}

      {canAccessView('feedback') && (
        <Tooltip
          title={
            drawerOpen
              ? ''
              : isSuperAdmin
                ? '건의·오류 관리'
                : '건의·오류 제보'
          }
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'feedback'}
            onClick={() => handleViewChange('feedback')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <FeedbackOutlinedIcon fontSize="small" />
            </ListItemIcon>

            <ListItemText
              primary={
                isSuperAdmin
                  ? '건의·오류 관리'
                  : '건의·오류 제보'
              }
              sx={{
                opacity:
                  drawerOpen
                    ? 1
                    : 0,
              }}
            />
          </ListItemButton>
        </Tooltip>
      )}

      {isSuperAdmin && (
        <Tooltip
          title={drawerOpen ? '' : '가이드 설정'}
          placement="right"
          arrow
        >
          <ListItemButton
            selected={currentView === 'guide'}
            onClick={() => handleViewChange('guide')}
            sx={topMenuSx}
          >
            <ListItemIcon
              sx={{
                minWidth: 34,
                color: 'inherit',
                justifyContent: 'center',
              }}
            >
              <MenuBookOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary="가이드 설정"
              sx={{ opacity: drawerOpen ? 1 : 0 }}
            />
          </ListItemButton>
        </Tooltip>
      )}

      <Box ref={setFavoritesContainer} />
    </List>
  );
}
