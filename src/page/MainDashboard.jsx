import HeaderMenuTitle from '../components/HeaderMenuTitle.jsx';
// v52.48.5.44.88 공지사항 목록·상세·이미지 팝업
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import DashboardToast from '../components/DashboardToast.jsx';
import DashboardWorkforce from '../components/DashboardWorkforce.jsx';
import DashboardWeeklyProgress from '../components/DashboardWeeklyProgress.jsx';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  LinearProgress,
  MenuItem,
  Paper,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import PublicOutlinedIcon from '@mui/icons-material/PublicOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import ProfilePhoto from '../components/ProfilePhoto.jsx';
import DashboardWorkSummary from '../components/DashboardWorkSummary.jsx';
import MainProcessSettingsDialog from '../components/MainProcessSettingsDialog.jsx';
import MainToolbar from '../components/MainToolbar.jsx';
import './MainDashboard.css';
import { getMainCalendarDays } from '../utils/mainCalendarDays.js';
import { supabase } from '../supabaseClient';
import { dashboardRead } from '../utils/dashboardReads.js';
import { monthReports } from '../utils/dashboardMonth.js';
import { hasMeaningfulDailyReport } from '../utils/dashboardReportTasks.js';
import { normalizeWorkforceDate } from '../utils/workforceSummary.js';
import { getProjectCellKeys } from '../utils/buildingUnits.js';
import MainWorkAlertDialog from './MainWorkAlertDialog.jsx';
import KoreanDatePicker from '../components/KoreanDatePicker.jsx';
import SystemNoticeDetailDialog from '../components/SystemNoticeDialog.jsx';
import { mainDialogTypography } from '../components/mainDialogTypography.js';
import {
  SYSTEM_NOTICE_BUCKET,
  fetchSystemNotices,
  formatSystemNoticeDate,
  getSystemNoticeImageUrl,
  normalizeSystemNotice,
} from '../utils/systemNotices.js';

const MAIN_PROGRESS_CACHE = new Map();
const MAIN_NOTICE_CACHE_KEY = 'system-notices';
const MAIN_NOTICE_CACHE = new Map();
const PROGRESS_CACHE_TTL_MS = 5 * 60 * 1000;
const NOTICE_CACHE_TTL_MS = 5 * 60 * 1000;

const EMPTY_CALENDAR_ISSUE_ACCESS = {
  can_write: false,
  can_share_all_projects: false,
};

const getCachedValue = (cache, key, ttlMs) => {
  const cached = cache.get(key);

  if (!cached) return null;

  if (Date.now() - cached.savedAt > ttlMs) {
    return null;
  }

  return cached.value;
};

const setCachedValue = (cache, key, value) => {
  cache.set(key, {
    value,
    savedAt: Date.now(),
  });
};

const getProgressChangedAt = (projectName) => {
  try {
    return Number(
      window.sessionStorage.getItem(
        `main-progress-changed:${projectName}`,
      ) || 0,
    );
  } catch {
    return 0;
  }
};

const LEGACY_PROJECT_SCHEDULES = {
  '한라건설 용인금어지구': {
    startDate: '2025-06-30',
    endDate: '2026-12-31',
  },
  '현대건설 용인마크밸리': {
    startDate: '2025-10-31',
    endDate: '2027-12-07',
  },
  '대우건설 용인현장': {
    startDate: '2026-04-15',
    endDate: '2028-02-29',
  },
};

const formatProjectScheduleDate = (
  value,
) => {
  const text = String(value || '').trim();

  if (!text) return '';

  const normalized =
    text.replace(/\./g, '-');
  const matched =
    normalized.match(
      /^(\d{4})-(\d{2})-(\d{2})$/,
    );

  if (!matched) return '';

  return [
    matched[1],
    matched[2],
    matched[3],
  ].join('.');
};

const getLegacyProjectSchedule = (
  projectName,
) => {
  const schedule =
    LEGACY_PROJECT_SCHEDULES[
      projectName
    ] || {};

  return {
    startDate:
      formatProjectScheduleDate(
        schedule.startDate,
      ) || '일정 미등록',
    endDate:
      formatProjectScheduleDate(
        schedule.endDate,
      ) || '일정 미등록',
  };
};

const DEFAULT_NOTICES = [
  {
    id: 1,
    updated_at: '2026-07-14T00:00:00+09:00',
    category: '공지',
    title: '공사관리 시스템 테스트운영을 시작합니다.',
    content:
      '현장별 공사일보, 공정 진척, 업무 보고 기능을 순차적으로 적용합니다.',
  },
  {
    id: 2,
    updated_at: '2026-07-14T00:00:00+09:00',
    category: '안내',
    title: '계정 및 권한 관련 안내',
    content:
      '로그인 계정과 현장 권한에 문제가 있는 경우 최고관리자에게 문의해주세요.',
  },
  {
    id: 3,
    updated_at: '2026-07-14T00:00:00+09:00',
    category: '업데이트',
    title: '관리자 전체 현장 Dashboard 적용',
    content:
      '관리자와 최고관리자는 전체 현장의 금일 출력과 공정 현황을 확인할 수 있습니다.',
  },
];

const NOTICE_CATEGORIES = ['공지', '안내', '업데이트'];

const createEmptyNoticeDraft = () => ({
  id: '',
  category: '공지',
  title: '',
  summary: '',
  content: '',
  image_paths: [],
  published_at: '',
});

const formatNoticeDate = (value) => {
  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value).slice(0, 10).replace(/-/g, '.');
  }

  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(date)
    .replace(/\. /g, '.')
    .replace(/\.$/, '');
};

const pad2 = (value) => String(value).padStart(2, '0');

