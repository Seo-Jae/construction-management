import DialogCloseButton from '../components/DialogCloseButton.jsx';
import { confirmAction } from '../utils/erpFeedback.js';
import NoticeImage from '../components/NoticeImage.jsx';
import { NOTICE_TARGETS, noticeTargetsFor } from '../utils/noticeDisplay.js';
import HeaderMenuTitle from '../components/HeaderMenuTitle.jsx';
import SignupProjectSetup from '../components/SignupProjectSetup.jsx';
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
import { formatRemainingDays } from '../utils/dashboardTimeline.js';
import { supabase } from '../supabaseClient';
import { dashboardRead } from '../utils/dashboardReads.js';
import { monthReports } from '../utils/dashboardMonth.js';
import { hasMeaningfulDailyReport } from '../utils/dashboardReportTasks.js';
import { normalizeWorkforceDate } from '../utils/workforceSummary.js';
import { getProjectCellKeys } from '../utils/buildingUnits.js';
import KoreanDatePicker from '../components/KoreanDatePicker.jsx';
import SystemNoticeDetailDialog from '../components/SystemNoticeDialog.jsx';
import FieldPanel from '../components/FieldPanel.jsx';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import {
  SYSTEM_NOTICE_BUCKET,
  fetchSystemNotices,
  formatSystemNoticeDate,
  SYSTEM_NOTICE_FIELDS,
  normalizeSystemNotice,
} from '../utils/systemNotices.js';

const MAIN_PROGRESS_CACHE = new Map();
const PROGRESS_CACHE_TTL_MS = 5 * 60 * 1000;

