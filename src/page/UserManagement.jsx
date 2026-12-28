// v52.48.5.44.113 기준계정 권한 비교·복사
import { useCallback, useEffect, useMemo, useState } from 'react';
import {SignupDecision,SignupDelegation} from '../components/SignupReview.jsx';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import DashboardToast from '../components/DashboardToast.jsx';
import Close from '@mui/icons-material/Close';
import Refresh from '@mui/icons-material/Refresh';
import PeopleOutlined from '@mui/icons-material/PeopleOutlined';
import PersonOutlined from '@mui/icons-material/PersonOutlined';
import CompareArrows from '@mui/icons-material/CompareArrows';
import History from '@mui/icons-material/History';
import AdminPanelSettingsOutlined from '@mui/icons-material/AdminPanelSettingsOutlined';
import {
  LABOR_CLOSE,
  canCopyRegular,
  groupPermissions,
  resolvePermission,
  updateOverrides,
} from '../utils/memberPermissions.js';
import MemberPermissionTree, { ScopeSelect, MenuEditor } from './MemberPermissionTree.jsx';
import './UserManagement.css';
import { requestPasswordReset, supabase } from '../supabaseClient';
import { resetError } from '../utils/passwordRecovery.js';
import KoreanDatePicker from '../components/KoreanDatePicker.jsx';

const ROLE_OPTIONS = ['담당자', '안전관리자', '관리자', '최고관리자'];
const ALL_PROJECTS_OPTION = '전체현장';
const ACCESS_SCOPE_OPTIONS = [
  { value: 'home_project', label: '소속현장' },
  { value: 'selected', label: '선택현장' },
  { value: 'all', label: '전체현장' },
];

const STATUS_INFO = {
  pending: { label: '승인대기', color: 'warning' },
  active: { label: '사용중', color: 'success' },
  disabled: { label: '사용중지', color: 'default' },
  rejected: { label: '승인거절', color: 'error' },
};

const PERMISSION_SCOPE_COMMON = '*';
const normalizeSearchText = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/\s+/g, '');

const normalizeProjectNames = (values) => {
  const normalized = [
    ...new Set(
      (Array.isArray(values) ? values : [])
        .map((value) => String(value || '').trim())
        .filter((value) => value && value !== '본사'),
    ),
  ];

  return normalized.includes(ALL_PROJECTS_OPTION) ? [ALL_PROJECTS_OPTION] : normalized;
};

const normalizeProjectSelection = (nextValues, previousValues) => {
  const next = [
    ...new Set(
      (Array.isArray(nextValues) ? nextValues : [])
        .map((value) => String(value || '').trim())
        .filter((value) => value && value !== '본사'),
    ),
  ];
  const previous = normalizeProjectNames(previousValues);
  const nextHasAll = next.includes(ALL_PROJECTS_OPTION);
  const previousHadAll = previous.includes(ALL_PROJECTS_OPTION);

  if (nextHasAll && !previousHadAll) {
    return [ALL_PROJECTS_OPTION];
  }

  if (nextHasAll && next.length > 1) {
    return next.filter((value) => value !== ALL_PROJECTS_OPTION);
  }

  return next;
};

const normalizeProjectAccess = (projectNames, projectAccess) => {
  const accessByProject = new Map(
    (Array.isArray(projectAccess) ? projectAccess : []).map((item) => [
      String(item?.project_name || item?.projectName || '').trim(),
      item,
    ]),
  );

  return normalizeProjectNames(projectNames)
    .filter((projectName) => projectName !== ALL_PROJECTS_OPTION)
    .map((projectName) => {
      const saved = accessByProject.get(projectName) || {};
      return {
        projectName,
        accessStartDate: String(saved.access_start_date || saved.accessStartDate || '').slice(0, 10),
        accessEndDate: String(saved.access_end_date || saved.accessEndDate || '').slice(0, 10),
        isActive: saved.is_active !== false && saved.isActive !== false,
      };
    });
};

const normalizePermissionOverrides = (values) =>
  (Array.isArray(values) ? values : [])
    .map((item) => ({
      scopeKey: String(item?.scope_key || item?.scopeKey || PERMISSION_SCOPE_COMMON).trim(),
      permissionKey: String(item?.permission_key || item?.permissionKey || '').trim(),
      effect: item?.effect === 'deny' ? 'deny' : 'allow',
    }))
    .filter((item) => item.permissionKey && item.scopeKey)
    .sort((first, second) =>
      `${first.scopeKey}:${first.permissionKey}`.localeCompare(`${second.scopeKey}:${second.permissionKey}`),
    );

const normalizeSpecialPermissions = (values) =>
  [
    ...new Set(
      (Array.isArray(values) ? values : [])
        .map((item) => String(item?.permission_key || item || '').trim())
        .filter(Boolean),
    ),
  ].sort();

const getCommonEffectivePermissionSet = (draft, templatePermissions) => {
  const grantedSet = new Set(
    (Array.isArray(templatePermissions) ? templatePermissions : [])
      .filter((item) => item.template_code === draft?.permissionTemplateCode)
      .map((item) => String(item.permission_key || '').trim())
      .filter(Boolean),
  );

  normalizePermissionOverrides(draft?.permissionOverrides)
    .filter((item) => item.scopeKey === PERMISSION_SCOPE_COMMON)
    .forEach((item) => {
      if (item.effect === 'allow') grantedSet.add(item.permissionKey);
      else grantedSet.delete(item.permissionKey);
    });

  return grantedSet;
};

const buildCommonOverridesForPermissionCopy = ({
  targetDraft,
  desiredGrantedSet,
  permissions,
  templatePermissions,
}) => {
  const targetTemplateSet = new Set(
    (Array.isArray(templatePermissions) ? templatePermissions : [])
      .filter((item) => item.template_code === targetDraft?.permissionTemplateCode)
      .map((item) => String(item.permission_key || '').trim())
      .filter(Boolean),
  );

  const projectSpecificOverrides = normalizePermissionOverrides(targetDraft?.permissionOverrides).filter(
    (item) => item.scopeKey !== PERMISSION_SCOPE_COMMON || item.permissionKey === LABOR_CLOSE,
  );

  const commonOverrides = (Array.isArray(permissions) ? permissions : [])
    .filter(canCopyRegular)
    .flatMap((permission) => {
      const permissionKey = String(permission.permission_key || '').trim();
      if (!permissionKey) return [];

      const desiredGranted = desiredGrantedSet.has(permissionKey);
      const templateGranted = targetTemplateSet.has(permissionKey);
      if (desiredGranted === templateGranted) return [];

      return [
        {
          scopeKey: PERMISSION_SCOPE_COMMON,
          permissionKey,
          effect: desiredGranted ? 'allow' : 'deny',
        },
      ];
    });

  return normalizePermissionOverrides([...projectSpecificOverrides, ...commonOverrides]);
};

const inferDepartmentCode = (organizationType, role = '') => {
  if (organizationType === '외부업체') return 'external';
  if (role === '안전관리자') return 'safety';
  return 'construction';
};

const inferTemplateCode = (account, organizationType) => {
  const role = String(account?.role || '담당자');

  if (role === '최고관리자') return 'super_admin';
  if (role === '안전관리자') {
    return organizationType === '현장' ? 'site_safety' : 'hq_safety';
  }
  if (organizationType === '본사') return 'hq_construction';
  if (organizationType === '외부업체') return 'external_partner';
  return role === '관리자' ? 'site_manager' : 'site_construction';
};

const createDraft = (account, accessSetting = null) => {
  const organizationType =
    accessSetting?.organization_type || (account?.organization_type === '본사' ? '본사' : '현장');
  const role = account?.role || '담당자';
  const isManagementRole = ['안전관리자', '관리자', '최고관리자'].includes(role);
  const accessProjects = Array.isArray(accessSetting?.project_access) ? accessSetting.project_access : [];
  const savedProjectNames = normalizeProjectNames(
    accessProjects.length > 0 ? accessProjects.map((item) => item?.project_name) : account?.project_names,
  );
  const fallbackProjectName = String(account?.project_name || account?.requested_project_name || '').trim();
  const inferredProjectNames =
    savedProjectNames.length > 0
      ? savedProjectNames
      : organizationType === '본사' && isManagementRole
        ? [ALL_PROJECTS_OPTION]
        : fallbackProjectName && fallbackProjectName !== '본사'
          ? [fallbackProjectName]
          : [];
  const accessScope =
    accessSetting?.access_scope ||
    (inferredProjectNames.includes(ALL_PROJECTS_OPTION)
      ? 'all'
      : organizationType === '현장'
        ? 'home_project'
        : 'selected');
  const projectNames =
    accessScope === 'all'
      ? [ALL_PROJECTS_OPTION]
      : inferredProjectNames.filter((name) => name !== ALL_PROJECTS_OPTION);

  return {
    role,
    positionTitle: String(account?.position_title || '').trim(),
    organizationType,
    departmentCode: accessSetting?.department_code || inferDepartmentCode(organizationType, role),
    permissionTemplateCode:
      accessSetting?.permission_template_code || inferTemplateCode(account, organizationType),
    accessScope,
    projectNames,
    projectAccess: normalizeProjectAccess(projectNames, accessProjects),
    permissionOverrides: normalizePermissionOverrides(accessSetting?.permission_overrides),
    specialPermissions: normalizeSpecialPermissions(accessSetting?.special_permissions),
  };
};

