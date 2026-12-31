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
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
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
import MobileAlertSettings from './MobileAlertSettings.jsx';
import useSidebarFolder from '../hooks/useSidebarFolder.js';

import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import { menuByKey, publishedNavigation, shortcutItems } from '../utils/menuPublication.js';

const icons = {
  'project-management':DomainAddOutlinedIcon, 'user-management':ManageAccountsOutlinedIcon,
  attendance:AccessTimeOutlinedIcon, 'statement-board':TableChartOutlinedIcon, 'approval-inbox':FactCheckOutlinedIcon,
  'group-weeklyOverview':AssessmentIcon, 'organization-chart':AccountTreeOutlinedIcon,
  'group-construction':AssignmentIcon, 'group-material':Inventory2OutlinedIcon, 'group-report':AssessmentIcon,
  'group-office':BusinessCenterOutlinedIcon, 'business-library':FolderCopyOutlinedIcon, feedback:FeedbackOutlinedIcon,
  guide:MenuBookOutlinedIcon, 'menu-management':TuneOutlinedIcon,
};

function NavButton({ item, ui, level, expanded, onClick }) {
  const {drawerOpen, currentView, counts, preview} = ui;
  const Icon = item.primary ? DashboardOutlinedIcon : icons[item.key] || HomeOutlinedIcon;
  const count = !item.disabled && counts?.[item.key] || 0;
  const approval = item.key === 'approval-inbox';
  const selected = !item.disabled && (item.key === currentView ||
    menuByKey[currentView]?.parents.some(p => p.key === item.key));
  const title = [item.label, item.statusLabel, count ? count+'건' : ''].filter(Boolean).join(' · ');
  return <Tooltip title={drawerOpen ? '' : title} placement="right" arrow>
    <ListItemButton disabled={item.disabled} selected={Boolean(selected)} aria-expanded={expanded}
      aria-label={item.children ? title : undefined} aria-current={item.key === currentView ? 'page' : undefined}
      component={preview && !item.children ? 'div' : undefined}
      onClick={item.disabled ? undefined : onClick}
      sx={level === 0 ? {px:1.25} : level === 1 && (item.children || item.key === 'drawing-quantity')
        ? {pl:'44px'} : {pl:1.35,pr:0.75}}>
      {!level && <ListItemIcon sx={{minWidth:34, color:'inherit', justifyContent:'center'}}>
        <Badge badgeContent={count} invisible={!count || (drawerOpen && approval)} max={99} color="error"
          sx={{'& .MuiBadge-badge':{minWidth:16,height:18,px:0.35,fontSize:'0.7rem',fontWeight:900}}}>
          <Icon fontSize="small" />
        </Badge>
      </ListItemIcon>}
      <ListItemText primary={item.label} />
      {drawerOpen && approval && count > 0 && <Box className="erp-count">{count>99 ? '99+' : count}</Box>}
      {drawerOpen && item.statusLabel && <span className="erp-menu-status">{item.statusLabel}</span>}
      {drawerOpen && item.children && (expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />)}
    </ListItemButton>
  </Tooltip>;
}

function Folder({item,ui,level}) {
  const [stored, setStored] = useSidebarFolder(ui.preview ? '' : ui.userId, item.folder);
  const [previewOpen, setPreviewOpen] = useState(true);
  const expanded = ui.drawerOpen && (ui.preview ? previewOpen : stored);
  function toggle() {
    if (ui.preview) setPreviewOpen(value => !value);
    else if (!ui.drawerOpen) {
      ui.onExpandDrawer?.();
      setStored(true);
    } else setStored(value => !value);
  }
  const nested = item.children.some(child => child.children) ||
    ['group-construction','group-office'].includes(item.key);
  return <>
    <NavButton item={item} level={level} ui={ui} expanded={expanded} onClick={toggle}/>
    <Collapse in={expanded} timeout={0} unmountOnExit>
      <Box sx={nested ? {position:'relative',pb:0.5,mb:0.5,
        '&::after': {content:'""',position:'absolute',left:26,top:0,bottom:4,borderLeft:'1px solid #d5dde1',pointerEvents:'none'},
        '& > .MuiCollapse-root':{mb:0.5}} :
        {ml:level ? 5.5 : 2.25,mr:0.25,pl:0.7,py:0.5,borderLeft:'1px solid #d5dde1'}}>
        <Rows items={item.children} ui={ui} level={level+1}/>
      </Box>
    </Collapse>
  </>;
}

function Rows({items, ui, level=0}) {
  return items.map(item => item.children
    ? <Folder key={item.key} item={item} ui={ui} level={level}/>
    : <NavButton key={item.key} item={item} ui={ui} level={level}
        onClick={() => ui.onViewChange?.(item.key)}/>);
}

// Previews use this same tree but no live counters, navigation or preference writes.
export function MenuTree({sections, ...ui}) {
  return sections.map(section => <div key={section.title}>
    {ui.drawerOpen && (section.title !== '공통 업무' || ui.userRole === '담당자') &&
      <div className="erp-nav-group">{section.title}</div>}
    <Rows items={section.nodes} ui={ui}/>
  </div>);
}

export default function Sidebar({currentView, onViewChange, drawerOpen=true, onExpandDrawer,
  userRole='담당자', userId='', canView, rules}) {
  const isSuperAdmin = userRole === '최고관리자';
  const sections = publishedNavigation(rules,userRole,canView);
  const shortcuts = shortcutItems(sections);
  const hasApprovalAccess = shortcuts.some(item => item.key==='approval-inbox' && !item.disabled);
  const delegatedReview = userRole === '관리자' && sections.some(section =>
    section.nodes.some(node => node.key === 'user-management' && !node.disabled));
  const [favoritesContainer, setFavoritesContainer] = useState(null);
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
    if (!isSuperAdmin && !delegatedReview) return undefined;

    let active = true;

    const loadRegistrationCount = async () => {
      try {
        const { data, error } = await supabase.rpc(
          delegatedReview ? 'signup_review_list' : 'admin_get_pending_user_count',
        );

        if (error) throw error;

        if (active) {
          setRegistrationPendingCount(delegatedReview ? data.pending.length : Number(data || 0));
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
  }, [isSuperAdmin,delegatedReview]);


  return <List component="nav" aria-label="업무 메뉴" sx={{width:'100%',minWidth:0,boxSizing:'border-box',px:0,py:1.5}}>
    <SidebarMyMenu key={userId} userId={userId} favoritesContainer={favoritesContainer}
      drawerOpen={drawerOpen} currentView={currentView} onNavigate={onViewChange} menus={shortcuts}/>
    <MenuTree sections={sections} currentView={currentView} userRole={userRole} userId={userId}
      drawerOpen={drawerOpen} onExpandDrawer={onExpandDrawer} onViewChange={onViewChange}
      counts={{'approval-inbox':approvalPendingCount,'user-management':registrationPendingCount}}/>
    <Box ref={setFavoritesContainer}/>
    {isSuperAdmin && <MobileAlertSettings key={'mobile-' + userId} drawerOpen={drawerOpen}/>}
  </List>;
}