const EMPTY_CALENDAR_ISSUE_ACCESS = {
  can_write: false,
  can_share_all_projects: false,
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

const NOTICE_CATEGORIES = ['공지', '안내', '업데이트'];

const createEmptyNoticeDraft = () => ({
  id: '',
  category: '공지',
  display_target: 'dashboard',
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

const noticeTime = notice => Date.parse(notice.published_at || notice.updated_at || notice.created_at) || 0;

function NoticePanel({ notices, canEdit, onEdit, onOpen, active }) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(notices.length / 5));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleNotices = notices.slice(currentPage * 5, currentPage * 5 + 5);
  const categoryLength = Math.max(4, ...notices.map((notice) => Array.from(notice.category || '').length));
  return (
    <Paper
      className="main-card main-card-notices" variant="outlined">
      <header className="field-panel-head">
        <h2><button type="button" className="field-heading-link" aria-expanded={active} onClick={() => onOpen()}>
          <CampaignOutlinedIcon />공지사항</button></h2>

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
      </header>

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
      className="erp-dialog"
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
        <DialogCloseButton onClick={onClose} disabled={saving} />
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
                  <Box sx={{ mt: 0.6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                    <Typography sx={{ color: '#64748b', fontSize: 12 }}>
                      {formatSystemNoticeDate(notice.published_at || notice.updated_at)}
                    </Typography>
                    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, px: 0.85, py: 0.25, borderRadius: '3px',
                      bgcolor: notice.display_target === 'dashboard' ? '#eaf1f8' : '#fff3dd',
                      color: notice.display_target === 'dashboard' ? '#26527c' : '#874913' }}>
                      {NOTICE_TARGETS[notice.display_target]}
                    </Box>
                  </Box>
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

            <Box component="fieldset" disabled={saving} sx={{ p: 0, border: 0, m: 0, mb: 2, minWidth: 0 }}>
              <Typography component="legend" sx={{ fontSize: 13, fontWeight: 700, mb: 0.75, px: 0 }}>표시 위치</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {Object.entries(NOTICE_TARGETS).map(([value, label]) => (
                  <Box key={value} component="label" sx={{
                    display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.85,
                    cursor: saving ? 'default' : 'pointer', fontSize: 13, fontWeight: 600, borderRadius: '3px',
                    border: '1px solid', borderColor: draft.display_target === value ? '#246496' : '#c8d6e4',
                    bgcolor: draft.display_target === value ? '#edf5fc' : '#fff', color: '#234963',
                    '& input': { m: 0, accentColor: '#205f90' },
                  }}>
                    <input type="radio" name="notice-target" value={value} checked={draft.display_target === value}
                      onChange={() => onChange('display_target', value)} />
                    {label}
                  </Box>
                ))}
              </Box>
              <Typography className="erp-dialog-hint" data-warning={draft.display_target === 'dashboard' ? undefined : true} sx={{ mt: 0.75 }}>
                {draft.display_target === 'dashboard' ? '로그인한 회원에게만 표시됩니다.'
                  : '로그인하지 않아도 누구나 본문과 첨부 이미지를 볼 수 있습니다.'}
              </Typography>
            </Box>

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
                    <NoticeImage preview path={path} alt="기존 공지 첨부" />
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

function CalendarIssueEditor({ panel, draft, saving, canShareAllProjects, minDate, maxDate, onChange, onSave }) {
  return (
    <FieldPanel panel={panel} title={draft.id ? '주요일정 수정' : '주요일정 등록'} busy={saving}
      actions={<>
        <Button variant="outlined" onClick={panel.close} disabled={saving}>취소</Button>
        <Button variant="contained" onClick={onSave} disabled={saving}>{saving ? '저장 중…' : '저장'}</Button>
      </>}>
        <div className="field-schedule-form">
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

          {canShareAllProjects && <FormControlLabel
            control={<Checkbox size="small" checked={Boolean(draft.shareAllProjects)} disabled={saving}
              onChange={event => onChange('shareAllProjects', event.target.checked)} />}
            label="전체 현장에 공유" />}
        </div>
    </FieldPanel>
  );
}

function CalendarIssueDetails({ panel, issueDate, issues, onCreate, onEdit, onDelete }) {
  const [year, month, day] = issueDate.split('-');
  return (
    <FieldPanel panel={panel} title={`${year}년 ${Number(month)}월 ${Number(day)}일 주요일정`}
      actions={onCreate && <Button variant="contained" onClick={onCreate}>일정 추가</Button>}>
      {!issues.length && <p>등록된 일정이 없습니다.</p>}
      {issues.map(issue => (
        <article key={issue.id} className="field-issue">
          <header>
            <Chip size="small" label={issue.share_all_projects ? '전체현장' : '현장'}
              icon={issue.share_all_projects ? <PublicOutlinedIcon /> : undefined} />
            <strong>{issue.project_name || '현장 미상'}</strong>
            {issue.can_edit && <>
              <IconButton aria-label="일정 수정" onClick={() => onEdit(issue)}><EditOutlinedIcon /></IconButton>
              <IconButton aria-label="일정 삭제" color="error" onClick={async event => {
                const button = event.currentTarget;
                if (await onDelete(issue) && issues.length === 1 && button.isConnected) panel.close();
              }}><DeleteOutlinedIcon /></IconButton>
            </>}
          </header>
          <p>{issue.content}</p>
          <footer><span>작성자 · {issue.author_name || '작성자 미상'}</span>
            <span>수정일 · {formatNoticeDate(issue.updated_at)}</span></footer>
        </article>
      ))}
    </FieldPanel>
  );
}

function CalendarPanel({
  panel, today, viewYear, viewMonth, handlePrevMonth, handleNextMonth, reportDates,
  issues, issuesLoading, issuesErrorMessage, canWriteIssues,
  onCreateIssue, onEditIssue, onDeleteIssue,
}) {
  const [selectedDate, setSelectedDate] = useState('');
  const cells = getMainCalendarDays(viewYear, viewMonth);
  const byDate = new Map();
  for (const issue of issues) {
    const date = String(issue.issue_date || '').slice(0, 10);
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(issue);
  }
  const selected = byDate.get(selectedDate) || [];
  const defaultDate = createIsoDate(viewYear, viewMonth,
    today.year === viewYear && today.month === viewMonth + 1 ? today.day : 1);
  const showDate = date => {
    panel.toggle('calendar', !date || selectedDate === date);
    setSelectedDate(date || defaultDate);
  };
  const moveMonth = move => {
    if (panel.active === 'calendar' || panel.active === 'schedule-edit') panel.close();
    move();
  };
  return (
    <Paper className="main-card main-card-calendar" variant="outlined">
      <header className="field-panel-head">
        <h2><button type="button" className="field-heading-link" aria-expanded={panel.active === 'calendar'} onClick={() => showDate()}>
          <CalendarMonthOutlinedIcon />현장 일정</button></h2>
        <IconButton size="small" aria-label="이전 달" onClick={() => moveMonth(handlePrevMonth)}><ChevronLeftIcon /></IconButton>
        <strong aria-live="polite"><span className="field-full-year">{viewYear}년 </span>{viewMonth + 1}월</strong>
        <IconButton size="small" aria-label="다음 달" onClick={() => moveMonth(handleNextMonth)}><ChevronRightIcon /></IconButton>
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
            data-selected={panel.active === 'calendar' && selectedDate === date || undefined}
            onClick={enabled ? () => count ? showDate(date) : onCreateIssue(date) : undefined}>
            <span>{day}</span>
            <span className="field-marks">{hasReport && <i />}{count > 0 && <i className="is-issue" />}</span>
          </Tag>;
        })}
      </div>
      <div className="field-calendar-key" role="status">
        {issuesErrorMessage || (issuesLoading ? '일정 조회 중' : <><i />출력일보<i className="is-issue" />주요일정</>)}
      </div>
      {panel.active === 'calendar' && <CalendarIssueDetails panel={panel} issueDate={selectedDate} issues={selected}
        onCreate={canWriteIssues ? () => onCreateIssue(selectedDate) : null}
        onEdit={onEditIssue} onDelete={onDeleteIssue} />}
    </Paper>
  );
}