const formatDateTime = (value) => {
  if (!value) return '-';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

const areDraftsEqual = (first, second) => {
  if (!first || !second) return false;

  const firstProjects = normalizeProjectNames(first.projectNames).slice().sort();
  const secondProjects = normalizeProjectNames(second.projectNames).slice().sort();

  return (
    first.role === second.role &&
    first.positionTitle === second.positionTitle &&
    first.organizationType === second.organizationType &&
    first.departmentCode === second.departmentCode &&
    first.permissionTemplateCode === second.permissionTemplateCode &&
    first.accessScope === second.accessScope &&
    JSON.stringify(firstProjects) === JSON.stringify(secondProjects) &&
    JSON.stringify(first.projectAccess || []) === JSON.stringify(second.projectAccess || []) &&
    JSON.stringify(normalizePermissionOverrides(first.permissionOverrides)) ===
      JSON.stringify(normalizePermissionOverrides(second.permissionOverrides)) &&
    JSON.stringify(normalizeSpecialPermissions(first.specialPermissions)) ===
      JSON.stringify(normalizeSpecialPermissions(second.specialPermissions))
  );
};

const getProjectSummary = (projectNames) => {
  const normalized = normalizeProjectNames(projectNames);

  if (normalized.includes(ALL_PROJECTS_OPTION)) return '전체현장';
  if (normalized.length === 0) return '접근현장 미설정';
  if (normalized.length === 1) return normalized[0];
  return `${normalized[0]} 외 ${normalized.length - 1}개`;
};

function SpecialPermissionEditor({ catalog, draft, onChange, disabled }) {
  const permissions = (catalog.permissions || []).filter((permission) => permission.is_sensitive);
  const grantedSet = new Set(normalizeSpecialPermissions(draft.specialPermissions));
  const isSuperAdmin = draft.permissionTemplateCode === 'super_admin';

  return (
    <Box
      sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 0.7 }}
    >
      {permissions.map((permission) => (
        <Box
          key={permission.permission_key}
          sx={{
            px: 0.9,
            py: 0.45,
            border: '1px solid',
            borderColor: permission.action_rank >= 90 ? '#fecaca' : '#e2e8f0',
            borderRadius: '8px',
            bgcolor: permission.action_rank >= 90 ? '#fff7f7' : '#ffffff',
          }}
        >
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={isSuperAdmin || grantedSet.has(permission.permission_key)}
                onChange={(event) => onChange(permission.permission_key, event.target.checked)}
                disabled={disabled || isSuperAdmin}
              />
            }
            label={
              <Box>
                <Typography sx={{ color: '#334155', fontSize: 12, fontWeight: 900 }}>
                  {permission.action_label}
                </Typography>
                <Typography sx={{ color: '#64748b', fontSize: '0.57rem' }}>
                  {permission.menu_label}
                  {permission.is_preparing ? ' · 준비중' : ''}
                </Typography>
              </Box>
            }
            sx={{ m: 0, width: '100%' }}
          />
        </Box>
      ))}
    </Box>
  );
}