const createIsoDate = (year, monthIndex, day) =>
  `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;

const getMonthBounds = (year, monthIndex) => ({
  firstDate: createIsoDate(year, monthIndex, 1),
  lastDate: createIsoDate(
    year,
    monthIndex,
    new Date(year, monthIndex + 1, 0).getDate(),
  ),
});

const getKoreaDateParts = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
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
  };
};

const fetchProgressSummary = async (projectName, active) => {
  const { data, error } = await dashboardRead(
    () => supabase.rpc('main_get_progress_summary', { p_project_name: projectName }),
    { priority: true, active },
  );
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error('공정 집계 응답을 확인할 수 없습니다.');
  return data.map(row => ({
    process_type: row.process_type,
    completed_count: Number(row.completed_count || 0),
  }));
};

const getProcessState = (percentage) => {
  if (percentage >= 100) {
    return {
      label: '완료',
      color: '#15803d',
      bgcolor: '#dcfce7',
    };
  }

  if (percentage > 0) {
    return {
      label: '진행중',
      color: '#0369a1',
      bgcolor: '#e0f2fe',
    };
  }

  return {
    label: '작업전',
    color: '#64748b',
    bgcolor: '#f1f5f9',
  };
};

function ProgressSummaryCard({ percentage, failed, totalCount, processCount }) {
  return (
    <div className="field-measures">
      <div className="main-card-progress">
        <div>전체 진행률 <strong aria-live="polite">
          {percentage === null ? (failed ? '조회 오류' : '조회 중') : percentage.toFixed(2) + '%'}
        </strong></div>
        {!(failed && percentage === null) && <LinearProgress aria-label="전체 진행률"
          variant={percentage === null ? 'indeterminate' : 'determinate'} value={Math.min(100, percentage || 0)} />}
      </div>
      <div>관리 세대<strong>{totalCount.toLocaleString()} <small>세대</small></strong></div>
      <div>관리 공정<strong>{processCount} <small>개</small></strong></div>
    </div>
  );
}

function NoticePanel({ notices, canEdit, onEdit, onOpen }) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(notices.length / 5));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleNotices = notices.slice(currentPage * 5, currentPage * 5 + 5);
  const categoryLength = Math.max(4, ...notices.map((notice) => Array.from(notice.category || '').length));
  return (
    <Paper
      className="main-card main-card-notices"
      variant="outlined"
      sx={{
        minHeight: 300,
        p: 1.5,
        borderColor: '#cbd5e1',
        bgcolor: '#ffffff',
        boxShadow: '0 3px 12px rgba(15, 23, 42, 0.04)',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.7,
          pb: 1,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.7,
            minWidth: 0,
          }}
        >
          <CampaignOutlinedIcon
            sx={{ color: '#2563eb', fontSize: 21 }}
          />
          <Typography
            sx={{
              color: '#0f172a',
              fontSize: 16,
              fontWeight: 700,
            }}
          >
            공지사항
          </Typography>
        </Box>

        {canEdit && (
          <Tooltip title="공지사항 수정">
            <IconButton
              size="small"
              aria-label="공지사항 수정"
              onClick={(event) => {
                event.stopPropagation();
                onEdit?.();
              }}
              sx={{
                ml: 'auto',
                width: 28,
                height: 28,
                color: '#2563eb',
                border: '1px solid #bfdbfe',
                bgcolor: '#eff6ff',
                '&:hover': {
                  bgcolor: '#dbeafe',
                },
              }}
            >
              <EditOutlinedIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>

      <Box
        className="main-notice-list"
        sx={{
          mt: 0.6,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {visibleNotices.map((notice, index) => (
          <Box
            key={notice.id}
            component="button"
            className="main-notice-row"
            type="button"
            onClick={() => onOpen?.(notice.id)}
            sx={{
              width: '100%',
              py: 1.15,
              px: 0.4,
              display: 'block',
              textAlign: 'left',
              color: 'inherit',
              font: 'inherit',
              borderTop: 0,
              borderLeft: 0,
              borderRight: 0,
              bgcolor: 'transparent',
              cursor: 'pointer',
              borderBottom:
                index === visibleNotices.length - 1
                  ? 'none'
                  : '1px solid #eef2f7',
              '&:hover': {
                bgcolor: '#f8fbff',
              },
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
              }}
            >
              <Chip
                label={notice.category}
                size="small"
                sx={{
                  height: 20,
                  width: `calc(${categoryLength}em + 16px)`,
                  color:
                    notice.category === '공지'
                      ? '#1d4ed8'
                      : notice.category === '업데이트'
                        ? '#047857'
                        : '#7c3aed',
                  bgcolor:
                    notice.category === '공지'
                      ? '#dbeafe'
                      : notice.category === '업데이트'
                        ? '#d1fae5'
                        : '#ede9fe',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              />
            </Box>

            <Typography
              className="main-notice-title"
              title={notice.title}
              sx={{
                mt: 0.55,
                color: '#1e293b',
                fontSize: 14,
                fontWeight: 700,
              }}
            >
              {notice.title}
            </Typography>

            <Typography
              className="main-notice-date"
              sx={{
                mt: 0.35,
                color: '#94a3b8',
                fontSize: 12,
                textAlign: 'right',
              }}
            >
              {formatNoticeDate(notice.published_at || notice.updated_at)}
            </Typography>
          </Box>
        ))}
        {!visibleNotices.length && (
          <Typography sx={{ py: 4, fontSize: 13, textAlign: 'center', color: 'var(--erp-muted)' }}>
            등록된 공지사항이 없습니다.
          </Typography>
        )}
      </Box>
      {pageCount > 1 && <Box className="main-notice-pagination" sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 1, mt: 1 }}>
        <IconButton size="small" aria-label="공지사항 이전 페이지" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeftIcon /></IconButton>
        <Typography sx={{ fontSize: 12, color: '#64748b' }} aria-live="polite">{currentPage + 1} / {pageCount}</Typography>
        <IconButton size="small" aria-label="공지사항 다음 페이지" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}><ChevronRightIcon /></IconButton>
      </Box>}
    </Paper>
  );
}

function NoticeManageDialog({
  open,
  notices,
  draft,
  imageFiles,
  saving,
  errorMessage,
  onSelect,
  onNew,
  onChange,
  onAddImages,
  onRemoveImage,
  onRemoveNewImage,
  onClose,
  onSave,
}) {
  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth="lg"
      slotProps={{
        paper: {
          sx: {
            height: { xs: '92vh', md: '82vh' },
            maxHeight: { xs: '92vh', md: '820px' },
          },
        },
      }}
    >
      <DialogTitle
        sx={{
          pb: 1,
          fontSize: '1.05rem',
          fontWeight: 900,
        }}
      >
        공지사항 관리
      </DialogTitle>

      <DialogContent dividers sx={{ p: 0, minHeight: 0, overflow: 'hidden' }}>
        <Box
          sx={{
            height: '100%',
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '300px minmax(0, 1fr)' },
            gridTemplateRows: { xs: '210px minmax(0, 1fr)', md: '1fr' },
          }}
        >
          <Box
            sx={{
              minHeight: 0,
              overflowY: 'auto',
              p: 1.25,
              bgcolor: '#f8fafc',
              borderRight: { md: '1px solid #e2e8f0' },
              borderBottom: { xs: '1px solid #e2e8f0', md: 'none' },
            }}
          >
            <Button
              fullWidth
              variant="contained"
              startIcon={<AddOutlinedIcon />}
              onClick={onNew}
              disabled={saving}
              sx={{
                mb: 1,
                justifyContent: 'flex-start',
                fontWeight: 900,
              }}
            >
              새 공지 작성
            </Button>

            {notices.map((notice) => {
              const selected = String(draft?.id) === String(notice.id);
              return (
                <Paper
                  key={notice.id}
                  component="button"
                  type="button"
                  variant="outlined"
                  onClick={() => onSelect(notice)}
                  disabled={saving}
                  sx={{
                    width: '100%',
                    mb: 0.7,
                    p: 1,
                    display: 'block',
                    textAlign: 'left',
                    font: 'inherit',
                    cursor: 'pointer',
                    borderColor: selected ? '#60a5fa' : '#e2e8f0',
                    bgcolor: selected ? '#eff6ff' : '#ffffff',
                  }}
                >
                  <Typography noWrap sx={{ color: '#1e293b', fontSize: '0.75rem', fontWeight: 900 }}>
                    {notice.title}
                  </Typography>
                  <Typography sx={{ mt: 0.35, color: '#94a3b8', fontSize: 12 }}>
                    {formatSystemNoticeDate(notice.published_at || notice.updated_at)}
                  </Typography>
                </Paper>
              );
            })}
          </Box>

          <Box sx={{ minWidth: 0, minHeight: 0, overflowY: 'auto', p: { xs: 1.5, md: 2.5 } }}>
            <Typography
              sx={{
                mb: 1.5,
                color: '#334155',
                fontSize: '0.82rem',
                fontWeight: 900,
              }}
            >
              {draft?.id ? '공지 수정' : '새 공지 작성'}
            </Typography>

            {errorMessage && (
              <Alert severity="error" sx={{ mb: 1.5 }}>
                {errorMessage}
              </Alert>
            )}

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '130px minmax(0, 1fr)' },
                gap: 1.2,
              }}
            >
              <TextField
                select
                size="small"
                label="분류"
                value={draft?.category || '공지'}
                disabled={saving}
                onChange={(event) => onChange('category', event.target.value)}
              >
                {NOTICE_CATEGORIES.map((category) => (
                  <MenuItem key={category} value={category}>
                    {category}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                size="small"
                label="제목"
                value={draft?.title || ''}
                disabled={saving}
                inputProps={{ maxLength: 120 }}
                onChange={(event) => onChange('title', event.target.value)}
              />

              <TextField
                multiline
                minRows={2}
                label="목록에 표시할 간략 내용"
                value={draft?.summary || ''}
                disabled={saving}
                inputProps={{ maxLength: 500 }}
                onChange={(event) => onChange('summary', event.target.value)}
                sx={{
                  gridColumn: { xs: 'auto', sm: '1 / -1' },
                }}
              />

              <TextField
                multiline
                minRows={7}
                label="상세 내용"
                value={draft?.content || ''}
                disabled={saving}
                inputProps={{ maxLength: 10000 }}
                onChange={(event) => onChange('content', event.target.value)}
                sx={{
                  gridColumn: { xs: 'auto', sm: '1 / -1' },
                }}
              />
            </Box>

            <Box sx={{ mt: 1.5, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Button
                component="label"
                variant="outlined"
                size="small"
                startIcon={<AddPhotoAlternateOutlinedIcon />}
                disabled={saving || ((draft?.image_paths?.length || 0) + imageFiles.length >= 5)}
              >
                이미지 추가
                <input
                  hidden
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  onChange={onAddImages}
                />
              </Button>
              <Typography sx={{ color: '#64748b', fontSize: 12 }}>
                최대 5장 · 장당 8MB 이하
              </Typography>
            </Box>

            {((draft?.image_paths?.length || 0) > 0 || imageFiles.length > 0) && (
              <Box
                sx={{
                  mt: 1.2,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
                  gap: 1,
                }}
              >
                {(draft?.image_paths || []).map((path) => (
                  <Box key={path} sx={{ position: 'relative', border: '1px solid #e2e8f0', borderRadius: 1, overflow: 'hidden' }}>
                    <Box component="img" src={getSystemNoticeImageUrl(path)} alt="기존 공지 첨부" sx={{ display: 'block', width: '100%', height: 105, objectFit: 'cover' }} />
                    <IconButton
                      size="small"
                      aria-label="기존 이미지 제거"
                      onClick={() => onRemoveImage(path)}
                      disabled={saving}
                      sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'rgba(255,255,255,0.92)', '&:hover': { bgcolor: '#ffffff' } }}
                    >
                      <DeleteOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                ))}

                {imageFiles.map((file, index) => (
                  <Box key={`${file.name}-${file.lastModified}-${index}`} sx={{ position: 'relative', p: 1, minHeight: 105, border: '1px solid #bfdbfe', borderRadius: 1, bgcolor: '#eff6ff' }}>
                    <Typography sx={{ pr: 3, color: '#1e3a8a', fontSize: 12, fontWeight: 800, overflowWrap: 'anywhere' }}>
                      {file.name}
                    </Typography>
                    <Typography sx={{ mt: 0.5, color: '#64748b', fontSize: 12 }}>
                      {(file.size / 1024 / 1024).toFixed(2)}MB · 저장 예정
                    </Typography>
                    <IconButton
                      size="small"
                      aria-label="새 이미지 제거"
                      onClick={() => onRemoveNewImage(index)}
                      disabled={saving}
                      sx={{ position: 'absolute', top: 4, right: 4 }}
                    >
                      <DeleteOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        <Button onClick={onClose} disabled={saving}>
          취소
        </Button>
        <Button
          variant="contained"
          onClick={onSave}
          disabled={saving}
        >
          {saving ? '저장 중...' : '저장'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function CalendarIssueEditDialog({
  open,
  draft,
  saving,
  canShareAllProjects,
  minDate,
  maxDate,
  onChange,
  onClose,
  onSave,
}) {
  const isEdit = Boolean(draft?.id);

  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      sx={mainDialogTypography}
    >
      <DialogTitle
        sx={{
          pb: 1,
          fontSize: '1.05rem',
          fontWeight: 900,
        }}
      >
        {isEdit ? '주요일정 수정' : '주요일정 등록'}
      </DialogTitle>

      <DialogContent dividers>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 1.4,
          }}
        >
          <KoreanDatePicker
            size="small"
            label="일정 일자"
            value={draft?.issueDate || ''}
            disabled={saving}
            minDate={minDate}
            maxDate={maxDate}
            onChange={(value) => onChange('issueDate', value)}
          />

          <TextField
            multiline
            minRows={3}
            label="주요일정 내용"
            placeholder="예: 위험성평가 회의, 공정회의, 자재 반입 일정"
            value={draft?.content || ''}
            disabled={saving}
            inputProps={{ maxLength: 1000 }}
            helperText={`${String(draft?.content || '').length}/1000`}
            onChange={(event) =>
              onChange('content', event.target.value)
            }
          />

          {canShareAllProjects ? (
            <Box
              sx={{
                px: 1.2,
                py: 0.8,
                border: '1px solid #bfdbfe',
                borderRadius: 1.2,
                bgcolor: '#eff6ff',
              }}
            >
              <FormControlLabel
                control={(
                  <Checkbox
                    size="small"
                    checked={Boolean(draft?.shareAllProjects)}
                    disabled={saving}
                    onChange={(event) =>
                      onChange(
                        'shareAllProjects',
                        event.target.checked,
                      )
                    }
                  />
                )}
                label="전체현장에 공유"
                sx={{
                  m: 0,
                  '& .MuiFormControlLabel-label': {
                    color: '#1e3a8a',
                    fontSize: '0.88rem',
                    fontWeight: 900,
                  },
                }}
              />
              <Typography
                sx={{
                  ml: 4,
                  color: '#64748b',
                  fontSize: '0.88rem',
                  lineHeight: 1.85,
                }}
              >
                체크하면 한 현장에서 등록한 일정이 모든 현장의 Main 캘린더에 표시됩니다.
              </Typography>
            </Box>
          ) : null}
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        <Button onClick={onClose} disabled={saving}>
          취소
        </Button>
        <Button
          variant="contained"
          onClick={onSave}
          disabled={saving}
        >
          {saving ? '저장 중...' : '저장'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function CalendarIssueDetailDialog({
  open,
  issueDate,
  issues,
  onClose, onCreate, onEdit, onDelete,
}) {
  const [year, month, day] = String(issueDate || '').split('-');

  return (
    <Dialog className="erp-dialog" open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {year && month && day
          ? `${year}년 ${Number(month)}월 ${Number(day)}일 주요일정`
          : '주요일정'}
      </DialogTitle>

      <DialogContent dividers>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
          }}
        >
          {issues.map((issue) => (
            <Box
              key={issue.id}
              sx={{
                p: 1.4,
                border: '1px solid #e2e8f0',
                borderRadius: 1.4,
                bgcolor: issue.share_all_projects
                  ? '#f8faff'
                  : '#ffffff',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 0.6,
                }}
              >
                <Chip
                  size="small"
                  label={
                    issue.share_all_projects
                      ? '전체현장'
                      : '현장'
                  }
                  icon={
                    issue.share_all_projects
                      ? <PublicOutlinedIcon />
                      : undefined
                  }
                  sx={{
                    height: 22,
                    color: issue.share_all_projects
                      ? '#1d4ed8'
                      : '#047857',
                    bgcolor: issue.share_all_projects
                      ? '#dbeafe'
                      : '#d1fae5',
                    fontSize: 12,
                    fontWeight: 900,
                    '& .MuiChip-icon': {
                      color: 'inherit',
                      fontSize: 14,
                    },
                  }}
                />

                <Typography
                  sx={{
                    color: '#64748b',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {issue.project_name || '현장 미상'}
                </Typography>
                {issue.can_edit && <Box sx={{ ml: 'auto', display: 'flex', gap: 0.5 }}>
                  <IconButton size="small" aria-label="일정 수정" onClick={() => onEdit(issue)}><EditOutlinedIcon fontSize="small" /></IconButton>
                  <IconButton size="small" aria-label="일정 삭제" color="error" onClick={() => onDelete(issue)}><DeleteOutlinedIcon fontSize="small" /></IconButton>
                </Box>}
              </Box>

              <Typography
                sx={{
                  mt: 1,
                  color: '#1e293b',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  lineHeight: 1.6,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {issue.content}
              </Typography>

              <Box
                sx={{
                  mt: 1,
                  pt: 0.8,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1,
                  borderTop: '1px solid #f1f5f9',
                }}
              >
                <Typography
                  sx={{
                    color: '#64748b',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  작성자 · {issue.author_name || '작성자 미상'}
                </Typography>

                <Typography
                  sx={{
                    color: '#94a3b8',
                    fontSize: 12,
                  }}
                >
                  수정일 · {formatNoticeDate(issue.updated_at)}
                </Typography>
              </Box>
            </Box>
          ))}
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        {onCreate && <Button variant="outlined" onClick={onCreate}>일정 추가</Button>}
        <Button onClick={onClose}>닫기</Button>
      </DialogActions>
    </Dialog>
  );
}

function CalendarPanel({
  viewYear, viewMonth, handlePrevMonth, handleNextMonth, reportDates,
  issues, issuesLoading, issuesErrorMessage, canWriteIssues,
  onCreateIssue, onEditIssue, onDeleteIssue,
}) {
  const [selectedDate, setSelectedDate] = useState('');
  const today = getKoreaDateParts();
  const cells = getMainCalendarDays(viewYear, viewMonth);
  const byDate = new Map();
  for (const issue of issues) {
    const date = String(issue.issue_date || '').slice(0, 10);
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(issue);
  }
  const selected = byDate.get(selectedDate) || [];
  const close = () => setSelectedDate('');
  return (
    <Paper className="main-card main-card-calendar" variant="outlined">
      <header className="field-panel-head">
        <h2><CalendarMonthOutlinedIcon />현장 일정</h2>
        <IconButton size="small" aria-label="이전 달" onClick={handlePrevMonth}><ChevronLeftIcon /></IconButton>
        <strong aria-live="polite">{viewYear}년 {viewMonth + 1}월</strong>
        <IconButton size="small" aria-label="다음 달" onClick={handleNextMonth}><ChevronRightIcon /></IconButton>
        {canWriteIssues && <Tooltip title="일정 등록"><IconButton size="small" aria-label="일정 등록"
          onClick={() => onCreateIssue()}><AddOutlinedIcon /></IconButton></Tooltip>}
      </header>
      <div className="field-calendar" style={{ gridTemplateRows: 'auto repeat(' + cells.length / 7 + ', minmax(0, 1fr))' }}>
        {Array.from('일월화수목금토').map(d => <strong key={d}>{d}</strong>)}
        {cells.map(({ year, month, day, inMonth }) => {
          const date = createIsoDate(year, month, day);
          const hasReport = inMonth && reportDates.has(date);
          const count = inMonth ? byDate.get(date)?.length || 0 : 0;
          const isToday = today.year === year && today.month === month + 1 && today.day === day;
          const enabled = inMonth && (count > 0 || canWriteIssues);
          const Tag = enabled ? 'button' : 'span';
          const action = count ? '주요일정 보기' : canWriteIssues && inMonth ? '일정 등록' : '';
          const label = [year + '년', (month + 1) + '월', day + '일', action, hasReport && '출력일보 등록'].filter(Boolean).join(' ');
          return <Tag key={date} className="field-day" data-other={!inMonth || undefined}
            type={enabled ? 'button' : undefined} aria-label={label} aria-current={isToday ? 'date' : undefined}
            onClick={enabled ? () => count ? setSelectedDate(date) : onCreateIssue(date) : undefined}>
            <span>{day}</span>
            <span className="field-marks">{hasReport && <i />}{count > 0 && <i className="is-issue" />}</span>
          </Tag>;
        })}
      </div>
      <div className="field-calendar-key" role="status">
        {issuesErrorMessage || (issuesLoading ? '일정 조회 중' : <><i />출력일보<i className="is-issue" />주요일정</>)}
      </div>
      <CalendarIssueDetailDialog open={Boolean(selectedDate) && selected.length > 0}
        issueDate={selectedDate} issues={selected} onClose={close}
        onCreate={canWriteIssues ? () => { close(); onCreateIssue(selectedDate); } : null}
        onEdit={issue => { close(); onEditIssue(issue); }}
        onDelete={async issue => { if (await onDeleteIssue(issue) && selected.length === 1) close(); }} />
    </Paper>
  );
}

function MainProcessPanel({
  processStats,
  loading,
  onRefresh,
  preferenceKey,
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [selectedProcesses, setSelectedProcesses] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem(preferenceKey));
      return Array.isArray(value) ? value.filter((name) => typeof name === 'string') : null;
    } catch { return null; }
  });
  const visibleProcesses = selectedProcesses === null ? processStats : processStats.filter((process) => selectedProcesses.includes(process.name));
  return (
    <Paper
      className="main-card main-card-processes"
      variant="outlined"
      sx={{
        p: 1.5,
        borderColor: '#cbd5e1',
        bgcolor: '#ffffff',
        boxShadow: '0 3px 12px rgba(15, 23, 42, 0.04)',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          pb: 1,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.7,
          }}
        >
          <TrendingUpOutlinedIcon
            sx={{ color: '#0f766e', fontSize: 21 }}
          />
          <Typography
            sx={{
              color: '#0f172a',
              fontSize: 16,
              fontWeight: 700,
            }}
          >
            공정별 진행률
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', flexShrink: 0 }}>
        <Button size="small" onClick={() => setShowAll(true)} disabled={!visibleProcesses.length}>전체 {visibleProcesses.length}개</Button>
        <Tooltip title="공정현황 새로고침">
          <span>
            <IconButton
              size="small"
              onClick={onRefresh}
              disabled={loading}
              aria-label="공정현황 새로고침"
            >
              {loading ? (
                <CircularProgress size={17} />
              ) : (
                <RefreshIcon fontSize="small" />
              )}
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="표시할 공정 선택">
          <IconButton aria-label="표시할 공정 선택" onClick={() => setSettingsOpen(true)}><SettingsOutlinedIcon fontSize="small" /></IconButton>
        </Tooltip>
        </Box>
      </Box>

      {settingsOpen && <MainProcessSettingsDialog names={processStats.map((process) => process.name)} selected={selectedProcesses}
        onClose={() => setSettingsOpen(false)} onSave={(names) => {
          localStorage.setItem(preferenceKey, JSON.stringify(names));
          setSelectedProcesses(names); setSettingsOpen(false);
        }} />}

      <div className="field-progress-list">
        {visibleProcesses.length === 0 && <span>표시할 공정을 설정에서 선택해 주세요.</span>}
        {visibleProcesses.slice(0, 6).map(process => {
          const label = process.name + ' · ' + getProcessState(process.percentage).label + ' · ' +
            process.completed.toLocaleString() + ' / ' + process.total.toLocaleString() + '세대';
          return <Tooltip key={process.name} title={label}>
            <button type="button" onClick={() => setShowAll(true)} aria-label={label + ' 상세 보기'}>
              <span>{process.name}</span>
              <LinearProgress variant="determinate" value={Math.min(process.percentage, 100)} aria-label={process.name}
                color={process.percentage >= 100 ? 'success' : 'primary'} />
              <b>{process.percentage.toFixed(2)}%</b>
            </button>
          </Tooltip>;
        })}
      </div>
      <Dialog className="erp-dialog" open={showAll} onClose={() => setShowAll(false)} fullWidth maxWidth="sm">
        <DialogTitle>공정별 진행률</DialogTitle>
        <DialogContent dividers>
          <table className="field-details"><thead><tr><th>공정</th><th>상태</th><th>완료 / 전체 세대</th><th>진행률</th></tr></thead>
            <tbody>{visibleProcesses.map(process => <tr key={process.name}>
              <td>{process.name}</td><td>{getProcessState(process.percentage).label}</td>
              <td>{process.completed.toLocaleString()} / {process.total.toLocaleString()}</td>
              <td>{process.percentage.toFixed(2)}%</td>
            </tr>)}</tbody>
          </table>
        </DialogContent>
        <DialogActions><Button onClick={() => setShowAll(false)}>닫기</Button></DialogActions>
      </Dialog>
    </Paper>
  );
}

export default function MainDashboard({
  headerContainer = null,
  projectName = '',
  userName = '',
  userId = '',
  canViewWeekly = false,
  canViewDaily = false,
  canViewWorkforce = false,
  canViewProgress = false,
  canViewContract = false,
  canViewProposal = false,
  canViewApprovals = false,
  userPosition = '',
  userRole = '담당자',
  buildingConfigs = {},
  processOptions = [],
  setupReady,
  setupError,
  retrySetup,
  viewYear,
  viewMonth,
  handlePrevMonth,
  handleNextMonth,
  onNavigate,
  workAlertOpen = false,
  onCloseWorkAlert,
}) {
  const [progressSummaryRows, setProgressSummaryRows] = useState(null);
  const [reportDates, setReportDates] = useState(new Set());
  const [
    projectSchedule,
    setProjectSchedule,
  ] = useState(() =>
    getLegacyProjectSchedule(
      projectName,
    ),
  );
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [notices, setNotices] = useState(DEFAULT_NOTICES);
  const noticeRequestRef = useRef(null);
  const [noticeViewerOpen, setNoticeViewerOpen] = useState(false);
  const [selectedNoticeId, setSelectedNoticeId] = useState('');
  const [noticeDialogOpen, setNoticeDialogOpen] =
    useState(false);
  const [noticeAdminRows, setNoticeAdminRows] = useState([]);
  const [noticeDraft, setNoticeDraft] = useState(
    createEmptyNoticeDraft,
  );
  const [noticeImageFiles, setNoticeImageFiles] = useState([]);
  const [noticeSaving, setNoticeSaving] = useState(false);
  const [noticeErrorMessage, setNoticeErrorMessage] =
    useState('');
  const [calendarIssues, setCalendarIssues] = useState([]);
  const [calendarIssueAccess, setCalendarIssueAccess] =
    useState(EMPTY_CALENDAR_ISSUE_ACCESS);
  const [calendarIssuesLoading, setCalendarIssuesLoading] =
    useState(false);
  const [calendarIssuesErrorMessage, setCalendarIssuesErrorMessage] =
    useState('');
  const [calendarIssueDialogOpen, setCalendarIssueDialogOpen] =
    useState(false);
  const [calendarIssueDraft, setCalendarIssueDraft] = useState({
    id: null,
    issueDate: '',
    content: '',
    shareAllProjects: false,
  });
  const [calendarIssueSaving, setCalendarIssueSaving] =
    useState(false);
  const [toast, setToast] = useState({
    open: false,
    severity: 'success',
    message: '',
  });
  const progressRequestIdRef = useRef(0);
  const calendarRequestIdRef = useRef(0);
  const progressCacheKey = JSON.stringify([userId, projectName]);

  const isSuperAdmin = userRole === '최고관리자';
  const dashboardTitle = userRole === '담당자' ? '담당 현장 Dashboard' : '현장별 업무';

  const loadProjectSchedule =
    useCallback(async () => {
      if (!projectName) {
        setProjectSchedule({
          startDate: '일정 미등록',
          endDate: '일정 미등록',
        });
        return;
      }

      const fallback =
        getLegacyProjectSchedule(
          projectName,
        );

      try {
        const { data, error } =
          await dashboardRead(() => supabase
            .from('project_registry')
            .select(
              'start_date, end_date',
            )
            .eq(
              'project_name',
              projectName,
            )
            .limit(1));

        if (error) throw error;

        const configs = (
          Array.isArray(data)
            ? data
            : []
        )
          .map(
            (row) =>
              ({ projectStartDate: row.start_date, projectEndDate: row.end_date }),
          )
          .filter(Boolean);

        const configuredStartDate =
          configs
            .map((config) =>
              formatProjectScheduleDate(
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
              formatProjectScheduleDate(
                config.projectEndDate ||
                  config.project_end_date ||
                  config.endDate ||
                  config.end_date,
              ),
            )
            .find(Boolean);

        setProjectSchedule({
          startDate:
            configuredStartDate ||
            fallback.startDate,
          endDate:
            configuredEndDate ||
            fallback.endDate,
        });
      } catch (error) {
        console.error(
          'Main 현장 공사기간 조회 오류:',
          error,
        );
        setProjectSchedule(
          fallback,
        );
      }
    }, [projectName]);

  useEffect(() => {
    loadProjectSchedule();

    const handleProjectRegistryChanged = (
      event,
    ) => {
      const changedProjectName =
        String(
          event?.detail
            ?.projectName || '',
        ).trim();

      if (
        changedProjectName &&
        changedProjectName !==
          projectName
      ) {
        return;
      }

      loadProjectSchedule();
    };

    window.addEventListener(
      'project-registry-changed',
      handleProjectRegistryChanged,
    );

    return () => {
      window.removeEventListener(
        'project-registry-changed',
        handleProjectRegistryChanged,
      );
    };
  }, [
    loadProjectSchedule,
    projectName,
  ]);

  const calendarMonthBounds = useMemo(
    () => getMonthBounds(viewYear, viewMonth),
    [viewMonth, viewYear],
  );

  const loadNotices = useCallback(async ({ force = false } = {}) => {
    const cachedNotices = getCachedValue(
      MAIN_NOTICE_CACHE,
      MAIN_NOTICE_CACHE_KEY,
      NOTICE_CACHE_TTL_MS,
    );

    if (!force && cachedNotices) {
      setNotices(cachedNotices);
      return;
    }

    if (!noticeRequestRef.current) {
      noticeRequestRef.current = fetchSystemNotices().finally(() => { noticeRequestRef.current = null; });
    }
    const data = await noticeRequestRef.current;
    setCachedValue(
      MAIN_NOTICE_CACHE,
      MAIN_NOTICE_CACHE_KEY,
      data,
    );
    setNotices(data);
  }, []);

  useEffect(() => {
    loadNotices().catch((error) => {
      console.error('Main 공지사항 조회 오류:', error);
    });
  }, [loadNotices]);

  const handleOpenNoticeViewer = (noticeId) => {
    setSelectedNoticeId(noticeId || notices[0]?.id || '');
    setNoticeViewerOpen(true);
  };

  const handleSelectNoticeDraft = (notice) => {
    setNoticeDraft(normalizeSystemNotice(notice));
    setNoticeImageFiles([]);
    setNoticeErrorMessage('');
  };

  const handleNewNoticeDraft = () => {
    setNoticeDraft(createEmptyNoticeDraft());
    setNoticeImageFiles([]);
    setNoticeErrorMessage('');
  };

  const handleOpenNoticeEditor = () => {
    if (!isSuperAdmin) return;

    const nextRows = notices.map(normalizeSystemNotice);
    setNoticeAdminRows(nextRows);
    setNoticeDraft(
      nextRows[0] || createEmptyNoticeDraft(),
    );
    setNoticeImageFiles([]);
    setNoticeErrorMessage('');
    setNoticeDialogOpen(true);
  };

  const handleChangeNoticeDraft = (field, value) => {
    setNoticeDraft((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const handleAddNoticeImages = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';

    const invalidType = files.find(
      (file) => !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type),
    );
    if (invalidType) {
      setNoticeErrorMessage('JPG, PNG, WEBP, GIF 이미지만 첨부할 수 있습니다.');
      return;
    }

    const oversized = files.find((file) => file.size > 8 * 1024 * 1024);
    if (oversized) {
      setNoticeErrorMessage(`이미지는 장당 8MB 이하여야 합니다: ${oversized.name}`);
      return;
    }

    const availableCount = Math.max(
      0,
      5 - (noticeDraft.image_paths?.length || 0) - noticeImageFiles.length,
    );
    if (files.length > availableCount) {
      setNoticeErrorMessage('공지 이미지에는 최대 5장까지 첨부할 수 있습니다.');
      return;
    }

    setNoticeImageFiles((previous) => [...previous, ...files]);
    setNoticeErrorMessage('');
  };

  const handleSaveNotice = async () => {
    if (!isSuperAdmin || noticeSaving) return;

    const prepared = {
      ...noticeDraft,
      category: String(noticeDraft.category || '').trim(),
      title: String(noticeDraft.title || '').trim(),
      summary: String(noticeDraft.summary || '').trim(),
      content: String(noticeDraft.content || '').trim(),
      image_paths: Array.isArray(noticeDraft.image_paths)
        ? noticeDraft.image_paths.filter(Boolean)
        : [],
    };

    if (!prepared.category || !prepared.title || !prepared.summary || !prepared.content) {
      setNoticeErrorMessage(
        '분류, 제목, 간략 내용, 상세 내용을 모두 입력해주세요.',
      );
      return;
    }

    setNoticeSaving(true);
    setNoticeErrorMessage('');

    const noticeId = prepared.id || window.crypto.randomUUID();
    const uploadedPaths = [];
    const original = noticeAdminRows.find(
      (notice) => String(notice.id) === String(prepared.id),
    );
    const originalPaths = original?.image_paths || [];
    const removedPaths = originalPaths.filter(
      (path) => !prepared.image_paths.includes(path),
    );

    try {
      for (const [index, file] of noticeImageFiles.entries()) {
        const extension = String(file.name || '')
          .split('.')
          .pop()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '') || 'jpg';
        const path = `${noticeId}/${Date.now()}-${index}-${window.crypto.randomUUID().slice(0, 8)}.${extension}`;
        const uploadResult = await supabase.storage
          .from(SYSTEM_NOTICE_BUCKET)
          .upload(path, file, {
            contentType: file.type,
            cacheControl: '3600',
            upsert: false,
          });

        if (uploadResult.error) throw uploadResult.error;
        uploadedPaths.push(path);
      }

      const now = new Date().toISOString();
      const payload = {
        category: prepared.category,
        title: prepared.title,
        summary: prepared.summary,
        content: prepared.content,
        image_paths: [...prepared.image_paths, ...uploadedPaths],
        is_published: true,
        updated_at: now,
      };

      const saveQuery = prepared.id
        ? supabase
            .from('system_notice_posts')
            .update(payload)
            .eq('id', prepared.id)
        : supabase
            .from('system_notice_posts')
            .insert({
              id: noticeId,
              ...payload,
              published_at: now,
            });

      const { data, error } = await saveQuery
        .select(
          'id, category, title, summary, content, image_paths, published_at, created_at, updated_at',
        )
        .single();

      if (error) throw error;

      if (removedPaths.length > 0) {
        const removeResult = await supabase.storage
          .from(SYSTEM_NOTICE_BUCKET)
          .remove(removedPaths);
        if (removeResult.error) {
          console.error('공지사항 기존 이미지 삭제 오류:', removeResult.error);
        }
      }

      const nextNotices = await fetchSystemNotices();

      setCachedValue(
        MAIN_NOTICE_CACHE,
        MAIN_NOTICE_CACHE_KEY,
        nextNotices,
      );
      setNotices(nextNotices);
      setNoticeAdminRows(nextNotices);
      setNoticeDraft(normalizeSystemNotice(data));
      setNoticeImageFiles([]);
      setNoticeDialogOpen(false);
      setToast({
        open: true,
        severity: 'success',
        message: prepared.id
          ? '공지사항을 수정했습니다.'
          : '새 공지사항을 등록했습니다.',
      });
    } catch (error) {
      console.error('Main 공지사항 저장 오류:', error);

      if (uploadedPaths.length > 0) {
        await supabase.storage
          .from(SYSTEM_NOTICE_BUCKET)
          .remove(uploadedPaths);
      }

      setNoticeErrorMessage(
        error?.message ||
          '공지사항을 저장하지 못했습니다. v88 SQL 적용 여부를 확인해주세요.',
      );
    } finally {
      setNoticeSaving(false);
    }
  };

  useEffect(() => {
    let active = true;
    monthReports(userId, projectName, calendarMonthBounds.firstDate.slice(0, 7))
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setToast({ open: true, severity: 'warning', message: '일정에 출력일보 등록일을 표시하지 못했습니다.' });
          return;
        }
        setReportDates(new Set(data.filter(hasMeaningfulDailyReport).map(row => normalizeWorkforceDate(row.date))));
      });
    return () => { active = false; };
  }, [userId, projectName, calendarMonthBounds.firstDate]);

  const loadCalendarIssues = useCallback(async () => {
    const id = ++calendarRequestIdRef.current;
    const active = () => id === calendarRequestIdRef.current;
    if (!projectName) {
      setCalendarIssues([]);
      setCalendarIssueAccess(EMPTY_CALENDAR_ISSUE_ACCESS);
      setCalendarIssuesErrorMessage('');
      return;
    }

    setCalendarIssuesLoading(true);
    setCalendarIssuesErrorMessage('');

    try {
      const [contextResult, issuesResult] = await Promise.all([
        dashboardRead(() => supabase.rpc('main_get_calendar_issue_context', {
          p_project_name: projectName,
        }), { active }),
        dashboardRead(() => supabase.rpc('main_list_calendar_issues', {
          p_project_name: projectName,
          p_month_start: calendarMonthBounds.firstDate,
        }), { active }),
      ]);

      if (!active()) return;
      if (contextResult.error) throw contextResult.error;
      if (issuesResult.error) throw issuesResult.error;

      setCalendarIssueAccess({
        can_write: contextResult.data?.can_write === true,
        can_share_all_projects:
          contextResult.data?.can_share_all_projects === true,
      });
      setCalendarIssues(
        Array.isArray(issuesResult.data) ? issuesResult.data : [],
      );
    } catch (error) {
      if (!active()) return;
      console.error('Main 캘린더 주요일정 조회 오류:', error);
      setCalendarIssues([]);
      setCalendarIssueAccess(EMPTY_CALENDAR_ISSUE_ACCESS);
      setCalendarIssuesErrorMessage('주요일정을 불러오지 못했습니다.');
    } finally {
      if (active()) setCalendarIssuesLoading(false);
    }
  }, [calendarMonthBounds.firstDate, projectName]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadCalendarIssues();
    }, 0);

    const cancel = () => {
      ++calendarRequestIdRef.current;
      window.clearTimeout(timer);
    };
    return cancel;
  }, [loadCalendarIssues]);

  const handleOpenCalendarIssueCreate = (date) => {
    const today = getKoreaDateParts();
    const initialDay =
      today.year === viewYear &&
      today.month === viewMonth + 1
        ? today.day
        : 1;

    setCalendarIssueDraft({
      id: null,
      issueDate: date || createIsoDate(viewYear, viewMonth, initialDay),
      content: '',
      shareAllProjects: false,
    });
    setCalendarIssueDialogOpen(true);
  };

  const handleOpenCalendarIssueEdit = (issue) => {
    setCalendarIssueDraft({
      id: issue.id,
      issueDate: String(issue.issue_date || '').slice(0, 10),
      content: String(issue.content || ''),
      shareAllProjects: issue.share_all_projects === true,
    });
    setCalendarIssueDialogOpen(true);
  };

  const handleChangeCalendarIssueDraft = (field, value) => {
    setCalendarIssueDraft((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const handleSaveCalendarIssue = async () => {
    if (calendarIssueSaving) return;

    const issueDate = String(
      calendarIssueDraft.issueDate || '',
    ).trim();
    const content = String(
      calendarIssueDraft.content || '',
    ).trim();

    if (!issueDate || !content) {
      setToast({
        open: true,
        severity: 'warning',
        message: '일정 일자와 내용을 모두 입력해주세요.',
      });
      return;
    }

    if (
      issueDate < calendarMonthBounds.firstDate ||
      issueDate > calendarMonthBounds.lastDate
    ) {
      setToast({
        open: true,
        severity: 'warning',
        message: '현재 보고 있는 달의 날짜를 선택해주세요.',
      });
      return;
    }

    setCalendarIssueSaving(true);

    try {
      const { error } = await supabase.rpc(
        'main_save_calendar_issue',
        {
          p_issue_id: calendarIssueDraft.id || null,
          p_project_name: projectName,
          p_issue_date: issueDate,
          p_content: content,
          p_share_all_projects:
            calendarIssueDraft.shareAllProjects === true,
        },
      );

      if (error) throw error;

      setCalendarIssueDialogOpen(false);
      setToast({
        open: true,
        severity: 'success',
        message: calendarIssueDraft.id
          ? '주요일정을 수정했습니다.'
          : '주요일정을 등록했습니다.',
      });
      await loadCalendarIssues();
    } catch (error) {
      console.error('Main 캘린더 주요일정 저장 오류:', error);
      setToast({
        open: true,
        severity: 'error',
        message:
          error?.message || '주요일정을 저장하지 못했습니다.',
      });
    } finally {
      setCalendarIssueSaving(false);
    }
  };

  const handleDeleteCalendarIssue = async (issue) => {
    const confirmed = window.confirm(
      `${String(issue.issue_date || '').slice(0, 10)} 주요일정을 삭제할까요?`,
    );

    if (!confirmed) return;

    try {
      const { error } = await supabase.rpc(
        'main_delete_calendar_issue',
        { p_issue_id: issue.id },
      );

      if (error) throw error;

      setToast({
        open: true,
        severity: 'success',
        message: '주요일정을 삭제했습니다.',
      });
      await loadCalendarIssues();
      return true;
    } catch (error) {
      console.error('Main 캘린더 주요일정 삭제 오류:', error);
      setToast({
        open: true,
        severity: 'error',
        message:
          error?.message || '주요일정을 삭제하지 못했습니다.',
      });
    }
  };

  const loadProgress = useCallback(async ({ force = false } = {}) => {
    const requestId = progressRequestIdRef.current + 1;
    progressRequestIdRef.current = requestId;

    if (!projectName) {
      setProgressSummaryRows(null);
      setLoading(false);
      return;
    }

    const cachedEntry = MAIN_PROGRESS_CACHE.get(progressCacheKey);
    const progressChangedAt = getProgressChangedAt(projectName);
    const cachedSummary =
      cachedEntry &&
      Date.now() - cachedEntry.savedAt <= PROGRESS_CACHE_TTL_MS &&
      cachedEntry.savedAt >= progressChangedAt
        ? cachedEntry.value
        : null;

    if (!force && cachedSummary) {
      setProgressSummaryRows(cachedSummary);
      setErrorMessage('');
      setLoading(false);
      return;
    }

    const staleCache =
      cachedEntry?.savedAt >= progressChangedAt
        ? cachedEntry.value
        : null;

    if (staleCache) {
      setProgressSummaryRows(staleCache);
    } else {
      setProgressSummaryRows(null);
    }

    setLoading(!staleCache);
    setErrorMessage('');

    try {
      const rows = await fetchProgressSummary(projectName, () => requestId === progressRequestIdRef.current);
      if (requestId !== progressRequestIdRef.current) return;
      setCachedValue(MAIN_PROGRESS_CACHE, progressCacheKey, rows);

      setProgressSummaryRows(rows);
    } catch (error) {
      if (requestId !== progressRequestIdRef.current) return;

      console.error('Main 공정현황 조회 오류:', error);
      setErrorMessage(staleCache ? '공정률을 갱신하지 못해 이전 수치를 표시합니다.' : '공정률을 불러오지 못했습니다.');
    } finally {
      if (requestId === progressRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [projectName, progressCacheKey]);

  useEffect(() => {
    loadProgress();
    return () => { ++progressRequestIdRef.current; };
  }, [loadProgress]);

  useEffect(() => {
    const handleProgressChanged = (event) => {
      const changedProjectName = String(
        event?.detail?.projectName || '',
      ).trim();

      if (
        changedProjectName &&
        changedProjectName !== projectName
      ) {
        return;
      }

      MAIN_PROGRESS_CACHE.delete(projectName);
      loadProgress({ force: true });
    };

    window.addEventListener(
      'unit-progress-changed',
      handleProgressChanged,
    );

    return () => {
      window.removeEventListener(
        'unit-progress-changed',
        handleProgressChanged,
      );
    };
  }, [loadProgress, projectName]);

  const totalUnits = useMemo(
    () => getProjectCellKeys(buildingConfigs).size,
    [buildingConfigs],
  );

  const processStats = useMemo(() => {
    const completedMap = new Map();

    progressSummaryRows?.forEach((row) => {
      completedMap.set(
        row.process_type,
        Number(row.completed_count || 0),
      );
    });

    return processOptions.map((processName) => {
      const completed =
        completedMap.get(processName) || 0;
      const percentage =
        totalUnits === 0
          ? 0
          : (completed / totalUnits) * 100;

      return {
        name: processName,
        completed,
        total: totalUnits,
        percentage,
      };
    });
  }, [processOptions, progressSummaryRows, totalUnits]);

  const completedCount = processStats.reduce(
    (total, process) => total + process.completed,
    0,
  );
  const averageCompletedUnits = processOptions.length > 0
    ? completedCount / processOptions.length
    : 0;
  const progressReady = setupReady && progressSummaryRows !== null;
  const progressError = setupError ? '현장 세대 또는 공정 정보를 불러오지 못했습니다.' : errorMessage;
  const overallPercentage = !progressReady ? null
    : totalUnits === 0 ? 0 : (averageCompletedUnits / totalUnits) * 100;
  const retryProgress = () => {
    if (setupError) retrySetup();
    if (!setupError || errorMessage) loadProgress({ force: true });
  };

  const schedule =
    projectSchedule;

  return (
    <Box
      className="main-workspace erp-overview"
      sx={{
        height: '100%',
        minHeight: 0,
        overflowY: 'auto',
        pr: 0.4,
      }}
    >
      <MainWorkAlertDialog
        userId={userId}
        open={workAlertOpen}
        projectName={projectName}
        onClose={onCloseWorkAlert}
        onNavigate={onNavigate}
      />

      <SystemNoticeDetailDialog
        open={noticeViewerOpen}
        notices={notices}
        selectedId={selectedNoticeId}
        onSelect={setSelectedNoticeId}
        onClose={() => setNoticeViewerOpen(false)}
      />

      <NoticeManageDialog
        open={noticeDialogOpen}
        notices={noticeAdminRows}
        draft={noticeDraft}
        imageFiles={noticeImageFiles}
        saving={noticeSaving}
        errorMessage={noticeErrorMessage}
        onSelect={handleSelectNoticeDraft}
        onNew={handleNewNoticeDraft}
        onChange={handleChangeNoticeDraft}
        onAddImages={handleAddNoticeImages}
        onRemoveImage={(path) =>
          setNoticeDraft((previous) => ({
            ...previous,
            image_paths: (previous.image_paths || []).filter(
              (item) => item !== path,
            ),
          }))
        }
        onRemoveNewImage={(index) =>
          setNoticeImageFiles((previous) =>
            previous.filter((_, itemIndex) => itemIndex !== index),
          )
        }
        onClose={() => {
          setNoticeDialogOpen(false);
          setNoticeImageFiles([]);
        }}
        onSave={handleSaveNotice}
      />

      <CalendarIssueEditDialog
        open={calendarIssueDialogOpen}
        draft={calendarIssueDraft}
        saving={calendarIssueSaving}
        canShareAllProjects={
          calendarIssueAccess.can_share_all_projects
        }
        minDate={calendarMonthBounds.firstDate}
        maxDate={calendarMonthBounds.lastDate}
        onChange={handleChangeCalendarIssueDraft}
        onClose={() => setCalendarIssueDialogOpen(false)}
        onSave={handleSaveCalendarIssue}
      />

      <DashboardToast
        message={toast.open ? toast.message : ''}
        severity={toast.severity}
        onClose={() => setToast((previous) => ({ ...previous, open: false }))}
      />

      {headerContainer && createPortal(<>
        <HeaderMenuTitle title={dashboardTitle} view="main" userId={userId} />
        <MainToolbar key={`${userId}:${projectName}:${canViewApprovals}`} userId={userId} projectName={projectName}
          canApprove={canViewApprovals}
          onNotice={handleOpenNoticeViewer} onNavigate={onNavigate} onReloadNotices={loadNotices} />
      </>, headerContainer)}

      <header className="erp-heading">
        <h1>{dashboardTitle}</h1>
        <div className="field-user">
          <ProfilePhoto key={userId} userId={userId} userName={userName} />
          <div>
            <strong>{[userName.trim() || '이름 미등록', userPosition.trim()].filter(Boolean).join(' ')}</strong>
            <span>{userRole}</span>
          </div>
        </div>
        <div className="erp-actions">
          {canViewDaily && <Button variant="contained" size="small" startIcon={<EditOutlinedIcon />}
            onClick={() => onNavigate('daily')}>출력 일보 작성</Button>}
          {canViewWeekly && <Button variant="outlined" size="small" startIcon={<EventNoteOutlinedIcon />}
            onClick={() => onNavigate('report-weekly')}>주간 업무 보고</Button>}
          {canViewProgress && <Button variant="outlined" size="small" startIcon={<TrendingUpOutlinedIcon />}
            onClick={() => onNavigate('progress-input')}>공정 입력</Button>}
        </div>
      </header>

      <section className="field-work" aria-label="내 업무">
        <ProgressSummaryCard percentage={overallPercentage} failed={Boolean(progressError)}
          totalCount={totalUnits} processCount={processOptions.length} />
        <DashboardWorkSummary key={`${userId}:${projectName}:${canViewWeekly}:${canViewDaily}:${canViewContract}:${canViewApprovals}`}
          userId={userId} projectName={projectName} canWeekly={canViewWeekly} canDaily={canViewDaily} canContract={canViewContract}
          canApprove={canViewApprovals} onNavigate={onNavigate} />
      </section>

      {(canViewWorkforce || canViewProgress) && (
        <Box className="main-workspace-workforce">
          {canViewWorkforce && <DashboardWorkforce userId={userId} key={`workforce:${userId}:${projectName}`} projectName={projectName} canView />}
          {canViewProgress && <DashboardWeeklyProgress key={`weekly-progress:${userId}:${projectName}`}
            userId={userId} projectName={projectName} names={processOptions} canView />}
        </Box>
      )}
      <Box className="main-workspace-grid">
        <CalendarPanel
          key={viewYear + '-' + viewMonth}
          viewYear={viewYear}
          viewMonth={viewMonth}
          handlePrevMonth={handlePrevMonth}
          handleNextMonth={handleNextMonth}
          reportDates={reportDates}
          issues={calendarIssues}
          issuesLoading={calendarIssuesLoading}
          issuesErrorMessage={calendarIssuesErrorMessage}
          canWriteIssues={calendarIssueAccess.can_write}
          onCreateIssue={handleOpenCalendarIssueCreate}
          onEditIssue={handleOpenCalendarIssueEdit}
          onDeleteIssue={handleDeleteCalendarIssue}
        />
        <Box className="main-workspace-processes">
          {progressError && (
            <Alert severity={progressReady ? 'warning' : 'error'}
              action={<Button size="small" color="inherit" onClick={retryProgress}>다시 조회</Button>}>
              {progressError}
            </Alert>
          )}
          {!progressReady && !progressError && (
            <Box role="status" sx={{ p: 2, fontSize: 13 }}>공정별 진행률을 불러오는 중입니다.</Box>
          )}
          {progressReady && (
            <MainProcessPanel
              key={`${userId}:${projectName}`}
              preferenceKey={`main-visible-processes:${userId}:${projectName}`}
              processStats={processStats}
              loading={loading}
              onRefresh={() => loadProgress({ force: true })}
            />
          )}
        </Box>
        <NoticePanel notices={notices} canEdit={isSuperAdmin} onEdit={handleOpenNoticeEditor} onOpen={handleOpenNoticeViewer} />
      </Box>
      <footer className="field-footer">
        <span>공사 기간 · {schedule.startDate} – {schedule.endDate}</span>
        {overallPercentage !== null && <span>평균 완료 {averageCompletedUnits.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} / 전체 {totalUnits.toLocaleString()}세대</span>}
      </footer>
    </Box>
  );
}