function MainProcessPanel({ panel, processStats, loading, onRefresh, preferenceKey }) {
  const expanded = panel.active === 'progress';
  const showAll = () => panel.toggle('progress');
  const [selectedProcesses, setSelectedProcesses] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem(preferenceKey));
      return Array.isArray(value) ? value.filter((name) => typeof name === 'string') : null;
    } catch { return null; }
  });
  const visibleProcesses = selectedProcesses === null ? processStats : processStats.filter((process) => selectedProcesses.includes(process.name));
  return (
    <Paper
      className="main-card main-card-processes" variant="outlined">
      <header className="field-panel-head">
        <h2><button type="button" className="field-heading-link" aria-expanded={expanded} onClick={showAll}>
          <TrendingUpOutlinedIcon />공정별 진행률</button></h2>
        <Button size="small" variant="outlined" aria-expanded={expanded} onClick={showAll} disabled={!visibleProcesses.length}>
          <span className="field-count-prefix">전체&nbsp;</span>{visibleProcesses.length}개
        </Button>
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
          <IconButton aria-label="표시할 공정 선택" aria-expanded={panel.active === 'progress-settings'}
            onClick={() => panel.toggle('progress-settings')}><SettingsOutlinedIcon /></IconButton>
        </Tooltip>
      </header>

      <MainProcessSettingsDialog open={panel.active === 'progress-settings'} panel={panel}
        names={processStats.map(process => process.name)} selected={selectedProcesses}
        onSave={names => {
          localStorage.setItem(preferenceKey, JSON.stringify(names));
          setSelectedProcesses(names);
        }} />

      <div className="field-progress-list">
        {visibleProcesses.length === 0 && <span>표시할 공정을 설정에서 선택해 주세요.</span>}
        {visibleProcesses.map(process => {
          const label = process.name + ' · ' + getProcessState(process.percentage).label + ' · ' +
            process.completed.toLocaleString() + ' / ' + process.total.toLocaleString() + '세대';
          return <Tooltip key={process.name} title={label}>
            <button type="button" onClick={showAll} aria-label={label + ' 상세 보기'}>
              <span>{process.name}</span>
              <LinearProgress variant="determinate" value={Math.min(process.percentage, 100)} aria-label={process.name}
                color={process.percentage >= 100 ? 'success' : 'primary'} />
              <b>{process.percentage.toFixed(2)}%</b>
            </button>
          </Tooltip>;
        })}
      </div>
      {expanded && <FieldPanel panel={panel} title="공정별 진행률">
          <table className="field-details"><thead><tr><th>공정</th><th>상태</th><th>완료 / 전체 세대</th><th>진행률</th></tr></thead>
            <tbody>{visibleProcesses.map(process => <tr key={process.name}>
              <td>{process.name}</td><td>{getProcessState(process.percentage).label}</td>
              <td>{process.completed.toLocaleString()} / {process.total.toLocaleString()}</td>
              <td>{process.percentage.toFixed(2)}%</td>
            </tr>)}</tbody>
          </table>
      </FieldPanel>}
    </Paper>
  );
}