function AuditHistory({ logs }) {
  const items = Array.isArray(logs) ? logs : [];

  if (items.length === 0) {
    return (
      <Typography sx={{ py: 1, color: '#94a3b8', fontSize: 12, textAlign: 'center' }}>
        아직 기록된 변경이력이 없습니다.
      </Typography>
    );
  }

  return (
    <TableContainer sx={{ maxHeight: 260, border: '1px solid #e2e8f0', borderRadius: '8px' }}>
      <Table size="small" stickyHeader>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 145, fontSize: '0.62rem', fontWeight: 900 }}>변경일시</TableCell>
            <TableCell sx={{ width: 130, fontSize: '0.62rem', fontWeight: 900 }}>변경자</TableCell>
            <TableCell sx={{ fontSize: '0.62rem', fontWeight: 900 }}>변경내용</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id} hover>
              <TableCell sx={{ fontSize: '0.61rem' }}>{formatDateTime(item.changed_at)}</TableCell>
              <TableCell sx={{ fontSize: '0.61rem' }}>
                {item.changed_by_name || item.changed_by_email || '시스템 자동변환'}
              </TableCell>
              <TableCell sx={{ fontSize: '0.61rem' }}>
                {item.change_summary || '회원 권한 설정 변경'}
                {Array.isArray(item.changed_fields) && item.changed_fields.length > 0
                  ? ` · ${item.changed_fields.join(', ')}`
                  : ''}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default function UserManagement({ accessHistory, currentUserId = '' }) {
  const [accounts, setAccounts] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [accessSettings, setAccessSettings] = useState({});
  const [accessCatalog, setAccessCatalog] = useState({
    departments: [],
    templates: [],
    permissions: [],
    templatePermissions: [],
  });
  const [permissionScopeByUser, setPermissionScopeByUser] = useState({});
  const [templateChangeRequest, setTemplateChangeRequest] = useState(null);
  const [permissionCopySourceId, setPermissionCopySourceId] = useState('');
  const [permissionCompareOpen, setPermissionCompareOpen] = useState(false);
  const [deleteRequest, setDeleteRequest] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');
  const [projectOptions, setProjectOptions] = useState([]);
  const [reviews,setReviews]=useState({pending:[],delegates:[]});
  const [selectedUserId, setSelectedUserId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState('');
  const [bulkProcessing, setBulkProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [mode, setMode] = useState('members');
  const [closed, setClosed] = useState(false);
  const [page, setPage] = useState('');
  const [subPage, setSubPage] = useState('세부권한');
  const [groupName, setGroupName] = useState('공무 관리');
  const [menuId, setMenuId] = useState('labor.cost');
  const [accountMenu, setAccountMenu] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const ask = (title, body, label, run) => setConfirmation({ title, body, label, run });
  const groups = useMemo(() => groupPermissions(accessCatalog.permissions), [accessCatalog.permissions]);
  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');

    try {
      const [accountResult, projectResult, catalogResult, accessResult,reviewResult] = await Promise.all([
        supabase.rpc('admin_list_user_accounts'),
        supabase.rpc('list_registration_projects'),
        supabase.rpc('admin_get_access_catalog_v2'),
        supabase.rpc('admin_list_user_access_v2'),
        supabase.rpc('signup_review_list'),
      ]);

      if (reviewResult.error) throw reviewResult.error;
      setReviews(reviewResult.data);
      if (accountResult.error) throw accountResult.error;
      if (projectResult.error) throw projectResult.error;
      if (catalogResult.error) throw catalogResult.error;
      if (accessResult.error) throw accessResult.error;

      const nextAccounts = Array.isArray(accountResult.data) ? accountResult.data : [];
      const nextAccessSettings = Object.fromEntries(
        (Array.isArray(accessResult.data) ? accessResult.data : []).map((setting) => [
          setting.auth_user_id,
          setting,
        ]),
      );
      const nextCatalog = {
        departments: Array.isArray(catalogResult.data?.departments) ? catalogResult.data.departments : [],
        templates: Array.isArray(catalogResult.data?.templates) ? catalogResult.data.templates : [],
        permissions: Array.isArray(catalogResult.data?.permissions) ? catalogResult.data.permissions : [],
        templatePermissions: Array.isArray(catalogResult.data?.template_permissions)
          ? catalogResult.data.template_permissions
          : [],
      };

      setAccounts(nextAccounts);
      setPage('');
      setSubPage('세부권한');
      setPermissionCopySourceId('');
      setPermissionCompareOpen(false);
      setAccessSettings(nextAccessSettings);
      setAccessCatalog(nextCatalog);
      setDrafts(
        Object.fromEntries(
          nextAccounts.map((account) => [
            account.auth_user_id,
            createDraft(account, nextAccessSettings[account.auth_user_id]),
          ]),
        ),
      );
      setPermissionScopeByUser((previous) =>
        Object.fromEntries(
          nextAccounts.map((account) => [
            account.auth_user_id,
            previous[account.auth_user_id] || PERMISSION_SCOPE_COMMON,
          ]),
        ),
      );
      setSelectedUserId((previous) =>
        nextAccounts.some((account) => account.auth_user_id === previous)
          ? previous
          : nextAccounts.find((a) => a.account_status === 'active' && a.role !== '최고관리자')
              ?.auth_user_id ||
            nextAccounts[0]?.auth_user_id ||
            '',
      );
      setProjectOptions(
        [
          ...new Set(
            (Array.isArray(projectResult.data) ? projectResult.data : [])
              .map((row) => String(row?.project_name || row || '').trim())
              .filter(
                (projectName) => projectName && projectName !== '본사' && projectName !== ALL_PROJECTS_OPTION,
              ),
          ),
        ].sort((first, second) => first.localeCompare(second, 'ko', { numeric: true })),
      );
    } catch (error) {
      console.error('회원관리 조회 오류:', error);
      const message = String(error?.message || '');
      setErrorMessage(
        message.includes('admin_get_access_catalog_v2') || message.includes('admin_list_user_access_v2')
          ? '회원권한 2~5단계 통합 SQL이 아직 적용되지 않았습니다. 제공된 Supabase SQL을 먼저 실행해주세요.'
          : message || '회원목록을 불러오지 못했습니다.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadAccounts();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadAccounts]);

  const counts = useMemo(() => {
    const result = {
      all: accounts.length,
      pending: 0,
      active: 0,
      disabled: 0,
      rejected: 0,
    };

    accounts.forEach((account) => {
      const status = account.account_status || 'pending';
      result[status] = (result[status] || 0) + 1;
    });

    return result;
  }, [accounts]);

  const visibleAccounts = useMemo(() => {
    const keyword = normalizeSearchText(searchText);

    return accounts.filter((account) => {
      const status = account.account_status || 'pending';
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!keyword) return true;

      return [
        account.email,
        account.manager_name,
        account.position_title,
        account.requested_project_name,
        account.project_name,
        ...(Array.isArray(account.project_names) ? account.project_names : []),
        account.role,
        account.organization_type,
      ].some((value) => normalizeSearchText(value).includes(keyword));
    });
  }, [accounts, searchText, statusFilter]);

  const effectiveSelectedUserId = visibleAccounts.some((account) => account.auth_user_id === selectedUserId)
    ? selectedUserId
    : visibleAccounts[0]?.auth_user_id || '';

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.auth_user_id === effectiveSelectedUserId) || null,
    [accounts, effectiveSelectedUserId],
  );
  const selectedDraft = selectedAccount
    ? drafts[selectedAccount.auth_user_id] ||
      createDraft(selectedAccount, accessSettings[selectedAccount.auth_user_id])
    : null;
  const selectedStatus = selectedAccount?.account_status || 'pending';

  const selectedIsCurrentUser = Boolean(
    selectedAccount && String(selectedAccount.auth_user_id) === String(currentUserId),
  );
  const selectedIsSuperAdmin = selectedAccount?.role === '최고관리자';
  const canSendReset = accounts.some(account =>
    account.auth_user_id === currentUserId && account.role === '최고관리자' && account.account_status === 'active');
  const selectedIsProcessing = Boolean(selectedAccount && processingId === selectedAccount.auth_user_id);
  const selectedIsDirty = Boolean(
    selectedAccount &&
      !areDraftsEqual(
        selectedDraft,
        createDraft(selectedAccount, accessSettings[selectedAccount.auth_user_id]),
      ),
  );

  const selectedDepartment = useMemo(
    () =>
      accessCatalog.departments.find((department) => department.code === selectedDraft?.departmentCode) ||
      null,
    [accessCatalog.departments, selectedDraft?.departmentCode],
  );

  const compatibleTemplates = useMemo(
    () =>
      accessCatalog.templates.filter(
        (template) =>
          (template.organization_type === '공통' ||
            template.organization_type === selectedDraft?.organizationType) &&
          (!template.department_code || template.department_code === selectedDraft?.departmentCode) &&
          (template.code !== 'super_admin' || selectedDraft?.role === '최고관리자'),
      ),
    [
      accessCatalog.templates,
      selectedDraft?.departmentCode,
      selectedDraft?.organizationType,
      selectedDraft?.role,
    ],
  );

  const selectedTemplate = useMemo(
    () =>
      accessCatalog.templates.find((template) => template.code === selectedDraft?.permissionTemplateCode) ||
      null,
    [accessCatalog.templates, selectedDraft?.permissionTemplateCode],
  );
  const selectedPermissionScope =
    selectedAccount && selectedDraft
      ? permissionScopeByUser[selectedAccount.auth_user_id] === PERMISSION_SCOPE_COMMON ||
        (selectedDraft.projectNames || []).includes(permissionScopeByUser[selectedAccount.auth_user_id])
        ? permissionScopeByUser[selectedAccount.auth_user_id]
        : PERMISSION_SCOPE_COMMON
      : PERMISSION_SCOPE_COMMON;

  const permissionCopyCandidates = useMemo(
    () =>
      accounts
        .filter(
          (account) =>
            String(account.auth_user_id) !== String(selectedAccount?.auth_user_id || '') &&
            account.role !== '최고관리자' &&
            !['pending', 'rejected'].includes(account.account_status || 'pending'),
        )
        .slice()
        .sort((first, second) =>
          String(first.manager_name || first.email || '').localeCompare(
            String(second.manager_name || second.email || ''),
            'ko',
            { numeric: true },
          ),
        ),
    [accounts, selectedAccount?.auth_user_id],
  );

  const permissionCopySourceAccount = useMemo(
    () =>
      permissionCopyCandidates.find(
        (account) => String(account.auth_user_id) === String(permissionCopySourceId),
      ) || null,
    [permissionCopyCandidates, permissionCopySourceId],
  );

  const permissionCopySourceDraft = useMemo(
    () =>
      permissionCopySourceAccount
        ? createDraft(permissionCopySourceAccount, accessSettings[permissionCopySourceAccount.auth_user_id])
        : null,
    [accessSettings, permissionCopySourceAccount],
  );

  const permissionCopyDifferences = useMemo(() => {
    if (!selectedDraft || !permissionCopySourceDraft) return [];

    const sourceGrantedSet = getCommonEffectivePermissionSet(
      permissionCopySourceDraft,
      accessCatalog.templatePermissions,
    );
    const targetGrantedSet = getCommonEffectivePermissionSet(
      selectedDraft,
      accessCatalog.templatePermissions,
    );

    const regularDifferences = (accessCatalog.permissions || [])
      .filter(canCopyRegular)
      .filter((permission) => {
        const permissionKey = String(permission.permission_key || '').trim();
        return sourceGrantedSet.has(permissionKey) !== targetGrantedSet.has(permissionKey);
      })
      .map((permission) => ({
        key: `regular:${permission.permission_key}`,
        type: '일반',
        areaLabel: permission.area_label || '',
        menuLabel: permission.menu_label || '',
        actionLabel: permission.action_label || permission.permission_key,
        sourceGranted: sourceGrantedSet.has(permission.permission_key),
        targetGranted: targetGrantedSet.has(permission.permission_key),
      }));

    const sourceSpecialSet = new Set(
      normalizeSpecialPermissions(permissionCopySourceDraft.specialPermissions),
    );
    const targetSpecialSet = new Set(normalizeSpecialPermissions(selectedDraft.specialPermissions));

    const specialDifferences = (accessCatalog.permissions || [])
      .filter((permission) => permission.is_sensitive)
      .filter(
        (permission) =>
          sourceSpecialSet.has(permission.permission_key) !== targetSpecialSet.has(permission.permission_key),
      )
      .map((permission) => ({
        key: `special:${permission.permission_key}`,
        type: '특수',
        areaLabel: permission.area_label || '',
        menuLabel: permission.menu_label || '',
        actionLabel: permission.action_label || permission.permission_key,
        sourceGranted: sourceSpecialSet.has(permission.permission_key),
        targetGranted: targetSpecialSet.has(permission.permission_key),
      }));

    return [...regularDifferences, ...specialDifferences];
  }, [
    accessCatalog.permissions,
    accessCatalog.templatePermissions,
    permissionCopySourceDraft,
    selectedDraft,
  ]);

  const applyCopiedPermissions = () => {
    if (!selectedAccount || !selectedDraft || !permissionCopySourceAccount || !permissionCopySourceDraft) {
      setErrorMessage('기준 계정을 먼저 선택해주세요.');
      return;
    }
    if (selectedDraft.role === '최고관리자') {
      setErrorMessage('최고관리자 계정에는 기준계정 권한 복사를 적용하지 않습니다.');
      return;
    }

    const sourceGrantedSet = getCommonEffectivePermissionSet(
      permissionCopySourceDraft,
      accessCatalog.templatePermissions,
    );

    setDrafts((previous) => {
      const current = previous[selectedAccount.auth_user_id] || selectedDraft;
      return {
        ...previous,
        [selectedAccount.auth_user_id]: {
          ...current,
          permissionOverrides: buildCommonOverridesForPermissionCopy({
            targetDraft: current,
            desiredGrantedSet: sourceGrantedSet,
            permissions: accessCatalog.permissions,
            templatePermissions: accessCatalog.templatePermissions,
          }),
          specialPermissions: normalizeSpecialPermissions(permissionCopySourceDraft.specialPermissions),
        },
      };
    });

    setPermissionScopeByUser((previous) => ({
      ...previous,
      [selectedAccount.auth_user_id]: PERMISSION_SCOPE_COMMON,
    }));
    setPermissionCompareOpen(false);
    setErrorMessage('');
    setSuccessMessage(
      `${permissionCopySourceAccount.manager_name || permissionCopySourceAccount.email}의 공통 권한을 ${selectedAccount.manager_name || selectedAccount.email} 계정에 적용했습니다. 아직 저장되지 않았으므로 하단의 '변경 저장'을 눌러주세요.`,
    );
  };

  const changeDraft = (userId, field, value) => {
    setDrafts((previous) => {
      const current = previous[userId] || {};
      const nextOrganizationType = field === 'organizationType' ? value : current.organizationType;
      const nextDepartmentCode =
        field === 'organizationType'
          ? inferDepartmentCode(value, current.role)
          : field === 'departmentCode'
            ? value
            : current.departmentCode;
      const matchingTemplate = accessCatalog.templates.find(
        (template) =>
          template.organization_type === nextOrganizationType &&
          template.department_code === nextDepartmentCode,
      );
      const nextDraft = {
        ...previous,
        [userId]: {
          ...current,
          [field]: value,
          ...(field === 'organizationType'
            ? {
                departmentCode: nextDepartmentCode,
                permissionTemplateCode:
                  value === '본사' && current.role === '최고관리자'
                    ? 'super_admin'
                    : matchingTemplate?.code || inferTemplateCode({ role: current.role }, value),
                accessScope: value === '현장' ? 'home_project' : 'selected',
                projectNames: [],
                projectAccess: [],
              }
            : {}),
          ...(field === 'departmentCode'
            ? {
                permissionTemplateCode: matchingTemplate?.code || current.permissionTemplateCode,
              }
            : {}),
        },
      };

      if (field === 'role' && value === '담당자' && current.accessScope === 'all') {
        nextDraft[userId].accessScope = 'selected';
        nextDraft[userId].projectNames = [];
        nextDraft[userId].projectAccess = [];
      }

      if (field === 'role' && value !== '최고관리자' && current.permissionTemplateCode === 'super_admin') {
        nextDraft[userId].permissionTemplateCode =
          matchingTemplate?.code || inferTemplateCode({ role: value }, current.organizationType);
      }

      if (field === 'role' && value === '최고관리자') {
        nextDraft[userId].organizationType = '본사';
        nextDraft[userId].departmentCode = 'construction';
        nextDraft[userId].permissionTemplateCode = 'super_admin';
        nextDraft[userId].accessScope = 'all';
        nextDraft[userId].projectNames = [ALL_PROJECTS_OPTION];
        nextDraft[userId].projectAccess = [];
      }

      if (field === 'role' && value === '안전관리자') {
        nextDraft[userId].organizationType = '본사';
        nextDraft[userId].departmentCode = 'safety';
        nextDraft[userId].permissionTemplateCode = 'hq_safety';
        if (current.accessScope === 'home_project') {
          nextDraft[userId].accessScope = 'selected';
        }
      }

      if (nextDraft[userId].projectNames !== current.projectNames) {
        nextDraft[userId].permissionOverrides = current.permissionOverrides.filter(
          (o) =>
            o.scopeKey === PERMISSION_SCOPE_COMMON || nextDraft[userId].projectNames.includes(o.scopeKey),
        );
      }
      return nextDraft;
    });
  };

  const changeProjectSelection = (userId, values) => {
    setDrafts((previous) => {
      const current = previous[userId] || {};
      const projectNames = normalizeProjectSelection(values, current.projectNames);

      return {
        ...previous,
        [userId]: {
          ...current,
          projectNames,
          projectAccess: normalizeProjectAccess(projectNames, current.projectAccess),
          permissionOverrides: normalizePermissionOverrides(current.permissionOverrides).filter(
            (item) => item.scopeKey === PERMISSION_SCOPE_COMMON || projectNames.includes(item.scopeKey),
          ),
        },
      };
    });
  };

  const changeAccessScope = (userId, accessScope) => {
    setDrafts((previous) => {
      const current = previous[userId] || {};
      const projectNames =
        accessScope === 'all'
          ? [ALL_PROJECTS_OPTION]
          : normalizeProjectNames(current.projectNames).filter((name) => name !== ALL_PROJECTS_OPTION);
      const limitedProjectNames = accessScope === 'home_project' ? projectNames.slice(0, 1) : projectNames;

      return {
        ...previous,
        [userId]: {
          ...current,
          accessScope,
          projectNames: limitedProjectNames,
          projectAccess:
            accessScope === 'all' ? [] : normalizeProjectAccess(limitedProjectNames, current.projectAccess),
          permissionOverrides: normalizePermissionOverrides(current.permissionOverrides).filter(
            (item) =>
              item.scopeKey === PERMISSION_SCOPE_COMMON || limitedProjectNames.includes(item.scopeKey),
          ),
        },
      };
    });
  };

  const applyTemplateChange = (userId, templateCode, resetPersonalSettings) => {
    setDrafts((previous) => ({
      ...previous,
      [userId]: {
        ...(previous[userId] || {}),
        permissionTemplateCode: templateCode,
        ...(resetPersonalSettings ? { permissionOverrides: [], specialPermissions: [] } : {}),
      },
    }));
    setTemplateChangeRequest(null);
  };

  const requestTemplateChange = (userId, templateCode) => {
    const current = drafts[userId] || {};
    if (current.permissionTemplateCode === templateCode) return;

    const hasPersonalSettings =
      normalizePermissionOverrides(current.permissionOverrides).length > 0 ||
      normalizeSpecialPermissions(current.specialPermissions).length > 0;

    if (!hasPersonalSettings) {
      applyTemplateChange(userId, templateCode, false);
      return;
    }

    setTemplateChangeRequest({ userId, templateCode });
  };

  const editPermissions = (changes) => {
    if (!selectedDraft || selectedDraft.role === '최고관리자') return;
    setDrafts((prev) => {
      const current = prev[effectiveSelectedUserId];
      return {
        ...prev,
        [effectiveSelectedUserId]: {
          ...current,
          permissionOverrides: updateOverrides(current.permissionOverrides, selectedPermissionScope, changes),
        },
      };
    });
  };
  const changeSpecialPermission = (userId, permissionKey, granted) => {
    setDrafts((previous) => {
      const current = previous[userId] || {};
      const currentPermissions = new Set(normalizeSpecialPermissions(current.specialPermissions));
      if (granted) currentPermissions.add(permissionKey);
      else currentPermissions.delete(permissionKey);

      return {
        ...previous,
        [userId]: {
          ...current,
          specialPermissions: [...currentPermissions].sort(),
        },
      };
    });
  };

  const changeProjectAccessDate = (userId, projectName, field, value) => {
    setDrafts((previous) => {
      const current = previous[userId] || {};
      return {
        ...previous,
        [userId]: {
          ...current,
          projectAccess: (current.projectAccess || []).map((item) =>
            item.projectName === projectName ? { ...item, [field]: value } : item,
          ),
        },
      };
    });
  };

  const resetDraft = (account) => {
    if (!account) return;
    setDrafts((previous) => ({
      ...previous,
      [account.auth_user_id]: createDraft(account, accessSettings[account.auth_user_id]),
    }));
    setErrorMessage('');
    setSuccessMessage('');
  };

  const guard = (action) => {
    if (processingId || loading || bulkProcessing) return;
    if (!selectedIsDirty) return action();
    ask(
      '저장하지 않은 변경사항',
      (selectedAccount.manager_name || selectedAccount.email) + ' 회원의 변경사항을 취소할까요?',
      '변경 취소 후 이동',
      () => {
        resetDraft(selectedAccount);
        action();
      },
    );
  };
  const selectAccount = (account, menu) => {
    const same = selectedAccount === account;
    const move = () => {
      setSelectedUserId(account.auth_user_id);
      setClosed(!menu && same && !closed);
      if (!same) {
        setPage(account.account_status === 'pending' ? '기본정보' : '권한 설정');
        setSubPage('세부권한');
        setPermissionCopySourceId('');
      }
      if (menu) {
        setMenuId(menu.id);
        setPermissionScopeByUser((prev) => ({ ...prev, [account.auth_user_id]: PERMISSION_SCOPE_COMMON }));
      }
    };
    if (same && (menu || !selectedIsDirty)) move();
    else guard(move);
  };
  const updateAccount = async (account, nextStatus) => {
    const userId = account.auth_user_id;
    const draft = drafts[userId] || createDraft(account, accessSettings[userId]);
    const projectNames = normalizeProjectNames(draft.projectNames).filter(
      (projectName) => projectName !== ALL_PROJECTS_OPTION,
    );

    if (draft.accessScope !== 'all' && projectNames.length === 0) {
      setErrorMessage(`${account.manager_name || account.email}의 접근 현장을 하나 이상 선택해주세요.`);
      return;
    }

    if (
      draft.accessScope === 'all' &&
      (draft.organizationType !== '본사' || !['안전관리자', '관리자', '최고관리자'].includes(draft.role))
    ) {
      setErrorMessage('전체현장은 본사 안전관리자·관리자·최고관리자에게만 지정할 수 있습니다.');
      return;
    }

    if (draft.accessScope === 'home_project' && projectNames.length !== 1) {
      setErrorMessage('소속현장 범위는 현장 한 곳만 선택해주세요.');
      return;
    }

    if (!draft.departmentCode) {
      setErrorMessage('부서를 선택해주세요.');
      return;
    }

    if (!draft.permissionTemplateCode) {
      setErrorMessage('권한 템플릿을 선택해주세요.');
      return;
    }

    const invalidAccessDate = (draft.projectAccess || []).find(
      (item) => item.accessStartDate && item.accessEndDate && item.accessStartDate > item.accessEndDate,
    );

    if (invalidAccessDate) {
      setErrorMessage(`${invalidAccessDate.projectName}의 접근 종료일은 시작일보다 빠를 수 없습니다.`);
      return;
    }

    if (nextStatus === 'disabled' && String(userId) === String(currentUserId)) {
      setErrorMessage('현재 로그인한 본인 계정은 사용중지할 수 없습니다.');
      return;
    }

    const actionLabel =
      nextStatus === 'active'
        ? account.account_status === 'pending'
          ? '승인'
          : account.account_status === 'active'
            ? '권한 저장'
            : '다시 사용'
        : nextStatus === 'disabled'
          ? '사용중지'
          : nextStatus === 'rejected'
            ? '승인거절'
            : '저장';
    setProcessingId(userId);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc(
        draft.role === '안전관리자'
          ? 'admin_update_safety_manager_access_v52_14_9'
          : 'admin_update_user_access_v2',
        {
          p_user_id: userId,
          p_role: draft.role,
          p_position_title: String(draft.positionTitle || '').trim(),
          p_organization_type: draft.organizationType,
          p_department_code: draft.departmentCode,
          p_permission_template_code: draft.permissionTemplateCode,
          p_access_scope: draft.accessScope,
          p_project_names: projectNames,
          p_project_access: (draft.projectAccess || []).map((item) => ({
            project_name: item.projectName,
            access_start_date: item.accessStartDate || null,
            access_end_date: item.accessEndDate || null,
            is_active: item.isActive !== false,
          })),
          p_permission_overrides: normalizePermissionOverrides(draft.permissionOverrides).map((item) => ({
            scope_key: item.scopeKey,
            permission_key: item.permissionKey,
            effect: item.effect,
          })),
          p_special_permissions: normalizeSpecialPermissions(draft.specialPermissions),
          p_account_status: nextStatus,
        },
      );

      if (error) throw error;

      setSuccessMessage(`${account.manager_name || account.email} 계정이 ${actionLabel} 처리되었습니다.`);
      await loadAccounts();
      window.dispatchEvent(new CustomEvent('user-account-changed'));
    } catch (error) {
      console.error('회원 상태 변경 오류:', error);
      setErrorMessage(error?.message || '회원 상태를 변경하지 못했습니다.');
    } finally {
      setProcessingId('');
    }
  };

  const disableLegacyAccounts = async () => {
    setBulkProcessing(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { data, error } = await supabase.rpc('admin_disable_legacy_accounts');

      if (error) throw error;

      const disabledCount = Number(data?.[0]?.disabled_count ?? data ?? 0);

      setSuccessMessage(`기존 계정 ${disabledCount.toLocaleString()}개를 사용중지했습니다.`);
      await loadAccounts();
    } catch (error) {
      console.error('기존 계정 일괄 사용중지 오류:', error);
      setErrorMessage(error?.message || '기존 계정을 일괄 사용중지하지 못했습니다.');
    } finally {
      setBulkProcessing(false);
    }
  };

  const sendReset = async () => {
    if (!canSendReset || processingId || !resetTarget?.email) return;
    const target = accounts.find(a => a.auth_user_id === resetTarget.auth_user_id);
    if (target?.email !== resetTarget.email) return;
    setProcessingId(target.auth_user_id);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      await requestPasswordReset(target.email);
      setSuccessMessage(`${target.manager_name || target.email} 회원에게 비밀번호 재설정 메일을 요청했습니다.`);
    } catch (error) {
      setErrorMessage(resetError(error, 'email'));
    } finally {
      setProcessingId('');
      setResetTarget(null);
    }
  };

  const openDeleteDialog = (account) => {
    if (!account) return;

    if (String(account.auth_user_id) === String(currentUserId)) {
      setErrorMessage('현재 로그인한 본인 계정은 삭제할 수 없습니다.');
      return;
    }

    if (account.role === '최고관리자') {
      setErrorMessage('최고관리자 계정은 회원관리 화면에서 삭제할 수 없습니다.');
      return;
    }

    setDeleteRequest(account);
    setDeleteConfirmationText('');
    setErrorMessage('');
    setSuccessMessage('');
  };

  const closeDeleteDialog = () => {
    if (deleteRequest && processingId === deleteRequest.auth_user_id) return;
    setDeleteRequest(null);
    setDeleteConfirmationText('');
  };

  const deleteAccount = async () => {
    if (!deleteRequest) return;

    const targetEmail = String(deleteRequest.email || '').trim();
    if (
      String(deleteConfirmationText || '')
        .trim()
        .toLowerCase() !== targetEmail.toLowerCase()
    ) {
      setErrorMessage('삭제 대상의 이메일 주소를 정확히 입력해주세요.');
      return;
    }

    const userId = deleteRequest.auth_user_id;
    const displayName = deleteRequest.manager_name || targetEmail;

    setProcessingId(userId);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('admin_delete_user_account', {
        p_user_id: userId,
        p_confirmation_email: targetEmail,
      });

      if (error) throw error;

      setDeleteRequest(null);
      setDeleteConfirmationText('');
      setSuccessMessage(`${displayName} 계정을 영구 삭제했습니다.`);
      await loadAccounts();
      window.dispatchEvent(new CustomEvent('user-account-changed'));
    } catch (error) {
      console.error('회원 계정 삭제 오류:', error);
      setErrorMessage(error?.message?.includes('필수 업무 데이터')
        ? '연결된 필수 업무 자료가 있어 삭제할 수 없습니다. 업무 담당자를 변경하거나 계정을 사용중지해 주세요.'
        : '회원 계정을 삭제하지 못했습니다. 대상 이메일과 삭제 권한을 확인해 주세요.');
    } finally {
      setProcessingId('');
    }
  };

  const pending = selectedStatus === 'pending';
  const newRequest = pending && reviews.pending.find(item=>item.id===effectiveSelectedUserId && item.site);
  const matrix = mode === 'matrix';
  const group = groups.find((g) => g.name === groupName) || groups[0];
  const menu = group?.menus.find((m) => m.id === menuId) || group?.menus[0];
  const tabs = ['기본정보', '접근현장', '권한 설정', pending ? '최종 확인' : '변경이력'];
  const currentPage =
    tabs.includes(page) || (pending && page === '변경이력') ? page : pending ? tabs[0] : '권한 설정';
  const showPanel = selectedAccount && (!closed || selectedIsDirty);
  const permProps = {
    catalog: accessCatalog,
    draft: selectedDraft,
    scope: selectedPermissionScope,
    change: editPermissions,
    setScope: (scope) => setPermissionScopeByUser((old) => ({ ...old, [effectiveSelectedUserId]: scope })),
  };
  const statusBadge = (status) => (
    <span className={'um-tag ' + status}>{STATUS_INFO[status]?.label || '승인대기'}</span>
  );
  const original = selectedAccount && createDraft(selectedAccount, accessSettings[effectiveSelectedUserId]);
  const summary =
    selectedDraft &&
    (() => {
      const saved = original.permissionOverrides;
      const now = selectedDraft.permissionOverrides;
      const changed = [...saved, ...now]
        .filter(
          (o, i, list) =>
            list.findIndex((a) => a.scopeKey === o.scopeKey && a.permissionKey === o.permissionKey) === i,
        )
        .map((o) => {
          const find = (items) =>
            items.find((a) => a.scopeKey === o.scopeKey && a.permissionKey === o.permissionKey)?.effect ||
            'inherit';
          return { ...o, before: find(saved), after: find(now) };
        })
        .filter((o) => o.before !== o.after);
      const effects = { allow: '허용', deny: '차단', inherit: '기본 상속' };
      return (
        <div className="um-review">
          <b>
            {selectedAccount.manager_name} · {selectedAccount.email}
          </b>
          <p>
            {selectedDraft.organizationType} · {selectedDepartment?.name} ·{' '}
            {selectedDraft.positionTitle || '직급 미등록'} · {selectedDraft.role}
          </p>
          <p>접근현장 {selectedDraft.projectNames.join(', ') || '미설정'}</p>
          {selectedDraft.projectAccess
            .filter((a) => a.accessStartDate || a.accessEndDate)
            .map((a) => (
              <small key={a.projectName}>
                {a.projectName} {a.accessStartDate || '제한 없음'} ~ {a.accessEndDate || '제한 없음'}
              </small>
            ))}
          <p>권한 템플릿 {selectedTemplate?.name || selectedDraft.permissionTemplateCode}</p>
          <p>
            개인 설정 {now.length}건 · 특수권한{' '}
            {selectedDraft.role === '최고관리자' ? '전체' : selectedDraft.specialPermissions.length + '건'}
          </p>
          {changed.map((o) => {
            const p = accessCatalog.permissions.find((a) => a.permission_key === o.permissionKey);
            return (
              <p key={o.scopeKey + o.permissionKey}>
                {o.scopeKey === '*' ? '공통' : o.scopeKey} ·{' '}
                {p ? p.menu_label + ' ' + p.action_label : o.permissionKey}{' '}
                <b>
                  {effects[o.before]} → {effects[o.after]}
                </b>
              </p>
            );
          })}
          {accessCatalog.permissions
            .filter(
              (p) =>
                p.is_sensitive &&
                original.specialPermissions.includes(p.permission_key) !==
                  selectedDraft.specialPermissions.includes(p.permission_key),
            )
            .map((p) => (
              <p key={p.permission_key}>
                {p.menu_label} · {p.action_label}{' '}
                <b>{selectedDraft.specialPermissions.includes(p.permission_key) ? '추가' : '해제'}</b>
              </p>
            ))}
        </div>
      );
    })();
  const requestSave = (status, label) =>
    ask(
      label,
      <>
        {summary}
        {status === 'disabled' && <p>기존 작성 이력은 보존됩니다.</p>}
        {status === 'rejected' && <p>이 회원의 가입 요청을 거절하시겠습니까?</p>}
      </>,
      label,
      () => updateAccount(selectedAccount, status),
    );
  const setFilter = (status, search, approvalQueue = false) =>
    guard(() => {
      if (approvalQueue) setMode('members');
      setSearchText(search);
      setStatusFilter(status);
      setClosed(false);
      setPage('');
      setSubPage('세부권한');
      setPermissionCopySourceId('');
    });
  const switchMode = (next) => {
    setMode(next);
    setClosed(false);
    if (next === 'members' && matrix) {
      setPage(pending ? '기본정보' : '권한 설정');
      setSubPage('세부권한');
    }
  };
  const filters = (
    <div className="um-line um-filters">
      <input
        type="search"
        placeholder="이름·이메일·직급·현장 검색"
        aria-label="회원 검색"
        value={searchText}
        onChange={(event) => setFilter(statusFilter, event.target.value)}
      />
      <select
        aria-label="회원 상태"
        value={statusFilter}
        onChange={(event) => setFilter(event.target.value, searchText)}
      >
        {['all', 'pending', 'active', 'disabled', 'rejected'].map((k) => (
          <option key={k} value={k}>
            {STATUS_INFO[k]?.label || '전체'} {counts[k]}
          </option>
        ))}
      </select>
      {matrix && (
        <select
          aria-label="비교할 대분류"
          value={group?.name || ''}
          onChange={(e) => setGroupName(e.target.value)}
        >
          {groups.map((g) => (
            <option key={g.name}>{g.name}</option>
          ))}
        </select>
      )}
    </div>
  );
  const roster = (
    <section className="um-card um-roster">
      {!matrix && (
        <header>
          <PeopleOutlined />
          {statusFilter === 'pending' ? '처리 대상' : '회원 목록'}
          <span className="um-push">{visibleAccounts.length}명</span>
        </header>
      )}
      {filters}
      <div className="um-scroll">
        <table>
          <thead>
            <tr>
              <th>{matrix ? '성명 · 역할' : '성명'}</th>
              {matrix ? (
                group?.menus.map((m) => (
                  <th key={m.id}>
                    {m.name}
                    {m.entry.is_preparing && ' (준비 중)'}
                  </th>
                ))
              ) : (
                <>
                  <th className="um-hide">역할</th>
                  <th className="um-hide">접근현장</th>
                  <th>상태</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {visibleAccounts.map((account) => {
              const id = account.auth_user_id;
              const draft = drafts[id];
              const focused = selectedAccount === account && showPanel;
              const title = account.manager_name || account.email;
              return (
                <tr
                  key={id}
                  className={focused ? 'chosen' : ''}
                  onClick={() => {
                    if (!loading && !bulkProcessing && !processingId)
                      selectAccount(account, matrix ? menu : null);
                  }}
                >
                  <td>
                    <button className="um-text" title={account.email}>
                      {title}
                      {reviews.pending.some(item=>item.id===id && item.site) && <span className="um-tag pending">신규 현장</span>}
                      {reviews.delegates.includes(id) && <span className="um-tag active">가입 승인</span>}
                      {selectedAccount === account && selectedIsDirty ? ' *' : ''}
                      <small>
                        {matrix
                          ? draft.role
                          : pending && showPanel
                            ? getProjectSummary(draft.projectNames)
                            : accessCatalog.departments.find((d) => d.code === draft.departmentCode)?.name ||
                              draft.organizationType}
                      </small>
                    </button>
                  </td>
                  {matrix ? (
                    group?.menus.map((m) => {
                      const state = resolvePermission(accessCatalog, draft, m.entry.permission_key);

                      return (
                        <td key={m.id}>
                          <button
                            className={
                              'um-cell ' +
                              (state.granted ? 'active' : state.label === '차단' ? 'rejected' : '')
                            }
                            aria-pressed={focused && m === menu}
                            aria-label={title + ' ' + m.name}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectAccount(account, m);
                            }}
                          >
                            {state.label}
                          </button>
                        </td>
                      );
                    })
                  ) : (
                    <>
                      <td className="um-hide">{draft.role}</td>
                      <td className="um-hide" title={draft.projectNames.join(', ')}>
                        {getProjectSummary(draft.projectNames)}
                      </td>
                      <td>{statusBadge(account.account_status || 'pending')}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visibleAccounts.length && (
          <p className="um-empty">
            {loading ? '회원 조회 중…' : errorMessage || '해당하는 회원이 없습니다.'}
          </p>
        )}
      </div>
      <footer>
        전체 {counts.all}명 {matrix && ' · 전체 현장 공통 기준 · 역할별 제한과 현장 예외는 별도 적용'}
        <button className="um-push" onClick={() => setFilter('pending', '', true)}>
          승인대기 {counts.pending}명
        </button>
      </footer>
    </section>
  );
  const detail = selectedDraft && (
    <>
      {currentPage === '기본정보' && (
        <>
          <div className="um-callout">
            가입 신청 현장{' '}
            <b>{selectedAccount.requested_project_name || selectedAccount.project_name || '미지정'}</b>
          </div>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' },
              gap: 1.1,
            }}
          >
            <TextField
              select
              size="small"
              fullWidth
              label="사용자 구분"
              value={selectedDraft.organizationType}
              onChange={(event) =>
                changeDraft(selectedAccount.auth_user_id, 'organizationType', event.target.value)
              }
              disabled={selectedIsProcessing}
            >
              <MenuItem value="본사">본사</MenuItem>
              <MenuItem value="현장">현장</MenuItem>
              <MenuItem value="외부업체">외부업체</MenuItem>
            </TextField>
            <TextField
              select
              size="small"
              fullWidth
              label="시스템 역할"
              value={selectedDraft.role}
              onChange={(event) => changeDraft(selectedAccount.auth_user_id, 'role', event.target.value)}
              disabled={selectedIsProcessing}
            >
              {ROLE_OPTIONS.map((role) => (
                <MenuItem key={role} value={role}>
                  {role}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              fullWidth
              label="직급"
              value={selectedDraft.positionTitle || ''}
              onChange={(event) =>
                changeDraft(selectedAccount.auth_user_id, 'positionTitle', event.target.value)
              }
              disabled={selectedIsProcessing}
              helperText="직급은 최고관리자만 수정할 수 있습니다."
            />
            <TextField
              select
              size="small"
              fullWidth
              label="부서"
              value={selectedDraft.departmentCode || ''}
              onChange={(event) =>
                changeDraft(selectedAccount.auth_user_id, 'departmentCode', event.target.value)
              }
              disabled={selectedIsProcessing || selectedDraft.role === '최고관리자'}
              helperText={
                selectedDepartment ? `${selectedDepartment.name} 부서 권한 기준` : '부서를 선택해주세요.'
              }
            >
              {accessCatalog.departments
                .filter(
                  (department) =>
                    department.organization_type === '공통' ||
                    department.organization_type === selectedDraft.organizationType,
                )
                .map((department) => (
                  <MenuItem key={department.code} value={department.code}>
                    {department.name}
                  </MenuItem>
                ))}
            </TextField>
          </Box>

          <p>
            {selectedAccount.email} · 가입일 {formatDateTime(selectedAccount.created_at)}
          </p>
        </>
      )}
      {currentPage === '접근현장' && (
        <>
          {' '}
          <TextField
            select
            size="small"
            fullWidth
            label="현장 접근 범위"
            value={selectedDraft.accessScope}
            onChange={(event) => changeAccessScope(selectedAccount.auth_user_id, event.target.value)}
            disabled={selectedIsProcessing || selectedDraft.role === '최고관리자'}
            sx={{ mb: 1.1 }}
          >
            {ACCESS_SCOPE_OPTIONS.map((option) => (
              <MenuItem
                key={option.value}
                value={option.value}
                disabled={
                  option.value === 'all' &&
                  (selectedDraft.organizationType !== '본사' ||
                    !['안전관리자', '관리자', '최고관리자'].includes(selectedDraft.role))
                }
              >
                {option.label}
              </MenuItem>
            ))}
          </TextField>
          {selectedDraft.accessScope === 'all' ? (
            <Alert severity="info" sx={{ py: 0.2, fontSize: '0.72rem' }}>
              현재 등록 현장과 앞으로 추가될 현장까지 모두 접근합니다.
            </Alert>
          ) : selectedDraft.accessScope === 'home_project' ? (
            <Autocomplete
              size="small"
              options={projectOptions}
              value={selectedDraft.projectNames?.[0] || null}
              onChange={(_event, value) =>
                changeProjectSelection(selectedAccount.auth_user_id, value ? [value] : [])
              }
              disabled={selectedIsProcessing}
              noOptionsText="검색되는 현장이 없습니다."
              renderInput={(params) => <TextField {...params} label="소속현장" placeholder="현장 검색" />}
            />
          ) : (
            <Autocomplete
              multiple
              disableCloseOnSelect
              limitTags={3}
              size="small"
              options={projectOptions}
              value={selectedDraft.projectNames || []}
              onChange={(_event, value) => changeProjectSelection(selectedAccount.auth_user_id, value)}
              disabled={selectedIsProcessing}
              noOptionsText="검색되는 현장이 없습니다."
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="선택현장"
                  placeholder={(selectedDraft.projectNames || []).length === 0 ? '현장 검색·복수 선택' : ''}
                />
              )}
            />
          )}
          {selectedDraft.accessScope !== 'all' && (selectedDraft.projectAccess || []).length > 0 && (
            <Box sx={{ mt: 1.1, display: 'grid', gap: 0.7 }}>
              {(selectedDraft.projectAccess || []).map((item) => (
                <Box
                  key={item.projectName}
                  sx={{
                    p: 0.9,
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 138px 138px' },
                    gap: 0.8,
                    alignItems: 'center',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    bgcolor: '#f8fafc',
                  }}
                >
                  <Typography sx={{ color: '#334155', fontSize: '0.72rem', fontWeight: 800 }}>
                    {item.projectName}
                  </Typography>
                  <KoreanDatePicker
                    size="small"
                    label="접근 시작일"
                    value={item.accessStartDate || ''}
                    onChange={(value) =>
                      changeProjectAccessDate(
                        selectedAccount.auth_user_id,
                        item.projectName,
                        'accessStartDate',
                        value,
                      )
                    }
                    allowClear
                    disabled={selectedIsProcessing}
                  />
                  <KoreanDatePicker
                    size="small"
                    label="접근 종료일"
                    value={item.accessEndDate || ''}
                    onChange={(value) =>
                      changeProjectAccessDate(
                        selectedAccount.auth_user_id,
                        item.projectName,
                        'accessEndDate',
                        value,
                      )
                    }
                    allowClear
                    disabled={selectedIsProcessing}
                  />
                </Box>
              ))}
              <Typography sx={{ color: '#64748b', fontSize: 12 }}>
                날짜를 비워두면 기간 제한 없이 접근합니다.
              </Typography>
            </Box>
          )}
          {selectedAccount.requested_project_name &&
            selectedAccount.requested_project_name !== '본사' &&
            !(selectedDraft.projectNames || []).includes(selectedAccount.requested_project_name) && (
              <Alert severity="warning" sx={{ mt: 1, py: 0, fontSize: '0.7rem' }}>
                가입 시 신청한 현장은 {selectedAccount.requested_project_name}입니다.
              </Alert>
            )}
        </>
      )}
      {currentPage === '권한 설정' && (
        <>
          <TextField
            select
            size="small"
            fullWidth
            label="권한 템플릿"
            value={selectedDraft.permissionTemplateCode || ''}
            onChange={(event) => requestTemplateChange(selectedAccount.auth_user_id, event.target.value)}
            disabled={selectedIsProcessing || selectedDraft.role === '최고관리자'}
            helperText={selectedTemplate?.description || (!selectedTemplate && '권한 템플릿을 선택해주세요.')}
          >
            {compatibleTemplates.map((template) => (
              <MenuItem key={template.code} value={template.code}>
                {template.name}
              </MenuItem>
            ))}
          </TextField>

          <nav>
            {['세부권한', '특수권한', '권한 복사'].map((label) => (
              <button key={label} aria-pressed={subPage === label} onClick={() => setSubPage(label)}>
                {label}
              </button>
            ))}
          </nav>
          {subPage === '세부권한' && (
            <MemberPermissionTree key={effectiveSelectedUserId} groups={groups} ask={ask} {...permProps} />
          )}
          {subPage === '특수권한' && (
            <>
              {' '}
              <Alert severity="warning" sx={{ mb: 1, py: 0, fontSize: '0.68rem' }}>
                특수권한은 필요한 사용자에게만 개별 부여되며 모든 접근현장에 공통 적용됩니다.
              </Alert>
              <SpecialPermissionEditor
                catalog={accessCatalog}
                draft={selectedDraft}
                onChange={(permissionKey, granted) =>
                  changeSpecialPermission(selectedAccount.auth_user_id, permissionKey, granted)
                }
                disabled={selectedIsProcessing}
              />
            </>
          )}
          {subPage === '권한 복사' && (
            <>
              {' '}
              <Box
                sx={{
                  mb: 1.2,
                  p: 1.1,
                  display: 'grid',
                  gap: 0.8,
                  border: '1px solid #bfdbfe',
                  borderRadius: '9px',
                  bgcolor: '#f8fbff',
                }}
              >
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: { xs: 'flex-start', md: 'center' },
                    justifyContent: 'space-between',
                    flexDirection: { xs: 'column', md: 'row' },
                    gap: 0.8,
                  }}
                >
                  <Box>
                    <Typography sx={{ color: '#0f172a', fontSize: '0.72rem', fontWeight: 900 }}>
                      기준 계정 권한 복사
                    </Typography>
                    <Typography sx={{ mt: 0.15, color: '#64748b', fontSize: '0.62rem', lineHeight: 1.5 }}>
                      기준 계정을 선택하면 현재 계정과 권한 차이를 확인하고 동일하게 맞출 수 있습니다.
                    </Typography>
                  </Box>
                  {permissionCopySourceAccount && (
                    <Chip
                      size="small"
                      color={permissionCopyDifferences.length > 0 ? 'warning' : 'success'}
                      variant="outlined"
                      label={
                        permissionCopyDifferences.length > 0
                          ? `권한 차이 ${permissionCopyDifferences.length}개`
                          : '현재 동일'
                      }
                      sx={{ height: 22, fontSize: '0.62rem', bgcolor: '#ffffff' }}
                    />
                  )}
                </Box>

                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) auto auto' },
                    gap: 0.7,
                    alignItems: 'center',
                  }}
                >
                  <Autocomplete
                    size="small"
                    options={permissionCopyCandidates}
                    value={permissionCopySourceAccount}
                    onChange={(_event, value) => {
                      setPermissionCopySourceId(value?.auth_user_id || '');
                      setPermissionCompareOpen(false);
                    }}
                    isOptionEqualToValue={(option, value) =>
                      String(option.auth_user_id) === String(value.auth_user_id)
                    }
                    getOptionLabel={(option) => {
                      const name = String(option.manager_name || option.email || '').trim();
                      const extra = String(option.position_title || option.role || '').trim();
                      return extra ? `${name} · ${extra}` : name;
                    }}
                    noOptionsText="선택 가능한 기준 계정이 없습니다."
                    disabled={selectedIsProcessing || selectedDraft.role === '최고관리자'}
                    renderInput={(params) => (
                      <TextField {...params} label="기준 계정" placeholder="TEST1 등 계정 검색" />
                    )}
                  />
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setPermissionCompareOpen(true)}
                    disabled={!permissionCopySourceAccount || permissionCopyDifferences.length === 0}
                    sx={{ whiteSpace: 'nowrap' }}
                  >
                    권한 비교
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={applyCopiedPermissions}
                    disabled={
                      !permissionCopySourceAccount ||
                      permissionCopyDifferences.length === 0 ||
                      selectedIsProcessing ||
                      selectedDraft.role === '최고관리자'
                    }
                    sx={{ whiteSpace: 'nowrap', bgcolor: '#0284c7', boxShadow: 'none', fontWeight: 900 }}
                  >
                    동일 권한 적용
                  </Button>
                </Box>

                <Typography sx={{ color: '#64748b', fontSize: '0.6rem', lineHeight: 1.55 }}>
                  사용자 구분·직급·접근현장·권한 템플릿은 변경하지 않습니다. 기준 계정의 '모든 접근현장 공통'
                  실제 권한과 특수권한만 맞추며, 대상 계정에 이미 설정된 현장별 예외와 노임 월마감 권한은
                  유지합니다.
                </Typography>
              </Box>
            </>
          )}
        </>
      )}
      {currentPage === '변경이력' && (
        <AuditHistory logs={accessSettings[effectiveSelectedUserId]?.audit_logs} />
      )}
      {currentPage === '최종 확인' && summary}
    </>
  );
  const panel = showPanel && newRequest ? (
    <section className="um-card um-panel" key={effectiveSelectedUserId}>
      <header>신규 회원 승인
        <button className="um-push" aria-label="회원 상세 닫기" onClick={()=>setClosed(true)}><Close/></button>
      </header>
      <div className="um-scroll">
        <SignupDecision item={newRequest} projects={projectOptions} onReviewed={async message=>{
          setSuccessMessage(message);
          await loadAccounts();
        }}/>
      </div>
    </section>
  ) : showPanel && (
    <section className="um-card um-panel" key={effectiveSelectedUserId}>
      <header>
        <AdminPanelSettingsOutlined />
        {matrix
          ? selectedAccount.manager_name + ' · ' + menu?.name
          : pending
            ? '신규 회원 승인'
            : '회원 상세'}
        {selectedIsDirty && <span className="um-tag pending">저장 전</span>}
        <div className="um-inline um-push">
          {matrix && <button onClick={() => switchMode('members')}>회원 상세</button>}
          {pending && !matrix && <button onClick={() => setPage('변경이력')}>이력</button>}
          <button aria-label="회원 상세 닫기" onClick={() => guard(() => setClosed(true))}>
            <Close />
          </button>
        </div>
      </header>
      {matrix ? (
        <div className="um-scroll um-mini" key={menu?.id}>
          <div>
            <b>{selectedTemplate?.name}</b>
            <p>개인 권한 적용 범위</p>
            <ScopeSelect {...permProps} />
          </div>
          {menu && <MenuEditor menu={menu} {...permProps} />}
        </div>
      ) : (
        <>
          <div className="um-profile">
            <PersonOutlined />
            <div>
              <b>{selectedAccount.manager_name || selectedAccount.email}</b> {statusBadge(selectedStatus)}
              <small>
                {[selectedDepartment?.name, selectedDraft.positionTitle, selectedDraft.role]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            {canSendReset && selectedAccount.email && (
              <button type="button" className="um-push" style={{ flexShrink: 0 }}
                onClick={() => setResetTarget(selectedAccount)}>비밀번호 재설정 메일</button>
            )}
          </div>
          <nav>
            {tabs.map((label, i) => (
              <button key={label} aria-pressed={currentPage === label} onClick={() => setPage(label)}>
                {pending && <i>{i + 1}</i>}
                {label}
              </button>
            ))}
          </nav>
          <div className="um-scroll um-content" key={currentPage}>
            {selectedStatus==='active' && selectedAccount.role==='관리자' && ['기본정보','권한 설정'].includes(currentPage) &&
              <SignupDelegation id={effectiveSelectedUserId} enabled={reviews.delegates.includes(effectiveSelectedUserId)}
                disabled={selectedIsDirty} onChanged={(id,enabled)=>{
                  setReviews(previous=>({...previous,delegates:enabled?[...previous.delegates,id]:previous.delegates.filter(value=>value!==id)}));
                  setSuccessMessage(enabled?'승인 권한을 위임했습니다.':'승인 권한을 회수했습니다.');
                }}/>}
            {detail}
          </div>
        </>
      )}
      <footer>
        <button disabled={!selectedIsDirty} onClick={() => resetDraft(selectedAccount)}>
          변경 취소
        </button>
        {!matrix && (
          <>
            {selectedStatus === 'active' && (
              <button disabled={selectedIsCurrentUser} onClick={() => requestSave('disabled', '사용중지')}>
                사용중지
              </button>
            )}
            {pending && <button onClick={() => requestSave('rejected', '승인 거절')}>승인 거절</button>}
            <button
              className="um-danger"
              disabled={selectedIsCurrentUser || selectedIsSuperAdmin}
              onClick={() => openDeleteDialog(selectedAccount)}
            >
              계정 영구삭제
            </button>
          </>
        )}
        <div className="um-inline um-push">
          {pending && !matrix && tabs.indexOf(currentPage) > 0 && (
            <button onClick={() => setPage(tabs[tabs.indexOf(currentPage) - 1])}>이전</button>
          )}
          {pending && (matrix || currentPage !== '최종 확인') ? (
            <button
              className="um-primary"
              onClick={() => (matrix ? switchMode('members') : setPage(tabs[tabs.indexOf(currentPage) + 1]))}
            >
              {matrix ? '승인 검토' : tabs[tabs.indexOf(currentPage) + 1] + ' ›'}
            </button>
          ) : (
            <button
              className="um-primary"
              disabled={selectedIsProcessing}
              onClick={() =>
                requestSave(
                  'active',
                  pending ? '승인 후 사용 시작' : selectedStatus === 'active' ? '변경 저장' : '다시 사용',
                )
              }
            >
              {selectedIsProcessing
                ? '처리 중…'
                : pending
                  ? '승인 후 사용 시작'
                  : selectedStatus === 'active'
                    ? '변경 저장'
                    : '다시 사용'}
            </button>
          )}
        </div>
      </footer>
    </section>
  );
  return (
    <div className="um-root">
      <fieldset disabled={loading || !!processingId || bulkProcessing} className="um-frame">
        <div className="um-line um-toolbar">
          <h1>회원 관리</h1>
          <span>
            {mode === 'history'
              ? '접속현황 및 기록'
              : matrix
                ? '메뉴별 권한 비교'
                : pending && showPanel
                  ? '가입 승인 및 회원 설정'
                  : '회원별 설정'}
          </span>
          <div className="um-inline um-push">
            {mode !== 'members' && (
              <button onClick={() => switchMode('members')}>
                <PeopleOutlined />
                회원 목록
              </button>
            )}
            {!matrix && (
              <button onClick={() => switchMode('matrix')}>
                <CompareArrows />
                권한 비교
              </button>
            )}
            {mode !== 'history' && (
              <>
                <button onClick={() => switchMode('history')}>
                  <History />
                  접속 기록
                </button>
                <button
                  title="회원관리 새로고침"
                  aria-label="회원관리 새로고침"
                  onClick={() => guard(loadAccounts)}
                >
                  <Refresh />
                </button>
                <button
                  aria-label="계정 일괄 관리"
                  title="계정 일괄 관리"
                  onClick={() => setAccountMenu(true)}
                >
                  •••
                </button>
              </>
            )}
          </div>
        </div>
        {mode === 'history' ? (
          <div className="um-history">{accessHistory}</div>
        ) : (
          <div
            className={
              'um-work ' +
              (matrix ? 'um-matrix' : pending ? 'um-pending' : '') +
              (showPanel ? '' : ' um-wide')
            }
          >
            {roster}
            {panel}
          </div>
        )}
      </fieldset>
      <DashboardToast
        message={errorMessage || successMessage}
        severity={errorMessage ? 'error' : 'success'}
        onClose={() => {
          setErrorMessage('');
          setSuccessMessage('');
        }}
      />
      <Dialog
        className="erp-dialog um-dialog"
        fullWidth
        maxWidth="xs"
        open={accountMenu}
        onClose={() => setAccountMenu(false)}
      >
        <DialogTitle>계정 일괄 관리</DialogTitle>
        <DialogContent>
          시스템 전환 전의 기존 계정만 일괄 중지합니다. 현재 로그인 계정은 제외되고 작성 이력은 보존됩니다.
          {selectedIsDirty && <p>먼저 회원 변경사항을 저장하거나 취소해 주세요.</p>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAccountMenu(false)}>닫기</Button>
          <Button
            color="error"
            disabled={selectedIsDirty}
            onClick={() => {
              setAccountMenu(false);
              ask(
                '기존 계정 전체 사용중지',
                '시스템 전환 전에 사용하던 기존 계정을 모두 사용중지할까요?',
                '전체 사용중지',
                disableLegacyAccounts,
              );
            }}
          >
            기존 계정 전체 사용중지
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={!!confirmation}
        onClose={() => setConfirmation(null)}
        className="erp-dialog um-dialog"
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>{confirmation?.title}</DialogTitle>
        <DialogContent>{confirmation?.body}</DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmation(null)}>취소</Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirmation(null);
              confirmation.run();
            }}
          >
            {confirmation?.label}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        className="erp-dialog um-dialog"
        open={permissionCompareOpen}
        onClose={() => setPermissionCompareOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle sx={{ fontSize: '0.95rem', fontWeight: 900 }}>기준 계정 권한 비교</DialogTitle>
        <DialogContent>
          <Alert severity="info" sx={{ mb: 1.2, fontSize: '0.7rem' }}>
            기준: {permissionCopySourceAccount?.manager_name || permissionCopySourceAccount?.email || '-'}
            {' → '}
            대상: {selectedAccount?.manager_name || selectedAccount?.email || '-'}
            <br />
            공통 권한과 특수권한의 차이를 표시합니다. 노임 월마감은 별도로 지정합니다.
          </Alert>

          {permissionCopyDifferences.length === 0 ? (
            <Alert severity="success" sx={{ fontSize: '0.72rem' }}>
              두 계정의 비교 대상 권한이 동일합니다.
            </Alert>
          ) : (
            <TableContainer
              sx={{
                maxHeight: 480,
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
              }}
            >
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ width: 68, fontSize: '0.64rem', fontWeight: 900 }}>구분</TableCell>
                    <TableCell sx={{ width: 190, fontSize: '0.64rem', fontWeight: 900 }}>메뉴</TableCell>
                    <TableCell sx={{ fontSize: '0.64rem', fontWeight: 900 }}>동작</TableCell>
                    <TableCell align="center" sx={{ width: 92, fontSize: '0.64rem', fontWeight: 900 }}>
                      기준
                    </TableCell>
                    <TableCell align="center" sx={{ width: 92, fontSize: '0.64rem', fontWeight: 900 }}>
                      현재
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {permissionCopyDifferences.map((difference) => (
                    <TableRow key={difference.key} hover>
                      <TableCell sx={{ fontSize: '0.62rem' }}>
                        <Chip
                          size="small"
                          label={difference.type}
                          color={difference.type === '특수' ? 'warning' : 'default'}
                          variant="outlined"
                          sx={{ height: 20, fontSize: '0.58rem' }}
                        />
                      </TableCell>
                      <TableCell sx={{ fontSize: '0.64rem', fontWeight: 800 }}>
                        {difference.menuLabel || difference.areaLabel || '-'}
                      </TableCell>
                      <TableCell sx={{ fontSize: '0.64rem' }}>{difference.actionLabel}</TableCell>
                      <TableCell align="center">
                        <Chip
                          size="small"
                          label={difference.sourceGranted ? '허용' : '차단'}
                          color={difference.sourceGranted ? 'success' : 'error'}
                          variant="outlined"
                          sx={{ height: 20, fontSize: '0.58rem' }}
                        />
                      </TableCell>
                      <TableCell align="center">
                        <Chip
                          size="small"
                          label={difference.targetGranted ? '허용' : '차단'}
                          color={difference.targetGranted ? 'success' : 'error'}
                          variant="outlined"
                          sx={{ height: 20, fontSize: '0.58rem' }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2.4, pb: 2, gap: 0.6 }}>
          <Button size="small" onClick={() => setPermissionCompareOpen(false)}>
            닫기
          </Button>
          <Button
            size="small"
            variant="contained"
            onClick={applyCopiedPermissions}
            disabled={
              !permissionCopySourceAccount ||
              permissionCopyDifferences.length === 0 ||
              selectedIsProcessing ||
              selectedDraft?.role === '최고관리자'
            }
            sx={{ bgcolor: '#0284c7', boxShadow: 'none', fontWeight: 900 }}
          >
            동일 권한 적용
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog className="erp-dialog um-dialog" open={Boolean(resetTarget)}
        onClose={() => { if (!processingId) setResetTarget(null); }} maxWidth="xs" fullWidth>
        <DialogTitle>비밀번호 재설정 메일 발송</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 13, fontWeight: 700, overflowWrap: 'anywhere', mb: 1 }}>
            {resetTarget?.manager_name} · {resetTarget?.email}
          </Typography>
          <Typography sx={{ fontSize: 13 }}>
            회원이 로그인 화면의 ‘비밀번호 찾기 → 받은 인증번호 입력’에서 직접 변경합니다.
            승인 상태와 접근 권한은 유지됩니다.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={!!processingId} onClick={() => setResetTarget(null)}>취소</Button>
          <Button variant="contained" disabled={!!processingId || !canSendReset} onClick={sendReset}>
            {processingId ? '발송 중…' : '메일 발송'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        className="erp-dialog um-dialog"
        open={Boolean(deleteRequest)}
        onClose={closeDeleteDialog}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ color: '#b91c1c', fontSize: '0.95rem', fontWeight: 900 }}>
          회원 계정 영구삭제
        </DialogTitle>
        <DialogContent>
          <Alert severity="error" sx={{ mb: 1.5, fontSize: '0.74rem' }}>
            삭제한 계정은 다시 로그인할 수 없으며 복구할 수 없습니다. 기존 작성 문서와 업무 이력은 삭제하지
            않습니다.
          </Alert>
          <Typography sx={{ color: '#334155', fontSize: '0.76rem', lineHeight: 1.7 }}>
            삭제 대상: <strong>{deleteRequest?.manager_name || '-'}</strong>
            <br />
            이메일: <strong>{deleteRequest?.email || '-'}</strong>
          </Typography>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            label="확인을 위해 삭제 대상 이메일 입력"
            value={deleteConfirmationText}
            onChange={(event) => setDeleteConfirmationText(event.target.value)}
            disabled={Boolean(deleteRequest && processingId === deleteRequest.auth_user_id)}
            sx={{ mt: 1.5 }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 2.4, pb: 2, gap: 0.6 }}>
          <Button
            size="small"
            onClick={closeDeleteDialog}
            disabled={Boolean(deleteRequest && processingId === deleteRequest.auth_user_id)}
          >
            취소
          </Button>
          <Button
            size="small"
            color="error"
            variant="contained"
            onClick={deleteAccount}
            disabled={
              !deleteRequest ||
              Boolean(processingId) ||
              String(deleteConfirmationText || '')
                .trim()
                .toLowerCase() !==
                String(deleteRequest?.email || '')
                  .trim()
                  .toLowerCase()
            }
          >
            {deleteRequest && processingId === deleteRequest.auth_user_id ? '삭제 중...' : '계정 영구삭제'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        className="erp-dialog um-dialog"
        open={Boolean(templateChangeRequest)}
        onClose={() => setTemplateChangeRequest(null)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ fontSize: '0.95rem', fontWeight: 900 }}>권한 템플릿 변경</DialogTitle>
        <DialogContent>
          <Typography sx={{ color: '#334155', fontSize: '0.76rem', lineHeight: 1.7 }}>
            개인별 세부권한 또는 특수권한이 설정되어 있습니다. 새 템플릿으로 바꿀 때 기존 개인별 설정을 어떻게
            처리할지 선택해주세요.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2.4, pb: 2, gap: 0.6, flexWrap: 'wrap' }}>
          <Button size="small" onClick={() => setTemplateChangeRequest(null)}>
            변경 취소
          </Button>
          <Button
            size="small"
            color="warning"
            variant="outlined"
            onClick={() =>
              templateChangeRequest &&
              applyTemplateChange(templateChangeRequest.userId, templateChangeRequest.templateCode, true)
            }
          >
            새 템플릿으로 초기화
          </Button>
          <Button
            size="small"
            variant="contained"
            onClick={() =>
              templateChangeRequest &&
              applyTemplateChange(templateChangeRequest.userId, templateChangeRequest.templateCode, false)
            }
          >
            개인별 설정 유지
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