export default function MainDashboard({
  onSetupSaved,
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
  const [noticeRows, setNotices] = useState([]);
  const notices = useMemo(() => {
    const targets = noticeTargetsFor('dashboard');
    return noticeRows.filter(row => targets.includes(row.display_target)).sort((a, b) => noticeTime(b) - noticeTime(a));
  }, [noticeRows]);
  const noticeRequestRef = useRef(null);
  const [activePanel, setActivePanel] = useState('');
  const [panelHost, setPanelHost] = useState(null);
  const originButton = useRef(null);
  const [calendarIssueSaving, setCalendarIssueSaving] = useState(false);
  const closePanel = useCallback(() => {
    setActivePanel('');
    const origin = originButton.current;
    originButton.current = null;
    requestAnimationFrame(() => !originButton.current && origin?.isConnected && origin.focus({ preventScroll: true }));
  }, []);
  const panel = {
    host: panelHost, active: activePanel, close: closePanel,
    show(name) {
      if (calendarIssueSaving) return;
      if (!panelHost?.contains(document.activeElement)) originButton.current = document.activeElement;
      setActivePanel(name);
    },
    toggle(name, sameItem = true) {
      if (calendarIssueSaving) return;
      if (activePanel !== name || !sameItem) return panel.show(name);
      originButton.current = document.activeElement;
      closePanel();
    },
  };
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
  // Keep unsaved input local to this dashboard when another detail panel opens.
  const [calendarEditor, setCalendarEditor] = useState(null);
  const [calendarDrafts, setCalendarDrafts] = useState({});
  const calendarIssueDraft = calendarDrafts[calendarEditor?.key] ?? calendarEditor?.initial;
  const clearCalendarDraft = useCallback(key => {
    setCalendarDrafts(previous => {
      if (!previous[key]) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }, []);
  const closeCalendarEditor = useCallback(() => {
    clearCalendarDraft(calendarEditor.key);
    setCalendarEditor(null);
    closePanel();
  }, [calendarEditor, clearCalendarDraft, closePanel]);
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

  const loadNotices = useCallback(async () => {
    const screen = isSuperAdmin ? 'manage' : 'dashboard';
    if (noticeRequestRef.current?.screen === screen) return noticeRequestRef.current.promise;
    const request = { screen, promise: fetchSystemNotices({ screen }) };
    noticeRequestRef.current = request;
    try {
      const rows = await request.promise;
      if (noticeRequestRef.current === request) setNotices(rows);
    } finally {
      if (noticeRequestRef.current === request) noticeRequestRef.current = null;
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    loadNotices().catch((error) => {
      console.error('Main 공지사항 조회 오류:', error);
    });
  }, [loadNotices]);

  const handleOpenNoticeViewer = (noticeId) => {
    panel.toggle('notice', noticeId == null || selectedNoticeId === noticeId);
    setSelectedNoticeId(noticeId ?? notices[0]?.id ?? '');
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

    const nextRows = noticeRows.map(normalizeSystemNotice);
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
            cacheControl: '0',
            upsert: false,
          });

        if (uploadResult.error) throw uploadResult.error;
        uploadedPaths.push(path);
      }

      const now = new Date().toISOString();
      const payload = {
        display_target: prepared.display_target,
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

      const { data, error } = await saveQuery.select(SYSTEM_NOTICE_FIELDS).single();

      if (error) throw error;

      uploadedPaths.length = 0; // The saved row now owns these uploads.
      if (removedPaths.length > 0) {
        const removeResult = await supabase.storage
          .from(SYSTEM_NOTICE_BUCKET)
          .remove(removedPaths).catch(error => ({ error }));
        if (removeResult.error) {
          console.error('공지사항 기존 이미지 삭제 오류:', removeResult.error);
        }
      }

      // A stale read must not restore a post just moved off the dashboard.
      noticeRequestRef.current = null;
      const saved = normalizeSystemNotice(data);
      setNotices(rows => [saved, ...rows.filter(row => row.id !== saved.id)]
        .sort((a, b) => noticeTime(b) - noticeTime(a)));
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
          '공지사항을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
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

    const issueDate = date || createIsoDate(viewYear, viewMonth, initialDay);
    const key = 'new:' + issueDate;
    panel.toggle('schedule-edit', calendarEditor?.key === key);
    setCalendarEditor({
      key,
      initial: { id: null, issueDate, content: '', shareAllProjects: false },
    });
  };

  const handleOpenCalendarIssueEdit = (issue) => {
    setCalendarEditor({
      key: 'edit:' + issue.id,
      initial: {
        id: issue.id,
        issueDate: String(issue.issue_date || '').slice(0, 10),
        content: String(issue.content || ''),
        shareAllProjects: issue.share_all_projects === true,
      },
    });
    panel.show('schedule-edit');
  };

  const handleChangeCalendarIssueDraft = (field, value) => {
    const { key, initial } = calendarEditor;
    setCalendarDrafts(previous => ({
      ...previous,
      [key]: { ...(previous[key] ?? initial), [field]: value },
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

      closeCalendarEditor();
      setToast({
        open: true,
        severity: 'success',
        message: calendarIssueDraft.id
          ? '주요일정을 수정했습니다.'
          : '주요일정을 등록했습니다.',
      });
      void loadCalendarIssues();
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
    const confirmed = (await confirmAction(`${String(issue.issue_date || '').slice(0, 10)} 주요일정을 삭제할까요?`));

    if (!confirmed) return;

    try {
      const { error } = await supabase.rpc(
        'main_delete_calendar_issue',
        { p_issue_id: issue.id },
      );

      if (error) throw error;

      clearCalendarDraft('edit:' + issue.id);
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

  const schedule = projectSchedule;
  const today = getKoreaDateParts();
  const todayKey = createIsoDate(today.year, today.month - 1, today.day);

  return (
    <div className="field-layout" data-panel={activePanel || undefined}>
      <div className="main-workspace erp-overview" inert={calendarIssueSaving}>
      {activePanel === 'notice' && <SystemNoticeDetailDialog
        open panel={panel} notices={notices}
        selectedId={selectedNoticeId} onSelect={setSelectedNoticeId} onClose={closePanel}
      />}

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

      {activePanel === 'schedule-edit' && <CalendarIssueEditor key={calendarEditor.key} panel={{ ...panel, close: closeCalendarEditor }}
        draft={calendarIssueDraft}
        saving={calendarIssueSaving}
        canShareAllProjects={
          calendarIssueAccess.can_share_all_projects
        }
        minDate={calendarMonthBounds.firstDate}
        maxDate={calendarMonthBounds.lastDate}
        onChange={handleChangeCalendarIssueDraft}
        onSave={handleSaveCalendarIssue}
      />}

      <DashboardToast
        message={toast.open ? toast.message : ''}
        severity={toast.severity}
        onClose={() => setToast((previous) => ({ ...previous, open: false }))}
      />

      {headerContainer && createPortal(<>
        <HeaderMenuTitle title={dashboardTitle} view="main" userId={userId} />
        <MainToolbar key={`${userId}:${projectName}:${canViewApprovals}`} userId={userId} projectName={projectName}
          canApprove={canViewApprovals} dashboardPanel={panel}
          onNotice={handleOpenNoticeViewer} onNavigate={onNavigate} onReloadNotices={loadNotices} />
      </>, headerContainer)}

      <header className="erp-heading">
        <h1>{dashboardTitle}</h1>
        <div className="erp-actions">
          {userRole==='담당자' && canViewProgress && <SignupProjectSetup projectName={projectName} onSaved={onSetupSaved}/>}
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
        <DashboardWorkSummary panel={panel} key={`${userId}:${projectName}:${canViewWeekly}:${canViewDaily}:${canViewContract}:${canViewApprovals}`}
          userId={userId} projectName={projectName} canWeekly={canViewWeekly} canDaily={canViewDaily} canContract={canViewContract}
          canApprove={canViewApprovals} onNavigate={onNavigate} />
      </section>

      <div className="main-workspace-workforce">
        <Paper component="section" variant="outlined" className="field-user">
          <header className="field-panel-head"><h2><BadgeOutlinedIcon />내 정보</h2></header>
          <div className="field-profile">
            <ProfilePhoto key={userId} userId={userId} userName={userName} />
            <div className="field-identity">
              <strong title={userName}>{userName.trim() || '이름 미등록'}</strong>
              <div>{userPosition.trim() && <span>{userPosition.trim()}</span>}<span>{userRole}</span></div>
            </div>
            <div className="field-assignment">
              <strong title={projectName}>{projectName}</strong>
              <dl className="field-schedule-dates">
                <dt>시작일</dt><dd>{schedule.startDate}</dd>
                <dt>종료일</dt><dd>{schedule.endDate}</dd>
                <dt>남은 일수</dt><dd className="field-remaining-days">{formatRemainingDays(schedule.endDate, todayKey)}</dd>
              </dl>
            </div>
          </div>
        </Paper>
        {canViewWorkforce && <DashboardWorkforce panel={panel} userId={userId} key={`workforce:${userId}:${projectName}`} projectName={projectName} canView />}
        {canViewProgress && <DashboardWeeklyProgress panel={panel} key={`weekly-progress:${userId}:${projectName}`}
          userId={userId} projectName={projectName} names={processOptions} canView />}
      </div>
      <Box className="main-workspace-grid">
        <CalendarPanel panel={panel}
          key={viewYear + '-' + viewMonth}
          today={today}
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
            <MainProcessPanel panel={panel}
              key={`${userId}:${projectName}`}
              preferenceKey={`main-visible-processes:${userId}:${projectName}`}
              processStats={processStats}
              loading={loading}
              onRefresh={() => loadProgress({ force: true })}
            />
          )}
        </Box>
        <NoticePanel notices={notices} active={activePanel === 'notice'} canEdit={isSuperAdmin}
          onEdit={handleOpenNoticeEditor} onOpen={handleOpenNoticeViewer} />
      </Box>
      <footer className="field-footer">
        {overallPercentage !== null && <span>평균 완료 {averageCompletedUnits.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} / 전체 {totalUnits.toLocaleString()}세대</span>}
      </footer>
      </div>
      <div className="field-rail" ref={setPanelHost} />
    </div>
  );
}
